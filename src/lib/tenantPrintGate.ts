/**
 * Canonical Tenant Identity, Bank, Print Gate, Seal/Signatory, and Tracking URL helpers.
 * Rules 1 & Group 3: No hardcoded company, GSTIN, PAN, bank, UPI, address, domain, or seal fallbacks.
 */
import { BankAccount } from '../types';
import { isPersonalMailbox, validateGSTIN } from '../utils/validators';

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
  if (!firmDetails?.cin?.trim()) {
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
