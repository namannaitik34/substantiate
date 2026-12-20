/** Pure verdict logic: no I/O, fully unit-testable. */

export type Verdict = 'SUBSTANTIATED' | 'STALE' | 'UNSUPPORTED';

export interface EvidenceLink {
  kind: 'jira' | 'confluence';
  ref: string;
  title?: string;
  linkedAt: string; // ISO
  linkedBy: string; // accountId
  ttlDays: number;
}

/** Live state of a piece of evidence, fetched from Jira/Confluence at scan time. */
export interface EvidenceState {
  exists: boolean;
  done: boolean; // Jira: status category "done"; Confluence: page is current
  producedAt?: string; // Jira resolution date / Confluence last-modified
  status?: string;
  title?: string;
  url?: string;
}

export interface EvaluatedEvidence extends EvidenceLink {
  state: EvidenceState;
  fresh: boolean;
  problems: string[];
}

export const DEFAULT_TTL_DAYS = 180;
const DAY = 86_400_000;

export function evaluateEvidence(link: EvidenceLink, state: EvidenceState, now = Date.now()): EvaluatedEvidence {
  const problems: string[] = [];
  if (!state.exists) problems.push(`${link.ref} no longer exists or you cannot see it`);
  else {
    if (!state.done) problems.push(`${link.ref} is not done (status: ${state.status ?? 'unknown'})`);
    const basis = Date.parse(state.producedAt ?? link.linkedAt);
    const ageDays = Math.floor((now - basis) / DAY);
    if (ageDays > link.ttlDays) problems.push(`${link.ref} is ${ageDays} days old (valid for ${link.ttlDays})`);
  }
  // A stored title must not outlive the user's access to the evidence.
  const shown = state.exists ? link : { ...link, title: undefined };
  return { ...shown, state, fresh: problems.length === 0, problems };
}

export interface ClaimVerdict {
  verdict: Verdict;
  reasons: string[];
}

export function decideVerdict(evidence: EvaluatedEvidence[], opts: { highRisk: boolean; justification?: string }): ClaimVerdict {
  if (!evidence.length) {
    return { verdict: 'UNSUPPORTED', reasons: ['No evidence linked'] };
  }
  const problems = evidence.flatMap((e) => e.problems);
  if (problems.length) return { verdict: 'STALE', reasons: problems };
  if (opts.highRisk && !opts.justification?.trim()) {
    return {
      verdict: 'STALE',
      reasons: ['Generic environmental claim: a reviewer must add a written justification (EU Directive 2024/825 guardrail)'],
    };
  }
  return { verdict: 'SUBSTANTIATED', reasons: evidence.map((e) => `Backed by ${e.kind === 'confluence' && e.state.title ? `"${e.state.title}"` : e.ref}`) };
}

export function summarise(verdicts: Verdict[]) {
  const counts = { SUBSTANTIATED: 0, STALE: 0, UNSUPPORTED: 0 } as Record<Verdict, number>;
  for (const v of verdicts) counts[v]++;
  return { total: verdicts.length, ...counts, cleared: verdicts.length > 0 && counts.SUBSTANTIATED === verdicts.length };
}
