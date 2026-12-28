/**
 * Fix 10 D2: SCMTR / CSN (Cargo Summary Notification) pack. Since 1-Jul-2026 NVOCCs file a CSN per HBL on ICEGATE 2.0.
 * This builds a per-vessel/voyage pack (CSV for Excel + JSON) from the company's own HBLs, runs the SCMTR sanity checks,
 * and works out the import deadline (ETA − 72 h). It NEVER calls ICEGATE (R-f) and carries a DRAFT mark (R-m) until a
 * customs broker confirms the field list against ICEGATE's SCMTR Message Implementation Guide.
 */
import { containerAndSealsText } from './containerNumberEdit';
import { hblContainerRows } from './printFacts';
import { HBL, MBL } from '../types';
import { buildCsv } from './csvCell';
import { parseStandardDate, formatDateStandard } from '../utils/systemClock';

export const CSN_DRAFT_NOTE =
  'DRAFT: check with your customs broker. Field list to be confirmed against ICEGATE 2.0 SCMTR Message Implementation Guide before filing.';

const norm = (s: unknown) => String(s ?? '').trim();
const up = (s: unknown) => norm(s).toUpperCase();

/** Import CSN is due no later than ETA − 72 h. Returns the due Date, or null when there is no usable ETA. */
export function csnDueDate(etaIso?: string): Date | null {
  const s = norm(etaIso);
  if (!s) return null;
  const eta = parseStandardDate(s);
  if (isNaN(eta.getTime())) return null;
  return new Date(eta.getTime() - 72 * 3600 * 1000);
}

export interface CsnDueBadge {
  due: Date;
  hoursLeft: number;
  state: 'overdue' | 'soon' | 'ok';
  text: string;
}

/** The deadline badge for an import CSN (ETA − 72 h). null for an export HBL or when ETA is missing. */
export function csnDueBadge(etaIso: string | undefined, isImport: boolean, now: Date): CsnDueBadge | null {
  if (!isImport) return null;
  const due = csnDueDate(etaIso);
  if (!due) return null;
  const hoursLeft = Math.round((due.getTime() - now.getTime()) / 3600000);
  const state: CsnDueBadge['state'] = hoursLeft < 0 ? 'overdue' : hoursLeft <= 24 ? 'soon' : 'ok';
  const text = hoursLeft < 0 ? `CSN overdue (was due ${formatDateStandard(due.toISOString())})` : `CSN due ${formatDateStandard(due.toISOString())} (${hoursLeft}h)`;
  return { due, hoursLeft, state, text };
}

export interface CsnCheck { ok: boolean; level: 'error' | 'warn'; message: string }

/** SCMTR sanity checks for one HBL against its MBL: HBL ≠ MBL number, IEC present for an Indian consignee, weights add up. */
export function csnChecks(hbl: HBL, mbl?: MBL, isImport = true): CsnCheck[] {
  const out: CsnCheck[] = [];
  const hblNo = up(hbl.hblNumber);
  const mblNo = up(hbl.mblNumber || mbl?.mblNumber);
  out.push(hblNo && mblNo && hblNo === mblNo
    ? { ok: false, level: 'error', message: 'HBL number must differ from the MBL number.' }
    : { ok: true, level: 'error', message: 'HBL number differs from the MBL number.' });

  // IEC needed for an Indian consignee on an import CSN.
  const iec = norm(hbl.csn?.consigneeIec);
  if (isImport) {
    out.push(iec
      ? { ok: true, level: 'error', message: 'Consignee IEC present.' }
      : { ok: false, level: 'error', message: 'Consignee IEC is required for an Indian consignee on an import CSN.' });
  }

  if (!csnBoxes(hbl)) out.push({ ok: false, level: 'warn', message: 'No container number on this HBL yet.' });

  // Weights add up to the MBL total (within 1 kg per box rounding).
  if (mbl && typeof mbl.totalWeightKg === 'number' && mbl.totalWeightKg > 0) {
    const hblWt = Number(hbl.grossWeightKg || 0);
    if (hblWt > mbl.totalWeightKg + 1) {
      out.push({ ok: false, level: 'warn', message: `HBL gross weight (${hblWt} kg) exceeds the MBL total (${mbl.totalWeightKg} kg).` });
    }
  }
  return out;
}

export interface CsnRecord {
  hblNumber: string;
  mblNumber: string;
  mblDate: string;
  lineCode: string;
  consignee: string;
  consigneeIec: string;
  consigneePan: string;
  notify: string;
  pol: string;
  pod: string;
  finalDestination: string;
  containersAndSeals: string;
  packages: string;
  grossWeightKg: number;
  hsCodes: string;
  marks: string;
  cargoDescription: string;
  pcin: string;
  filedDate: string;
}

/** Fix 14 R1: the box and seal text of the HBL, or (when that text is empty) its container rows. */
const csnBoxes = (hbl: HBL): string => norm(hbl.containerAndSeals) || containerAndSealsText(hblContainerRows(hbl) as any[]);

export function csnRecordFor(hbl: HBL): CsnRecord {
  const c = hbl.csn || {};
  return {
    hblNumber: norm(hbl.hblNumber),
    mblNumber: norm(hbl.mblNumber),
    mblDate: norm(c.mblDate),
    lineCode: norm(c.lineCode),
    consignee: norm(hbl.consigneeText),
    consigneeIec: norm(c.consigneeIec),
    consigneePan: norm(c.consigneePan),
    notify: norm(hbl.notifyPartyText),
    pol: norm(hbl.portOfLoading),
    pod: norm(hbl.portOfDischarge),
    finalDestination: norm(c.finalDestination) || norm(hbl.fpodName) || norm(hbl.placeOfDelivery),
    containersAndSeals: csnBoxes(hbl),
    packages: norm(hbl.packageCountAndType),
    grossWeightKg: Number(hbl.grossWeightKg || 0),
    hsCodes: (hbl.hsCodes || []).join('; '),
    marks: norm(hbl.marksAndNumbers),
    cargoDescription: norm(hbl.cargoDescription),
    pcin: norm(c.pcin),
    filedDate: norm(c.filedDate),
  };
}

export const CSN_CSV_HEADERS = [
  'HBL Number', 'MBL Number', 'MBL Date', 'Line Code', 'Consignee', 'Consignee IEC', 'Consignee PAN', 'Notify',
  'POL', 'POD', 'Final Destination', 'Containers & Seals', 'Packages', 'Gross Weight (KG)', 'HS Codes', 'Marks',
  'Cargo Description', 'PCIN / Ack No', 'Filed Date',
];

export function buildCsnPackCsv(hbls: HBL[]): string {
  const rows = hbls.map(h => {
    const r = csnRecordFor(h);
    return [r.hblNumber, r.mblNumber, r.mblDate, r.lineCode, r.consignee, r.consigneeIec, r.consigneePan, r.notify,
      r.pol, r.pod, r.finalDestination, r.containersAndSeals, r.packages, r.grossWeightKg, r.hsCodes, r.marks,
      r.cargoDescription, r.pcin, r.filedDate];
  });
  return buildCsv(CSN_CSV_HEADERS, rows);
}

export function buildCsnPackJson(hbls: HBL[], mbls: MBL[], meta: { vesselVoyage?: string; filedBy?: string; generatedAt?: string }): string {
  const mblByNo = new Map((mbls || []).map(m => [up(m.mblNumber), m]));
  const pack = {
    draft: true,
    note: CSN_DRAFT_NOTE,
    vesselVoyage: meta.vesselVoyage || '',
    generatedAt: meta.generatedAt || '',
    filedBy: meta.filedBy || '',
    hblCount: hbls.length,
    cargoSummaryNotifications: hbls.map(h => ({
      ...csnRecordFor(h),
      checks: csnChecks(h, mblByNo.get(up(h.mblNumber))).map(c => ({ ok: c.ok, level: c.level, message: c.message })),
    })),
  };
  return JSON.stringify(pack, null, 2);
}
