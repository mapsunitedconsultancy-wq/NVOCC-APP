/**
 * Round 11c fix 5 (E3 / E4): every EXPORT job is listed under its vessel + voyage from booking onward, with the SB / LEO state as the
 * row status, and the containers are counted from the jobs' own container lists. The EGM print is a DRAFT until every job on the
 * voyage has its LEO.
 */
import { resolveHblCustoms } from './voyageReadiness';

type Rec = Record<string, any>;
const s = (v: unknown) => String(v ?? '').trim();
const normVessel = (v?: string) => s(v).toUpperCase().replace(/\s+/g, ' ');
const normVoyage = (v?: string) => s(v).toUpperCase().replace(/[^A-Z0-9]/g, '');

export interface EgmVoyageRow {
  key: string;
  vesselName: string;
  voyageNo: string;
  vesselVoyage: string;
  carrierName: string;
  pol: string;
  pod: string;
  jobIds: string[];
  jobCount: number;
  containerCount: number;
  leoJobs: number;
  /** "LEO received" only when EVERY job on the voyage has its LEO; otherwise "Pending SB/LEO" */
  status: 'Pending SB/LEO' | 'LEO received';
}

const isExportJob = (j: Rec) => (j.jobType ? j.jobType === 'Export' : String(j.direction || '').toUpperCase() !== 'IMPORT');

export function jobLeoReceived(job: Rec, hbls: Rec[], chaJobs: Rec[]): boolean {
  const hbl = (hbls || []).find(h => h.shipmentId === job.id || (s(job.hblNo) && s(h.hblNumber) === s(job.hblNo)));
  return resolveHblCustoms(hbl, job, chaJobs || []).hasLeo;
}

export function exportVoyageRows(shipments: Rec[], hbls: Rec[], chaJobs: Rec[]): EgmVoyageRow[] {
  const groups = new Map<string, Rec[]>();
  for (const j of shipments || []) {
    if (!j || j.deleted_at || j.status === 'cancelled' || !isExportJob(j) || !s(j.vesselName)) continue;
    const key = `${normVessel(j.vesselName)}|${normVoyage(j.voyageNumber)}`;
    groups.set(key, [...(groups.get(key) || []), j]);
  }
  return Array.from(groups.entries()).map(([key, jobs]) => {
    const first = jobs[0];
    const leoJobs = jobs.filter(j => jobLeoReceived(j, hbls, chaJobs)).length;
    const boxes = new Set<string>();
    let blank = 0;
    for (const j of jobs) for (const c of j.containers || []) {
      const no = s(c.containerNumber).toUpperCase();
      if (no) boxes.add(no); else blank++;
    }
    return {
      key,
      vesselName: s(first.vesselName).toUpperCase(),
      voyageNo: s(first.voyageNumber).toUpperCase(),
      vesselVoyage: `${s(first.vesselName).toUpperCase()}${s(first.voyageNumber) ? ` / ${s(first.voyageNumber).toUpperCase()}` : ''}`,
      carrierName: s(first.carrierName),
      pol: s(first.polName || first.polCode),
      pod: s(first.podName || first.podCode),
      jobIds: jobs.map(j => j.id),
      jobCount: jobs.length,
      containerCount: boxes.size + blank,
      leoJobs,
      status: leoJobs === jobs.length ? 'LEO received' : 'Pending SB/LEO',
    };
  });
}

/** E4: the EGM manifest is an ORIGINAL only when every job on the voyage has its LEO. */
export function voyageLeoComplete(vesselName: string, voyageNo: string, shipments: Rec[], hbls: Rec[], chaJobs: Rec[]): boolean {
  const key = `${normVessel(vesselName)}|${normVoyage(voyageNo)}`;
  const row = exportVoyageRows(shipments, hbls, chaJobs).find(r => r.key === key);
  return Boolean(row && row.status === 'LEO received');
}
