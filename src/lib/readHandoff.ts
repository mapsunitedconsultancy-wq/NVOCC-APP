/**
 * Fix 13 A4: an accepted document reading on its way from one screen to another (Vault -> new booking, SI, MBL or bill).
 * Kept only in memory for that one hop; nothing is saved here.
 */
import type { AcceptedRead } from '../components/common/AiReadButton';
import type { AiDocKind } from '../../supabase/functions/_shared/aiSchemas';

let pending: AcceptedRead | null = null;
export function offerRead(read: AcceptedRead): void { pending = read; }
export const waitingRead = (kind: AiDocKind): boolean => pending?.docKind === kind;
/** The waiting reading of this kind, once. */
export function takeRead(kind: AiDocKind): AcceptedRead | null {
  if (!pending || pending.docKind !== kind) return null;
  const r = pending;
  pending = null;
  return r;
}
