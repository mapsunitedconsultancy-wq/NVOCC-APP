/**
 * Fix 16 1.2 / 1.3: the company price list (Tariff) and the special rates of one customer (Customer rates).
 * A row prices ONE Charge Master head for a lane (POL / POD / FPOD, each optional = any), a line, a box type, a cargo
 * category and a date range. A customer rate is the same row with the customer's party id; it wins over the tariff for
 * that customer only (the price finder decides, src/lib/priceFinder.ts). Pure: no React, no network.
 *
 * Saved as the snapshot lists `tariffRates` and `customerRates` (soft delete = `deletedAt`, kept in the snapshot).
 */
import { CHARGE_BASES, normalizeBasis, type ChargeBasis } from './chargeBasis';
import { CURRENCIES, type Currency } from './exchangeRates';
import { CONTAINER_TYPES } from './iso6346';
import { parseManifestDate } from './manifestDocs';

export type RateDirection = 'Export' | 'Import';
export type RateService = 'FCL' | 'LCL' | 'Any';
export type CargoCategory = 'General' | 'Hazardous' | 'Reefer' | 'OOG' | 'Any';
export const RATE_DIRECTIONS: readonly RateDirection[] = ['Export', 'Import'];
export const RATE_SERVICES: readonly RateService[] = ['FCL', 'LCL', 'Any'];
export const CARGO_CATEGORIES: readonly CargoCategory[] = ['General', 'Hazardous', 'Reefer', 'OOG', 'Any'];
export const ANY = 'Any';
/** the box types a row can be for: the app's container types, or Any */
export const RATE_CONTAINER_TYPES: readonly string[] = [ANY, ...CONTAINER_TYPES.map(t => t.code)];

/**
 * Phase 7 A: a penalty that grows with time (late BL fee per week after sailing, late DO fee after 16 / 30 / 60 days).
 * The price finder only SUGGESTS such a line; a person adds it.
 */
export interface DateRule {
  /** the date the clock starts from */
  from: 'sailed' | 'arrived';
  /** the first day the fee applies (e.g. 16 = from the 16th day after arrival; arrival day = day 1) */
  afterDays: number;
  /** 'once' = one fee; 'perWeek' / 'perDay' = the rate for each started week / day from afterDays on */
  per: 'once' | 'perWeek' | 'perDay';
}

export interface TariffRate {
  id: string;
  chargeCode: string;
  direction: RateDirection;
  serviceType: RateService;
  pol?: string;
  pod?: string;
  fpod?: string;
  /** the shipping line / principal (empty = any line) */
  shippingLine?: string;
  /** a CONTAINER_TYPES code or 'Any' */
  containerType: string;
  cargoCategory: CargoCategory;
  basis: ChargeBasis;
  currency: Currency;
  sellRate: number;
  /** finance only (never shown to Sales or customers) */
  buyRate?: number;
  minAmount?: number;
  /** ISO dates (YYYY-MM-DD); validTo empty = open */
  validFrom: string;
  validTo?: string;
  remarks?: string;
  /** Phase 7 F: a slot rate (buy-side freight bought from a line) */
  slot?: boolean;
  /** Phase 7 A: a penalty counted from a date */
  dateRule?: DateRule;
  createdBy?: string;
  createdAt?: string;
  updatedBy?: string;
  updatedAt?: string;
  deletedAt?: string;
  deletedBy?: string;
}

export interface CustomerRate extends TariffRate {
  partyId: string;
  /** set when the rate was made by an approved rate request (Phase 2) */
  rateRequestId?: string;
  source: 'Typed' | 'Rate request';
}

type Rec = Record<string, any>;
const s = (v: unknown) => String(v ?? '').trim();
const up = (v: unknown) => s(v).toUpperCase();
const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : NaN; };
const isAny = (v: unknown) => !s(v) || up(v) === 'ANY' || s(v) === '*';

/** ISO date of any date text the app reads ("2027-01-31", "31-01-2027", "31-Jan-2027") or a Date; '' when unreadable */
export function isoDateOf(v: unknown): string {
  if (v instanceof Date && !isNaN(v.getTime())) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  const d = parseManifestDate(s(v));
  return d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : '';
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "02-Jan-2027" ("—" when empty) */
export function dateText(iso: string | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s(iso));
  return m ? `${m[3]}-${MONTHS[Number(m[2]) - 1]}-${m[1]}` : '—';
}

/** the row's value of a lane field in one form: upper case code, '' = any */
export const laneField = (v: unknown) => (isAny(v) ? '' : up(v));
/** "INMUN → AEJEA" / "Any → AEJEA" (+ " → FPOD" when set) */
export function laneText(r: { pol?: string; pod?: string; fpod?: string }): string {
  const parts = [laneField(r.pol) || ANY, laneField(r.pod) || ANY];
  if (laneField(r.fpod)) parts.push(laneField(r.fpod));
  return parts.join(' → ');
}
/** "OFR Export INMUN → AEJEA, 40'HC, General" */
export function rowLabel(r: TariffRate): string {
  const bits = [laneText(r), isAny(r.containerType) ? 'any box' : s(r.containerType), r.cargoCategory && r.cargoCategory !== ANY ? r.cargoCategory : 'any cargo'];
  if (laneField(r.shippingLine)) bits.push(s(r.shippingLine));
  return `${up(r.chargeCode)} ${r.direction} ${bits.join(', ')}`;
}
export const validityText = (r: { validFrom?: string; validTo?: string }) => `${dateText(r.validFrom)} to ${r.validTo ? dateText(r.validTo) : 'open'}`;

/** A row is used on a date when it is not archived and the date is inside validFrom..validTo. */
export function isRateLive(r: Partial<TariffRate> | null | undefined, dateIso: string): boolean {
  if (!r || r.deletedAt || (r as Rec).deleted_at) return false;
  const d = s(dateIso).slice(0, 10);
  if (!d) return false;
  if (s(r.validFrom) && d < s(r.validFrom).slice(0, 10)) return false;
  if (s(r.validTo) && d > s(r.validTo).slice(0, 10)) return false;
  return true;
}

/** The rows that are the same price slot (same charge, direction, service, lane, line, box, cargo; the customer). */
export function sameSlot(a: Partial<CustomerRate>, b: Partial<CustomerRate>): boolean {
  return up(a.chargeCode) === up(b.chargeCode) && a.direction === b.direction && (a.serviceType || ANY) === (b.serviceType || ANY)
    && laneField(a.pol) === laneField(b.pol) && laneField(a.pod) === laneField(b.pod) && laneField(a.fpod) === laneField(b.fpod)
    && laneField(a.shippingLine) === laneField(b.shippingLine) && (isAny(a.containerType) ? ANY : s(a.containerType)) === (isAny(b.containerType) ? ANY : s(b.containerType))
    && (a.cargoCategory || ANY) === (b.cargoCategory || ANY) && s(a.partyId) === s(b.partyId)
    // Fix 16 2.3: a rate an approved rate request made is its own group (the finder puts it above a typed rate); two
    // lines of the same request still may not overlap
    && (a.source === 'Rate request') === (b.source === 'Rate request') && s(a.rateRequestId) === s(b.rateRequestId);
}
const datesOverlap = (a: Partial<TariffRate>, b: Partial<TariffRate>) => {
  const aFrom = s(a.validFrom) || '0000-00-00', bFrom = s(b.validFrom) || '0000-00-00';
  const aTo = s(a.validTo) || '9999-12-31', bTo = s(b.validTo) || '9999-12-31';
  return aFrom <= bTo && bFrom <= aTo;
};
/** Another live row that prices the same slot on overlapping dates (null when none). */
export function overlappingRow<T extends TariffRate>(row: Partial<T>, rows: readonly T[]): T | null {
  return (rows || []).find(o => o && !o.deletedAt && o.id !== row.id && sameSlot(o, row) && datesOverlap(o, row)) || null;
}
export const overlapMessage = (other: TariffRate) =>
  `Another live row already prices ${rowLabel(other)} from ${validityText(other)}${other.createdBy ? ` (added by ${other.createdBy})` : ''}. Change its dates or archive it first.`;

export interface RateContext {
  /** live Charge Master heads */
  heads: ReadonlyArray<{ code?: string; name?: string }>;
  rows: readonly TariffRate[];
  /** customer rates need a customer */
  customer?: boolean;
  partyIds?: ReadonlySet<string>;
}

/** What is wrong with a row, in plain words ([] when it can be saved). */
export function rateRowProblems(r: Partial<CustomerRate>, ctx: RateContext): string[] {
  const out: string[] = [];
  const code = up(r.chargeCode);
  if (!code) out.push('Pick a charge head.');
  else if (!(ctx.heads || []).some(h => up(h.code) === code)) out.push(`${code} is not a live head in your Charge Master. Pick one from the list (or add it in Settings > Charge Master).`);
  if (!RATE_DIRECTIONS.includes(r.direction as RateDirection)) out.push('Pick Export or Import.');
  if (r.serviceType && !RATE_SERVICES.includes(r.serviceType)) out.push('Service is FCL, LCL or Any.');
  if (!RATE_CONTAINER_TYPES.includes(isAny(r.containerType) ? ANY : s(r.containerType))) out.push(`Box type ${s(r.containerType)} is not in the list.`);
  if (r.cargoCategory && !CARGO_CATEGORIES.includes(r.cargoCategory)) out.push('Cargo is General, Hazardous, Reefer, OOG or Any.');
  if (!(CHARGE_BASES as readonly string[]).includes(s(r.basis))) out.push('Pick a basis (per container, per B/L ...).');
  if (!(CURRENCIES as readonly string[]).includes(up(r.currency))) out.push(`Currency ${s(r.currency) || '(blank)'} is not in the list.`);
  const sell = n(r.sellRate);
  if (!Number.isFinite(sell) || sell < 0) out.push('Type the sell rate (0 or more).');
  if (r.buyRate !== undefined && r.buyRate !== null && s(r.buyRate) !== '' && !(n(r.buyRate) >= 0)) out.push('Buy rate must be 0 or more.');
  if (r.minAmount !== undefined && r.minAmount !== null && s(r.minAmount) !== '' && !(n(r.minAmount) >= 0)) out.push('Minimum amount must be 0 or more.');
  if (!isoDateOf(r.validFrom)) out.push('Type the date the rate starts (valid from).');
  if (s(r.validTo) && !isoDateOf(r.validTo)) out.push('The valid-to date cannot be read.');
  if (isoDateOf(r.validFrom) && isoDateOf(r.validTo) && isoDateOf(r.validTo) < isoDateOf(r.validFrom)) out.push('Valid to is before valid from.');
  if (ctx.customer) {
    if (!s(r.partyId)) out.push('Pick the customer.');
    else if (ctx.partyIds && !ctx.partyIds.has(s(r.partyId))) out.push('That customer is not in your Party Master.');
  }
  if (out.length === 0) {
    const clash = overlappingRow(r as TariffRate, ctx.rows);
    if (clash) out.push(overlapMessage(clash));
  }
  return out;
}

/** The row as it is saved: codes upper case, "Any" in one form, numbers as numbers, dates ISO. */
export function cleanRateRow<T extends Partial<CustomerRate>>(r: T): T {
  const num = (v: unknown) => (s(v) === '' || v === null || v === undefined ? undefined : Math.round(n(v) * 100) / 100);
  const out: Rec = {
    ...r,
    chargeCode: up(r.chargeCode),
    serviceType: r.serviceType || ANY,
    pol: laneField(r.pol) || undefined,
    pod: laneField(r.pod) || undefined,
    fpod: laneField(r.fpod) || undefined,
    shippingLine: laneField(r.shippingLine) ? s(r.shippingLine) : undefined,
    containerType: isAny(r.containerType) ? ANY : s(r.containerType),
    cargoCategory: r.cargoCategory || ANY,
    basis: normalizeBasis(r.basis),
    currency: up(r.currency) as Currency,
    sellRate: num(r.sellRate) ?? 0,
    buyRate: num(r.buyRate),
    minAmount: num(r.minAmount),
    validFrom: isoDateOf(r.validFrom),
    validTo: isoDateOf(r.validTo) || undefined,
    remarks: s(r.remarks) || undefined,
  };
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out as T;
}

/**
 * "Copy lane to another lane": the live rows of one lane become new rows for another lane (same prices, new ids).
 * A row that would overlap a live row of the target lane is skipped with the reason.
 */
export function copyLaneRows<T extends TariffRate>(rows: readonly T[], from: { pol?: string; pod?: string; fpod?: string }, to: { pol?: string; pod?: string; fpod?: string }, newId: () => string, stamp: { by: string; at: string }): { made: T[]; skipped: Array<{ row: T; reason: string }> } {
  const src = (rows || []).filter(r => !r.deletedAt && laneField(r.pol) === laneField(from.pol) && laneField(r.pod) === laneField(from.pod) && laneField(r.fpod) === laneField(from.fpod));
  const made: T[] = []; const skipped: Array<{ row: T; reason: string }> = [];
  for (const r of src) {
    const copy = { ...r, id: newId(), pol: laneField(to.pol) || undefined, pod: laneField(to.pod) || undefined, fpod: laneField(to.fpod) || undefined, createdBy: stamp.by, createdAt: stamp.at, updatedBy: undefined, updatedAt: undefined } as T;
    const clash = overlappingRow(copy, [...rows, ...made]);
    if (clash) skipped.push({ row: r, reason: overlapMessage(clash) }); else made.push(cleanRateRow(copy));
  }
  return { made, skipped };
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// Excel import (template, preview of every row it will add / change / reject, then one save) and export
// ─────────────────────────────────────────────────────────────────────────────────────────────────

export const RATE_IMPORT_COLUMNS: ReadonlyArray<{ key: keyof CustomerRate | 'partyName'; label: string; required?: boolean }> = [
  { key: 'chargeCode', label: 'Charge code', required: true },
  { key: 'direction', label: 'Direction (Export/Import)', required: true },
  { key: 'serviceType', label: 'Service (FCL/LCL/Any)' },
  { key: 'pol', label: 'POL' },
  { key: 'pod', label: 'POD' },
  { key: 'fpod', label: 'FPOD' },
  { key: 'shippingLine', label: 'Shipping line' },
  { key: 'containerType', label: 'Box type' },
  { key: 'cargoCategory', label: 'Cargo (General/Hazardous/Reefer/OOG/Any)' },
  { key: 'basis', label: 'Basis', required: true },
  { key: 'currency', label: 'Currency', required: true },
  { key: 'sellRate', label: 'Sell rate', required: true },
  { key: 'buyRate', label: 'Buy rate' },
  { key: 'minAmount', label: 'Minimum amount' },
  { key: 'validFrom', label: 'Valid from', required: true },
  { key: 'validTo', label: 'Valid to' },
  { key: 'remarks', label: 'Remarks' },
];
/** the customer column, for the Customer rates import */
export const CUSTOMER_COLUMN = { key: 'partyName' as const, label: 'Customer', required: true };

export function rateImportColumns(customer: boolean) { return customer ? [CUSTOMER_COLUMN, ...RATE_IMPORT_COLUMNS] : [...RATE_IMPORT_COLUMNS]; }

/** the template: the header row and one made-up example row that shows the formats (the price is left empty) */
export function rateTemplateAoa(customer: boolean): string[][] {
  const cols = rateImportColumns(customer);
  const example: Record<string, string> = { partyName: '(customer name as in Party Master)', chargeCode: 'OFR', direction: 'Export', serviceType: 'FCL', pol: 'INMUN', pod: 'AEJEA', fpod: '', shippingLine: '', containerType: "40'HC", cargoCategory: 'General', basis: 'Per container (any)', currency: 'USD', sellRate: '', buyRate: '', minAmount: '', validFrom: '01-Jan-2027', validTo: '31-Mar-2027', remarks: '' };
  return [cols.map(c => c.label), cols.map(c => example[c.key as string] ?? '')];
}

export interface RateImportPreview<T> {
  add: T[];
  change: Array<{ id: string; before: T; after: T }>;
  reject: Array<{ line: number; reason: string; values: Record<string, string> }>;
}

const headerKey = (label: unknown, cols: ReturnType<typeof rateImportColumns>) => {
  const l = s(label).toLowerCase();
  const exact = cols.find(c => c.label.toLowerCase() === l || String(c.key).toLowerCase() === l.replace(/\s+/g, ''));
  if (exact) return exact.key as string;
  const starts = cols.find(c => l && c.label.toLowerCase().startsWith(l.split(' (')[0]));
  return starts ? (starts.key as string) : '';
};
const normDirection = (v: unknown): RateDirection | '' => (/^e/i.test(s(v)) ? 'Export' : /^i/i.test(s(v)) ? 'Import' : '');
const normService = (v: unknown): RateService => (/^f/i.test(s(v)) ? 'FCL' : /^l/i.test(s(v)) ? 'LCL' : 'Any');
const normCargo = (v: unknown): CargoCategory => {
  const t = s(v).toLowerCase();
  if (!t || t === 'any') return 'Any';
  if (/haz|dg|imo/.test(t)) return 'Hazardous';
  if (/reef|rf/.test(t)) return 'Reefer';
  if (/oog|odc|over/.test(t)) return 'OOG';
  if (/gen/.test(t)) return 'General';
  return s(v) as CargoCategory;
};
const normBox = (v: unknown): string => {
  if (isAny(v)) return ANY;
  const raw = up(v).replace(/\s+/g, '').replace(/[’`]/g, "'");
  const hit = CONTAINER_TYPES.find(t => t.code.toUpperCase() === raw || t.code.toUpperCase().replace("'", '') === raw.replace("'", ''));
  return hit ? hit.code : s(v);
};

/**
 * Read the sheet (header row first) into rows and say, for every row, whether it is added, changes an existing row
 * (same slot and same valid-from date: the rates are updated) or is rejected (and why). Nothing is saved here.
 */
export function previewRateImport<T extends CustomerRate>(aoa: unknown[][], ctx: RateContext & { existing: readonly T[]; parties?: ReadonlyArray<{ id: string; name?: string }>; newId: () => string; stamp: { by: string; at: string } }): RateImportPreview<T> {
  const out: RateImportPreview<T> = { add: [], change: [], reject: [] };
  const rows = (aoa || []).filter(r => Array.isArray(r) && r.some(c => s(c) !== ''));
  if (rows.length === 0) return out;
  const cols = rateImportColumns(Boolean(ctx.customer));
  const keys = (rows[0] as unknown[]).map(h => headerKey(h, cols));
  const missingCols = cols.filter(c => c.required && !keys.includes(c.key as string)).map(c => c.label);
  if (missingCols.length) { out.reject.push({ line: 1, reason: `The sheet has no column ${missingCols.join(', ')}. Use the template.`, values: {} }); return out; }
  const seen: T[] = [];
  rows.slice(1).forEach((cells, i) => {
    const line = i + 2;
    const v: Record<string, string> = {};
    keys.forEach((k, j) => { if (k) v[k] = cells[j] instanceof Date ? isoDateOf(cells[j]) : s(cells[j]); });
    let partyId = '';
    if (ctx.customer) {
      const name = v.partyName.toLowerCase();
      const hit = (ctx.parties || []).filter(p => s(p.name).toLowerCase() === name);
      if (hit.length !== 1) { out.reject.push({ line, reason: hit.length ? `More than one party is called "${v.partyName}". Add it by hand.` : `No party called "${v.partyName}" in your Party Master.`, values: v }); return; }
      partyId = hit[0].id;
    }
    const draft = cleanRateRow({
      chargeCode: v.chargeCode, direction: normDirection(v.direction) as RateDirection, serviceType: normService(v.serviceType), pol: v.pol, pod: v.pod, fpod: v.fpod,
      shippingLine: v.shippingLine, containerType: normBox(v.containerType), cargoCategory: normCargo(v.cargoCategory), basis: (CHARGE_BASES as readonly string[]).find(b => b.toLowerCase() === s(v.basis).toLowerCase()) as ChargeBasis || (s(v.basis) as ChargeBasis),
      currency: up(v.currency) as Currency, sellRate: v.sellRate === '' ? NaN : n(v.sellRate.replace(/,/g, '')) as any, buyRate: v.buyRate ? n(v.buyRate.replace(/,/g, '')) : undefined, minAmount: v.minAmount ? n(v.minAmount.replace(/,/g, '')) : undefined,
      validFrom: v.validFrom, validTo: v.validTo, remarks: v.remarks,
      ...(ctx.customer ? { partyId, source: 'Typed' as const } : {}),
    } as Partial<CustomerRate>);
    if (v.sellRate === '' || !Number.isFinite(n(v.sellRate.replace(/,/g, '')))) { out.reject.push({ line, reason: 'Type the sell rate (a number).', values: v }); return; }
    // the same slot and the same start date as a live row: the import changes that row's rates
    const same = ctx.existing.find(e => !e.deletedAt && sameSlot(e, draft) && s(e.validFrom) === s(draft.validFrom));
    const others = ctx.existing.filter(e => e !== same);
    const problems = rateRowProblems(draft, { ...ctx, rows: [...others, ...seen] as TariffRate[] });
    if (problems.length) { out.reject.push({ line, reason: problems[0], values: v }); return; }
    if (same) {
      const after = { ...same, ...draft, id: same.id, createdBy: same.createdBy, createdAt: same.createdAt, updatedBy: ctx.stamp.by, updatedAt: ctx.stamp.at } as T;
      out.change.push({ id: same.id, before: same, after }); seen.push(after);
    } else {
      const row = { ...draft, id: ctx.newId(), createdBy: ctx.stamp.by, createdAt: ctx.stamp.at } as T;
      out.add.push(row); seen.push(row);
    }
  });
  return out;
}

/** the rows as a sheet (header + one line per row), for the Excel export; buy rate only when asked */
export function rateExportAoa(rows: readonly CustomerRate[], o: { customer: boolean; withBuy: boolean; partyName?: (id: string) => string }): (string | number)[][] {
  const cols = rateImportColumns(o.customer).filter(c => o.withBuy || c.key !== 'buyRate');
  const head = cols.map(c => c.label);
  const body = (rows || []).filter(r => !r.deletedAt).map(r => cols.map(c => {
    if (c.key === 'partyName') return o.partyName ? o.partyName(r.partyId) : r.partyId;
    const val = (r as Rec)[c.key as string];
    if (c.key === 'validFrom' || c.key === 'validTo') return val ? dateText(val) : '';
    return val === undefined || val === null ? '' : val;
  }));
  return [head, ...body];
}
