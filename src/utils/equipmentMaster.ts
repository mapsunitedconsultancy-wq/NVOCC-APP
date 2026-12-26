import { EquipmentType } from '../types';
import { ISO_LIMITS } from '../lib/vgmCalc';

export interface EquipmentSpec {
  isoCode: string;
  type: EquipmentType;
  display: string;
  tradeShorthand: string;
  nominalCbm: number;
  usableCbmMin: number;
  usableCbmMax: number;
  tareKg: number;
  maxPayloadKg: number;
  maxGrossKg: number;
  teu: number;
  description: string;
}

const RAW_EQUIPMENT_MASTER: EquipmentSpec[] = [
  {
    isoCode: '22G1',
    type: "20'GP",
    display: "20'GP / 20'DV",
    tradeShorthand: "20'",
    nominalCbm: 33,
    usableCbmMin: 25,
    usableCbmMax: 28,
    tareKg: 2200,
    maxPayloadKg: 28180,
    maxGrossKg: 30480,
    teu: 1,
    description: "20' Standard Dry Van Container (ISO 22G1)"
  },
  {
    isoCode: '42G1',
    type: "40'GP",
    display: "40'GP",
    tradeShorthand: "40'",
    nominalCbm: 67,
    usableCbmMin: 58,
    usableCbmMax: 62,
    tareKg: 3750,
    maxPayloadKg: 26730,
    maxGrossKg: 30480,
    teu: 2,
    description: "40' Standard Dry Container (ISO 42G1)"
  },
  {
    isoCode: '45G1',
    type: "40'HC",
    display: "40'HC",
    tradeShorthand: "40'HC",
    nominalCbm: 76,
    usableCbmMin: 60,
    usableCbmMax: 68,
    tareKg: 3950,
    maxPayloadKg: 28610,
    maxGrossKg: 32560,
    teu: 2,
    description: "40' High Cube Dry Container (ISO 45G1, 76 CBM)"
  },
  {
    isoCode: 'L5G1',
    type: "45'HC",
    display: "45'HC",
    tradeShorthand: "45'HC",
    nominalCbm: 86,
    usableCbmMin: 72,
    usableCbmMax: 78,
    tareKg: 4800,
    maxPayloadKg: 27700,
    maxGrossKg: 32500,
    teu: 2, // Fix 11 C5: a 45' box counts as 2 TEU (the industry count; no 2.25)
    description: "45' High Cube Pallet-Wide Container (ISO L5G1)"
  },
  {
    isoCode: '22R1',
    type: "20'RF",
    display: "20'RF",
    tradeShorthand: "20'RF",
    nominalCbm: 28,
    usableCbmMin: 22,
    usableCbmMax: 24,
    tareKg: 3050,
    maxPayloadKg: 27430,
    maxGrossKg: 30480,
    teu: 1,
    description: "20' Temperature Controlled Reefer (ISO 22R1)"
  },
  {
    isoCode: '45R1',
    type: "40'RF",
    display: "40'HC RF",
    tradeShorthand: "40'RF",
    nominalCbm: 67,
    usableCbmMin: 55,
    usableCbmMax: 58,
    tareKg: 4880,
    maxPayloadKg: 27680,
    maxGrossKg: 32560,
    teu: 2,
    description: "40' High Cube Reefer Container (ISO 45R1)"
  },
  {
    isoCode: '22U1',
    type: "20'OT",
    display: "20'OT",
    tradeShorthand: "20'OT",
    nominalCbm: 33,
    usableCbmMin: 26,
    usableCbmMax: 30,
    tareKg: 2400,
    maxPayloadKg: 28080,
    maxGrossKg: 30480,
    teu: 1,
    description: "20' Open Top Out-of-Gauge Container (ISO 22U1)"
  },
  {
    isoCode: '42U1',
    type: "40'OT",
    display: "40'OT",
    tradeShorthand: "40'OT",
    nominalCbm: 67,
    usableCbmMin: 58,
    usableCbmMax: 63,
    tareKg: 4300,
    maxPayloadKg: 26200,
    maxGrossKg: 30480,
    teu: 2,
    description: "40' Open Top Heavy Machinery Container (ISO 42U1)"
  },
  {
    isoCode: '22P1',
    type: "20'FR",
    display: "20'FR",
    tradeShorthand: "20'FR",
    nominalCbm: 0,
    usableCbmMin: 0,
    usableCbmMax: 0,
    tareKg: 2700,
    maxPayloadKg: 31000,
    maxGrossKg: 33700,
    teu: 1,
    description: "20' Flat Rack ODC / Heavy Lift (ISO 22P1)"
  },
  {
    isoCode: '42P3',
    type: "40'FR",
    display: "40'FR",
    tradeShorthand: "40'FR",
    nominalCbm: 0,
    usableCbmMin: 0,
    usableCbmMax: 0,
    tareKg: 5700,
    maxPayloadKg: 39300,
    maxGrossKg: 45000,
    teu: 2,
    description: "40' Flat Rack Heavy Industrial Cargo (ISO 42P3)"
  },
  {
    isoCode: '22T1',
    type: "20'TK",
    display: "20'TK",
    tradeShorthand: "20'TK",
    nominalCbm: 24,
    usableCbmMin: 21,
    usableCbmMax: 26,
    tareKg: 3700,
    maxPayloadKg: 26000,
    maxGrossKg: 30480,
    teu: 1,
    description: "20' ISO Tank Container (21,000–26,000 L)"
  },
  {
    isoCode: '42T1',
    type: "40'TK",
    display: "40'TK",
    tradeShorthand: "40'TK",
    nominalCbm: 48,
    usableCbmMin: 42,
    usableCbmMax: 48,
    tareKg: 5200,
    maxPayloadKg: 28800,
    maxGrossKg: 34000,
    teu: 2,
    description: "40' Bulk ISO Liquid / Gas Tank (ISO 42T1)"
  }
];

// Round 11c fix 3 (L3): tare / payload / gross are read from the one ISO table the VGM uses (lib/vgmCalc),
// so the equipment list, the DG screen and the VGM calculation always agree.
export const EQUIPMENT_MASTER: EquipmentSpec[] = RAW_EQUIPMENT_MASTER.map(spec => {
  const iso = ISO_LIMITS[spec.isoCode];
  return iso ? { ...spec, tareKg: iso.tareKg, maxPayloadKg: iso.maxPayloadKg, maxGrossKg: iso.maxGrossKg } : spec;
});

const ALIAS_MAP: Record<string, EquipmentType> = {
  "20'GP": "20'GP",
  "20'DV": "20'GP",
  "20'": "20'GP",
  "20GP": "20'GP",
  "20DV": "20'GP",
  "22G1": "20'GP",
  "22G0": "20'GP",
  "40'GP": "40'GP",
  "40'DV": "40'GP",
  "40'": "40'GP",
  "40GP": "40'GP",
  "40DV": "40'GP",
  "42G1": "40'GP",
  "42G0": "40'GP",
  "40'HC": "40'HC",
  "40HC": "40'HC",
  "40'HQ": "40'HC",
  "40HQ": "40'HC",
  "45G1": "40'HC",
  "45G0": "40'HC",
  "45'HC": "45'HC",
  "45HC": "45'HC",
  "L5G1": "45'HC",
  "20'RF": "20'RF",
  "20RF": "20'RF",
  "22R1": "20'RF",
  "40'RF": "40'RF",
  "40RF": "40'RF",
  "40'HC RF": "40'RF",
  "45R1": "40'RF",
  "20'OT": "20'OT",
  "20OT": "20'OT",
  "22U1": "20'OT",
  "40'OT": "40'OT",
  "40OT": "40'OT",
  "42U1": "40'OT",
  "20'FR": "20'FR",
  "20FR": "20'FR",
  "22P1": "20'FR",
  "40'FR": "40'FR",
  "40FR": "40'FR",
  "42P1": "40'FR",
  "42P3": "40'FR",
  "20'TK": "20'TK",
  "20TK": "20'TK",
  "22T1": "20'TK",
  "40'TK": "40'TK",
  "40TK": "40'TK",
  "42T1": "40'TK",
};

/**
 * Normalizes trade shorthand (20'DV, 20', 40', 45G1, etc.) to canonical EquipmentType
 */
export function normalizeEquipmentType(raw?: string): EquipmentType {
  if (!raw) return "40'HC";
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (ALIAS_MAP[cleaned]) return ALIAS_MAP[cleaned];
  if (cleaned.includes('45') && cleaned.includes('HC')) return "45'HC";
  if (cleaned.includes('40') && cleaned.includes('RF')) return "40'RF";
  if (cleaned.includes('20') && cleaned.includes('RF')) return "20'RF";
  if (cleaned.includes('40') && cleaned.includes('OT')) return "40'OT";
  if (cleaned.includes('20') && cleaned.includes('OT')) return "20'OT";
  if (cleaned.includes('40') && cleaned.includes('FR')) return "40'FR";
  if (cleaned.includes('20') && cleaned.includes('FR')) return "20'FR";
  if (cleaned.includes('20') && (cleaned.includes('TK') || cleaned.includes('TANK'))) return "20'TK";
  if (cleaned.includes('40') && (cleaned.includes('TK') || cleaned.includes('TANK'))) return "40'TK";
  if (cleaned.includes('40') && (cleaned.includes('HC') || cleaned.includes('HQ') || cleaned.includes('HIGH'))) return "40'HC";
  if (cleaned.includes('40')) return "40'GP";
  if (cleaned.includes('20')) return "20'GP";
  return "40'HC";
}

/**
 * Looks up official ISO Equipment specification by type, shorthand, or ISO code
 */
export function getEquipmentSpec(typeOrIsoOrShorthand?: string): EquipmentSpec {
  if (!typeOrIsoOrShorthand) return EQUIPMENT_MASTER[2]; // 40'HC default
  const upper = typeOrIsoOrShorthand.trim().toUpperCase();
  const byIso = EQUIPMENT_MASTER.find(e => e.isoCode === upper);
  if (byIso) return byIso;
  const norm = normalizeEquipmentType(typeOrIsoOrShorthand);
  return EQUIPMENT_MASTER.find(e => e.type === norm) || EQUIPMENT_MASTER[2];
}

/**
 * Formats container count summary by size (e.g. "01X20'", "02X20' + 01X40'")
 */
export function formatContainerSummaryBySize(
  containers: Array<{ equipmentType?: string; sizeType?: string; containerType?: string; isoSizeType?: string }>
): string {
  if (!containers || containers.length === 0) return "01X20'";
  const counts: Record<string, number> = {};
  containers.forEach(c => {
    const spec = getEquipmentSpec(c.equipmentType || c.sizeType || c.containerType || c.isoSizeType);
    const key = spec.tradeShorthand;
    counts[key] = (counts[key] || 0) + 1;
  });

  return Object.entries(counts)
    .map(([label, qty]) => `${String(qty).padStart(2, '0')}X${label}`)
    .join(' + ');
}

/**
 * Formats industry standard HBL number: [PREFIX][POL3][FPOD3][YY][SERIAL]
 * Example: SFXMUNJEA260100
 */
export function generateIndustryHblNumber(params: {
  prefix?: string;
  polCode?: string;
  fpodCode?: string;
  yearTwoDigit?: string;
  serial: number | string;
  serialWidth?: number;
  mode?: 'INDUSTRY' | 'SIMPLE';
}): string {
  const cleanPrefix = (params.prefix || 'DOC').replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 4) || 'DOC';
  const yr = (params.yearTwoDigit || String(new Date().getFullYear()).slice(-2)).slice(-2);
  const width = params.serialWidth || 4;
  const seqStr = String(params.serial).padStart(width, '0');

  if (params.mode === 'SIMPLE') {
    return `${cleanPrefix}-HBL-${yr}${seqStr}-01`;
  }

  // Extract 3-letter port codes from UN/LOCODE (INMUN -> MUN, AEJEA -> JEA)
  const extract3 = (code?: string, fallback = 'MUN') => {
    const clean = (code || '').replace(/[^A-Z]/gi, '').toUpperCase();
    if (clean.length === 5) return clean.slice(2, 5);
    if (clean.length >= 3) return clean.slice(0, 3);
    return fallback;
  };

  const pol3 = extract3(params.polCode, 'MUN');
  const fpod3 = extract3(params.fpodCode, 'JEA');

  return `${cleanPrefix}${pol3}${fpod3}${yr}${seqStr}`;
}

/**
 * Fix 11 C5: the ONE TEU count of a container size, used by every screen, report, print and the portal:
 * 20' = 1, 40' = 2, 45' = 2. An unknown or blank size = 0 (the screens say "Size unknown"; a size is never guessed).
 * Codes read: "20'GP", "40'HC", "45'HC", "20RF", ISO size codes ("22G1", "45G1", "L5G1").
 */
export function teuOfEquipment(equipmentCode?: string | null): number {
  const t = String(equipmentCode ?? '').trim().toUpperCase().replace(/\s+/g, '');
  if (!t) return 0;
  if (/^45/.test(t) || /^L\d/.test(t)) return 2;
  if (/^40/.test(t) || /^4\d[A-Z]/.test(t)) return 2;
  if (/^20/.test(t) || /^2\d[A-Z]/.test(t)) return 1;
  return 0;
}

/** Fix 11 C5: TEU of a job's boxes, and how many boxes have no readable size (they count 0). */
export function jobTeuInfo(job: { containers?: Array<{ equipmentType?: string; size?: string; containerType?: string }> } | null | undefined): { teu: number; unknownBoxes: number } {
  let teu = 0;
  let unknownBoxes = 0;
  for (const c of (job?.containers || [])) {
    const t = teuOfEquipment((c as any)?.equipmentType || (c as any)?.size || (c as any)?.containerType);
    if (t === 0) unknownBoxes += 1;
    teu += t;
  }
  return { teu, unknownBoxes };
}

export const jobTeu = (job: Parameters<typeof jobTeuInfo>[0]): number => jobTeuInfo(job).teu;

/** "Size unknown" text for a TEU figure that left boxes out ('' when every box has a size). */
export function teuUnknownNote(unknownBoxes: number): string {
  return unknownBoxes > 0 ? `Size unknown: ${unknownBoxes} box${unknownBoxes === 1 ? '' : 'es'} not counted` : '';
}
