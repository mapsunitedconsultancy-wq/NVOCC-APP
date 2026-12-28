import { Shown } from '../common/EmptyList';
import React, { useMemo, useState } from 'react';
import { MessageSquare } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { buildFreeTimeWarnings, customerKey, filterFreeTime, nearFreeTimeEnd, type FreeTimeRow } from '../../lib/freeTime';
import { effectiveTemplates } from '../../lib/waTemplates';
import type { ChaseMessage } from '../../lib/cutoffBoard';
import { requestJobTab } from '../../lib/jobTab';
import { canAccessModule } from '../../utils/rbac';

const ShipperMessagesModal = React.lazy(() => import('../common/ShipperMessagesModal').then(m => ({ default: m.ShipperMessagesModal })));
const sel = 'bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-xs text-[#F4EFE6] max-w-full';
const TONE: Record<string, string> = {
  Overdue: 'bg-rose-950 text-rose-300 border-rose-800', Critical: 'bg-amber-950 text-amber-300 border-amber-700', Watch: 'bg-amber-950/50 text-amber-200 border-amber-900',
  Safe: 'bg-emerald-950 text-emerald-300 border-emerald-800', 'No rate': 'bg-slate-800 text-slate-300 border-slate-600',
};

/** Fix 14 N4: every box whose free time is running, the one that runs out first on top, with a warning to the customer one press away. */
export const FreeTimePanel: React.FC<{ rows: FreeTimeRow[]; onOpenBox: (id: string) => void; onAddRate: () => void }> = ({ rows, onOpenBox, onAddRate }) => {
  const { parties, waTemplates, firmDetails, showToast, setActiveView, setViewParam, currentUser } = useApp();
  const [f, setF] = useState({ group: '', line: '', customer: '', direction: '', search: '' });
  const [messages, setMessages] = useState<{ title: string; list: ChaseMessage[] } | null>(null);
  const shown = useMemo(() => filterFreeTime(rows, f), [rows, f]);
  const near = useMemo(() => nearFreeTimeEnd(rows), [rows]);
  const list = (pick: (r: FreeTimeRow) => string) => [...new Set(rows.map(pick))].sort((a, b) => a.localeCompare(b));
  const company = String((firmDetails as any)?.legalName || (firmDetails as any)?.tradeName || '');
  const mayOpenJob = canAccessModule(currentUser?.role as any, 'shipments');
  const warn = (title: string, only: Set<string>) => {
    const made = buildFreeTimeWarnings(rows, parties as any[], effectiveTemplates(waTemplates as any), company, only);
    if (made.length) setMessages({ title, list: made }); else showToast('info', 'Nobody to warn', 'These boxes have no customer or no D&D rate yet.');
  };
  const pick = (key: keyof typeof f, label: string, options: string[]) => (
    <select value={f[key]} onChange={e => setF(p => ({ ...p, [key]: e.target.value }))} aria-label={label} data-free-filter={key} className={sel}><option value="">{label}</option>{options.map(o => <option key={o} value={o}>{o}</option>)}</select>
  );

  return (
    <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3 text-xs" data-free-time={rows.length}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto min-w-[200px]">
          <h2 className="font-bold text-sm text-[#F4EFE6]">Free time</h2>
          <p className="text-[11px] text-[#A8A299]">Boxes whose free days are running, closest to running out first. {near.length > 0 ? `${near.length} ${near.length === 1 ? 'needs' : 'need'} action today.` : ''}</p>
        </div>
        <button type="button" data-free-warn-all disabled={near.length === 0} title={near.length === 0 ? 'No box is at the end of its free time' : undefined} onClick={() => warn('Free time: customers to warn today', new Set(near.map(customerKey)))}
          className="px-3 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"><MessageSquare className="w-4 h-4" /> Warn customers{near.length > 0 ? ` (${new Set(near.map(customerKey)).size})` : ''}</button>
      </div>
      {rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <input value={f.search} onChange={e => setF(p => ({ ...p, search: e.target.value }))} placeholder="Box, job or customer" aria-label="Find a box, job or customer" className={`${sel} placeholder-[#6E6A64] w-44`} />
          {pick('group', 'All boxes', list(r => r.group))}{pick('direction', 'Import and export', list(r => r.direction))}{pick('line', 'All lines', list(r => r.line))}{pick('customer', 'All customers', list(r => r.customer))}
        </div>
      )}
      {shown.length === 0 ? (
        <p className="py-8 text-center text-[#A8A299]">{rows.length === 0 ? 'No box has its free time running. An import box shows here from its arrival date, an export box from the empty pick-up.' : 'No box matches these filters.'}</p>
      ) : (
        <div className="overflow-x-auto border border-[#26395A] rounded-lg">
          <table className="w-full text-left whitespace-nowrap">
            <thead className="bg-[#16263F] text-[#A8A299] text-[10px] uppercase">
              <tr>{['Box', 'Left', 'Customer', 'Job', 'Line'].map(h => <th key={h} className="px-2 py-2.5">{h}</th>)}<th className="px-2 py-2.5 text-right" title="Free days / full days used">Free / used</th><th className="px-2 py-2.5 text-right">Charge so far</th><th className="px-2 py-2.5">Next rate</th><th className="px-2 py-2.5 text-right">Follow up</th></tr>
            </thead>
            <tbody className="divide-y divide-[#1C2D4A]">
              <Shown list={shown} colSpan={9}>{r => (
                <tr key={r.id} data-free-row={r.box} data-free-group={r.group} className={r.group === 'Overdue' ? 'bg-rose-950/20' : r.group === 'Critical' ? 'bg-amber-950/20' : ''}>
                  <td className="px-2 py-2.5"><button type="button" onClick={() => onOpenBox(r.id)} title="Open the box" className="font-mono font-bold text-[#E88B2A] hover:underline">{r.box}</button><span className="block text-[11px] text-[#A8A299]">{r.size} · {r.direction}</span></td>
                  <td className="px-2 py-2.5"><span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${TONE[r.group] || TONE['No rate']}`}>{r.daysLeft === null ? 'No rate' : r.leftText}</span>{r.daysLeft !== null && <span className="block mt-0.5 text-[11px] text-[#A8A299]">{r.daysLeft > 0 ? 'free until' : 'ended'} {r.lastFreeDay}</span>}</td>
                  <td className="px-2 py-2.5 text-[#F4EFE6]"><span className="block max-w-[180px] truncate" title={r.customer}>{r.customer}</span><span className="block text-[11px] text-[#A8A299]">{r.stage}</span></td>
                  <td className="px-2 py-2.5">{mayOpenJob ? <button type="button" title="Open the job on its Containers tab" onClick={() => { requestJobTab(r.jobId, 'containers'); setActiveView('shipments'); setViewParam(r.jobId); }} className="font-mono text-sky-300 hover:underline">{r.jobNo}</button> : <span className="font-mono text-[#F4EFE6]">{r.jobNo}</span>}</td>
                  <td className="px-2 py-2.5 text-[#F4EFE6]"><span className="block max-w-[130px] truncate" title={r.line}>{r.line}</span></td>
                  <td className="px-2 py-2.5 text-right font-mono text-[#F4EFE6]" title={`${r.clock}, day 1 is ${r.startedOn}`}>{r.daysLeft === null ? '—' : r.freeDays} / {r.daysUsed}</td>
                  <td className="px-2 py-2.5 text-right font-mono font-semibold text-[#F4EFE6]">{r.chargeText}</td>
                  <td className="px-2 py-2.5 text-[#A8A299]">{r.problem ? <span className="block whitespace-normal max-w-[190px] text-amber-300">{r.problem}{r.daysLeft === null && <> · <button type="button" data-free-add-rate onClick={onAddRate} className="underline font-semibold">Add a rate</button></>}</span> : <>{r.nextRate.split(' from ')[0]}{r.nextRate.includes(' from ') && <span className="block text-[11px]">from {r.nextRate.split(' from ')[1]}</span>}</>}</td>
                  <td className="px-2 py-2.5 text-right"><button type="button" data-free-warn disabled={r.daysLeft === null || r.customer === '—'} title={r.daysLeft === null ? 'Add the D&D rate first' : r.customer === '—' ? 'This job has no customer yet' : 'Prepare a message with all boxes of this customer. Nothing is sent until you open it.'} onClick={() => warn(`Free time: ${r.customer}`, new Set([customerKey(r)]))} className="px-2.5 py-1.5 rounded-lg bg-emerald-950/70 hover:bg-emerald-900 border border-emerald-800 text-emerald-300 font-semibold inline-flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"><MessageSquare className="w-3.5 h-3.5" /> Warn</button></td>
                </tr>
              )}</Shown>
            </tbody>
          </table>
        </div>
      )}
      {rows.length > 0 && <p className="text-[11px] text-[#A8A299]">Import: one count from arrival (day 1) to the empty return. Export: from the empty pick-up to the port gate-in. Used counts full days. The D&D invoice uses the same days and rates.</p>}
      {messages && <React.Suspense fallback={null}><ShipperMessagesModal title={messages.title} who="customer" messages={messages.list} onClose={() => setMessages(null)} /></React.Suspense>}
    </div>
  );
};
export default FreeTimePanel;
