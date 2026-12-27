/**
 * Fix 10 B4: TDS sections and their default rates for vendor bills, by section AND deductee type. Rates are DEFAULTS
 * the user can type over on the bill (R-g); they carry a DRAFT mark until a CA confirms them (R-m). Nothing here is a
 * legal certainty — the figures below are the common rates as a starting point, not advice.
 */
export type TdsSection = '194C' | '194J' | '194I' | '194H' | '195' | '194C(6)' | 'None';
export type TdsDeducteeType =
  | 'individual_huf'
  | 'other'
  | 'technical'
  | 'professional'
  | 'plant_machinery'
  | 'land_building'
  | 'none';

export interface TdsOption {
  key: string;
  section: TdsSection;
  deducteeType: TdsDeducteeType;
  label: string;
  /** Default rate (%) — editable on the bill. */
  rate: number;
}

/** The pickable section / deductee-type combinations, in the order shown in the dropdown. */
export const TDS_OPTIONS: TdsOption[] = [
  { key: 'none', section: 'None', deducteeType: 'none', label: 'No TDS', rate: 0 },
  { key: '194C_individual_huf', section: '194C', deducteeType: 'individual_huf', label: '194C · Contractor — Individual / HUF (1%)', rate: 1 },
  { key: '194C_other', section: '194C', deducteeType: 'other', label: '194C · Contractor — Company / Firm / Other (2%)', rate: 2 },
  { key: '194J_technical', section: '194J', deducteeType: 'technical', label: '194J · Technical service (2%)', rate: 2 },
  { key: '194J_professional', section: '194J', deducteeType: 'professional', label: '194J · Professional service (10%)', rate: 10 },
  { key: '194I_plant_machinery', section: '194I', deducteeType: 'plant_machinery', label: '194I · Rent — plant & machinery, incl. containers (2%)', rate: 2 },
  { key: '194I_land_building', section: '194I', deducteeType: 'land_building', label: '194I · Rent — land & building (10%)', rate: 10 },
  { key: '194H_other', section: '194H', deducteeType: 'other', label: '194H · Commission / brokerage (2%)', rate: 2 },
  { key: '195_none', section: '195', deducteeType: 'none', label: '195 · Payment to a non-resident (type the rate)', rate: 0 },
  { key: '194C6_none', section: '194C(6)', deducteeType: 'none', label: 'No TDS — 194C(6) transporter declaration on file', rate: 0 },
];

export const TDS_DEFAULT_KEY = 'none';

/** Find an option by its key; falls back to "No TDS". */
export function tdsOption(key: string | undefined): TdsOption {
  return TDS_OPTIONS.find(o => o.key === key) || TDS_OPTIONS[0];
}

/** Default rate (%) for a section + deductee type; 0 when unknown (the user types the real rate, e.g. 195). */
export function tdsDefaultRate(section: TdsSection, deducteeType: TdsDeducteeType): number {
  const o = TDS_OPTIONS.find(x => x.section === section && x.deducteeType === deducteeType);
  return o ? o.rate : 0;
}

/** Best-effort key for a saved bill that only stored a section (old records), so the dropdown pre-selects sensibly. */
export function tdsKeyFromBill(section: string | undefined, deducteeType?: string): string {
  if (!section || section === 'None') return 'none';
  if (deducteeType) {
    const byBoth = TDS_OPTIONS.find(o => o.section === section && o.deducteeType === deducteeType);
    if (byBoth) return byBoth.key;
  }
  const bySection = TDS_OPTIONS.find(o => o.section === section);
  return bySection ? bySection.key : 'none';
}

/** The withheld amount: base × rate%, rounded to the rupee. Never negative. */
export function tdsAmount(baseInr: number, ratePct: number): number {
  const b = Number(baseInr) || 0;
  const r = Number(ratePct) || 0;
  if (b <= 0 || r <= 0) return 0;
  return Math.round((b * r) / 100);
}

export const TDS_DRAFT_NOTE = 'DRAFT: confirm these TDS sections and rates with your CA before you file.';
