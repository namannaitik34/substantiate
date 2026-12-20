import { extractClaims, normalise, storageToText } from './claims';
import { assertCanViewPage, getEvidenceState, getPage } from './atlassian';
import { getClaim, listPageClaims, putClaim, putPageIndex, type ClaimRecord } from './ledger';
import { fixesFor, type Fix } from './guidance';
import { decideVerdict, evaluateEvidence, summarise, type ClaimVerdict, type EvaluatedEvidence } from './verdict';

export interface ScannedClaim extends ClaimVerdict {
  claimId: string;
  text: string;
  types: string[];
  ruleIds: string[];
  highRisk: boolean;
  evidence: EvaluatedEvidence[];
  /** For claims that can't clear: what would prove them and how to narrow the wording. */
  fixes?: Array<Fix & { ruleId: string }>;
}

export interface ScanResult {
  pageId: string;
  title: string;
  version: number;
  scannedAt: string;
  summary: ReturnType<typeof summarise>;
  claims: ScannedClaim[];
}

/** Evaluate one ledger record against the live state of its evidence. */
export async function evaluateRecord(rec: ClaimRecord): Promise<ScannedClaim> {
  const evidence = await Promise.all(
    rec.evidence.map(async (link) => evaluateEvidence(link, await getEvidenceState(link.kind, link.ref))),
  );
  const v = decideVerdict(evidence, { highRisk: rec.highRisk, justification: rec.justification });
  return {
    claimId: rec.claimId,
    text: rec.text,
    types: rec.types,
    ruleIds: rec.ruleIds,
    highRisk: rec.highRisk,
    evidence,
    ...v,
    ...(v.verdict === 'SUBSTANTIATED' ? {} : { fixes: fixesFor(rec.ruleIds) }),
  };
}

/**
 * Scan a Confluence page: extract claims deterministically, upsert them into the ledger
 * (existing evidence is kept), then compute verdicts from live evidence state.
 */
export async function scanPage(pageId: string): Promise<ScanResult> {
  const page = await getPage(pageId);
  const extracted = extractClaims(storageToText(page.storage));
  const existing = new Map((await listPageClaims(pageId)).map((c) => [c.claimId, c]));

  const records: ClaimRecord[] = [];
  for (const c of extracted) {
    const prev = existing.get(c.id);
    const rec: ClaimRecord = {
      pageId,
      claimId: c.id,
      text: c.text,
      types: c.types,
      ruleIds: c.ruleIds,
      highRisk: c.highRisk,
      firstSeenVersion: prev?.firstSeenVersion ?? page.version,
      evidence: prev?.evidence ?? [],
      justification: prev?.justification,
    };
    if (!prev || prev.text !== rec.text || prev.ruleIds.join() !== rec.ruleIds.join()) await putClaim(rec);
    records.push(rec);
  }

  const claims = await Promise.all(records.map(evaluateRecord));
  const summary = summarise(claims.map((c) => c.verdict));
  const scannedAt = new Date().toISOString();
  await putPageIndex({ pageId, title: page.title, version: page.version, lastScannedAt: scannedAt, counts: summary });
  return { pageId, title: page.title, version: page.version, scannedAt, summary, claims };
}

/** Load a claim for a write, after checking that the invoking user can read its page. */
export async function requireClaim(pageId: string, claimId: string): Promise<ClaimRecord> {
  await assertCanViewPage(pageId);
  const rec = await getClaim(pageId, claimId);
  if (!rec) throw new Error(`Claim ${claimId} not found on page ${pageId}. Run scan-page-claims first.`);
  return rec;
}

/**
 * How much of the draft sentence `a` is covered by ledger sentence `b` (0..1).
 * Measured against the draft, so extra assertions in the draft lower the score.
 */
export function matchScore(a: string, b: string): number {
  const ta = new Set(normalise(a).split(/\W+/).filter((t) => t.length > 2));
  const tb = new Set(normalise(b).split(/\W+/).filter((t) => t.length > 2));
  if (!ta.size || !tb.size) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  return inter / ta.size;
}

export interface LedgerMatch<R> {
  rec: R;
  score: number;
}

/**
 * Pick the ledger claim whose evidence can vouch for a draft claim. A record only qualifies if it
 * covers every rule the draft triggers: "SOC 2 certified and 99.99% uptime guaranteed" must not
 * borrow the verdict of a claim that only says "SOC 2 certified".
 * Returns the best qualifying match, and the closest partial match (for an explanation) if none qualifies.
 */
export function pickLedgerMatch<R extends { claimId: string; text: string; ruleIds?: string[] }>(
  draft: { id: string; text: string; ruleIds: string[] },
  ledger: R[],
  minScore = 0.6,
): { match?: LedgerMatch<R>; partial?: LedgerMatch<R> & { uncovered: string[] } } {
  const scored = ledger
    .map((rec) => ({ rec, score: rec.claimId === draft.id ? 1 : matchScore(draft.text, rec.text) }))
    .sort((a, b) => b.score - a.score);
  let partial: (LedgerMatch<R> & { uncovered: string[] }) | undefined;
  for (const m of scored) {
    if (m.score < minScore) break;
    const covered = new Set(m.rec.ruleIds ?? []);
    const uncovered = draft.ruleIds.filter((r) => !covered.has(r));
    if (!uncovered.length) return { match: m };
    partial ??= { ...m, uncovered };
  }
  // A weaker textual overlap is still worth naming when it shares at least one rule with the draft:
  // it only explains the UNSUPPORTED verdict, it never lends one.
  if (!partial) {
    for (const m of scored) {
      if (m.score < 0.3) break;
      const covered = new Set(m.rec.ruleIds ?? []);
      const uncovered = draft.ruleIds.filter((r) => !covered.has(r));
      if (uncovered.length && uncovered.length < draft.ruleIds.length) {
        partial = { ...m, uncovered };
        break;
      }
    }
  }
  return { partial };
}
