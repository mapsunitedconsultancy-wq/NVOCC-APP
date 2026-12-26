/**
 * Fix 9 C16: Container Control > Empty stock. Read from the same fleet rows (buildActiveFleetContainers over the company's
 * jobs), so the counts agree with the fleet table. No allocation workflow and no money.
 */
import React, { useMemo, useState } from 'react';
import { Download, Trash2, Plus, ArrowRightLeft } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { formatDateStandard, getSystemDate, getSystemDateISO } from '../../utils/systemClock';
import { buildActiveFleetContainers } from '../../lib/containerFleet';
import { CONDITION_OPTIONS, DEPOT_NOT_SET, OWNERSHIP_OPTIONS, buildEmptyStock, emptyStockCsv, emptyStockTotals, filterEmptyStock } from '../../lib/emptyStock';
import { boxesForMove, buildEmptyPlanner, type RepositioningMove } from '../../lib/emptyPlanner';
import { canEditModule, isCustomerLogin } from '../../utils/rbac';
import { formatINR } from '../../utils/formatters';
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
  const [view, setView] = useState<'stock' | 'planner'>('stock');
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
      <div className="flex items-center gap-1" data-empty-view-toggle>
        {([['stock', 'Stock'], ['planner', 'Planner']] as ['stock' | 'planner', string][]).map(([v, lbl]) => (
          <button
            key={v}
            data-empty-view={v}
            onClick={() => setView(v)}
            className={`px-3 py-1.5 rounded-lg font-semibold border ${view === v ? 'bg-[#16263F] text-[#E88B2A] border-[#E88B2A]' : 'bg-[#0F1D33] text-[#A8A299] border-[#26395A]'}`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {view === 'planner' && <EmptyPlannerPanel fleet={fleet} />}

      {view === 'stock' && (<>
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
      </>)}
    </div>
  );
};

/**
 * D20: empty-container planner. Per port / depot and size — in stock, expected empties, expected needs,
 * surplus / short — plus the ability to record a planned repositioning move (shown in the moves list).
 */
const EmptyPlannerPanel: React.FC<{ fleet: ManagedContainer[] }> = ({ fleet }) => {
  const { shipments, repositioningMoves, addRepositioningMove, removeRepositioningMove, completeRepositioningMove, currentUser, parties } = useApp();
  const planner = useMemo(() => buildEmptyPlanner(fleet, shipments as any[], repositioningMoves || [], getSystemDate()), [fleet, shipments, repositioningMoves]);
  // Fix 11 G2: the Container Control edit right (custom roles included), never a role name
  const canEdit = canEditModule(currentUser?.role, 'container_control');
  // Fix 11 E9: "Mark move done" picks the boxes that were moved (empties of that size at the "from" depot)
  const [doneFor, setDoneFor] = useState<string | null>(null);
  const [doneTicks, setDoneTicks] = useState<Record<string, boolean>>({});
  const openDone = (m: RepositioningMove) => {
    const eligible = boxesForMove(m, fleet as any[], getSystemDate());
    const ticks: Record<string, boolean> = {};
    eligible.slice(0, Number(m.boxes) || 0).forEach(b => { ticks[String(b.id)] = true; });
    setDoneTicks(ticks);
    setDoneFor(m.id);
  };
  const [open, setOpen] = useState(false);
  const [fromDepot, setFromDepot] = useState('');
  const [toDepot, setToDepot] = useState('');
  const [sizeType, setSizeType] = useState('');
  const [boxes, setBoxes] = useState('');
  const [date, setDate] = useState('');
  const [cost, setCost] = useState('');
  const [reference, setReference] = useState('');
  const depots = (parties as any[]).filter(p => p.type === 'CFS Operator' && !p.archived).map(p => p.name);
  const sizes = [...new Set(planner.map(p => p.sizeType).filter(s => s !== 'Not set'))];

  const reset = () => { setFromDepot(''); setToDepot(''); setSizeType(''); setBoxes(''); setDate(''); setCost(''); setReference(''); setOpen(false); };
  const save = () => {
    const n = Number(boxes);
    if (!fromDepot.trim() || !toDepot.trim() || !sizeType.trim() || !(n > 0)) return;
    addRepositioningMove({
      id: `repo-${Date.now()}`,
      fromDepot: fromDepot.trim(), toDepot: toDepot.trim(), sizeType: sizeType.trim(), boxes: n,
      date: date ? formatDateStandard(date) : undefined,
      costINR: cost ? Number(cost) : undefined,
      reference: reference.trim() || undefined,
    });
    reset();
  };

  return (
    <div className="space-y-4 text-xs" data-empty-planner>
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-bold text-xs text-[#F4EFE6] uppercase tracking-wider">Empty container planner</h3>
            <p className="text-[10px] text-[#A8A299]">Per port / depot and size: empties in stock, expected empties (imports to be returned), expected needs (export bookings without a box) and the surplus or shortfall.</p>
          </div>
          <button
            type="button"
            disabled={!canEdit}
            title={canEdit ? 'Record a planned repositioning move' : 'Only Operations or Super Admin can plan a move'}
            onClick={() => setOpen(o => !o)}
            data-repo-add
            className="px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] text-[#E88B2A] font-bold inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Plus className="w-3.5 h-3.5" /> Plan repositioning
          </button>
        </div>

        {open && (
          <div className="grid grid-cols-2 sm:grid-cols-7 gap-1.5" data-repo-form>
            <input list="repo-depots" value={fromDepot} onChange={e => setFromDepot(e.target.value)} placeholder="From depot" className={`${sel} col-span-2 sm:col-span-1`} />
            <input list="repo-depots" value={toDepot} onChange={e => setToDepot(e.target.value)} placeholder="To depot" className={`${sel} col-span-2 sm:col-span-1`} />
            <datalist id="repo-depots">{depots.map((d: string) => <option key={d} value={d} />)}</datalist>
            <input list="repo-sizes" value={sizeType} onChange={e => setSizeType(e.target.value)} placeholder="Size / type" className={sel} />
            <datalist id="repo-sizes">{sizes.map(s => <option key={s} value={s} />)}</datalist>
            <input value={boxes} onChange={e => setBoxes(e.target.value)} type="number" min="0" placeholder="Boxes" className={sel} />
            <input value={date} onChange={e => setDate(e.target.value)} type="date" className={sel} />
            <input value={cost} onChange={e => setCost(e.target.value)} type="number" min="0" placeholder="Cost (INR)" className={sel} />
            <input value={reference} onChange={e => setReference(e.target.value)} placeholder="Reference" className={`${sel} col-span-2 sm:col-span-1`} />
            <div className="col-span-2 sm:col-span-7 flex gap-1.5">
              <button type="button" onClick={save} className="px-3 py-1 rounded bg-emerald-600 text-white font-bold">Save move</button>
              <button type="button" onClick={reset} className="px-3 py-1 rounded bg-[#16263F] text-[#A8A299] border border-[#26395A] font-semibold">Cancel</button>
            </div>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left min-w-[760px]">
            <thead className="bg-[#16263F] text-[#A8A299] text-[10px] font-bold border-b border-[#26395A]">
              <tr>
                <th className="p-2.5">Port / depot</th>
                <th className="p-2.5">Size / type</th>
                <th className="p-2.5 text-right">In stock</th>
                <th className="p-2.5 text-right">Expected empties</th>
                <th className="p-2.5 text-right">Expected needs</th>
                <th className="p-2.5 text-right">Planned in / out</th>
                <th className="p-2.5 text-right">Surplus / short</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1C2D4A] font-mono">
              {planner.length === 0 && (
                <tr><td colSpan={7} className="p-4 text-center font-sans text-[11px] text-[#6E6A64]">No empties, returns or export bookings yet. The planner fills as jobs and bookings are recorded.</td></tr>
              )}
              {planner.map(r => (
                <tr key={`${r.location}-${r.sizeType}`} data-planner-row className="hover:bg-[#16263F]/40">
                  <td className={`p-2.5 font-sans ${r.location === 'Not set' ? 'text-amber-300' : 'text-[#F4EFE6]'}`}>{r.location}</td>
                  <td className={`p-2.5 ${r.sizeType === 'Not set' ? 'text-amber-300' : 'text-[#F4EFE6]'}`}>{r.sizeType}</td>
                  <td className="p-2.5 text-right text-[#F4EFE6]">{r.inStock}</td>
                  <td className="p-2.5 text-right text-[#F4EFE6]">{r.expectedEmpties}</td>
                  <td className="p-2.5 text-right text-[#F4EFE6]">{r.expectedNeeds}</td>
                  <td className="p-2.5 text-right text-[#A8A299]">{r.plannedIn} / {r.plannedOut}</td>
                  <td className={`p-2.5 text-right font-bold ${r.surplus > 0 ? 'text-emerald-400' : r.surplus < 0 ? 'text-rose-400' : 'text-[#A8A299]'}`}>
                    {r.surplus > 0 ? `+${r.surplus} spare` : r.surplus < 0 ? `${-r.surplus} short` : '0'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2" data-repo-list>
        <span className="text-[10px] font-bold uppercase tracking-wider text-[#A8A299] flex items-center gap-1.5"><ArrowRightLeft className="w-3.5 h-3.5" /> Planned repositioning moves</span>
        {(repositioningMoves || []).length === 0 ? (
          <p className="text-[11px] text-[#6E6A64]">No planned moves. Use "Plan repositioning" to record one.</p>
        ) : (
          (repositioningMoves || []).map((m: RepositioningMove) => (
            <div key={m.id} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-[11px] bg-[#16263F] border border-[#26395A] rounded px-2 py-1">
              <span className="text-[#F4EFE6]">
                {m.boxes} × {m.sizeType} · {m.fromDepot} → {m.toDepot}{m.date ? ` · ${m.date}` : ''}{m.costINR ? ` · ${formatINR(m.costINR)}` : ''}{m.reference ? ` · ${m.reference}` : ''}
                {m.doneAt && <span className="ml-2 text-emerald-300" data-repo-done>Done {formatDateStandard(m.doneAt)}{m.containerNumbers?.length ? `: ${m.containerNumbers.join(', ')}` : ''}</span>}
              </span>
              {!m.doneAt && (
                <button
                  type="button"
                  disabled={!canEdit}
                  title={canEdit ? 'The boxes were moved: set their depot' : 'Your role cannot change Container Control'}
                  onClick={() => openDone(m)}
                  data-repo-mark-done
                  className="text-emerald-300 hover:text-emerald-200 font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Mark move done
                </button>
              )}
              <button
                type="button"
                disabled={!canEdit}
                title={canEdit ? 'Remove this planned move' : 'Only Operations or Super Admin can change this'}
                onClick={() => removeRepositioningMove(m.id)}
                className="text-rose-300 hover:text-rose-200 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
            {doneFor === m.id && (() => {
              const eligible = boxesForMove(m, fleet as any[], getSystemDate());
              const chosen = eligible.filter(b => doneTicks[String(b.id)]);
              return (
                <div className="bg-[#0A1628] border border-[#26395A] rounded px-2 py-2 text-[11px] space-y-1" data-repo-done-picker>
                  {eligible.length === 0 ? (
                    <p className="text-amber-300">No empty {m.sizeType} box is at {m.fromDepot} in Empty stock. Set the depot on the boxes first.</p>
                  ) : eligible.map(b => (
                    <label key={String(b.id)} className="flex items-center gap-2 text-[#F4EFE6]">
                      <input type="checkbox" checked={Boolean(doneTicks[String(b.id)])} onChange={e => setDoneTicks(t => ({ ...t, [String(b.id)]: e.target.checked }))} />
                      {b.containerNumber} <span className="text-[#A8A299]">({b.equipmentType || '—'})</span>
                    </label>
                  ))}
                  <div className="flex gap-2 pt-1">
                    <button type="button" disabled={!canEdit || chosen.length === 0} onClick={() => { if (completeRepositioningMove(m.id, chosen as any)) setDoneFor(null); }} className="px-2 py-1 rounded bg-[#E88B2A] text-[#0A1628] font-bold disabled:opacity-40">Move {chosen.length} box{chosen.length === 1 ? '' : 'es'} to {m.toDepot}</button>
                    <button type="button" onClick={() => setDoneFor(null)} className="px-2 py-1 rounded border border-[#26395A] text-[#A8A299]">Cancel</button>
                  </div>
                </div>
              );
            })()}
            </div>
          ))
        )}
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
  const readOnly = isCustomerLogin(currentUser as any) || !canEditModule(currentUser?.role, 'container_control'); // Fix 11 G2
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
