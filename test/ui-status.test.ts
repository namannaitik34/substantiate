import { describe, expect, it } from 'vitest';
import { latestReceiptVersions, pageStatus, sortClaims, substantiatedShare } from '../static/ui/src/status';

const counts = (o: Partial<{ total: number; SUBSTANTIATED: number; STALE: number; UNSUPPORTED: number; cleared: boolean }>) =>
  ({ total: 0, SUBSTANTIATED: 0, STALE: 0, UNSUPPORTED: 0, cleared: false, ...o });

describe('UI status helpers', () => {
  it('sorts claims worst first, high risk first within a verdict, otherwise stable', () => {
    const out = sortClaims([
      { id: 'a', verdict: 'SUBSTANTIATED' as const, highRisk: false },
      { id: 'b', verdict: 'STALE' as const, highRisk: false },
      { id: 'c', verdict: 'UNSUPPORTED' as const, highRisk: false },
      { id: 'd', verdict: 'UNSUPPORTED' as const, highRisk: true },
      { id: 'e', verdict: 'STALE' as const, highRisk: false },
    ]);
    expect(out.map((c) => c.id)).toEqual(['d', 'c', 'b', 'e', 'a']);
  });

  it('flags pages edited after clearance', () => {
    const c = counts({ total: 2, SUBSTANTIATED: 2, cleared: true });
    expect(pageStatus(c, 3, 3)).toBe('cleared');
    expect(pageStatus(c, 4, 3)).toBe('edited');
    expect(pageStatus(c, 4)).toBe('ready');
    expect(pageStatus(counts({ total: 2, SUBSTANTIATED: 1, UNSUPPORTED: 1 }), 1)).toBe('blocked');
    expect(pageStatus(counts({}), 1)).toBe('empty');
  });

  it('computes the substantiated share and latest receipt per page', () => {
    expect(substantiatedShare([{ counts: counts({ total: 6, SUBSTANTIATED: 2 }) }, { counts: counts({ total: 1, SUBSTANTIATED: 1 }) }])).toBe(43);
    expect(substantiatedShare([])).toBe(0);
    const m = latestReceiptVersions([{ pageId: 'p', pageVersion: 1 }, { pageId: 'p', pageVersion: 3 }, { pageId: 'q', pageVersion: 2 }]);
    expect([m.get('p'), m.get('q'), m.get('r')]).toEqual([3, 2, undefined]);
  });
});
