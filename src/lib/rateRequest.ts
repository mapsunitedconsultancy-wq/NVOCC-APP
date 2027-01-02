/**
 * Fix 16 Phase 2: rate requests with HQ approval. Pure (no React, no network): the Rate requests screen, the party page,
 * the quote, the approval inbox, the Owner screen and the booking wizard all call these, so a request is in the same tab,
 * with the same "n of m BLs used", everywhere.
 *
 * One type: the old `SpecialRateRequest` (saved under `srrs`), with optional Fix 16 fields. An old request (no lines, no
 * ids) still shows through its text fields.
 */
import type { SpecialRateRequest, RateRequestLine } from '../types';
import type { CustomerRate, CargoCategory, RateDirection, RateService } from './tariff';
import { isoDateOf, dateText, laneText, RATE_DIRECTIONS, RATE_CONTAINER_TYPES } from './tariff';
import { priceLinesFor, type PriceState, type PriceLine } from './priceFinder';
import { CHARGE_BASES, isContainerBasis, normalizeBasis } from './chargeBasis';
import { CURRENCIES } from './exchangeRates';
import { headAppliesTo } from './usualHeads';

type Rec = Record<string, any>;
const s = (v: unknown) => String(v ?? '').trim();
const up = (v: unknown) => s(v).toUpperCase();
const r2 = (x: number) => Math.round(x * 100) / 100;

export type RateRequestTab = 'Pending' | 'Approved' | 'Utilised' | 'Rejected';
export const RATE_REQUEST_TABS: readonly RateRequestTab[] = ['Pending', 'Approved', 'Utilised', 'Rejected'];
export const RATE_TYPES: readonly SpecialRateRequest['rateType'][] = ['Contract Rate', 'Voyage Specific', 'Service Specific', 'Single Lot Rate', 'Slot'];

/** live requests: soft-deleted ones never show (R7) */
export const liveRateRequests = <T extends Partial<SpecialRateRequest>>(list: readonly T[] | null | undefined): T[] =>
  (list || []).filter(r => r && !r.deletedAt && !(r as Rec).deleted_at);

/** The number to show: the RR number once sent to HQ, "Draft" before. */
export const rrLabel = (r: Partial<SpecialRateRequest> | null | undefined) => s(r?.srrNumber) || 'Draft';

/** The jobs a request was used by (the Fix 16 list, else the old single converted booking). */
export function jobsOfRequest(r: Partial<SpecialRateRequest>): string[] {
  const ids = (r.usedByJobIds || []).map(s).filter(Boolean);
  if (ids.length) return Array.from(new Set(ids));
  return s(r.convertedBookingId) ? [s(r.convertedBookingId)] : [];
}

/** BLs used: each linked job counts its live HBLs, at least 1. */
export function usedBls(r: Partial<SpecialRateRequest>, blCountOfJob?: (jobId: string) => number): number {
  return jobsOfRequest(r).reduce((t, id) => t + Math.max(1, Number(blCountOfJob?.(id)) || 0), 0);
}

export interface RateRequestView {
  tab: RateRequestTab;
  /** a small badge: Draft (not sent), Sent to HQ, Countered, Expired */
  badge: '' | 'Draft' | 'Sent to HQ' | 'Countered' | 'Expired';
  used: number;
  agreed: number;
  expired: boolean;
  /** "2 of 5 BLs used" ("" for a request not approved) */
  usedText: string;
}

/**
 * The one reader of a request's tab. Approved moves to Utilised when its agreed BLs are used, or when its dates ended with
 * at least one job; an Approved request that expired with no job stays in Approved with an "Expired" badge.
 */
export function rateRequestView(r: Partial<SpecialRateRequest>, today: string, blCountOfJob?: (jobId: string) => number): RateRequestView {
  const status = s(r.status);
  const used = usedBls(r, blCountOfJob);
  const agreed = Math.max(0, Number(r.noOfBlsAgreed) || 0);
  const to = isoDateOf(r.effectTo);
  const expired = Boolean(to) && to < s(today).slice(0, 10);
  const usedText = status === 'Approved' || status === 'Utilised' ? `${used} of ${agreed || '—'} BLs used` : '';
  const base = { used, agreed, expired, usedText };
  if (status === 'Rejected') return { ...base, tab: 'Rejected', badge: '' };
  if (status === 'Utilised') return { ...base, tab: 'Utilised', badge: '' };
  if (status === 'Approved') {
    if ((agreed > 0 && used >= agreed) || (expired && used >= 1)) return { ...base, tab: 'Utilised', badge: '' };
    return { ...base, tab: 'Approved', badge: expired ? 'Expired' : '' };
  }
  if (status === 'Countered' || status === 'Line Counter') return { ...base, tab: 'Pending', badge: 'Countered' };
  if (status === 'Submitted') return { ...base, tab: 'Pending', badge: 'Sent to HQ' };
  return { ...base, tab: 'Pending', badge: 'Draft' };
}

export function rateRequestCounts(list: readonly Partial<SpecialRateRequest>[], today: string, blCountOfJob?: (jobId: string) => number): Record<RateRequestTab, number> {
  const out: Record<RateRequestTab, number> = { Pending: 0, Approved: 0, Utilised: 0, Rejected: 0 };
  for (const r of liveRateRequests(list)) out[rateRequestView(r, today, blCountOfJob).tab] += 1;
  return out;
}

/** The request's customer by id (the party the rates are for). */
export const customerOf = (r: Partial<SpecialRateRequest>) => s(r.customerId) || s(r.shipperId);

/** The requests of one party (as customer, shipper, forwarder, principal or rebate party; old ones by name). */
export function rateRequestsOfParty(list: readonly Partial<SpecialRateRequest>[], party: { id?: string; name?: string }): Partial<SpecialRateRequest>[] {
  const id = s(party.id); const name = up(party.name);
  return liveRateRequests(list).filter(r =>
    (id && [r.customerId, r.shipperId, r.forwarderId, r.principalId, r.rebatePartyId].some(x => s(x) === id))
    || (!r.customerId && name && [r.bookingParty, r.shipper, r.forwarder].some(x => up(x) === name)));
}

// ── lines, pre-filled by the price finder (2.2) ────────────────────────────────────────────────────

export interface RateRequestLane {
  direction: RateDirection;
  serviceType?: RateService;
  pol?: string;
  pod?: string;
  fpod?: string;
  shippingLine?: string;
  customerId?: string;
  containers: Array<{ type: string; count: number }>;
  cargoCategory?: CargoCategory;
  date?: string;
}

const lineKey = (code: string, box: string) => `${up(code)}|${up(box)}`;

/**
 * The lines a new request starts with: for every head the tariff (or the customer's rate) prices on this lane, one line
 * per box type for a per-container head (one line for a per-BL head), with the tariff rate, the customer's current rate
 * and the requested rate set to the best of the two. Freight heads are "freight" lines, the rest "service" lines
 * (the included services, ticked). No price is invented: a head nobody priced is not listed.
 */
export function rateRequestLinesFor(lane: RateRequestLane, st: PriceState, opts: { withBuy?: boolean; newId: () => string }): RateRequestLine[] {
  const boxes = (lane.containers || []).filter(g => g && s(g.type) && Number(g.count) > 0);
  const groups = boxes.length ? boxes.map(g => [{ type: s(g.type), count: 1 }]) : [[]];
  const ctx = (partyId: string | undefined, containers: Array<{ type: string; count: number }>) => ({
    direction: lane.direction, serviceType: lane.serviceType, pol: lane.pol, pod: lane.pod, fpod: lane.fpod, line: lane.shippingLine,
    partyId, containers, cargoCategory: lane.cargoCategory, date: lane.date, withBuy: opts.withBuy, blCount: 1,
  });
  const heads = new Map<string, Rec>();
  for (const h of (st.chargeMaster || []) as Rec[]) if (h && !h.deletedAt && s(h.code)) heads.set(up(h.code), h);
  const tariff = new Map<string, PriceLine>();
  const customer = new Map<string, PriceLine>();
  const order: string[] = [];
  const keyOf = (l: PriceLine, box: string) => lineKey(l.chargeCode, isContainerBasis(normalizeBasis(l.basis)) ? (l.containerType || box) : '');
  for (const g of groups) {
    const box = g[0]?.type || '';
    const noParty = priceLinesFor(ctx(undefined, g), st).filter(l => l.rate !== null && !l.suggestedOnly && !l.isCost);
    for (const l of noParty) { const k = keyOf(l, box); if (!tariff.has(k)) { tariff.set(k, l); if (!order.includes(k)) order.push(k); } }
    if (s(lane.customerId)) {
      const mine = priceLinesFor(ctx(s(lane.customerId), g), st).filter(l => l.rate !== null && !l.suggestedOnly && !l.isCost && (l.source === 'customerRate' || l.source === 'rateRequest'));
      for (const l of mine) { const k = keyOf(l, box); if (!customer.has(k)) { customer.set(k, l); if (!order.includes(k)) order.push(k); } }
    }
  }
  return order.map(k => {
    const t = tariff.get(k); const c = customer.get(k);
    const l = (c || t)!;
    const [code, box] = k.split('|');
    const head = heads.get(code);
    const freight = headAppliesTo(head as any) === 'Freight' || s(head?.category) === 'Freight';
    // the requested rate starts at what the customer has today (their rate, else the tariff), in the line's currency
    const sameCur = (x?: PriceLine) => x && up(x.currency) === up(l.currency);
    return {
      id: opts.newId(), kind: freight ? 'freight' : 'service', chargeCode: l.chargeCode, containerType: box ? (boxes.find(b => up(b.type) === box)?.type || box) : '',
      basis: l.basis, currency: l.currency, requestedRate: Number(l.rate) || 0,
      ...(sameCur(t) ? { tariffRate: Number(t!.rate) } : {}),
      ...(sameCur(c) ? { customerRate: Number(c!.rate) } : {}),
      // the buy rate is the tariff's (a customer rate seldom carries one)
      ...(opts.withBuy && (c?.buyRate ?? t?.buyRate) !== undefined ? { buyRate: (c?.buyRate ?? t?.buyRate)! } : {}),
      included: true,
    } as RateRequestLine;
  });
}

/** difference requested − (customer rate, else tariff rate); null when neither is known */
export function lineDifference(l: Partial<RateRequestLine>): number | null {
  const ref = l.customerRate ?? l.tariffRate;
  return ref === undefined || ref === null ? null : r2((Number(l.requestedRate) || 0) - Number(ref));
}
/** margin per unit (finance only): the rate that will be charged − buy */
export function lineMargin(l: Partial<RateRequestLine>): number | null {
  if (l.buyRate === undefined || l.buyRate === null) return null;
  const sell = l.approvedRate ?? l.counterRate ?? l.requestedRate;
  return r2((Number(sell) || 0) - Number(l.buyRate));
}

/**
 * The buy rate of each line, worked out when a finance person opens the request (never stored by a Sales login, who
 * cannot see buy rates): from the price finder for the request's lane, by charge code and box type. Display only.
 */
export function buyRatesOf(r: Partial<SpecialRateRequest>, st: PriceState, today: string): Map<string, number> {
  const out = new Map<string, number>();
  if (!r.pol && !r.pod) return out;
  let n = 0;
  const made = rateRequestLinesFor({
    direction: (r.direction || 'Export') as RateDirection, serviceType: r.serviceType as any, pol: r.pol, pod: r.pod, fpod: r.fpod, shippingLine: r.shippingLine,
    customerId: r.customerId, containers: r.containers || [], cargoCategory: r.cargoCategory as any, date: isoDateOf(r.effectFrom) || today,
  }, st, { withBuy: true, newId: () => `b${++n}` });
  for (const l of made) if (l.buyRate !== undefined && l.buyRate !== null) out.set(`${up(l.chargeCode)}|${s(l.containerType)}`, Number(l.buyRate));
  return out;
}
export const buyKey = (l: Partial<RateRequestLine>) => `${up(l.chargeCode)}|${s(l.containerType)}`;

/** The lines a request really asks for (unticked services are left out). */
export const askedLines = (r: Partial<SpecialRateRequest>) => (r.lines || []).filter(l => l && l.included !== false);

export interface RateRequestCheckContext {
  partyIds: ReadonlySet<string>;
  heads: ReadonlyArray<{ code?: string }>;
}

/** What stops a request being sent to HQ (empty = fine). */
export function rateRequestProblems(r: Partial<SpecialRateRequest>, ctx: RateRequestCheckContext): string[] {
  const out: string[] = [];
  const cust = s(r.customerId);
  if (!cust) out.push('Pick the customer.');
  else if (!ctx.partyIds.has(cust)) out.push('That customer is not in your Party Master.');
  if (!RATE_DIRECTIONS.includes(r.direction as RateDirection)) out.push('Pick Export or Import.');
  if (!s(r.pol)) out.push('Pick the port of loading.');
  if (!s(r.pod)) out.push('Pick the port of discharge.');
  const boxes = (r.containers || []).filter(g => g && Number(g.count) > 0);
  if (r.serviceType !== 'LCL' && boxes.length === 0) out.push('Add the boxes (type and how many).');
  for (const g of boxes) if (!RATE_CONTAINER_TYPES.includes(s(g.type))) out.push(`Box type ${s(g.type)} is not in the list.`);
  const from = isoDateOf(r.effectFrom); const to = isoDateOf(r.effectTo);
  if (!from) out.push('Type the date the rate starts (valid from).');
  if (!to) out.push('Type the date the rate ends (valid to).');
  if (from && to && to < from) out.push('Valid to is before valid from.');
  if (!(Number(r.noOfBlsAgreed) >= 1)) out.push('Type how many BLs the rate is for (1 or more).');
  const lines = askedLines(r);
  if (lines.length === 0) out.push('Add at least one line with the rate you ask for.');
  const live = new Set((ctx.heads || []).map(h => up(h.code)));
  lines.forEach((l, i) => {
    const n = `Line ${i + 1}`;
    if (!live.has(up(l.chargeCode))) out.push(`${n}: ${s(l.chargeCode) || '(no head)'} is not a live head in your Charge Master.`);
    if (!(CURRENCIES as readonly string[]).includes(up(l.currency))) out.push(`${n}: currency ${s(l.currency) || '(blank)'} is not in the list.`);
    if (!(CHARGE_BASES as readonly string[]).includes(s(l.basis))) out.push(`${n}: pick a basis.`);
    if (!(Number(l.requestedRate) >= 0) || s(l.requestedRate) === '') out.push(`${n}: type the rate you ask for (0 or more).`);
  });
  return out;
}

// ── HQ decides (2.3) ───────────────────────────────────────────────────────────────────────────────

export interface Decider { id?: string; name?: string }

/** Who may decide: the right "Approve a rate request", and never the person who asked. */
export function mayDecideRateRequest(user: Decider, r: Partial<SpecialRateRequest>, hasRight: boolean): { ok: boolean; why: string } {
  if (!hasRight) return { ok: false, why: 'Needs the right "Approve a rate request" (Settings > Roles).' };
  const own = (s(r.requestedById) && s(r.requestedById) === s(user.id)) || (!s(r.requestedById) && s(r.requestedBy) && up(r.requestedBy) === up(user.name));
  if (own) return { ok: false, why: 'Nobody approves their own rate request. Another person with the right must decide it.' };
  if (s(r.status) !== 'Submitted') return { ok: false, why: 'Only a request sent to HQ can be decided.' };
  return { ok: true, why: '' };
}

const money = (cur: string, v: number) => `${up(cur)} ${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const perText = (l: Partial<RateRequestLine>) => {
  const b = s(l.basis);
  if (isContainerBasis(normalizeBasis(b))) return `per ${s(l.containerType) || 'container'}`;
  return b.toLowerCase().replace(/\s*\(any\)/, '');
};

/** "USD 850 per 40'HC, valid to 31-Jan-2027" (+ " and 3 more lines") — the audit / toast line of a decision */
export function rateSummary(r: Partial<SpecialRateRequest>, which: 'requested' | 'approved' | 'counter'): string {
  const lines = askedLines(r);
  const rate = (l: RateRequestLine) => which === 'approved' ? (l.approvedRate ?? l.requestedRate) : which === 'counter' ? (l.counterRate ?? l.requestedRate) : l.requestedRate;
  const first = lines.find(l => l.kind === 'freight') || lines[0];
  const head = first ? `${s(first.chargeCode)} ${money(first.currency, rate(first))} ${perText(first)}` : 'no lines';
  const more = lines.length > 1 ? ` and ${lines.length - 1} more line${lines.length > 2 ? 's' : ''}` : '';
  return `${head}${more}, valid to ${dateText(isoDateOf(r.effectTo))}`;
}

/**
 * Approve: each asked line is approved as asked, or at the rate HQ typed for it. The request becomes Approved with who
 * and when. (The customer rates are made by customerRatesFromRequest.)
 */
export function approveRateRequest(r: SpecialRateRequest, rates: Record<string, number | undefined>, by: string, today: string, note?: string, byId?: string): SpecialRateRequest {
  return {
    ...r,
    // approvedById: the login that approved (the server checks it against the saving login when approval is needed)
    status: 'Approved', approvedBy: by, approvedDate: today, approvalRemarks: s(note) || r.approvalRemarks, ...(byId ? { approvedById: byId } : {}),
    lines: (r.lines || []).map(l => l.included === false ? l : { ...l, approvedRate: r2(Number(rates[l.id] ?? l.counterRate ?? l.requestedRate) || 0) }),
  };
}

/** Counter: HQ sends the request back with other rates; sales can accept them and send it again. */
export function counterRateRequest(r: SpecialRateRequest, rates: Record<string, number | undefined>, by: string, today: string, note?: string): SpecialRateRequest {
  return {
    ...r, status: 'Countered', counteredBy: by, counteredDate: today, approvalRemarks: s(note) || r.approvalRemarks,
    lines: (r.lines || []).map(l => rates[l.id] === undefined ? l : { ...l, counterRate: r2(Number(rates[l.id]) || 0) }),
  };
}

/** Sales takes HQ's counter rates as the new ask (the request is then sent again). */
export function acceptCounter(r: SpecialRateRequest): SpecialRateRequest {
  return { ...r, lines: (r.lines || []).map(l => l.counterRate === undefined ? l : { ...l, requestedRate: l.counterRate, counterRate: undefined }) };
}

/** Reject needs a reason. */
export function rejectRateRequest(r: SpecialRateRequest, reason: string, by: string, today: string): SpecialRateRequest | { error: string } {
  if (!s(reason)) return { error: 'Type the reason for the rejection (the person who asked sees it).' };
  return { ...r, status: 'Rejected', rejectReason: s(reason), approvedBy: by, approvedDate: today, approvalRemarks: s(reason) };
}

/**
 * The customer rates an approval makes: one per approved line (slot lines are buy side and make none), for the request's
 * customer, lane, box and dates, with source "Rate request" and the request's id, so the price finder uses them first.
 */
export function customerRatesFromRequest(r: SpecialRateRequest, newId: () => string, stamp: { by: string; at: string }): CustomerRate[] {
  if (s(r.status) !== 'Approved' || !s(r.customerId)) return [];
  return askedLines(r).filter(l => l.kind !== 'slot' && l.approvedRate !== undefined).map(l => ({
    id: newId(),
    chargeCode: up(l.chargeCode),
    direction: (r.direction || 'Export') as RateDirection,
    serviceType: (r.serviceType || 'Any') as RateService,
    pol: up(r.pol), pod: up(r.pod), fpod: up(r.fpod) || 'Any',
    shippingLine: s(r.shippingLine) || 'Any',
    containerType: s(l.containerType) || 'Any',
    cargoCategory: (r.cargoCategory || 'Any') as CargoCategory,
    basis: normalizeBasis(l.basis),
    currency: up(l.currency),
    sellRate: r2(Number(l.approvedRate) || 0),
    ...(l.buyRate !== undefined ? { buyRate: l.buyRate } : {}),
    validFrom: isoDateOf(r.effectFrom), validTo: isoDateOf(r.effectTo) || undefined,
    remarks: `Rate request ${rrLabel(r)}`,
    partyId: s(r.customerId), rateRequestId: r.id, source: 'Rate request',
    createdBy: stamp.by, createdAt: stamp.at,
  } as CustomerRate));
}

/** A job made from the request is added to its list once. */
export function linkJobToRequest(r: SpecialRateRequest, jobId: string): SpecialRateRequest {
  const ids = jobsOfRequest(r);
  if (!s(jobId) || ids.includes(s(jobId))) return r;
  return { ...r, usedByJobIds: [...ids, s(jobId)], convertedBookingId: r.convertedBookingId || s(jobId) };
}

// ── from a request to a booking (2.4) ──────────────────────────────────────────────────────────────

export interface RateRequestBooking {
  rateRequestId: string;
  direction: RateDirection;
  serviceType: 'FCL' | 'LCL';
  shipperId: string;
  consigneeId: string;
  forwarderId: string;
  pol: string; pod: string; fpod: string;
  shippingLine: string;
  containers: Array<{ type: string; count: number }>;
  commodity: string;
  hsCode: string;
  hazardous: boolean;
  label: string;
}

/** What the booking wizard opens with. Export: the customer is the shipper; import: the consignee. */
export function bookingFromRateRequest(r: SpecialRateRequest): RateRequestBooking {
  const dir = (r.direction || 'Export') as RateDirection;
  const cust = s(r.customerId);
  return {
    rateRequestId: r.id, direction: dir, serviceType: r.serviceType === 'LCL' ? 'LCL' : 'FCL',
    shipperId: dir === 'Export' ? (s(r.shipperId) || cust) : s(r.shipperId),
    consigneeId: dir === 'Import' ? cust : '',
    forwarderId: s(r.forwarderId),
    pol: up(r.pol), pod: up(r.pod), fpod: up(r.fpod) || up(r.pod), shippingLine: s(r.shippingLine),
    containers: (r.containers || []).filter(g => Number(g.count) > 0).map(g => ({ type: s(g.type), count: Number(g.count) })),
    commodity: s(r.commodity), hsCode: s(r.hsCode), hazardous: r.cargoCategory === 'Hazardous',
    label: `Rate request ${rrLabel(r)}: ${laneText(r)}`,
  };
}

/** May a booking be made from it? Approved and not used up. */
export function canBookFrom(r: Partial<SpecialRateRequest>, today: string, blCountOfJob?: (jobId: string) => number): { ok: boolean; why: string } {
  const v = rateRequestView(r, today, blCountOfJob);
  if (s(r.status) !== 'Approved') return { ok: false, why: 'Only an approved request makes a booking.' };
  if (v.tab === 'Utilised') return { ok: false, why: `All ${v.agreed} agreed BLs are used.` };
  if (v.expired) return { ok: false, why: `The rate ended on ${dateText(isoDateOf(r.effectTo))}.` };
  return { ok: true, why: '' };
}

// ── from a quote (2.5) ─────────────────────────────────────────────────────────────────────────────

/** The quote lines priced below the customer's rate or the tariff (same currency), for "Ask HQ". */
export function quoteLinesBelowTariff(q: Rec, lines: readonly PriceLine[]): Array<{ code: string; quoted: number; reference: number; currency: string; from: string }> {
  const out: Array<{ code: string; quoted: number; reference: number; currency: string; from: string }> = [];
  for (const ql of (q.chargeLines || q.charges || []) as Rec[]) {
    const code = up(ql.code || ql.chargeCode);
    const ref = lines.find(l => up(l.chargeCode) === code && up(l.currency) === up(ql.currency) && l.rate !== null && !l.isCost);
    const quoted = Number(ql.rate ?? ql.sellRate) || 0;
    if (ref && quoted < Number(ref.rate)) out.push({ code, quoted, reference: Number(ref.rate), currency: up(ql.currency), from: ref.sourceLabel });
  }
  return out;
}

/** A request made from a quote: its customer, lane, boxes, cargo and lines (the quote's rates are the ask). */
export function rateRequestFromQuote(q: Rec, lines: readonly PriceLine[], opts: { direction: RateDirection; newId: () => string; today: string; by: string; byId?: string }): Partial<SpecialRateRequest> {
  const boxes: Array<{ type: string; count: number }> = Array.isArray(q.equipmentRows) && q.equipmentRows.length
    ? q.equipmentRows.map((e: Rec) => ({ type: s(e.containerType), count: Number(e.qty) || 0 })).filter((g: { count: number }) => g.count > 0)
    : (s(q.containerType) ? [{ type: s(q.containerType), count: Math.max(1, Number(q.containerCount) || 1) }] : []);
  const firstBox = boxes[0]?.type || '';
  const reqLines: RateRequestLine[] = ((q.chargeLines || []) as Rec[]).filter(l => s(l.code) && !l.isCost).map(l => {
    const code = up(l.code);
    const ref = lines.find(x => up(x.chargeCode) === code && up(x.currency) === up(l.currency));
    const basis = normalizeBasis(l.basis);
    return {
      id: opts.newId(), kind: s(l.category) === 'Freight' || code === 'OFR' ? 'freight' : 'service', chargeCode: code,
      containerType: isContainerBasis(basis) ? (s(l.containerType) || firstBox) : '', basis, currency: up(l.currency) || 'USD',
      requestedRate: r2(Number(l.rate) || 0),
      ...(ref && ref.source === 'tariff' ? { tariffRate: Number(ref.rate) } : {}),
      ...(ref && (ref.source === 'customerRate' || ref.source === 'rateRequest') ? { customerRate: Number(ref.rate) } : {}),
      included: true,
    } as RateRequestLine;
  });
  return {
    srrNumber: '', status: 'Open', quoteId: s(q.id), customerId: s(q.customerId), bookingParty: s(q.customerName), shipper: s(q.customerName),
    principal: s(q.selectedCarrier), shippingLine: s(q.selectedCarrier), salesPerson: opts.by,
    direction: opts.direction, serviceType: s(q.serviceType) === 'LCL' ? 'LCL' : 'FCL',
    pol: up(q.polCode), pod: up(q.podCode), fpod: up(q.fpodCode), commodity: s(q.commodity), hsCode: s(q.hsCode),
    cargoCategory: q.isHazardous ? 'Hazardous' : 'General', containers: boxes,
    noOfBlsAgreed: 1, effectFrom: opts.today, effectTo: isoDateOf(q.validUntil) || '', rateType: 'Single Lot Rate',
    dpdFlag: false, items: [], lines: reqLines, requestedBy: opts.by, requestedById: opts.byId, requestedDate: opts.today,
    remarks: `From quote ${s(q.quoteNumber)}`,
  };
}

/**
 * 2.5: a quote converted to a booking after its rate request was approved: each line whose head (and currency) the
 * request approved takes the approved rate and says so. Other lines stay as the quote had them.
 */
export function applyApprovedRates<T extends { chargeCode: string; currency: string; quantity?: number; sellRate?: number; sellAmount?: number; priceSource?: { source: string; id: string; label: string } }>(
  lines: readonly T[], r: Partial<SpecialRateRequest> | null | undefined, box?: string,
): T[] {
  if (!r || !['Approved', 'Utilised'].includes(s(r.status))) return [...lines];
  const approved = askedLines(r).filter(l => l.approvedRate !== undefined && l.kind !== 'slot');
  return lines.map(line => {
    const cands = approved.filter(a => up(a.chargeCode) === up(line.chargeCode) && up(a.currency) === up(line.currency));
    const a = cands.find(x => box && up(x.containerType) === up(box)) || cands[0];
    if (!a) return line;
    const qty = Number(line.quantity) || 1;
    return { ...line, sellRate: a.approvedRate, sellAmount: r2(qty * Number(a.approvedRate)), priceSource: { source: 'rateRequest', id: s(r.id), label: `Rate request ${rrLabel(r)}` } };
  });
}
