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
  const raw = words.length === 1 ? words[0].slice(0, 4) : words.map(w => w[0]).join('').slice(0, 4);
  // Round 11 fix 1: MAPS / LANDO belong to the demo company only ("Mapstesting" must not become MAPS).
  if (['MAPS', 'LANDO'].includes(raw)) return words[0].slice(0, 3);
  return raw;
}

/** The MAPS demo defaults. A new company must never start on these. */
const DEMO_PREFIX_DEFAULTS = { hbl: 'MAPS', invoice: 'MAPS', quote: 'MAPS', doc: 'LANDO' };
const DEMO_SEQ_DEFAULTS = { hbl: 125, quote: 305, doc: 3632035 };

/**
 * Round 10: makes sure a NEW company's numbering config never carries MAPS / LANDO.
 * - A prefix that is empty, or still the demo default (MAPS / LANDO), becomes the company's own prefix
 *   made from its name/code, or stays blank when the company has none (the app then asks for it the first
 *   time a number is needed).
 * - A prefix the user typed themselves (userSet) is never replaced.
 * - Counters still at the demo starting numbers (125 / 305 / 3632035) restart at 1.
 */
export function normalizeNumberingForNewCompany<T extends {
  hblPrefix: string; invoicePrefix: string; quotePrefix: string; doPrefix: string;
  hblNextSeq: number; quoteNextSeq: number; doNextSeq: number;
}>(config: T, ownPrefix: string, userSet: boolean, nameDerived?: string): T {
  const own = (ownPrefix || '').trim().toUpperCase();
  // R6: a prefix that only came from the company NAME (an old auto-fill) is replaced by the company's saved prefix.
  const staleName = (cur: string) => Boolean(!userSet && nameDerived && own && own !== nameDerived.toUpperCase() && cur.toUpperCase() === nameDerived.toUpperCase());
  const fix = (v: string, demoDefault: string) => {
    const cur = (v || '').trim();
    if (!cur) return own;
    if (!userSet && cur.toUpperCase() === demoDefault) return own;
    if (staleName(cur)) return own;
    return v;
  };
  const doOwn = own ? `${own}DO` : '';
  const curDo = (config.doPrefix || '').trim();
  const nextDo = !curDo || (!userSet && curDo.toUpperCase() === DEMO_PREFIX_DEFAULTS.doc) || (nameDerived && staleName(curDo.replace(/DO$/i, ''))) ? doOwn : config.doPrefix;
  const resetSeq = (cur: number, demoStart: number) => (!userSet && cur === demoStart ? 1 : cur);
  return {
    ...config,
    hblPrefix: fix(config.hblPrefix, DEMO_PREFIX_DEFAULTS.hbl),
    invoicePrefix: fix(config.invoicePrefix, DEMO_PREFIX_DEFAULTS.invoice),
    quotePrefix: fix(config.quotePrefix, DEMO_PREFIX_DEFAULTS.quote),
    doPrefix: nextDo,
    hblNextSeq: resetSeq(config.hblNextSeq, DEMO_SEQ_DEFAULTS.hbl),
    quoteNextSeq: resetSeq(config.quoteNextSeq, DEMO_SEQ_DEFAULTS.quote),
    doNextSeq: resetSeq(config.doNextSeq, DEMO_SEQ_DEFAULTS.doc),
  };
}

const RESERVED_FOR_DEMO = ['MAPS', 'MAPSDO', 'LANDO'];

/**
 * R6: the prefix the company SAVED in Settings (invoice, quote, HBL or document prefix), never one made from its name.
 * When several differ, the one that is not the old name-derived value wins. '' when nothing usable is saved.
 */
export function pickSavedCompanyPrefix(
  config: { invoicePrefix?: string; quotePrefix?: string; hblPrefix?: string; docPrefix?: string },
  nameDerived = '',
  allowReserved = false
): string {
  const clean = (v?: string) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const cands = [config.invoicePrefix, config.quotePrefix, config.hblPrefix, config.docPrefix]
    .map(clean)
    .filter(v => v && (allowReserved || !RESERVED_FOR_DEMO.includes(v)));
  const derived = clean(nameDerived);
  return cands.find(v => v !== derived) || cands[0] || '';
}

/** The company base ("MT") of a Delivery Order prefix such as "MTDO"; a prefix that is only "DO" gives ''. */
export function stripDoSuffix(doPrefix?: string): string {
  const v = String(doPrefix || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return v.endsWith('DO') && v.length > 3 ? v.slice(0, -2) : v === 'DO' ? '' : v;
}

export type TypedSeriesKind = 'DO' | 'QTN';

/** R6: "MT/DO/26-27/0001", "MT/QTN/26-27/0001": one series per document type per financial year. */
export function buildTypedSeriesNumber(kind: TypedSeriesKind, prefix: string, fy: string, seq: number): string {
  const p = String(prefix || '').replace(/\/+$/, '');
  return `${p ? `${p}/` : ''}${kind}/${fy}/${String(seq).padStart(4, '0')}`;
}

export function parseTypedSeriesNumber(num: string, kind: TypedSeriesKind): { prefix: string; fy: string; seq: number } | null {
  const m = new RegExp(`^(.*?)/?${kind}/(\\d{2}-\\d{2})/(\\d{3,})$`, 'i').exec((num || '').trim());
  if (!m) return null;
  return { prefix: m[1], fy: m[2], seq: Number(m[3]) };
}

/** Next number of a typed series: the saved counter (only for the same FY), never lower than the highest used + 1. */
export function nextTypedSeq(
  usedNumbers: string[],
  kind: TypedSeriesKind,
  prefix: string,
  fy: string,
  counterSeq?: number,
  counterFy?: string
): number {
  let max = 0;
  const want = String(prefix || '').toUpperCase();
  for (const n of usedNumbers || []) {
    const p = parseTypedSeriesNumber(n, kind);
    if (p && p.fy === fy && p.prefix.toUpperCase() === want) max = Math.max(max, p.seq);
  }
  const counterApplies = counterFy === undefined || counterFy === fy;
  const fromCounter = counterApplies ? Math.max(1, Number(counterSeq) || 1) : 1;
  return Math.max(fromCounter, max + 1);
}

/** True when this company still has no prefix of its own for one of the four series. */
export function numberingPrefixMissing(config: { hblPrefix: string; invoicePrefix: string; quotePrefix: string; doPrefix: string }): boolean {
  return ![config.hblPrefix, config.invoicePrefix, config.quotePrefix, config.doPrefix].every(v => (v || '').trim());
}

/** Turns what the user typed into a safe prefix (2–6 letters/numbers) or '' when it is not usable. */
export function cleanTypedPrefix(raw: string | null | undefined): string {
  const v = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  return v.length >= 2 ? v : '';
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
