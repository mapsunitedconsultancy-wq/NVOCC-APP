/**
 * Fix 13: the small parts of the document reading that other screens need too (Document check, job page), kept out of
 * aiRead.ts so that the reading code itself still loads only when someone reads a document.
 */
import type { DocumentReadRecord } from '../types';
import { findPort, getAllPorts, type PortEntry } from './portList';

/** A port written in any usual way: "Mundra (INMUN)", "INMUN", "INMUN - Mundra", "Mundra, India". null when not in the list. */
export function portFromWords(words: string, ports: PortEntry[] = getAllPorts()): PortEntry | null {
  const w = String(words || '').trim();
  if (!w) return null;
  const whole = findPort(w, ports);
  if (whole) return whole;
  for (const m of w.toUpperCase().matchAll(/(?<![A-Z0-9])([A-Z]{2}[A-Z0-9]{3})(?![A-Z0-9])/g)) {
    const hit = ports.find(p => p.code === m[1] && p.kind === 'Seaport') || ports.find(p => p.code === m[1]);
    if (hit) return hit;
  }
  return findPort(w.split(/\s*[,/(–-]\s*/)[0], ports);
}


export const latestBookingRead = (reads: DocumentReadRecord[] | undefined, jobId: string): DocumentReadRecord | undefined =>
  (reads || []).filter(r => r.docKind === 'booking_confirmation' && r.shipmentId === jobId && !r.deleted_at).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "28-Dec 14:05" in India time. */
export function shortIst(iso: string | Date): string {
  const t = new Date(iso);
  if (isNaN(t.getTime())) return '';
  const i = new Date(t.getTime() + 330 * 60_000);
  const p = (x: number) => String(x).padStart(2, '0');
  return `${p(i.getUTCDate())}-${MON[i.getUTCMonth()]} ${p(i.getUTCHours())}:${p(i.getUTCMinutes())}`;
}
/** Job page: "Filled from the line's booking (read on 28-Dec 14:05 by Aman)". */
export const filledFromText = (r: DocumentReadRecord): string => `Filled from the line's booking (read on ${shortIst(r.at)} by ${r.by})`;
