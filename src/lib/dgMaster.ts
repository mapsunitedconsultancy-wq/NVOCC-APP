import { UnReferenceItem } from '../types/v4Types';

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
    packingGroup: 'III',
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
    packingGroup: 'II',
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

export function checkDgSegregation(unA: string, unB: string): {
  compatible: boolean;
  severity: 'INCOMPATIBLE' | 'CAUTION' | 'COMPATIBLE';
  message: string;
} {
  const a = getDgSubstanceSpec(unA);
  const b = getDgSubstanceSpec(unB);
  if (!a || !b) {
    return {
      compatible: false,
      severity: 'CAUTION',
      message: `Unable to auto-verify segregation for unknown UN (${unA} / ${unB}). Consult IMDG Code Table 7.2.4 manually.`,
    };
  }

  const acidA = /Acid/i.test(a.segregationGroup);
  const acidB = /Acid/i.test(b.segregationGroup);
  const alkaliA = /Alkali/i.test(a.segregationGroup);
  const alkaliB = /Alkali/i.test(b.segregationGroup);

  if ((acidA && alkaliB) || (alkaliA && acidB)) {
    return {
      compatible: false,
      severity: 'INCOMPATIBLE',
      message: `INCOMPATIBLE (IMDG Segregation Group 1 vs 18): ${a.unNumber} (${a.segregationGroup}) and ${b.unNumber} (${b.segregationGroup}) MUST NOT be co-loaded in the same CTU. Segregation 2 ("Separated from") required.`,
    };
  }

  const flamA = a.imdgClass.startsWith('3') || a.imdgClass.startsWith('2.1');
  const flamB = b.imdgClass.startsWith('3') || b.imdgClass.startsWith('2.1');
  const corrA = a.imdgClass.startsWith('8');
  const corrB = b.imdgClass.startsWith('8');

  if ((flamA && acidB) || (flamB && acidA)) {
    return {
      compatible: false,
      severity: 'INCOMPATIBLE',
      message: `INCOMPATIBLE (IMDG 7.2.4 Table 1): Flammable (${flamA ? a.unNumber : b.unNumber}) and Corrosive Acid (${acidA ? a.unNumber : b.unNumber}) MUST NOT share a container. Risk of exothermic reaction & fire.`,
    };
  }

  if ((flamA && corrB) || (flamB && corrA)) {
    return {
      compatible: false,
      severity: 'CAUTION',
      message: `CAUTION (IMDG Table 7.2.4): Flammable Class ${flamA ? a.imdgClass : b.imdgClass} and Corrosive Class 8 require Segregation Code 1 ("Away from") or separate CTU depending on subsidiary hazards.`,
    };
  }

  return {
    compatible: true,
    severity: 'COMPATIBLE',
    message: `COMPATIBLE (per IMDG 7.2.4 general stowage): ${a.unNumber} (Class ${a.imdgClass}) and ${b.unNumber} (Class ${b.imdgClass}) have no Table 7.2.4 conflict.`,
  };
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
