/**
 * Round 11c (C6): the IGM line form and the "pick up a saved import job" helper.
 *
 * - A line can be typed by hand (no paste needed) or taken from a saved IMPORT job of the company.
 * - Nothing is invented: a field the job / typed form does not have stays blank (never "NOT FOUND IN TEXT",
 *   "REVIEW REQUIRED", "MUNDRA CFS, MUNDRA", 40HC or "TBD").
 * - The ETA is saved as a real date (YYYY-MM-DD) so the inbound-vessel counts work.
 */
import { mainHblOfJob } from './jobHbl';
import { samePartyName } from './portalIdentity';
import { splitSiBoxWeights } from './siToHbl';
import { hblContainerRows } from './printFacts';
import type { IgmRecord, IgmConsignment } from '../types/v4Types';
import { arrivesWithinDays, igmEtaIso, parseManifestDate, parseVesselLine } from './manifestDocs';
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

type PartyForIgm = { id?: string; name?: string; iec?: string; gstin?: string; deleted_at?: string | null };

/** Fill the line form from a saved import job. Only values the job really has are copied. */
export function igmLineFromJob(job: JobForIgm | undefined | null, hbls: Array<{ hblNumber: string; shipmentId?: string }> = [], parties: PartyForIgm[] = []): IgmLineInput {
  const line = blankIgmLine();
  if (!job) return line;
  const c0 = (job.containers || [])[0];
  const hblFromList = mainHblOfJob(hbls, job)?.hblNumber || '';
  // Fix 14 T3: the importer's own IEC and GSTIN from the Party Master (the line said "IEC missing" though it was saved)
  const importer = parties.find(p => !p.deleted_at && ((job as any).consigneeId ? p.id === (job as any).consigneeId : samePartyName(p.name, job.consigneeName)));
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
    consigneeIec: (importer?.iec || '').trim(),
    consigneeGstin: (importer?.gstin || '').trim(),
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
    // Fix 9 C5: the first line of a new IGM is item 1 (the lines are numbered 1, 2, 3 ... in line order; was a fixed '001')
    itemNumber: '1',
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
    // Fix 11 B12: an IGM of a voyage lists every job added to it
    for (const id of (r as any).sourceJobIds || []) jobSeen.add(String(id));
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

/**
 * Fix 14 T3: the weight and packages of ONE box. Its own figures on the HBL or the job first; boxes without any share
 * what is left of the total, so the lines of a B/L always add up to its total (every box used to carry the whole
 * weight and all the packages: a 2-box B/L was declared at double).
 */
export function shareOverBoxes<T extends { grossWeightKg: number; packageCount: string }>(lines: T[], total: { grossWeightKg: number; packageCount: string }, own: Array<{ kg?: number; packages?: number }> = []): T[] {
  if (lines.length <= 1) return lines;
  const kg = splitSiBoxWeights(lines.map((_, i) => ({ grossWeightKg: own[i]?.kg || 0 })), total.grossWeightKg);
  const pk = igmPackages({ packageCount: total.packageCount });
  const count = splitSiBoxWeights(lines.map((_, i) => ({ grossWeightKg: own[i]?.packages || 0 })), pk.number);
  return lines.map((l, i) => ({ ...l, grossWeightKg: kg[i], packageCount: count[i] ? formatPackages(count[i], pk.kind).toUpperCase() : '' }));
}

/** IGM lines of these HBLs with no MBL number yet get it; nothing typed is replaced, and nothing changes when none waits. */
export function fillIgmMbl(records: IgmRecord[], hblNumbers: string[], mblNumber: string): IgmRecord[] {
  const nos = new Set(hblNumbers.map(h => String(h || '').trim().toUpperCase()).filter(Boolean));
  const waits = (c: IgmConsignment) => !String(c.mblNumber || '').trim() && nos.has(String(c.hblNumber || '').trim().toUpperCase());
  if (!records.some(r => (r.consignments || []).some(waits))) return records;
  return records.map(r => ((r.consignments || []).some(waits) ? { ...r, consignments: r.consignments.map(c => (waits(c) ? { ...c, mblNumber } : c)) } : r));
}

/** Boxes of one B/L that add up to more than the B/L itself (older IGMs saved the whole weight on every box). */
export function igmWeightProblems(lines: IgmConsignment[], hbls: Array<{ hblNumber: string; grossWeightKg?: number | string; packageCountAndType?: string }>): string[] {
  const sums = new Map<string, number>();
  for (const l of lines || []) { const k = String(l.hblNumber || '').trim().toUpperCase(); if (k) sums.set(k, (sums.get(k) || 0) + (Number(l.grossWeightKg) || 0)); }
  const packs = new Map<string, number>();
  for (const l of lines || []) { const k = String(l.hblNumber || '').trim().toUpperCase(); if (k) packs.set(k, (packs.get(k) || 0) + igmPackages(l).number); }
  const kgText = (n: number) => `${Math.round(n).toLocaleString('en-IN')} KG`;
  return [...sums].flatMap(([no, sum]) => {
    const hbl = hbls.find(h => String(h.hblNumber).trim().toUpperCase() === no);
    const bl = Number(hbl?.grossWeightKg) || 0;
    const blPacks = igmPackages({ packageCount: hbl?.packageCountAndType || '' }).number;
    return [
      ...(bl > 0 && sum > 0 && Math.abs(sum - bl) > 1 ? [`${no}: the boxes add up to ${kgText(sum)}, the HBL says ${kgText(bl)}. Correct the weight in "Line particulars".`] : []),
      ...(blPacks > 0 && (packs.get(no) || 0) > blPacks ? [`${no}: the boxes add up to ${packs.get(no)!.toLocaleString('en-IN')} packages, the HBL says ${blPacks.toLocaleString('en-IN')}. Correct the number in "Line particulars".`] : []),
    ];
  });
}

/**
 * Fix 11 E1: the IGM lines of one import job: ONE consignment line per box of the job (a 3-box job lists 3
 * containers), each with that box's own number, seal and size. Every line carries the job's HBL / MBL, so
 * igmLineNumbers keeps one item / sub-line per HBL. A job with no box numbers yet gives one line with the box blank.
 */
export function igmConsignmentsFromJob(job: JobForIgm, hbls: Array<{ hblNumber: string; shipmentId?: string }>, idSeed: string, lineMatched: boolean, parties: PartyForIgm[] = []): IgmConsignment[] {
  const base = igmLineFromJob(job, hbls, parties);
  const boxes = (job.containers || []).filter(c => c && String(c.containerNumber || '').trim());
  if (boxes.length === 0) return [lineToConsignment({ ...base, containerNumber: '', sealNumber: '' }, `${idSeed}-1`, lineMatched)];
  const no = (v: unknown) => String(v || '').trim().toUpperCase();
  const onHbl = hblContainerRows(mainHblOfJob(hbls, job) as any);
  const own = boxes.map(c => {
    const h = onHbl.find(x => no(x.containerNumber) === no(c.containerNumber));
    return { kg: Number(h?.grossWeightKg) || Number((c as any).cargoWeight) || 0, packages: Number(String(h?.packageCount || '').replace(/,/g, '')) || 0 };
  });
  const lines = boxes.map((c, i) => lineToConsignment({
    ...base,
    containerNumber: String(c.containerNumber || '').trim().toUpperCase(),
    sealNumber: String(c.sealNumber || '').trim(),
    sizeType: String(c.equipmentType || '').trim(),
  }, `${idSeed}-${i + 1}`, lineMatched));
  return shareOverBoxes(lines, base, own);
}

/** Number of different B/Ls (HBL, else MBL) on an IGM: the IGM's HBL count. */
export function igmHblCount(lines: Array<Pick<IgmConsignment, 'hblNumber' | 'mblNumber'>>): number {
  const keys = new Set((lines || []).map(l => String(l.hblNumber || l.mblNumber || '').trim().toUpperCase()).filter(Boolean));
  return Math.max(keys.size, lines && lines.length > 0 ? 1 : 0);
}

/** A new IGM record for one import job (all its boxes). */
export function igmRecordFromJob(job: JobForIgm, hbls: Array<{ hblNumber: string; shipmentId?: string }>, opts: { id: string; lineMatched: boolean }, parties: PartyForIgm[] = []): IgmRecord {
  const rec = buildIgmRecordFromLine(igmLineFromJob(job, hbls, parties), opts);
  const consignments = igmConsignmentsFromJob(job, hbls, opts.id, opts.lineMatched, parties);
  return { ...rec, consignments, hblCount: igmHblCount(consignments) };
}

/** Add a job's lines to an existing IGM of the same vessel / voyage. */
export function appendJobToIgm(rec: IgmRecord, job: JobForIgm, hbls: Array<{ hblNumber: string; shipmentId?: string }>, idSeed: string, lineMatched: boolean, parties: PartyForIgm[] = []): IgmRecord {
  const consignments = [...(rec.consignments || []), ...igmConsignmentsFromJob(job, hbls, idSeed, lineMatched, parties)];
  return { ...rec, consignments, hblCount: igmHblCount(consignments) };
}

// ─────────────────────────────────────────────────────────────────────────────
// Fix 9 C5: IGM line numbers and line particulars
// ─────────────────────────────────────────────────────────────────────────────

/** Cargo movement codes on an IGM line. The codes are shown with "check with your customs broker". */
export const IGM_CARGO_MOVEMENT = [
  { value: 'LC', label: 'LC — Local cargo' },
  { value: 'TI', label: 'TI — Transhipment' },
  { value: 'TC', label: 'TC — Through cargo' },
] as const;

export const IGM_NATURE_OF_CARGO = ['Containerised', 'Bulk', 'Break bulk', 'Liquid bulk', 'Dry bulk', 'Ro-Ro', 'Other'] as const;

export const IGM_CODES_NOTE = 'Codes: check with your customs broker.';

/**
 * Item and sub-line numbers of the lines of one IGM, in line order:
 * - item number = 1, 2, 3 ... one per MBL (a line without an MBL is its own item);
 * - sub-line number = 1, 2 ... one per HBL under that MBL. Extra containers of the same HBL keep its numbers.
 */
export function igmLineNumbers(lines: Array<Pick<IgmConsignment, 'mblNumber' | 'hblNumber'>>): Array<{ item: number; subLine: number }> {
  const norm = (s: unknown) => String(s || '').trim().toUpperCase();
  const itemOf = new Map<string, number>();
  const subOf = new Map<string, Map<string, number>>();
  return (lines || []).map((l, idx) => {
    const mbl = norm(l.mblNumber);
    const hbl = norm(l.hblNumber);
    const key = mbl ? `M:${mbl}` : hbl ? `H:${hbl}` : `#${idx}`;
    if (!itemOf.has(key)) { itemOf.set(key, itemOf.size + 1); subOf.set(key, new Map()); }
    const subs = subOf.get(key)!;
    const subKey = hbl || `#${idx}`;
    if (!subs.has(subKey)) subs.set(subKey, subs.size + 1);
    return { item: itemOf.get(key)!, subLine: subs.get(subKey)! };
  });
}

/** Number and kind of packages for one line: the typed fields, else read from the old "1200 BAGS" text. */
export function igmPackages(line: Pick<IgmConsignment, 'packageCount' | 'packagesNumber' | 'packageKind'>): { number: number; kind: string } {
  const m = /^\s*([\d,]+)\s*(.*)$/.exec(String(line.packageCount || ''));
  const number = Number(line.packagesNumber) || (m ? Number(m[1].replace(/,/g, '')) || 0 : 0);
  const kind = String(line.packageKind || '').trim() || (m ? m[2].trim() : '');
  return { number, kind };
}

export const ETA_PASSED_LABEL = 'ETA passed - arrival not updated';

/**
 * Fix 9 C5: which inbound vessels the 30-day list shows. Vessels arriving in the next 30 days are listed (the IGM3
 * future-only rule stays); a vessel whose ETA has passed and whose jobs have no real arrival date yet stays listed
 * with the label "ETA passed - arrival not updated".
 */
export function igmInboundState(etaIso: string, today: Date, arrived: boolean, days = 30): 'upcoming' | 'eta-passed' | 'hidden' {
  if (arrivesWithinDays(etaIso, today, days)) return 'upcoming';
  const d = parseManifestDate(etaIso);
  if (d && d.getTime() < new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() && !arrived) return 'eta-passed';
  return 'hidden';
}

/**
 * B16: group IGM filings so each vessel/voyage is ONE row with its filings (and their jobs) under it — a vessel that
 * had two line-IGM filings (e.g. "BUDAPEST EXPRESS 049E") is no longer listed twice. Grouping key is the cleaned
 * vessel + voyage, case/space-insensitive; order follows first appearance so the existing sort is preserved.
 */
export function groupIgmByVessel<T>(records: T[], keyOf: (r: T) => string): Array<{ key: string; label: string; records: T[] }> {
  const order: string[] = [];
  const groups = new Map<string, { key: string; label: string; records: T[] }>();
  for (const r of records || []) {
    const label = String(keyOf(r) || '').trim();
    const key = label.toLowerCase().replace(/\s+/g, ' ').replace(/[^a-z0-9]/g, '');
    const gkey = key || `__${order.length}`;
    if (!groups.has(gkey)) { groups.set(gkey, { key: gkey, label: label || '—', records: [] }); order.push(gkey); }
    groups.get(gkey)!.records.push(r);
  }
  return order.map(k => groups.get(k)!);
}
