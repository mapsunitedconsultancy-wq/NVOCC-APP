/**
 * Round 11c fix 4 (B1): "Uses of Product" on the SI cargo line and the HBL cargo line.
 * It is prefilled from the HS code description when the field is empty, and the person can edit it.
 * Nothing is invented: when the HS code is not in the master, the field simply stays empty (the Cargo Manifest warns).
 */
import { MOCK_HS_CODES } from '../data/mockData';

export interface HsMasterRow { code: string; desc: string }

const digits = (v: unknown): string => String(v ?? '').replace(/\D/g, '');

/** The description of an HS code from the HS master ("" when the code is not listed). Matches the full 8 digits first, then the 6-digit heading. */
export function hsDescription(hsCode: unknown, master: HsMasterRow[] = MOCK_HS_CODES): string {
  const d = digits(hsCode);
  if (d.length < 6) return '';
  const exact = master.find(h => digits(h.code) === d);
  if (exact) return exact.desc;
  const heading = master.find(h => digits(h.code).slice(0, 6) === d.slice(0, 6));
  return heading ? heading.desc : '';
}

/** First HS code of a list or a "a, b" text. */
function firstHs(hs: unknown): string {
  const list = Array.isArray(hs) ? hs : String(hs ?? '').split(/[,;\s/|]+/);
  return String(list.find(x => digits(x).length >= 6) ?? '');
}

/**
 * What the "Uses of Product" box shows: the value already entered, else the description of the first HS code, else empty.
 */
export function resolveUsesOfProduct(entered: unknown, hsCodes: unknown, master: HsMasterRow[] = MOCK_HS_CODES): string {
  const typed = String(entered ?? '').trim();
  if (typed) return typed;
  return hsDescription(firstHs(hsCodes), master);
}
