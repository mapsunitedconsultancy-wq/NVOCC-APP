/**
 * Fix 9 D11: ONE rule for the SAC code of an invoice line, used on the invoice screen, the PDF and the GSTR-1 HSN summary:
 * the line's own SAC, else the Charge Master SAC of that charge, else "SAC missing". No code is made up.
 */
import type { ChargeMasterItem } from '../types';

export const SAC_MISSING = 'SAC missing';

const low = (v: unknown) => String(v ?? '').trim().toLowerCase();

/** The Charge Master SAC for a charge code or name ('' when the charge is not in the Charge Master or has no SAC). */
export function chargeMasterSac(codeOrName: string | undefined, chargeMaster: ChargeMasterItem[] = []): string {
  const q = low(codeOrName);
  if (!q) return '';
  const exact = chargeMaster.find(m => low(m.code) === q || low(m.name) === q);
  const near = exact || chargeMaster.find(m => (low(m.code) && q.includes(low(m.code))) || (low(m.name) && q.includes(low(m.name))));
  return String(near?.sacCode || '').trim();
}

/** Line SAC, else Charge Master SAC (by charge code, then description), else ''. */
export function resolveLineSac(
  line: { hsnSacCode?: string; sacCode?: string; chargeCode?: string; description?: string },
  chargeMaster: ChargeMasterItem[] = []
): string {
  const own = String(line.hsnSacCode || line.sacCode || '').trim();
  if (own) return own;
  return chargeMasterSac(line.chargeCode, chargeMaster) || chargeMasterSac(line.description, chargeMaster);
}

/** What the screen / PDF prints: the SAC, or "SAC missing". */
export function sacText(line: { hsnSacCode?: string; sacCode?: string; chargeCode?: string; description?: string }, chargeMaster: ChargeMasterItem[] = []): string {
  return resolveLineSac(line, chargeMaster) || SAC_MISSING;
}

/** Lines that would be issued without a SAC (for the warning before Issue). */
export function linesMissingSac(lines: Array<{ hsnSacCode?: string; description?: string }>, chargeMaster: ChargeMasterItem[] = []): string[] {
  return (lines || []).filter(l => !resolveLineSac(l, chargeMaster)).map((l, i) => String(l.description || '').trim() || `Line ${i + 1}`);
}
