import { kvs, WhereConditions } from '@forge/kvs';
import type { ClaimType } from './claims';
import type { EvidenceLink } from './verdict';
import type { Receipt } from './receipts';

/** Evidence ledger in Forge KVS. */

export interface ClaimRecord {
  pageId: string;
  claimId: string;
  text: string;
  types: ClaimType[];
  ruleIds: string[];
  highRisk: boolean;
  firstSeenVersion: number;
  evidence: EvidenceLink[];
  justification?: string;
}

export interface PageIndex {
  pageId: string;
  title: string;
  version: number;
  lastScannedAt: string;
  counts: { total: number; SUBSTANTIATED: number; STALE: number; UNSUPPORTED: number; cleared: boolean };
}

const claimKey = (pageId: string, claimId: string) => `claim:${pageId}:${claimId}`;
const pageKey = (pageId: string) => `page:${pageId}`;

async function listByPrefix<T>(prefix: string, cap = 500): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | undefined;
  do {
    let q = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(100);
    if (cursor) q = q.cursor(cursor);
    const page = await q.getMany<T>();
    out.push(...page.results.map((r) => r.value));
    cursor = page.nextCursor;
  } while (cursor && out.length < cap);
  return out;
}

export const getClaim = (pageId: string, claimId: string) => kvs.get<ClaimRecord>(claimKey(pageId, claimId));
export const putClaim = (c: ClaimRecord) => kvs.set(claimKey(c.pageId, c.claimId), c);
export const listPageClaims = (pageId: string) => listByPrefix<ClaimRecord>(`claim:${pageId}:`);
export const listAllClaims = () => listByPrefix<ClaimRecord>('claim:', 2000);

export const putPageIndex = (p: PageIndex) => kvs.set(pageKey(p.pageId), p);
export const listPageIndex = () => listByPrefix<PageIndex>('page:');

// Receipts: key sorts by time within a page.
export const putReceipt = (r: Receipt) => kvs.set(`receipt:${r.pageId}:${Date.parse(r.createdAt)}`, r);
export const listReceipts = (pageId?: string) => listByPrefix<Receipt>(pageId ? `receipt:${pageId}:` : 'receipt:');

export interface SeedState {
  pageId: string;
  pageUrl?: string;
  reportPageId?: string;
  projectKey: string;
  evidenceKind?: 'jira' | 'confluence';
  issues: Record<string, string>;
  createdAt: string;
}
export const getSeedState = () => kvs.get<SeedState>('seed:state');
export const putSeedState = (s: SeedState) => kvs.set('seed:state', s);
