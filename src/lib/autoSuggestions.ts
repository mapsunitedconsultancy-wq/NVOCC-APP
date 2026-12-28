/**
 * Fix 11 B12: records are never created by the app on its own when a page loads. Import jobs that are not on an IGM yet
 * and voyages typed on jobs that are not in the Sailing Hub yet are SUGGESTED: these rows are worked out from the jobs
 * every time (the same in every browser) and saved only when a person clicks "Add" (with a server number).
 * A suggestion that was added and later deleted is not suggested again (its deleted record says so, in every browser).
 */
import type { Sailing } from '../types';
import type { IgmRecord } from '../types/v4Types';
import { isSameLegSailing } from './importWizard';
import { resolveJobRoute } from './importRoute';
import { jobsMissingFromIgm } from './igmLine';
import { jobSailingKey, sailingRecordKey, normalizeVessel, normalizeVoyage } from './sailingKey';

type Rec = Record<string, any>;

export interface SuggestedSailing {
  key: string;
  jobIds: string[];
  draft: Omit<Sailing, 'id'>;
}

/** Voyages typed on live jobs that the Sailing Hub does not list yet. */
export function suggestedSailingsFromJobs(jobs: Rec[], sailings: Rec[], deletedSailings: Rec[] = []): SuggestedSailing[] {
  const have = new Set((sailings || []).filter(s => s && !s.deletedAt).map(sailingRecordKey));
  const removed = new Set((deletedSailings || []).map(sailingRecordKey));
  const out = new Map<string, SuggestedSailing>();
  for (const j of jobs || []) {
    if (!j || j.deleted_at || j.deletedAt || j.status === 'cancelled') continue;
    if (j.sailingId && (sailings || []).some(s => String(s.id) === String(j.sailingId))) continue;
    if (!normalizeVessel(j.vesselName) || !normalizeVoyage(j.voyageNumber)) continue;
    const key = jobSailingKey(j);
    if (have.has(key) || removed.has(key)) continue;
    const prev = out.get(key);
    if (prev) { prev.jobIds.push(String(j.id)); continue; }
    // H7: an import voyage loads at the overseas origin, never at the Indian discharge port (no Mundra to Mundra)
    const legRoute = resolveJobRoute(j as any);
    const polCode = legRoute.isImport ? (legRoute.originMissing ? '' : legRoute.polCode) : String(j.polCode || j.originPortCode || '').trim();
    const polName = legRoute.isImport ? (legRoute.originMissing ? '' : legRoute.polName) : String(j.polName || j.originPortName || '').trim();
    const podCode = legRoute.isImport ? legRoute.podCode : String(j.podCode || '').trim();
    const podName = legRoute.isImport ? legRoute.podName : String(j.podName || '').trim();
    if (isSameLegSailing({ polCode, polName, podCode, podName })) continue;
    out.set(key, {
      key,
      jobIds: [String(j.id)],
      draft: {
        vesselName: String(j.vesselName).trim(),
        voyageNo: String(j.voyageNumber).trim(),
        carrierName: String(j.carrierName || '').trim(),
        slotOperatorName: '',
        polCode, polName, podCode, podName,
        etd: String(j.etd || '').trim(),
        eta: String(j.eta || '').trim(),
        docCutoff: String(j.docCutoff || '').trim(),
        vgmCutoff: String(j.vgmCutoff || '').trim(),
        cyCutoff: String(j.cyCutoff || '').trim(),
        customsCutoff: String(j.customsCutoff || '').trim(),
        status: 'OPEN',
        hblIds: [],
      } as Omit<Sailing, 'id'>,
    });
  }
  return [...out.values()];
}

/** Import jobs that are not on an IGM yet (a job whose IGM was added and deleted is not suggested again). */
export function suggestedIgmJobs<J extends Rec>(jobs: J[], hbls: Rec[], igmRecords: IgmRecord[], deletedIgm: Rec[] = []): J[] {
  const removedJobs = new Set<string>();
  for (const r of deletedIgm || []) {
    if (r?.sourceJobId) removedJobs.add(String(r.sourceJobId));
    for (const id of r?.sourceJobIds || []) removedJobs.add(String(id));
  }
  return jobsMissingFromIgm(jobs as any[], hbls as any[], igmRecords, removedJobs) as J[];
}
