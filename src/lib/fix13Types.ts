/**
 * Fix 13: the shapes of the four small settings objects kept in the company snapshot (merged field by field when two
 * people save at once, so every map is keyed by a stable id).
 */
export type { AiSettings } from '../../supabase/functions/_shared/aiSettings';

/** Settings > Cut-offs: typed by the company, blank by default. Key = canonicalCarrierKey(carrier name). */
export interface CutoffSettings {
  [key: `fee:${string}`]: { carrier: string; amount: number; currency: string } | null | undefined;
}

/** Which column of a line's rate sheet is which field. Key = canonicalCarrierKey(carrier name). */
export interface RateSheetMapping {
  carrier: string;
  headerRow: number;
  shape: 'columns' | 'rows';
  /** field -> column number (0 = first) */
  columns: Record<string, number>;
  /** "one column per equipment" sheets: equipment -> column number */
  equipmentColumns: Record<string, number>;
  /** surcharge code -> column number */
  surchargeColumns: Record<string, number>;
  /** used when the sheet has no such column */
  defaults?: Record<string, string>;
  savedAt?: string;
  savedBy?: string;
}
export type RateSheetMappings = Record<string, RateSheetMapping | null | undefined>;

/**
 * Settings > Quotes: margin per container, USD. Keys: "default|<equipment>", "lane|<POL>|<POD>|<equipment>",
 * "customer|<partyId>|<equipment>". A customer rule wins over a lane rule, a lane rule over the default.
 */
export type QuoteMarginRules = Record<string, number | null | undefined>;
