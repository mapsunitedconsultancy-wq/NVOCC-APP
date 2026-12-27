/**
 * Fix 9 (A9): the company's branch offices (Settings > Branch Management). Saved as a synced workspace collection
 * (maps_branch_offices_v1 -> snapshot "branchOffices"), so they stay after F5 and show in a second browser.
 */
import { INDIAN_STATES } from './gstCompliance';

export interface BranchOffice {
  id: string;
  code?: string;
  name: string;
  address: string;
  stateCode: string;
  stateName?: string;
  gstin?: string;
  createdAt?: string;
  createdBy?: string;
  /** B27: a branch can be deactivated (hidden from pickers) without deleting it. Undefined = active (old records). */
  active?: boolean;
}

const GSTIN_SHAPE = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/;

/**
 * Checks on a branch. `errors` stop the save (name, address, state); `warnings` are shown but never block:
 *  - characters 3-12 of the GSTIN should be the company PAN;
 *  - the first 2 digits of the GSTIN should be the branch's state code;
 *  - the GSTIN should have the 15-character shape.
 */
export function checkBranch(b: Partial<BranchOffice>, firmPan?: string): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!String(b.name || '').trim()) errors.push('Branch name is needed.');
  if (!String(b.address || '').trim()) errors.push('Branch address is needed.');
  if (!String(b.stateCode || '').trim()) errors.push('Choose the state.');
  const g = String(b.gstin || '').trim().toUpperCase();
  if (g) {
    if (!GSTIN_SHAPE.test(g)) warnings.push('This GSTIN does not have the usual 15-character shape. Check it.');
    const pan = String(firmPan || '').trim().toUpperCase();
    if (pan && g.length >= 12 && g.slice(2, 12) !== pan) warnings.push(`Characters 3-12 of this GSTIN (${g.slice(2, 12)}) are not the company PAN (${pan}). Check it.`);
    if (!pan) warnings.push('The company PAN is not set in Firm Profile, so the GSTIN could not be checked against it.');
    const sc = String(b.stateCode || '').trim();
    if (sc && g.slice(0, 2) !== sc) warnings.push(`This GSTIN starts with ${g.slice(0, 2)}, but the state code of the branch is ${sc}. Check it.`);
  }
  return { errors, warnings };
}

export function stateNameOf(code: string): string {
  return INDIAN_STATES.find(s => s.code === code)?.name || '';
}
