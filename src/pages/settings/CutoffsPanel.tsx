import React, { useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { can, cannotReason } from '../../utils/rbac';
import { canonicalCarrierKey, canonicalCarrierName } from '../../lib/carrierLabel';
import type { CutoffSettings } from '../../lib/fix13Types';

const field = 'bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono disabled:opacity-60 min-h-9';

/** Fix 13 C4: the late SI fee of each shipping line, typed by the company. Blank = the board shows no fee. */
export const CutoffsPanel: React.FC = () => {
  const { cutoffSettings, updateCutoffSettings, parties, sailings, currentUser, showToast } = useApp();
  const canEdit = can(currentUser, 'settings.edit');
  const reason = canEdit ? '' : cannotReason(currentUser, 'settings.edit');
  const lines = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of parties) if (p.type === 'Carrier' && !p.deleted_at) m.set(canonicalCarrierKey(p.name, p.code), canonicalCarrierName(p.name, p.code));
    for (const s of sailings) if (s.carrierName) { const k = canonicalCarrierKey(s.carrierName); if (!m.has(k)) m.set(k, canonicalCarrierName(s.carrierName)); }
    for (const [k, v] of Object.entries(cutoffSettings || {})) { const key = k.replace(/^fee:/, ''); if (v && !m.has(key)) m.set(key, v.carrier); }
    return [...m].filter(([k]) => k).sort((a, b) => a[1].localeCompare(b[1]));
  }, [parties, sailings, cutoffSettings]);
  const [edits, setEdits] = useState<Record<string, { amount: string; currency: string }>>({});
  const rowOf = (k: string) => edits[k] || { amount: cutoffSettings?.[`fee:${k}`]?.amount ? String(cutoffSettings[`fee:${k}`]!.amount) : '', currency: cutoffSettings?.[`fee:${k}`]?.currency || 'USD' };
  const save = () => {
    const updates: CutoffSettings = {};
    for (const [k, e] of Object.entries(edits)) {
      const amount = Number(e.amount);
      if (e.amount.trim() && (!Number.isFinite(amount) || amount < 0)) { showToast('error', 'Check the fee', `"${e.amount}" is not a number.`); return; }
      updates[`fee:${k}`] = e.amount.trim() && amount > 0 ? { carrier: lines.find(l => l[0] === k)?.[1] || k, amount, currency: e.currency } : null;
    }
    if (updateCutoffSettings(updates)) { setEdits({}); showToast('success', 'Late SI fees saved', `${Object.keys(updates).length} shipping line${Object.keys(updates).length === 1 ? '' : 's'} updated.`); }
  };
  return (
    <div className="space-y-4" data-cutoffs-panel>
      <p className="text-[#A8A299]">Type what each shipping line charges for a late SI. The cut-off board then shows it next to a late SI. Leave it blank to show nothing.</p>
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
        {!canEdit && <p className="text-[11px] text-amber-300">{reason}</p>}
        {lines.length === 0 ? <p className="text-[#A8A299]">No shipping lines yet. Add one in Party Master (type Carrier).</p> : (
          <div className="overflow-x-auto"><table className="w-full text-left min-w-[24rem]">
            <thead className="text-[#A8A299]"><tr><th className="p-2">Shipping line</th><th className="p-2">Late SI fee</th><th className="p-2">Currency</th></tr></thead>
            <tbody>{lines.map(([k, name]) => { const r = rowOf(k); return (
              <tr key={k} className="border-t border-[#1C2D4A]">
                <td className="p-2 font-semibold text-[#F4EFE6]">{name}</td>
                <td className="p-2"><input aria-label={`Late SI fee ${name}`} inputMode="decimal" placeholder="—" disabled={!canEdit} value={r.amount} onChange={e => setEdits(p => ({ ...p, [k]: { ...r, amount: e.target.value } }))} className={`${field} w-28`} /></td>
                <td className="p-2"><select aria-label={`Currency ${name}`} disabled={!canEdit} value={r.currency} onChange={e => setEdits(p => ({ ...p, [k]: { ...r, currency: e.target.value } }))} className={field}>{['USD', 'INR', 'EUR', 'AED'].map(c => <option key={c}>{c}</option>)}</select></td>
              </tr>); })}</tbody>
          </table></div>
        )}
        <button type="button" onClick={save} disabled={!canEdit || !Object.keys(edits).length} title={reason} className="px-4 py-2 min-h-9 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold disabled:opacity-40 disabled:cursor-not-allowed">Save fees</button>
      </div>
    </div>
  );
};
