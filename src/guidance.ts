/**
 * How to fix a claim that can't clear: what evidence proves it, and a narrower wording to use
 * meanwhile. Deterministic, per rule. Guidance, not legal advice.
 */

export interface Fix {
  /** What evidence would substantiate a claim of this kind. */
  evidence: string;
  /** How to narrow the wording so it says only what can be proven. */
  wording: string;
}

const FIXES: Record<string, Fix> = {
  'CMP-X': {
    evidence: 'A benchmark that names both products or releases, the workload, the hardware and the date.',
    wording: 'Say what was compared and on what: "2x faster than release 3.x on our 100 GB reference benchmark (March 2026)".',
  },
  'CMP-PCT': {
    evidence: 'A measurement with the baseline, sample size and method.',
    wording: 'Add the baseline and the measurement: "40% faster median load time than 3.x, measured on 200 loads".',
  },
  'CMP-THAN': {
    evidence: 'A like-for-like comparison against the named alternative.',
    wording: 'Name what you are compared with and in which respect, or drop the comparison.',
  },
  'SUP-RANK': {
    evidence: 'An independent ranking or market report, and its date.',
    wording: 'Cite the source: "Ranked #1 in <report>, <year>", or remove the ranking.',
  },
  'SUP-BEST': {
    evidence: 'Superlatives are hard to prove; you need a comparison against the whole market.',
    wording: 'Replace the superlative with a specific, measurable strength.',
  },
  'QNT-COUNT': {
    evidence: 'A dated count from your billing or product analytics.',
    wording: 'Add the date and the definition: "500+ active teams as of January 2027".',
  },
  'QNT-UPTIME': {
    evidence: 'Measured uptime for a stated period, or the SLA that commits to it.',
    wording: 'Say whether it is measured or committed: "99.99% uptime over the last 12 months" or "99.9% uptime SLA".',
  },
  'QNT-SAVE': {
    evidence: 'A study or customer measurement showing the saving, with its method.',
    wording: 'Add "up to", the conditions, and the source of the figure.',
  },
  'CRT-SOC': {
    evidence: 'The current SOC report from an independent auditor, with its period.',
    wording: 'Name the report and period: "SOC 2 Type II report for Jan–Dec 2026".',
  },
  'CRT-ISO': {
    evidence: 'A valid ISO certificate from an accredited body, with its scope and expiry.',
    wording: 'State the scope: "ISO 27001 certified for <scope>, certificate valid to <date>".',
  },
  'CRT-REG': {
    evidence: 'An assessment, attestation or legal review that covers the regulation.',
    wording: 'Prefer "supports <regulation> requirements" over "compliant" unless you have an attestation.',
  },
  'ENV-GEN': {
    evidence: 'Generic green claims need specific, verified environmental performance data.',
    wording: 'Replace the generic term with the measured fact: "powered by 100% renewable electricity since 2025 (supplier certificates)".',
  },
  'ENV-SUS': {
    evidence: 'Measured data (energy, emissions, recycled content) and how it was verified.',
    wording: 'Quantify it and say what it covers.',
  },
  ABS: {
    evidence: 'Absolute promises are almost never provable; you need a contractual commitment.',
    wording: 'Replace absolutes with what you commit to: "backed by a 99.9% uptime SLA" instead of "never goes down".',
  },
};

/** One fix per rule the claim triggered, most specific first (absolutes and superlatives last). */
export function fixesFor(ruleIds: string[]): Array<Fix & { ruleId: string }> {
  const order = (id: string) => (id === 'ABS' || id.startsWith('SUP') ? 1 : 0);
  return [...new Set(ruleIds)]
    .filter((id) => FIXES[id])
    .sort((a, b) => order(a) - order(b))
    .map((ruleId) => ({ ruleId, ...FIXES[ruleId] }));
}

/** Why the claim type matters, in one line, for the panel and the agent. */
export const WHY: Record<string, string> = {
  COMPARATIVE: 'Comparisons must be verifiable against what they compare with.',
  SUPERLATIVE: 'Superlatives are claims about the whole market and are hard to substantiate.',
  QUANTITATIVE: 'Numbers are read as precise facts, so they need a dated source.',
  CERTIFICATION: 'Certifications expire and have a scope; customers rely on them in procurement.',
  ENVIRONMENTAL: 'The EU bans generic environmental claims without recognised proof (Directive 2024/825).',
  ABSOLUTE: 'Absolute promises ("never", "guaranteed", "100%") are taken literally by customers and regulators.',
};
