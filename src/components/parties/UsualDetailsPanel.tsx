/**
 * Fix 15b E2: the party's usual details: learned from its last jobs, or saved here (saved wins). The booking wizard
 * and the quote form fill only EMPTY fields from them. Edit saves on the party record (an existing saved list).
 */
import React, { useMemo, useState } from 'react';
import type { Party, Shipment } from '../../types';
import { defaultsAsText, defaultsFor, type UsualDetails } from '../../lib/partyDefaults';

const field = 'w-full bg-[#16263F] border border-[#26395A] rounded-lg px-2 py-1.5 text-[#F4EFE6] text-xs min-h-[36px]';

export const UsualDetailsPanel: React.FC<{ party: Party; parties: Party[]; shipments: Shipment[]; canEdit: boolean; onSave: (d: UsualDetails) => void }> = ({ party, parties, shipments, canEdit, onSave }) => {
  const defaults = useMemo(() => defaultsFor(party.id, { shipments: shipments as any[], parties: parties as any[] }), [party, parties, shipments]);
  const rows = defaultsAsText(defaults, parties as any[]);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<UsualDetails>({});
  const counterParties = parties.filter(p => !p.deleted_at && p.id !== party.id && (p.type === 'Shipper' || p.type === 'Consignee'));
  const start = () => { setForm({ ...(party.usualDetails || {}) }); setEditing(true); };
  const set = (k: keyof UsualDetails, v: string) => setForm(f => ({ ...f, [k]: k === 'freeDays' ? (v === '' ? undefined : Math.max(0, Math.round(Number(v) || 0))) : (v.trim() === '' ? undefined : (k.endsWith('Code') ? v.trim().toUpperCase() : v)) }));
  const save = () => {
    const clean: UsualDetails = {};
    for (const [k, v] of Object.entries(form)) if (v !== undefined && v !== '' && !(k === 'freeDays' && !v)) (clean as any)[k] = v;
    onSave(clean); setEditing(false);
  };
  return (
    <div data-usual-details className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2 mt-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-bold uppercase tracking-wider text-[#E88B2A]">Usual details</span>
        {canEdit && !editing && <button type="button" onClick={start} className="text-[11px] font-semibold text-[#E88B2A] underline underline-offset-2 min-h-[32px]">Edit</button>}
      </div>
      <p className="text-[10px] text-[#6E6A64]">New bookings and quotes for this party fill only empty fields with these. Saved here wins over what is learned from the last jobs.</p>
      {!editing ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1">
          {rows.map(r => (
            <div key={r.key} className="flex justify-between gap-2 text-xs">
              <span className="text-[#A8A299]">{r.label}</span>
              <span className="text-[#F4EFE6] text-right">{r.value}{r.from && <span className="block text-[10px] text-[#6E6A64]">from {r.from}</span>}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="space-y-1"><span className="text-[#A8A299] text-[11px]">Usual consignee / shipper</span>
              <select aria-label="Usual counter-party" value={form.counterPartyId || ''} onChange={e => set('counterPartyId', e.target.value)} className={field}>
                <option value="">— Learn from jobs —</option>
                {counterParties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            {([['notifyPartyName', 'Notify party'], ['polCode', 'POL (code)'], ['podCode', 'POD (code)'], ['fpodCode', 'Final POD (code)'], ['commodity', 'Commodity'], ['hsCode', 'HS code'], ['equipmentType', 'Container (e.g. 40\'HC)']] as Array<[keyof UsualDetails, string]>).map(([k, label]) => (
              <label key={k} className="space-y-1"><span className="text-[#A8A299] text-[11px]">{label}</span>
                <input aria-label={label} value={String(form[k] ?? '')} onChange={e => set(k, e.target.value)} placeholder="Learn from jobs" className={field} />
              </label>
            ))}
            <label className="space-y-1"><span className="text-[#A8A299] text-[11px]">Free days</span>
              <input aria-label="Free days" type="number" min={0} value={form.freeDays ?? ''} onChange={e => set('freeDays', e.target.value)} placeholder="Learn from jobs" className={field} />
            </label>
            <label className="space-y-1"><span className="text-[#A8A299] text-[11px]">Freight terms</span>
              <select aria-label="Freight terms" value={form.freightTerms || ''} onChange={e => set('freightTerms', e.target.value)} className={field}>
                <option value="">— Learn from jobs —</option><option value="Prepaid">Prepaid</option><option value="Collect">Collect</option>
              </select>
            </label>
          </div>
          <p className="text-[10px] text-[#6E6A64]">Credit days are set in Edit Party.</p>
          <div className="flex gap-2 justify-end">
            <button type="button" onClick={() => setEditing(false)} className="px-3 py-1.5 rounded-lg bg-[#16263F] border border-[#26395A] text-[#A8A299] font-semibold min-h-[36px]">Cancel</button>
            <button type="button" onClick={save} className="px-3 py-1.5 rounded-lg bg-[#E88B2A] text-[#0A1628] font-bold min-h-[36px]">Save usual details</button>
          </div>
        </div>
      )}
    </div>
  );
};

export default UsualDetailsPanel;
