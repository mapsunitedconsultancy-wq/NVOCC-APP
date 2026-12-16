/**
 * Round 11c: small clean-up rules for the Party Master form.
 * "IndiaIndia" came from typing into a field that was already filled with "India".
 */
import { resolveCountry } from './portList';

/** Collapses a repeated word ("IndiaIndia", "India India") and uses the official country name when known. */
export function cleanCountryName(raw: string): string {
  let t = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  // X + X (with or without a space) -> X
  const doubled = t.match(/^(.+?)\s?\1$/i);
  if (doubled) t = doubled[1].trim();
  const known = resolveCountry(t);
  return known ? known.name : t.replace(/\b([a-z])/g, c => c.toUpperCase());
}

/** The star rating text: one decimal at most ("4.9", "5"), or "Not rated yet" when the party has none. */
export function ratingText(rating: number | string | undefined | null): string {
  const n = Number(rating);
  if (!Number.isFinite(n) || n <= 0) return 'Not rated yet';
  const one = Math.round(n * 10) / 10;
  return `${Number.isInteger(one) ? one.toFixed(0) : one.toFixed(1)} / 5`;
}

/**
 * Everything that still refers to a party. A party that has jobs, invoices or
 * vendor bills cannot be archived: the books would point at a hidden record.
 */
export interface PartyLinkCounts {
  jobs: number;
  invoices: number;
  bills: number;
}

export function partyLinkCounts(
  party: { id: string; name: string },
  jobs: ReadonlyArray<unknown>,
  invoices: ReadonlyArray<{ billToPartyId?: string; billToPartyName?: string; status?: string }>,
  vendorBills: ReadonlyArray<{ vendorId?: string; vendorName?: string }>,
): PartyLinkCounts {
  const key = (party.name || '').trim().toLowerCase();
  return {
    jobs: jobs.length,
    invoices: invoices.filter(
      inv =>
        inv.billToPartyId === party.id ||
        (Boolean(key) && (inv.billToPartyName || '').trim().toLowerCase() === key),
    ).length,
    bills: vendorBills.filter(
      b =>
        b.vendorId === party.id ||
        (Boolean(key) && (b.vendorName || '').trim().toLowerCase() === key),
    ).length,
  };
}

/** Reason the Archive button is disabled, or '' when archiving is allowed. */
export function partyArchiveBlockReason(counts: PartyLinkCounts): string {
  const parts: string[] = [];
  if (counts.jobs > 0) parts.push(`${counts.jobs} job${counts.jobs === 1 ? '' : 's'}`);
  if (counts.invoices > 0) parts.push(`${counts.invoices} invoice${counts.invoices === 1 ? '' : 's'}`);
  if (counts.bills > 0) parts.push(`${counts.bills} vendor bill${counts.bills === 1 ? '' : 's'}`);
  return parts.length ? `Cannot archive: this party has ${parts.join(', ')}` : '';
}
