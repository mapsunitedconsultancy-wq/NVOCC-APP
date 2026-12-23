/**
 * Fix 9 C16: Container Control > Empty stock. Read from the same fleet rows (buildActiveFleetContainers over the company's
 * jobs), so the counts agree with the fleet table. No allocation workflow and no money.
 */
import React, { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { formatDateStandard, getSystemDate } from '../../utils/systemClock';
import { buildActiveFleetContainers } from '../../lib/containerFleet';
import { CONDITION_OPTIONS, DEPOT_NOT_SET, OWNERSHIP_OPTIONS, buildEmptyStock, emptyStockCsv, emptyStockTotals, filterEmptyStock } from '../../lib/emptyStock';
import type { ManagedContainer } from '../../data/container-control/types';

const sel = 'bg-[#16263F] border border-[#26395A] rounded-lg px-2 py-1.5 text-xs text-[#F4EFE6]';

export function useEmptyStock() {
  const { shipments, managedContainers, ddTariffs, mbls, hbls, sailings } = useApp();
  return useMemo(() => {
    const jobs = (shipments as any[]).filter(s => String(s.status || '').toLowerCase() !== 'cancelled');
    const fleet = buildActiveFleetContainers(jobs as any, managedContainers, ddTariffs, mbls as any[], hbls as any[], sailings as any[]);
    return { fleet, rows: buildEmptyStock(fleet as any[], getSystemDate()) };
  }, [shipments, managedContainers, ddTariffs, mbls, hbls, sailings]);
}

export const EmptyStockPanel: React.FC<{ onOpenBox?: (row: ManagedContainer) => void }> = ({ onOpenBox }) => {
  const { rows, fleet } = useEmptyStock();
  const [depot, setDepot] = useState('');
  const [sizeType, setSizeType] = useState('');
  const [ownership, setOwnership] = useState('');
  const [side, setSide] = useState('');
  const [q, setQ] = useState('');
  const shown = filterEmptyStock(rows, { depot, sizeType, ownership, side, q });
  const totals = emptyStockTotals(shown);
  const depots = [...new Set(rows.map(r => r.depot))].sort();
  const sizes = [...new Set(rows.map(r => r.sizeType))].sort();
  const download = () => {
    const csv = emptyStockCsv(shown, iso => formatDateStandard(iso));
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `empty-stock-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="space-y-4 text-xs" data-empty-stock>
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-bold text-xs text-[#F4EFE6] uppercase tracking-wider">Empty container stock</h3>
            <p className="text-[10px] text-[#A8A299]">Empties returned on an import (empty return / EIR In) or picked up for an export and not stuffed yet. Set ownership, depot and condition in the box's lifecycle window.</p>
          </div>
          <button type="button" onClick={download} disabled={shown.length === 0} data-empty-stock-csv className="px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] text-[#F4EFE6] font-bold inline-flex items-center gap-1.5 disabled:opacity-40">
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Container or job" className={`${sel} w-44`} data-empty-stock-search />
          <select value={depot} onChange={e => setDepot(e.target.value)} className={sel} data-empty-stock-depot>
            <option value="">All depots</option>
            {depots.map(d => <option key={d} value={d}>{d}</option>)}
          </select>
          <select value={sizeType} onChange={e => setSizeType(e.target.value)} className={sel}>
            <option value="">All sizes</option>
            {sizes.map(d => <option key={d} value={d}>{d}</option>)}
          </select>
          <select value={ownership} onChange={e => setOwnership(e.target.value)} className={sel}>
            <option value="">All ownership</option>
            {[...OWNERSHIP_OPTIONS, '—'].map(d => <option key={d} value={d}>{d === '—' ? 'Not set' : d}</option>)}
          </select>
          <select value={side} onChange={e => setSide(e.target.value)} className={sel}>
            <option value="">Import and export</option>
            <option value="Import return">Import return</option>
            <option value="Export pick-up">Export pick-up</option>
          </select>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="p-3 rounded-lg bg-[#16263F] border border-[#26395A]" data-empty-stock-by-depot>
            <span className="text-[10px] font-bold uppercase text-[#A8A299] block mb-1">By depot</span>
            {totals.byDepot.length === 0 ? <span className="text-[#6E6A64]">—</span> : totals.byDepot.map(t => (
              <div key={t.key} className="flex justify-between font-mono"><span className={t.key === DEPOT_NOT_SET ? 'text-amber-300' : 'text-[#F4EFE6]'}>{t.key}</span><span className="text-[#E88B2A] font-bold">{t.count}</span></div>
            ))}
          </div>
          <div className="p-3 rounded-lg bg-[#16263F] border border-[#26395A]" data-empty-stock-by-size>
            <span className="text-[10px] font-bold uppercase text-[#A8A299] block mb-1">By size / type</span>
            {totals.bySize.length === 0 ? <span className="text-[#6E6A64]">—</span> : totals.bySize.map(t => (
              <div key={t.key} className="flex justify-between font-mono"><span className="text-[#F4EFE6]">{t.key}</span><span className="text-[#E88B2A] font-bold">{t.count}</span></div>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-x-auto">
        <table className="w-full text-left min-w-[900px]">
          <thead className="bg-[#16263F] text-[#A8A299] text-[10px] font-bold border-b border-[#26395A]">
            <tr>
              <th className="p-3">Container</th>
              <th className="p-3">Size / type</th>
              <th className="p-3">Side</th>
              <th className="p-3">Ownership</th>
              <th className="p-3">Depot</th>
              <th className="p-3">Since</th>
              <th className="p-3 text-right">Days idle</th>
              <th className="p-3">Condition</th>
              <th className="p-3">Last job</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1C2D4A] font-mono">
            {shown.length === 0 && (
              <tr><td colSpan={9} className="p-4 text-center font-sans text-[11px] text-[#6E6A64]">{rows.length === 0 ? 'No empty containers in stock. A box appears here after its empty return (import) or empty pick-up (export) is recorded.' : 'No empty boxes match these filters.'}</td></tr>
            )}
            {shown.map(r => (
              <tr key={r.containerNumber} data-empty-stock-row={r.containerNumber} className="hover:bg-[#16263F]/40">
                <td className="p-3 font-bold text-[#E88B2A]">
                  {onOpenBox ? <button type="button" className="hover:underline" onClick={() => { const row = fleet.find(f => f.id === r.rowId); if (row) onOpenBox(row); }}>{r.containerNumber}</button> : r.containerNumber}
                </td>
                <td className="p-3 text-[#F4EFE6]">{r.sizeType}</td>
                <td className="p-3 font-sans text-[#A8A299]">{r.side}</td>
                <td className="p-3 text-[#F4EFE6]">{r.ownership}</td>
                <td className={`p-3 font-sans ${r.depotSet ? 'text-[#F4EFE6]' : 'text-amber-300'}`}>{r.depot}</td>
                <td className="p-3 text-[#A8A299]">{r.sinceIso ? formatDateStandard(r.sinceIso) : '—'}</td>
                <td className="p-3 text-right font-bold text-[#F4EFE6]">{r.daysIdle === null ? '—' : `${r.daysIdle}d`}</td>
                <td className="p-3 font-sans text-[#A8A299]">{r.condition}</td>
                <td className="p-3 text-[#A8A299]">{r.lastJob}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

/** Lifecycle window: ownership, depot (Party Master CFS operators or typed) and condition of the box. */
export const ContainerDetailsEditor: React.FC<{ row: ManagedContainer }> = ({ row }) => {
  const { parties, updateContainerDetails, currentUser } = useApp();
  const [ownership, setOwnership] = useState<string>(row.ownership || '');
  const [depotName, setDepotName] = useState<string>(row.depotName || '');
  const [condition, setCondition] = useState<string>(row.condition || '');
  const depots = (parties as any[]).filter(p => p.type === 'CFS Operator' && !p.archived);
  const readOnly = currentUser?.role === 'customer';
  return (
    <div className="p-3 rounded-xl bg-[#16263F] border border-[#26395A] space-y-2 text-xs" data-container-details>
      <span className="text-[10px] font-bold uppercase tracking-wider text-[#A8A299] block">Ownership, depot &amp; condition (empty stock)</span>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <label className="block">
          <span className="text-[#A8A299] block mb-0.5">Ownership</span>
          <select value={ownership} onChange={e => setOwnership(e.target.value)} className={`${sel} w-full`} data-container-ownership>
            <option value="">Not set</option>
            {OWNERSHIP_OPTIONS.map(o => <option key={o} value={o}>{o}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="text-[#A8A299] block mb-0.5">Depot</span>
          <input list={`depots-${row.id}`} value={depotName} onChange={e => setDepotName(e.target.value)} placeholder="Pick a CFS / depot or type" className={`${sel} w-full`} data-container-depot />
          <datalist id={`depots-${row.id}`}>{depots.map(p => <option key={p.id} value={p.name} />)}</datalist>
        </label>
        <label className="block">
          <span className="text-[#A8A299] block mb-0.5">Condition</span>
          <select value={condition} onChange={e => setCondition(e.target.value)} className={`${sel} w-full`} data-container-condition>
            <option value="">Not set</option>
            {CONDITION_OPTIONS.map(o => <option key={o} value={o}>{o}</option>)}
          </select>
        </label>
      </div>
      <div className="flex justify-end">
        <button
          type="button"
          data-container-details-save
          disabled={readOnly}
          title={readOnly ? 'A customer login cannot change container records' : 'Save ownership, depot and condition'}
          onClick={() => {
            const party = depots.find(p => p.name.trim().toLowerCase() === depotName.trim().toLowerCase());
            updateContainerDetails(row, { ownership: (ownership || undefined) as any, depotName, depotPartyId: party?.id, condition: (condition || undefined) as any });
          }}
          className="px-3 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold disabled:opacity-40"
        >
          Save details
        </button>
      </div>
    </div>
  );
};
