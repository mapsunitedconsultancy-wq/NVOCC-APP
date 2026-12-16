/**
 * Round 11 fix 1 (Part B 1, 2, 14): VGM arithmetic and container limits.
 *
 *  - VGM = cargo gross + dunnage + tare, exactly. A stored total is never trusted over the
 *    components (that is how "14,800 + 3,950" came out as 18,700 on the print).
 *  - Limits (tare / max payload / max gross) come from the container's own record when it carries
 *    them, otherwise from the ISO type table below.
 *  - Headroom = max gross - VGM.
 */

export interface IsoLimits {
  isoCode: string;
  tareKg: number;
  maxPayloadKg: number;
  maxGrossKg: number;
}

/** Tare / max payload / max gross per ISO type (kg). */
export const ISO_LIMITS: Record<string, IsoLimits> = {
  '22G1': { isoCode: '22G1', tareKg: 2200, maxPayloadKg: 28180, maxGrossKg: 30480 },
  '42G1': { isoCode: '42G1', tareKg: 3750, maxPayloadKg: 26730, maxGrossKg: 30480 },
  '45G1': { isoCode: '45G1', tareKg: 3950, maxPayloadKg: 28610, maxGrossKg: 32560 },
  '22R1': { isoCode: '22R1', tareKg: 3050, maxPayloadKg: 27430, maxGrossKg: 30480 },
  '45R1': { isoCode: '45R1', tareKg: 4880, maxPayloadKg: 27680, maxGrossKg: 32560 },
  '42P3': { isoCode: '42P3', tareKg: 5700, maxPayloadKg: 39300, maxGrossKg: 45000 },
  '22U1': { isoCode: '22U1', tareKg: 2400, maxPayloadKg: 28080, maxGrossKg: 30480 },
  // Round 11c fix 3: the same values the equipment list shows, so the list and the calculation never disagree
  'L5G1': { isoCode: 'L5G1', tareKg: 4800, maxPayloadKg: 27700, maxGrossKg: 32500 },
  '42U1': { isoCode: '42U1', tareKg: 4300, maxPayloadKg: 26180, maxGrossKg: 30480 },
  '22P1': { isoCode: '22P1', tareKg: 2700, maxPayloadKg: 31000, maxGrossKg: 33700 },
  '22T1': { isoCode: '22T1', tareKg: 3700, maxPayloadKg: 26780, maxGrossKg: 30480 },
  '42T1': { isoCode: '42T1', tareKg: 5200, maxPayloadKg: 28800, maxGrossKg: 34000 },
};

/** Trade shorthand / equipment type -> ISO code used by the table above. */
const TYPE_TO_ISO: Record<string, string> = {
  "20'GP": '22G1', "20'DV": '22G1', '20GP': '22G1', '20DV': '22G1', "20'": '22G1',
  "40'GP": '42G1', "40'DV": '42G1', '40GP': '42G1', '40DV': '42G1', "40'": '42G1',
  "40'HC": '45G1', '40HC': '45G1', "40'HQ": '45G1', '40HQ': '45G1',
  "45'HC": 'L5G1', '45HC': 'L5G1', "45'": 'L5G1',
  "40'OT": '42U1', '40OT': '42U1',
  "20'FR": '22P1', '20FR': '22P1',
  "20'TK": '22T1', '20TK': '22T1',
  "40'TK": '42T1', '40TK': '42T1',
  "20'RF": '22R1', '20RF': '22R1',
  "40'RF": '45R1', '40RF': '45R1', "40'HC RF": '45R1', "40'HCRF": '45R1',
  "20'OT": '22U1', '20OT': '22U1',
  "40'FR": '42P3', '40FR': '42P3', '42P1': '42P3',
};

/** ISO type codes that share limits with a catalogued one (G0 = G1, etc.). */
const ISO_ALIAS: Record<string, string> = {
  '22G0': '22G1', '42G0': '42G1', '45G0': '45G1', '42P1': '42P3',
};

export function isoCodeFor(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = String(raw).trim().toUpperCase();
  if (ISO_LIMITS[cleaned]) return cleaned;
  if (ISO_ALIAS[cleaned]) return ISO_ALIAS[cleaned];
  if (TYPE_TO_ISO[cleaned]) return TYPE_TO_ISO[cleaned];
  const compact = cleaned.replace(/\s+/g, '');
  if (TYPE_TO_ISO[compact]) return TYPE_TO_ISO[compact];
  return undefined;
}

export interface ContainerLimitSource {
  /** ISO size/type code (45G1) or trade shorthand (40'HC). */
  isoCode?: string;
  equipmentType?: string;
  /** Values taken from the container's own record. They win when present (> 0). */
  tareKg?: number;
  maxPayloadKg?: number;
  maxGrossKg?: number;
}

export interface ResolvedLimits {
  isoCode?: string;
  tareKg: number;
  maxPayloadKg: number;
  maxGrossKg: number;
  /** 'record' when every figure came from the container record, 'iso-table' when none did, 'mixed' otherwise. */
  source: 'record' | 'iso-table' | 'mixed';
}

const pos = (n: unknown): number | undefined => {
  const v = Number(n);
  return Number.isFinite(v) && v > 0 ? v : undefined;
};

/** Container's own record values first, then the ISO table. Unknown types fall back to the 40'HC (45G1) row. */
export function resolveContainerLimits(src: ContainerLimitSource): ResolvedLimits {
  const iso = isoCodeFor(src.isoCode) || isoCodeFor(src.equipmentType) || '45G1';
  const table = ISO_LIMITS[iso];
  const tare = pos(src.tareKg);
  const payload = pos(src.maxPayloadKg);
  const gross = pos(src.maxGrossKg);
  const fromRecord = [tare, payload, gross].filter(v => v !== undefined).length;
  return {
    isoCode: iso,
    tareKg: tare ?? table.tareKg,
    maxPayloadKg: payload ?? table.maxPayloadKg,
    maxGrossKg: gross ?? table.maxGrossKg,
    source: fromRecord === 0 ? 'iso-table' : fromRecord === 3 ? 'record' : 'mixed',
  };
}

export interface VgmComponents {
  /** Cargo gross weight: product + its primary packaging. Legacy "packing" is folded in here. */
  cargoKg?: number;
  packingKg?: number;
  dunnageKg?: number;
  tareKg?: number;
}

const num = (n: unknown) => {
  const v = Number(n);
  return Number.isFinite(v) ? v : 0;
};

/** Cargo gross as shown on the certificate (cargo + any legacy packing figure). */
export function cargoGrossKg(c: VgmComponents): number {
  return num(c.cargoKg) + num(c.packingKg);
}

/** VGM = cargo gross + dunnage + tare. */
export function computeVgmKg(c: VgmComponents): number {
  return cargoGrossKg(c) + num(c.dunnageKg) + num(c.tareKg);
}

/** Headroom against the max gross mass (negative when exceeded). */
export function vgmHeadroomKg(maxGrossKg: number, vgmKg: number): number {
  return num(maxGrossKg) - num(vgmKg);
}

export interface VgmLine {
  label: string;
  kg: number;
}

/** The rows of Box 2 in order, dunnage always present (0 when none). */
export function vgmBreakdown(c: VgmComponents): { rows: VgmLine[]; totalKg: number } {
  const rows: VgmLine[] = [
    { label: 'Cargo Gross Weight', kg: cargoGrossKg(c) },
    { label: 'Dunnage, Lashing & Securing', kg: num(c.dunnageKg) },
    { label: 'Container Tare Weight', kg: num(c.tareKg) },
  ];
  return { rows, totalKg: rows.reduce((s, r) => s + r.kg, 0) };
}

export interface VgmLimitCheck {
  ok: boolean;
  exceeds: boolean;
  belowTare: boolean;
  headroomKg: number;
}

export function checkVgmAgainstLimits(vgmKg: number, tareKg: number, maxGrossKg: number): VgmLimitCheck {
  const exceeds = vgmKg > maxGrossKg;
  const belowTare = vgmKg <= tareKg;
  return { ok: !exceeds && !belowTare, exceeds, belowTare, headroomKg: vgmHeadroomKg(maxGrossKg, vgmKg) };
}

// ─────────────────────────────────────────────────────────────────────────────
// Round 11c (Part B5): which figure is the declared VGM.
//
//  - Method 1 (weighed): the weighbridge reading IS the VGM. It is never overwritten by the
//    cargo + dunnage + tare sum. When the two differ the user sees a warning, nothing is hidden.
//  - Method 2 (calculated): the VGM is the sum cargo gross + dunnage + tare.
// ─────────────────────────────────────────────────────────────────────────────

export interface VgmTotalInput extends VgmComponents {
  method: 'METHOD_1' | 'METHOD_2' | string;
  /** Weighed total (Method 1). Ignored for Method 2. */
  weighbridgeReadingKg?: number;
}

export interface VgmTotalResult {
  /** The figure that is declared as the VGM. */
  totalKg: number;
  /** cargo gross + dunnage + tare, always computed for comparison. */
  calculatedKg: number;
  /** Weighed minus calculated (0 for Method 2 or when there is nothing to compare). */
  differsByKg: number;
  /** True when a weighed Method 1 figure differs from the calculated sum by 1 kg or more. */
  differs: boolean;
  source: 'weighbridge' | 'calculated';
}

/** Differences smaller than this are rounding, not a real mismatch. */
export const VGM_DIFFERENCE_TOLERANCE_KG = 1;

export function resolveVgmTotal(input: VgmTotalInput): VgmTotalResult {
  const calculatedKg = computeVgmKg(input);
  const reading = Number(input.weighbridgeReadingKg);
  if (input.method === 'METHOD_1' && Number.isFinite(reading) && reading > 0) {
    // Nothing to compare against until a cargo figure has been entered.
    const comparable = cargoGrossKg(input) > 0;
    const differsByKg = comparable ? reading - calculatedKg : 0;
    return {
      totalKg: reading,
      calculatedKg,
      differsByKg,
      differs: comparable && Math.abs(differsByKg) >= VGM_DIFFERENCE_TOLERANCE_KG,
      source: 'weighbridge',
    };
  }
  return { totalKg: calculatedKg, calculatedKg, differsByKg: 0, differs: false, source: 'calculated' };
}

/** One-line wording shared by the form, the list and the certificate. */
export function vgmDifferenceNote(r: VgmTotalResult): string {
  if (!r.differs) return '';
  const diff = Math.abs(r.differsByKg).toLocaleString('en-IN');
  return `Weighed VGM ${r.differsByKg > 0 ? 'is higher than' : 'is lower than'} cargo + dunnage + tare (${r.calculatedKg.toLocaleString('en-IN')} KG) by ${diff} KG. Please re-check the weighbridge slip.`;
}
