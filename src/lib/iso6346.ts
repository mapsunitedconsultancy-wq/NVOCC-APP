/**
 * Canonical ISO 6346 Container Check Digit & Equipment Capacity Validator (Group 5a)
 * Single source of truth for S1, S2, BRD2, MBL2, H1, LCL1 and all module parsers/imports.
 * Note: Never auto-generates fake container numbers.
 */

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

export const CONTAINER_TYPES: ContainerCapacitySpec[] = [
  { code: "20'GP", label: "20' General Purpose", tareKg: 2300, maxPayloadKg: 28180, maxGrossKg: 30480, maxCbm: 33.2, teu: 1 },
  { code: "40'GP", label: "40' General Purpose", tareKg: 3750, maxPayloadKg: 26730, maxGrossKg: 30480, maxCbm: 67.7, teu: 2 },
  { code: "40'HC", label: "40' High Cube", tareKg: 3950, maxPayloadKg: 28600, maxGrossKg: 32550, maxCbm: 76.3, teu: 2 },
  { code: "45'HC", label: "45' High Cube", tareKg: 4800, maxPayloadKg: 27700, maxGrossKg: 32500, maxCbm: 86.0, teu: 2.25 },
  { code: "20'RF", label: "20' Reefer", tareKg: 3080, maxPayloadKg: 27400, maxGrossKg: 30480, maxCbm: 28.4, teu: 1 },
  { code: "40'RF", label: "40' Reefer High Cube", tareKg: 4800, maxPayloadKg: 29200, maxGrossKg: 34000, maxCbm: 67.5, teu: 2 },
  { code: "20'OT", label: "20' Open Top", tareKg: 2360, maxPayloadKg: 28120, maxGrossKg: 30480, maxCbm: 32.5, teu: 1 },
  { code: "40'FR", label: "40' Flat Rack", tareKg: 5000, maxPayloadKg: 40000, maxGrossKg: 45000, maxCbm: 62.0, teu: 2 },
];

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

export function findActiveContainerConflicts(
  containerNo: string,
  excludeEntityId: string | undefined,
  shipments: Array<{ id: string; status: string; containers?: Array<{ containerNumber: string }> }>,
  mbls: Array<{ id: string; mblNumber: string; status: string; containerNumbers?: string[] }> = []
): { hasConflict: boolean; shipmentConflicts: string[]; mblConflicts: string[]; message: string } {
  const clean = (containerNo || '').trim().toUpperCase();
  if (!clean) return { hasConflict: false, shipmentConflicts: [], mblConflicts: [], message: '' };

  const shipmentConflicts = shipments
    .filter(
      s =>
        s.id !== excludeEntityId &&
        s.status !== 'delivered' &&
        s.status !== 'cancelled' &&
        (s.containers || []).some(c => (c.containerNumber || '').trim().toUpperCase() === clean)
    )
    .map(s => s.id);

  const mblConflicts = mbls
    .filter(
      m =>
        m.id !== excludeEntityId &&
        m.mblNumber !== excludeEntityId &&
        m.status !== 'Surrendered' &&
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
  mblNumber?: string
): { ok: boolean; warnings: string[] } {
  const warnings: string[] = [];
  const scac = (carrierScac || '').trim().toUpperCase();
  const vName = (vesselName || '').trim().toUpperCase();
  const mbl = (mblNumber || '').trim().toUpperCase();

  // Check vessel ownership vs selected carrier SCAC
  if (scac && vName) {
    for (const entry of VESSEL_CARRIER_PREFIXES) {
      if (entry.keywords.test(vName) && !entry.scacAliases.includes(scac)) {
        warnings.push(`Vessel "${vesselName}" belongs to ${entry.label}, which does not match carrier SCAC (${scac}). Verify slot charter or carrier.`);
      }
    }
  }

  // Check MBL SCAC prefix vs carrier SCAC
  if (mbl && mbl.length >= 4 && scac) {
    const mblPrefix = mbl.slice(0, 4);
    const knownOwner = VESSEL_CARRIER_PREFIXES.find(e => e.scacAliases.includes(mblPrefix));
    if (knownOwner && !knownOwner.scacAliases.includes(scac)) {
      warnings.push(`MBL prefix "${mblPrefix}" belongs to ${knownOwner.label}, differing from selected carrier SCAC (${scac}).`);
    }
  }

  return { ok: warnings.length === 0, warnings };
}

