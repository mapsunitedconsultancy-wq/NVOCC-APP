/**
 * Fix 11 D8 / D9: a job's vessel, voyage and ports reach its House B/Ls.
 *  - A Draft HBL follows the job (updated when the job changes).
 *  - An issued HBL is never changed by itself: the screens show "Amendment needed" from a live comparison with the job,
 *    so the warning clears as soon as the HBL is amended (fix 9 amend flow).
 */
import { sailingKey } from './sailingKey';

type Rec = Record<string, any>;

const up = (v: unknown) => String(v ?? '').trim().toUpperCase();
const boxNo = (v: unknown) => String(v ?? '').replace(/\s+/g, '').toUpperCase();

export const JOB_VOYAGE_FIELDS = ['vesselName', 'voyageNumber', 'sailingId', 'polCode', 'polName', 'podCode', 'podName'] as const;

/** Did this patch change the job's vessel, voyage, sailing or ports? */
export function voyageFieldsChanged(job: Rec, patch: Rec): boolean {
  return JOB_VOYAGE_FIELDS.some(k => k in (patch || {}) && String(patch[k] ?? '') !== String(job?.[k] ?? ''));
}

/** The fields of a Draft HBL that follow its job after a change. */
export function draftHblPatchFromJob(hbl: Rec, job: Rec): Rec {
  const out: Rec = {};
  const set = (k: string, v: unknown) => { if (String(v ?? '') !== String(hbl?.[k] ?? '')) out[k] = v ?? ''; };
  set('oceanVessel', job.vesselName || '');
  set('voyageNo', job.voyageNumber || '');
  if (job.polCode) set('polCode', job.polCode);
  if (job.polName) set('portOfLoading', job.polName);
  if (job.podCode) set('podCode', job.podCode);
  if (job.podName) set('portOfDischarge', job.podName);
  return out;
}

/** What an HBL says that its job no longer says (vessel / voyage, ports, boxes). [] = they agree. */
export function hblDiffersFromJob(hbl: Rec, job: Rec | null | undefined): string[] {
  if (!hbl || !job) return [];
  const out: string[] = [];
  const hv = sailingKey(hbl.oceanVessel, hbl.voyageNo);
  const jv = sailingKey(job.vesselName, job.voyageNumber);
  if ((hbl.oceanVessel || hbl.voyageNo) && (job.vesselName || job.voyageNumber) && hv !== jv) {
    out.push(`vessel / voyage changed (HBL: ${[hbl.oceanVessel, hbl.voyageNo].filter(Boolean).join(' ') || '—'}; job: ${[job.vesselName, job.voyageNumber].filter(Boolean).join(' ') || '—'})`);
  }
  if (hbl.polCode && job.polCode && up(hbl.polCode) !== up(job.polCode)) out.push(`port of loading changed (HBL ${hbl.polCode}, job ${job.polCode})`);
  if (hbl.podCode && job.podCode && up(hbl.podCode) !== up(job.podCode)) out.push(`port of discharge changed (HBL ${hbl.podCode}, job ${job.podCode})`);
  const hb = (hbl.containers || []).map((c: Rec) => boxNo(c.containerNumber)).filter(Boolean);
  const jb = new Set((job.containers || []).map((c: Rec) => boxNo(c.containerNumber)).filter(Boolean));
  const notOnJob = hb.filter((b: string) => !jb.has(b));
  if (jb.size > 0 && notOnJob.length > 0) out.push(`container${notOnJob.length === 1 ? '' : 's'} ${notOnJob.join(', ')} ${notOnJob.length === 1 ? 'is' : 'are'} not on the job`);
  return out;
}

/** "Amendment needed: …" for an issued HBL that no longer matches its job ('' when it matches or is a Draft / Cancelled). */
export function hblAmendmentNeeded(hbl: Rec, job: Rec | null | undefined): string {
  if (!hbl || hbl.status === 'Draft' || hbl.status === 'Cancelled') return '';
  const diffs = hblDiffersFromJob(hbl, job);
  return diffs.length ? `Amendment needed: ${diffs.join('; ')}` : '';
}
