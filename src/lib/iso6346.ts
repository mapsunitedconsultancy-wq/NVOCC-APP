/**
 * Canonical ISO 6346 Container Check Digit & Equipment Capacity Validator (Group 5a)
 * Single source of truth for S1, S2, BRD2, MBL2, H1, LCL1 and all module parsers/imports.
 * Note: Never auto-generates fake container numbers.
 */

import { ISO_LIMITS } from './vgmCalc';
import { sailingKey, vesselVoyageTextKey } from './sailingKey';
import { teuOfEquipment } from '../utils/equipmentMaster';

const ISO_LETTER_VALUES: Record<string, number> = {
  A: 10, B: 12, C: 13, D: 14, E: 15, F: 16, G: 17, H: 18, I: 19,
  J: 20, K: 21, L: 23, M: 24, N: 25, O: 26, P: 27, Q: 28, R: 29,
  S: 30, T: 31, U: 32, V: 34, W: 35, X: 36, Y: 37, Z: 38,
};

export function calculateISO6346CheckDigit(prefixAndSerial: string): number | null {
  const clean = (prefixAndSerial || '').trim().toUpperCase();
  if (!/^[A-Z]{4}\d{6}$/.test(clean)) return null;

  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const ch = clean[i];
    const val = i < 4 ? ISO_LETTER_VALUES[ch] : Number(ch);
    if (val === undefined || Number.isNaN(val)) return null;
    sum += val * Math.pow(2, i);
  }
  const rem = sum % 11;
  return rem === 10 ? 0 : rem;
}

export function validateContainerNo(code: string): {
  valid: boolean;
  expectedCheckDigit?: number;
  message: string;
  normalized: string;
} {
  const normalized = (code || '').trim().toUpperCase();
  if (!normalized) {
    return { valid: false, message: 'Container number is required', normalized };
  }
  if (!/^[A-Z]{4}\d{7}$/.test(normalized)) {
    return {
      valid: false,
      message: 'Format must be 4 owner/category letters + 7 digits (e.g. MSKU2345671)',
      normalized,
    };
  }
  const expected = calculateISO6346CheckDigit(normalized.slice(0, 10));
  const actual = Number(normalized[10]);
  if (expected === null || actual !== expected) {
    return {
      valid: false,
      expectedCheckDigit: expected ?? undefined,
      message: `Check digit should be ${expected} (entered '${actual}' is invalid per ISO 6346)`,
      normalized,
    };
  }
  return {
    valid: true,
    expectedCheckDigit: expected,
    message: `Valid ISO 6346 container (check digit ${expected})`,
    normalized,
  };
}

export interface ContainerCapacitySpec {
  code: string;
  label: string;
  tareKg: number;
  maxPayloadKg: number;
  maxGrossKg: number;
  maxCbm: number;
  teu: number;
}

// Round 11c fix 3 (L3): tare / payload / gross come from the one ISO table the VGM uses (lib/vgmCalc),
// so the DG screen, the shipment form and the VGM never disagree on what a box can carry.
const ISO_FOR_TYPE: Record<string, string> = {
  "20'GP": '22G1', "40'GP": '42G1', "40'HC": '45G1', "45'HC": 'L5G1',
  "20'RF": '22R1', "40'RF": '45R1', "20'OT": '22U1', "40'FR": '42P3',
};
const withIsoLimits = (spec: ContainerCapacitySpec): ContainerCapacitySpec => {
  const iso = ISO_LIMITS[ISO_FOR_TYPE[spec.code] || ''];
  return iso ? { ...spec, tareKg: iso.tareKg, maxPayloadKg: iso.maxPayloadKg, maxGrossKg: iso.maxGrossKg } : spec;
};

const RAW_CONTAINER_TYPES: ContainerCapacitySpec[] = [
  { code: "20'GP", label: "20' General Purpose", tareKg: 2300, maxPayloadKg: 28180, maxGrossKg: 30480, maxCbm: 33.2, teu: 1 },
  { code: "40'GP", label: "40' General Purpose", tareKg: 3750, maxPayloadKg: 26730, maxGrossKg: 30480, maxCbm: 67.7, teu: 2 },
  { code: "40'HC", label: "40' High Cube", tareKg: 3950, maxPayloadKg: 28600, maxGrossKg: 32550, maxCbm: 76.3, teu: 2 },
  { code: "45'HC", label: "45' High Cube", tareKg: 4800, maxPayloadKg: 27700, maxGrossKg: 32500, maxCbm: 86.0, teu: 2 }, // Fix 11 C5: 45' = 2 TEU
  { code: "20'RF", label: "20' Reefer", tareKg: 3080, maxPayloadKg: 27400, maxGrossKg: 30480, maxCbm: 28.4, teu: 1 },
  { code: "40'RF", label: "40' Reefer High Cube", tareKg: 4800, maxPayloadKg: 29200, maxGrossKg: 34000, maxCbm: 67.5, teu: 2 },
  { code: "20'OT", label: "20' Open Top", tareKg: 2360, maxPayloadKg: 28120, maxGrossKg: 30480, maxCbm: 32.5, teu: 1 },
  { code: "40'FR", label: "40' Flat Rack", tareKg: 5000, maxPayloadKg: 40000, maxGrossKg: 45000, maxCbm: 62.0, teu: 2 },
];

export const CONTAINER_TYPES: ContainerCapacitySpec[] = RAW_CONTAINER_TYPES.map(withIsoLimits);

export function normalizeContainerTypeCode(rawType?: string): string {
  const clean = (rawType || "40'HC").trim().toUpperCase().replace(/\s+/g, '');
  if (clean === '20GP' || clean === "20'GP" || clean === '20DV' || clean === "20'DV" || clean === '20TK') return "20'GP";
  if (clean === '40GP' || clean === "40'GP" || clean === '40DV') return "40'GP";
  if (clean === '40HC' || clean === "40'HC" || clean === '40HQ' || clean === "40'HQ") return "40'HC";
  if (clean === '45HC' || clean === "45'HC" || clean === '45HQ') return "45'HC";
  if (clean === '20RF' || clean === "20'RF") return "20'RF";
  if (clean === '40RF' || clean === "40'RF") return "40'RF";
  if (clean === '20OT' || clean === "20'OT") return "20'OT";
  if (clean === '40FR' || clean === "40'FR") return "40'FR";
  return "40'HC";
}

export function getContainerCapacitySpec(rawType?: string): ContainerCapacitySpec {
  const norm = normalizeContainerTypeCode(rawType);
  return CONTAINER_TYPES.find(t => t.code === norm) || CONTAINER_TYPES[2];
}

export function validateContainerLoadCapacity(
  equipmentType: string,
  containerCount: number,
  cargoWeightKg: number,
  volumeCbm?: number
): {
  valid: boolean;
  warning?: string;
  error?: string;
  maxPayloadKg: number;
  maxCbm: number;
  weightPct: number;
  cbmPct: number;
} {
  const count = Math.max(1, Number(containerCount) || 1);
  const spec = getContainerCapacitySpec(equipmentType);
  const maxPayloadKg = spec.maxPayloadKg * count;
  const maxCbm = Number((spec.maxCbm * count).toFixed(1));
  const weightPct = maxPayloadKg > 0 ? Math.round((cargoWeightKg / maxPayloadKg) * 100) : 0;
  const cbmPct = maxCbm > 0 && volumeCbm ? Math.round((volumeCbm / maxCbm) * 100) : 0;

  if (cargoWeightKg > maxPayloadKg) {
    return {
      valid: false,
      error: `Cargo weight ${cargoWeightKg.toLocaleString()} kg exceeds max payload for ${count}x ${spec.code} (${maxPayloadKg.toLocaleString()} kg). Add more containers or split HBL.`,
      maxPayloadKg,
      maxCbm,
      weightPct,
      cbmPct,
    };
  }
  if (volumeCbm && volumeCbm > maxCbm) {
    return {
      valid: false,
      error: `Volume ${volumeCbm} CBM exceeds max cubic capacity for ${count}x ${spec.code} (${maxCbm} CBM). Add more containers or split HBL.`,
      maxPayloadKg,
      maxCbm,
      weightPct,
      cbmPct,
    };
  }

  let warning: string | undefined;
  if (weightPct > 90 || cbmPct > 90) {
    warning = `Near container capacity limit (${Math.max(weightPct, cbmPct)}% used on ${count}x ${spec.code}).`;
  }

  return { valid: true, warning, maxPayloadKg, maxCbm, weightPct, cbmPct };
}

/**
 * Fix 11 E8: is the box still out on this job? An open job always holds its boxes. A delivered IMPORT job still holds a
 * box whose record on that job is not EMPTY RETURNED (or BILLED for D&D) yet: it was delivered but never returned.
 * A delivered job with no record of the box, a delivered export and a cancelled job hold nothing.
 */
export function jobHoldsBox(
  s: { id: string; status: string; jobType?: string; deleted_at?: string; deletedAt?: string },
  containerNo: string,
  managedContainers: Array<{ shipmentId?: string; containerNumber?: string; currentStage?: string; stageHistory?: Array<{ stage?: string }>; deletedAt?: string }> = []
): boolean {
  if ((s as any).deleted_at || (s as any).deletedAt || s.status === 'cancelled') return false;
  if (s.status !== 'delivered') return true;
  if (s.jobType !== 'Import') return false;
  const no = (containerNo || '').trim().toUpperCase();
  const rec = (managedContainers || []).find(m => !m?.deletedAt && String(m?.shipmentId || '') === s.id && String(m?.containerNumber || '').trim().toUpperCase() === no);
  if (!rec) return false;
  const stages = [rec.currentStage, ...(rec.stageHistory || []).map(h => h?.stage)].map(x => String(x || '').toUpperCase());
  return !stages.includes('EMPTY RETURNED') && !stages.includes('BILLED');
}

export function findActiveContainerConflicts(
  containerNo: string,
  excludeEntityId: string | undefined,
  shipments: Array<{ id: string; status: string; jobType?: string; containers?: Array<{ containerNumber: string }> }>,
  mbls: Array<{ id: string; mblNumber: string; status: string; containerNumbers?: string[] }> = [],
  managedContainers: Array<Record<string, any>> = []
): { hasConflict: boolean; shipmentConflicts: string[]; mblConflicts: string[]; message: string } {
  const clean = (containerNo || '').trim().toUpperCase();
  if (!clean) return { hasConflict: false, shipmentConflicts: [], mblConflicts: [], message: '' };

  const shipmentConflicts = shipments
    .filter(
      s =>
        s.id !== excludeEntityId &&
        jobHoldsBox(s, clean, managedContainers as any) &&
        (s.containers || []).some(c => (c.containerNumber || '').trim().toUpperCase() === clean)
    )
    .map(s => s.id);

  const mblConflicts = mbls
    .filter(
      m =>
        m.id !== excludeEntityId &&
        m.mblNumber !== excludeEntityId &&
        m.status !== 'Surrendered' &&
        m.status !== 'Cancelled' && // fix 9 C4: a cancelled MBL frees its containers
        (m.containerNumbers || []).some(cn => (cn || '').trim().toUpperCase() === clean)
    )
    .map(m => m.mblNumber || m.id);

  const parts: string[] = [];
  if (shipmentConflicts.length > 0) {
    parts.push(`${clean} is already on ${shipmentConflicts.join(', ')} (open)`);
  }
  if (mblConflicts.length > 0) {
    parts.push(`${clean} is already on open MBL ${mblConflicts.join(', ')}`);
  }

  return {
    hasConflict: parts.length > 0,
    shipmentConflicts,
    mblConflicts,
    message: parts.join(' | '),
  };
}

export const VESSEL_CARRIER_PREFIXES: Array<{ scacAliases: string[]; label: string; keywords: RegExp }> = [
  { scacAliases: ['MSCU', 'MEDU'], label: 'MSC', keywords: /\bMSC\b/i },
  { scacAliases: ['MAEU', 'MSKU', 'MRKU'], label: 'Maersk Line', keywords: /\bMAERSK\b/i },
  { scacAliases: ['CMDU', 'CMAU'], label: 'CMA CGM', keywords: /\bCMA\s*CGM\b/i },
  { scacAliases: ['HLCU', 'HLXU'], label: 'Hapag-Lloyd', keywords: /\b(HAPAG|AL\s*ZUBARA|BREMEN\s*EXPRESS|HAMBURG\s*EXPRESS)\b/i },
  { scacAliases: ['ONEY', 'ONEU'], label: 'ONE', keywords: /\bONE\s+(INTEGRITY|HARMONY|TRIUMPH|HANNOVER)\b/i },
  { scacAliases: ['COSU'], label: 'COSCO', keywords: /\bCOSCO\b/i },
];

export function checkCarrierVesselMatch(
  carrierScac?: string,
  vesselName?: string,
  mblNumber?: string,
  carrierName?: string
): { ok: boolean; warnings: string[] } {
  const warnings: string[] = [];
  const scac = (carrierScac || '').trim().toUpperCase();
  const vName = (vesselName || '').trim().toUpperCase();
  const mbl = (mblNumber || '').trim().toUpperCase();
  const cName = (carrierName || '').trim().toUpperCase();
  // R27: only a real 4-letter SCAC (or a carrier name) can be compared. An internal party code is not a SCAC and must never raise a warning.
  const scacUsable = /^[A-Z]{4}$/.test(scac);

  // Check vessel ownership vs selected carrier SCAC
  if ((scacUsable || cName) && vName) {
    for (const entry of VESSEL_CARRIER_PREFIXES) {
      if (!entry.keywords.test(vName)) continue;
      const sameBySac = scacUsable && entry.scacAliases.includes(scac);
      const sameByName = Boolean(cName) && (entry.keywords.test(cName) || cName.includes(entry.label.toUpperCase()) || entry.scacAliases.some(a => cName.includes(`(${a})`)));
      if (!sameBySac && !sameByName) {
        warnings.push(`Vessel "${vesselName}" belongs to ${entry.label}, which does not match the selected carrier${scacUsable ? ` (${scac})` : cName ? ` (${carrierName})` : ''}. Verify slot charter or carrier.`);
      }
    }
  }

  // Check MBL SCAC prefix vs carrier SCAC
  if (mbl && mbl.length >= 4 && scacUsable) {
    const mblPrefix = mbl.slice(0, 4);
    const knownOwner = VESSEL_CARRIER_PREFIXES.find(e => e.scacAliases.includes(mblPrefix));
    if (knownOwner && !knownOwner.scacAliases.includes(scac)) {
      warnings.push(`MBL prefix "${mblPrefix}" belongs to ${knownOwner.label}, differing from selected carrier SCAC (${scac}).`);
    }
  }

  return { ok: warnings.length === 0, warnings };
}

export interface MblHblBreakdown {
  hblNumber: string;
  shipperName: string;
  declaredWeightKg: number;
  weightVarianceKg: number;
  issues: string[];
  linkedFound: boolean;
}

export interface MblReconciliationResult {
  isReconciled: boolean;
  issues: string[];
  hblBreakdowns: MblHblBreakdown[];
  totalLinkedHblWeightKg: number;
}

function normPortToken(val?: string): string {
  return (val || '').toUpperCase().replace(/\s*\([^)]*\)/g, '').trim();
}

function extractLocode5(val?: string): string {
  return ((val || '').match(/\(([A-Z]{5})\)/)?.[1] || '').toUpperCase();
}

/**
 * Single source of truth for MBL Reconciliation (Group 5a: MBL2, BRD2, S1, S2):
 * checks ISO 6346 containers, duplicate open MBL containers, carrier/vessel SCAC match,
 * and linked HBL POL/POD/Vessel/total weight <= MBL weight.
 */
export function reconcileMblRecord(
  mbl: {
    id: string;
    mblNumber: string;
    carrierScac?: string;
    carrierName?: string;
    vesselVoyage: string;
    pol: string;
    pod: string;
    containerNumbers: string[];
    totalWeightKg: number;
    totalTeu?: number;
    linkedHbls: string[];
    status: string;
  },
  hbls: Array<{
    hblNumber: string;
    mblNumber?: string;
    shipperName: string;
    portOfLoading: string;
    portOfDischarge: string;
    polCode?: string;
    podCode?: string;
    oceanVessel?: string;
    voyageNo?: string;
    grossWeightKg: number;
    containers?: Array<{ containerNumber?: string; containerType?: string }>;
  }>,
  allMbls: Array<{ id: string; mblNumber: string; status: string; containerNumbers?: string[] }> = []
): MblReconciliationResult {
  const issues: string[] = [];

  for (const c of mbl.containerNumbers || []) {
    if (!String(c || '').trim()) continue; // H1: a container number not known yet is not an issue
    const iso = validateContainerNo(c);
    if (!iso.valid) {
      issues.push(`Container ${c}: ${iso.message}`);
    }
    const dup = findActiveContainerConflicts(c, mbl.id, [], allMbls);
    if (dup.mblConflicts.length > 0) {
      issues.push(`Container ${c} duplicated on open MBL(s): ${dup.mblConflicts.join(', ')}`);
    }
  }

  const scac = (mbl.carrierScac || mbl.mblNumber?.slice(0, 4) || '').toUpperCase();
  const cvCheck = checkCarrierVesselMatch(scac, mbl.vesselVoyage, mbl.mblNumber);
  issues.push(...cvCheck.warnings);

  const mPolCode = extractLocode5(mbl.pol);
  const mPodCode = extractLocode5(mbl.pod);
  const mVessel = (mbl.vesselVoyage || '').split('/')[0].trim().toUpperCase();

  const hblBreakdowns: MblHblBreakdown[] = [];
  let totalLinkedHblWeightKg = 0;

  if (!mbl.linkedHbls || mbl.linkedHbls.length === 0) {
    issues.push('No HBLs linked to this MBL');
  }

  for (const hblNo of mbl.linkedHbls || []) {
    const h = hbls.find(item => item.hblNumber === hblNo);
    if (!h) {
      hblBreakdowns.push({
        hblNumber: hblNo,
        shipperName: 'Missing HBL Record',
        declaredWeightKg: 0,
        weightVarianceKg: mbl.totalWeightKg || 0,
        issues: ['Linked HBL not found in registry'],
        linkedFound: false,
      });
      issues.push(`Linked HBL ${hblNo} missing from HBL registry`);
      continue;
    }

    const hIssues: string[] = [];
    const hPolCode = (h.polCode || extractLocode5(h.portOfLoading)).toUpperCase();
    const polOk = (mPolCode && hPolCode)
      ? mPolCode === hPolCode
      : normPortToken(mbl.pol).includes(normPortToken(h.portOfLoading).slice(0, 5)) ||
        normPortToken(h.portOfLoading).includes(normPortToken(mbl.pol).slice(0, 5));
    if (!polOk) hIssues.push(`POL mismatch (${h.portOfLoading} vs ${mbl.pol})`);

    const hPodCode = (h.podCode || extractLocode5(h.portOfDischarge)).toUpperCase();
    const podOk = (mPodCode && hPodCode)
      ? mPodCode === hPodCode
      : normPortToken(mbl.pod).includes(normPortToken(h.portOfDischarge).slice(0, 5)) ||
        normPortToken(h.portOfDischarge).includes(normPortToken(mbl.pod).slice(0, 5));
    if (!podOk) hIssues.push(`POD mismatch (${h.portOfDischarge} vs ${mbl.pod})`);

    // Fix 11 D10: vessel AND voyage, through the one sailing key ("V.012E" = "012 E"); no substring match
    const mKey = vesselVoyageTextKey(mbl.vesselVoyage);
    const hKey = sailingKey(h.oceanVessel, h.voyageNo);
    const hVessel = (h.oceanVessel || '').trim().toUpperCase();
    if (mKey && hKey && mKey !== hKey) {
      hIssues.push(`Vessel / voyage mismatch (${[h.oceanVessel, h.voyageNo].filter(Boolean).join(' ')} vs ${mbl.vesselVoyage})`);
    } else if (!mKey && mVessel && hVessel && mVessel.replace(/[\s.]+/g, '') !== hVessel.replace(/[\s.]+/g, '')) {
      hIssues.push(`Vessel mismatch (${h.oceanVessel} vs ${mbl.vesselVoyage})`);
    }
    // Fix 11 D10: every box on the HBL must be on the MBL (when the MBL lists its boxes)
    const mBoxes = new Set((mbl.containerNumbers || []).map(c => String(c || '').replace(/\s+/g, '').toUpperCase()).filter(Boolean));
    if (mBoxes.size > 0) {
      const off = (h.containers || []).map(c => String(c?.containerNumber || '').replace(/\s+/g, '').toUpperCase()).filter(b => b && !mBoxes.has(b));
      if (off.length > 0) hIssues.push(`Container${off.length === 1 ? '' : 's'} ${off.join(', ')} not on the MBL`);
    }

    const declaredWt = Number(h.grossWeightKg || 0);
    totalLinkedHblWeightKg += declaredWt;

    hIssues.forEach(msg => issues.push(`${hblNo}: ${msg}`));
    hblBreakdowns.push({
      hblNumber: hblNo,
      shipperName: h.shipperName,
      declaredWeightKg: declaredWt,
      weightVarianceKg: declaredWt - Number(mbl.totalWeightKg || 0),
      issues: hIssues,
      linkedFound: true,
    });
  }

  // Fix 11 D10: weight within ±2% either way (cargo gross on both)
  const mWeight = Number(mbl.totalWeightKg || 0);
  if (mWeight > 0 && totalLinkedHblWeightKg > 0 && Math.abs(totalLinkedHblWeightKg - mWeight) / mWeight > 0.02) {
    issues.push(
      `Total linked HBL weight (${totalLinkedHblWeightKg.toLocaleString('en-IN')} KG) ${totalLinkedHblWeightKg > mWeight ? 'exceeds' : 'is below'} the MBL weight (${mWeight.toLocaleString('en-IN')} KG) by more than 2%`
    );
  }
  // Fix 11 D10: box count and TEU of the linked HBLs against the MBL
  const hblBoxes = new Map<string, string>();
  for (const hblNo of mbl.linkedHbls || []) {
    const h = hbls.find(item => item.hblNumber === hblNo);
    for (const c of h?.containers || []) {
      const no = String(c?.containerNumber || '').replace(/\s+/g, '').toUpperCase();
      if (no && !hblBoxes.has(no)) hblBoxes.set(no, String(c?.containerType || ''));
    }
  }
  const mCount = (mbl.containerNumbers || []).filter(c => String(c || '').trim()).length;
  if (mCount > 0 && hblBoxes.size > 0 && mCount !== hblBoxes.size) {
    issues.push(`The MBL lists ${mCount} container${mCount === 1 ? '' : 's'}; its HBLs list ${hblBoxes.size}`);
  }
  const hTeu = [...hblBoxes.values()].reduce((sum, t) => sum + teuOfEquipment(t), 0);
  const mTeu = Number(mbl.totalTeu || 0);
  if (mTeu > 0 && hTeu > 0 && [...hblBoxes.values()].every(t => teuOfEquipment(t) > 0) && mTeu !== hTeu) {
    issues.push(`The MBL says ${mTeu} TEU; its HBLs' containers make ${hTeu} TEU`);
  }

  return {
    isReconciled: issues.length === 0,
    issues,
    hblBreakdowns,
    totalLinkedHblWeightKg,
  };
}

export function auditContainerFleetAnomalies(
  shipments: Array<{ id: string; status: string; deleted_at?: string | null; equipmentType?: string; grossWeight?: number; containers?: Array<{ containerNumber: string; equipmentType?: string; grossWeight?: number }> }>,
  managedContainers: Array<{ containerNumber: string; shipmentId: string; equipmentType?: string; grossWeightKg?: number }> = [],
  mbls: Array<{ id: string; mblNumber: string; status: string; containerNumbers?: string[] }> = []
): {
  invalidContainers: Array<{ source: string; containerNumber: string; reason: string }>;
  duplicateOpenContainers: Array<{ containerNumber: string; openJobs: string[]; openMbls: string[] }>;
} {
  const invalidContainers: Array<{ source: string; containerNumber: string; reason: string }> = [];
  const seenInvalid = new Set<string>();
  const jobMap = new Map<string, Set<string>>();
  const liveJobIds = new Set<string>();

  for (const s of shipments) {
    if (s.deleted_at) continue;
    liveJobIds.add(s.id.toUpperCase());
    const isClosed = s.status === 'delivered' || s.status === 'cancelled';
    for (const c of s.containers || []) {
      const no = (c.containerNumber || '').trim().toUpperCase();
      if (!no) continue;
      const iso = validateContainerNo(no);
      if (!iso.valid && !seenInvalid.has(`${s.id}:${no}`)) {
        seenInvalid.add(`${s.id}:${no}`);
        invalidContainers.push({ source: `Job ${s.id}`, containerNumber: no, reason: iso.message });
      }
      if (!isClosed) {
        const set = jobMap.get(no) || new Set<string>();
        set.add(s.id);
        jobMap.set(no, set);
      }
    }
  }

  for (const mc of managedContainers) {
    if (mc.shipmentId && !liveJobIds.has(mc.shipmentId.toUpperCase())) continue;
    const no = (mc.containerNumber || '').trim().toUpperCase();
    if (!no) continue;
    const iso = validateContainerNo(no);
    if (!iso.valid && !seenInvalid.has(`${mc.shipmentId}:${no}`)) {
      seenInvalid.add(`${mc.shipmentId}:${no}`);
      invalidContainers.push({ source: `Fleet ${mc.shipmentId}`, containerNumber: no, reason: iso.message });
    }
  }

  const mblMap = new Map<string, Set<string>>();
  for (const m of mbls) {
    if (m.status === 'Surrendered') continue;
    for (const rawNo of m.containerNumbers || []) {
      const no = (rawNo || '').trim().toUpperCase();
      if (!no) continue;
      const iso = validateContainerNo(no);
      if (!iso.valid && !seenInvalid.has(`MBL:${m.mblNumber}:${no}`)) {
        seenInvalid.add(`MBL:${m.mblNumber}:${no}`);
        invalidContainers.push({ source: `MBL ${m.mblNumber}`, containerNumber: no, reason: iso.message });
      }
      const set = mblMap.get(no) || new Set<string>();
      set.add(m.mblNumber);
      mblMap.set(no, set);
    }
  }

  const allKeys = new Set([...jobMap.keys(), ...mblMap.keys()]);
  const duplicateOpenContainers: Array<{ containerNumber: string; openJobs: string[]; openMbls: string[] }> = [];
  allKeys.forEach(no => {
    const openJobs = Array.from(jobMap.get(no) || []);
    const openMbls = Array.from(mblMap.get(no) || []);
    if (openJobs.length > 1 || openMbls.length > 1) {
      duplicateOpenContainers.push({ containerNumber: no, openJobs, openMbls });
    }
  });

  return { invalidContainers, duplicateOpenContainers };
}


/**
 * Collects every container number found anywhere inside a record (keys named
 * containerNumber / containerNo / containerNumbers). Blank entries are ignored.
 * Used by the central "block bad check digit" gate so no screen can slip a bad number through.
 */
export function collectContainerNumbers(record: unknown, depth = 0): string[] {
  const out: string[] = [];
  if (!record || depth > 5) return out;
  if (Array.isArray(record)) {
    for (const item of record) out.push(...collectContainerNumbers(item, depth + 1));
    return out;
  }
  if (typeof record !== 'object') return out;
  for (const [key, value] of Object.entries(record as Record<string, unknown>)) {
    if ((key === 'containerNumber' || key === 'containerNo') && typeof value === 'string') {
      if (value.trim()) out.push(value);
    } else if (key === 'containerNumbers' && Array.isArray(value)) {
      value.forEach(v => { if (typeof v === 'string' && v.trim()) out.push(v); });
    } else if (value && typeof value === 'object') {
      out.push(...collectContainerNumbers(value, depth + 1));
    }
  }
  return out;
}

/** Returns a message for the first container number whose ISO 6346 check digit is wrong, else null. */
export function firstInvalidContainerMessage(record: unknown): string | null {
  for (const raw of collectContainerNumbers(record)) {
    const res = validateContainerNo(raw);
    if (!res.valid) return `${raw}: ${res.message}`;
  }
  return null;
}

/**
 * S2: one seal number per container on open jobs.
 * Only seals that are NEW or CHANGED compared with `previous` are checked, so old records are never re-judged.
 */
export function findSealConflicts(
  containers: Array<{ containerNumber?: string; sealNumber?: string }>,
  excludeEntityId: string | undefined,
  shipments: Array<{ id: string; status: string; containers?: Array<{ containerNumber: string; sealNumber?: string }> }>,
  previous: Array<{ containerNumber?: string; sealNumber?: string }> = []
): { hasConflict: boolean; message: string } {
  const norm = (v?: string) => (v || '').trim().toUpperCase();
  const prevSeal = new Map(previous.map(c => [norm(c.containerNumber), norm(c.sealNumber)]));
  const seenInRecord = new Map<string, string>();
  for (const c of containers) {
    const seal = norm(c.sealNumber);
    const cn = norm(c.containerNumber);
    if (!seal) continue;
    const other = seenInRecord.get(seal);
    if (other && other !== cn) {
      return { hasConflict: true, message: `Seal ${seal} is used on both ${other} and ${cn}. Each container needs its own seal number.` };
    }
    seenInRecord.set(seal, cn);
    if (prevSeal.get(cn) === seal) continue; // unchanged old value: leave it alone
    const clash = shipments.find(
      s =>
        s.id !== excludeEntityId &&
        s.status !== 'delivered' &&
        s.status !== 'cancelled' &&
        (s.containers || []).some(x => norm(x.sealNumber) === seal && norm(x.containerNumber) !== cn)
    );
    if (clash) {
      return { hasConflict: true, message: `Seal ${seal} is already used on another container in open job ${clash.id}.` };
    }
  }
  return { hasConflict: false, message: '' };
}

/**
 * BRD2: finds another open HBL with the same shipper, gross weight, vessel and MBL.
 */
export function findDuplicateOpenHbl(
  hbl: { id: string; hblNumber: string; shipperName: string; grossWeightKg: number; oceanVessel: string; mblNumber: string },
  allHbls: Array<{ id: string; hblNumber: string; shipperName: string; grossWeightKg: number; oceanVessel: string; mblNumber: string; status: string }>
) {
  const norm = (v?: string) => (v || '').trim().toUpperCase();
  return allHbls.find(
    h =>
      h.id !== hbl.id &&
      h.hblNumber !== hbl.hblNumber &&
      h.status !== 'Cancelled' &&
      h.status !== 'Surrendered' &&
      norm(h.shipperName) === norm(hbl.shipperName) &&
      Number(h.grossWeightKg || 0) === Number(hbl.grossWeightKg || 0) &&
      norm(h.oceanVessel) === norm(hbl.oceanVessel) &&
      norm(h.mblNumber) === norm(hbl.mblNumber) &&
      norm(hbl.shipperName) !== '' && norm(hbl.mblNumber) !== ''
  );
}
