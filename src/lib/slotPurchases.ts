/**
 * Fix 10 D19: slot / co-loading purchases. A slot bought from a shipping line or another NVOCC is a real cost on the
 * job (so it flows into the job P&L), and the MBL screen shows, per voyage, slots bought vs slots used (containers).
 * Stored on the shipment (job.slotPurchases), so it syncs with shipments — no new top-level collection.
 */
import { jobNumberOf } from './jobNumber';
import { teuOfEquipment } from '../utils/equipmentMaster';
export interface SlotPurchase {
  id: string;
  soldByName: string;        // the line / NVOCC the slots were bought from
  soldByPartyId?: string;
  teu: number;               // TEU bought
  costPerTeu: number;        // cost for one TEU, in `currency`
  currency: string;          // 'INR' | 'USD' | ...
  reference?: string;        // booking / agreement reference
  date?: string;             // purchase date (display)
  roe?: number;              // the rate the user locked for this purchase (optional)
}

const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** The INR cost of one slot purchase. USD (or other) is converted with the purchase roe, else the job/tenant roe passed in. */
export function slotPurchaseInr(sp: SlotPurchase, roe: number): number {
  const base = n(sp.teu) * n(sp.costPerTeu);
  const ccy = String(sp.currency || 'INR').toUpperCase();
  if (ccy === 'INR') return Math.round(base);
  const rate = n(sp.roe) > 0 ? n(sp.roe) : (n(roe) > 0 ? n(roe) : 0);
  return Math.round(base * rate);
}

/** Fix 11 F1: the INR cost of one slot purchase at the rate given for ITS currency (0 when no rate). */
export function slotPurchaseInrWith(sp: SlotPurchase, rateToInr: number): number {
  const base = n(sp.teu) * n(sp.costPerTeu);
  const ccy = String(sp.currency || 'INR').toUpperCase();
  if (ccy === 'INR') return Math.round(base);
  return Math.round(base * (n(rateToInr) > 0 ? n(rateToInr) : 0));
}

/** Total INR cost of all slot purchases recorded on a job. */
export function jobSlotCostInr(job: { slotPurchases?: SlotPurchase[] } | null | undefined, roe: number): number {
  return (job?.slotPurchases || []).reduce((s, sp) => s + slotPurchaseInr(sp, roe), 0);
}

/** TEU bought on a job. */
export function jobSlotTeu(job: { slotPurchases?: SlotPurchase[] } | null | undefined): number {
  return (job?.slotPurchases || []).reduce((s, sp) => s + n(sp.teu), 0);
}

/** TEU used by a job's containers (20' = 1 TEU, 40'/45' = 2 TEU). */
export function jobTeuUsed(job: { containers?: Array<{ equipmentType?: string; size?: string }>; equipmentType?: string } | null | undefined): number {
  const boxes = (job as any)?.containers || [];
  if (boxes.length === 0) return 0;
  return boxes.reduce((s: number, c: any) => s + teuOf(String(c.equipmentType || c.size || (job as any)?.equipmentType || '')), 0);
}

/** Fix 11 C5: the one TEU count (an unknown size is 0, never guessed as 1). */
export function teuOf(equipment: string): number {
  return teuOfEquipment(equipment);
}

export interface VoyageSlotSummary {
  bought: number;  // TEU bought across the voyage's jobs
  used: number;    // TEU used across the voyage's jobs
  costINR: number;
  purchases: Array<SlotPurchase & { jobId: string; jobNo?: string }>;
}

/** Aggregate slots bought vs used for a set of jobs (e.g. all jobs on one vessel/voyage). */
export function voyageSlotSummary(jobs: Array<any>, roe: number): VoyageSlotSummary {
  const purchases: VoyageSlotSummary['purchases'] = [];
  let bought = 0, used = 0, costINR = 0;
  for (const j of jobs || []) {
    for (const sp of (j.slotPurchases || []) as SlotPurchase[]) {
      purchases.push({ ...sp, jobId: j.id, jobNo: jobNumberOf(j) });
      bought += n(sp.teu);
      costINR += slotPurchaseInr(sp, n(j.roe) > 0 ? n(j.roe) : roe);
    }
    used += jobTeuUsed(j);
  }
  return { bought, used, costINR, purchases };
}
