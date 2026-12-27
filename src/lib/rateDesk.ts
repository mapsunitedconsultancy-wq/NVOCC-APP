/**
 * Fix 13 E: the Rate desk (pure: no React, no network). A shipping line's rate sheet in, checked rows out; one lane
 * searched; "Quote this" turned into the quote's own charge lines. No figure is guessed: a cell that cannot be read is an
 * error row, a missing exchange rate says "Rate not set".
 */
import type { CarrierRate } from '../types';
import type { QuotationChargeLine, QuotationCurrency } from '../types/v4Types';
import type { AiField, AiFields, AiRow } from '../../supabase/functions/_shared/aiSchemas';
import type { QuoteMarginRules, RateSheetMapping } from './fix13Types';
import { canonicalCarrierKey, canonicalCarrierName, canonicalScac } from './carrierLabel';
import { searchPorts, type PortEntry } from './portList';
import { portFromWords } from './readBasics';
import { newRecordId } from './recordIds';
import { statedEquipmentType } from './siExtractor';
import { formatDateStandard } from '../utils/systemClock';

export interface RateSurcharge { code: string; amount: number; currency: string }
export interface RateRow {
  id?: string; uploadId?: string; carrierName: string; carrierScac?: string; polCode: string; podCode: string; viaCode?: string; equipment: string;
  currency: string; baseFreight: number; surcharges: RateSurcharge[]; allIn: number; validFrom: string; validTo: string;
  transitDays?: number; freeDaysPol?: number; freeDaysPod?: number; service?: string; contractRef?: string; remarks?: string; sourceFile?: string; createdAt?: string;
}
export interface RateRowError { line: number; message: string; /** the port words that were not found, with the nearest ports */ portText?: string; suggestions?: PortEntry[] }
export const RATE_CURRENCIES = ['USD', 'EUR', 'AED', 'INR'] as const;
/** the sizes a quote can carry (QUOTATION_EQUIPMENT_TYPES) */
export const RATE_EQUIPMENT = ["20'GP", "40'GP", "40'HC", "45'HC", "20'RF", "40'RF", "20'OT", "40'FR"];

const s = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
/** The line's standard name when it is a known one (Maersk Line = Maersk); any other name as it was typed. */
export const lineName = (raw: string): string => (canonicalScac(raw) ? canonicalCarrierName(raw) : s(raw));
const round2 = (n: number) => Math.round(n * 100) / 100;
const pad = (n: number) => String(n).padStart(2, '0');

// ─── reading one cell ────────────────────────────────────────────────────────────────────────────

const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const isoOf = (y: number, m: number, d: number) => {
  const yy = y < 100 ? 2000 + y : y; const t = new Date(Date.UTC(yy, m - 1, d));
  return yy > 2000 && yy < 2100 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${yy}-${pad(m)}-${pad(d)}` : '';
};
/** A sheet's date as YYYY-MM-DD ('' = not a date). 05/12/2026 is read the Indian way (day first). */
export function sheetDate(raw: unknown): string {
  const t = s(raw); if (!t) return '';
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t); if (m) return isoOf(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-\s./]*([A-Za-z]{3,9})[-\s./,']*(\d{2,4})$/.exec(t);
  if (m) { const i = MON.indexOf(m[2].slice(0, 3).toLowerCase()); return i < 0 ? '' : isoOf(+m[3], i + 1, +m[1]); }
  m = /^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/.exec(t);
  if (m) { const i = MON.indexOf(m[1].slice(0, 3).toLowerCase()); return i < 0 ? '' : isoOf(+m[3], i + 1, +m[2]); }
  m = /^(\d{1,2})[-./](\d{1,2})[-./](\d{2,4})$/.exec(t); if (m) return isoOf(+m[3], +m[2], +m[1]);
  // an Excel date cell arrives as "Tue Dec 01 2026 05:30:00 GMT+0530 ..."
  if (/^[A-Z][a-z]{2} [A-Z][a-z]{2} \d{2} \d{4} /.test(t)) { const d = new Date(t.replace(/\s*\(.*\)$/, '')); return isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10); }
  return '';
}
/** "01-Dec-2026 to 31-Mar-2027" -> both dates; one date alone is the "valid till". */
export function sheetRange(raw: unknown): { from: string; to: string } {
  const t = s(raw).replace(/^(?:valid(?:ity)?)?\s*(?:from|till|until|up ?to|to)?\s*:?\s*/i, '');
  const parts = t.split(/\s*(?:\bto\b|\btill\b|\buntil\b|–|—|\s-\s|~)\s*/i).filter(Boolean);
  if (parts.length === 2) return { from: sheetDate(parts[0]), to: sheetDate(parts[1]) };
  return { from: '', to: sheetDate(t) };
}
/** "USD 1,250.00", "$450", "1250" -> number; blank -> null; words -> NaN. */
export function sheetAmount(raw: unknown): number | null {
  const t = s(raw); if (!t || /^[-–—]$/.test(t)) return null;
  const c = t.replace(/^(?:USD|US\$|EUR|AED|INR|Rs\.?|[$€₹])\s*/i, '').replace(/\s*(?:USD|EUR|AED|INR|\/-)$/i, '').replace(/,/g, '');
  return /^\d+(?:\.\d+)?$/.test(c) ? round2(Number(c)) : NaN;
}
const sheetDays = (raw: unknown): number | undefined => { const m = /^\s*(\d{1,3})(?:\.0+)?\s*(?:days?)?\s*$/i.exec(s(raw)); return m ? Number(m[1]) : undefined; };
const currencyOf = (raw: unknown): string => { const t = s(raw).toUpperCase(); return !t ? '' : /^(US\$|\$|USD)/.test(t) ? 'USD' : /^(€|EUR)/.test(t) ? 'EUR' : /^(₹|INR|RS)/.test(t) ? 'INR' : /^AED/.test(t) ? 'AED' : t; };
const sizeOf = (raw: unknown): string => {
  const t = s(raw).toUpperCase(); if (!/(?<!\d)(20|40|45)(?!\d)/.test(t)) return '';
  const size = /(?<!\d)(20|40|45)(?!\d)/.exec(t)![1];
  if (/\b(RF|RH|REEFER|REF)\b|(?:20|40|45)['’ ]*(?:RF|RH|HR)/.test(t)) return `${size}'RF`;
  if (/OT|OPEN/.test(t)) return `${size}'OT`;
  if (/FR|FLAT/.test(t)) return `${size}'FR`;
  return statedEquipmentType(t);
};

// ─── which column is what ────────────────────────────────────────────────────────────────────────

export const MAPPING_FIELDS: Array<{ key: string; label: string; need?: 'always' | 'rows' }> = [
  { key: 'pol', label: 'POL (loading port)', need: 'always' }, { key: 'pod', label: 'POD (discharge port)', need: 'always' }, { key: 'via', label: 'Via' },
  { key: 'equipment', label: 'Container size (one row per size)', need: 'rows' }, { key: 'baseFreight', label: 'Freight', need: 'rows' }, { key: 'currency', label: 'Currency' },
  { key: 'validity', label: 'Validity (from and till in one cell)' }, { key: 'validFrom', label: 'Valid from' }, { key: 'validTo', label: 'Valid till' },
  { key: 'transitDays', label: 'Transit days' }, { key: 'freeDaysPol', label: 'Free days at POL' }, { key: 'freeDaysPod', label: 'Free days at POD' },
  { key: 'service', label: 'Service' }, { key: 'contractRef', label: 'Contract no' }, { key: 'remarks', label: 'Remarks' },
];
const HEAD: Array<[string, RegExp]> = [
  ['freeDaysPol', /free.*(pol|origin|load)/i], ['freeDaysPod', /free/i],
  ['validity', /^valid(ity)?( period)?$/i], ['validFrom', /(valid|effective).*(from|start)|^(from date|effective( date)?)$/i], ['validTo', /(valid|expir).*(to|till|until|end)|expir|^valid (to|till)/i],
  ['pol', /^pol\b|port of loading|loading port|^origin( port)?$|^from$/i], ['pod', /^pod\b|port of discharge|discharge port|^destination( port)?$|^to$/i], ['via', /^via|t\/?s port|tranship/i],
  ['equipment', /^(equipment|container|size|cntr|eqpt?)( ?\/? ?(type|size))*$|size.*type/i], ['transitDays', /transit|^t\/?t\b/i], ['currency', /^(currency|curr?|ccy)$/i],
  ['baseFreight', /(ocean|base|basic|sea).*(freight|rate)|^(freight|rate|o\/?f|oft|bof)$/i], ['service', /service|^route/i], ['contractRef', /contract|quote (ref|no)|^sc\b|reference/i], ['remarks', /remark|note|comment/i],
];
const SURCHARGE = /^(BAF|CAF|PSS|LSS|EBS|GRI|ISPS|ENS|AMS|ACI|WRS|THC|OTHC|DTHC|DOC|BL|SEAL|MUC|ECA|IMO ?20\d\d|HWS|OWS|EIS|CSF|PCS|FAF|LSF|ERS|SURCHARGE.*|.* SURCHARGE)$/i;

/** Guess the header row and the columns. The person checks it; the line's saved mapping is used next time. */
export function guessMapping(rows: string[][], carrier: string): RateSheetMapping {
  let best: RateSheetMapping = { carrier, headerRow: 0, shape: 'rows', columns: {}, equipmentColumns: {}, surchargeColumns: {} }; let bestScore = 0;
  for (let r = 0; r < Math.min(rows.length, 20); r++) {
    const columns: Record<string, number> = {}; const equipmentColumns: Record<string, number> = {}; const surchargeColumns: Record<string, number> = {};
    (rows[r] || []).forEach((cell, i) => {
      const h = s(cell); if (!h || h.length > 40) return;
      const size = sizeOf(h);
      if (size && !/free|transit/i.test(h)) { if (equipmentColumns[size] === undefined) equipmentColumns[size] = i; return; }
      if (SURCHARGE.test(h)) { surchargeColumns[h.toUpperCase()] = i; return; }
      const hit = HEAD.find(([k, re]) => columns[k] === undefined && re.test(h));
      if (hit) columns[hit[0]] = i;
    });
    const score = Object.keys(columns).length + Object.keys(equipmentColumns).length + (columns.pol !== undefined && columns.pod !== undefined ? 5 : 0);
    if (score > bestScore) { bestScore = score; best = { carrier, headerRow: r, shape: Object.keys(equipmentColumns).length ? 'columns' : 'rows', columns, equipmentColumns, surchargeColumns }; }
  }
  return best;
}
/** The line's saved mapping still fits this file: every mapped header is in the same column as last time. */
export function mappingFits(rows: string[][], m: RateSheetMapping | null | undefined): boolean {
  if (!m) return false;
  const g = guessMapping(rows, m.carrier); const head = rows[m.headerRow] || [];
  const used = [...Object.values(m.columns), ...Object.values(m.equipmentColumns)];
  return used.length > 1 && used.every(i => s(head[i]) !== '') && g.headerRow === m.headerRow;
}
/** What the mapping still needs before rows can be read ('' = ready). */
export function mappingProblem(m: RateSheetMapping): string {
  const need = MAPPING_FIELDS.filter(f => (f.need === 'always' || (f.need === 'rows' && m.shape === 'rows')) && m.columns[f.key] === undefined).map(f => f.label);
  if (m.shape === 'columns' && !Object.keys(m.equipmentColumns).length) need.push('at least one container size column');
  return need.length ? `Choose the column for: ${need.join(', ')}.` : '';
}

// ─── checking rows ───────────────────────────────────────────────────────────────────────────────

interface RawRate {
  line: number; carrier: string; pol: string; pod: string; via?: string; equipment: string; currency: string; base: unknown; surcharges: Array<{ code: string; amount: unknown; currency?: string }>;
  from: string; to: string; transit?: unknown; freePol?: unknown; freePod?: unknown; service?: string; contract?: string; remarks?: string;
}
export interface RateContext { ports: PortEntry[]; /** filled while reading: the same port words are looked up once */ found?: Map<string, PortEntry | null>; /** port words -> code, chosen by the person for words that were not found */ portFixes?: Record<string, string>; sourceFile?: string }

function checkRate(raw: RawRate, ctx: RateContext): { row?: RateRow; error?: RateRowError } {
  const fail = (message: string, extra: Partial<RateRowError> = {}) => ({ error: { line: raw.line, message, ...extra } });
  const port = (text: string) => {
    const k = s(text).toUpperCase(); const had = ctx.found?.get(k); if (had !== undefined) return had;
    const fix = ctx.portFixes?.[k]; const hit = (fix && ctx.ports.find(p => p.code === fix)) || portFromWords(text, ctx.ports);
    ctx.found?.set(k, hit); return hit;
  };
  for (const [label, text] of [['POL', raw.pol], ['POD', raw.pod]] as const) {
    if (!s(text)) return fail(`${label} is empty`);
    if (!port(text)) return fail(`${label} "${s(text)}" is not in the port list`, { portText: s(text), suggestions: searchPorts(s(text).slice(0, 4), ctx.ports, { kinds: ['Seaport'], limit: 4 }) });
  }
  const size = sizeOf(raw.equipment);
  if (!size) return fail(`Container size "${s(raw.equipment) || 'empty'}" was not understood`);
  if (!RATE_EQUIPMENT.includes(size)) return fail(`${size} cannot be quoted here`);
  const currency = currencyOf(raw.currency);
  if (!currency) return fail('Currency is missing');
  if (!(RATE_CURRENCIES as readonly string[]).includes(currency)) return fail(`Currency ${currency} cannot be quoted here (USD, EUR, AED or INR)`);
  const base = sheetAmount(raw.base);
  if (base === null || Number.isNaN(base)) return fail(`Freight "${s(raw.base) || 'empty'}" is not a number`);
  if (!(base > 0)) return fail('Freight is zero');
  if (!raw.to) return fail('Validity is missing');
  if (!raw.from) return fail('"Valid from" is missing');
  if (raw.to < raw.from) return fail('"Valid till" is before "valid from"');
  const surcharges: RateSurcharge[] = [];
  for (const x of raw.surcharges) {
    const t = s(x.amount);
    if (!t || /^(incl(\.|uded|usive)?|nil|na|n\/a|[-–—])$/i.test(t)) continue;
    const n = sheetAmount(t);
    if (n === null || Number.isNaN(n)) return fail(`${x.code} "${t}" is not a number`);
    const ccy = currencyOf(x.currency) || currency;
    if (!(RATE_CURRENCIES as readonly string[]).includes(ccy)) return fail(`${x.code}: currency ${ccy} cannot be quoted here`);
    if (n > 0) surcharges.push({ code: s(x.code).toUpperCase().slice(0, 24) || 'SURCHARGE', amount: n, currency: ccy });
  }
  const pol = port(raw.pol)!.code; const pod = port(raw.pod)!.code;
  if (pol === pod) return fail('POL and POD are the same port');
  const carrierName = lineName(raw.carrier);
  if (!carrierName) return fail('Shipping line is missing');
  const viaCode = s(raw.via) ? port(raw.via!)?.code || s(raw.via).slice(0, 40) : undefined;
  return { row: {
    carrierName, ...(canonicalScac(raw.carrier) ? { carrierScac: canonicalScac(raw.carrier) } : {}), polCode: pol, podCode: pod, ...(viaCode ? { viaCode } : {}), equipment: size, currency, baseFreight: base, surcharges,
    allIn: round2(base + surcharges.filter(x => x.currency === currency).reduce((n, x) => n + x.amount, 0)), validFrom: raw.from, validTo: raw.to,
    ...(sheetDays(raw.transit) !== undefined ? { transitDays: sheetDays(raw.transit) } : {}), ...(sheetDays(raw.freePol) !== undefined ? { freeDaysPol: sheetDays(raw.freePol) } : {}), ...(sheetDays(raw.freePod) !== undefined ? { freeDaysPod: sheetDays(raw.freePod) } : {}),
    ...(s(raw.service) ? { service: s(raw.service) } : {}), ...(s(raw.contract) ? { contractRef: s(raw.contract) } : {}), ...(s(raw.remarks) ? { remarks: s(raw.remarks) } : {}), ...(ctx.sourceFile ? { sourceFile: ctx.sourceFile } : {}),
  } };
}
export interface RateParse { rows: RateRow[]; errors: RateRowError[] }

/** The sheet's lines as checked rates. `line` is the row number the person sees in Excel. */
export function parseRateSheet(sheet: string[][], m: RateSheetMapping, given: RateContext): RateParse {
  const ctx = { ...given, found: new Map<string, PortEntry | null>() };
  const out: RateParse = { rows: [], errors: [] };
  const problem = mappingProblem(m);
  if (problem) return { rows: [], errors: [{ line: m.headerRow + 1, message: problem }] };
  const def = m.defaults || {};
  for (let r = m.headerRow + 1; r < sheet.length; r++) {
    const row = sheet[r] || []; const at = (k: string) => (m.columns[k] === undefined ? '' : s(row[m.columns[k]]));
    const filled = row.filter(c => s(c)).length;
    if (!filled || (filled < 3 && !at('pod'))) continue; // a blank line or a footnote
    const range = sheetRange(at('validity'));
    const common = {
      line: r + 1, carrier: m.carrier, pol: at('pol'), pod: at('pod'), via: at('via'), currency: at('currency') || def.currency || '',
      from: sheetDate(at('validFrom')) || range.from || sheetDate(def.validFrom), to: sheetDate(at('validTo')) || range.to || sheetDate(def.validTo),
      surcharges: Object.entries(m.surchargeColumns).map(([code, i]) => ({ code, amount: row[i] })),
      transit: at('transitDays'), freePol: at('freeDaysPol'), freePod: at('freeDaysPod'), service: at('service'), contract: at('contractRef'), remarks: at('remarks'),
    };
    const sizes: Array<[string, unknown]> = m.shape === 'columns' ? Object.entries(m.equipmentColumns).map(([eq, i]) => [eq, row[i]]) : [[at('equipment'), at('baseFreight')]];
    const offered = m.shape === 'columns' ? sizes.filter(([, v]) => sheetAmount(v) !== null) : sizes; // an empty size column = not offered
    if (!offered.length) { out.errors.push({ line: r + 1, message: 'No freight on this line' }); continue; }
    const seen = new Set<string>();
    for (const [equipment, base] of offered) {
      const res = checkRate({ ...common, equipment, base }, ctx);
      if (res.row) out.rows.push(res.row);
      else if (!seen.has(res.error!.message)) { seen.add(res.error!.message); out.errors.push(res.error!); }
    }
  }
  return out;
}

/** Rows the AI read from a PDF rate sheet and a person accepted; the same checks as an Excel sheet. */
export function rowsFromRead(fields: AiFields, carrier: string, ctx: RateContext): RateParse {
  const v = (r: AiRow, k: string) => (r[k] as AiField | undefined)?.value ?? '';
  const out: RateParse = { rows: [], errors: [] };
  ((fields.rows as AiRow[]) || []).forEach((r, i) => {
    const res = checkRate({
      line: i + 1, carrier: s(v(r, 'carrier')) || carrier, pol: s(v(r, 'pol')), pod: s(v(r, 'pod')), via: s(v(r, 'via')), equipment: s(v(r, 'equipment')), currency: s(v(r, 'currency')), base: v(r, 'baseFreight'),
      surcharges: ((r.surcharges as AiRow[]) || []).map(x => ({ code: s(v(x, 'code')), amount: v(x, 'amount'), currency: s(v(x, 'currency')) })),
      from: sheetDate(v(r, 'validFrom')), to: sheetDate(v(r, 'validTo')), transit: v(r, 'transitDays'), freePol: v(r, 'freeDaysPol'), freePod: v(r, 'freeDaysPod'), remarks: s(v(r, 'remarks')),
    }, ctx);
    if (res.row) out.rows.push(res.row); else out.errors.push(res.error!);
  });
  return out;
}

/** "Move to the rate library": the old in-company list, field for field. */
export function rowsFromOldRates(old: CarrierRate[] | undefined, ports: PortEntry[]): RateParse {
  const out: RateParse = { rows: [], errors: [] };
  (old || []).forEach((r, i) => {
    const res = checkRate({
      line: i + 1, carrier: r.carrierName, pol: r.polCode, pod: r.podCode, equipment: r.equipmentType, currency: 'USD', base: r.baseFreightUSD,
      surcharges: [{ code: 'BAF', amount: r.bafUSD }, { code: 'CAF', amount: r.cafUSD }, { code: 'THC', amount: r.thcOriginINR, currency: 'INR' }, { code: 'DOC', amount: r.docFeeINR, currency: 'INR' }],
      from: sheetDate(r.validFrom), to: sheetDate(r.validTo), transit: r.transitDays, service: r.serviceRoute, contract: r.contractNo, remarks: Number(r.reliabilityScore) > 0 ? `Reliability ${r.reliabilityScore}%` : '',
    }, { ports, sourceFile: 'Older rates' });
    if (res.row) out.rows.push(res.row); else out.errors.push(res.error!);
  });
  return out;
}

// ─── money ───────────────────────────────────────────────────────────────────────────────────────

/** INR for one unit of a currency; 0 = the company has not set it. */
export type RateOf = (currency: string) => number;
export const RATE_NOT_SET = 'Rate not set';
/** The whole price of one container. null = an exchange rate is missing. */
export function allInOf(r: Pick<RateRow, 'currency' | 'baseFreight' | 'surcharges'>, rateOf: RateOf): { usd: number | null; inr: number | null } {
  const parts = [{ currency: r.currency, amount: r.baseFreight }, ...r.surcharges];
  const fx = (c: string) => (c === 'INR' ? 1 : Number(rateOf(c)) || 0);
  const inr = parts.every(p => fx(p.currency) > 0) ? parts.reduce((n, p) => n + p.amount * fx(p.currency), 0) : null;
  const usd = parts.every(p => p.currency === 'USD') ? parts.reduce((n, p) => n + p.amount, 0) : inr !== null && fx('USD') > 0 ? inr / fx('USD') : null;
  return { usd: usd === null ? null : round2(usd), inr: inr === null ? null : Math.round(inr) };
}

// ─── searching one lane ──────────────────────────────────────────────────────────────────────────

const daysTo = (fromIso: string, toIso: string) => Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);
/** "expires today", "expires in 3 days" within a week of the date; '' otherwise. */
export function expiryBadge(validTo: string, onDate: string): string {
  const d = daysTo(onDate, validTo);
  return d < 0 ? 'expired' : d === 0 ? 'expires today' : d <= 7 ? `expires in ${d} day${d === 1 ? '' : 's'}` : '';
}
export interface LaneQuery { polCode: string; podCode: string; equipment: string; onDate: string }
export interface LaneResult extends RateRow { allInUsd: number | null; allInInr: number | null; badge: string }
const onLane = (r: RateRow, q: LaneQuery) => r.polCode === q.polCode && r.podCode === q.podCode && r.equipment === q.equipment;
const newestFirst = (a: RateRow, b: RateRow) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')) || b.validFrom.localeCompare(a.validFrom);

/** One row per line and service, valid on that date (the newest sheet wins), cheapest first; no rupee rate = last. */
export function laneResults(rows: RateRow[], q: LaneQuery, rateOf: RateOf): LaneResult[] {
  const best = new Map<string, RateRow>();
  for (const r of rows.filter(x => onLane(x, q) && x.validFrom <= q.onDate && x.validTo >= q.onDate).sort(newestFirst)) {
    const key = `${canonicalCarrierKey(r.carrierName, r.carrierScac)}|${s(r.service).toUpperCase()}`;
    if (!best.has(key)) best.set(key, r);
  }
  return [...best.values()].map(r => { const a = allInOf(r, rateOf); return { ...r, allInUsd: a.usd, allInInr: a.inr, badge: expiryBadge(r.validTo, q.onDate) }; })
    .sort((a, b) => (a.allInUsd ?? Infinity) - (b.allInUsd ?? Infinity) || a.carrierName.localeCompare(b.carrierName));
}
/** The last six months' rates on this lane that are over, newest first (a small text trend). */
export function olderRates(rows: RateRow[], q: LaneQuery, rateOf: RateOf): Array<{ key: string; carrierName: string; validTo: string; allInUsd: number | null; service: string }> {
  const d = new Date(`${q.onDate}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 6); const since = d.toISOString().slice(0, 10);
  return rows.filter(r => onLane(r, q) && r.validTo < q.onDate && r.validTo >= since).sort((a, b) => b.validTo.localeCompare(a.validTo) || newestFirst(a, b))
    .map((r, i) => ({ key: r.id || `${i}`, carrierName: r.carrierName, validTo: r.validTo, allInUsd: allInOf(r, rateOf).usd, service: r.service || '' }));
}

// ─── margin and quote ────────────────────────────────────────────────────────────────────────────

/** USD per container: the customer's own rule, else the lane's, else the default. null = nothing set (sell = buy). */
export function marginFor(rules: QuoteMarginRules | undefined, q: { customerId?: string; polCode: string; podCode: string; equipment: string }): { usd: number | null; source: 'customer' | 'lane' | 'default' | '' } {
  const get = (k: string) => { const v = rules?.[k]; return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null; };
  const c = q.customerId ? get(`customer|${q.customerId}|${q.equipment}`) : null; if (c !== null) return { usd: c, source: 'customer' };
  const l = get(`lane|${q.polCode}|${q.podCode}|${q.equipment}`); if (l !== null) return { usd: l, source: 'lane' };
  const d = get(`default|${q.equipment}`); return d !== null ? { usd: d, source: 'default' } : { usd: null, source: '' };
}
export interface RateQuoteDraft {
  rate: RateRow; count: number; carrier: string; polCode: string; podCode: string; equipment: string; transitDays?: number; freeDaysPod?: number; validUntil: string;
  marginUsd: number | null; marginSource: string; /** the margin could not be added (no exchange rate for the sheet's currency) */ marginNote: string; offeredUsd: number;
}
const CHARGE_NAMES: Record<string, string> = { BAF: 'Bunker Adjustment (BAF)', CAF: 'Currency Adjustment (CAF)', PSS: 'Peak Season Surcharge (PSS)', LSS: 'Low Sulphur Surcharge (LSS)', THC: 'Origin Terminal Handling (THC)', DOC: 'Documentation' };

/** The quote's own charge lines: each part of the rate is a line; the whole margin sits on the freight line. */
export function rateQuoteLines(d: Pick<RateQuoteDraft, 'rate' | 'marginUsd'>, count: number, rateOf: RateOf, newId: () => string = () => newRecordId('ql')): QuotationChargeLine[] {
  const qty = Math.max(1, Math.round(count) || 1);
  const line = (code: string, description: string, currency: string, buyRate: number, rate: number): QuotationChargeLine =>
    ({ id: newId(), code, description, basis: 'Per Container', qty, currency: currency as QuotationCurrency, buyRate, rate, amount: round2(qty * rate), paymentTerm: 'Prepaid' });
  const m = marginIn(d.rate.currency, d.marginUsd, rateOf);
  return [
    line('OFT', `Ocean Freight (${d.rate.polCode} → ${d.rate.podCode}, ${d.rate.equipment})`, d.rate.currency, d.rate.baseFreight, round2(d.rate.baseFreight + (m ?? 0))),
    ...d.rate.surcharges.map(x => line(x.code === 'THC' ? 'THC-O' : x.code, CHARGE_NAMES[x.code] || x.code, x.currency, x.amount, x.amount)),
  ];
}
function marginIn(currency: string, usd: number | null, rateOf: RateOf): number | null {
  if (usd === null) return 0;
  if (currency === 'USD') return usd;
  const u = Number(rateOf('USD')) || 0; const c = currency === 'INR' ? 1 : Number(rateOf(currency)) || 0;
  return u > 0 && c > 0 ? round2(usd * u / c) : null;
}
export function rateQuoteDraft(rate: RateRow, opts: { count: number; customerId?: string; rules?: QuoteMarginRules; rateOf: RateOf; today: string; validityDays: number }): RateQuoteDraft {
  const margin = marginFor(opts.rules, { customerId: opts.customerId, polCode: rate.polCode, podCode: rate.podCode, equipment: rate.equipment });
  const d = new Date(`${opts.today}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + Math.max(1, opts.validityDays)); const own = d.toISOString().slice(0, 10);
  const added = marginIn(rate.currency, margin.usd, opts.rateOf);
  const sell = allInOf({ ...rate, baseFreight: rate.baseFreight + (added ?? 0) }, opts.rateOf).usd;
  return {
    rate, count: Math.max(1, Math.round(opts.count) || 1), carrier: rate.carrierName, polCode: rate.polCode, podCode: rate.podCode, equipment: rate.equipment, transitDays: rate.transitDays, freeDaysPod: rate.freeDaysPod,
    validUntil: rate.validTo < own ? rate.validTo : own, marginUsd: added === null ? null : margin.usd, marginSource: added === null ? '' : margin.source,
    marginNote: added === null ? `The USD ${margin.usd} margin was not added: set today's ${rate.currency} and USD rates first.` : '', offeredUsd: sell === null ? 0 : sell,
  };
}
/** The form still asks for what the rate is for (same ports, same single container size). */
export const rateStillFits = (d: RateQuoteDraft, f: { polCode: string; podCode: string; equipmentRows: Array<{ containerType: string; qty: number }> }): boolean =>
  f.polCode === d.polCode && f.podCode === d.podCode && f.equipmentRows.length > 0 && f.equipmentRows.every(r => sizeOf(r.containerType) === d.equipment || r.containerType === d.equipment);

// ─── table rows ──────────────────────────────────────────────────────────────────────────────────

const COLS: Array<[keyof RateRow, string]> = [
  ['carrierName', 'carrier_name'], ['carrierScac', 'carrier_scac'], ['polCode', 'pol_code'], ['podCode', 'pod_code'], ['viaCode', 'via_code'], ['equipment', 'equipment'], ['currency', 'currency'], ['baseFreight', 'base_freight'],
  ['surcharges', 'surcharges'], ['allIn', 'all_in'], ['validFrom', 'valid_from'], ['validTo', 'valid_to'], ['transitDays', 'transit_days'], ['freeDaysPol', 'free_days_pol'], ['freeDaysPod', 'free_days_pod'],
  ['service', 'service'], ['contractRef', 'contract_ref'], ['remarks', 'remarks'], ['sourceFile', 'source_file'],
];
export const rateToDb = (r: RateRow, tenantId: string, uploadId: string): Record<string, unknown> => ({ tenant_id: tenantId, upload_id: uploadId, ...Object.fromEntries(COLS.map(([k, c]) => [c, r[k] ?? null])) });
export function rateFromDb(x: Record<string, any>): RateRow {
  const out: Record<string, unknown> = { id: x.id, uploadId: x.upload_id, createdAt: x.created_at };
  for (const [k, c] of COLS) if (x[c] !== null && x[c] !== undefined) out[k] = k === 'baseFreight' || k === 'allIn' ? Number(x[c]) : x[c];
  return { surcharges: [], ...out } as unknown as RateRow;
}
export const RATE_DB_COLUMNS = ['id', 'upload_id', 'created_at', ...COLS.map(c => c[1])];

export interface ExpiringRates { carrierName: string; count: number; firstValidTo: string }
/** Rates ending within `days`, per line, leaving out a lane that already has a newer rate from the same line. */
export function expiringOf(rows: RateRow[], today: string, days: number): ExpiringRates[] {
  const d = new Date(`${today}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); const until = d.toISOString().slice(0, 10);
  const key = (r: RateRow) => [r.carrierName.toUpperCase(), r.polCode, r.podCode, r.equipment].join('|');
  const renewed = new Set(rows.filter(r => r.validTo > until).map(key));
  const per = new Map<string, ExpiringRates>();
  for (const r of rows) {
    if (r.validTo < today || r.validTo > until || renewed.has(key(r))) continue;
    const e = per.get(r.carrierName) || { carrierName: r.carrierName, count: 0, firstValidTo: r.validTo };
    e.count++; if (r.validTo < e.firstValidTo) e.firstValidTo = r.validTo; per.set(r.carrierName, e);
  }
  return [...per.values()].sort((a, b) => a.firstValidTo.localeCompare(b.firstValidTo));
}
export const uploadAuditText = (carrier: string, rows: RateRow[]): string => {
  const from = rows.reduce((m, r) => (r.validFrom < m ? r.validFrom : m), rows[0]?.validFrom || ''); const to = rows.reduce((m, r) => (r.validTo > m ? r.validTo : m), rows[0]?.validTo || '');
  return `Rate sheet uploaded: ${carrier}, ${rows.length} rows, valid ${formatDateStandard(from)}–${formatDateStandard(to)}`;
};
