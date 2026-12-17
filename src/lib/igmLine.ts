/**
 * Round 11c (C6): the IGM line form and the "pick up a saved import job" helper.
 *
 * - A line can be typed by hand (no paste needed) or taken from a saved IMPORT job of the company.
 * - Nothing is invented: a field the job / typed form does not have stays blank (never "NOT FOUND IN TEXT",
 *   "REVIEW REQUIRED", "MUNDRA CFS, MUNDRA", 40HC or "TBD").
 * - The ETA is saved as a real date (YYYY-MM-DD) so the inbound-vessel counts work.
 */
import type { IgmRecord, IgmConsignment } from '../types/v4Types';
import { igmEtaIso, parseVesselLine } from './manifestDocs';
import { cleanIgmAgent } from './igmHeader';
import { formatPackages } from './packageKind';
import { listImportJobs } from './doJobPicker';

export interface IgmLineInput {
  jobId?: string;
  vesselName: string;
  voyageNumber: string;
  /** ETA as typed or taken from the job: any date text the app can read, saved as YYYY-MM-DD. */
  eta: string;
  originPortCode: string;
  originPortName: string;
  agentOrigin: string;
  lineIgmNumber: string;
  lineIgmDate: string;
  mblNumber: string;
  hblNumber: string;
  shipper: string;
  consignee: string;
  consigneeIec: string;
  consigneeGstin: string;
  containerNumber: string;
  sealNumber: string;
  sizeType: string;
  cargoDescription: string;
  grossWeightKg: number;
  packageCount: string;
  cfsName: string;
}

export function blankIgmLine(): IgmLineInput {
  return {
    jobId: '', vesselName: '', voyageNumber: '', eta: '', originPortCode: '', originPortName: '', agentOrigin: '',
    lineIgmNumber: '', lineIgmDate: '', mblNumber: '', hblNumber: '', shipper: '', consignee: '', consigneeIec: '',
    consigneeGstin: '', containerNumber: '', sealNumber: '', sizeType: '', cargoDescription: '', grossWeightKg: 0,
    packageCount: '', cfsName: '',
  };
}

/** The saved import jobs a company can pick from on the IGM screen. */
export const listIgmPickupJobs = listImportJobs;

interface JobForIgm {
  id: string;
  referenceNo?: string;
  jobType?: string;
  mblNo?: string;
  hblNo?: string;
  vesselName?: string;
  voyageNumber?: string;
  eta?: string;
  originPortCode?: string;
  originPortName?: string;
  polCode?: string;
  polName?: string;
  shipperName?: string;
  consigneeName?: string;
  overseasAgentName?: string;
  cargoDescription?: string;
  grossWeight?: number;
  packagesCount?: number;
  packageType?: string;
  cfsName?: string;
  containers?: Array<{ containerNumber?: string; sealNumber?: string; equipmentType?: string }>;
}

/** Fill the line form from a saved import job. Only values the job really has are copied. */
export function igmLineFromJob(job: JobForIgm | undefined | null, hbls: Array<{ hblNumber: string; shipmentId?: string }> = []): IgmLineInput {
  const line = blankIgmLine();
  if (!job) return line;
  const c0 = (job.containers || [])[0];
  const hblFromList = (hbls || []).find(h => h.shipmentId && h.shipmentId === job.id)?.hblNumber || '';
  const sizeType = c0 ? String(c0.equipmentType || '').trim() : '';
  return {
    ...line,
    jobId: job.id,
    vesselName: (job.vesselName || '').trim(),
    voyageNumber: (job.voyageNumber || '').trim(),
    eta: (job.eta || '').trim(),
    // The last foreign port: the job's own origin port; the loading port of an import job is that port.
    originPortCode: (job.originPortCode || job.polCode || '').trim(),
    originPortName: (job.originPortName || job.polName || '').trim(),
    agentOrigin: (job.overseasAgentName || '').trim(),
    mblNumber: (job.mblNo || '').trim(),
    hblNumber: (job.hblNo || hblFromList || '').trim(),
    shipper: (job.shipperName || '').trim(),
    consignee: (job.consigneeName || '').trim(),
    containerNumber: (c0?.containerNumber || '').trim().toUpperCase(),
    sealNumber: (c0?.sealNumber || '').trim(),
    sizeType,
    cargoDescription: (job.cargoDescription || '').trim(),
    grossWeightKg: Number(job.grossWeight) || 0,
    packageCount: formatPackages(job.packagesCount, job.packageType).toUpperCase(),
    cfsName: (job.cfsName || '').trim(),
  };
}

/** What is missing before a typed line can be saved. */
export function igmLineProblems(line: IgmLineInput): string[] {
  const out: string[] = [];
  if (!line.vesselName.trim()) out.push('Vessel name');
  if (!line.hblNumber.trim() && !line.mblNumber.trim()) out.push('HBL or MBL number');
  if (!line.consignee.trim()) out.push('Consignee');
  return out;
}

/** Build the IGM record from the typed / picked line. Blank stays blank. */
export function buildIgmRecordFromLine(
  line: IgmLineInput,
  opts: { id: string; lineMatched: boolean }
): IgmRecord {
  // C4: a pasted line like "MAERSK ... V.650W - ETA MUNDRA 19-DEC-2026" is split into vessel, voyage and ETA before it is saved
  const parsedLine = parseVesselLine(line.vesselName);
  const vessel = (parsedLine.vessel || line.vesselName).trim();
  const voyage = (line.voyageNumber.trim() || parsedLine.voyage).replace(/^V\.?\s*/i, '');
  const lineEta = line.eta.trim() || parsedLine.eta;
  const etaDate = igmEtaIso({ eta: lineEta });
  const igmNum = line.lineIgmNumber.trim();
  return {
    id: opts.id,
    vesselVoyage: voyage ? `${vessel} / ${voyage}` : vessel,
    vesselName: vessel,
    voyageNumber: voyage,
    // a placeholder agent is never stored: the agent stays empty and the screen warns
    agentOrigin: cleanIgmAgent(line.agentOrigin),
    eta: lineEta,
    etaDate,
    originPortCode: line.originPortCode.trim(),
    originPortName: line.originPortName.trim(),
    hblCount: 1,
    // No Customs number typed: keep it blank. The screen shows "Line IGM no. not received".
    lineIgmNumber: igmNum,
    lineIgmDate: line.lineIgmDate.trim(),
    itemNumber: '001',
    status: opts.lineMatched ? 'Reconciled' : 'Pending Review',
    matchPercentage: opts.lineMatched ? 100 : 0,
    discrepanciesCount: opts.lineMatched ? 0 : 1,
    consignments: [lineToConsignment(line, opts.id, opts.lineMatched)],
  };
}

export function lineToConsignment(line: IgmLineInput, idSeed: string, lineMatched: boolean): IgmConsignment {
  return {
    id: `c-${idSeed}`,
    hblNumber: line.hblNumber.trim(),
    mblNumber: line.mblNumber.trim(),
    shipper: line.shipper.trim(),
    consignee: line.consignee.trim(),
    consigneeGstin: line.consigneeGstin.trim(),
    consigneeIec: line.consigneeIec.trim(),
    isIecVerified: false,
    containerNumber: line.containerNumber.trim().toUpperCase(),
    sealNumber: line.sealNumber.trim(),
    sizeType: line.sizeType.trim(),
    cargoDescription: line.cargoDescription.trim(),
    grossWeightKg: Number(line.grossWeightKg) || 0,
    packageCount: line.packageCount.trim(),
    lineMatched,
    arrivalNoticeSent: false,
    doStatus: 'Not Requested',
    cfsName: line.cfsName.trim(),
    chargesEstimateINR: 0,
  };
}

/**
 * The equipment size/type only when the pasted text really states it ("1x40HC", "20GP", "40' HC").
 * A manifest that does not say it stays blank: it is never assumed to be a 40'HC.
 */
export function sizeTypeFromText(text: string): string {
  const m = /(?<![0-9])(20|40|45)\s*['′]?\s*(GP|DC|HC|HQ|RF|RH|OT|FR|TK|FLAT)\b/i.exec(text || '');
  if (!m) return '';
  const kind = m[2].toUpperCase() === 'HQ' ? 'HC' : m[2].toUpperCase();
  return `${m[1]}'${kind}`;
}


/**
 * R15: import jobs that are not in the IGM list yet. A job is listed once its vessel, a B/L or MBL number and its
 * consignee are known; one that already has an IGM line (same HBL or MBL number) is skipped.
 */
export function jobsMissingFromIgm<J extends JobForIgm & { deleted_at?: string }>(
  jobs: J[],
  hbls: Array<{ hblNumber: string; shipmentId?: string }>,
  igmRecords: IgmRecord[],
  alreadyAutoListed: Set<string> = new Set()
): J[] {
  const hblSeen = new Set<string>();
  const mblSeen = new Set<string>();
  const jobSeen = new Set<string>();
  for (const r of igmRecords || []) {
    if ((r as any).sourceJobId) jobSeen.add((r as any).sourceJobId);
    for (const c of r.consignments || []) {
      if (c.hblNumber) hblSeen.add(c.hblNumber.trim().toUpperCase());
      if (c.mblNumber) mblSeen.add(c.mblNumber.trim().toUpperCase());
    }
  }
  return listImportJobs(jobs as any[]).filter((j: any) => {
    if (alreadyAutoListed.has(j.id) || jobSeen.has(j.id)) return false;
    const line = igmLineFromJob(j, hbls);
    if (igmLineProblems(line).length > 0) return false;
    if (line.hblNumber && hblSeen.has(line.hblNumber.toUpperCase())) return false;
    if (!line.hblNumber && line.mblNumber && mblSeen.has(line.mblNumber.toUpperCase())) return false;
    return true;
  }) as J[];
}
