import type { Party } from '../types';
import { samePartyName } from './portalIdentity';
import { extractStateCode } from './gstCompliance';
import { cleanCountryName } from './partyForm';

/**
 * Fix 14 T3: the one set of rules for adding a party (Party Master, "+ New party" and the file import).
 */

/** Indian or overseas follows the COUNTRY. An Indian importer is a Consignee too: it has a state, a GSTIN and an IEC. */
export function isIndianParty(country: string | undefined | null, type?: Party['type']): boolean {
  const c = cleanCountryName(String(country || ''));
  if (c) return /^india$/i.test(c);
  return type !== 'Consignee' && type !== 'Overseas Agent';
}

/** NAME-CIT, and NAME-CIT-2 when another party already has it, so two companies never share a code. */
export function newPartyCode(parties: Array<{ code?: string }>, name: string, city: string): string {
  const only = (v: string) => String(v || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
  const base = [only(name).slice(0, 4) || 'PRTY', only(city).slice(0, 3)].filter(Boolean).join('-');
  const taken = new Set(parties.map(p => String(p.code || '').toUpperCase()));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

/** Parties already saved under this name (removed ones do not count). */
export function partiesNamed<T extends { name?: string; deleted_at?: string | null }>(parties: T[], name: string): T[] {
  return parties.filter(p => !p.deleted_at && samePartyName(p.name, name));
}

export function sameNameQuestion(name: string, found: Array<{ type?: string; code?: string; city?: string }>): { title: string; message: string; confirmLabel: string; cancelLabel: string } {
  const list = found.slice(0, 3).map(p => `${p.type || 'Party'}${p.city ? `, ${p.city}` : ''} (${p.code || 'no code'})`).join('; ');
  return {
    title: 'This name is already saved',
    message: `${name} is already in the Party Master: ${list}.\n\nA second record splits the customer's jobs, invoices and outstanding between two names. Add it anyway?`,
    confirmLabel: 'Yes, add another', cancelLabel: 'No, use the saved one',
  };
}

/** A state is kept for an Indian party; an overseas province is kept unless it reads as an Indian state. */
export function stateToSave(state: string, indian: boolean): string | undefined {
  const v = String(state || '').trim();
  return v && (indian || !extractStateCode(v, '')) ? v : undefined;
}

export const PARTY_TYPES: Array<Party['type']> = ['Shipper', 'Consignee', 'Overseas Agent', 'Shipping Agent', 'Carrier', 'CHA', 'Transporter', 'CFS Operator', 'Slot Operator', 'Co-Loader'];
/** The type written in an import file, in any case; blank = Shipper; an unknown word = null (the row is refused). */
export function partyTypeOf(v: string | undefined): Party['type'] | null {
  const t = String(v || '').trim().toLowerCase();
  if (!t) return 'Shipper';
  return PARTY_TYPES.find(x => x.toLowerCase() === t) || null;
}
