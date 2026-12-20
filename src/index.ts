import Resolver from '@forge/resolver';
import { createJiraTask, getEvidenceState, isJiraKey, visiblePageIds } from './atlassian';
import { extractClaims, RULES } from './claims';
import { fixesFor } from './guidance';

const ruleLabel = (id: string) => RULES.find((r) => r.id === id)?.label ?? id;
import { listAllClaims, listPageIndex, listReceipts, putClaim, putReceipt } from './ledger';
import { findCandidates, suggestOwners } from './owners';
import { buildReceipt, verifyReceipt } from './receipts';
import { seedSampleWorkspace } from './seed';
import { evaluateRecord, pickLedgerMatch, requireClaim, scanPage } from './service';
import { DEFAULT_TTL_DAYS } from './verdict';

// ---- shared helpers ------------------------------------------------------------------

type ActionPayload = Record<string, any> & { context?: { confluence?: { contentId?: string } } };
type ActionContext = { accountId?: string; cloudId?: string; principal?: { accountId?: string } } | undefined;

const cloudOf = (payload: ActionPayload, ctx: ActionContext): string | undefined =>
  ctx?.cloudId ?? (payload as any)?.context?.cloudId ?? undefined;

const accountOf = (payload: ActionPayload, ctx: ActionContext): string =>
  ctx?.principal?.accountId ?? ctx?.accountId ?? (payload as any)?.context?.accountId ?? 'unknown';

const pageIdOf = (payload: ActionPayload): string => {
  const id = String(payload.pageId ?? payload.context?.confluence?.contentId ?? '').trim();
  if (!/^\d+$/.test(id)) throw new Error('A numeric Confluence pageId is required (or invoke from a Confluence page).');
  return id;
};

const isTrue = (v: unknown) => v === true || v === 'true';

/** Actions return JSON; on failure they return a structured error instead of throwing into Rovo. */
async function safe<T>(fn: () => Promise<T>) {
  try {
    return await fn();
  } catch (e) {
    console.error(e);
    return { ok: false, error: (e as Error).message };
  }
}

// ---- core operations (used by both Rovo/MCP actions and the UI resolver) -------------

async function opCheckClaim(claimText: string) {
  const drafts = extractClaims(claimText);
  if (!drafts.length) return { ok: true, claimsFound: 0, message: 'No marketing claims detected in this text.' };
  // Only match against claims on pages this user can open: the ledger itself is site-wide.
  const all = await listAllClaims();
  const visible = await visiblePageIds(all.map((c) => c.pageId));
  const ledger = all.filter((c) => visible.has(c.pageId));
  const results = [];
  for (const d of drafts) {
    const { match: best, partial } = pickLedgerMatch(d, ledger);
    if (!best) {
      const reasons = partial
        ? [`Closest ledger claim (page ${partial.rec.pageId}) does not cover: ${partial.uncovered.map(ruleLabel).join(', ')}`]
        : ['No matching claim with evidence in the ledger'];
      results.push({ text: d.text, types: d.types, ruleIds: d.ruleIds, highRisk: d.highRisk, verdict: 'UNSUPPORTED', reasons, fixes: fixesFor(partial ? partial.uncovered : d.ruleIds), ...(partial ? { closestPageId: partial.rec.pageId, closestClaimId: partial.rec.claimId } : {}) });
      continue;
    }
    const evaluated = await evaluateRecord(best.rec);
    results.push({ text: d.text, types: d.types, highRisk: d.highRisk, matchedPageId: best.rec.pageId, matchedClaimId: best.rec.claimId, matchScore: Number(best.score.toFixed(2)), verdict: evaluated.verdict, reasons: evaluated.reasons, ...(evaluated.fixes ? { fixes: evaluated.fixes } : {}), evidence: evaluated.evidence.map((e) => ({ ref: e.ref, title: e.state.title, fresh: e.fresh })) });
  }
  return { ok: true, claimsFound: drafts.length, results };
}

async function opFindEvidence(claimText: string, pageId?: string, cloudId?: string) {
  const { owners, warnings } = await suggestOwners(pageId, cloudId);
  const found = await findCandidates(claimText, owners, { pageId, cloudId });
  return { ok: true, owners, candidates: found.candidates, warnings: [...warnings, ...found.warnings] };
}

async function opLinkEvidence(p: { pageId: string; claimId: string; evidenceRef: string; ttlDays?: number; confirm: boolean; accountId: string }) {
  const rec = await requireClaim(p.pageId, p.claimId);
  const ref = p.evidenceRef.trim().toUpperCase().match(/^[A-Z][A-Z0-9_]+-\d+$/) ? p.evidenceRef.trim().toUpperCase() : p.evidenceRef.trim();
  const kind = isJiraKey(ref) ? 'jira' : /^\d+$/.test(ref) ? 'confluence' : null;
  if (!kind) throw new Error(`"${p.evidenceRef}" is neither a Jira issue key nor a Confluence page id.`);
  const ttlDays = Math.max(1, Math.min(3650, Number(p.ttlDays) || DEFAULT_TTL_DAYS));
  const state = await getEvidenceState(kind, ref);
  if (!state.exists) throw new Error(`${ref} does not exist or you do not have permission to see it.`);
  if (rec.evidence.some((e) => e.ref === ref)) return { ok: true, dryRun: !p.confirm, alreadyLinked: true, message: `${ref} is already linked to this claim. Nothing to do.` };

  const preview = { claim: rec.text, evidence: { kind, ref, title: state.title, status: state.status }, ttlDays };
  if (!p.confirm) return { ok: true, dryRun: true, preview, message: 'Preview only. Call again with confirm=true after the user agrees.' };

  await putClaim({ ...rec, evidence: [...rec.evidence, { kind, ref, title: state.title, linkedAt: new Date().toISOString(), linkedBy: p.accountId, ttlDays }] });
  const after = await evaluateRecord(await requireClaim(p.pageId, p.claimId)); // read-back verification
  return { ok: true, dryRun: false, linked: preview.evidence, verifiedVerdict: after.verdict, reasons: after.reasons };
}

async function opRequestSubstantiation(p: { pageId: string; claimId: string; projectKey: string; confirm: boolean; cloudId?: string }) {
  const rec = await requireClaim(p.pageId, p.claimId);
  if (!/^[A-Z][A-Z0-9_]+$/.test(p.projectKey)) throw new Error(`Invalid Jira project key: ${p.projectKey}`);
  const { owners, warnings } = await suggestOwners(p.pageId, p.cloudId);
  const owner = owners[0];
  const summary = `Substantiate claim: "${rec.text.slice(0, 120)}"`;
  const description = `Marketing claim on Confluence page ${p.pageId} needs evidence before publishing.\n\nClaim: ${rec.text}\nTypes: ${rec.types.join(', ')}\n\nLink the evidence with Substantiate when done.`;
  const preview = { projectKey: p.projectKey, summary, assignee: owner ? { accountId: owner.accountId, name: owner.name, source: owner.source } : null };
  if (!p.confirm) return { ok: true, dryRun: true, preview, warnings, message: 'Preview only. Call again with confirm=true after the user agrees.' };
  const created = await createJiraTask({ projectKey: p.projectKey, summary, description, assigneeId: owner?.accountId });
  return { ok: true, dryRun: false, created: created.key, assignee: preview.assignee, warnings };
}

// ---- Rovo / MCP action handlers -------------------------------------------------------

export const scanPageClaims = (payload: ActionPayload) => safe(async () => ({ ok: true, ...(await scanPage(pageIdOf(payload))) }));

export const checkClaim = (payload: ActionPayload) =>
  safe(() => {
    if (!payload.claimText?.trim()) throw new Error('claimText is required');
    return opCheckClaim(String(payload.claimText).slice(0, 5000));
  });

export const findEvidence = (payload: ActionPayload, ctx: ActionContext) =>
  safe(() => {
    if (!payload.claimText?.trim()) throw new Error('claimText is required');
    const pid = payload.pageId ?? payload.context?.confluence?.contentId;
    return opFindEvidence(String(payload.claimText).slice(0, 5000), pid ? String(pid) : undefined, cloudOf(payload, ctx));
  });

export const linkEvidence = (payload: ActionPayload, ctx: ActionContext) =>
  safe(() =>
    opLinkEvidence({ pageId: pageIdOf(payload), claimId: String(payload.claimId), evidenceRef: String(payload.evidenceRef ?? ''), ttlDays: payload.ttlDays, confirm: isTrue(payload.confirm), accountId: accountOf(payload, ctx) }),
  );

export const requestSubstantiation = (payload: ActionPayload, ctx: ActionContext) =>
  safe(() => opRequestSubstantiation({ pageId: pageIdOf(payload), claimId: String(payload.claimId), projectKey: String(payload.projectKey ?? '').toUpperCase(), confirm: isTrue(payload.confirm), cloudId: cloudOf(payload, ctx) }));

// ---- Custom UI resolver ---------------------------------------------------------------

const r = new Resolver();

r.define('scanPage', async ({ payload, context }) => {
  const pageId = String(payload?.pageId ?? (context as any)?.extension?.content?.id ?? '');
  return safe(async () => ({ ok: true, ...(await scanPage(pageIdOf({ pageId }))) }));
});

r.define('findEvidence', ({ payload, context }) => safe(() => opFindEvidence(String(payload.claimText ?? '').slice(0, 5000), payload.pageId ? String(payload.pageId) : undefined, context.cloudId)));

r.define('linkEvidence', ({ payload, context }) =>
  safe(() => opLinkEvidence({ pageId: String(payload.pageId), claimId: String(payload.claimId), evidenceRef: String(payload.evidenceRef), ttlDays: payload.ttlDays, confirm: true, accountId: context.accountId ?? 'unknown' })),
);

r.define('listPages', () =>
  safe(async () => {
    const [pages, receipts] = await Promise.all([listPageIndex(), listReceipts()]);
    const visible = await visiblePageIds([...pages.map((p) => p.pageId), ...receipts.map((rc) => rc.pageId)]);
    return {
      ok: true,
      pages: pages.filter((p) => visible.has(p.pageId)),
      receipts: receipts.filter((rc) => visible.has(rc.pageId)).map((rc) => ({ ...rc, verification: verifyReceipt(rc) })),
    };
  }),
);

// UI writes: the click in our own UI is the human confirmation, so these run with confirm=true.
r.define('requestSubstantiation', ({ payload, context }) =>
  safe(() => opRequestSubstantiation({ pageId: String(payload.pageId), claimId: String(payload.claimId), projectKey: String(payload.projectKey ?? '').toUpperCase(), confirm: isTrue(payload.confirm), cloudId: context.cloudId })),
);

r.define('setJustification', ({ payload }) =>
  safe(async () => {
    const rec = await requireClaim(String(payload.pageId), String(payload.claimId));
    const text = String(payload.justification ?? '').trim().slice(0, 1000);
    if (text.length < 10) throw new Error('Write at least a sentence explaining why the claim is specific and verifiable.');
    await putClaim({ ...rec, justification: text });
    return { ok: true, claim: await evaluateRecord(await requireClaim(rec.pageId, rec.claimId)) };
  }),
);

r.define('clearPage', ({ payload, context }) =>
  safe(async () => {
    const scan = await scanPage(pageIdOf({ pageId: String(payload.pageId) }));
    if (!scan.summary.cleared) {
      throw new Error(`Cannot clear: ${scan.summary.STALE} stale and ${scan.summary.UNSUPPORTED} unsupported claims remain.`);
    }
    const receipt = buildReceipt({
      pageId: scan.pageId,
      pageTitle: scan.title,
      pageVersion: scan.version,
      approver: context.accountId ?? 'unknown',
      createdAt: new Date().toISOString(),
      claims: scan.claims.map((c) => ({ claimId: c.claimId, text: c.text, evidence: c.evidence.map((e) => e.ref).sort() })),
    });
    await putReceipt(receipt);
    return { ok: true, receipt, verification: verifyReceipt(receipt) };
  }),
);

r.define('listReceipts', ({ payload }) =>
  safe(async () => {
    const all = await listReceipts(payload?.pageId ? String(payload.pageId) : undefined);
    const visible = await visiblePageIds(all.map((rc) => rc.pageId));
    const receipts = all.filter((rc) => visible.has(rc.pageId));
    return { ok: true, receipts: receipts.map((rc) => ({ ...rc, verification: verifyReceipt(rc) })) };
  }),
);

r.define('seedSample', ({ context, payload }) => safe(() => seedSampleWorkspace(context.accountId ?? 'unknown', { force: isTrue(payload?.force) })));

export const resolver = r.getDefinitions();
