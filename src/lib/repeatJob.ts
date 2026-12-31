/**
 * Fix 15b E1: "Repeat this job". A new-job draft that copies what stays the same from one shipment to the next
 * (parties, route, cargo, HS, package kind, box types and counts, freight terms, charge lines) and leaves empty what
 * belongs to one sailing only: job no, booking no, vessel / voyage / sailing, dates and cut-offs, boxes and seals,
 * weights, VGM, SI, HBL / MBL numbers, invoices, payments, documents. Pure (no React, no network).
 *
 * The draft opens the existing booking wizard; the person checks it and presses the existing Save. Charge lines are
 * planned lines (no invoice link, no status). A line in a currency the wizard does not take (not INR / USD) becomes
 * INR at today's company rate (the caller's rateFor, the Exchange Rates rule), or at its booked INR value.
 */
import { parseManifestDate } from './manifestDocs';

type Rec = Record<string, any>;
const s = (v: unknown) => String(v ?? '').trim();
const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };

export interface RepeatChargeLine {
  code: string; name: string; category: string; currency: 'INR' | 'USD'; basis: string; quantity: number;
  sellRate: number; buyRate: number; paymentTerm: 'Prepaid' | 'Collect';
}
export interface RepeatDraft {
  fromJobId: string; fromJobLabel: string;
  jobType: 'Export' | 'Import' | 'Cross-trade'; mode: 'Ocean' | 'Air'; serviceType: 'FCL' | 'LCL' | 'Breakbulk'; incoterm: string;
  shipperId: string; consigneeId: string; notifyPartyName: string; carrierId: string; agentId: string;
  slotOperatorName: string; coloadFromPartyName: string;
  placeOfReceipt: string; polCode: string; podCode: string; fpodCode: string; placeOfDelivery: string;
  cargoDescription: string; hsCode: string; packageType: string;
  isHazardous: boolean; unNumber: string; dgClass: string;
  equipment: Array<{ type: string; count: number }>;
  charges: RepeatChargeLine[];
}

export const repeatAuditText = (newJob: string, fromJob: string) => `Job ${newJob} repeated from ${fromJob}`;

export function repeatJobDraft(job: Rec, opts: { rateFor?: (currency: string) => number } = {}): RepeatDraft {
  const equipment: Array<{ type: string; count: number }> = [];
  for (const c of (job.containers || []) as Rec[]) {
    const t = s(c.equipmentType || c.type || c.sizeType);
    if (!t) continue;
    const row = equipment.find(e => e.type === t);
    if (row) row.count++; else equipment.push({ type: t, count: 1 });
  }
  const all = ((job.charges || []) as Rec[]).filter(c => c && !c.deletedAt);
  const costs = all.filter(c => c.isCost);
  const charges: RepeatChargeLine[] = all.filter(c => !c.isCost).map(c => {
    const qty = n(c.quantity) > 0 ? n(c.quantity) : 1;
    const ccy = s(c.currency).toUpperCase() || 'INR';
    const unit = n(c.unitRate) || n(c.sellRate) || (n(c.amount) / qty);
    const cost = costs.find(x => s(x.chargeCode).toUpperCase() === s(c.chargeCode).toUpperCase());
    const costUnit = cost ? (n(cost.unitRate) || n(cost.amount) / (n(cost.quantity) > 0 ? n(cost.quantity) : 1)) : 0;
    const costCcy = cost ? s(cost.currency).toUpperCase() || 'INR' : ccy;
    const toLine = (rate: number, from: string, inrTotal: number, q: number): number => {
      if (from === 'INR' || from === 'USD') return rate;
      const today = n(opts.rateFor?.(from));
      return Math.round((today > 0 ? rate * today : inrTotal / q) * 100) / 100;
    };
    const lineCcy: 'INR' | 'USD' = ccy === 'USD' ? 'USD' : 'INR';
    let buy = toLine(costUnit, costCcy, n(cost?.amountInINR), n(cost?.quantity) > 0 ? n(cost?.quantity) : 1);
    // a USD sell line with an INR cost (or the other way) keeps the sell currency: the buy is shown in it only when both match
    if (cost && (costCcy === 'USD') !== (lineCcy === 'USD')) buy = 0;
    return {
      code: s(c.chargeCode), name: s(c.chargeName), category: s(c.category) || 'Misc', currency: lineCcy,
      basis: s(c.basis) || 'Per shipment', quantity: qty,
      sellRate: toLine(unit, ccy, n(c.amountInINR), qty), buyRate: buy,
      paymentTerm: c.paymentTerm === 'Collect' ? 'Collect' : 'Prepaid',
    };
  });
  return {
    fromJobId: s(job.id), fromJobLabel: s(job.jobNumber || job.id),
    jobType: job.jobType === 'Import' ? 'Import' : job.jobType === 'Cross-trade' ? 'Cross-trade' : 'Export',
    mode: job.mode === 'Air' ? 'Air' : 'Ocean',
    serviceType: job.serviceType === 'LCL' ? 'LCL' : job.serviceType === 'Breakbulk' ? 'Breakbulk' : 'FCL',
    incoterm: s(job.incoterm),
    shipperId: s(job.shipperId), consigneeId: s(job.consigneeId),
    notifyPartyName: /^same as consignee$/i.test(s(job.notifyPartyName)) ? '' : s(job.notifyPartyName),
    carrierId: s(job.carrierId), agentId: s(job.agentId),
    slotOperatorName: s(job.slotOperatorName), coloadFromPartyName: s(job.coloadFromPartyName),
    placeOfReceipt: s(job.placeOfReceipt), polCode: s(job.polCode), podCode: s(job.podCode), fpodCode: s(job.fpodCode), placeOfDelivery: s(job.placeOfDelivery),
    cargoDescription: s(job.cargoDescription), hsCode: s(job.hsCode), packageType: s(job.packageType),
    isHazardous: Boolean(job.isHazardous), unNumber: job.isHazardous ? s(job.unNumber) : '',
    dgClass: job.isHazardous ? s(job.dgClass).split('·')[0].trim() : '',
    equipment, charges,
  };
}

/** The newest live job (not deleted, not cancelled) where the party is the shipper (export) or the consignee (import). */
export function lastJobOfParty(partyId: string, shipments: Rec[]): Rec | null {
  const id = s(partyId);
  if (!id) return null;
  let best: Rec | null = null; let bestT = -Infinity; let bestI = -1;
  (shipments || []).forEach((j, i) => {
    if (!j || j.deletedAt || j.deleted_at || s(j.status) === 'cancelled') return;
    if (s(j.shipperId) !== id && s(j.consigneeId) !== id) return;
    const d = parseManifestDate(j.createdDate || j.bookingDate || j.etd);
    const t = d ? d.getTime() : -Infinity;
    if (t > bestT || (t === bestT && i > bestI)) { best = j; bestT = t; bestI = i; }
  });
  return best;
}
