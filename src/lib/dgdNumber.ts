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

const stamp = (id: unknown): number => {
  const m = /(\d{6,})/.exec(String(id || ''));
  return m ? Number(m[1]) : 0;
};

/** The number printed for one declaration. `all` is every declaration of the company. */
export function dgdNumberFor(item: Rec | null | undefined, all: Rec[] = [], prefix = '', fy: string = getCurrentFinancialYear()): string {
  if (!item) return '—';
  const saved = String(item.declarationNumber || '').trim();
  if (saved) return saved;
  const ordered = [...(all || [])].sort((a, b) => stamp(a.id) - stamp(b.id));
  const idx = ordered.findIndex(d => d.id === item.id);
  return buildDgdNumber(prefix, idx >= 0 ? idx + 1 : ordered.length + 1, fy);
}

/** The next number for a new declaration: one more than the highest number already used in this financial year. */
export function nextDgdNumber(all: Rec[] = [], prefix = '', fy: string = getCurrentFinancialYear()): string {
  let max = 0;
  for (const d of all || []) {
    const m = new RegExp(`DGD/${fy}/(\\d+)$`).exec(String(d.declarationNumber || ''));
    if (m) max = Math.max(max, Number(m[1]));
  }
  const count = (all || []).length;
  return buildDgdNumber(prefix, Math.max(max, count) + 1, fy);
}
