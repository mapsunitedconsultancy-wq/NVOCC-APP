/**
 * Fix 9 D9: a Cargo Manifest's saved choices, kept per voyage in the company workspace (synced), so a cargo
 * description override typed by a Super Admin (with its reason) is the same after F5 and in another browser.
 */
import type { Sailing } from '../types';

export interface ManifestOverride {
  text: string;
  reason: string;
  by: string;
  at: string;
}

export interface CargoManifestRecord {
  /** "<VESSEL>|<VOYAGE>", upper case */
  id: string;
  vesselName: string;
  voyageNo: string;
  /** keyed by "<B/L number>::<container number>" */
  overrides: Record<string, ManifestOverride>;
  updatedAt: string;
  updatedBy: string;
}

const norm = (v?: string | null) => String(v || '').trim().toUpperCase().replace(/\s+/g, ' ');
export const manifestRecordId = (vessel?: string | null, voyage?: string | null) => `${norm(vessel)}|${norm(voyage)}`;

/** The override texts for a voyage, in the shape the manifest builder takes. */
export function overridesFor(records: CargoManifestRecord[] | undefined, vessel?: string, voyage?: string): Record<string, string> {
  const rec = (records || []).find(r => r && r.id === manifestRecordId(vessel, voyage));
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(rec?.overrides || {})) if (v && String(v.text || '').trim()) out[k] = v.text;
  return out;
}

/** The list with one override set (text) or removed (text null). Other voyages and rows are kept as they are. */
export function withManifestOverride(
  records: CargoManifestRecord[] | undefined,
  vessel: string,
  voyage: string,
  rowKey: string,
  text: string | null,
  meta: { reason: string; by: string; at: string }
): CargoManifestRecord[] {
  const list = [...(records || [])];
  const id = manifestRecordId(vessel, voyage);
  const i = list.findIndex(r => r && r.id === id);
  const cur: CargoManifestRecord = i >= 0 ? list[i] : { id, vesselName: vessel.trim(), voyageNo: voyage.trim(), overrides: {}, updatedAt: '', updatedBy: '' };
  const overrides = { ...(cur.overrides || {}) };
  if (text === null) delete overrides[rowKey];
  else overrides[rowKey] = { text, reason: meta.reason, by: meta.by, at: meta.at };
  const next = { ...cur, overrides, updatedAt: meta.at, updatedBy: meta.by };
  if (i >= 0) list[i] = next; else list.push(next);
  return list;
}

/**
 * Slot operator as saved on the sailing. B18: when no distinct slot operator was entered we fall back to the
 * sailing's carrier — the same `slotOperatorName || carrierName` rule the Sailing Hub uses — so the manifest and
 * the hub never disagree (Maersk vs "NOT SET"). Still "Not set" when neither is entered (never a made-up default).
 */
export function manifestSlotOperator(sailing?: Partial<Pick<Sailing, 'slotOperatorName' | 'carrierName'>> | null): string {
  return String(sailing?.slotOperatorName || '').trim() || String(sailing?.carrierName || '').trim() || 'Not set';
}
