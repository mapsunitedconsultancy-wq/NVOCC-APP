/**
 * Fix 15b S3: the same container, booking, HBL, MBL or shipping bill number on another live record: an early amber
 * note while typing. (The save keeps its own checks: a box on two open jobs and a second MBL with the same number are
 * still refused there, as before.) A box counts by the one rule iso6346.jobHoldsBox (the save check's rule); the other
 * numbers count on jobs not deleted, cancelled or delivered. An MBL may carry many jobs (a consol), so an MBL
 * duplicate is a second MBL record with the same number.
 * Pure: an index built once per data change, then each check is one lookup.
 */
import { jobHoldsBox } from './iso6346';

type Rec = Record<string, any>;
const s = (v: unknown) => String(v ?? '').trim();
const live = (r: Rec) => Boolean(r) && !r.deleted_at && !r.deletedAt;

export type DupField = 'container' | 'booking' | 'hbl' | 'mbl' | 'sb';
export interface DupHit { field: DupField; value: string; jobId: string; recordId: string }
export type DuplicateIndex = Map<string, DupHit[]>;

export const normaliseNo = (_field: DupField, v: unknown) => s(v).toUpperCase().replace(/[^0-9A-Z]/g, '');
const key = (f: DupField, v: unknown) => `${f}:${normaliseNo(f, v)}`;

export function buildDuplicateIndex(st: { shipments: Rec[]; hbls?: Rec[]; mbls?: Rec[]; chaJobs?: Rec[]; managedContainers?: Rec[] }): DuplicateIndex {
  const idx: DuplicateIndex = new Map();
  const add = (field: DupField, value: unknown, jobId: string, recordId: string) => {
    if (!normaliseNo(field, value)) return;
    const k = key(field, value);
    const list = idx.get(k) || [];
    if (!list.some(h => h.jobId === jobId && h.recordId === recordId)) list.push({ field, value: s(value), jobId, recordId });
    idx.set(k, list);
  };
  const openJobs = new Set<string>();
  for (const j of st.shipments || []) {
    if (!live(j) || s(j.status) === 'cancelled') continue;
    const id = s(j.id);
    // a box: the one "job holds this box" rule (iso6346.jobHoldsBox), the same as the save check
    for (const c of (j.containers || []) as Rec[]) if (c && jobHoldsBox(j as any, s(c.containerNumber), (st.managedContainers || []) as any[])) add('container', c.containerNumber, id, id);
    if (s(j.status) === 'delivered') continue;
    openJobs.add(id);
    add('booking', j.bookingNo, id, id);
    add('hbl', j.hblNo, id, id);
    add('sb', j.shippingBillNo, id, id);
  }
  for (const h of st.hbls || []) {
    if (!live(h) || s(h.status) === 'Cancelled' || !openJobs.has(s(h.shipmentId))) continue;
    add('hbl', h.hblNumber, s(h.shipmentId), s(h.shipmentId));
    for (const b of (h.shippingBills || []) as Rec[]) add('sb', b?.sbNo, s(h.shipmentId), s(h.shipmentId));
  }
  for (const c of st.chaJobs || []) if (live(c) && openJobs.has(s(c.shipmentId))) add('sb', c.shippingBillNumber, s(c.shipmentId), s(c.shipmentId));
  for (const m of st.mbls || []) if (live(m) && s(m.status) !== 'Cancelled') add('mbl', m.mblNumber, s(m.shipmentId || (m.linkedHbls || [])[0] || ''), s(m.id));
  return idx;
}

/** Other live records with this number; `excludeId` is the job (or, for an MBL, the MBL record) being edited. */
export function duplicatesFor(field: DupField, value: unknown, idx: DuplicateIndex, excludeId: string): DupHit[] {
  if (!normaliseNo(field, value)) return [];
  const ex = s(excludeId);
  const seen = new Set<string>();
  return (idx.get(key(field, value)) || []).filter(h => {
    const who = field === 'mbl' ? h.recordId : h.jobId;
    if (ex && who === ex) return false;
    if (seen.has(who)) return false;
    seen.add(who); return true;
  });
}

/** Every number of this job that is also on another live job (the job page line). */
export function jobDuplicates(job: Rec, idx: DuplicateIndex): DupHit[] {
  const id = s(job?.id);
  const out: DupHit[] = [];
  const check = (field: DupField, v: unknown) => { for (const h of duplicatesFor(field, v, idx, id)) if (!out.some(o => o.field === field && o.jobId === h.jobId)) out.push({ ...h, value: s(v) }); };
  for (const c of (job?.containers || []) as Rec[]) check('container', c?.containerNumber);
  check('booking', job?.bookingNo);
  check('hbl', job?.hblNo);
  for (const [k, list] of idx) if (k.startsWith('hbl:') && list.some(h => h.jobId === id)) for (const h of list) if (h.jobId !== id && !out.some(o => o.field === 'hbl' && o.jobId === h.jobId)) out.push(h);
  check('sb', job?.shippingBillNo);
  for (const [k, list] of idx) if (k.startsWith('sb:') && list.some(h => h.jobId === id)) for (const h of list) if (h.jobId !== id && !out.some(o => o.field === 'sb' && o.jobId === h.jobId)) out.push(h);
  return out;
}

const WHAT: Record<DupField, string> = { container: '', booking: 'Booking no ', hbl: 'HBL no ', mbl: 'MBL no ', sb: 'Shipping bill no ' };
export function duplicateText(h: DupHit): string {
  if (h.field === 'mbl') return `${WHAT.mbl}${h.value} is already saved as another MBL`;
  return `${WHAT[h.field]}${h.value} is already on live job ${h.jobId}`;
}
