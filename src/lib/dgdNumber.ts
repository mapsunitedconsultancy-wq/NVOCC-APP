/**
 * P9: the Dangerous Goods Declaration prints a real document number from the company's numbering
 * ("MT/DGD/26-27/0001"), never an internal id such as "dg-1797331963267".
 * A declaration keeps the number saved on it; an older one gets the number of its place in creation order (ids are time-stamped).
 */
import { getCurrentFinancialYear } from '../utils/systemClock';

type Rec = Record<string, any>;

export function buildDgdNumber(prefix: string | undefined, seq: number, fy: string = getCurrentFinancialYear()): string {
  const p = String(prefix || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return `${p ? `${p}/` : ''}DGD/${fy}/${String(Math.max(1, Math.floor(seq))).padStart(4, '0')}`;
}

/**
 * The number printed for one declaration: the number saved on it (Fix 11 B6: given by the server when it was created).
 * An older declaration saved without a number prints "Not numbered" (a number worked out from its place in the list
 * changed after a delete, so it is no longer used).
 */
export function dgdNumberFor(item: Rec | null | undefined, _all: Rec[] = [], _prefix = '', _fy: string = getCurrentFinancialYear()): string {
  if (!item) return '—';
  const saved = String(item.declarationNumber || '').trim();
  return saved || 'Not numbered';
}
