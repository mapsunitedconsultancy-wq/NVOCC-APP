/**
 * Round 11 fix 1 (Part B 3, 4): ONE place that turns an EGM's HBL list into manifest lines.
 * The EGM builder screen, the print and the ICEGATE file all read these lines, so a line shows the
 * same weight, container and seal everywhere, and a line is only VALIDATED when it is complete.
 */
import { sailingKey, jobSailingKey } from '../../lib/sailingKey';
import { HBL, Shipment, VgmDeclaration } from '../../types';
import { resolveHblCustoms, resolveHblHsCodes } from '../../lib/voyageReadiness';
import { shippingBillOf } from '../../lib/shippingBill';
import { EgmConsignmentDetail, EgmFiling } from '../types';
import { vgmCoverage, VgmCoverage } from '../../lib/manifestDocs';
import { getEquipmentSpec } from '../../utils/equipmentMaster';
import { teuOfEquipment } from '../../utils/equipmentMaster';

export interface EgmLineContainer {
  containerNumber: string;
  sealNumber: string;
  /** e.g. 40'HC */
  sizeType: string;
  isoCode: string;
  teu: number;
}

export interface EgmLine {
  hblNumber: string;
  shipperName: string;
  consigneeName: string;
  containers: EgmLineContainer[];
  /** First container, kept for the single-container columns. */
  containerNumber: string;
  sealNumber: string;
  sizeType: string;
  grossWeightKg: number;
  packageCountAndType: string;
  cargoDescription: string;
  hsCode: string;
  sbNumber: string;
  /** Fix 9 C6: the SB date from the shared reader (blank when not entered). */
  sbDate?: string;
  leoDate: string;
  scheme: string;
  isDg: boolean;
  /** Names of the missing mandatory fields (shipper, consignee, container, seal, cargo). */
  missing: string[];
  /** R16: true while the Shipping Bill number or the LEO date is not entered yet; such a line is never VALIDATED. */
  pendingSbLeo: boolean;
  /** true only when nothing mandatory is missing and the SB number and LEO date are entered. */
  validated: boolean;
  vgmAccepted: boolean;
}

export interface EgmLineSource {
  hbls: HBL[];
  shipments: Shipment[];
  vgmDeclarations: VgmDeclaration[];
  /** Customs-broker (CHA) jobs: the Shipping Bill and LEO may be entered there. */
  chaJobs?: any[];
}

const str = (v: unknown) => String(v ?? '').trim();

/** Mandatory fields for a manifest line. A line with any of them empty is INCOMPLETE, never VALIDATED. */
export function missingLineFields(line: {
  shipperName?: string; consigneeName?: string; containers?: Array<{ containerNumber?: string; sealNumber?: string }>;
  containerNumber?: string; sealNumber?: string; cargoDescription?: string;
}): string[] {
  const missing: string[] = [];
  if (!str(line.shipperName)) missing.push('shipper');
  if (!str(line.consigneeName)) missing.push('consignee');
  const ctrs = line.containers && line.containers.length > 0
    ? line.containers
    : [{ containerNumber: line.containerNumber, sealNumber: line.sealNumber }];
  if (!ctrs.some(c => str(c.containerNumber))) missing.push('container');
  if (!ctrs.length || ctrs.some(c => str(c.containerNumber) && !str(c.sealNumber)) || !ctrs.some(c => str(c.sealNumber))) missing.push('seal');
  if (!str(line.cargoDescription)) missing.push('cargo');
  return missing;
}

const normHbl = (h?: string) => str(h).toUpperCase();

/** The company's own records for one HBL number: HBL row first, the job (shipment) second. */
function findRecords(hblNo: string, src: EgmLineSource): { hbl?: HBL; ship?: Shipment } {
  const hbl = src.hbls.find(h => normHbl(h.hblNumber) === normHbl(hblNo));
  const ship = src.shipments.find(s => (hbl && s.id === hbl.shipmentId) || normHbl(s.hblNo) === normHbl(hblNo));
  return { hbl, ship };
}

export function resolveEgmLine(
  hblNo: string,
  detail: EgmConsignmentDetail | undefined,
  src: EgmLineSource
): EgmLine {
  const { hbl, ship } = findRecords(hblNo, src);

  const rawContainers: Array<{ containerNumber?: string; sealNumber?: string; sizeType?: string; isoSizeType?: string; containerType?: string; equipmentType?: string; grossWeightKg?: number }> =
    (detail?.containers && detail.containers.length > 0 ? detail.containers : undefined)
    || (hbl?.containers && hbl.containers.length > 0 ? hbl.containers : undefined)
    || (ship?.containers && ship.containers.length > 0 ? ship.containers : undefined)
    || [];

  const containers: EgmLineContainer[] = rawContainers
    .filter(c => str(c.containerNumber))
    .map(c => {
      const sizeRaw = str((c as any).sizeType || (c as any).containerType || (c as any).equipmentType || (c as any).isoSizeType);
      const spec = sizeRaw ? getEquipmentSpec(sizeRaw) : undefined;
      return {
        containerNumber: str(c.containerNumber).toUpperCase(),
        sealNumber: str(c.sealNumber),
        sizeType: spec ? spec.type : sizeRaw,
        isoCode: spec ? spec.isoCode : '',
        teu: teuOfEquipment(sizeRaw), // Fix 11 C5: the one TEU count
      };
    });

  const grossWeightKg = Number(
    detail?.grossWeightKg ?? hbl?.grossWeightKg ?? ship?.grossWeight ?? 0
  ) || 0;

  const sb = (hbl?.shippingBills && hbl.shippingBills[0]) || undefined;
  // R16: the Shipping Bill and LEO already entered (on the B/L, the job or the customs-broker record)
  const customs = resolveHblCustoms(hbl, ship, src.chaJobs || []);
  const sbFacts = shippingBillOf(ship, src.chaJobs || [], hbl);
  const sbNumber = customs.sbNo;
  const leoDate = customs.leoDate;
  const scheme = str(sb?.scheme);
  const hsCode = resolveHblHsCodes(hbl, ship)[0] || '';
  const isDg = Boolean(hbl?.commodityClass === 'HAZARDOUS' || (ship as any)?.commodityClass === 'HAZARDOUS' || ship?.unNumber);

  const line: EgmLine = {
    hblNumber: hblNo,
    shipperName: str(detail?.shipperName || hbl?.shipperName || ship?.shipperName),
    consigneeName: str(detail?.consigneeName || (ship?.consigneeName) || (hbl as any)?.consigneeText),
    containers,
    containerNumber: containers[0]?.containerNumber || '',
    sealNumber: containers[0]?.sealNumber || '',
    sizeType: containers[0]?.sizeType || '',
    grossWeightKg,
    packageCountAndType: str(detail?.packageCountAndType || hbl?.packageCountAndType),
    cargoDescription: str(detail?.cargoDescription || hbl?.cargoDescription || ship?.cargoDescription),
    hsCode,
    sbNumber,
    sbDate: sbFacts.sbDate,
    leoDate,
    scheme,
    isDg,
    missing: [],
    pendingSbLeo: false,
    validated: false,
    vgmAccepted: false,
  };
  line.missing = missingLineFields(line);
  line.pendingSbLeo = !str(line.sbNumber) || !str(line.leoDate);
  line.validated = line.missing.length === 0 && !line.pendingSbLeo;
  const cov = vgmCoverage(containers.map(c => c.containerNumber), src.vgmDeclarations);
  line.vgmAccepted = cov.allAccepted;
  return line;
}

export function resolveEgmLines(
  filing: Pick<EgmFiling, 'hblList'>,
  consignments: Record<string, EgmConsignmentDetail> | undefined,
  src: EgmLineSource
): EgmLine[] {
  return (filing.hblList || []).map(hblNo => resolveEgmLine(hblNo, consignments?.[hblNo], src));
}

export interface EgmTotals {
  hbls: number;
  containers: number;
  teu: number;
  grossKg: number;
  incompleteLines: number;
}

export function egmTotals(lines: EgmLine[]): EgmTotals {
  const seen = new Set<string>();
  let teu = 0;
  for (const l of lines) {
    for (const c of l.containers) {
      if (seen.has(c.containerNumber)) continue;
      seen.add(c.containerNumber);
      teu += c.teu;
    }
  }
  return {
    hbls: lines.length,
    containers: seen.size,
    teu,
    grossKg: lines.reduce((s, l) => s + (Number(l.grossWeightKg) || 0), 0),
    incompleteLines: lines.filter(l => !l.validated).length,
  };
}

/** EGM Box 11 / "SOLAS VGM Certified" may only be shown when EVERY container has an accepted VGM. */
export function egmVgmCoverage(lines: EgmLine[], declarations: VgmDeclaration[]): VgmCoverage {
  return vgmCoverage(lines.flatMap(l => l.containers.map(c => c.containerNumber)), declarations);
}

// ─────────────────────────────────────────────────────────────────────────────
// Picking lines for a vessel-voyage
// ─────────────────────────────────────────────────────────────────────────────

const normVessel = (v?: string) => str(v).toUpperCase().replace(/\s+/g, ' ');
const normVoyage = (v?: string) => str(v).toUpperCase().replace(/[^A-Z0-9]/g, '');

export interface VoyageCandidate {
  hblNumber: string;
  shipperName: string;
  consigneeName: string;
  containerCount: number;
  grossWeightKg: number;
  jobId?: string;
}

/**
 * The company's own EXPORT HBLs/jobs on this vessel + voyage. Nothing is invented: if the company has
 * no HBL on the voyage the list is empty and no EGM line can be added.
 */
export function listVoyageCandidates(
  vesselName: string,
  voyageNumber: string,
  src: Pick<EgmLineSource, 'hbls' | 'shipments'>
): VoyageCandidate[] {
  // Fix 11 C4 / D8: one sailing key (vessel + voyage, normalised: "V.012E" = "012 E"); the JOB's voyage comes first
  // (a rolled job is on its new voyage), the HBL's own vessel / voyage only when the job has none
  const voyageKey = sailingKey(vesselName, voyageNumber);
  if (!normVessel(vesselName) || !normVoyage(voyageNumber)) return [];
  const out: VoyageCandidate[] = [];
  const seen = new Set<string>();

  const shipFor = (hbl: HBL) => (hbl.shipmentId ? src.shipments.find(s => s.id === hbl.shipmentId) : undefined)
    || (!hbl.shipmentId ? src.shipments.find(s => normHbl(s.hblNo) && normHbl(s.hblNo) === normHbl(hbl.hblNumber)) : undefined);

  for (const hbl of src.hbls) {
    const ship = shipFor(hbl);
    if (ship && ship.jobType && ship.jobType !== 'Export') continue;
    if ((hbl.status as string) === 'Cancelled') continue;
    const jobKey = ship && normVoyage(ship.voyageNumber) ? jobSailingKey(ship) : '';
    if ((jobKey || sailingKey(hbl.oceanVessel || ship?.vesselName, hbl.voyageNo || ship?.voyageNumber)) !== voyageKey) continue;
    const key = normHbl(hbl.hblNumber);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const ctrs = (hbl.containers && hbl.containers.length > 0 ? hbl.containers : ship?.containers) || [];
    out.push({
      hblNumber: hbl.hblNumber,
      shipperName: str(hbl.shipperName || ship?.shipperName),
      consigneeName: str(ship?.consigneeName || (hbl as any).consigneeText),
      containerCount: ctrs.length,
      grossWeightKg: Number(hbl.grossWeightKg ?? ship?.grossWeight ?? 0) || 0,
      jobId: ship?.id,
    });
  }

  // Export jobs that have an HBL number but no separate HBL record yet
  for (const ship of src.shipments) {
    if (ship.jobType !== 'Export' || !str(ship.hblNo)) continue;
    if (jobSailingKey(ship) !== voyageKey) continue;
    const key = normHbl(ship.hblNo);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      hblNumber: str(ship.hblNo),
      shipperName: str(ship.shipperName),
      consigneeName: str(ship.consigneeName),
      containerCount: (ship.containers || []).length,
      grossWeightKg: Number(ship.grossWeight) || 0,
      jobId: ship.id,
    });
  }
  return out;
}

/** Fix 9 D8: how complete an EGM is against EVERY export job of the company on its vessel + voyage. */
export interface EgmCompleteness {
  /** export jobs / HBLs on the voyage plus HBLs already on the EGM (each once) */
  total: number;
  /** lines that are VALIDATED */
  validated: number;
  /** 0-100, validated lines over the total (a job not on the EGM counts as not done) */
  percent: number;
  /** jobs on the voyage whose HBL is not on the EGM (job id, else the HBL number) */
  missingJobs: string[];
  /** lines on the EGM that are not VALIDATED */
  incompleteLines: number;
  /** true only when nothing is missing: every voyage job is on the EGM and every line is VALIDATED */
  ready: boolean;
  /** false while the sailing date is blank or in the future */
  sailed: boolean;
}

const parseDmy = (s: unknown): Date | null => {
  const t = str(s);
  if (!t) return null;
  const m = t.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  const d = new Date(t);
  return isNaN(d.getTime()) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate());
};

export function egmCompleteness(filing: Pick<EgmFiling, 'vesselName' | 'voyageNumber' | 'hblList' | 'sailedDate'>, lines: EgmLine[], src: Pick<EgmLineSource, 'hbls' | 'shipments'>, today: Date = new Date()): EgmCompleteness {
  const onEgm = new Set((filing.hblList || []).map(h => normHbl(h)).filter(Boolean));
  const voyage = listVoyageCandidates(filing.vesselName, filing.voyageNumber, src);
  const missing = voyage.filter(c => !onEgm.has(normHbl(c.hblNumber)));
  const total = onEgm.size + missing.length;
  const validated = lines.filter(l => l.validated).length;
  const incompleteLines = lines.filter(l => !l.validated).length;
  const sd = parseDmy(filing.sailedDate);
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return {
    total,
    validated,
    percent: total > 0 ? Math.floor((validated / total) * 100) : 0,
    missingJobs: missing.map(c => c.jobId || c.hblNumber),
    incompleteLines,
    ready: total > 0 && missing.length === 0 && incompleteLines === 0 && lines.length > 0,
    sailed: Boolean(sd && sd.getTime() <= t.getTime()),
  };
}

/**
 * Fix 11 D12: why an EGM should not be marked filed yet ([] = ready). Every export job of the voyage on the EGM, every
 * line complete, the vessel sailed, and an LEO / Shipping Bill on every line. A person may still file with a typed
 * reason (audited) when the problems are known.
 */
export function egmFilingBlockers(
  filing: Pick<EgmFiling, 'vesselName' | 'voyageNumber' | 'hblList' | 'sailedDate'>,
  lines: EgmLine[],
  src: Pick<EgmLineSource, 'hbls' | 'shipments'>,
  today: Date = new Date(),
): string[] {
  const c = egmCompleteness(filing, lines, src, today);
  const out: string[] = [];
  if (lines.length === 0) out.push('There are no HBL lines on this EGM.');
  if (c.missingJobs.length > 0) out.push(`Not on the EGM yet: ${c.missingJobs.join(', ')}.`);
  if (c.incompleteLines > 0) out.push(`${c.incompleteLines} line${c.incompleteLines === 1 ? ' is' : 's are'} incomplete (shipper, consignee, container, seal or cargo missing).`);
  if (!c.sailed) out.push('The sailed date is blank or in the future.');
  const noLeo = lines.filter(l => !str(l.leoDate) || !str(l.sbNumber)).map(l => l.hblNumber);
  if (noLeo.length > 0) out.push(`No LEO / Shipping Bill for ${noLeo.join(', ')}.`);
  return out;
}
