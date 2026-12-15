/**
 * I5: ONE invoice number series per financial year per tenant, e.g. MAPS/26-27/0001,
 * and credit notes in their OWN series, e.g. MAPS/26-27/CN/0001.
 * The next number is worked out from the numbers already used (cancelled ones stay used),
 * so a number can never be handed out twice, and a new financial year starts again at 0001.
 */

/** Neutral prefix used only when a company has not got one yet (never another company's name). */
export const NEUTRAL_DOC_PREFIX = 'DOC';

export function seriesPrefix(rawPrefix?: string): string {
  return (rawPrefix || NEUTRAL_DOC_PREFIX).replace(/\/+$/, '') || NEUTRAL_DOC_PREFIX;
}

/**
 * A neutral document prefix made from the company's OWN name (or code), e.g. "Acme Freight Pvt Ltd" -> "AF",
 * "Zenith" -> "ZENI". Returns '' when there is no name yet.
 */
export function derivePrefixFromName(name?: string): string {
  const words = String(name || '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter(w => w && !['PVT', 'PRIVATE', 'LTD', 'LIMITED', 'LLP', 'INC', 'CO', 'COMPANY', 'THE'].includes(w));
  if (words.length === 0) return '';
  if (words.length === 1) return words[0].slice(0, 4);
  return words.map(w => w[0]).join('').slice(0, 4);
}

export function buildSeriesNumber(prefix: string, fy: string, seq: number, isCreditNote: boolean): string {
  return `${seriesPrefix(prefix)}/${fy}/${isCreditNote ? 'CN/' : ''}${String(seq).padStart(4, '0')}`;
}

/** Parses "PREFIX/26-27/0001" or "PREFIX/26-27/CN/0001". Returns null for any other shape. */
export function parseSeriesNumber(num: string): { prefix: string; fy: string; isCreditNote: boolean; seq: number } | null {
  const m = /^(.+?)\/(\d{2}-\d{2})\/(CN\/)?(\d{4,})$/i.exec((num || '').trim());
  if (!m) return null;
  return { prefix: m[1], fy: m[2], isCreditNote: Boolean(m[3]), seq: Number(m[4]) };
}

export function highestUsedSeq(usedNumbers: string[], prefix: string, fy: string, isCreditNote: boolean): number {
  let max = 0;
  const want = seriesPrefix(prefix).toUpperCase();
  for (const n of usedNumbers || []) {
    const p = parseSeriesNumber(n);
    if (p && p.fy === fy && p.isCreditNote === isCreditNote && p.prefix.toUpperCase() === want) {
      max = Math.max(max, p.seq);
    }
  }
  return max;
}

/**
 * counterSeq = the running counter saved in settings, counterFy = the financial year that counter belongs to.
 * A counter from an older financial year is ignored (the new year restarts at 0001).
 */
export function nextSeriesSeq(
  usedNumbers: string[],
  prefix: string,
  fy: string,
  isCreditNote: boolean,
  counterSeq?: number,
  counterFy?: string
): number {
  const counterApplies = counterFy === undefined || counterFy === fy;
  const fromCounter = counterApplies ? Math.max(1, Number(counterSeq) || 1) : 1;
  return Math.max(fromCounter, highestUsedSeq(usedNumbers, prefix, fy, isCreditNote) + 1);
}

/** Returns a plain-English problem with a number being saved, or null when it is fine. */
export function validateSeriesNumber(
  num: string,
  opts: { prefix: string; fy: string; isCreditNote: boolean },
  usedNumbers: string[]
): string | null {
  const cleaned = (num || '').trim();
  const parsed = parseSeriesNumber(cleaned);
  const example = buildSeriesNumber(opts.prefix, opts.fy, 1, opts.isCreditNote);
  if (!parsed || parsed.fy !== opts.fy || parsed.prefix.toUpperCase() !== seriesPrefix(opts.prefix).toUpperCase()) {
    return `Number ${cleaned || '(blank)'} is not in this year's series. Use the format ${example}.`;
  }
  if (parsed.isCreditNote !== opts.isCreditNote) {
    return opts.isCreditNote
      ? `Credit notes use their own series (${example}), not the invoice series.`
      : `Invoices use the invoice series (${example}); the /CN/ series is only for credit notes.`;
  }
  if ((usedNumbers || []).some(n => (n || '').trim().toUpperCase() === cleaned.toUpperCase())) {
    return `Number ${cleaned} has already been used. Each invoice number can be used only once.`;
  }
  return null;
}
