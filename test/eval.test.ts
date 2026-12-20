import { describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { extractClaims } from '../src/claims';
import { buildReceipt, verifyReceipt } from '../src/receipts';

interface Item { text: string; claim: boolean; types: string[] }
const corpus: { items: Item[] } = JSON.parse(readFileSync(join(__dirname, '../eval/claims-corpus.json'), 'utf8'));

describe('extractor evaluation on the labelled corpus', () => {
  let tp = 0, fp = 0, fn = 0, tn = 0, typeHits = 0, typeTotal = 0;
  const misses: string[] = [];
  for (const it of corpus.items) {
    const got = extractClaims(it.text)[0];
    if (it.claim && got) {
      tp++;
      for (const t of it.types) { typeTotal++; if (got.types.includes(t as any)) typeHits++; else misses.push(`type ${t} missed: ${it.text}`); }
    } else if (it.claim && !got) { fn++; misses.push(`missed claim: ${it.text}`); }
    else if (!it.claim && got) { fp++; misses.push(`false positive: ${it.text}`); }
    else tn++;
  }
  const precision = tp / (tp + fp);
  const recall = tp / (tp + fn);
  const typeAccuracy = typeHits / typeTotal;

  // Written so README/JUDGES.md can quote measured numbers, not hoped-for ones.
  writeFileSync(
    join(__dirname, '../eval/results.json'),
    JSON.stringify({ n: corpus.items.length, tp, fp, fn, tn, precision, recall, typeAccuracy, misses }, null, 2),
  );

  it('reports metrics', () => {
    console.log(`eval n=${corpus.items.length} precision=${precision.toFixed(3)} recall=${recall.toFixed(3)} typeAccuracy=${typeAccuracy.toFixed(3)}`);
    if (misses.length) console.log(misses.join('\n'));
  });
  it('keeps precision and recall at or above 0.9', () => {
    expect(precision).toBeGreaterThanOrEqual(0.9);
    expect(recall).toBeGreaterThanOrEqual(0.9);
  });
});

describe('clearance receipts', () => {
  const base = {
    pageId: '1', pageTitle: 'Launch', pageVersion: 3, approver: 'acc-1', createdAt: '2026-12-16T00:00:00.000Z',
    claims: [{ claimId: 'b', text: 'B', evidence: ['MKT-2', 'MKT-1'] }, { claimId: 'a', text: 'A', evidence: ['MKT-3'] }],
  };
  it('verifies an untouched receipt', () => {
    expect(verifyReceipt(buildReceipt(base)).valid).toBe(true);
  });
  it('is order-independent for claims and evidence', () => {
    const reordered = { ...base, claims: [{ claimId: 'a', text: 'A', evidence: ['MKT-3'] }, { claimId: 'b', text: 'B', evidence: ['MKT-1', 'MKT-2'] }] };
    expect(buildReceipt(reordered).hash).toBe(buildReceipt(base).hash);
  });
  it('detects tampering with evidence, version or approver', () => {
    const r = buildReceipt(base);
    expect(verifyReceipt({ ...r, pageVersion: 4 }).valid).toBe(false);
    expect(verifyReceipt({ ...r, approver: 'someone-else' }).valid).toBe(false);
    expect(verifyReceipt({ ...r, claims: [{ ...r.claims[0], evidence: ['MKT-9'] }, r.claims[1]] }).valid).toBe(false);
  });
});
