/**
 * Round 11 fix 1: small pure helpers shared by the VGM / EGM / IGM screens and prints.
 * Kept free of React so every rule can be unit-tested.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Dates
// ─────────────────────────────────────────────────────────────────────────────

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function monthIndex(name: string): number {
  const i = MONTHS.findIndex(m => name.slice(0, 3).toLowerCase() === m.toLowerCase());
  return i;
}

/** Parses DD-MM-YYYY, DD/MM/YYYY, YYYY-MM-DD and DD-MON-YYYY into a local date (time 00:00). */
export function parseManifestDate(raw?: string | null): Date | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return validDate(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  m = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2,4})/.exec(s);
  if (m) {
    const y = Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3]);
    return validDate(y, Number(m[2]) - 1, Number(m[1]));
  }
  m = /^(\d{1,2})[-/. ]([A-Za-z]{3,9})[-/. ,]*(\d{2,4})/.exec(s);
  if (m) {
    const mi = monthIndex(m[2]);
    if (mi < 0) return null;
    const y = Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3]);
    return validDate(y, mi, Number(m[1]));
  }
  return null;
}

function validDate(y: number, mi: number, d: number): Date | null {
  const dt = new Date(y, mi, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mi || dt.getDate() !== d) return null;
  return dt;
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Whole calendar days from `from` to `to` (to - from). */
export function wholeDaysBetween(from: Date, to: Date): number {
  const ms = startOfDay(to).getTime() - startOfDay(from).getTime();
  return Math.round(ms / 86400000);
}

/** True when the sailed date is after today (a vessel cannot have sailed in the future). */
export function isFutureSailedDate(sailed?: string | null, now: Date = new Date()): boolean {
  const d = parseManifestDate(sailed);
  if (!d) return false;
  return wholeDaysBetween(now, d) > 0;
}

/** What the save of an EGM sailed date should say, or null when it is fine. */
export function sailedDateProblem(sailed?: string | null, now: Date = new Date()): string | null {
  const raw = String(sailed || '').trim();
  if (!raw) return 'Enter the date the vessel sailed (DD-MMM-YYYY, e.g. 09-Dec-2026).';
  const d = parseManifestDate(raw);
  if (!d) return 'The sailed date is not a valid date. Use DD-MMM-YYYY, e.g. 09-Dec-2026.';
  if (isFutureSailedDate(raw, now)) return 'The sailed date cannot be in the future. Enter it once the vessel has actually sailed (ATD).';
  return null;
}

/** Days since sailing: > 0 sailed in the past, 0 today, < 0 future, null unknown. */
export function daysSinceSailed(sailed?: string | null, now: Date = new Date()): number | null {
  const d = parseManifestDate(sailed);
  if (!d) return null;
  return wholeDaysBetween(d, now);
}

export interface SailingBuckets {
  /** Sailed today or in the last 7 days. */
  within7: number;
  /** Sailed MORE than 7 days ago (statutory window already passed). */
  olderThan7: number;
  /** Date missing or not yet sailed. */
  notSailed: number;
}

/** Splits pending filings so that "older than 7 days" only counts sailings more than 7 days in the past. */
export function bucketSailings(sailedDates: Array<string | undefined | null>, now: Date = new Date()): SailingBuckets {
  const out: SailingBuckets = { within7: 0, olderThan7: 0, notSailed: 0 };
  for (const s of sailedDates) {
    const days = daysSinceSailed(s, now);
    if (days === null || days < 0) out.notSailed += 1;
    else if (days > 7) out.olderThan7 += 1;
    else out.within7 += 1;
  }
  return out;
}

/** "19-Dec-2026" */
export function formatDocDate(d: Date): string {
  return `${String(d.getDate()).padStart(2, '0')}-${MONTHS[d.getMonth()]}-${d.getFullYear()}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Vessel line parsing (IGM header)
// ─────────────────────────────────────────────────────────────────────────────

export interface ParsedVesselLine {
  vessel: string;
  voyage: string;
  /** DD-Mon-YYYY, or '' when the line carries no ETA. */
  eta: string;
}

/**
 * "MAERSK MC-KINNEY MOLLER V.650W - ETA MUNDRA 19-DEC-2026"
 *   -> { vessel: "MAERSK MC-KINNEY MOLLER", voyage: "650W", eta: "19-Dec-2026" }
 * Also copes with "VESSEL / 054W", "MV VESSEL VOY 054W", "VESSEL V054W ETA 12/12/2026".
 */
export function parseVesselLine(raw?: string | null): ParsedVesselLine {
  let text = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!text) return { vessel: '', voyage: '', eta: '' };

  // ETA: anything from the word ETA onwards; the first date in it is the ETA.
  let eta = '';
  const etaIdx = text.search(/\bETA\b/i);
  if (etaIdx >= 0) {
    const tail = text.slice(etaIdx);
    const dm = /(\d{1,2}[-/. ](?:[A-Za-z]{3,9}|\d{1,2})[-/. ,]*\d{2,4})/.exec(tail);
    if (dm) {
      const d = parseManifestDate(dm[1]);
      eta = d ? formatDocDate(d) : '';
    }
    text = text.slice(0, etaIdx);
  }
  // Drop trailing separators left behind ("... - ", " | ")
  text = text.replace(/[\s\-–—|,;:]+$/g, '').trim();

  // "VESSEL / 054W" (the screen's own display form)
  let voyage = '';
  const slash = /^(.*?)\s*\/\s*([A-Z0-9][A-Z0-9-]*)$/i.exec(text);
  if (slash && /\d/.test(slash[2])) {
    text = slash[1].trim();
    voyage = slash[2].toUpperCase();
  } else {
    const vm = /(?:^|\s)(?:VOYAGE|VOY\.?|V\.?)\s*[:#.]?\s*([0-9][A-Z0-9-]*|[A-Z]{1,3}[0-9][A-Z0-9-]*)\s*$/i.exec(text);
    if (vm) {
      voyage = vm[1].toUpperCase();
      text = text.slice(0, vm.index).trim();
    }
  }

  const vessel = text
    .replace(/^(?:M\/?V|MV|M\.V\.)\s+/i, '')
    .replace(/[\s\-–—|,;:]+$/g, '')
    .trim()
    .toUpperCase();
  return { vessel, voyage, eta };
}

// ─────────────────────────────────────────────────────────────────────────────
// IGM status and IEC
// ─────────────────────────────────────────────────────────────────────────────

/** A lodgment reference only counts when somebody entered a real one (not blank, not a placeholder). */
export function isRealLodgmentRef(ref?: string | null): boolean {
  const v = String(ref || '').trim();
  if (!v) return false;
  if (/^(pending|tbd|tba|n\/?a|na|none|nil|not\s*filed|draft|-+|—+|\?+)/i.test(v)) return false;
  if (/pending[-\s]?igm/i.test(v)) return false;
  return true;
}

export type ManifestFilingState = 'line-igm-received' | 'draft';

export interface ManifestFilingView {
  state: ManifestFilingState;
  /** "Line IGM no. received" | "Draft / Not filed" */
  label: string;
  /** Banner headline */
  banner: string;
  /** Tile text */
  tile: string;
}

/**
 * IGM status wording (Round 11c B1). The app cannot know that a manifest was lodged with Customs. A typed Line IGM
 * number only means a number was received, so the screen and the print say exactly that:
 *   real Line IGM number typed  -> "Line IGM no. received"
 *   nothing (or a placeholder)  -> "Draft / Not filed"
 * "Filed", "FILED PRE-ARRIVAL" and "LODGED" are never printed because of a typed number.
 */
export function igmFilingView(input: { status?: string; lodgmentRef?: string | null; arrivedAlready?: boolean }): ManifestFilingView {
  if (isRealLodgmentRef(input.lodgmentRef)) {
    return {
      state: 'line-igm-received',
      label: 'Line IGM no. received',
      banner: 'LINE IGM NO. RECEIVED',
      tile: 'LINE IGM NO. RECEIVED',
    };
  }
  return { state: 'draft', label: 'Draft / Not filed', banner: 'DRAFT · NOT FILED', tile: 'NOT FILED' };
}

/** "2026-12-19" for a Date (local calendar day). */
export function toIsoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * The real ETA date of an IGM record as YYYY-MM-DD, or '' when none can be read. Order: the saved ETA date, the ETA
 * text, then an ETA typed inside the vessel line that was pasted ("... V.650W - ETA MUNDRA 19-DEC-2026").
 */
export function igmEtaIso(rec: { etaDate?: string | null; eta?: string | null; vesselName?: string | null; vesselVoyage?: string | null }): string {
  const direct = parseManifestDate(rec.etaDate) || parseManifestDate(rec.eta);
  if (direct) return toIsoDay(direct);
  const fromLine = parseManifestDate(parseVesselLine(rec.vesselName || rec.vesselVoyage).eta) || parseManifestDate(parseVesselLine(rec.vesselVoyage).eta);
  return fromLine ? toIsoDay(fromLine) : '';
}

/** True when the ETA (YYYY-MM-DD) is today or within the next `days` days. */
export function arrivesWithinDays(etaIso: string, today: Date, days = 30): boolean {
  const d = parseManifestDate(etaIso);
  if (!d) return false;
  const diff = wholeDaysBetween(today, d);
  return diff >= 0 && diff <= days;
}

export type IecState = 'ok' | 'missing' | 'invalid';

export interface IecResult {
  state: IecState;
  /** Only an empty or wrongly formatted IEC is a problem. */
  flagged: boolean;
  message: string;
}

/** IEC is 10 letters/digits. Empty -> missing, anything else not 10 letters/digits -> invalid. */
export function checkIec(iec?: string | null): IecResult {
  const v = String(iec || '').replace(/\s+/g, '').toUpperCase();
  if (!v) return { state: 'missing', flagged: true, message: 'IEC missing' };
  if (!/^[A-Z0-9]{10}$/.test(v)) return { state: 'invalid', flagged: true, message: 'IEC must be 10 letters/digits' };
  return { state: 'ok', flagged: false, message: 'IEC format OK' };
}

// ─────────────────────────────────────────────────────────────────────────────
// VGM coverage for an EGM
// ─────────────────────────────────────────────────────────────────────────────

const normCntr = (c?: string) => String(c || '').replace(/\s+/g, '').toUpperCase();

/** A VGM counts as accepted for EGM Box 11 when it is Verified or later (Submitted, Acknowledged, or accepted by the terminal). */
export function isVgmAccepted(status?: string, terminalAcceptedAt?: string): boolean {
  return status === 'Acknowledged' || status === 'Verified' || status === 'Submitted to Line' || Boolean(terminalAcceptedAt);
}

export interface VgmCoverage {
  total: number;
  allAccepted: boolean;
  accepted: string[];
  missing: string[];
}

export function vgmCoverage(
  containerNumbers: Array<string | undefined>,
  declarations: Array<{ containerNumber: string; status?: string; terminalAcceptedAt?: string }>
): VgmCoverage {
  const wanted = Array.from(new Set(containerNumbers.map(normCntr).filter(Boolean)));
  const accepted: string[] = [];
  const missing: string[] = [];
  for (const c of wanted) {
    const ok = declarations.some(d => normCntr(d.containerNumber) === c && isVgmAccepted(d.status, d.terminalAcceptedAt));
    (ok ? accepted : missing).push(c);
  }
  return { total: wanted.length, allAccepted: wanted.length > 0 && missing.length === 0, accepted, missing };
}

// ─────────────────────────────────────────────────────────────────────────────
// Document number prefix (Part B 11)
// ─────────────────────────────────────────────────────────────────────────────

/** Prefixes that belong to the MAPS demo company only. */
export const RESERVED_DEMO_PREFIXES = ['MAPS', 'MAP', 'LANDO'];

export function isReservedDemoPrefix(prefix?: string | null): boolean {
  const v = String(prefix || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  // MAPSDO is the DO prefix the app derived from the demo name before a company set its own (Round 11c B6)
  return RESERVED_DEMO_PREFIXES.includes(v) || v.startsWith('LANDO') || v === 'MAPSDO' || v === 'MAPDO';
}

/**
 * The prefix to print on VGM / EGM / IGM / other documents.
 * - Demo company: its own setting, falling back to the HBL prefix, then MAPS.
 * - Any other company: ONLY its own document-prefix setting; never MAPS / LANDO; '' when not set yet.
 */
export function resolveDocPrefix(
  cfg: { docPrefix?: string; hblPrefix?: string; invoicePrefix?: string; quotePrefix?: string } | null | undefined,
  isDemoCompany: boolean
): string {
  const clean = (v?: string) => String(v || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const own = clean(cfg?.docPrefix);
  if (isDemoCompany) return own || clean(cfg?.hblPrefix) || 'MAPS';
  if (own && !isReservedDemoPrefix(own)) return own;
  // P6: the company saved one prefix in Settings (invoice, quote or HBL series): the IGM, EGM and VGM numbers use it too
  const saved = [cfg?.invoicePrefix, cfg?.quotePrefix, cfg?.hblPrefix].map(clean).find(v => v && !isReservedDemoPrefix(v));
  return saved || '';
}

/** Suggestion shown when a company has no prefix yet: the first letters of its name (never a reserved demo prefix). */
export function suggestDocPrefix(companyName?: string | null): string {
  const words = String(companyName || '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter(w => w && !['PVT', 'PRIVATE', 'LTD', 'LIMITED', 'LLP', 'INC', 'CO', 'COMPANY', 'THE', 'AND'].includes(w));
  if (words.length === 0) return '';
  let s = words.length === 1 ? words[0].slice(0, 4) : words.map(w => w[0]).join('').slice(0, 4);
  if (s.length < 2 && words[0].length >= 2) s = words[0].slice(0, 3);
  if (isReservedDemoPrefix(s)) s = words[0].slice(0, 3);
  if (isReservedDemoPrefix(s)) s = (words[0].slice(0, 2) + (words[0][4] || '')).trim();
  return isReservedDemoPrefix(s) ? '' : s;
}

/** What a user typed as their document prefix -> a safe 2-6 character prefix, '' when unusable for a non-demo company. */
export function cleanDocPrefixInput(raw: string | null | undefined, isDemoCompany: boolean): string {
  const v = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  if (v.length < 2) return '';
  if (!isDemoCompany && isReservedDemoPrefix(v)) return '';
  return v;
}

/**
 * Round 11c / R6: the prefix used on job numbers and marks. A company uses its own saved document prefix, then its
 * saved invoice / quote / HBL prefix. It is NEVER made from the company name; "JOB" until a prefix is saved.
 * Only the demo company may use MAPS.
 */
export function resolveJobPrefix(
  cfg: { docPrefix?: string; hblPrefix?: string; invoicePrefix?: string; quotePrefix?: string } | null | undefined,
  isDemoCompany: boolean,
  _companyName?: string | null
): string {
  const own = resolveDocPrefix(cfg, isDemoCompany);
  if (own) return own;
  if (isDemoCompany) return 'MAPS';
  for (const v of [cfg?.invoicePrefix, cfg?.quotePrefix, cfg?.hblPrefix]) {
    const c = String(v || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (c && !isReservedDemoPrefix(c)) return c;
  }
  return 'JOB';
}
