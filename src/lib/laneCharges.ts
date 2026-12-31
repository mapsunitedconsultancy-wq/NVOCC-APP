/**
 * Fix 15b E3: the usual charge lines of a lane (POL + POD, and the box type when it has history), learned from the
 * last 10 live jobs and quotes on it: the heads found on at least half of them, each with its most common basis and
 * its latest rate. The customer's own jobs on the lane win over the general lane; a saved lane set (the quote
 * builder's existing lane templates, saved with their lane) wins over both. No history = nothing: no rate is ever
 * invented. An archived Charge Master head is never filled. Pure: no React, no network; computed, never stored.
 */
import { parseManifestDate } from './manifestDocs';
import { normalizeBasis, type ChargeBasis } from './chargeBasis';

type Rec = Record<string, any>;
const s = (v: unknown) => String(v ?? '').trim();
const up = (v: unknown) => s(v).toUpperCase();
const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
const live = (r: Rec) => r && !r.deleted_at && !r.deletedAt;

export interface LaneLine { code: string; description: string; basis: ChargeBasis; currency: string; rate: number; buyRate: number; paymentTerm: 'Prepaid' | 'Collect' }
export interface LaneCharges { lines: LaneLine[]; from: string; count: number }
interface Source { t: number; i: number; partyId: string; box: string; sell: Rec[]; cost: Rec[] }

const timeOf = (v: unknown) => { const d = parseManifestDate(s(v)); return d ? d.getTime() : -Infinity; };
const sameBox = (a: string, b: string) => Boolean(a) && Boolean(b) && up(a).replace(/[^0-9A-Z]/g, '') === up(b).replace(/[^0-9A-Z]/g, '');

/** a lane template saved with this lane (and this box type when it has one) */
export function templateForLane(templates: Rec[], pol: string, pod: string, equipment?: string): Rec | null {
  const list = (templates || []).filter(t => live(t) && up(t.polCode) === up(pol) && up(t.podCode) === up(pod) && (t.lines || []).length);
  return list.find(t => t.equipment && sameBox(t.equipment, s(equipment))) || list.find(t => !t.equipment) || null;
}

export const laneNote = (r: LaneCharges) => (r.from.startsWith('saved') ? `Filled from the ${r.from}` : `Filled from ${r.from}`);

export function laneChargesFor(pol: string, pod: string, equipment: string | undefined, partyId: string | undefined, st: { shipments: Rec[]; quotes?: Rec[]; templates?: Rec[]; chargeMaster?: Rec[] }, opts: { withBuy: boolean }): LaneCharges | null {
  if (!s(pol) || !s(pod)) return null;
  const archived = new Set((st.chargeMaster || []).filter(m => m && (m.deletedAt || m.deleted_at || m.archived)).map(m => up(m.code)));
  const keep = (code: string) => Boolean(code) && !archived.has(up(code));
  const tpl = templateForLane(st.templates || [], pol, pod, equipment);
  if (tpl) {
    const lines = (tpl.lines as Rec[]).filter(l => keep(s(l.code))).map(l => ({
      code: s(l.code), description: s(l.description), basis: normalizeBasis(l.basis), currency: up(l.currency) || 'INR',
      rate: n(l.rate), buyRate: opts.withBuy ? n(l.buyRate) : 0, paymentTerm: l.paymentTerm === 'Collect' ? 'Collect' as const : 'Prepaid' as const,
    }));
    if (lines.length) return { lines, from: `saved lane set ${s(tpl.name)}`, count: 1 };
  }
  const sources: Source[] = [];
  (st.shipments || []).forEach((j, i) => {
    if (!live(j) || s(j.status) === 'cancelled' || up(j.polCode) !== up(pol) || up(j.podCode) !== up(pod)) return;
    const charges = ((j.charges || []) as Rec[]).filter(c => c && !c.deletedAt);
    const sell = charges.filter(c => !c.isCost).map(c => ({ code: s(c.chargeCode), description: s(c.chargeName), basis: c.basis, currency: c.currency, rate: n(c.unitRate) || n(c.amount) / (n(c.quantity) || 1), paymentTerm: c.paymentTerm }));
    const cost = charges.filter(c => c.isCost).map(c => ({ code: s(c.chargeCode), rate: n(c.unitRate) || n(c.amount) / (n(c.quantity) || 1) }));
    if (sell.length) sources.push({ t: timeOf(j.createdDate || j.bookingDate || j.etd), i, partyId: s(j.shipperId) || s(j.consigneeId), box: s((j.containers || [])[0]?.equipmentType), sell, cost });
  });
  const base = sources.length;
  (st.quotes || []).forEach((q, k) => {
    if (!live(q) || /lost|expired|cancel/i.test(s(q.stage || q.status)) || up(q.polCode) !== up(pol) || up(q.podCode) !== up(pod)) return;
    const lines = (q.chargeLines || []) as Rec[];
    const sell = lines.filter(l => n(l.rate) > 0).map(l => ({ code: s(l.code), description: s(l.description), basis: l.basis, currency: l.currency, rate: n(l.rate), paymentTerm: l.paymentTerm }));
    const cost = lines.filter(l => n(l.buyRate) > 0).map(l => ({ code: s(l.code), rate: n(l.buyRate) }));
    if (sell.length) sources.push({ t: timeOf(q.createdAt || q.issueDate), i: base + k, partyId: s(q.customerId), box: s(q.containerType || q.equipmentRows?.[0]?.containerType), sell, cost });
  });
  if (!sources.length) return null;
  const newestFirst = (a: Source, b: Source) => (b.t - a.t) || (b.i - a.i);
  let pool = sources;
  const byBox = equipment ? pool.filter(x => sameBox(x.box, equipment)) : [];
  if (byBox.length) pool = byBox;
  const mine = partyId ? pool.filter(x => x.partyId === s(partyId)) : [];
  const forParty = mine.length > 0;
  if (forParty) pool = mine;
  pool = [...pool].sort(newestFirst).slice(0, 10);
  // heads on at least half of the jobs / quotes, most common first, then in the newest record's order
  const seen = new Map<string, number>(); const order: string[] = [];
  for (const src of pool) for (const code of new Set(src.sell.map(l => up(l.code)).filter(Boolean))) { if (!seen.has(code)) order.push(code); seen.set(code, (seen.get(code) || 0) + 1); }
  const need = Math.ceil(pool.length / 2);
  const heads = order.filter(c => (seen.get(c) || 0) >= need && keep(c)).sort((a, b) => (seen.get(b)! - seen.get(a)!) || (order.indexOf(a) - order.indexOf(b)));
  const lines: LaneLine[] = heads.map(code => {
    const all = pool.flatMap(src => src.sell.filter(l => up(l.code) === code));
    const latest = all[0];
    const basisCount = new Map<string, number>();
    for (const l of all) { const b = normalizeBasis(l.basis); basisCount.set(b, (basisCount.get(b) || 0) + 1); }
    let basis = normalizeBasis(latest.basis); let best = 0;
    for (const l of all) { const b = normalizeBasis(l.basis); if (basisCount.get(b)! > best) { best = basisCount.get(b)!; basis = b; } }
    const buy = pool.flatMap(src => src.cost.filter(l => up(l.code) === code))[0];
    return {
      code: s(latest.code), description: s(latest.description), basis, currency: up(latest.currency) || 'INR',
      rate: Math.round(n(latest.rate) * 100) / 100, buyRate: opts.withBuy && buy ? Math.round(n(buy.rate) * 100) / 100 : 0,
      paymentTerm: latest.paymentTerm === 'Collect' ? 'Collect' : 'Prepaid',
    };
  });
  if (!lines.length) return null;
  const what = `${pool.length === 1 ? '' : `last ${pool.length} `}job${pool.length === 1 ? '' : 's'}`;
  return { lines, count: pool.length, from: forParty ? `this customer's ${pool.length === 1 ? 'last job' : what} on this lane` : `this lane's ${pool.length === 1 ? 'last job' : what}` };
}
