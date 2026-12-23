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
  if (['MAPS', 'MAP', 'LANDO'].includes(raw)) return words[0].slice(0, 3) === 'MAP' ? words[0].slice(0, 2) : words[0].slice(0, 3);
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

const RESERVED_FOR_DEMO = ['MAPS', 'MAP', 'MAPSDO', 'MAPDO', 'LANDO'];
/** Round 11c fix 4 (A4): MAP and MAPS are also blocked as the prefix of any company other than the original MAPS company. */
export const BLOCKED_COMPANY_PREFIXES = ['MAP', 'MAPS', 'MAPDO', 'MAPSDO', 'LANDO'];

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

export type TypedSeriesKind = 'DO' | 'QTN' | 'SI' | 'LR' | 'TRIP' | 'RCPT' | 'IGM';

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

/** Turns what the user typed into a safe prefix (2 to 4 letters) or '' when it is not usable. */
export function cleanTypedPrefix(raw: string | null | undefined): string {
  const v = String(raw || '').toUpperCase().replace(/[^A-Z]/g, '');
  return v.length >= 2 && v.length <= 4 ? v : '';
}

/**
 * Round 11c fix 4 (A4): the one check for a company's short numbering prefix, used by the first-time question and by
 * Settings. 2 to 4 letters; MAP, MAPS (and LANDO) only for the original MAPS company.
 */
export function validateCompanyPrefix(raw: string | null | undefined, isOriginalMapsCompany: boolean): { ok: boolean; prefix: string; message: string } {
  const letters = String(raw || '').toUpperCase().replace(/[^A-Z]/g, '');
  if (letters.length < 2 || letters.length > 4) {
    return { ok: false, prefix: '', message: 'Type 2 to 4 letters, for example MT.' };
  }
  if (!isOriginalMapsCompany && BLOCKED_COMPANY_PREFIXES.includes(letters)) {
    return { ok: false, prefix: '', message: 'MAP and MAPS belong to the original MAPS company. Choose your own 2 to 4 letter prefix.' };
  }
  return { ok: true, prefix: letters, message: '' };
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
 * Round 11c fix 4 (A3): ONE series per company per financial year. The highest running number is looked up across
 * EVERY invoice of the company in that year, whatever prefix the older rows used (MAP/26-27/0002 and MAPS/26-27/0002
 * are the same running number 0002), so a number is never handed out twice.
 */
export function highestUsedSeqAnyPrefix(usedNumbers: string[], fy: string, isCreditNote: boolean): number {
  let max = 0;
  for (const n of usedNumbers || []) {
    const p = parseSeriesNumber(n);
    if (p && p.fy === fy && p.isCreditNote === isCreditNote) max = Math.max(max, p.seq);
  }
  return max;
}

/** The invoice numbers of the same year and series that already carry this running number (any prefix). */
export function numbersUsingRunningSeq(usedNumbers: string[], fy: string, isCreditNote: boolean, seq: number): string[] {
  return (usedNumbers || []).filter(n => {
    const p = parseSeriesNumber(n);
    return Boolean(p && p.fy === fy && p.isCreditNote === isCreditNote && p.seq === seq);
  });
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
  return Math.max(fromCounter, highestUsedSeqAnyPrefix(usedNumbers, fy, isCreditNote) + 1);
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
  // A3: the running number is unique for the whole financial year, whatever prefix an older invoice carried
  const sameRunning = numbersUsingRunningSeq(usedNumbers, parsed.fy, parsed.isCreditNote, parsed.seq);
  if (sameRunning.length > 0) {
    return `Running number ${String(parsed.seq).padStart(4, '0')} of ${parsed.fy} is already used by ${sameRunning[0]}. Each running number can be used only once in a financial year.`;
  }
  return null;
}

/** Fix 9 (B4): the counter fields of each new series in DocumentNumberingConfig. */
export const EXTRA_SERIES_FIELDS = {
  SI: { next: 'siNextSeq', fy: 'siSeqFy', label: 'Shipping Instruction' },
  LR: { next: 'lrNextSeq', fy: 'lrSeqFy', label: 'Lorry Receipt (LR / bilty)' },
  TRIP: { next: 'tripNextSeq', fy: 'tripSeqFy', label: 'Trucking trip' },
  RCPT: { next: 'receiptNextSeq', fy: 'receiptSeqFy', label: 'Payment receipt' },
  IGM: { next: 'igmNextSeq', fy: 'igmSeqFy', label: 'Import General Manifest (IGM)' },
} as const;
export type ExtraSeriesKind = keyof typeof EXTRA_SERIES_FIELDS;

/** The company prefix for these series: the document prefix, else the saved invoice / quote / HBL prefix. Never invented. */
export function extraSeriesPrefix(cfg: { docPrefix?: string; invoicePrefix?: string; quotePrefix?: string; hblPrefix?: string }, allowReserved = false): string {
  const doc = String(cfg.docPrefix || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return doc || pickSavedCompanyPrefix(cfg, '', allowReserved);
}

/** Next number of a new series (pure, so it is tested): number + the counter values to save. */
export function nextExtraSeriesNumber(
  kind: ExtraSeriesKind,
  cfg: Record<string, any>,
  usedNumbers: string[],
  fy: string,
  allowReserved = false,
): { number: string; patch: Record<string, any>; prefix: string } {
  const f = EXTRA_SERIES_FIELDS[kind];
  const prefix = extraSeriesPrefix(cfg, allowReserved);
  const seq = nextTypedSeq(usedNumbers, kind, prefix, fy, cfg[f.next], cfg[f.fy]);
  return { number: buildTypedSeriesNumber(kind, prefix, fy, seq), patch: { [f.next]: seq + 1, [f.fy]: fy }, prefix };
}
