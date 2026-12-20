import { createHash } from 'crypto';

/** Clearance receipts: a hash anyone can recompute from the stored fields. */

export interface ReceiptClaim {
  claimId: string;
  text: string;
  evidence: string[]; // evidence refs, sorted
}

export interface Receipt {
  pageId: string;
  pageTitle: string;
  pageVersion: number;
  approver: string; // accountId
  createdAt: string; // ISO
  claims: ReceiptClaim[];
  hash: string;
}

export function canonical(r: Omit<Receipt, 'hash'>): string {
  const claims = [...r.claims]
    .sort((a, b) => a.claimId.localeCompare(b.claimId))
    .map((c) => `${c.claimId}:${[...c.evidence].sort().join(',')}`)
    .join(';');
  return [r.pageId, r.pageVersion, claims, r.approver, r.createdAt].join('|');
}

export const receiptHash = (r: Omit<Receipt, 'hash'>) => createHash('sha256').update(canonical(r)).digest('hex');

export function buildReceipt(r: Omit<Receipt, 'hash'>): Receipt {
  return { ...r, hash: receiptHash(r) };
}

export function verifyReceipt(r: Receipt): { valid: boolean; expected: string; actual: string } {
  const { hash, ...rest } = r;
  const expected = receiptHash(rest);
  return { valid: expected === hash, expected, actual: hash };
}
