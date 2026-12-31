/**
 * Fix 15b E2: a party's usual details. Learned from its last 10 live jobs (the most common value; a tie goes to the
 * newest job), and a value saved on the party (Party.usualDetails, or its own credit days) wins over a learned one.
 * Every value says where it came from. Forms fill only EMPTY fields with them (fillEmpty) and can Undo (undoFill).
 * Pure: no React, no network. Computed, never stored (only what a person types on the party is saved).
 */
import { parseManifestDate } from './manifestDocs';

type Rec = Record<string, any>;
const s = (v: unknown) => String(v ?? '').trim();

export type DefaultField = 'counterPartyId' | 'notifyPartyName' | 'polCode' | 'podCode' | 'fpodCode' | 'commodity' | 'hsCode' | 'equipmentType' | 'freeDays' | 'freightTerms' | 'creditDays';
export interface DefaultValue { value: string; from: string }
export interface PartyDefaults { partyId: string; partyName: string; jobCount: number; values: Partial<Record<DefaultField, DefaultValue>> }
/** What a person saves on the party ("Usual details" > Edit). Every field optional. */
export interface UsualDetails {
  counterPartyId?: string; notifyPartyName?: string; polCode?: string; podCode?: string; fpodCode?: string;
  commodity?: string; hsCode?: string; equipmentType?: string; freeDays?: number; freightTerms?: 'Prepaid' | 'Collect';
}

export const USUAL_FIELDS: Array<{ key: DefaultField; label: string }> = [
  { key: 'counterPartyId', label: 'Usual consignee / shipper' },
  { key: 'notifyPartyName', label: 'Notify party' },
  { key: 'polCode', label: 'POL' },
  { key: 'podCode', label: 'POD' },
  { key: 'fpodCode', label: 'Final POD' },
  { key: 'commodity', label: 'Commodity' },
  { key: 'hsCode', label: 'HS code' },
  { key: 'equipmentType', label: 'Container' },
  { key: 'freeDays', label: 'Free days' },
  { key: 'freightTerms', label: 'Freight terms' },
  { key: 'creditDays', label: 'Credit days' },
];

const live = (j: Rec) => j && !j.deleted_at && !j.deletedAt && s(j.status) !== 'cancelled';
const timeOf = (j: Rec) => { const d = parseManifestDate(j.createdDate || j.bookingDate || j.etd); return d ? d.getTime() : -Infinity; };

/** the most common non-empty value; a tie goes to the one seen first (the list is newest first) */
function mostCommon(values: string[]): string {
  const count = new Map<string, number>(); let best = ''; let bestN = 0;
  for (const v of values) if (v) count.set(v, (count.get(v) || 0) + 1);
  for (const v of values) { const n = v ? count.get(v)! : 0; if (n > bestN) { best = v; bestN = n; } }
  return best;
}

export function defaultsFor(partyId: string, st: { shipments: Rec[]; parties: Rec[] }): PartyDefaults | null {
  const id = s(partyId);
  const party = (st.parties || []).find(p => s(p.id) === id && !p.deleted_at);
  const jobs = (st.shipments || [])
    .map((j, i) => ({ j, i }))
    .filter(({ j }) => live(j) && (s(j.shipperId) === id || s(j.consigneeId) === id))
    .sort((a, b) => (timeOf(b.j) - timeOf(a.j)) || (b.i - a.i))
    .slice(0, 10).map(x => x.j);
  const values: Partial<Record<DefaultField, DefaultValue>> = {};
  const learnedFrom = `last ${jobs.length} job${jobs.length === 1 ? '' : 's'}`;
  const learn = (key: DefaultField, pick: (j: Rec) => string) => { const v = mostCommon(jobs.map(j => s(pick(j)))); if (v) values[key] = { value: v, from: learnedFrom }; };
  learn('counterPartyId', j => (s(j.shipperId) === id ? j.consigneeId : j.shipperId));
  learn('notifyPartyName', j => (/^same as consignee$/i.test(s(j.notifyPartyName)) ? '' : j.notifyPartyName));
  learn('polCode', j => j.polCode); learn('podCode', j => j.podCode); learn('fpodCode', j => j.fpodCode);
  learn('commodity', j => j.cargoDescription); learn('hsCode', j => j.hsCode);
  learn('equipmentType', j => s((j.containers || [])[0]?.equipmentType));
  learn('freeDays', j => (Number(j.freeDaysQty) > 0 ? String(Number(j.freeDaysQty)) : ''));
  learn('freightTerms', j => ((j.charges || []).length ? ((j.charges || []).some((c: Rec) => c.paymentTerm === 'Collect') ? 'Collect' : 'Prepaid') : ''));
  // saved on the party wins
  const saved: UsualDetails = (party?.usualDetails || {}) as UsualDetails;
  for (const { key } of USUAL_FIELDS) {
    const v = key === 'creditDays' ? (Number(party?.creditTermsDays) > 0 ? String(Number(party?.creditTermsDays)) : '') : s((saved as Rec)[key] === 0 ? '' : (saved as Rec)[key]);
    if (v) values[key] = { value: v, from: 'party settings' };
  }
  if (!Object.keys(values).length) return null;
  return { partyId: id, partyName: s(party?.name), jobCount: jobs.length, values };
}

export interface FillResult<K extends string> { patch: Partial<Record<K, string>>; before: Partial<Record<K, string>> }
/** fill only the fields that are empty now; never overwrite what a person typed */
export function fillEmpty<K extends string>(current: Record<K, string>, defaults: Partial<Record<K, string>>): FillResult<K> {
  const patch: Partial<Record<K, string>> = {}; const before: Partial<Record<K, string>> = {};
  for (const k of Object.keys(defaults) as K[]) {
    const v = s(defaults[k]);
    if (v && !s(current[k])) { patch[k] = v; before[k] = current[k] ?? ''; }
  }
  return { patch, before };
}
/** put back what the fill changed, except a field the person changed after the fill */
export function undoFill<K extends string>(now: Record<K, string>, fill: FillResult<K>): Record<K, string> {
  const out = { ...now };
  for (const k of Object.keys(fill.patch) as K[]) if (now[k] === fill.patch[k]) out[k] = (fill.before[k] ?? '') as string;
  return out;
}
export const filledNote = (partyName: string) => `Filled from ${partyName}'s usual details`;

/** rows for the party page's "Usual details" panel; "—" when a value is missing */
export function defaultsAsText(d: PartyDefaults | null, parties: Rec[]): Array<{ key: DefaultField; label: string; value: string; from: string }> {
  return USUAL_FIELDS.map(({ key, label }) => {
    const v = d?.values[key];
    if (!v) return { key, label, value: '—', from: '' };
    const value = key === 'counterPartyId' ? s((parties || []).find(p => s(p.id) === v.value)?.name) || '—' : v.value;
    return { key, label, value, from: v.from };
  });
}
