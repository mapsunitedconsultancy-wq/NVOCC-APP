import { UnReferenceItem } from '../types/v4Types';
import { UN_DATABASE_LOOKUP } from './v4DemoData';

/**
 * Round 10: more UN numbers for the DG screens, so the list is not limited to the 8 sample entries.
 * Only substances that have ONE fixed packing group are listed here, so a wrong group is never filled in for you.
 * Any other UN number (for example gases, batteries or n.o.s. entries) can be typed in the DGD Builder
 * together with its class and packing group - the form accepts any UNxxxx number.
 * Always check the IMDG Code before lodging a declaration.
 */
const EXTRA_UN_NUMBERS: UnReferenceItem[] = [
  { unNumber: 'UN1090', properShippingName: 'ACETONE', imdgClass: '3', packingGroup: 'II', marinePollutant: false, segregationGroup: 'See IMDG Code', ems: 'See IMDG Code' },
  { unNumber: 'UN1114', properShippingName: 'BENZENE', imdgClass: '3', packingGroup: 'II', marinePollutant: false, segregationGroup: 'See IMDG Code', ems: 'See IMDG Code' },
  { unNumber: 'UN1170', properShippingName: 'ETHANOL (ETHYL ALCOHOL) or ETHANOL SOLUTION', imdgClass: '3', packingGroup: 'II', marinePollutant: false, segregationGroup: 'See IMDG Code', ems: 'See IMDG Code' },
  { unNumber: 'UN1202', properShippingName: 'DIESEL FUEL', imdgClass: '3', packingGroup: 'III', marinePollutant: false, segregationGroup: 'See IMDG Code', ems: 'See IMDG Code' },
  { unNumber: 'UN1203', properShippingName: 'GASOLINE (PETROL)', imdgClass: '3', packingGroup: 'II', marinePollutant: false, segregationGroup: 'See IMDG Code', ems: 'See IMDG Code' },
  { unNumber: 'UN1219', properShippingName: 'ISOPROPANOL (ISOPROPYL ALCOHOL)', imdgClass: '3', packingGroup: 'II', marinePollutant: false, segregationGroup: 'See IMDG Code', ems: 'See IMDG Code' },
  { unNumber: 'UN1223', properShippingName: 'KEROSENE', imdgClass: '3', packingGroup: 'III', marinePollutant: false, segregationGroup: 'See IMDG Code', ems: 'See IMDG Code' },
  { unNumber: 'UN1294', properShippingName: 'TOLUENE', imdgClass: '3', packingGroup: 'II', marinePollutant: false, segregationGroup: 'See IMDG Code', ems: 'See IMDG Code' },
  { unNumber: 'UN1350', properShippingName: 'SULPHUR', imdgClass: '4.1', packingGroup: 'III', marinePollutant: false, segregationGroup: 'See IMDG Code', ems: 'See IMDG Code' },
  { unNumber: 'UN1428', properShippingName: 'SODIUM', imdgClass: '4.3', packingGroup: 'I', marinePollutant: false, segregationGroup: 'See IMDG Code', ems: 'See IMDG Code' },
  { unNumber: 'UN1454', properShippingName: 'CALCIUM NITRATE', imdgClass: '5.1', packingGroup: 'III', marinePollutant: false, segregationGroup: 'See IMDG Code', ems: 'See IMDG Code' },
  { unNumber: 'UN1486', properShippingName: 'POTASSIUM NITRATE', imdgClass: '5.1', packingGroup: 'III', marinePollutant: false, segregationGroup: 'See IMDG Code', ems: 'See IMDG Code' },
  { unNumber: 'UN1495', properShippingName: 'SODIUM CHLORATE', imdgClass: '5.1', packingGroup: 'II', marinePollutant: false, segregationGroup: 'See IMDG Code', ems: 'See IMDG Code' },
  { unNumber: 'UN1498', properShippingName: 'SODIUM NITRATE', imdgClass: '5.1', packingGroup: 'III', marinePollutant: false, segregationGroup: 'See IMDG Code', ems: 'See IMDG Code' },
  { unNumber: 'UN1942', properShippingName: 'AMMONIUM NITRATE', imdgClass: '5.1', packingGroup: 'III', marinePollutant: false, segregationGroup: 'See IMDG Code', ems: 'See IMDG Code' },
  { unNumber: 'UN2067', properShippingName: 'AMMONIUM NITRATE BASED FERTILIZER', imdgClass: '5.1', packingGroup: 'III', marinePollutant: false, segregationGroup: 'See IMDG Code', ems: 'See IMDG Code' },
  { unNumber: 'UN2014', properShippingName: 'HYDROGEN PEROXIDE, AQUEOUS SOLUTION', imdgClass: '5.1', subsidiaryRisk: '8', packingGroup: 'II', marinePollutant: false, segregationGroup: 'See IMDG Code', ems: 'See IMDG Code' },
  { unNumber: 'UN1805', properShippingName: 'PHOSPHORIC ACID SOLUTION', imdgClass: '8', packingGroup: 'III', marinePollutant: false, segregationGroup: 'See IMDG Code', ems: 'See IMDG Code' },
  { unNumber: 'UN1814', properShippingName: 'POTASSIUM HYDROXIDE SOLUTION', imdgClass: '8', packingGroup: 'II', marinePollutant: false, segregationGroup: 'See IMDG Code', ems: 'See IMDG Code' },
  { unNumber: 'UN1823', properShippingName: 'SODIUM HYDROXIDE, SOLID', imdgClass: '8', packingGroup: 'II', marinePollutant: false, segregationGroup: 'See IMDG Code', ems: 'See IMDG Code' },
  { unNumber: 'UN1824', properShippingName: 'SODIUM HYDROXIDE SOLUTION', imdgClass: '8', packingGroup: 'II', marinePollutant: false, segregationGroup: 'See IMDG Code', ems: 'See IMDG Code' },
  { unNumber: 'UN1830', properShippingName: 'SULPHURIC ACID', imdgClass: '8', packingGroup: 'II', marinePollutant: false, segregationGroup: 'See IMDG Code', ems: 'See IMDG Code' },
  { unNumber: 'UN2031', properShippingName: 'NITRIC ACID (other than red fuming)', imdgClass: '8', packingGroup: 'II', marinePollutant: false, segregationGroup: 'See IMDG Code', ems: 'See IMDG Code' },
  { unNumber: 'UN2209', properShippingName: 'FORMALDEHYDE SOLUTION', imdgClass: '8', packingGroup: 'III', marinePollutant: false, segregationGroup: 'See IMDG Code', ems: 'See IMDG Code' },
  { unNumber: 'UN2672', properShippingName: 'AMMONIA SOLUTION', imdgClass: '8', packingGroup: 'III', marinePollutant: false, segregationGroup: 'See IMDG Code', ems: 'See IMDG Code' },
  { unNumber: 'UN2796', properShippingName: 'BATTERY FLUID, ACID', imdgClass: '8', packingGroup: 'II', marinePollutant: false, segregationGroup: 'See IMDG Code', ems: 'See IMDG Code' },
  { unNumber: 'UN2211', properShippingName: 'POLYMERIC BEADS, EXPANDABLE', imdgClass: '9', packingGroup: 'III', marinePollutant: false, segregationGroup: 'See IMDG Code', ems: 'See IMDG Code' },
  { unNumber: 'UN3077', properShippingName: 'ENVIRONMENTALLY HAZARDOUS SUBSTANCE, SOLID, N.O.S.', imdgClass: '9', packingGroup: 'III', marinePollutant: true, segregationGroup: 'See IMDG Code', ems: 'See IMDG Code' },
  { unNumber: 'UN3082', properShippingName: 'ENVIRONMENTALLY HAZARDOUS SUBSTANCE, LIQUID, N.O.S.', imdgClass: '9', packingGroup: 'III', marinePollutant: true, segregationGroup: 'See IMDG Code', ems: 'See IMDG Code' },
];

const seen = new Set(UN_DATABASE_LOOKUP.map(u => u.unNumber.toUpperCase()));

/** The original sample entries plus the extra common UN numbers, one row per UN number, sorted. */
export const UN_CATALOG: UnReferenceItem[] = [
  ...UN_DATABASE_LOOKUP,
  ...EXTRA_UN_NUMBERS.filter(u => !seen.has(u.unNumber.toUpperCase())),
].sort((a, b) => a.unNumber.localeCompare(b.unNumber));

/** True for text such as "UN1993", "un 1993" or "1993": a UN number that can be typed straight into the DGD Builder. */
export function parseTypedUnNumber(text: string): string | null {
  const m = /^\s*(?:UN)?\s*(\d{4})\s*$/i.exec(text || '');
  return m ? `UN${m[1]}` : null;
}
