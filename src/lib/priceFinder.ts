/**
 * Fix 16 1.4: the ONE price finder. Every place that fills a price (quote, booking wizard, job page, arrival notice,
 * invoice, rate request) calls priceLinesFor and only lays the lines out. Pure: no React, no network.
 *
 * For every live Charge Master head it returns the line the company would charge, from the first of:
 *   (a) an Approved rate request for this job, or this customer + lane (its customer rates, source "Rate request")
 *   (b) a live customer rate of this customer (typed)
 *   (c) the most specific live tariff row (exact lane + line + box type + cargo beats "Any"; a tie: newest valid-from)
 *   (d) the lane's last jobs / quotes (Fix 15b laneChargesFor), marked "From last jobs"
 *   (e) nothing: no invented price. The head is listed with rate null only when the caller asks (includeUnpriced).
 * A row is live when not archived and the date (ETD for export, ETA for import, else today) is inside its dates.
 * Quantity comes from the boxes / BLs / CBM / weight through the one basis rule (chargeBasis.ts; 45' = 2 TEU).
 * The minimum amount applies after the quantity. GST, SAC, LUT, RCM, ITC come from the head (one owner).
 * The rows are indexed once per list (a Map by charge + direction), never scanned per line.
 */
import type { ChargeItem, ChargeMasterItem, InvoiceLineItem, ArrivalNoticeChargeItem } from '../types';
import type { QuotationChargeLine } from '../types/v4Types';
import { quantityForBasis, unitForBasis, normalizeBasis, type ChargeBasis, type ChargeJobFacts } from './chargeBasis';
import { isRateLive, laneField, laneText, isoDateOf, ANY, type TariffRate, type CustomerRate, type RateDirection, type CargoCategory } from './tariff';
import { laneChargesFor } from './laneCharges';
import { teuOfEquipment } from '../utils/equipmentMaster';
import { canonicalCarrierKey } from './carrierLabel';

type Rec = Record<string, any>;
const s = (v: unknown) => String(v ?? '').trim();
const up = (v: unknown) => s(v).toUpperCase();
const r2 = (x: number) => Math.round(x * 100) / 100;

export interface PriceContext {
  direction: RateDirection;
  serviceType?: string;
  pol?: string;
  pod?: string;
  fpod?: string;
  /** shipping line / principal */
  line?: string;
  /** the customer (export: shipper, import: consignee) */
  partyId?: string;
  containers: Array<{ type: string; count: number }>;
  cargoCategory?: CargoCategory;
  blCount?: number;
  cbm?: number;
  weightKg?: number;
  /** ISO date the price must be valid on */
  date?: string;
  /** the rate request this job / quote is linked to */
  rateRequestId?: string;
  /** buy rates only for people who may see them */
  withBuy?: boolean;
  /** also list heads with no price (rate null) */
  includeUnpriced?: boolean;
  /** only these heads (e.g. the heads of a rate request or one job charge) */
  onlyCodes?: readonly string[];
}

export interface PriceState {
  tariffRates: readonly TariffRate[];
  customerRates: readonly CustomerRate[];
  /** live heads (archived heads are not in the list) */
  chargeMaster: readonly ChargeMasterItem[] | readonly Rec[];
  /** the rate requests (srrs), to know a request is still Approved and to print its number */
  srrs?: readonly Rec[];
  /** for level (d): the company's jobs (without the job being priced), quotes and lane sets */
  shipments?: readonly Rec[];
  quotes?: readonly Rec[];
  templates?: readonly Rec[];
  today?: string;
}

export type PriceSource = 'rateRequest' | 'customerRate' | 'tariff' | 'history' | 'none';

export interface PriceLine {
  chargeCode: string;
  name: string;
  category: ChargeItem['category'];
  basis: ChargeBasis;
  quantity: number;
  currency: string;
  /** null = no price known (only with includeUnpriced) */
  rate: number | null;
  amount: number | null;
  buyRate?: number;
  buyAmount?: number;
  sacCode: string;
  gstRate: number;
  taxTreatment?: 'taxable' | 'exempt' | 'zero_rated';
  rcm?: boolean;
  itc?: 'with' | 'without';
  /** zero-rated under LUT on export (from the head) */
  lut: boolean;
  isCost: boolean;
  source: PriceSource;
  sourceId: string;
  sourceLabel: string;
  /** the box type a per-container line is for ('' = all boxes) */
  containerType: string;
  minApplied?: boolean;
  /** Phase 7 A: a dated penalty: suggested only, never added without a person */
  suggestedOnly?: boolean;
}

// ── the index (X2): built once per list, a Map by charge + direction ──────────────────────────────
type Index = Map<string, TariffRate[]>;
const indexCache = new WeakMap<object, Index>();
function indexOf<T extends TariffRate>(rows: readonly T[]): Map<string, T[]> {
  let idx = indexCache.get(rows as object) as Map<string, T[]> | undefined;
  if (!idx) {
    idx = new Map();
    for (const r of rows || []) {
      if (!r || r.deletedAt) continue;
      const k = `${up(r.chargeCode)}|${r.direction}`;
      const list = idx.get(k); if (list) list.push(r); else idx.set(k, [r]);
    }
    indexCache.set(rows as object, idx as Index);
  }
  return idx;
}

const isContainerBasis = (b: ChargeBasis) => b === 'Per container (any)' || b === "Per container 20'" || b === "Per container 40'" || b === 'Per TEU';
const isAnyBox = (t: unknown) => !s(t) || up(t) === 'ANY';
const sameBox = (a: unknown, b: unknown) => up(a).replace(/[^0-9A-Z]/g, '') === up(b).replace(/[^0-9A-Z]/g, '');

function matches(r: TariffRate, c: PriceContext, date: string, jobTypes: string[]): boolean {
  if (!isRateLive(r, date)) return false;
  if (r.serviceType && r.serviceType !== ANY && up(r.serviceType) !== up(c.serviceType)) return false;
  if (laneField(r.pol) && laneField(r.pol) !== up(c.pol)) return false;
  if (laneField(r.pod) && laneField(r.pod) !== up(c.pod)) return false;
  if (laneField(r.fpod) && laneField(r.fpod) !== up(c.fpod)) return false;
  // the same line under another spelling ('Maersk' / 'Maersk Line') is the same line
  if (laneField(r.shippingLine) && canonicalCarrierKey(s(r.shippingLine)) !== canonicalCarrierKey(s(c.line))) return false;
  if (r.cargoCategory && r.cargoCategory !== ANY && r.cargoCategory !== (c.cargoCategory || 'General')) return false;
  if (!isAnyBox(r.containerType) && !jobTypes.some(t => sameBox(t, r.containerType))) return false;
  return true;
}
const specificity = (r: TariffRate) => [r.pol, r.pod, r.fpod, r.shippingLine].filter(v => laneField(v)).length
  + (isAnyBox(r.containerType) ? 0 : 1) + (r.cargoCategory && r.cargoCategory !== ANY ? 1 : 0) + (r.serviceType && r.serviceType !== ANY ? 1 : 0);
const better = (a: TariffRate, b: TariffRate) => (specificity(b) - specificity(a)) || s(b.validFrom).localeCompare(s(a.validFrom)) || s(b.updatedAt || b.createdAt).localeCompare(s(a.updatedAt || a.createdAt)) || s(a.id).localeCompare(s(b.id));

interface Pick { row: TariffRate; level: 'rateRequest' | 'customerRate' | 'tariff' }

/** The boxes a per-container line of this basis counts in a group of one box type. */
function groupQuantity(basis: ChargeBasis, type: string, count: number): number {
  if (basis === 'Per container (any)') return count;
  if (basis === "Per container 20'") return /^\s*2/.test(type) ? count : 0;
  if (basis === "Per container 40'") return /^\s*4[05]/.test(type) ? count : 0;
  if (basis === 'Per TEU') return count * teuOfEquipment(type);
  return 0;
}

function headInfo(head: Rec | undefined) {
  return {
    name: s(head?.name), category: (head?.category || 'Misc') as ChargeItem['category'], sacCode: s(head?.sacCode),
    gstRate: Number(head?.gstRate) || 0, taxTreatment: head?.taxTreatment, rcm: head?.rcm, itc: head?.itc,
    lut: Boolean(head?.exportZeroRatedUnderLut), isCost: Boolean(head?.isCost),
  };
}

function rowLabelFor(p: Pick, srrs: readonly Rec[] | undefined): string {
  if (p.level === 'rateRequest') {
    const rid = s((p.row as CustomerRate).rateRequestId);
    const req = (srrs || []).find(q => s(q.id) === rid);
    return `Rate request ${s(req?.srrNumber) || rid || ''}`.trim();
  }
  const box = isAnyBox(p.row.containerType) ? '' : `, ${s(p.row.containerType)}`;
  return `${p.level === 'customerRate' ? 'Customer rate' : 'Tariff'}: ${laneText(p.row)}${box}`;
}

/** The lines for this context. See the file comment for the order. */
export function priceLinesFor(c: PriceContext, st: PriceState): PriceLine[] {
  const date = s(c.date).slice(0, 10) || s(st.today).slice(0, 10) || new Date().toISOString().slice(0, 10);
  const boxes = (c.containers || []).filter(g => g && Number(g.count) > 0);
  const jobTypes = boxes.map(g => s(g.type));
  const facts: ChargeJobFacts = { boxes: boxes.flatMap(g => Array.from({ length: Number(g.count) }, () => s(g.type))), hblCount: Math.max(1, Number(c.blCount) || 0), cbm: Number(c.cbm) || 0, weightKg: Number(c.weightKg) || 0 };
  const heads = (st.chargeMaster || []).filter(h => h && !(h as Rec).deletedAt && !(h as Rec).deleted_at && s((h as Rec).code)) as Rec[];
  const only = c.onlyCodes ? new Set(c.onlyCodes.map(up)) : null;
  const tIdx = indexOf(st.tariffRates || []);
  const cIdx = indexOf(st.customerRates || []);
  const reqOk = (rid: string) => {
    if (!rid) return false;
    if (!st.srrs) return true;
    const req = st.srrs.find(q => s(q.id) === rid);
    if (!req) return false;
    const status = s(req.status);
    return status === 'Approved' || (status === 'Utilised' && rid === s(c.rateRequestId));
  };
  const out: PriceLine[] = [];
  const priced = new Set<string>();

  for (const head of heads) {
    const code = up(head.code);
    if (only && !only.has(code)) continue;
    const key = `${code}|${c.direction}`;
    const party = s(c.partyId);
    const cust = party ? (cIdx.get(key) || []).filter(r => s((r as CustomerRate).partyId) === party && matches(r, c, date, jobTypes)) as CustomerRate[] : [];
    const levelA = cust.filter(r => r.source === 'Rate request' && reqOk(s(r.rateRequestId)));
    const linked = c.rateRequestId ? levelA.filter(r => s(r.rateRequestId) === s(c.rateRequestId)) : [];
    const levelB = cust.filter(r => r.source !== 'Rate request');
    const levelC = (tIdx.get(key) || []).filter(r => matches(r, c, date, jobTypes));
    const levels: Array<[Pick['level'], TariffRate[]]> = [['rateRequest', linked], ['rateRequest', levelA], ['customerRate', levelB], ['tariff', levelC]];
    const bestFor = (want: (r: TariffRate) => boolean): Pick | null => {
      for (const [level, rows] of levels) {
        const cand = rows.filter(want).sort(better);
        if (cand.length) return { row: cand[0], level };
      }
      return null;
    };
    const info = headInfo(head);
    const push = (p: Pick, quantity: number, containerType: string) => {
      if (quantity <= 0) return;
      const rate = r2(Number(p.row.sellRate) || 0);
      const raw = r2(quantity * rate);
      const min = Number(p.row.minAmount) || 0;
      const amount = min > raw ? r2(min) : raw;
      const line: PriceLine = {
        chargeCode: s(head.code), ...info, basis: normalizeBasis(p.row.basis), quantity, currency: up(p.row.currency) || 'INR', rate, amount,
        source: p.level, sourceId: p.row.id, sourceLabel: rowLabelFor(p, st.srrs), containerType,
        ...(min > raw ? { minApplied: true } : {}),
        ...(c.withBuy && p.row.buyRate !== undefined ? { buyRate: r2(Number(p.row.buyRate) || 0), buyAmount: r2(quantity * (Number(p.row.buyRate) || 0)) } : {}),
        ...(p.row.dateRule ? { suggestedOnly: true } : {}),
      };
      if (p.row.slot) line.isCost = true;
      out.push(line);
      priced.add(code);
    };

    // which basis do this head's candidate rows use? a per-container row is chosen per box type
    const first = bestFor(() => true);
    if (!first) {
      continue;
    }
    if (isContainerBasis(normalizeBasis(first.row.basis)) && boxes.length) {
      // one choice per box type; the same row chosen for several types makes one line
      const perRow = new Map<string, { p: Pick; qty: number; type: string }>();
      for (const g of boxes) {
        const p = bestFor(r => isAnyBox(r.containerType) || sameBox(r.containerType, g.type));
        if (!p) continue;
        const q = groupQuantity(normalizeBasis(p.row.basis), s(g.type), Number(g.count));
        const prev = perRow.get(p.row.id);
        if (prev) prev.qty += q; else perRow.set(p.row.id, { p, qty: q, type: isAnyBox(p.row.containerType) ? '' : s(p.row.containerType) });
      }
      for (const { p, qty, type } of perRow.values()) push(p, qty, type);
    } else {
      push(first, quantityForBasis(normalizeBasis(first.row.basis), facts), isAnyBox(first.row.containerType) ? '' : s(first.row.containerType));
    }
  }

  // (d) the lane's last jobs, for heads no rate priced
  if (s(c.pol) && s(c.pod) && (st.shipments || st.quotes || st.templates)) {
    const lane = laneChargesFor(s(c.pol), s(c.pod), jobTypes[0], c.partyId, { shipments: (st.shipments || []) as Rec[], quotes: (st.quotes || []) as Rec[], templates: (st.templates || []) as Rec[], chargeMaster: heads }, { withBuy: Boolean(c.withBuy) });
    for (const l of lane?.lines || []) {
      const code = up(l.code);
      if (priced.has(code) || (only && !only.has(code))) continue;
      const head = heads.find(h => up(h.code) === code);
      const basis = normalizeBasis(l.basis);
      const quantity = quantityForBasis(basis, facts);
      if (quantity <= 0) continue;
      const info = headInfo(head);
      out.push({
        chargeCode: s(l.code), ...info, name: info.name || s(l.description), basis, quantity, currency: up(l.currency) || 'INR', rate: r2(l.rate), amount: r2(quantity * l.rate),
        source: 'history', sourceId: '', sourceLabel: `From last jobs (${lane!.from})`, containerType: '',
        ...(c.withBuy && l.buyRate ? { buyRate: l.buyRate, buyAmount: r2(quantity * l.buyRate) } : {}),
      });
      priced.add(code);
    }
  }

  // (e) heads with no price, only when asked
  if (c.includeUnpriced) {
    for (const head of heads) {
      const code = up(head.code);
      if (priced.has(code) || (only && !only.has(code))) continue;
      const dir = s(head.direction) || 'Both';
      if (dir !== 'Both' && dir !== c.direction) continue;
      const basis = normalizeBasis(head.defaultBasis);
      out.push({ chargeCode: s(head.code), ...headInfo(head), basis, quantity: quantityForBasis(basis, facts), currency: up(head.defaultCurrency) || 'INR', rate: null, amount: null, source: 'none', sourceId: '', sourceLabel: 'No price in the tariff', containerType: '' });
    }
  }
  return out;
}

/** Totals by currency, and in INR at the given exchange rates (USD rate or a function per currency). */
export function priceTotals(lines: readonly PriceLine[]) {
  const byCurrency: Record<string, number> = {};
  for (const l of lines) if (l.amount !== null) byCurrency[l.currency] = r2((byCurrency[l.currency] || 0) + l.amount);
  return {
    byCurrency,
    inr: (fx: number | ((cur: string) => number)) => r2(Object.entries(byCurrency).reduce((t, [cur, amt]) => t + amt * (cur === 'INR' ? 1 : typeof fx === 'function' ? (fx(cur) || 0) : (cur === 'USD' ? fx : 0)), 0)),
  };
}

// ── adapters: the same line in each screen's shape (so every screen shows the same money) ───────────────
/** basis / quantity / rate as printed: a line where the minimum applied reads "Per shipment, 1 x minimum". */
export function effectiveLine(l: PriceLine): { basis: ChargeBasis; quantity: number; rate: number } {
  if (l.minApplied && l.amount !== null) return { basis: 'Per shipment', quantity: 1, rate: l.amount };
  return { basis: l.basis, quantity: l.quantity, rate: l.rate ?? 0 };
}
export const priceSourceOf = (l: PriceLine) => ({ source: l.source, id: l.sourceId, label: l.sourceLabel });

export function toQuoteLine(l: PriceLine, id: string): QuotationChargeLine {
  const e = effectiveLine(l);
  return {
    id, code: l.chargeCode, description: l.name || l.chargeCode, basis: e.basis, qty: e.quantity, currency: l.currency as any,
    buyRate: l.buyRate ?? 0, rate: e.rate, amount: l.amount ?? 0, paymentTerm: 'Prepaid',
    sacCode: l.sacCode || undefined, gstRate: l.gstRate, rcm: l.rcm, itc: l.itc, taxTreatment: l.taxTreatment,
  };
}

export interface BookingLineShape {
  id: string; chargeCode: string; chargeName: string; category: ChargeItem['category']; currency: string;
  sellAmount: number; buyCostAmount: number; paymentTerm: 'Prepaid' | 'Collect';
  basis?: ChargeBasis; quantity?: number; sellRate?: number; buyRate?: number;
  priceSource?: ChargeItem['priceSource'];
}
export function toBookingLine(l: PriceLine, id: string): BookingLineShape {
  const e = effectiveLine(l);
  return {
    id, chargeCode: l.chargeCode, chargeName: l.name || l.chargeCode, category: l.category, currency: l.currency,
    sellAmount: l.amount ?? 0, buyCostAmount: l.buyAmount ?? 0, paymentTerm: 'Prepaid', basis: e.basis, quantity: e.quantity, sellRate: e.rate,
    ...(l.buyRate !== undefined ? { buyRate: l.buyRate } : {}), priceSource: priceSourceOf(l),
  };
}

/** A job charge. `fx(currency)` = INR per unit; USD falls back to the job's rate (roe). */
export function toJobCharge(l: PriceLine, o: { id: string; roe: number; fx?: (cur: string) => number; billedTo?: ChargeItem['billedTo']; paymentTerm?: ChargeItem['paymentTerm'] }): ChargeItem {
  const e = effectiveLine(l);
  const fx = l.currency === 'INR' ? 1 : (o.fx?.(l.currency) || (l.currency === 'USD' ? o.roe : 0));
  const amount = l.amount ?? 0;
  return {
    id: o.id, chargeCode: l.chargeCode, chargeName: l.name || l.chargeCode, category: l.category, currency: l.currency as any,
    amount, rate: fx, amountInINR: r2(amount * fx), billedTo: o.billedTo || (l.isCost ? 'carrier' : 'shipper'), paymentTerm: o.paymentTerm || 'Prepaid',
    status: 'pending', isCost: l.isCost || undefined, basis: e.basis, quantity: e.quantity, unitRate: e.rate, priceSource: priceSourceOf(l),
  } as ChargeItem;
}

/** An arrival notice charge: in INR at the job's rate (the arrival notice block is INR). */
export function toArrivalNoticeCharge(l: PriceLine, roe: number, fx?: (cur: string) => number): ArrivalNoticeChargeItem {
  const e = effectiveLine(l);
  const rateInr = l.currency === 'INR' ? 1 : (fx?.(l.currency) || (l.currency === 'USD' ? roe : 0));
  const amountINR = r2((l.amount ?? 0) * rateInr);
  const gstAmountINR = r2(amountINR * l.gstRate / 100);
  return { description: l.name || l.chargeCode, currency: l.currency, rate: e.rate, quantity: e.quantity, roe: rateInr, amountINR, gstRate: l.gstRate, gstAmountINR, totalINR: r2(amountINR + gstAmountINR) };
}

/** An invoice line (INR or USD; another currency is turned into INR at its rate and the original is shown). */
export function toInvoiceLine(l: PriceLine, o: { id: string; roe: number; fx?: (cur: string) => number }): InvoiceLineItem {
  const e = effectiveLine(l);
  let currency: 'INR' | 'USD' = l.currency === 'USD' ? 'USD' : 'INR';
  let rate = e.rate; let amount = l.amount ?? 0; let sub = '';
  if (l.currency !== 'INR' && l.currency !== 'USD') {
    const fx = o.fx?.(l.currency) || 0;
    currency = 'INR';
    rate = r2(e.rate * fx); amount = r2(amount * fx);
    sub = fx ? `${l.currency} ${e.rate} x ${e.quantity} at ₹${fx}` : `${l.currency} ${e.rate} x ${e.quantity}: exchange rate not set`;
  }
  const gstAmount = r2(amount * l.gstRate / 100);
  return {
    id: o.id, hsnSacCode: l.sacCode, description: l.name || l.chargeCode, subDescription: sub || undefined, quantity: e.quantity, unit: unitForBasis(e.basis),
    rate, currency, amount, gstRate: l.gstRate, gstAmount, totalAmount: r2(amount + gstAmount),
    sacCode: l.sacCode || undefined, rcm: l.rcm, itc: l.itc, taxTreatment: l.taxTreatment,
  };
}

/**
 * R3: a fill only adds lines for heads that are not on the document yet; a line a person typed (or an earlier fill
 * kept) is never overwritten. Returns the lines and how many were added / kept.
 */
export function fillEmptyLines<T, U extends T>(current: readonly T[], incoming: readonly U[], codeOf: (x: T) => string): { lines: T[]; added: number; kept: number } {
  const have = new Set(current.map(x => up(codeOf(x))).filter(Boolean));
  const add = incoming.filter(x => !have.has(up(codeOf(x))));
  return { lines: [...current, ...add], added: add.length, kept: incoming.length - add.length };
}

/** One sentence for the fill note: "From tariff: 5 lines (2 from Customer rate) — Undo". */
export function fillNote(lines: readonly PriceLine[]): string {
  const by = new Map<string, number>();
  for (const l of lines) { const k = l.source === 'tariff' ? 'Tariff' : l.source === 'customerRate' ? 'Customer rate' : l.source === 'rateRequest' ? l.sourceLabel : l.source === 'history' ? 'Last jobs' : 'No price'; by.set(k, (by.get(k) || 0) + 1); }
  return [...by.entries()].map(([k, v]) => `${v} from ${k}`).join(', ');
}

/** The price context of a job (the same facts for every screen that prices this job). */
export function priceContextOfJob(job: Rec | null | undefined, hblCount: number, today: string, extra: Partial<PriceContext> = {}): PriceContext {
  const j = job || {};
  const imp = s(j.direction) === 'IMPORT' || s(j.jobType) === 'Import';
  const groups = new Map<string, number>();
  for (const b of (j.containers || []) as Rec[]) { const t = s(b.equipmentType || b.containerType || b.size); if (t) groups.set(t, (groups.get(t) || 0) + 1); }
  const service = s(j.cargoMode || j.serviceType);
  const cargo: CargoCategory = j.isHazardous || s(j.commodityClass) === 'HAZARDOUS' ? 'Hazardous' : j.isTempControlled ? 'Reefer' : j.isOog ? 'OOG' : 'General';
  const when = isoDateOf(imp ? (j.eta || j.actualArrival) : (j.etd || j.atd));
  return {
    direction: imp ? 'Import' : 'Export', serviceType: service === 'FCL' || service === 'LCL' ? service : undefined,
    pol: s(j.polCode) || undefined, pod: s(j.podCode) || undefined, fpod: s(j.fpodCode) || undefined,
    line: s(j.shippingLine || j.carrierName) || undefined, partyId: s(imp ? j.consigneeId : j.shipperId) || undefined,
    containers: [...groups.entries()].map(([type, count]) => ({ type, count })), cargoCategory: cargo,
    blCount: Math.max(1, hblCount || 0), cbm: Number(j.volumeCbm) || 0, weightKg: Number(j.grossWeight) || 0,
    date: when || today, rateRequestId: s(j.rateRequestId) || undefined, ...extra,
  };
}

/** Fix 16 1.5: which way a quote goes: its own field, else POL in India = Export, POD in India = Import, else Export. */
export function quoteDirection(q: Rec | null | undefined): RateDirection {
  const d = up(q?.direction || q?.jobType);
  if (d === 'IMPORT') return 'Import';
  if (d === 'EXPORT') return 'Export';
  const pol = up(q?.polCode), pod = up(q?.podCode);
  if (pol.startsWith('IN')) return 'Export';
  if (pod.startsWith('IN')) return 'Import';
  return 'Export';
}

/** The price context of a quote (the same facts the quote builder, "Ask HQ" and the booking from it use). */
export function priceContextOfQuote(q: Rec | null | undefined, today: string, extra: Partial<PriceContext> = {}): PriceContext {
  const x = q || {};
  const rows = (Array.isArray(x.equipmentRows) ? x.equipmentRows : []).filter((r: Rec) => s(r?.containerType) && Number(r?.qty) > 0);
  const containers = rows.length ? rows.map((r: Rec) => ({ type: s(r.containerType), count: Number(r.qty) }))
    : s(x.containerType) && Number(x.containerCount) > 0 ? [{ type: s(x.containerType), count: Number(x.containerCount) }] : [];
  const service = up(x.serviceType);
  const cargo: CargoCategory = x.isHazardous ? 'Hazardous' : containers.some((g: { type: string }) => /RF|REEFER/i.test(g.type)) ? 'Reefer' : 'General';
  return {
    direction: quoteDirection(x), serviceType: service === 'FCL' || service === 'LCL' ? service : undefined,
    pol: s(x.polCode) || undefined, pod: s(x.podCode) || undefined, fpod: s(x.fpodCode) || undefined,
    line: s(x.selectedCarrier) || undefined, partyId: s(x.customerId) || undefined, containers, cargoCategory: cargo,
    blCount: 1, cbm: Number(x.volumeCbm) || 0, weightKg: Number(x.cargoWeightKg) || 0,
    date: isoDateOf(x.etd) || today, rateRequestId: s(x.rateRequestId) || undefined, ...extra,
  };
}

/** The line a person gets when they pick one head (rate null when nothing prices it). */
export function lineForHead(code: string, c: PriceContext, st: PriceState): PriceLine | null {
  const lines = priceLinesFor({ ...c, onlyCodes: [code], includeUnpriced: true }, st);
  return lines.find(l => l.rate !== null) || lines[0] || null;
}

/** What "Fill from tariff" adds: priced lines only; a date-rule line (late fee ...) is only ever suggested. */
export const fillableLines = (lines: readonly PriceLine[]): PriceLine[] => lines.filter(l => l.rate !== null && !l.suggestedOnly);

/** The quick-pick heads of a screen: live heads of this direction, the ones the tariff prices first, at most n. */
export function quickHeads(chargeMaster: readonly Rec[], direction: RateDirection, pricedCodes: readonly string[], n = 10): Rec[] {
  const priced = new Set(pricedCodes.map(up));
  return (chargeMaster || []).filter(h => h && s(h.code) && !h.deletedAt && !h.isCost && (!s(h.direction) || h.direction === 'Both' || h.direction === direction))
    .map((h, i) => ({ h, i })).sort((a, b) => Number(priced.has(up(b.h.code))) - Number(priced.has(up(a.h.code))) || a.i - b.i).slice(0, n).map(x => x.h);
}

/** "From tariff: INMUN → AEJEA — 4 from Tariff, 1 from Customer rate" for the fill note. */
export function fillText(c: PriceContext, lines: readonly PriceLine[]): string {
  const lane = [c.pol, c.pod].filter(Boolean).join(' → ');
  return `Filled ${lines.length} line${lines.length === 1 ? '' : 's'}${lane ? ` for ${lane}` : ''}: ${fillNote(lines)}`;
}
