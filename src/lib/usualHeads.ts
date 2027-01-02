/**
 * Fix 16 1.1: the usual NVOCC charge HEADS a company can add with one click (Settings > Charge Master). Heads only:
 * name, category, SAC, GST, LUT, direction, what it applies to. NO prices: the price of a head is the company's own and
 * lives in the Tariff. Pure: no React, no network.
 *
 * SAC: the ten heads of Fix 14 T5 (USUAL_CHARGES) keep their SAC. CAF gets the ocean-freight SAC that BAF already
 * uses. Every other head starts with NO SAC, so Settings shows the amber "SAC needed before invoicing" note until the
 * company (with its CA) fills it in. No SAC is guessed.
 */
import type { ChargeMasterItem } from '../types';
import { USUAL_CHARGES } from '../utils/invoiceUtils';

export type HeadDirection = NonNullable<ChargeMasterItem['direction']>;
export type HeadAppliesTo = NonNullable<ChargeMasterItem['appliesTo']>;
export const HEAD_DIRECTIONS: readonly HeadDirection[] = ['Export', 'Import', 'Both'];
export const HEAD_APPLIES_TO: readonly HeadAppliesTo[] = ['Freight', 'Origin local', 'Destination local', 'Documentation', 'Equipment', 'Penalty', 'Other'];

type Head = Omit<ChargeMasterItem, 'id'>;
type Cat = ChargeMasterItem['category'];

/** The direction a head is used on (an old head without one: Both). */
export const headDirection = (h: Partial<ChargeMasterItem> | null | undefined): HeadDirection =>
  h && (HEAD_DIRECTIONS as readonly string[]).includes(String(h.direction)) ? (h.direction as HeadDirection) : 'Both';
/** What a head applies to (an old head without one: Other). */
export const headAppliesTo = (h: Partial<ChargeMasterItem> | null | undefined): HeadAppliesTo =>
  h && (HEAD_APPLIES_TO as readonly string[]).includes(String(h.appliesTo)) ? (h.appliesTo as HeadAppliesTo) : 'Other';

/** what the ten Fix 14 heads are used for (they keep their own name, SAC and GST) */
const OLD_KIND: Record<string, [HeadDirection, HeadAppliesTo]> = {
  OFR: ['Both', 'Freight'], BAF: ['Both', 'Freight'], THC: ['Export', 'Origin local'], DOC: ['Both', 'Documentation'],
  DO: ['Import', 'Documentation'], VGM: ['Export', 'Origin local'], SEAL: ['Export', 'Equipment'], CFS: ['Both', 'Origin local'],
  DET: ['Both', 'Penalty'], TRP: ['Both', 'Other'],
};

/** [code, name, category, appliesTo, direction, basis?, sac?, gst, currency, lut, isCost?] */
type Row = [string, string, Cat, HeadAppliesTo, HeadDirection, ChargeMasterItem['defaultBasis'] | undefined, string, 0 | 5 | 12 | 18, string, boolean, boolean?];
const EXTRA: Row[] = [
  ['CAF', 'Currency Adjustment Factor (CAF)', 'Ocean Freight', 'Freight', 'Both', 'Per container (any)', '996521', 5, 'USD', true],
  ['OLC', 'Origin local charges', 'THC', 'Origin local', 'Export', 'Per container (any)', '', 18, 'INR', false],
  ['THC-I', 'THC (import)', 'THC', 'Destination local', 'Import', 'Per container (any)', '996711', 18, 'INR', false],
  ['LTHC', 'LTHC (landside terminal handling)', 'THC', 'Origin local', 'Both', 'Per container (any)', '', 18, 'INR', false],
  ['SWB', 'Seaway BL fee', 'Documentation', 'Documentation', 'Export', 'Per B/L', '', 18, 'INR', false],
  ['SWBO', 'Seaway BL outstation fee', 'Documentation', 'Documentation', 'Export', 'Per B/L', '', 18, 'INR', false],
  ['TLX', 'Telex release / BL surrender', 'Documentation', 'Documentation', 'Both', 'Per B/L', '', 18, 'INR', false],
  ['SWITCH', 'Switch BL', 'Documentation', 'Documentation', 'Export', 'Per B/L', '', 18, 'INR', false],
  ['COD', 'Change of destination', 'Documentation', 'Documentation', 'Export', 'Per B/L', '', 18, 'INR', false],
  ['BLAMD', 'BL amendment', 'Documentation', 'Documentation', 'Both', 'Per B/L', '', 18, 'INR', false],
  ['MHC', 'MHC (marine handling charge)', 'THC', 'Origin local', 'Both', 'Per container (any)', '', 18, 'INR', false],
  ['SURVEY', 'Additional survey', 'Misc', 'Equipment', 'Both', 'Per container (any)', '', 18, 'INR', false],
  ['WASH', 'Washing / cleaning', 'Misc', 'Equipment', 'Import', 'Per container (any)', '', 18, 'INR', false],
  ['REPAIR', 'Repair recovery', 'Misc', 'Equipment', 'Import', 'Per container (any)', '', 18, 'INR', false],
  ['CCV', 'Container condition verification', 'Misc', 'Equipment', 'Both', 'Per container (any)', '', 18, 'INR', false],
  ['TOLL', 'Toll', 'Transport', 'Other', 'Both', 'Per container (any)', '', 18, 'INR', false],
  ['HAZ', 'Haz (DG) surcharge', 'Ocean Freight', 'Freight', 'Both', 'Per container (any)', '', 18, 'USD', false],
  ['RFR', 'Reefer / plug-in', 'Misc', 'Equipment', 'Both', 'Per day', '', 18, 'INR', false],
  ['OOG', 'ODC / OOG surcharge', 'Ocean Freight', 'Freight', 'Both', 'Per container (any)', '', 18, 'USD', false],
  ['LBL', 'Late BL fee', 'Documentation', 'Penalty', 'Export', 'Per B/L', '', 18, 'INR', false],
  ['LDOC', 'Late document fee', 'Documentation', 'Penalty', 'Export', 'Per B/L', '', 18, 'INR', false],
  ['BKCXL', 'Booking cancellation', 'Misc', 'Penalty', 'Export', 'Per container (any)', '', 18, 'INR', false],
  ['VGMD', 'VGM discrepancy', 'VGM', 'Penalty', 'Export', 'Per container (any)', '', 18, 'INR', false],
  ['AMS', 'AMS / ACD filing', 'Documentation', 'Documentation', 'Export', 'Per B/L', '', 18, 'INR', false],
  ['LDO', 'Late DO fee', 'Documentation', 'Penalty', 'Import', 'Per B/L', '', 18, 'INR', false],
  ['DOREV', 'DO revalidation', 'Documentation', 'Documentation', 'Import', 'Per B/L', '', 18, 'INR', false],
  ['EXDO', 'Examination DO', 'Documentation', 'Documentation', 'Import', 'Per B/L', '', 18, 'INR', false],
  ['HSS', 'High sea sale', 'Documentation', 'Documentation', 'Import', 'Per B/L', '', 18, 'INR', false],
  ['CIGM', 'Console IGM', 'Documentation', 'Documentation', 'Import', 'Per B/L', '', 18, 'INR', false],
  ['DTN', 'Detention', 'THC', 'Penalty', 'Both', 'Per day', '', 18, 'INR', false],
  ['DEM', 'Demurrage', 'THC', 'Penalty', 'Both', 'Per day', '', 18, 'INR', false],
  ['OUTST', 'Outstation charges', 'Misc', 'Other', 'Both', 'Per shipment', '', 18, 'INR', false],
  ['REBATE', 'Rebate (cost)', 'Misc', 'Other', 'Export', 'Per container (any)', '', 18, 'INR', false, true],
  // CFS calculator heads (Phase 7 C3)
  ['CFS-GR', 'CFS ground rent', 'CFS', 'Destination local', 'Both', 'Per day', '', 18, 'INR', false],
  ['CFS-DOC', 'CFS documentation', 'CFS', 'Documentation', 'Both', 'Per B/L', '', 18, 'INR', false],
  ['CFS-FORK', 'CFS forklift', 'CFS', 'Origin local', 'Both', 'Per shipment', '', 18, 'INR', false],
  ['CFS-WGH', 'CFS weighment', 'CFS', 'Origin local', 'Both', 'Per container (any)', '', 18, 'INR', false],
  ['CFS-FUM', 'CFS fumigation', 'CFS', 'Origin local', 'Both', 'Per container (any)', '', 18, 'INR', false],
  ['CFS-RPWR', 'CFS reefer power', 'CFS', 'Equipment', 'Both', 'Per day', '', 18, 'INR', false],
  ['CFS-EXAM', 'CFS examination', 'CFS', 'Destination local', 'Both', 'Per container (any)', '', 18, 'INR', false],
  ['CFS-SCAN', 'CFS scanning', 'CFS', 'Destination local', 'Both', 'Per container (any)', '', 18, 'INR', false],
  ['CFS-SEAL', 'CFS seal cutting', 'CFS', 'Destination local', 'Both', 'Per container (any)', '', 18, 'INR', false],
  ['CFS-OTH', 'CFS other charges', 'CFS', 'Other', 'Both', 'Per shipment', '', 18, 'INR', false],
];

/** The whole list: the ten Fix 14 heads first (unchanged), then the NVOCC heads. */
export const NVOCC_USUAL_HEADS: ReadonlyArray<Head> = [
  ...USUAL_CHARGES.map(u => {
    const [direction, appliesTo] = OLD_KIND[u.code] || ['Both', 'Other'];
    // THC of the old list is the export THC; its name stays as it was, the direction says export
    return { ...u, direction, appliesTo } as Head;
  }),
  ...EXTRA.map(([code, name, category, appliesTo, direction, defaultBasis, sacCode, gstRate, defaultCurrency, exportZeroRatedUnderLut, isCost]) => ({
    code, name, category, sacCode, gstRate, defaultCurrency, defaultRate: 0, exportZeroRatedUnderLut, direction, appliesTo,
    ...(defaultBasis ? { defaultBasis } : {}), ...(isCost ? { isCost: true } : {}),
  } as Head)),
];

const up = (v: unknown) => String(v ?? '').trim().toUpperCase();

/**
 * The heads to add: every usual head whose code the company does not have, live OR archived (an archived head is the
 * company's choice; it is never brought back by this button). New objects; the list itself never changes.
 */
export function usualHeadsToAdd(liveHeads: ReadonlyArray<{ code?: string }>, archivedHeads: ReadonlyArray<{ code?: string }> = []): Head[] {
  const taken = new Set([...(liveHeads || []), ...(archivedHeads || [])].map(h => up(h?.code)).filter(Boolean));
  return NVOCC_USUAL_HEADS.filter(h => !taken.has(up(h.code))).map(h => ({ ...h }));
}
