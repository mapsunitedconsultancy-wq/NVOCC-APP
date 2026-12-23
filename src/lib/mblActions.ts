/**
 * Fix 9 C4: MBL edit, cancel and the HBL picker. Pure rules (tested); AppContext and the screens call these.
 */
import type { DeliveryOrderItem, HBL, MBL } from '../types';

/** A cancelled MBL keeps its record but is out of open counts and reconciliation. */
export function isLiveMbl(m: Pick<MBL, 'status'> | null | undefined): boolean {
  return !!m && m.status !== 'Cancelled';
}

export interface MblEditRule {
  allowed: boolean;
  needsReason: boolean;
  /** Why editing is blocked ('' when allowed). */
  blockReason: string;
}

/** Before Issued any field may change; after Issued a reason is needed; after Telex Released (or Cancelled) no edit. */
export function mblEditRule(m: Pick<MBL, 'status'>): MblEditRule {
  if (m.status === 'Telex Released') return { allowed: false, needsReason: false, blockReason: 'This MBL is Telex Released: it can no longer be edited.' };
  if (m.status === 'Cancelled') return { allowed: false, needsReason: false, blockReason: 'This MBL is cancelled.' };
  if (m.status === 'Carrier Draft') return { allowed: true, needsReason: false, blockReason: '' };
  return { allowed: true, needsReason: true, blockReason: '' };
}

const MBL_FIELD_LABELS: Record<string, string> = {
  mblNumber: 'MBL no.', carrierName: 'Carrier', carrierBookingRef: 'Carrier booking ref', vesselVoyage: 'Vessel / voyage',
  pol: 'POL', pod: 'POD', etd: 'ETD', eta: 'ETA', status: 'Status', containerNumbers: 'Containers', totalTeu: 'TEU',
  totalWeightKg: 'Weight (kg)', linkedHbls: 'Linked HBLs', freightAmountUSD: 'Freight (USD)', paymentStatus: 'Freight terms',
  shipperName: 'Shipper', consigneeName: 'Consignee', consigneeAddress: 'Consignee address', notifyParty: 'Notify party',
  notifyAddress: 'Notify address', shipmentId: 'Booking', uploadedCopyName: 'Carrier MBL file',
};

const show = (v: unknown) => (Array.isArray(v) ? v.join(', ') : v === undefined || v === null ? '' : String(v));

/** Field-by-field old -> new for the MBL history (only fields that really changed). */
export function mblChanges(before: Partial<MBL>, after: Partial<MBL>): Array<{ field: string; from: string; to: string }> {
  const out: Array<{ field: string; from: string; to: string }> = [];
  for (const key of Object.keys(MBL_FIELD_LABELS)) {
    if (!(key in after)) continue;
    const a = show((before as any)[key]);
    const b = show((after as any)[key]);
    if (a !== b) out.push({ field: MBL_FIELD_LABELS[key], from: a || '—', to: b || '—' });
  }
  return out;
}

/** Cancel is blocked while a Delivery Order (not cancelled) exists on any HBL of this MBL, or on the MBL itself. */
export function mblCancelBlock(m: Pick<MBL, 'mblNumber' | 'linkedHbls'>, deliveryOrders: DeliveryOrderItem[] = []): string {
  const hblSet = new Set((m.linkedHbls || []).map(h => String(h).trim().toUpperCase()));
  const mblNo = String(m.mblNumber || '').trim().toUpperCase();
  const hit = deliveryOrders.find(d =>
    d.status !== 'Cancelled' && (hblSet.has(String(d.blNumber || '').trim().toUpperCase()) || (mblNo && String(d.mblNumber || '').trim().toUpperCase() === mblNo)),
  );
  return hit ? `Delivery Order ${hit.doNumber} is issued on ${hit.blNumber || hit.mblNumber}. Cancel the DO first.` : '';
}

const codeIn = (s: unknown) => (String(s || '').toUpperCase().match(/\b([A-Z]{2}[A-Z0-9]{3})\b(?=\)|\]|$)/)?.[1] || '');
const normPort = (s: unknown) => String(s || '').toUpperCase().replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/[^A-Z0-9]+/g, ' ').trim();
const samePort = (aCode: string, aName: unknown, bCode: string, bName: unknown) => {
  if (aCode && bCode) return aCode === bCode;
  const a = normPort(aName); const b = normPort(bName);
  return !!a && !!b && (a === b || a.startsWith(b) || b.startsWith(a));
};
const normVessel = (s: unknown) => String(s || '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();

export interface HblCandidate {
  hbl: HBL;
  fits: boolean;
  /** Why it does not fit (empty when it fits). */
  reasons: string[];
}

/**
 * HBLs that fit an MBL: same vessel / voyage, POL, POD and direction, not on another live MBL, not cancelled.
 * Every HBL is returned with its reasons so "Show all" can list the rest with why they don't fit.
 */
export function mblHblCandidates(
  hbls: HBL[],
  mbls: MBL[],
  ctx: { vesselVoyage: string; pol: string; pod: string; direction?: 'Export' | 'Import' | ''; currentMblNumber?: string; jobDirection?: (h: HBL) => string },
): HblCandidate[] {
  const [mVessel, mVoy] = String(ctx.vesselVoyage || '').split('/').map(x => normVessel(x));
  const mPolCode = codeIn(ctx.pol); const mPodCode = codeIn(ctx.pod);
  const current = String(ctx.currentMblNumber || '').trim().toUpperCase();
  return (hbls || []).map(h => {
    const reasons: string[] = [];
    if (h.status === 'Cancelled') reasons.push('HBL is cancelled');
    const hv = normVessel(h.oceanVessel); const hvoy = normVessel(h.voyageNo);
    if (mVessel && hv && !(mVessel.includes(hv) || hv.includes(mVessel))) reasons.push(`vessel ${h.oceanVessel}`);
    if (mVoy && hvoy && mVoy !== hvoy) reasons.push(`voyage ${h.voyageNo}`);
    if (ctx.pol && !samePort(mPolCode, ctx.pol, String(h.polCode || codeIn(h.portOfLoading)).toUpperCase(), h.portOfLoading)) reasons.push(`POL ${h.portOfLoading || h.polCode || '—'}`);
    if (ctx.pod && !samePort(mPodCode, ctx.pod, String(h.podCode || codeIn(h.portOfDischarge)).toUpperCase(), h.portOfDischarge)) reasons.push(`POD ${h.portOfDischarge || h.podCode || '—'}`);
    if (ctx.direction && ctx.jobDirection) {
      const d = ctx.jobDirection(h);
      if (d && d !== ctx.direction) reasons.push(`${d.toLowerCase()} job`);
    }
    const other = (mbls || []).find(m => isLiveMbl(m) && String(m.mblNumber).toUpperCase() !== current && (m.linkedHbls || []).includes(h.hblNumber));
    if (other) reasons.push(`already on MBL ${other.mblNumber}`);
    return { hbl: h, fits: reasons.length === 0, reasons };
  });
}
