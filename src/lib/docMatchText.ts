/** Fix 13 B: the few words other screens show about a document check. The check itself (docMatch.ts) loads on demand. */
import type { DocumentMatch } from './docMatch';

/** "2 differences" ('' when the documents agree). */
export const differencesText = (count: number): string => (count > 0 ? `${count} difference${count === 1 ? '' : 's'}` : '');

/** The differences that touch one HBL, one sentence each (warnings when it is issued; they never block). */
export function hblDifferenceWarnings(m: DocumentMatch | null | undefined, hblId: string): string[] {
  if (!m) return [];
  const col = m.columns.find(c => c.kind === 'hbl' && c.recordId === hblId);
  if (!col) return [];
  return m.rows.filter(r => r.cells[col.id].status === 'differs').map(r => `Document check: ${r.label.replace(/ \(.*\)$/, '').toLowerCase()}${r.box ? ` of ${r.box}` : ''} on this HBL is ${r.cells[col.id].value}. ${r.cells[col.id].note}.`.replace(/\.\.$/, '.'));
}
