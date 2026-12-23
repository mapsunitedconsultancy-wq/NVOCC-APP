import { UnReferenceItem } from '../types/v4Types';
import { UN_CATALOG } from '../data/unCatalog';

/**
 * Canonical IMDG Code Substance Catalog & Segregation Matrix (Group 5d / DG2 / DG7)
 * Default IMDG Amendment: 42-24
 */

export interface DgSubstanceSpec extends UnReferenceItem {
  physicalState: 'SOLID' | 'LIQUID' | 'GAS';
  flashPoint: string;
  isFlammable: boolean;
  specialHandlingNote: string;
}

export const DG_SUBSTANCES: Record<string, DgSubstanceSpec> = {
  UN1230: {
    unNumber: 'UN1230',
    properShippingName: 'METHANOL',
    imdgClass: '3',
    subsidiaryRisk: '6.1',
    packingGroup: 'II',
    physicalState: 'LIQUID',
    flashPoint: '11°C c.c.',
    isFlammable: true,
    marinePollutant: false,
    segregationGroup: 'None',
    ems: 'F-E, S-D',
    specialHandlingNote: 'Flammable & toxic liquid. Keep cool, ventilated, and away from heat, sparks, and sources of ignition.',
  },
  UN1263: {
    unNumber: 'UN1263',
    properShippingName: 'PAINT (flammable liquid)',
    imdgClass: '3',
    // Fix 9 C7: PG I, II or III by flash point and viscosity, picked by the user
    packingGroup: '',
    packingGroupOptions: ['I', 'II', 'III'],
    packingGroupNote: 'PG I, II or III by flash point and viscosity',
    physicalState: 'LIQUID',
    flashPoint: '23°C c.c.',
    isFlammable: true,
    marinePollutant: false,
    segregationGroup: 'None',
    ems: 'F-E, S-E',
    specialHandlingNote: 'Class 3 flammable liquid. Keep away from sources of ignition and Class 8 strong acids.',
  },
  UN1950: {
    unNumber: 'UN1950',
    properShippingName: 'AEROSOLS, flammable',
    imdgClass: '2.1',
    // Fix 9 C7: aerosols have no packing group
    packingGroup: '',
    physicalState: 'GAS',
    flashPoint: 'N/A (Pressurized Flammable Gas)',
    isFlammable: true,
    marinePollutant: false,
    segregationGroup: 'None',
    ems: 'F-D, S-U',
    specialHandlingNote: 'Pressurized flammable aerosol dispensers. Protect from sunlight (>50°C) and ignition sources.',
  },
  UN1789: {
    unNumber: 'UN1789',
    properShippingName: 'HYDROCHLORIC ACID',
    imdgClass: '8',
    packingGroup: 'II',
    physicalState: 'LIQUID',
    flashPoint: 'N/A (Non-flammable Corrosive Liquid)',
    isFlammable: false,
    marinePollutant: false,
    segregationGroup: '1 - Acids',
    ems: 'F-A, S-B',
    specialHandlingNote: 'Class 8 corrosive acid. Stow away from alkalis, cyanides, metals, and foodstuffs.',
  },
  UN1824: {
    unNumber: 'UN1824',
    properShippingName: 'SODIUM HYDROXIDE SOLUTION',
    imdgClass: '8',
    packingGroup: 'II',
    physicalState: 'LIQUID',
    flashPoint: 'N/A (Non-flammable Corrosive Alkali)',
    isFlammable: false,
    marinePollutant: false,
    segregationGroup: '18 - Alkalis (Incompatible with Acids)',
    ems: 'F-A, S-B',
    specialHandlingNote: 'Class 8 strong alkali. Must be segregated ("Separated from") IMDG Acids.',
  },
  UN1830: {
    unNumber: 'UN1830',
    properShippingName: 'SULPHURIC ACID with more than 51% acid',
    imdgClass: '8',
    packingGroup: 'II',
    physicalState: 'LIQUID',
    flashPoint: 'N/A (Non-flammable Oxidizing/Corrosive Acid)',
    isFlammable: false,
    marinePollutant: false,
    segregationGroup: '1 - Strong Acids',
    ems: 'F-A, S-B',
    specialHandlingNote: 'Strong corrosive acid. Exothermic hazard with water/alkalis/flammable liquids. Keep dry and segregated.',
  },
  UN3077: {
    unNumber: 'UN3077',
    properShippingName: 'ENVIRONMENTALLY HAZARDOUS SUBSTANCE, SOLID, N.O.S.',
    imdgClass: '9',
    packingGroup: 'III',
    physicalState: 'SOLID',
    flashPoint: 'N/A (Solid — Class 9)',
    isFlammable: false,
    marinePollutant: true,
    segregationGroup: 'None',
    ems: 'F-A, S-F',
    specialHandlingNote: 'Class 9 Solid — Marine Pollutant (P). No flash point / non-flammable handling; segregate from foodstuffs per IMDG 7.2.',
  },
  UN1134: {
    unNumber: 'UN1134',
    properShippingName: 'CHLOROBENZENE',
    imdgClass: '3',
    packingGroup: 'III',
    physicalState: 'LIQUID',
    flashPoint: '28°C c.c.',
    isFlammable: true,
    marinePollutant: true,
    segregationGroup: 'None',
    ems: 'F-E, S-D',
    specialHandlingNote: 'Flammable liquid & Marine Pollutant (P). Keep away from heat and sources of ignition.',
  },
};

export function getDgSubstanceSpec(unNumber?: string): DgSubstanceSpec | undefined {
  const key = (unNumber || '').trim().toUpperCase();
  return DG_SUBSTANCES[key];
}

export function resolveDgFlashPoint(unNumber?: string, explicitFlashPoint?: string, imdgClass?: string): string {
  const spec = getDgSubstanceSpec(unNumber);
  if (spec) {
    if (spec.physicalState === 'SOLID' || !spec.isFlammable) {
      // Never leak a flammable liquid flash point (like 11°C) onto a non-flammable solid like UN3077
      if (!explicitFlashPoint || /11°C|23°C/i.test(explicitFlashPoint) || /^n\/a/i.test(explicitFlashPoint)) {
        return spec.flashPoint;
      }
    }
    if (explicitFlashPoint && explicitFlashPoint.trim()) return explicitFlashPoint.trim();
    return spec.flashPoint;
  }
  if (explicitFlashPoint && explicitFlashPoint.trim()) return explicitFlashPoint.trim();
  const baseClass = (imdgClass || '').trim().split(/[\s(]/)[0];
  return ['3', '4.1', '4.2', '4.3'].includes(baseClass) ? 'Flash Point Required' : 'N/A';
}

export function resolveDgHandlingNote(unNumber?: string, imdgClass?: string, marinePollutant?: boolean): string {
  const spec = getDgSubstanceSpec(unNumber);
  if (spec) return spec.specialHandlingNote;
  const baseClass = (imdgClass || '').trim().split(/[\s(]/)[0];
  if (baseClass === '9') {
    return `${marinePollutant ? 'Marine Pollutant (P). ' : ''}Class 9 miscellaneous hazardous substance — segregate from foodstuffs and follow IMDG Chapter 7 stowage.`;
  }
  if (baseClass === '8') {
    return 'Class 8 corrosive substance. Segregate acids from alkalis and flammable liquids per IMDG Table 7.2.4.';
  }
  return 'Handle per IMDG Code Chapter 7.2 stowage & segregation; keep clear of heat/ignition where applicable.';
}

/**
 * Round 11c fix 3 (L3): the segregation checker accepts ANY UN number in the database, not only the handful with a
 * full substance record. A number found only in the UN catalogue is read from there (its acid / alkali nature is
 * taken from the proper shipping name); a number in neither is the only case reported as unknown.
 */
export function resolveSegregationSpec(unNumber?: string): DgSubstanceSpec | undefined {
  const full = getDgSubstanceSpec(unNumber);
  if (full) return full;
  const key = (unNumber || '').trim().toUpperCase().replace(/^UN\s*/, 'UN');
  const hit = UN_CATALOG.find(u => u.unNumber.toUpperCase() === key);
  if (!hit) return undefined;
  const psn = hit.properShippingName || '';
  const group = /ACID/i.test(psn) && !/ACETIC ANHYDRIDE/i.test(psn)
    ? '1 - Acids'
    : /HYDROXIDE|ALKALI|AMMONIA SOLUTION/i.test(psn) ? '18 - Alkalis' : (hit.segregationGroup || 'None');
  return {
    ...hit,
    segregationGroup: group,
    physicalState: 'LIQUID',
    flashPoint: '',
    isFlammable: hit.imdgClass.startsWith('3') || hit.imdgClass.startsWith('2.1'),
    specialHandlingNote: '',
  };
}

/** Fix 9 C7: the segregation groups of IMDG 3.1.4 (labels for the DGD builder select). */
export const IMDG_SEGREGATION_GROUPS: string[] = [
  '1 - Acids',
  '2 - Ammonium compounds',
  '3 - Bromates',
  '4 - Chlorates',
  '5 - Chlorites',
  '6 - Cyanides',
  '7 - Heavy metals and their salts',
  '8 - Hypochlorites',
  '9 - Lead and its compounds',
  '10 - Liquid halogenated hydrocarbons',
  '11 - Mercury and mercury compounds',
  '12 - Nitrites and their mixtures',
  '13 - Perchlorates',
  '14 - Permanganates',
  '15 - Powdered metals',
  '16 - Peroxides',
  '17 - Azides',
  '18 - Alkalis',
];

/** Fix 9 C7: the reference data is a help, not an authority. Shown on the DG page. */
export const DG_REFERENCE_NOTE = 'Reference list for help only. Check every entry with a DG specialist.';

/** Fix 9 C7: control and emergency temperatures apply to division 4.1 (self-reactive) and 5.2 only. */
export function needsControlTemperature(imdgClass?: string): boolean {
  const base = String(imdgClass || '').trim().split(/[\s(]/)[0];
  return base === '4.1' || base === '5.2';
}

const classBase = (c?: string) => String(c || '').trim().split(/[\s(]/)[0];
const isAcidGroup = (g?: string) => /acid/i.test(String(g || '')) || /^1\s*-/.test(String(g || '').trim());
const isAlkaliGroup = (g?: string) => /alkali/i.test(String(g || '')) || /^18\s*-/.test(String(g || '').trim());

type SegLine = { unNumber?: string; imdgClass?: string; segregationGroup?: string };

/** A line's segregation facts: the typed class / group first, the reference list for what was not typed. */
function segSpecOf(line: SegLine): { unNumber: string; imdgClass: string; segregationGroup: string } | undefined {
  const ref = resolveSegregationSpec(line.unNumber);
  const imdgClass = String(line.imdgClass || ref?.imdgClass || '').trim();
  if (!imdgClass) return undefined;
  const typedGroup = String(line.segregationGroup || '').trim();
  const segregationGroup = typedGroup && typedGroup !== 'None' ? typedGroup : (ref?.segregationGroup || 'None');
  return { unNumber: String(line.unNumber || ref?.unNumber || '').toUpperCase(), imdgClass, segregationGroup };
}

/**
 * Fix 9 C7: compares two DG lines against the reference rules. The result is a prompt to check, never a verdict:
 * every message ends "Confirm with a DG specialist."
 */
export function compareDgSegregation(lineA: SegLine, lineB: SegLine): {
  compatible: boolean;
  severity: 'INCOMPATIBLE' | 'CAUTION' | 'COMPATIBLE';
  message: string;
} {
  const a = segSpecOf(lineA);
  const b = segSpecOf(lineB);
  const nameOf = (l: SegLine, s?: { unNumber: string; imdgClass: string }) => s ? `class ${s.imdgClass}${s.unNumber ? ` (${s.unNumber})` : ''}` : String(l.unNumber || 'this line');
  if (!a || !b) {
    return {
      compatible: false,
      severity: 'CAUTION',
      message: `Check: ${nameOf(lineA, a)} and ${nameOf(lineB, b)}: not enough reference data to compare. Check them in the segregation table. Confirm with a DG specialist.`,
    };
  }
  const A = nameOf(lineA, a);
  const B = nameOf(lineB, b);
  if ((isAcidGroup(a.segregationGroup) && isAlkaliGroup(b.segregationGroup)) || (isAlkaliGroup(a.segregationGroup) && isAcidGroup(b.segregationGroup))) {
    return {
      compatible: false,
      severity: 'INCOMPATIBLE',
      message: `Check: ${A} and ${B} are listed 'separated from' in the segregation table (segregation groups ${a.segregationGroup} / ${b.segregationGroup}). Confirm with a DG specialist.`,
    };
  }
  const flam = (s: typeof a) => classBase(s.imdgClass).startsWith('3') || classBase(s.imdgClass) === '2.1';
  const corr = (s: typeof a) => classBase(s.imdgClass) === '8';
  if ((flam(a) && isAcidGroup(b.segregationGroup)) || (flam(b) && isAcidGroup(a.segregationGroup))) {
    return {
      compatible: false,
      severity: 'INCOMPATIBLE',
      message: `Check: ${A} and ${B} are listed 'separated from' in the segregation table (flammable and acid). Confirm with a DG specialist.`,
    };
  }
  if ((flam(a) && corr(b)) || (flam(b) && corr(a))) {
    return {
      compatible: false,
      severity: 'CAUTION',
      message: `Check: ${A} and ${B} are listed 'away from' in the segregation table (flammable and corrosive). Confirm with a DG specialist.`,
    };
  }
  return {
    compatible: true,
    severity: 'COMPATIBLE',
    message: `Check: no entry for ${A} and ${B} in this reference list. Check the segregation table. Confirm with a DG specialist.`,
  };
}

export function checkDgSegregation(unA: string, unB: string): {
  compatible: boolean;
  severity: 'INCOMPATIBLE' | 'CAUTION' | 'COMPATIBLE';
  message: string;
} {
  return compareDgSegregation({ unNumber: unA }, { unNumber: unB });
}

/** Fix 9 C7: checks ALL the DG lines of one container together, every pair once. */
export function checkContainerSegregation(lines: SegLine[]): Array<{ a: string; b: string; severity: 'INCOMPATIBLE' | 'CAUTION' | 'COMPATIBLE'; message: string }> {
  const out: Array<{ a: string; b: string; severity: 'INCOMPATIBLE' | 'CAUTION' | 'COMPATIBLE'; message: string }> = [];
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const r = compareDgSegregation(lines[i], lines[j]);
      out.push({ a: String(lines[i].unNumber || ''), b: String(lines[j].unNumber || ''), severity: r.severity, message: r.message });
    }
  }
  return out;
}

/**
 * Group 5d (DG2): Ensure DGD never prints 'TBD' or '—' when linked job/HBL/MBL fields are missing.
 */
export function validateDgdRequiredFields(ctx: {
  shipperName?: string;
  consigneeName?: string;
  pol?: string;
  pod?: string;
  vesselName?: string;
  voyageNumber?: string;
  containerNumber?: string;
  sealNumber?: string;
  carrierName?: string;
}): string[] {
  const missing: string[] = [];
  const blank = (v?: string) => {
    const t = (v || '').trim();
    return !t || t === '—' || /TBD/i.test(t);
  };
  if (blank(ctx.shipperName)) missing.push('Shipper');
  if (blank(ctx.consigneeName)) missing.push('Consignee');
  if (blank(ctx.pol)) missing.push('Port of Loading (POL)');
  if (blank(ctx.pod)) missing.push('Port of Discharge (POD)');
  if (blank(ctx.vesselName) || blank(ctx.voyageNumber)) missing.push('Vessel & Voyage');
  if (blank(ctx.containerNumber)) missing.push('Container Number');
  if (blank(ctx.sealNumber)) missing.push('Container Seal Number');
  if (blank(ctx.carrierName)) missing.push('Carrier (MBL Shipping Line)');
  return missing;
}

/** Fixed IMO 5.4.1.6 Shipper's Declaration text (MAPS-IMDG-DG-DECLARATION-FORMAT Box 14). */
export const DGD_SHIPPER_DECLARATION_TEXT =
  'I hereby declare that the contents of this consignment are fully and accurately described above by the proper shipping name, and are classified, packaged, marked and labelled/placarded and are in all respects in proper condition for transport according to the applicable international and national governmental regulations.';

/** Fixed IMO 5.4.2 Container Packing Certificate text (MAPS-IMDG-DG-DECLARATION-FORMAT Box 15). */
export const DGD_CONTAINER_PACKING_CERT_TEXT =
  'I hereby declare that the goods described above have been packed/loaded into the container identified above in accordance with the applicable provisions: the container was clean, dry and fit for the goods; incompatible goods were not packed together; packages were inspected and only sound packages loaded; the goods are properly secured; the container and packages are properly marked, labelled and placarded; and a dangerous goods declaration was received for each consignment.';

/**
 * Field Guide 14c + 14g (Fix 8):
 * Append technical name in brackets for N.O.S. entries when given, and append MARINE POLLUTANT when true.
 */
export function formatProperShippingNameForDgd(
  psn: string,
  technicalName?: string,
  marinePollutant?: boolean
): string {
  let out = String(psn || '').trim();
  const tech = String(technicalName || '').trim();
  if (tech && !out.toUpperCase().includes(tech.toUpperCase())) {
    out = out ? `${out} (${tech})` : tech;
  }
  if (marinePollutant && out && !/MARINE POLLUTANT/i.test(out)) {
    out = `${out} — MARINE POLLUTANT`;
  }
  return out;
}

/** Field Guide 14f: Numeric closed-cup flash point when class or subsidiary risk is 3. */
export function formatFlashPointForDgd(raw?: string, imdgClass?: string, subsidiaryRisk?: string): string {
  const txt = String(raw || '').trim();
  const cls = String(imdgClass || '').trim().replace(/^Class\s+/i, '');
  const sub = String(subsidiaryRisk || '').trim();
  const needsFp = /^3\b/.test(cls) || /\(\s*3\s*\)/.test(cls) || /^3\b/.test(sub);
  if (!txt || /^n\/a/i.test(txt) || /not applicable|required/i.test(txt)) {
    return needsFp ? '' : '—';
  }
  const m = txt.match(/-?\d+(?:\.\d+)?/);
  if (m) return `${m[0]}°C`;
  return needsFp ? txt : '—';
}

/**
 * Field Guide Fix 2: Box 12 (Gross kg incl. tare) = Tare + ALL cargo in the box.
 * Must equal the container's verified VGM when one exists on file.
 */
export function validateDgdVgmMatch(params: {
  tareKg: number;
  allCargoKg: number;
  containerVgmKg?: number | null;
}): {
  grossInclTareKg: number;
  containerVgmKg: number | null;
  mismatch: boolean;
  message: string;
} {
  const tare = Math.max(0, Math.round(Number(params.tareKg || 0)));
  const cargo = Math.max(0, Math.round(Number(params.allCargoKg || 0)));
  const grossInclTareKg = tare + cargo;
  const vgm = params.containerVgmKg && params.containerVgmKg > 0 ? Math.round(params.containerVgmKg) : null;
  if (vgm === null) {
    return { grossInclTareKg, containerVgmKg: null, mismatch: false, message: '' };
  }
  const diff = Math.abs(grossInclTareKg - vgm);
  if (diff > 1) {
    return {
      grossInclTareKg,
      containerVgmKg: vgm,
      mismatch: true,
      message: `Box 12 Gross incl. tare (${grossInclTareKg.toLocaleString('en-IN')} kg = ${tare.toLocaleString('en-IN')} tare + ${cargo.toLocaleString('en-IN')} cargo) does not match container VGM (${vgm.toLocaleString('en-IN')} kg).`,
    };
  }
  return { grossInclTareKg, containerVgmKg: vgm, mismatch: false, message: '' };
}

/** R27: the full IMDG class list (used by the booking wizard, DG screen and quote), so no class is missing. */
export const IMDG_CLASS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'Class 1.1 — Explosives (mass explosion)', label: 'Class 1.1 — Explosives (mass explosion)' },
  { value: 'Class 1.2 — Explosives (projection)', label: 'Class 1.2 — Explosives (projection)' },
  { value: 'Class 1.3 — Explosives (fire / minor blast)', label: 'Class 1.3 — Explosives (fire / minor blast)' },
  { value: 'Class 1.4 — Explosives (no significant hazard)', label: 'Class 1.4 — Explosives (no significant hazard)' },
  { value: 'Class 1.5 — Very insensitive explosives', label: 'Class 1.5 — Very insensitive explosives' },
  { value: 'Class 1.6 — Extremely insensitive articles', label: 'Class 1.6 — Extremely insensitive articles' },
  { value: 'Class 2.1 — Flammable Gas', label: 'Class 2.1 — Flammable Gas' },
  { value: 'Class 2.2 — Non-flammable, Non-toxic Gas', label: 'Class 2.2 — Non-flammable, Non-toxic Gas' },
  { value: 'Class 2.3 — Toxic Gas', label: 'Class 2.3 — Toxic Gas' },
  { value: 'Class 3 — Flammable Liquid', label: 'Class 3 — Flammable Liquid' },
  { value: 'Class 4.1 — Flammable Solid', label: 'Class 4.1 — Flammable Solid' },
  { value: 'Class 4.2 — Spontaneously Combustible', label: 'Class 4.2 — Spontaneously Combustible' },
  { value: 'Class 4.3 — Dangerous When Wet', label: 'Class 4.3 — Dangerous When Wet' },
  { value: 'Class 5.1 — Oxidizer', label: 'Class 5.1 — Oxidizer' },
  { value: 'Class 5.2 — Organic Peroxide', label: 'Class 5.2 — Organic Peroxide' },
  { value: 'Class 6.1 — Toxic', label: 'Class 6.1 — Toxic' },
  { value: 'Class 6.2 — Infectious Substance', label: 'Class 6.2 — Infectious Substance' },
  { value: 'Class 7 — Radioactive', label: 'Class 7 — Radioactive' },
  { value: 'Class 8 — Corrosive', label: 'Class 8 — Corrosive' },
  { value: 'Class 9 — Misc Dangerous', label: 'Class 9 — Misc Dangerous' },
];

/** Fix 9 C2: "Class 2.1 — Flammable Gas" -> "2.1" (the class / division number only). */
export function imdgClassNumber(label: string): string {
  const m = /(?:Class\s*)?(\d(?:\.\d)?)/i.exec(String(label || ''));
  return m ? m[1] : String(label || '').trim();
}

/**
 * HS headings that are usually Dangerous Goods. Only a SUGGESTION: the booking is never ticked for the person.
 * Returns a short reason, or '' when the code is not on the list.
 */
const DG_HS_HINTS: Array<{ prefix: string; reason: string }> = [
  { prefix: '2710', reason: 'petroleum oils (usually Class 3)' },
  { prefix: '2711', reason: 'petroleum gases (Class 2.1)' },
  { prefix: '2901', reason: 'acyclic hydrocarbons (usually Class 3)' },
  { prefix: '2902', reason: 'cyclic hydrocarbons (usually Class 3)' },
  { prefix: '2905', reason: 'acyclic alcohols (often Class 3)' },
  { prefix: '2909', reason: 'ethers (often Class 3)' },
  { prefix: '2914', reason: 'ketones (often Class 3)' },
  { prefix: '2915', reason: 'acetates / acids (often Class 3 or 8)' },
  { prefix: '2801', reason: 'halogens (Class 2.3 / 8)' },
  { prefix: '2804', reason: 'hydrogen and gases (Class 2)' },
  { prefix: '2807', reason: 'sulphuric acid (Class 8)' },
  { prefix: '2808', reason: 'nitric acid (Class 8)' },
  { prefix: '2815', reason: 'caustic soda / potash (Class 8)' },
  { prefix: '2836', reason: 'carbonates / peroxides (may be DG)' },
  { prefix: '3208', reason: 'paints and varnishes (often Class 3)' },
  { prefix: '3209', reason: 'paints and varnishes (often Class 3)' },
  { prefix: '3210', reason: 'paints and varnishes (often Class 3)' },
  { prefix: '3303', reason: 'perfumes (often Class 3)' },
  { prefix: '3402', reason: 'surface-active agents (may be Class 8 / 9)' },
  { prefix: '3601', reason: 'propellent powders (Class 1)' },
  { prefix: '3602', reason: 'explosives (Class 1)' },
  { prefix: '3603', reason: 'fuses / detonators (Class 1)' },
  { prefix: '3604', reason: 'fireworks (Class 1)' },
  { prefix: '3605', reason: 'matches (Class 4.1)' },
  { prefix: '3606', reason: 'lighters / ferro-cerium (Class 4.1 / 2.1)' },
  { prefix: '3808', reason: 'pesticides (Class 6.1 / 9)' },
  { prefix: '3811', reason: 'fuel additives (often Class 3 / 9)' },
  { prefix: '3824', reason: 'chemical products (may be DG)' },
  { prefix: '8507', reason: 'lithium batteries (Class 9)' },
  { prefix: '8506', reason: 'lithium cells (Class 9)' },
  { prefix: '2850', reason: 'hydrides (may be DG)' },
  { prefix: '3002', reason: 'vaccines / cultures (may be Class 6.2)' },
];

export function suggestDgForHs(hs?: string): string {
  const digits = String(hs || '').replace(/\D/g, '');
  if (digits.length < 4) return '';
  const hit = DG_HS_HINTS.find(h => digits.startsWith(h.prefix));
  return hit ? `HS ${digits} (${hit.reason}) is usually Dangerous Goods.` : '';
}
