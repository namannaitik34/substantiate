import { describe, expect, it, vi } from 'vitest';

vi.mock('@forge/api', () => ({ default: { asUser: () => ({}), asApp: () => ({}) }, route: () => '' }));
vi.mock('@forge/kvs', () => ({ kvs: {}, WhereConditions: {} }));
vi.mock('../src/atlassian', () => ({
  getPage: async () => ({ authorId: 'acc-author' }),
  getJiraUser: async () => ({ displayName: 'Page Author' }),
  getEvidenceState: async () => ({}),
  searchJira: async () => [],
}));

import { extractClaims } from '../src/claims';
import { matchScore, pickLedgerMatch } from '../src/service';
import { isTransient, twgQuery } from '../src/twg';
import { suggestOwners } from '../src/owners';
import * as twg from '../src/twg';

const rec = (text: string, pageId = 'p1') => {
  const [c] = extractClaims(text);
  return { claimId: c.id, text: c.text, ruleIds: c.ruleIds, pageId };
};

describe('check-claim ledger matching', () => {
  const soc = rec('Northwind is SOC 2 Type II certified.');
  const ledger = [soc];

  it('reuses a verdict only when the ledger claim covers every rule in the draft', () => {
    const [plain] = extractClaims('We are SOC 2 Type II certified.');
    expect(pickLedgerMatch(plain, ledger).match?.rec).toBe(soc);
  });

  it('does not let a SOC-only claim vouch for an uptime guarantee', () => {
    const [d] = extractClaims('Our platform is SOC 2 Type II certified and 99.99% uptime guaranteed.');
    const r = pickLedgerMatch(d, ledger);
    expect(r.match).toBeUndefined();
    expect(r.partial?.rec).toBe(soc);
    expect(r.partial?.uncovered).toEqual(expect.arrayContaining(['QNT-UPTIME', 'ABS']));
  });

  it('scores against the draft, so extra assertions lower the score', () => {
    expect(matchScore('SOC 2 Type II certified', 'Northwind is SOC 2 Type II certified')).toBe(1);
    expect(matchScore('Northwind is SOC 2 Type II certified with 99.99% uptime guaranteed', 'Northwind is SOC 2 Type II certified')).toBeLessThan(0.6);
  });

  it('names the closest claim that shares a rule, skipping closer text with no shared rule', () => {
    const decoy = rec('Our platform is the best certified type of report tool.', 'p2');
    const [d] = extractClaims('Our platform is SOC 2 Type II certified and 99.99% uptime guaranteed.');
    const r = pickLedgerMatch(d, [decoy, soc]);
    expect(r.match).toBeUndefined();
    expect(r.partial?.rec).toBe(soc);
  });

  it('returns nothing for unrelated text', () => {
    const [d] = extractClaims('Trusted by 500+ teams worldwide.');
    expect(pickLedgerMatch(d, ledger)).toEqual({ partial: undefined });
  });
});

describe('teamwork graph transient errors', () => {
  it('classifies gateway "try later" errors as transient', () => {
    expect(isTransient('x: GraphQL error: Permission checks are temporarily unavailable. Please retry after a short delay.')).toBe(true);
    expect(isTransient('x: HTTP 503')).toBe(true);
    expect(isTransient('x: GraphQL error: Field title not found')).toBe(false);
  });

  it('retries a transient GraphQL error and then succeeds', async () => {
    let calls = 0;
    const req = async () => {
      calls++;
      return calls === 1
        ? { status: 200, json: async () => ({ errors: [{ message: 'Permission checks are temporarily unavailable' }], data: null }) }
        : { status: 200, json: async () => ({ data: { ok: 1 } }) };
    };
    await expect(twgQuery('query substantiate_x { x }', {}, req)).resolves.toEqual({ ok: 1 });
    expect(calls).toBe(2);
  });
});

describe('owner suggestions', () => {
  it('falls back to the page author when Teamwork Graph fails', async () => {
    const spy = vi.spyOn(twg, 'twgPaginate').mockRejectedValue(new Error('x: GraphQL error: Permission checks are temporarily unavailable'));
    const r = await suggestOwners('123', 'cloud-1');
    expect(r.owners).toEqual([{ accountId: 'acc-author', name: 'Page Author', teams: [], source: 'rest-fallback' }]);
    expect(r.warnings.join(' ')).toMatch(/Teamwork Graph owner lookup failed.*Using the page author/);
    spy.mockRestore();
  });
});

describe('access hygiene', () => {
  it('drops a stored evidence title once the user can no longer see the evidence', async () => {
    const { evaluateEvidence } = await import('../src/verdict');
    const link = { kind: 'jira' as const, ref: 'SEC-1', title: 'Secret audit', linkedAt: new Date().toISOString(), linkedBy: 'a', ttlDays: 180 };
    expect(evaluateEvidence(link, { exists: false, done: false }).title).toBeUndefined();
    expect(evaluateEvidence(link, { exists: true, done: true }).title).toBe('Secret audit');
  });
});

describe('teamwork graph evidence trail', () => {
  it('finds evidence through linked pages, contributors and linked work, with the path that led there', async () => {
    const { findCandidates } = await import('../src/owners');
    const spy = vi.spyOn(twg, 'twgPaginate').mockImplementation(async (q: string, vars: any) => {
      if (q.includes('pageLinkedPages')) return [{ id: 'p', pageId: '77', title: 'Mobile performance report: dashboard load time' }, { id: 'q', pageId: '78', title: 'Holiday rota' }] as any;
      if (q.includes('userContent')) return [{ id: 'ari-w1', key: 'MC-1', summary: 'Mobile dashboard load-time test' }] as any;
      if (q.includes('userWork')) return [{ id: 'ari-w1', key: 'MC-1', summary: 'Mobile dashboard load-time test' }] as any;
      if (q.includes('workRelated')) {
        expect(vars.id).toBe('ari-w1');
        return [{ id: 'ari-w2', key: 'MC-2', summary: 'Mobile load benchmark raw data' }] as any;
      }
      return [] as any;
    });
    const owners = [{ accountId: 'u1', name: 'Alana Grant', teams: [], source: 'teamwork-graph' as const }];
    const r = await findCandidates('Dashboards load 40% faster on mobile.', owners, { pageId: '10', cloudId: 'c' });
    const byKey = Object.fromEntries(r.candidates.map((c) => [c.key, c]));
    expect(byKey['77']).toMatchObject({ kind: 'confluence', source: 'teamwork-graph', trail: ['This page', 'links to "Mobile performance report: dashboard load time"'] });
    expect(byKey['78']).toBeUndefined(); // no shared keyword
    expect(byKey['MC-1']).toMatchObject({ kind: 'jira', ownerName: 'Alana Grant', trail: ['This page', 'contributor Alana Grant', 'created MC-1'] });
    expect(byKey['MC-2'].trail).toEqual(['This page', 'contributor Alana Grant', 'created MC-1', 'linked to MC-2']);
    spy.mockRestore();
  });

  it('never offers the claim page itself as its own evidence', async () => {
    const { findCandidates } = await import('../src/owners');
    const spy = vi.spyOn(twg, 'twgPaginate').mockImplementation(async (q: string) =>
      (q.includes('pageLinkedPages') ? [{ id: 'p', pageId: '10', title: 'Mobile dashboards' }] : []) as any);
    const r = await findCandidates('Dashboards load 40% faster on mobile.', [], { pageId: '10', cloudId: 'c' });
    expect(r.candidates.find((c) => c.key === '10')).toBeUndefined();
    spy.mockRestore();
  });
});

describe('fix guidance', () => {
  it('gives specific evidence and wording per rule, absolutes last', async () => {
    const { fixesFor } = await import('../src/guidance');
    const f = fixesFor(['ABS', 'QNT-UPTIME', 'CRT-SOC', 'ABS']);
    expect(f.map((x) => x.ruleId)).toEqual(['QNT-UPTIME', 'CRT-SOC', 'ABS']);
    expect(f[0].wording).toMatch(/uptime/i);
    expect(fixesFor(['UNKNOWN'])).toEqual([]);
  });
});

describe('evidence de-duplication', () => {
  it('keeps the Teamwork Graph result when Jira search returns the same issue', async () => {
    const { findCandidates } = await import('../src/owners');
    const atl = await import('../src/atlassian');
    const spy = vi.spyOn(twg, 'twgPaginate').mockImplementation(async (q: string) =>
      (q.includes('userContent') ? [{ id: 'a', key: 'MC-66', summary: 'Mobile dashboard load-time test' }] : []) as any);
    (atl as any).searchJira = async () => [{ key: 'MC-66', summary: 'Mobile dashboard load-time test' }];
    const owners = [{ accountId: 'u1', name: 'N', teams: [], source: 'teamwork-graph' as const }];
    const r = await findCandidates('Dashboards load 40% faster on mobile.', owners, { pageId: '10', cloudId: 'c' });
    expect(r.candidates).toHaveLength(1);
    expect(r.candidates[0]).toMatchObject({ key: 'MC-66', source: 'teamwork-graph', trail: ['This page', 'contributor N', 'created MC-66'] });
    spy.mockRestore();
  });
});

describe('verdict reasons', () => {
  it('names a Confluence page by its title and a Jira issue by its key', async () => {
    const { decideVerdict, evaluateEvidence } = await import('../src/verdict');
    const now = new Date().toISOString();
    const page = evaluateEvidence({ kind: 'confluence', ref: '4423681', linkedAt: now, linkedBy: 'a', ttlDays: 180 }, { exists: true, done: true, title: 'Mobile performance report' });
    const issue = evaluateEvidence({ kind: 'jira', ref: 'MC-66', linkedAt: now, linkedBy: 'a', ttlDays: 180 }, { exists: true, done: true, title: 'Load-time test' });
    expect(decideVerdict([page, issue], { highRisk: false }).reasons).toEqual(['Backed by "Mobile performance report"', 'Backed by MC-66']);
  });
});
