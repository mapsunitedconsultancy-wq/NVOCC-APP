/**
 * Canonical Tenant Identity, Bank, Print Gate, Seal/Signatory, and Tracking URL helpers.
 * Rules 1 & Group 3: No hardcoded company, GSTIN, PAN, bank, UPI, address, domain, or seal fallbacks.
 */
import { BankAccount } from '../types';
import { validateGSTIN } from '../utils/validators';

export function getPrimaryBankAccount(firmDetails?: {
  bankAccounts?: BankAccount[];
} | null): BankAccount | null {
  const accounts = firmDetails?.bankAccounts || [];
  if (accounts.length === 0) return null;
  const flagged = accounts.find(b => b.isPrimary);
  return flagged || accounts[0] || null;
}

export function getMissingFirmIdentityFields(firmDetails?: {
  legalName?: string;
  gstin?: string;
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
]);
