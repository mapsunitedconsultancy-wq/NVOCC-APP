/**
 * Round 11c fix 3 (R1, R2, R24): who is billed and who is credit-checked on an import job, and how a party's
 * tax identity is labelled.
 *
 *  - On an import job the Indian party (the consignee) is billed and credit-checked, never the overseas shipper.
 *  - A foreign party gets no Indian state code; an Indian party's tax id is a GSTIN (never "VAT ID") and has no EORI.
 *  - An empty credit limit means "no limit": it warns, it never blocks.
 */
import { INDIAN_STATES, extractStateCode } from './gstCompliance.ts';
import { isImportJob as isImportRouteJob } from './importRoute.ts';

type Rec = Record<string, any>;

const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/;

export function isImportJob(job: Rec | undefined | null): boolean {
  if (!job) return false;
  return job.direction === 'IMPORT' || job.jobType === 'Import' || isImportRouteJob({ jobType: job.jobType, direction: job.direction });
}

export function isIndianCountry(country?: string): boolean {
  const c = String(country || '').trim();
  return !c || /^(india|in|ind|bharat|republic of india)$/i.test(c);
}

/** An Indian party has an Indian GSTIN, or no foreign country on the record. */
export function isIndianParty(party: Rec | undefined | null): boolean {
  if (!party) return false;
  if (GSTIN_RE.test(String(party.gstin || '').trim().toUpperCase())) return true;
  return isIndianCountry(party.country);
}

export function taxIdLabel(country?: string): 'GSTIN' | 'Tax ID / VAT' {
  return isIndianCountry(country) ? 'GSTIN' : 'Tax ID / VAT';
}

export interface PartyBillingProfile {
  indian: boolean;
  stateCode: string;
  stateName: string;
  placeOfSupply: string;
  regime: 'INTRA' | 'INTER' | 'EXPORT_LUT';
}

/** State code, place of supply and tax regime that follow the bill-to party (never the firm's own state by default). */
export function partyBillingProfile(party: Rec | undefined | null, firmStateCode: string, _firmStateName = ''): PartyBillingProfile {
  if (!party || !isIndianParty(party)) {
    return { indian: false, stateCode: '', stateName: String(party?.country || '').trim(), placeOfSupply: '96 — Other Country', regime: 'EXPORT_LUT' };
  }
  const gstinCode = String(party.gstin || '').trim().slice(0, 2);
  const fromGstin = INDIAN_STATES.some(s => s.code === gstinCode) ? gstinCode : '';
  // Fix 14 T5: with no GSTIN and no state the state is read from the address, else it stays empty and the form asks.
  // It used to become the firm's own state, so a Mumbai customer of a Gujarat firm was billed CGST + SGST.
  const written = `${party.city || ''} ${party.address || ''}`.toLowerCase();
  const inAddress = INDIAN_STATES.find(s => Number(s.code) < 90 && new RegExp(`\\b${s.name.toLowerCase().replace(/[^a-z ]/g, '.')}\\b`).test(written))?.code || '';
  const code = fromGstin || extractStateCode(party.state, '') || inAddress;
  const entry = INDIAN_STATES.find(s => s.code === code);
  const name = entry?.name || String(party.state || '').trim();
  return {
    indian: true,
    stateCode: code,
    stateName: name,
    placeOfSupply: entry ? `${entry.code} — ${entry.name}` : code,
    regime: !code || code === firmStateCode ? 'INTRA' : 'INTER',
  };
}

/**
 * Which job party is billed by default: the consignee on an import job (the Indian party), the shipper on an export.
 * Returns the party id plus the party that sits on the "Ship To" card.
 */
export function defaultBillToPartyIds(job: Rec | undefined | null): { billToId: string; shipToId: string } {
  if (!job) return { billToId: '', shipToId: '' };
  if (isImportJob(job)) {
    const consignee = String(job.consigneeId || '');
    return { billToId: consignee || '', shipToId: consignee || '' };
  }
  return { billToId: String(job.shipperId || ''), shipToId: String(job.consigneeId || '') };
}

/** The party whose credit is checked for a job: the consignee on an import job, the shipper on an export. */
export function creditCheckPartyId(job: Rec | undefined | null): string {
  if (!job) return '';
  return isImportJob(job) ? String(job.consigneeId || '') : String(job.shipperId || '');
}

/** No credit limit set (0 / empty) means no limit: the booking is never blocked, only a warning is shown. */
export function hasCreditLimit(party: Rec | undefined | null): boolean {
  return Number(party?.creditLimitINR) > 0;
}
