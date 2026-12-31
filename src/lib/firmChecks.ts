/**
 * Fix 15b A1-A4: the checks on the company's own details in Settings > Firm Identity & Tax (and the print gate).
 * Pure rules: no React, no network. The PAN and GSTIN rules themselves stay in src/utils/validators.ts.
 */

/**
 * A1: an Indian Corporate Identification Number (MCA): 21 characters, upper case.
 *   L or U (listed / unlisted) + 5 digits (industry) + 2 letters (state) + 4 digits (year) + 3 letters (PTC, PLC, OPC,
 *   NPL, FTC, GOI, SGC …) + 6 digits (registration).
 * Empty is allowed: a proprietor, partnership or LLP has no CIN (the print gate decides who needs one).
 */
export const CIN_PATTERN = /^[LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}$/;
export function validateCIN(cin: string | null | undefined): { isValid: boolean; message: string } {
  const clean = String(cin ?? '').trim().toUpperCase();
  if (!clean) return { isValid: true, message: '' };
  if (clean.length !== 21) return { isValid: false, message: `A CIN has 21 characters (this one has ${clean.length}), e.g. U63000MH2020PTC000001.` };
  if (!CIN_PATTERN.test(clean)) return { isValid: false, message: 'This is not a CIN. It starts with L or U, then 5 digits, the 2-letter state, the 4-digit year, 3 letters (e.g. PTC) and 6 digits.' };
  return { isValid: true, message: '' };
}

/** A2: the DGFT IEC is 10 letters or digits (empty is allowed here; it is asked for where it is needed). */
export function iecProblem(iec: string | null | undefined): string {
  const clean = String(iec ?? '').trim().toUpperCase();
  if (!clean) return '';
  return /^[A-Z0-9]{10}$/.test(clean) ? '' : 'The IEC has 10 letters or digits.';
}

/** A2: for a company the IEC is the PAN. An amber note, never a block. */
export function iecWarning(iec: string | null | undefined, pan: string | null | undefined): string {
  const i = String(iec ?? '').trim().toUpperCase(); const p = String(pan ?? '').trim().toUpperCase();
  if (!i || !p || i === p) return '';
  return 'IEC is usually the same as your PAN. Check it.';
}

/** A2: characters 3 to 12 of a GSTIN are the PAN. An amber note, never a block (the GSTIN check itself is separate). */
export function gstinPanWarning(gstin: string | null | undefined, pan: string | null | undefined): string {
  const g = String(gstin ?? '').trim().toUpperCase(); const p = String(pan ?? '').trim().toUpperCase();
  if (g.length < 12 || p.length !== 10) return '';
  return g.slice(2, 12) === p ? '' : `The GSTIN holds the PAN ${g.slice(2, 12)}, not ${p}. Check both.`;
}

/**
 * A3: words with a capital letter after lower-case letters ("KachchH", "GujaraT"). Words in all capitals, codes and
 * words of 3 letters or fewer are left alone. Used for a hint only: saved data is never changed by this.
 */
export function oddCapitalWords(text: string | null | undefined): string[] {
  const out: string[] = [];
  for (const w of String(text ?? '').split(/[^A-Za-z]+/)) {
    if (w.length < 4 || w === w.toUpperCase()) continue;
    if (/[a-z][A-Z]/.test(w)) out.push(w);
  }
  return out;
}
export function hasOddCapitals(f: { city?: string; state?: string; registeredAddress?: string } | null | undefined): boolean {
  return oddCapitalWords([f?.city, f?.state, f?.registeredAddress].join(' ')).length > 0;
}

/** A4: an email is kept and shown trimmed and in lower case, everywhere (company, parties, users). */
export function cleanEmail(v: unknown): string {
  return String(v ?? '').trim().toLowerCase();
}
