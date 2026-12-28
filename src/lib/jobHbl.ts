/**
 * Fix 14 T2: the House BL that speaks for a job when it has more than one: the one whose number the job carries, else an
 * issued / released one, else a draft. A cancelled or deleted BL never speaks for the job. Before this, eight screens
 * took the newest BL, so making one more draft moved the job page, the invoice, the EGM and the portal to that draft.
 */
type Rec = Record<string, any>;
const no = (v: unknown) => String(v ?? '').trim().toUpperCase();

export function hblsOfJob<T extends Rec>(hbls: T[] | undefined | null, job: Rec | undefined | null): T[] {
  if (!job) return [];
  const rank = (h: T) => (no(job.hblNo) && no(h.hblNumber) === no(job.hblNo) ? 0 : h.status === 'Draft' ? 2 : 1);
  return (hbls || [])
    .filter(h => h && !h.deleted_at && !h.deletedAt && h.status !== 'Cancelled' && ((job.id && h.shipmentId === job.id) || (!h.shipmentId && no(job.hblNo) && no(h.hblNumber) === no(job.hblNo))))
    .map((h, i) => ({ h, i })).sort((a, b) => rank(a.h) - rank(b.h) || a.i - b.i).map(x => x.h);
}

export function mainHblOfJob<T extends Rec>(hbls: T[] | undefined | null, job: Rec | undefined | null): T | undefined {
  return hblsOfJob(hbls, job)[0];
}
