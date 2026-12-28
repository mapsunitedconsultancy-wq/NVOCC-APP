/**
 * Round 11c fix 5 (B4): the company's own D&D tariffs. Super Admin adds, edits and removes a tariff per shipping line + port +
 * container size + import/export (free days, then a charge per day for each band, in INR or USD). The built-in list below it is
 * read-only and is used only when the company has no tariff of its own for that line and port.
 */
import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { Modal } from '../common/Modal';
import { formatINR } from '../../utils/formatters';
import { DD_TARIFFS, IMPORT_FREE_TIME_NOTE, builtInTariffAsResolved, tariffAfterRemoveText, type CompanyDdTariff, type CompanyDdSlab, type CompanyDdDirection } from '../../lib/ddTariffs';
import { lineKey, lineOptions, STANDARD_LINES } from '../../lib/mblCarriers';
import { can, cannotReason, permissionButtonProps } from '../../utils/rbac';
import { formatDateStandard } from '../../utils/systemClock';
import { Plus, Pencil, Trash2, Lock } from 'lucide-react';

const money = (ccy: 'INR' | 'USD', n: number) => (ccy === 'USD' ? `$${n.toLocaleString('en-IN')}` : formatINR(n));

export function bandText(ccy: 'INR' | 'USD', b: CompanyDdSlab): string {
  const range = b.toDay === null ? `${b.fromDay}+` : b.fromDay === b.toDay ? `${b.fromDay}` : `${b.fromDay}–${b.toDay}`;
  return `Day ${range}: ${money(ccy, b.ratePerDay)}/d`;
}

const emptyTariff = (): CompanyDdTariff => ({
  // Fix 14 T3: nothing chosen for the person (it started on Maersk, Mundra, 7 free days)
  id: '', line: '', port: '', size: '40', direction: 'Import Demurrage', freeDays: '' as any, currency: 'INR',
  slabs: [{ fromDay: 1, toDay: 5, ratePerDay: 0 }, { fromDay: 6, toDay: null, ratePerDay: 0 }],
});

export const DdTariffManager: React.FC = () => {
  const { parties, ddTariffs, saveDdTariff, removeDdTariff, currentUser, firmDetails, updateFirmDetails } = useApp();
  // Fix 11 G1 / G2: the company's D&D settings need settings.edit (custom roles included), never a role name
  const isAdmin = can(currentUser, 'settings.edit');
  const freeTimeMode: 'combined' | 'split' = (firmDetails as any).importFreeTimeMode === 'split' ? 'split' : 'combined';
  const freeTimeConfirmedAt = String((firmDetails as any).importFreeTimeConfirmedAt || '');
  const setFreeTimeMode = (mode: 'combined' | 'split') => {
    if (!isAdmin || mode === freeTimeMode) return;
    // a change of mode is a new choice: it is DRAFT again until confirmed
    updateFirmDetails({ importFreeTimeMode: mode, importFreeTimeConfirmedAt: '', importFreeTimeConfirmedBy: '' } as any);
  };
  const confirmFreeTimeMode = () => {
    if (!isAdmin) return;
    updateFirmDetails({ importFreeTimeMode: freeTimeMode, importFreeTimeConfirmedAt: new Date().toISOString(), importFreeTimeConfirmedBy: currentUser.name || currentUser.email || '' } as any);
  };
  const [editing, setEditing] = useState<CompanyDdTariff | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lines = lineOptions(parties, editing?.line && !STANDARD_LINES.some(o => lineKey(o.scac) === lineKey(editing.line)) ? { name: editing.lineName || editing.line } : null);
  const lineOf = (t: { line: string; lineName?: string }) => lines.find(o => lineKey(o.scac || o.name) === lineKey(t.line) || lineKey(o.name) === lineKey(t.lineName || t.line));
  const [confirmRemove, setConfirmRemove] = useState<CompanyDdTariff | null>(null);

  const startNew = () => { setError(null); setEditing({ ...emptyTariff(), id: `ddt-${Date.now()}` }); };
  const startEdit = (t: CompanyDdTariff) => { setError(null); setEditing({ ...t, slabs: t.slabs.map(b => ({ ...b })) }); };

  const setBand = (i: number, patch: Partial<CompanyDdSlab>) =>
    setEditing(prev => prev ? { ...prev, slabs: prev.slabs.map((b, idx) => idx === i ? { ...b, ...patch } : b) } : prev);

  const addBand = () => setEditing(prev => {
    if (!prev) return prev;
    const last = prev.slabs[prev.slabs.length - 1];
    const from = last ? (last.toDay === null ? last.fromDay + 1 : last.toDay + 1) : 1;
    const slabs = prev.slabs.map((b, i) => i === prev.slabs.length - 1 && b.toDay === null ? { ...b, toDay: from - 1 } : b);
    return { ...prev, slabs: [...slabs, { fromDay: from, toDay: null, ratePerDay: 0 }] };
  });

  const removeBand = (i: number) => setEditing(prev => {
    if (!prev || prev.slabs.length <= 1) return prev;
    const kept = prev.slabs.filter((_, idx) => idx !== i);
    // keep the bands joined end to start
    let next = 1;
    const joined = kept.map((b, idx) => {
      const from = next;
      const to = idx === kept.length - 1 ? null : (b.toDay === null ? from : Math.max(from, b.toDay));
      next = (to ?? from) + 1;
      return { ...b, fromDay: from, toDay: to };
    });
    return { ...prev, slabs: joined };
  });

  const save = () => {
    if (!editing) return;
    const result = saveDdTariff(editing);
    if (result) setError(result);
    else { setEditing(null); setError(null); }
  };

  return (
    <div className="space-y-4">
      {/* Fix 11 E6: how import free time runs (one company setting, saved with the company profile) */}
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 shadow-sm space-y-2" data-import-free-time>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-bold text-xs text-[#F4EFE6] uppercase tracking-wider">Import free time</h3>
            <p className="text-[10px] text-[#A8A299] mt-0.5">The day the clock starts is day 1. A day is charged once it is over; the day the box comes back empty is not charged.</p>
          </div>
          {!freeTimeConfirmedAt && <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-950 text-amber-300 border border-amber-800" data-free-time-draft>DRAFT</span>}
        </div>
        <div className="flex flex-wrap gap-2 text-[11px]">
          <label className={`flex items-start gap-2 px-3 py-2 rounded-lg border ${freeTimeMode === 'combined' ? 'border-[#E88B2A] bg-[#16263F]' : 'border-[#26395A]'}`} title={isAdmin ? '' : cannotReason(currentUser, 'settings.edit')}>
            <input type="radio" name="importFreeTimeMode" checked={freeTimeMode === 'combined'} disabled={!isAdmin} onChange={() => setFreeTimeMode('combined')} />
            <span><b className="text-[#F4EFE6]">Combined (one clock)</b><span className="block text-[#A8A299]">From the arrival to the empty return; the free days are given once.</span></span>
          </label>
          <label className={`flex items-start gap-2 px-3 py-2 rounded-lg border ${freeTimeMode === 'split' ? 'border-[#E88B2A] bg-[#16263F]' : 'border-[#26395A]'}`} title={isAdmin ? '' : cannotReason(currentUser, 'settings.edit')}>
            <input type="radio" name="importFreeTimeMode" checked={freeTimeMode === 'split'} disabled={!isAdmin} onChange={() => setFreeTimeMode('split')} />
            <span><b className="text-[#F4EFE6]">Split (two clocks)</b><span className="block text-[#A8A299]">Port demurrage (arrival to gate-out) and line detention (gate-out to empty return), each with its own free days.</span></span>
          </label>
        </div>
        <p className="text-[10px] text-amber-300/90">DRAFT: {IMPORT_FREE_TIME_NOTE}</p>
        {freeTimeConfirmedAt ? (
          <p className="text-[10px] text-[#A8A299]" data-free-time-confirmed>Confirmed by {(firmDetails as any).importFreeTimeConfirmedBy || '—'} on {formatDateStandard(freeTimeConfirmedAt)}.</p>
        ) : (
          <button type="button" onClick={confirmFreeTimeMode} {...permissionButtonProps(currentUser, 'settings.edit')} className="px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] text-[#F4EFE6] text-[11px] font-semibold disabled:opacity-50" data-confirm-free-time>
            Confirm this setting with our shipping lines
          </button>
        )}
      </div>
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden shadow-sm">
        <div className="p-4 border-b border-[#1C2D4A] bg-[#16263F] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-bold text-xs text-[#F4EFE6] uppercase tracking-wider">Your D&amp;D Tariffs</h3>
            <p className="text-[10px] text-[#A8A299] mt-0.5">Enter your own rates from the shipping line's tariff. Free days typed on a booking or container win; otherwise these rates are used. Days are counted after free time.</p>
          </div>
          {/* Fix 11 G3: shown to everyone, disabled with the reason when the user cannot change tariffs */}
          <button type="button" onClick={startNew} {...permissionButtonProps(currentUser, 'settings.edit')} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs disabled:opacity-50 disabled:cursor-not-allowed">
            {isAdmin ? <Plus className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />} Add Tariff
          </button>
        </div>
        {ddTariffs.length === 0 ? (
          <p className="p-4 text-[11px] text-[#A8A299]">No tariffs of your own yet. The built-in rows below are examples only and are never used for a charge.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-[#16263F]/50 text-[#A8A299] font-bold border-b border-[#26395A]">
                <tr>
                  <th className="p-2.5">Line</th><th className="p-2.5">Port</th><th className="p-2.5">Size</th><th className="p-2.5">Trade</th>
                  <th className="p-2.5 text-center">Free Days</th><th className="p-2.5">Charge per day</th><th className="p-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C2D4A] font-mono">
                {ddTariffs.map(t => (
                  <tr key={t.id} className="hover:bg-[#16263F]/40">
                    <td className="p-2.5 font-sans font-bold text-[#F4EFE6]">{t.lineName || lineOf(t)?.name || t.line}</td>
                    <td className="p-2.5 text-sky-400">{t.port}</td>
                    <td className="p-2.5 text-[#A8A299]">{t.size}'</td>
                    <td className="p-2.5 font-sans text-[#A8A299]">{t.direction}</td>
                    <td className="p-2.5 text-center font-bold text-emerald-400">{t.freeDays} Days</td>
                    <td className="p-2.5 text-[#F4EFE6]">{t.slabs.map(b => bandText(t.currency, b)).join(' · ')}</td>
                    <td className="p-2.5 text-right whitespace-nowrap">
                      <button type="button" onClick={() => startEdit(t)} {...permissionButtonProps(currentUser, 'settings.edit')} title={isAdmin ? 'Edit tariff' : cannotReason(currentUser, 'settings.edit')} className="p-1.5 rounded bg-[#16263F] border border-[#26395A] text-[#A8A299] hover:text-[#F4EFE6] mr-1 disabled:opacity-40"><Pencil className="w-3 h-3" /></button>
                      <button type="button" onClick={() => setConfirmRemove(t)} {...permissionButtonProps(currentUser, 'settings.edit')} title={isAdmin ? 'Remove tariff' : cannotReason(currentUser, 'settings.edit')} className="p-1.5 rounded bg-[#16263F] border border-[#26395A] text-rose-400 hover:text-rose-300 disabled:opacity-40"><Trash2 className="w-3 h-3" /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden shadow-sm">
        <div className="p-4 border-b border-[#1C2D4A] bg-[#16263F]">
          <h3 className="font-bold text-xs text-[#F4EFE6] uppercase tracking-wider" data-dd-examples>Examples (not used)</h3>
          <p className="text-[10px] text-[#A8A299] mt-0.5">Sample rows to show how a tariff looks. They are never used for a charge: a box is charged only from a tariff you add above.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[11px]">
            <thead className="bg-[#16263F]/50 text-[#A8A299] font-bold border-b border-[#26395A]">
              <tr><th className="p-2.5">Line / SCAC</th><th className="p-2.5">Port</th><th className="p-2.5">Size</th><th className="p-2.5 text-center">Free Days</th><th className="p-2.5">Charge per day</th></tr>
            </thead>
            <tbody className="divide-y divide-[#1C2D4A] font-mono">
              {DD_TARIFFS.map(row => {
                const t = builtInTariffAsResolved(row);
                return (
                  <tr key={row.id} className="hover:bg-[#16263F]/40">
                    <td className="p-2.5 font-sans font-bold text-[#F4EFE6]">{row.line}</td>
                    <td className="p-2.5 text-sky-400">{row.port}</td>
                    <td className="p-2.5 text-[#A8A299]">{row.containerType}'</td>
                    <td className="p-2.5 text-center font-bold text-emerald-400">{row.freeDays} Days</td>
                    <td className="p-2.5 text-[#F4EFE6]">{t.slabs.map(b => bandText('INR', b)).join(' · ')}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <Modal isOpen={Boolean(editing)} onClose={() => setEditing(null)} title={editing && ddTariffs.some(t => t.id === editing.id) ? 'Edit D&D Tariff' : 'Add D&D Tariff'} subtitle="Per shipping line, port, container size and trade" maxWidth="2xl">
        {editing && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <label className="block"><span className="text-[10px] font-bold text-[#A8A299] uppercase block mb-1">Shipping line</span>
                <select value={lineOf(editing)?.name || ''} data-dd-line onChange={e => { const o = lines.find(x => x.name === e.target.value); setEditing({ ...editing, line: o ? o.scac || o.name : '', lineName: o?.name }); }} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-[#F4EFE6]">
                  <option value="">Choose the line</option>
                  {lines.map(o => <option key={o.name} value={o.name}>{o.name}{o.scac ? ` (${o.scac})` : ''}</option>)}
                </select></label>
              <label className="block"><span className="text-[10px] font-bold text-[#A8A299] uppercase block mb-1">Port code</span>
                <input list="dd-ports" value={editing.port} onChange={e => setEditing({ ...editing, port: e.target.value.toUpperCase() })} placeholder="INMUN" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 font-mono text-[#F4EFE6]" />
                <datalist id="dd-ports"><option value="INMUN">Mundra</option><option value="INIXY">Kandla</option><option value="INNSA">Nhava Sheva</option><option value="INPAV">Pipavav</option></datalist></label>
              <label className="block"><span className="text-[10px] font-bold text-[#A8A299] uppercase block mb-1">Container size</span>
                <select value={editing.size} onChange={e => setEditing({ ...editing, size: e.target.value as '20' | '40' })} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-[#F4EFE6]">
                  <option value="20">20'</option><option value="40">40' / 40'HC</option></select></label>
              <label className="block"><span className="text-[10px] font-bold text-[#A8A299] uppercase block mb-1">Trade / Clock</span>
                <select value={editing.direction} onChange={e => setEditing({ ...editing, direction: e.target.value as CompanyDdDirection })} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-[#F4EFE6]">
                  <option value="Import Demurrage">Import Demurrage</option>
                  <option value="Import Detention">Import Detention</option>
                  <option value="Export Detention">Export Detention</option>
                  {editing.direction === 'Import' && <option value="Import">Import (Legacy)</option>}
                  {editing.direction === 'Export' && <option value="Export">Export (Legacy)</option>}
                </select></label>
              <label className="block"><span className="text-[10px] font-bold text-[#A8A299] uppercase block mb-1">Free days</span>
                <input type="number" min={0} value={editing.freeDays} onChange={e => setEditing({ ...editing, freeDays: e.target.value === '' ? ('' as any) : Number(e.target.value) })} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 font-mono text-[#F4EFE6]" /></label>
              <label className="block"><span className="text-[10px] font-bold text-[#A8A299] uppercase block mb-1">Currency</span>
                <select value={editing.currency} onChange={e => setEditing({ ...editing, currency: e.target.value as 'INR' | 'USD' })} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-[#F4EFE6]">
                  <option value="INR">INR (₹)</option><option value="USD">USD ($)</option></select></label>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-bold text-[#A8A299] uppercase">Charge per day, after the free days</span>
                <button type="button" onClick={addBand} className="text-[10px] font-bold text-[#E88B2A] hover:underline">+ Add band</button>
              </div>
              <div className="space-y-1.5">
                {editing.slabs.map((b, i) => (
                  <div key={i} className="grid grid-cols-[auto_1fr_1fr_1fr_auto] items-center gap-2">
                    <span className="text-[10px] text-[#A8A299] font-mono">Days</span>
                    <input type="number" min={1} value={b.fromDay} readOnly className="bg-[#16263F]/60 border border-[#26395A] rounded-lg px-2 py-1.5 font-mono text-[#A8A299]" />
                    <input type="number" min={b.fromDay} value={b.toDay ?? ''} placeholder="and above" onChange={e => setBand(i, { toDay: e.target.value === '' ? null : Number(e.target.value) })}
                      className="bg-[#16263F] border border-[#26395A] rounded-lg px-2 py-1.5 font-mono text-[#F4EFE6]" />
                    <input type="number" min={0} value={b.ratePerDay} onChange={e => setBand(i, { ratePerDay: Number(e.target.value) })} placeholder={`per day (${editing.currency})`}
                      className="bg-[#16263F] border border-[#26395A] rounded-lg px-2 py-1.5 font-mono text-[#F4EFE6]" />
                    <button type="button" onClick={() => removeBand(i)} disabled={editing.slabs.length <= 1} className="p-1.5 text-rose-400 disabled:opacity-30"><Trash2 className="w-3 h-3" /></button>
                  </div>
                ))}
              </div>
              <p className="text-[10px] text-[#6E6A64] mt-1">Day 1 is the first day after free time. Leave the last "to" empty for "and above".</p>
            </div>
            {error && <p className="text-[11px] text-rose-400 font-semibold">{error}</p>}
            <div className="flex justify-end gap-2 pt-2 border-t border-[#1C2D4A]">
              <button type="button" onClick={() => setEditing(null)} className="px-3 py-1.5 rounded-lg bg-[#16263F] border border-[#26395A] text-[#F4EFE6] font-semibold">Cancel</button>
              <button type="button" onClick={save} className="px-4 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold">Save Tariff</button>
            </div>
          </div>
        )}
      </Modal>

      <Modal isOpen={Boolean(confirmRemove)} onClose={() => setConfirmRemove(null)} title="Remove this tariff?" maxWidth="md">
        {confirmRemove && (
          <div className="space-y-3 text-xs">
            <p className="text-[#F4EFE6]">{confirmRemove.direction} tariff for {confirmRemove.line} at {confirmRemove.port} ({confirmRemove.size}'). {tariffAfterRemoveText(confirmRemove, ddTariffs.filter(t => t.id !== confirmRemove.id))}</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmRemove(null)} className="px-3 py-1.5 rounded-lg bg-[#16263F] border border-[#26395A] text-[#F4EFE6] font-semibold">Keep it</button>
              <button type="button" onClick={() => { removeDdTariff(confirmRemove.id); setConfirmRemove(null); }} className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold">Remove</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
