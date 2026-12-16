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
