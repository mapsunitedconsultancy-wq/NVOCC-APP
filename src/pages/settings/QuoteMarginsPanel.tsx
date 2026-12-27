import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { can, canViewFinancialMetrics, cannotReason } from '../../utils/rbac';
import { PortSelect } from '../../components/common/PortSelect';
import type { PortEntry } from '../../lib/portList';
import type { QuoteMarginRules } from '../../lib/fix13Types';

export const MARGIN_EQUIPMENT = ["20'GP", "40'GP", "40'HC", "45'HC", "20'RF", "40'RF"];
const field = 'bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono disabled:opacity-60 min-h-9';
const btn = 'px-4 py-2 min-h-9 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold disabled:opacity-40 disabled:cursor-not-allowed';

/** Fix 13 E4: the margin the Rate desk adds per container (USD). Customer rule first, then lane, then the default. */
export const QuoteMarginsPanel: React.FC = () => {
  const { quoteMarginRules, updateQuoteMarginRules, parties, currentUser, showToast } = useApp();
  const canEdit = can(currentUser, 'settings.edit');
  const reason = canEdit ? '' : cannotReason(currentUser, 'settings.edit');
  const [defaults, setDefaults] = useState<Record<string, string>>({});
  const [kind, setKind] = useState<'lane' | 'customer'>('lane');
  const [pol, setPol] = useState<PortEntry | null>(null);
  const [pod, setPod] = useState<PortEntry | null>(null);
  const [customer, setCustomer] = useState('');
  const [equipment, setEquipment] = useState("40'HC");
  const [amount, setAmount] = useState('');
  if (!canViewFinancialMetrics(currentUser?.role)) return <p className="text-amber-300 text-xs">Margins are shown only to roles that may see profit figures.</p>;

  const rules = quoteMarginRules || {};
  const special = Object.entries(rules).filter(([k, v]) => !k.startsWith('default|') && v !== null && v !== undefined);
  const label = (k: string) => {
    const [t, a, b, c] = k.split('|');
    return t === 'lane' ? `Lane ${a} → ${b}, ${c}` : `Customer ${parties.find(p => p.id === a)?.name || a}, ${b}`;
  };
  const num = (v: string): number | null | undefined => { const n = Number(v); return v.trim() === '' ? null : Number.isFinite(n) && n >= 0 ? n : undefined; };
  const saveDefaults = () => {
    const u: QuoteMarginRules = {};
    for (const [eq, v] of Object.entries(defaults)) { const n = num(v); if (n === undefined) { showToast('error', 'Check the margin', `"${v}" is not a number.`); return; } u[`default|${eq}`] = n; }
    if (updateQuoteMarginRules(u)) { setDefaults({}); showToast('success', 'Margins saved', 'New quotes from the Rate desk use them.'); }
  };
  const addRule = () => {
    const n = num(amount);
    if (n === null || n === undefined) { showToast('error', 'Check the margin', 'Type the margin in USD per container.'); return; }
    if (kind === 'lane' && (!pol?.code || !pod?.code)) { showToast('error', 'Choose the lane', 'Pick both ports.'); return; }
    if (kind === 'customer' && !customer) { showToast('error', 'Choose the customer', 'Pick the customer this margin is for.'); return; }
    const key = kind === 'lane' ? `lane|${pol!.code}|${pod!.code}|${equipment}` : `customer|${customer}|${equipment}`;
    if (updateQuoteMarginRules({ [key]: n })) { setAmount(''); showToast('success', 'Margin rule saved', `${label(key)}: USD ${n} per container.`); }
  };

  return (
    <div className="space-y-4" data-quote-margins>
      <p className="text-[#A8A299]">The margin added to the shipping line's rate when you press "Quote this" on the Rates tab. A customer's own margin wins, then the lane's, then the default. Blank means the quote starts at cost.</p>
      {!canEdit && <p className="text-[11px] text-amber-300">{reason}</p>}
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
        <span className="font-bold text-sm text-[#F4EFE6]">Default margin per container (USD)</span>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {MARGIN_EQUIPMENT.map(eq => (
            <label key={eq} className="space-y-1"><span className="text-[#A8A299]">{eq}</span>
              <input inputMode="decimal" placeholder="—" aria-label={`Default margin ${eq}`} disabled={!canEdit} value={defaults[eq] ?? (rules[`default|${eq}`] ?? '')} onChange={e => setDefaults(p => ({ ...p, [eq]: e.target.value }))} className={`${field} w-full`} />
            </label>
          ))}
        </div>
        <button type="button" onClick={saveDefaults} disabled={!canEdit || !Object.keys(defaults).length} title={reason} className={btn}>Save default margins</button>
      </div>
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
        <span className="font-bold text-sm text-[#F4EFE6]">Special margins</span>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
          <label className="space-y-1"><span className="text-[#A8A299]">For</span><select value={kind} disabled={!canEdit} onChange={e => setKind(e.target.value as any)} className={`${field} w-full`}><option value="lane">A lane</option><option value="customer">A customer</option></select></label>
          {kind === 'lane' ? (<>
            <div className="space-y-1"><span className="text-[#A8A299]">POL</span><PortSelect value={pol?.code || ''} onChange={setPol} kinds={['Seaport']} className={`${field} w-full`} /></div>
            <div className="space-y-1"><span className="text-[#A8A299]">POD</span><PortSelect value={pod?.code || ''} onChange={setPod} kinds={['Seaport']} className={`${field} w-full`} /></div>
          </>) : (
            <label className="space-y-1 sm:col-span-1 lg:col-span-2"><span className="text-[#A8A299]">Customer</span><select value={customer} onChange={e => setCustomer(e.target.value)} className={`${field} w-full`}><option value="">— Choose —</option>{parties.filter(p => !p.deleted_at && !p.isSelf && p.type !== 'Carrier').map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          )}
          <label className="space-y-1"><span className="text-[#A8A299]">Container</span><select value={equipment} onChange={e => setEquipment(e.target.value)} className={`${field} w-full`}>{MARGIN_EQUIPMENT.map(e => <option key={e}>{e}</option>)}</select></label>
          <label className="space-y-1"><span className="text-[#A8A299]">USD per container</span><input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') addRule(); }} className={`${field} w-full`} /></label>
          <button type="button" onClick={addRule} disabled={!canEdit} title={reason} className={btn}>Add</button>
        </div>
        {special.length === 0 ? <p className="text-[#A8A299]">No special margins. The default is used everywhere.</p> : (
          <ul className="divide-y divide-[#1C2D4A]">{special.map(([k, v]) => (
            <li key={k} className="py-2 flex items-center justify-between gap-3"><span className="text-[#F4EFE6]">{label(k)}</span><span className="flex items-center gap-3"><span className="font-mono font-bold text-emerald-300">USD {v}</span>
              <button type="button" disabled={!canEdit} title={reason} onClick={() => { if (updateQuoteMarginRules({ [k]: null })) showToast('info', 'Margin rule removed', label(k)); }} className="text-rose-300 underline disabled:opacity-40">Remove</button></span></li>
          ))}</ul>
        )}
      </div>
    </div>
  );
};
