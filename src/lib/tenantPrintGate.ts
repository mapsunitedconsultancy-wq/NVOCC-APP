/**
 * Canonical Tenant Identity, Bank, Print Gate, Seal/Signatory, and Tracking URL helpers.
 * Rules 1 & Group 3: No hardcoded company, GSTIN, PAN, bank, UPI, address, domain, or seal fallbacks.
 */
import { BankAccount } from '../types';
import { isPersonalMailbox, validateGSTIN } from '../utils/validators';
import { validateCIN } from './firmChecks';

export function getPrimaryBankAccount<T extends { isPrimary?: boolean }>(firmDetails?: {
  bankAccounts?: T[];
} | null): T | null {
  const accounts = firmDetails?.bankAccounts || [];
  if (accounts.length === 0) return null;
  const flagged = accounts.find(b => b.isPrimary);
  return flagged || accounts[0] || null;
}

export function getPrimaryBankNameMismatch(firmDetails?: {
  legalName?: string;
  bankAccounts?: BankAccount[];
} | null): string | null {
  const legal = (firmDetails?.legalName || '').trim();
  const primary = getPrimaryBankAccount(firmDetails);
  const holder = (primary?.accountName || '').trim();
  if (!legal || !holder) return null;
  if (legal.toLowerCase() !== holder.toLowerCase()) {
    return `Primary bank account holder "${holder}" does not match Legal Entity Name "${legal}".`;
  }
  return null;
}

/**
 * Fix 14 T2: only a company registered with the MCA has a CIN. The 4th letter of the PAN (inside the GSTIN) says what the
 * business is: C = company; a proprietor (P), partnership / LLP (F), HUF or trust has none, and used to be unable to print
 * any customer document. With no readable GSTIN the legal name decides.
 */
export function needsCin(firm?: { legalName?: string; gstin?: string } | null): boolean {
  const gst = String(firm?.gstin || '').trim().toUpperCase();
  if (/^\d{2}[A-Z]{5}\d{4}[A-Z]/.test(gst)) return gst[5] === 'C';
  if (!String(firm?.legalName || '').trim()) return true; // nothing known yet: keep asking
  return /\b(pvt|private|limited|ltd)\b/i.test(String(firm?.legalName || '')) && !/\bllp\b/i.test(String(firm?.legalName || ''));
}

export function getMissingFirmIdentityFields(firmDetails?: {
  legalName?: string;
  gstin?: string;
  cin?: string;
  email?: string;
  registeredAddress?: string;
  bankAccounts?: BankAccount[];
} | null): string[] {
  const missing: string[] = [];
  if (!firmDetails?.legalName?.trim()) {
    missing.push('Legal Entity Name');
  }
  const gst = (firmDetails?.gstin || '').trim();
  if (!gst || !validateGSTIN(gst).isValid) {
    missing.push('Valid 15-character GSTIN');
  }
  // Fix 15b A1: a CIN that is there but not a real CIN is asked for again (the same check as Settings)
  if (needsCin(firmDetails) && (!firmDetails?.cin?.trim() || !validateCIN(firmDetails.cin).isValid)) {
    missing.push('Corporate Identification No. (CIN)');
  }
  const email = (firmDetails?.email || '').trim();
  if (!email) {
    missing.push('Official Company Email');
  } else if (isPersonalMailbox(email)) {
    missing.push('Company Domain Email (personal mailbox cannot print official docs)');
  }
  if (!firmDetails?.registeredAddress?.trim()) {
    missing.push('Registered Office Address');
  }
  const primaryBank = getPrimaryBankAccount(firmDetails);
  if (!primaryBank || !primaryBank.accountNumber?.trim() || !primaryBank.ifsc?.trim()) {
    missing.push('Primary Bank Account (Account No. & IFSC)');
  }
  return missing;
}

export function buildTrackingUrl(
  firmDetails: { website?: string; trackingBaseUrl?: string } | null | undefined,
  code: string
): string {
  const rawBase = (
    firmDetails?.trackingBaseUrl ||
    firmDetails?.website ||
    (typeof window !== 'undefined' ? window.location.origin : '')
  ).trim();
  const normalized = rawBase
    ? (/^https?:\/\//i.test(rawBase) ? rawBase.replace(/\/+$/, '') : `https://${rawBase.replace(/\/+$/, '')}`)
    : '';
  const cleanCode = encodeURIComponent((code || '').trim());
  return normalized ? `${normalized}/tracking/${cleanCode}` : `/tracking/${cleanCode}`;
}

/**
 * Fix 11 H3: what the company profile must have before a document prints. Customer documents (invoice, HBL, DO, …): the
 * full identity check. A receipt or an LR: legal name, a valid GSTIN and the registered address. A statement: the same
 * plus the primary bank account (the customer pays into it). Other prints: no check here.
 */
export function missingFirmFieldsFor(docType: string, firmDetails?: Parameters<typeof getMissingFirmIdentityFields>[0]): string[] {
  const t = String(docType || '').toUpperCase();
  if (CUSTOMER_FACING_DOC_TYPES.has(t)) return getMissingFirmIdentityFields(firmDetails);
  if (t !== 'RECEIPT' && t !== 'LR' && t !== 'STATEMENT' && t !== 'BOOKING_CONFIRMATION') return [];
  const missing: string[] = [];
  if (!firmDetails?.legalName?.trim()) missing.push('Legal Entity Name');
  const gst = (firmDetails?.gstin || '').trim();
  if (!gst || !validateGSTIN(gst).isValid) missing.push('Valid 15-character GSTIN');
  if (!firmDetails?.registeredAddress?.trim()) missing.push('Registered Office Address');
  if (t === 'STATEMENT') {
    const bank = getPrimaryBankAccount(firmDetails);
    if (!bank || !bank.accountNumber?.trim() || !bank.ifsc?.trim()) missing.push('Primary Bank Account (Account No. & IFSC)');
  }
  return missing;
}

export const CUSTOMER_FACING_DOC_TYPES = new Set([
  'QUOTE',
  'INVOICE',
  'HBL',
  'DO',
  'ARRIVAL_NOTICE',
  'CREDIT_NOTE',
  'DEBIT_NOTE',
  'DGD',
]);

/**
 * Fix 15b A9: the Settings tab that holds a missing item of the print gate, so "Open" lands on the exact tab.
 */
export function settingsTabForMissing(item: string): 'bank' | 'firm' {
  return /bank|ifsc|account/i.test(String(item || '')) ? 'bank' : 'firm';
}
