import { describe, expect, it, vi } from 'vitest';

vi.mock('@forge/api', () => ({ default: { asUser: () => ({}) }, route: () => '' }));

import { claimId, extractClaims, storageToText } from '../src/claims';
import { decideVerdict, evaluateEvidence, summarise, type EvidenceLink } from '../src/verdict';
import { assertNamedOperation, twgPaginate, twgQuery } from '../src/twg';

describe('claim extraction', () => {
  const page = `<h1>Launch</h1><p>Our new engine is 2x faster than the old one.</p>
    <p>Trusted by 500+ teams worldwide.</p><p>We are SOC 2 Type II certified.</p>
    <p>Our cloud is eco-friendly.</p><p>It never goes down.</p><p>We love our customers.</p>`;
  const claims = extractClaims(storageToText(page));

  it('finds one claim per claim sentence and ignores plain sentences', () => {
    expect(claims.map((c) => c.text)).toEqual([
      'Our new engine is 2x faster than the old one',
      'Trusted by 500+ teams worldwide',
      'We are SOC 2 Type II certified',
      'Our cloud is eco-friendly',
      'It never goes down',
    ]);
  });

  it('types claims and flags generic environmental wording as high risk', () => {
    expect(claims[0].types).toContain('COMPARATIVE');
    expect(claims[1].types).toEqual(['QUANTITATIVE']);
    expect(claims[2].types).toEqual(['CERTIFICATION']);
    expect(claims[3]).toMatchObject({ types: ['ENVIRONMENTAL'], highRisk: true });
    expect(claims[4].types).toEqual(['ABSOLUTE']);
  });

  it('detects 100% guarantees', () => {
    expect(extractClaims('We offer 100% uptime for every plan.')[0].types).toContain('ABSOLUTE');
  });

  it('gives stable ids regardless of case and trailing punctuation', () => {
    expect(claimId('Trusted by 500+ teams.')).toBe(claimId('trusted by 500+ teams'));
  });
});

describe('verdicts', () => {
  const now = Date.parse('2026-12-15T00:00:00Z');
  const link: EvidenceLink = { kind: 'jira', ref: 'MKT-1', linkedAt: '2026-11-01T00:00:00Z', linkedBy: 'u', ttlDays: 180 };

  it('is UNSUPPORTED with no evidence', () => {
    expect(decideVerdict([], { highRisk: false }).verdict).toBe('UNSUPPORTED');
  });
  it('is SUBSTANTIATED with fresh, done evidence', () => {
    const e = evaluateEvidence(link, { exists: true, done: true, producedAt: '2026-10-01T00:00:00Z' }, now);
    expect(decideVerdict([e], { highRisk: false }).verdict).toBe('SUBSTANTIATED');
  });
  it('is STALE when evidence is reopened or expired', () => {
    const reopened = evaluateEvidence(link, { exists: true, done: false, status: 'Reopened', producedAt: '2026-10-01T00:00:00Z' }, now);
    const expired = evaluateEvidence(link, { exists: true, done: true, producedAt: '2025-01-01T00:00:00Z' }, now);
    expect(decideVerdict([reopened], { highRisk: false }).reasons[0]).toMatch(/not done/);
    expect(decideVerdict([expired], { highRisk: false }).reasons[0]).toMatch(/days old/);
  });
  it('caps high-risk claims at STALE until justified', () => {
    const e = evaluateEvidence(link, { exists: true, done: true, producedAt: '2026-10-01T00:00:00Z' }, now);
    expect(decideVerdict([e], { highRisk: true }).verdict).toBe('STALE');
    expect(decideVerdict([e], { highRisk: true, justification: 'LCA report 2026' }).verdict).toBe('SUBSTANTIATED');
  });
  it('clears a page only when every claim is substantiated', () => {
    expect(summarise(['SUBSTANTIATED', 'SUBSTANTIATED']).cleared).toBe(true);
    expect(summarise(['SUBSTANTIATED', 'STALE']).cleared).toBe(false);
    expect(summarise([]).cleared).toBe(false);
  });
});

describe('teamwork graph client', () => {
  const ok = (body: unknown, status = 200) => ({ status, json: async () => body });

  it('rejects unnamed or wrongly prefixed operations', () => {
    expect(() => assertNamedOperation('{ x }')).toThrow(/named/);
    expect(() => assertNamedOperation('query other_x { x }')).toThrow(/substantiate_/);
  });
  it('treats HTTP 200 with errors as failure', async () => {
    await expect(twgQuery('query substantiate_x { x }', {}, async () => ok({ errors: [{ message: 'bad' }], data: null }))).rejects.toThrow(/GraphQL error: bad/);
  });
  it('retries 429 then succeeds', async () => {
    const req = vi.fn().mockResolvedValueOnce(ok({}, 429)).mockResolvedValueOnce(ok({ data: { a: 1 } }));
    await expect(twgQuery('query substantiate_x { x }', {}, req)).resolves.toEqual({ a: 1 });
    expect(req).toHaveBeenCalledTimes(2);
  });
  it('paginates with first=25 and after cursors', async () => {
    const req = vi
      .fn()
      .mockResolvedValueOnce(ok({ data: { c: { edges: [{ node: 1 }], pageInfo: { hasNextPage: true, endCursor: 'A' } } } }))
      .mockResolvedValueOnce(ok({ data: { c: { edges: [{ node: 2 }], pageInfo: { hasNextPage: false } } } }));
    await expect(twgPaginate('query substantiate_x { x }', {}, 'c', 4, req)).resolves.toEqual([1, 2]);
    expect(req.mock.calls[1][1]).toMatchObject({ first: 25, after: 'A' });
  });
});

describe('evidence search fallback', async () => {
  const { buildKeywordJql, keywords, rankByOverlap } = await import('../src/owners');
  it('ORs keywords so a brand name does not hide evidence', () => {
    const kws = keywords('Northwind is SOC 2 Type II certified.');
    expect(buildKeywordJql(kws)).toBe('(summary ~ "northwind" OR summary ~ "soc" OR summary ~ "type" OR summary ~ "certified")');
  });
  it('ranks by shared keywords and drops non-matches', () => {
    const kws = keywords('Our new query engine is 2x faster than the previous release.');
    const ranked = rankByOverlap([
      { key: 'A', summary: 'Release party planning' },
      { key: 'B', summary: 'Benchmark: query engine 4.0 vs 3.x' },
      { key: 'C', summary: 'Office snacks' },
    ], kws);
    expect(ranked.map((r) => r.key)).toEqual(['B', 'A']);
  });
});

describe('Teamwork Graph ARIs', async () => {
  const { pageAri, userAri } = await import('../src/twg');
  it('includes the site cloud id in Confluence page ARIs', () => {
    expect(pageAri('00000000-0000-4000-8000-000000000000', '1441802')).toBe('ari:cloud:confluence:00000000-0000-4000-8000-000000000000:page/1441802');
  });
  it('keeps identity ARIs site-less', () => {
    expect(userAri('abc')).toBe('ari:cloud:identity::user/abc');
  });
});

describe('owner filtering', async () => {
  const { isLikelyBot } = await import('../src/owners');
  it('drops bot and automation accounts but keeps people', () => {
    expect(['field-demo-bot', 'Automation for Jira', 'Release Bot', 'System'].map(isLikelyBot)).toEqual([true, true, true, true]);
    expect(['Alana Grant', 'Abbott Lee', 'Robotics Team Lead'].map(isLikelyBot)).toEqual([false, false, false]);
  });
});

describe('storage parsing of panels', async () => {
  const { storageToText, extractClaims } = await import('../src/claims');
  const adfPanel = '<td><ac:adf-extension><ac:adf-node type="panel"><ac:adf-attribute key="panel-type">note</ac:adf-attribute><ac:adf-content><p>We aspire to become the #1 leader for customer experience.</p></ac:adf-content></ac:adf-node><ac:adf-fallback><div class="panel"><p>We aspire to become the #1 leader for customer experience.</p></div></ac:adf-fallback></ac:adf-extension></td>';
  it('reads an ADF panel once, without its type label', () => {
    const text = storageToText(adfPanel);
    expect(text).not.toMatch(/\bnote\b/);
    expect(extractClaims(text).length).toBe(1);
  });
  it('keeps claims inside legacy info panels but drops code blocks', () => {
    const legacy = '<ac:structured-macro ac:name="info"><ac:parameter ac:name="title">Heads up</ac:parameter><ac:rich-text-body><p>Trusted by 500+ teams worldwide.</p></ac:rich-text-body></ac:structured-macro><ac:structured-macro ac:name="code"><ac:plain-text-body><![CDATA[// 100% guaranteed]]></ac:plain-text-body></ac:structured-macro>';
    const claims = extractClaims(storageToText(legacy));
    expect(claims.map((c) => c.text)).toEqual(['Trusted by 500+ teams worldwide']);
  });
});

describe('recent-work fallback JQL', async () => {
  const { recentWorkJql } = await import('../src/owners');
  it('targets owners without the text index and rejects unsafe ids', () => {
    expect(recentWorkJql(['60ad2d2a06bf0c006a42fa84', 'bad" OR 1=1'])).toBe(
      '(assignee in ("60ad2d2a06bf0c006a42fa84") OR reporter in ("60ad2d2a06bf0c006a42fa84")) ORDER BY updated DESC',
    );
    expect(recentWorkJql([])).toBe('updated >= -90d ORDER BY updated DESC');
  });
});

describe('sample home selection', async () => {
  const { pickHome } = await import('../src/atlassian');
  type P = { key: string; name: string; type?: string };
  const label = (p: P) => `${p.name} ${p.key}`;
  const sd = (p: P) => p.type === 'service_desk';
  it('prefers a marketing project that is not a service desk', () => {
    const projects = [
      { key: 'CLSD', name: 'Commercial Legal Service Desk', type: 'service_desk' },
      { key: 'CX', name: 'Core Experience', type: 'software' },
      { key: 'MC', name: 'Marketing Content', type: 'business' },
    ];
    expect(pickHome(projects, label, sd)?.key).toBe('MC');
  });
  it('skips poor fits, then falls back to the first item', () => {
    expect(pickHome([{ key: 'SD', name: 'Help', type: 'service_desk' }, { key: 'ENG', name: 'Eng', type: 'software' }], label, sd)?.key).toBe('ENG');
    expect(pickHome([{ key: 'SD', name: 'Help', type: 'service_desk' }], label, sd)?.key).toBe('SD');
    expect(pickHome([], label, sd)).toBeNull();
  });
});

describe('workflow walking', async () => {
  const { nextTransitionTowardsDone } = await import('../src/atlassian');
  const t = (id: string, to: string, cat: string) => ({ id, to: { id: to, statusCategory: { key: cat } } });
  it('goes straight to done when it can', () => {
    expect(nextTransitionTowardsDone([t('1', 'ip', 'indeterminate'), t('2', 'dn', 'done')], new Set())?.id).toBe('2');
  });
  it('moves forward through unvisited statuses and never loops back', () => {
    expect(nextTransitionTowardsDone([t('11', 'planning', 'indeterminate')], new Set())?.id).toBe('11');
    expect(nextTransitionTowardsDone([t('1', 'todo', 'new'), t('2', 'review', 'indeterminate')], new Set(['planning']))?.id).toBe('2');
    expect(nextTransitionTowardsDone([t('1', 'planning', 'indeterminate')], new Set(['planning']))).toBeNull();
  });
});
