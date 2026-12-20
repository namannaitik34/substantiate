import { createHash } from 'crypto';

/** Deterministic claim extraction. No LLM: the same text always yields the same claims. */

export type ClaimType =
  | 'COMPARATIVE'
  | 'SUPERLATIVE'
  | 'QUANTITATIVE'
  | 'CERTIFICATION'
  | 'ENVIRONMENTAL'
  | 'ABSOLUTE';

export interface Rule {
  id: string;
  type: ClaimType;
  pattern: RegExp;
  highRisk?: boolean;
  label: string;
}

export const RULES: Rule[] = [
  { id: 'CMP-X', type: 'COMPARATIVE', label: 'Multiplier comparison', pattern: /\b\d+(\.\d+)?\s?(x|×)\s+(faster|cheaper|more|better|less|fewer|quicker|smaller)\b/i },
  { id: 'CMP-PCT', type: 'COMPARATIVE', label: 'Percentage comparison', pattern: /\b\d+(\.\d+)?\s?%\s+(faster|cheaper|more|less|fewer|lower|higher|better|reduction|increase|improvement)\b/i },
  { id: 'CMP-THAN', type: 'COMPARATIVE', label: 'Comparison with others', pattern: /\b(faster|cheaper|better|safer|easier|more\s+\w+|less\s+\w+)\s+than\b/i },
  { id: 'SUP-RANK', type: 'SUPERLATIVE', label: 'Ranking claim', pattern: /(#\s?1\b|\bnumber\s+one\b|\bno\.\s?1\b)/i },
  { id: 'SUP-BEST', type: 'SUPERLATIVE', label: 'Superlative', pattern: /\b(the\s+)?(best|fastest|cheapest|safest|most\s+(secure|reliable|trusted|accurate|advanced|popular)|industry[- ]leading|world[- ]class|market[- ]leading|leading)\b/i },
  { id: 'QNT-COUNT', type: 'QUANTITATIVE', label: 'Customer or usage count', pattern: /\b\d[\d,.]*\s?(\+|k\+|m\+)?\s+(customers|teams|users|companies|organi[sz]ations|downloads|installs|developers)\b/i },
  { id: 'QNT-UPTIME', type: 'QUANTITATIVE', label: 'Uptime or accuracy figure', pattern: /\b\d{2,3}(\.\d+)?\s?%\s+(uptime|availability|accuracy|precision|satisfaction|of\s+customers)\b/i },
  { id: 'QNT-SAVE', type: 'QUANTITATIVE', label: 'Savings figure', pattern: /\b(saves?|cuts?|reduces?)\s+(up\s+to\s+)?\$?\d[\d,.]*\s?(%|hours?|minutes?|days?|k)?\b/i },
  { id: 'CRT-SOC', type: 'CERTIFICATION', label: 'SOC report', pattern: /\bSOC\s?[123](\s+type\s+(i{1,2}|[12]))?\b/i },
  { id: 'CRT-ISO', type: 'CERTIFICATION', label: 'ISO certification', pattern: /\bISO[\s/-]?(IEC\s?)?\d{4,5}\b/i },
  { id: 'CRT-REG', type: 'CERTIFICATION', label: 'Regulatory compliance', pattern: /\b(HIPAA|GDPR|PCI[\s-]?DSS|FedRAMP|CCPA)([\s-](compliant|certified|ready))?\b/i },
  { id: 'ENV-GEN', type: 'ENVIRONMENTAL', label: 'Generic environmental claim', highRisk: true, pattern: /\b(eco[- ]?friendly|environmentally\s+friendly|green(er)?\s+(product|choice|solution|cloud)|climate[- ](neutral|positive|friendly)|carbon[- ](neutral|negative|free)|net[- ]zero|nature[- ]friendly|biodegradable|planet[- ]friendly)\b/i },
  { id: 'ENV-SUS', type: 'ENVIRONMENTAL', label: 'Sustainability claim', pattern: /\b(sustainabl[ey]|renewable|recycled|low[- ]carbon|emissions?)\b/i },
  { id: 'ABS', type: 'ABSOLUTE', label: 'Absolute or guarantee', pattern: /(\b(guaranteed?|never\s+(fails?|loses?|goes\s+down)|risk[- ]free|zero\s+(downtime|risk|errors?)|always\s+(on|available))\b|\b100\s?%)/i },
];

export interface ExtractedClaim {
  id: string;
  text: string;
  types: ClaimType[];
  ruleIds: string[];
  highRisk: boolean;
}

/** Confluence storage format (XHTML) to plain text, keeping sentence boundaries. */
export function storageToText(storage: string): string {
  return storage
    // Drop macro/ADF metadata and duplicate fallbacks; keep the prose inside panels and rich-text bodies.
    .replace(/<ac:adf-fallback>[\s\S]*?<\/ac:adf-fallback>/gi, ' ')
    .replace(/<ac:adf-attribute\b[^>]*>[\s\S]*?<\/ac:adf-attribute>/gi, ' ')
    .replace(/<ac:parameter\b[^>]*>[\s\S]*?<\/ac:parameter>/gi, ' ')
    .replace(/<ac:plain-text-body>[\s\S]*?<\/ac:plain-text-body>/gi, ' ')
    .replace(/<(br|\/p|\/li|\/h[1-6]|\/tr|\/td|\/th|\/div)\s*\/?>/gi, '. ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&rsquo;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"#“])|(?:\.\s*){2,}/)
    .map((s) => s.replace(/^[.\s]+|[\s.]+$/g, '').trim())
    .filter((s) => s.length >= 8 && /[a-z]/i.test(s));
}

export const normalise = (s: string) =>
  s.toLowerCase().replace(/[“”"']/g, '').replace(/\s+/g, ' ').replace(/[.!?\s]+$/, '').trim();

export const claimId = (sentence: string) =>
  createHash('sha256').update(normalise(sentence)).digest('hex').slice(0, 12);

export function extractClaims(text: string): ExtractedClaim[] {
  const seen = new Set<string>();
  const out: ExtractedClaim[] = [];
  for (const sentence of splitSentences(text)) {
    const hits = RULES.filter((r) => r.pattern.test(sentence));
    if (!hits.length) continue;
    const id = claimId(sentence);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      text: sentence,
      types: [...new Set(hits.map((h) => h.type))],
      ruleIds: hits.map((h) => h.id),
      highRisk: hits.some((h) => h.highRisk),
    });
  }
  return out;
}
