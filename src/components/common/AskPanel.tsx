import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, MessageCircleQuestion, Send, Trash2, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { askQuestion } from '../../lib/askLoop';
import { chipsFor, runAskTool, type AskChip, type AskLink, type AskResult, type AskState } from '../../lib/askTools';
import { useCutoffState } from '../../lib/useCutoffBoard';
import { useDocMatchState } from '../../lib/useDocMatch';
import { getNow } from '../../lib/time';
import { aiStatus, askStep } from '../../services/aiAssistService';
import { expiringRates, searchRates } from '../../services/rateRowsService';
import { isCustomerLogin } from '../../utils/rbac';
import { ASK_MAX_QUESTION, type AskContent } from '../../../supabase/functions/_shared/askTools';
import { cleanAiSettings } from '../../../supabase/functions/_shared/aiSettings';
import { useTopEscape } from './useTopEscape';

interface Entry { id: number; question: string; busy?: string; typed?: boolean; text?: string; error?: string; table?: AskResult; links: AskLink[] }
const SHOWN = 10;

const Links: React.FC<{ links: AskLink[]; open: (l: AskLink) => void }> = ({ links, open }) => {
  const [all, setAll] = useState(false);
  if (!links.length) return null;
  return (
    <p className="text-[#A8A299] leading-7" data-ask-based-on>Based on:{' '}
      {(all ? links : links.slice(0, SHOWN)).map(l => <button key={`${l.view}|${l.param}|${l.label}`} type="button" onClick={() => open(l)} className="mr-1.5 px-1.5 py-0.5 rounded bg-[#16263F] border border-[#26395A] font-mono text-[#E88B2A] hover:bg-[#1D3251]">{l.label}</button>)}
      {!all && links.length > SHOWN && <button type="button" onClick={() => setAll(true)} className="underline text-[#A8A299]">{links.length - SHOWN} more</button>}
    </p>
  );
};

const Table: React.FC<{ r: AskResult; open: (l: AskLink) => void }> = ({ r, open }) => {
  if (!r.ok) return <p className="text-rose-300">{r.error}</p>;
  return (
    <div className="space-y-2">
      {r.rows.length === 0 ? <p>Nothing found.{r.note ? <span className="text-[#A8A299]"> {r.note}</span> : null}</p> : <>
        <div className="overflow-x-auto"><table className="w-full text-left">
          <thead className="text-[#A8A299]"><tr>{r.columns.map(c => <th key={c} className="py-1.5 pr-3 font-semibold whitespace-nowrap">{c}</th>)}</tr></thead>
          <tbody>{r.rows.map((row, i) => <tr key={i} className="border-t border-[#1C2D4A] align-top">{row.cells.map((c, n) => <td key={n} className={`py-1.5 pr-3 ${n === 0 ? 'font-bold whitespace-nowrap' : ''} ${/^over by|^free time over$/.test(c) ? 'text-rose-300' : 'text-[#F4EFE6]'}`}>{n === 0 && row.link ? <button type="button" onClick={() => open(row.link!)} className="text-[#E88B2A] hover:underline text-left">{c}</button> : c}</td>)}</tr>)}</tbody>
        </table></div>
        {r.note && <p className="text-[#A8A299]">{r.note}</p>}
      </>}
    </div>
  );
};

/** Fix 13 G5: ask in plain words. The buttons work without AI; typed questions need the AI switch. The chat is never saved. */
const AskPanel: React.FC<{ onClose: () => void; hidden: boolean }> = ({ onClose, hidden }) => {
  const app = useApp();
  const { currentUser, setActiveView, setViewParam, aiSettings } = app;
  const { shipments, hbls, mbls, sailings, managedContainers, deliveryOrders, vgmDeclarations, chaJobs, dgShipments, shippingInstructions, arrivalNotices, ddTariffs, invoices, parties, vendorBills, salesQuotations, agentTransactions, openingBalances, exchangeRates, customPorts } = app;
  const cutoff = useCutoffState(); const docMatch = useDocMatchState();
  const state = useMemo<AskState>(() => ({
    user: currentUser, shipments, hbls, mbls, sailings, managedContainers, deliveryOrders, vgmDeclarations, chaJobs, dgShipments, shippingInstructions, arrivalNotices, ddTariffs, invoices, parties, vendorBills,
    salesQuotations, agentTransactions, openingBalances, exchangeRates, customPorts, cutoff, docMatch, searchRates, expiringRates,
  } as AskState), [currentUser, shipments, hbls, mbls, sailings, managedContainers, deliveryOrders, vgmDeclarations, chaJobs, dgShipments, shippingInstructions, arrivalNotices, ddTariffs, invoices, parties, vendorBills, salesQuotations, agentTransactions, openingBalances, exchangeRates, customPorts, cutoff, docMatch]);
  const stateRef = useRef(state); stateRef.current = state;
  const [entries, setEntries] = useState<Entry[]>([]);
  const [text, setText] = useState('');
  const [server, setServer] = useState('');
  const history = useRef<AskContent[]>([]); const nextId = useRef(1); const abort = useRef<AbortController | null>(null); const end = useRef<HTMLDivElement>(null); const box = useRef<HTMLTextAreaElement>(null);
  const on = cleanAiSettings(aiSettings).enabled;
  const busy = entries.some(e => e.busy);
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => { if (on && !hidden) void aiStatus().then(r => setServer(!r.ok ? r.error || '' : r.keySet ? '' : 'The AI key is not set on the server yet, so typed questions wait. The buttons above work without it.')); }, [on, hidden]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [entries]);
  if (isCustomerLogin(currentUser)) return null;

  const patch = (id: number, p: Partial<Entry>) => setEntries(list => list.map(e => (e.id === id ? { ...e, ...p } : e)));
  const open = (l: AskLink) => { setActiveView(l.view); setViewParam(l.param); if (window.innerWidth < 1024) onClose(); };
  const chip = async (c: AskChip) => {
    const id = nextId.current++; setEntries(list => [...list, { id, question: c.label, busy: 'Looking in your records…', links: [] }]);
    const table = await runAskTool(c.tool, c.args, stateRef.current, getNow()); patch(id, { busy: undefined, table, links: [] });
  };
  const ask = async () => {
    const q = text.trim(); if (!q || !on || busy) return;
    const id = nextId.current++; const ctl = new AbortController(); abort.current = ctl; setText('');
    setEntries(list => [...list, { id, question: q, typed: true, busy: 'Reading your question…', links: [] }]);
    const r = await askQuestion(q, history.current, { step: askStep, run: (n, a) => runAskTool(n, a, stateRef.current, getNow()), onProgress: busyText => patch(id, { busy: busyText }), signal: ctl.signal });
    history.current = r.history;
    if (r.ok) patch(id, { busy: undefined, text: r.text, links: r.basedOn }); else { patch(id, { busy: undefined, error: r.error }); if (r.cancelled) setText(q); }
  };
  const clear = () => { abort.current?.abort(); history.current = []; setEntries([]); };

  return createPortal(
    <aside role="dialog" aria-label="Ask NVOCC Pro" data-ask-panel className={`${hidden ? 'hidden' : 'flex'} fixed inset-y-0 right-0 z-50 w-full sm:w-[30rem] flex-col bg-[#0F1D33] border-l border-[#26395A] shadow-2xl text-xs text-[#F4EFE6]`}>
      {!hidden && <Esc onClose={onClose} />}
      <header className="p-4 border-b border-[#26395A] flex items-start justify-between gap-3">
        <div><h2 className="text-sm font-bold flex items-center gap-2"><MessageCircleQuestion className="w-4 h-4 text-[#E88B2A]" />Ask NVOCC Pro</h2><p className="text-[#A8A299] mt-0.5">Ask about your own jobs, boxes, cut-offs and money. It only reads, it never changes a record.</p></div>
        <div className="flex gap-1 shrink-0">
          {entries.length > 0 && <button type="button" aria-label="Clear the chat" title="Clear the chat" onClick={clear} className="p-2.5 rounded-lg text-[#A8A299] hover:bg-[#16263F]"><Trash2 className="w-4 h-4" /></button>}
          <button type="button" aria-label="Close" onClick={onClose} className="p-2.5 rounded-lg text-[#A8A299] hover:bg-[#16263F]"><X className="w-4 h-4" /></button>
        </div>
      </header>
      <div className="p-3 border-b border-[#1C2D4A] flex flex-wrap gap-2">
        {chipsFor(currentUser).map(c => <button key={c.tool} type="button" data-ask-chip={c.tool} onClick={() => void chip(c)} className="px-3 py-1.5 min-h-9 rounded-full border border-[#26395A] bg-[#16263F] hover:bg-[#1D3251] font-semibold">{c.label}</button>)}
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-4" aria-live="polite">
        {entries.length === 0 && <p className="text-[#A8A299]">Press a button above{on ? ', or type a question like "Which boxes start detention this week?" or "What is pending on my next vessel?"' : ''}.</p>}
        {entries.map(e => (
          <section key={e.id} data-ask-entry className="space-y-2">
            <h3 className="font-bold text-[#E88B2A]">{e.question}</h3>
            <div className="bg-[#0A1628] border border-[#26395A] rounded-xl p-3 space-y-2">
              {e.busy && <p className="flex items-center gap-2 text-[#A8A299]"><Loader2 className="w-3.5 h-3.5 animate-spin" />{e.busy}{e.typed && <button type="button" onClick={() => abort.current?.abort()} className="underline">Cancel</button>}</p>}
              {e.error && <p className="text-rose-300">{e.error}</p>}
              {e.text && <p className="whitespace-pre-wrap leading-relaxed text-sm">{e.text}</p>}
              {e.table && <Table r={e.table} open={open} />}
              <Links links={e.links} open={open} />
            </div>
          </section>
        ))}
        <div ref={end} />
      </div>
      <footer className="p-3 border-t border-[#26395A] space-y-1.5">
        {on ? <>
          {server && <p className="text-amber-300">{server}</p>}
          <div className="flex gap-2 items-end">
            <textarea ref={box} aria-label="Your question" rows={2} maxLength={ASK_MAX_QUESTION} value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask(); } }} placeholder="Type your question" className="flex-1 bg-[#16263F] border border-[#26395A] rounded-lg p-2 resize-none" />
            <button type="button" data-ask-send disabled={!text.trim() || busy} onClick={() => void ask()} className="px-3 min-h-11 rounded-lg bg-[#E88B2A] text-[#0A1628] font-bold flex items-center gap-1.5 disabled:opacity-40"><Send className="w-4 h-4" />Ask</button>
          </div>
          <p className="text-[#A8A299]">Your question and the small tables it needs go to Google Gemini. Check important figures on the record.</p>
        </> : <p className="text-[#A8A299]" data-ask-off>Typed questions need AI (Settings &gt; AI). The buttons above work without it.</p>}
      </footer>
    </aside>, document.body);
};
const Esc: React.FC<{ onClose: () => void }> = ({ onClose }) => { useTopEscape(onClose); return null; };
export default AskPanel;
