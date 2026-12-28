import { Shown } from '../../components/common/EmptyList';
import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, Clock, MessageSquare } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useCutoffBoard } from '../../lib/useCutoffBoard';
import { buildChaseMessages, buildCutoffChangedMessages, changedText, filterBoard, ITEM_KEYS, ITEM_LABELS, jobsDueTodayTomorrow, jobsDueWithin, type ChaseMessage, type CutoffItem, type CutoffVessel } from '../../lib/cutoffBoard';
import { effectiveTemplates } from '../../lib/waTemplates';
import { ShipperMessagesModal } from '../../components/common/ShipperMessagesModal';
import { isCustomerLogin } from '../../utils/rbac';
import { personDisplayName } from '../../lib/userAdmin';
import { canonicalCarrierKey, canonicalCarrierName } from '../../lib/carrierLabel';
import { formatDateStandard, formatSystemTime } from '../../utils/systemClock';

/**
 * Fix 13 C2: every vessel's cut-offs with what each job still misses. One tap writes each shipper one message.
 */
const CELL: Record<'done' | 'soon' | 'late' | 'quiet', string> = { done: 'text-emerald-300', soon: 'text-amber-300', late: 'bg-rose-950/70 text-rose-200 font-bold', quiet: 'text-[#6E6A64]' };

const Cell: React.FC<{ item?: CutoffItem }> = ({ item }) => {
  if (!item || item.state === 'n/a') return <span className={CELL.quiet} title={item?.detail || 'Does not apply'}>—</span>;
  if (item.state === 'info') return <span className="text-[#A8A299]" title={item.detail}>{item.detail}</span>;
  if (item.state === 'done') return <span className={`${CELL.done} inline-flex items-center gap-1`} title={item.detail}><Check className="w-3.5 h-3.5" aria-hidden="true" /> Done</span>;
  const red = item.state === 'late' || (item.hoursLeft !== null && item.hoursLeft <= 12);
  return (
    <span className="block" title={`${item.detail}${item.cutoffAt !== null ? `. Cut-off ${item.cutoffText}` : ''}`}>
      <span className={`inline-block px-1.5 py-0.5 rounded ${red ? CELL.late : CELL.soon}`}>{item.leftText}</span>
      <span className="block text-[10px] text-[#A8A299] mt-0.5">{item.detail}</span>
      {item.lateFee && <span className="block text-[10px] text-rose-300 mt-0.5">{item.lateFee}</span>}
    </span>
  );
};

interface Props {
  /** the vessel the board opens on ('' = all), 'due24' for what is due in the next 24 hours, 'today' for today and tomorrow */
  start?: string;
  onEditSailing: (sailingId: string) => void;
  onOpenSailings: () => void;
}

const CutoffBoard: React.FC<Props> = ({ start = '', onEditSailing, onOpenSailings }) => {
  const { currentUser, parties, firmDetails, waTemplates, setActiveView, setViewParam } = useApp();
  const { board, now, lib } = useCutoffBoard();
  const [mine, setMine] = useState(false);
  const [redOnly, setRedOnly] = useState(false);
  const [due24, setDue24] = useState(start === 'due24');
  const [today, setToday] = useState(start === 'today'); // Fix 14 N6: the list behind the Today card
  const [line, setLine] = useState('');
  const [vessel, setVessel] = useState(start === 'due24' || start === 'today' ? '' : start);
  const [ask, setAsk] = useState<{ title: string; messages: ChaseMessage[] } | null>(null);
  const templates = useMemo(() => effectiveTemplates(waTemplates), [waTemplates]);
  const company = firmDetails?.legalName || firmDetails?.tradeName || '';

  const vesselKey = vessel ? board.find(v => v.key === vessel || v.sailingId === vessel)?.key : undefined;
  const shown = useMemo(() => {
    let list = filterBoard(board, { mine: mine ? personDisplayName(currentUser.name, currentUser.email) : '', redOnly, carrier: line, vesselKey });
    if (due24) {
      const ids = new Set(jobsDueWithin(list, now, 24).map(x => x.job.jobId));
      list = list.map(v => ({ ...v, jobs: v.jobs.filter(j => ids.has(j.jobId)) })).filter(v => v.jobs.length > 0);
    }
    if (today) {
      const ids = new Set(jobsDueTodayTomorrow(list, now).map(x => x.job.jobId));
      list = list.map(v => ({ ...v, jobs: v.jobs.filter(j => ids.has(j.jobId)) })).filter(v => v.jobs.length > 0);
    }
    return list;
  }, [board, mine, redOnly, line, vesselKey, due24, today, now, currentUser]);
  const lines = useMemo(() => [...new Map(board.filter(v => v.carrierName).map(v => [canonicalCarrierKey(v.carrierName), canonicalCarrierName(v.carrierName)]))], [board]);

  if (isCustomerLogin(currentUser)) return null;
  if (!lib) return <p className="text-xs text-[#A8A299] p-4">Opening the cut-off board…</p>;

  const chase = (list: CutoffVessel[], title: string) => setAsk({ title, messages: buildChaseMessages(list, parties, templates, company) });
  const totals = shown.reduce((a, v) => ({ jobs: a.jobs + v.jobs.length, red: a.red + v.jobs.filter(j => j.colour === 'red').length, amber: a.amber + v.jobs.filter(j => j.colour === 'amber').length }), { jobs: 0, red: 0, amber: 0 });
  const toAsk = shown.reduce((a, v) => a + v.jobs.filter(j => j.missing.some(i => i.ask)).length, 0);
  const chip = (on: boolean) => `px-3 py-1.5 min-h-9 rounded-lg border text-xs font-semibold ${on ? 'bg-[#E88B2A] text-[#0A1628] border-[#E88B2A]' : 'bg-[#16263F] text-[#F4EFE6] border-[#26395A]'}`;
  const filtered = mine || redOnly || due24 || today || Boolean(line) || Boolean(vesselKey);

  return (
    <div className="space-y-3 text-xs" data-cutoff-board>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-[#A8A299]">Each vessel's SI, VGM, gate-in and customs cut-offs, and what every job still misses. One tap writes each shipper one message.</p>
          <p className="text-[11px] text-[#F4EFE6] mt-1"><strong>{totals.jobs}</strong> job{totals.jobs === 1 ? '' : 's'} · <span className="text-rose-300 font-bold">{totals.red} red</span> · <span className="text-amber-300 font-bold">{totals.amber} amber</span> · {formatDateStandard(now)} {formatSystemTime(now)} IST</p>
        </div>
        <button type="button" data-chase-all disabled={toAsk === 0} title={toAsk === 0 ? 'No shipper has anything missing' : ''} onClick={() => chase(shown, 'Chase all missing')}
          className="flex items-center gap-1.5 px-3.5 py-2 min-h-9 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold disabled:opacity-40 disabled:cursor-not-allowed"><MessageSquare className="w-4 h-4" /> Chase all missing</button>
      </div>

      {board.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" aria-pressed={mine} onClick={() => setMine(v => !v)} className={chip(mine)}>My jobs</button>
          <button type="button" aria-pressed={redOnly} onClick={() => setRedOnly(v => !v)} className={chip(redOnly)}>Red only</button>
          <button type="button" aria-pressed={due24} onClick={() => setDue24(v => !v)} className={chip(due24)}>Due in 24 hours</button>
          <button type="button" aria-pressed={today} onClick={() => setToday(v => !v)} className={chip(today)}>Today and tomorrow</button>
          <select aria-label="Shipping line" value={line} onChange={e => setLine(e.target.value)} className="bg-[#16263F] border border-[#26395A] rounded-lg px-2 py-1.5 min-h-9 text-[#F4EFE6] max-w-full">
            <option value="">All lines</option>
            {lines.map(([k, name]) => <option key={k} value={name}>{name}</option>)}
          </select>
          <select aria-label="Vessel" value={vesselKey || ''} onChange={e => setVessel(e.target.value)} className="bg-[#16263F] border border-[#26395A] rounded-lg px-2 py-1.5 min-h-9 text-[#F4EFE6] max-w-full">
            <option value="">All vessels</option>
            {board.map(v => <option key={v.key} value={v.key}>{v.vesselName} {v.voyageNo}</option>)}
          </select>
        </div>
      )}

      {shown.length === 0 && (
        <div className="p-10 rounded-xl bg-[#0F1D33] border border-dashed border-[#26395A] text-center" data-cutoff-empty>
          <Clock className="w-6 h-6 mx-auto text-[#E88B2A]" />
          <p className="text-sm text-[#F4EFE6] font-semibold mt-2">{filtered && board.length > 0 ? 'No job matches these filters' : 'No vessels with cut-offs in the next 14 days'}</p>
          <p className="text-[#A8A299] mt-1">{filtered && board.length > 0 ? 'Clear the filters to see every vessel.' : 'Add the sailing with its cut-offs, and the jobs booked on it appear here.'}</p>
          <button type="button" onClick={() => { if (filtered && board.length > 0) { setMine(false); setRedOnly(false); setDue24(false); setToday(false); setLine(''); setVessel(''); } else onOpenSailings(); }} className="mt-3 px-3 py-1.5 rounded-lg bg-[#E88B2A] text-[#0A1628] font-bold">{filtered && board.length > 0 ? 'Clear the filters' : 'Open the sailings'}</button>
        </div>
      )}

      <Shown list={shown} step={15}>{v => (
        <section key={v.key} data-cutoff-vessel={v.key} className="bg-[#0F1D33] border border-[#26395A] rounded-2xl overflow-hidden">
          <header className="p-3 sm:p-4 space-y-2 border-b border-[#1C2D4A]">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="font-mono text-base font-black text-[#F4EFE6] break-words">{v.vesselName} / {v.voyageNo || '—'}</h3>
                <p className="text-[11px] text-[#A8A299]">{[v.carrierName, `${v.polCode || '—'} → ${v.podCode || '—'}`, `ETD ${v.etdText}`].filter(Boolean).join(' · ')}</p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#16263F] text-[#F4EFE6] border border-[#26395A]">{v.ready} of {v.total} ready</span>
                {v.atRisk > 0 && <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${v.red > 0 ? 'bg-rose-950 text-rose-300 border-rose-800' : 'bg-amber-950 text-amber-300 border-amber-800'}`}>{v.atRisk} at risk</span>}
                {v.rollOver && <span data-roll-over className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-600 text-white inline-flex items-center gap-1"><AlertTriangle className="w-3 h-3" /> Roll-over risk</span>}
                {v.jobs.some(j => j.missing.some(i => i.ask)) && <button type="button" data-chase-vessel onClick={() => chase([v], `Chase missing · ${v.vesselName} ${v.voyageNo}`)} className="px-2.5 py-1 min-h-8 rounded-lg border border-[#E88B2A]/60 text-[#E88B2A] font-bold hover:bg-[#E88B2A]/10">Chase this vessel</button>}
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-2.5 bg-[#16263F] rounded-xl border border-[#26395A] text-[11px]">
              {v.cutoffs.map(c => {
                const ch = v.changes.find(x => x.field === c.field);
                return (
                  <div key={c.field}>
                    <span className="text-[#A8A299] block text-[10px]">{c.label} cut-off</span>
                    <strong className={c.raw ? 'text-[#F4EFE6]' : 'text-amber-300'}>{c.text}</strong>
                    {ch && <span data-cutoff-changed className="block text-[10px] text-amber-300">{changedText(ch).replace(`${ch.label} `, '')}</span>}
                  </div>
                );
              })}
            </div>
            <div className="flex flex-wrap gap-2">
              {v.changes.length > 0 && v.jobs.length > 0 && <button type="button" data-tell-shippers onClick={() => setAsk({ title: `New cut-offs · ${v.vesselName} ${v.voyageNo}`, messages: buildCutoffChangedMessages(v, parties, templates, company) })} className="px-2.5 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-bold">Tell the shippers on this vessel</button>}
              {v.sailingId
                ? <button type="button" onClick={() => onEditSailing(v.sailingId)} className="px-2.5 py-1.5 rounded-lg border border-[#26395A] bg-[#16263F] text-[#F4EFE6] font-semibold">Change the cut-offs</button>
                : <button type="button" onClick={onOpenSailings} className="px-2.5 py-1.5 rounded-lg border border-[#26395A] bg-[#16263F] text-[#F4EFE6] font-semibold" title="These cut-offs come from the job. Add the sailing to keep one set of cut-offs for the vessel.">No sailing record yet: add it</button>}
            </div>
          </header>
          {v.jobs.length === 0 ? <p className="p-4 text-[#A8A299]">No job is booked on this vessel yet.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-separate border-spacing-0 min-w-[46rem]">
                <thead><tr className="text-[10px] uppercase text-[#A8A299]">
                  <th className="sticky left-0 z-10 bg-[#16263F] p-2 border-b border-r border-[#26395A] w-40">Job</th>
                  {ITEM_KEYS.map(k => <th key={k} className="bg-[#16263F] p-2 border-b border-[#26395A]">{ITEM_LABELS[k]}</th>)}
                </tr></thead>
                <tbody>
                  {v.jobs.map(j => (
                    <tr key={j.jobId} data-cutoff-job={j.jobId} data-colour={j.colour}>
                      <th scope="row" className="sticky left-0 z-10 bg-[#0F1D33] p-2 align-top font-normal border-b border-r border-[#1C2D4A]">
                        <span aria-label={j.colour === 'red' ? 'Red: late or 12 hours or less' : j.colour === 'amber' ? 'Amber: something is missing' : 'Green: ready'} role="img" className={`inline-block w-2.5 h-2.5 rounded-full mr-1.5 ${j.colour === 'red' ? 'bg-rose-500' : j.colour === 'amber' ? 'bg-amber-500' : 'bg-emerald-500'}`} />
                        <button type="button" onClick={() => { setActiveView('shipments'); setViewParam(j.jobId); }} className="font-mono font-bold text-[#E88B2A] hover:underline break-all text-left">{j.jobNo}</button>
                        <span className="block text-[10px] text-[#F4EFE6] break-words">{j.shipperName || 'Shipper not set'}</span>
                        {j.bookingNo && <span className="block text-[10px] text-[#A8A299] break-all">Booking {j.bookingNo}</span>}
                        {j.chasedAt && <span data-chased className="block text-[10px] text-sky-300">Chased {j.chasedAt}</span>}
                      </th>
                      {ITEM_KEYS.map(k => <td key={k} data-item={k} data-state={j.items.find(i => i.key === k)?.state} className="p-2 align-top border-b border-[#1C2D4A] max-w-44"><Cell item={j.items.find(i => i.key === k)} /></td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}</Shown>
      {ask && <ShipperMessagesModal title={ask.title} messages={ask.messages} onClose={() => setAsk(null)} />}
    </div>
  );
};
export default CutoffBoard;
