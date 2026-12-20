// Pure helpers shared by the panel and the dashboard (unit-tested in test/ui-status.test.ts).

export type Verdict = 'SUBSTANTIATED' | 'STALE' | 'UNSUPPORTED';
export interface Counts { total: number; SUBSTANTIATED: number; STALE: number; UNSUPPORTED: number; cleared: boolean }
export type PageStatus = 'cleared' | 'edited' | 'ready' | 'blocked' | 'empty';

const RANK: Record<Verdict, number> = { UNSUPPORTED: 0, STALE: 1, SUBSTANTIATED: 2 };

/** Worst first: unsupported before stale before substantiated; high risk first within a verdict. */
export function sortClaims<T extends { verdict: Verdict; highRisk: boolean }>(claims: T[]): T[] {
  return claims
    .map((c, i) => ({ c, i }))
    .sort((a, b) => RANK[a.c.verdict] - RANK[b.c.verdict] || Number(b.c.highRisk) - Number(a.c.highRisk) || a.i - b.i)
    .map((x) => x.c);
}

/**
 * Where a page stands. A receipt only covers the version it was issued for: if the page has been
 * scanned at a newer version since, it was edited after clearance and needs another look.
 */
export function pageStatus(counts: Counts, pageVersion: number, latestReceiptVersion?: number): PageStatus {
  if (latestReceiptVersion !== undefined) return pageVersion > latestReceiptVersion ? 'edited' : 'cleared';
  if (!counts.total) return 'empty';
  return counts.cleared ? 'ready' : 'blocked';
}

export const STATUS_LABEL: Record<PageStatus, string> = {
  cleared: 'Cleared',
  edited: 'Edited since clearance',
  ready: 'Ready to clear',
  blocked: 'Blocked',
  empty: 'No claims',
};

/** Whole-percent share of substantiated claims across pages; 0 when there are none. */
export function substantiatedShare(rows: { counts: Counts }[]): number {
  const total = rows.reduce((n, r) => n + r.counts.total, 0);
  const ok = rows.reduce((n, r) => n + r.counts.SUBSTANTIATED, 0);
  return total ? Math.round((100 * ok) / total) : 0;
}

/** Latest receipt version per page. */
export function latestReceiptVersions(receipts: { pageId: string; pageVersion: number }[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of receipts) m.set(r.pageId, Math.max(m.get(r.pageId) ?? -Infinity, r.pageVersion));
  return m;
}
