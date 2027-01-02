/**
 * Fix 16: company workflow switches, saved with the company's data (snapshot key `flowSettings`, an object). The
 * server checks the same switch when a save carries a rate request approval (supabase/migrations/20270102000001_fix16.sql).
 * Missing = the default, so an old company (no key) works as before.
 */
export interface FlowSettings {
  /** Fix 16 2.x: a rate request needs HQ approval (ON) or is approved when it is saved (OFF, the default) */
  rateApprovalNeeded?: boolean;
  updatedBy?: string;
  updatedAt?: string;
}

/** The one reader: default OFF. */
export const rateApprovalNeeded = (fs: FlowSettings | null | undefined): boolean => fs?.rateApprovalNeeded === true;

export const flowSettingText = (on: boolean) =>
  on ? 'Rate approval needed: ON. A rate request goes to HQ; a person with "Approve a rate request" (not the one who asked) approves it.'
    : 'Rate approval needed: OFF. A complete rate request is approved when it is saved; its customer rates are made at once.';
