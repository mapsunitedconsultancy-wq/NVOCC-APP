import { askYesNo } from '../../lib/questionDialog';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Loader2, Search, Undo2, Upload } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { PortSelect } from '../../components/common/PortSelect';
import { canEditModule, canViewFinancialMetrics, isCustomerLogin } from '../../utils/rbac';
import { companyRateFor, fxNote } from '../../lib/companyFx';
import { getAllPorts } from '../../lib/portList';
import { resolveTenantKey } from '../../lib/tenantWorkspace';
import { formatDateStandard, getSystemDateISO } from '../../utils/systemClock';
import {
  allInOf, laneResults, olderRates, RATE_EQUIPMENT, RATE_NOT_SET, rateQuoteDraft, rateQuoteLines, rateStillFits, rowsFromOldRates,
  type ExpiringRates, type LaneQuery, type RateQuoteDraft, type RateRow,
} from '../../lib/rateDesk';
import { expiringRates, insertUpload, isRateLibraryOnline, listUploads, searchRates, softDeleteUpload, type RateUpload } from '../../services/rateRowsService';
import { RateUploadPanel } from './RateUploadPanel';
import type { QuotationChargeLine } from '../../types/v4Types';

/** What "Quote this" hands to the quote form: the numbers, and the two rules the form needs later. */
export interface RateQuote {
  draft: RateQuoteDraft;
  customerId: string;
  lines: (count: number) => QuotationChargeLine[];
  fits: (form: Parameters<typeof rateStillFits>[1]) => boolean;
}
interface Props { onQuote: (q: RateQuote) => void; validityDays: number }

const field = 'w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] min-h-9';
const card = 'bg-[#0F1D33] border border-[#26395A] rounded-2xl p-4 sm:p-5 space-y-3';
const btn = 'px-3 py-1.5 min-h-9 rounded-lg text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed';
const primary = `${btn} bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628]`;
const usd = (n: number | null) => (n === null ? RATE_NOT_SET : `USD ${n.toLocaleString('en-US')}`);
const inr = (n: number | null) => (n === null ? RATE_NOT_SET : `₹${n.toLocaleString('en-IN')}`);

/** Fix 13 E: every shipping line's rate for one lane side by side; one press opens the quote with the margin added. */
const RateDesk: React.FC<Props> = ({ onQuote, validityDays }) => {
  const { invoices, exchangeRates, parties, customPorts, carrierRates, quoteMarginRules, currentUser, firmDetails, addAuditLog, showToast } = useApp();
  const canSeeBuy = canViewFinancialMetrics(currentUser?.role);
  const canUpload = canEditModule(currentUser?.role, 'quotation_pipeline');
  const today = getSystemDateISO();
  const [q, setQ] = useState<LaneQuery>({ polCode: '', podCode: '', equipment: "40'HC", onDate: today });
  const [count, setCount] = useState('1');
  const [customerId, setCustomerId] = useState('');
  const [rows, setRows] = useState<RateRow[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [uploads, setUploads] = useState<RateUpload[] | null>(null);
  const [expiring, setExpiring] = useState<ExpiringRates[]>([]);
  const [showUpload, setShowUpload] = useState(false);
  const [busy, setBusy] = useState('');
  const run = useRef(0);

  const rateOf = useCallback((c: string) => companyRateFor(c, invoices as any[], exchangeRates, q.onDate).rate, [invoices, exchangeRates, q.onDate]);
  const usdFx = useMemo(() => companyRateFor('USD', invoices as any[], exchangeRates, q.onDate), [invoices, exchangeRates, q.onDate]);

  const search = useCallback(async () => {
    if (!q.polCode || !q.podCode || !/^\d{4}-\d{2}-\d{2}$/.test(q.onDate)) { setRows(null); return; }
    const id = ++run.current; setLoading(true);
    const res = await searchRates(q);
    if (id !== run.current) return;
    setLoading(false);
    if (res.ok) { setError(''); setRows(res.data); } else { setRows(null); setError(res.error); }
  }, [q]);
  useEffect(() => { void search(); }, [search]);
  const refresh = useCallback(async () => {
    const [u, e] = await Promise.all([listUploads(), expiringRates(7)]);
    if (u.ok) setUploads(u.data); else { setUploads([]); setError(u.error); }
    if (e.ok) setExpiring(e.data);
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const results = useMemo(() => (rows ? laneResults(rows, q, rateOf) : []), [rows, q, rateOf]);
  const older = useMemo(() => (rows ? olderRates(rows, q, rateOf) : []), [rows, q, rateOf]);
  const customers = useMemo(() => parties.filter(p => !p.deleted_at && !p.isSelf && p.type !== 'Carrier').sort((a, b) => a.name.localeCompare(b.name)), [parties]);
  if (isCustomerLogin(currentUser)) return null;

  const quoteThis = (rate: RateRow) => {
    const draft = rateQuoteDraft(rate, { count: Number(count) || 1, customerId, rules: quoteMarginRules, rateOf: c => companyRateFor(c, invoices as any[], exchangeRates).rate, today, validityDays });
    const rates = (c: string) => companyRateFor(c, invoices as any[], exchangeRates).rate;
    onQuote({ draft, customerId, lines: n => rateQuoteLines(draft, n, rates), fits: f => rateStillFits(draft, f) });
  };
  const undo = async (u: RateUpload) => {
    if (!(await askYesNo({ title: 'Undo this upload?', message: `${u.count} rates of ${u.carrierName} will no longer be found. Quotes already made stay as they are.`, confirmLabel: 'Undo upload', tone: 'danger' }))) return;
    setBusy(u.uploadId);
    const res = await softDeleteUpload(u.uploadId);
    setBusy('');
    if (!res.ok) { showToast('error', 'Not undone', res.error); return; }
    addAuditLog('Rate sheet undone', 'Quotations', u.carrierName, `Upload undone: ${u.carrierName}, ${res.data} rows (${u.sourceFile || 'no file name'})`);
    showToast('success', 'Upload undone', `${res.data} rates of ${u.carrierName} are no longer used.`);
    void refresh(); void search();
  };
  const oldMoved = (uploads || []).some(u => u.sourceFile === 'Older rates');
  const moveOld = async () => {
    const parsed = rowsFromOldRates(carrierRates, getAllPorts(customPorts));
    if (!parsed.rows.length) { showToast('error', 'Nothing to move', parsed.errors[0]?.message || 'No older rate could be read.'); return; }
    setBusy('old');
    const res = await insertUpload(parsed.rows, { tenantKey: resolveTenantKey(firmDetails as any) });
    setBusy('');
    if (!res.ok) { showToast('error', 'Not moved', res.error); return; }
    addAuditLog('Older rates copied to the rate library', 'Quotations', 'Older rates', `${res.data.count} older rates copied, ${parsed.errors.length} left out. The old list was not changed.`);
    showToast('success', `${res.data.count} older rates copied`, parsed.errors.length ? `${parsed.errors.length} could not be copied: ${parsed.errors[0].message}.` : 'They are found by the search now.');
    void refresh(); void search();
  };
  const afterUpload = () => { setShowUpload(false); void refresh(); void search(); };
  const libraryEmpty = uploads !== null && uploads.length === 0;

  return (
    <div className="space-y-4 text-xs" data-rate-desk>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[#A8A299]">Search a lane, see every shipping line's rate side by side, and turn one into a quote.</p>
        {canUpload && !showUpload && <button type="button" onClick={() => setShowUpload(true)} className={`${primary} flex items-center gap-1.5`}><Upload className="w-4 h-4" />Upload a rate sheet</button>}
      </div>
      {!isRateLibraryOnline() && <p className="p-3 rounded-lg border border-amber-700/60 bg-amber-950/30 text-amber-300">This copy of the app is not connected to the online workspace, so uploaded rates stay only until the page is closed.</p>}
      {showUpload && canUpload && <RateUploadPanel onDone={afterUpload} onClose={() => setShowUpload(false)} />}

      {expiring.length > 0 && (
        <div className="p-3 rounded-xl border border-amber-700/60 bg-amber-950/30 flex gap-2" data-rates-expiring>
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div><strong className="text-[#F4EFE6]">Rates expiring in 7 days</strong>
            <ul className="text-[#A8A299] mt-1 space-y-0.5">{expiring.map(e => <li key={e.carrierName}>{e.carrierName}: {e.count} rate{e.count === 1 ? '' : 's'}, the first ends on {formatDateStandard(e.firstValidTo)}</li>)}</ul></div>
        </div>
      )}

      <div className={card}>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="space-y-1"><span className="text-[#A8A299]">POL</span><PortSelect ariaLabel="Rate POL" value={q.polCode} onChange={p => setQ(x => ({ ...x, polCode: p.code }))} onClear={() => setQ(x => ({ ...x, polCode: '' }))} className={field} /></div>
          <div className="space-y-1"><span className="text-[#A8A299]">POD</span><PortSelect ariaLabel="Rate POD" value={q.podCode} onChange={p => setQ(x => ({ ...x, podCode: p.code }))} onClear={() => setQ(x => ({ ...x, podCode: '' }))} className={field} /></div>
          <label className="space-y-1"><span className="text-[#A8A299]">Container</span><select aria-label="Rate container" value={q.equipment} onChange={e => setQ(x => ({ ...x, equipment: e.target.value }))} className={field}>{RATE_EQUIPMENT.map(e => <option key={e}>{e}</option>)}</select></label>
          <label className="space-y-1"><span className="text-[#A8A299]">How many</span><input aria-label="Rate containers" type="number" min={1} value={count} onChange={e => setCount(e.target.value)} className={field} /></label>
          <label className="space-y-1"><span className="text-[#A8A299]">Rate valid on</span><input aria-label="Rate date" type="date" value={q.onDate} onChange={e => setQ(x => ({ ...x, onDate: e.target.value }))} className={field} /></label>
          <label className="space-y-1"><span className="text-[#A8A299]">Customer (optional)</span><select aria-label="Rate customer" value={customerId} onChange={e => setCustomerId(e.target.value)} className={field}><option value="">— Choose later —</option>{customers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        </div>
        {canSeeBuy && <p className="text-[11px] text-[#A8A299]">{usdFx.rate > 0 ? fxNote(usdFx) : "Rate not set: add today's USD rate in Settings > Exchange Rates to see rupees."}</p>}
        {!canSeeBuy && <p className="text-[11px] text-[#A8A299]">The shipping lines' prices are shown only to roles that may see buy rates. You can still press "Quote this": the quote gets the selling price.</p>}
      </div>

      {error && <p role="alert" className="p-3 rounded-lg border border-rose-800/60 bg-rose-950/30 text-rose-300">{error}</p>}
      {loading && <p className="p-4 text-center text-[#A8A299] flex items-center justify-center gap-2"><Loader2 className="w-4 h-4 animate-spin" />Searching…</p>}
      {!loading && !rows && !error && (
        <div className={`${card} text-center`} data-rate-empty>
          {libraryEmpty ? (<>
            <p className="text-sm font-bold text-[#F4EFE6]">Upload your first rate sheet</p>
            <p className="text-[#A8A299]">Take the Excel a shipping line sent you. The app finds the columns, you check them once, and it remembers them for the next sheet of that line.</p>
            {canUpload ? <button type="button" onClick={() => setShowUpload(true)} className={`${primary} mx-auto`}>Upload a rate sheet</button> : <p className="text-[#A8A299]">Ask Finance or a Super Admin to upload it.</p>}
          </>) : <><Search className="w-5 h-5 mx-auto text-[#A8A299]" /><p className="text-[#A8A299]">Pick POL and POD to see the rates.</p></>}
        </div>
      )}
      {!loading && rows && results.length === 0 && (
        <div className={`${card} text-center`} data-rate-none><p className="text-sm font-bold text-[#F4EFE6]">No rate for this lane on {formatDateStandard(q.onDate)}</p><p className="text-[#A8A299]">{older.length ? 'The last known rates are below. Ask the line for a new one.' : 'Upload a sheet that has this lane, or try another container size or date.'}</p></div>
      )}
      {!loading && results.length > 0 && (
        <div className={card}>
          <h2 className="text-sm font-bold text-[#F4EFE6]">{results.length} rate{results.length === 1 ? '' : 's'}, cheapest first</h2>
          <div className="overflow-x-auto"><table className="w-full text-left min-w-[46rem]" data-rate-results={results.length}>
            <thead className="text-[#A8A299]"><tr>{['Shipping line', ...(canSeeBuy ? ['All-in per container', 'Freight', 'Extra charges'] : []), 'Transit', 'Free days', 'Valid till', 'Service', ''].map((h, i) => <th key={i} className="p-2 font-semibold whitespace-nowrap">{h}</th>)}</tr></thead>
            <tbody>{results.map((r, i) => {
              const quote = <button type="button" data-quote-this={r.carrierName} onClick={() => quoteThis(r)} className={primary}>Quote this</button>;
              return (
                <tr key={r.id || i} className="border-t border-[#1C2D4A] align-top" data-rate-row={r.carrierName}>
                  <td className="p-2 font-bold text-[#F4EFE6]">{r.carrierName}{r.viaCode ? <span className="block font-normal text-[#A8A299]">via {r.viaCode}</span> : null}<div className="sm:hidden mt-1.5">{quote}</div></td>
                  {canSeeBuy && (<>
                    <td className="p-2 whitespace-nowrap"><span className="block font-mono font-bold text-emerald-300">{usd(r.allInUsd)}</span><span className="block font-mono text-[#A8A299]">{inr(r.allInInr)}</span></td>
                    <td className="p-2 font-mono text-[#F4EFE6] whitespace-nowrap">{r.currency} {r.baseFreight.toLocaleString('en-US')}</td>
                    <td className="p-2 text-[#A8A299]" title={r.surcharges.map(x => `${x.code} ${x.currency} ${x.amount}`).join('\n')}>{r.surcharges.length ? r.surcharges.slice(0, 3).map(x => <span key={x.code} className="block font-mono whitespace-nowrap">{x.code} {x.currency} {x.amount}</span>) : '—'}{r.surcharges.length > 3 && <span className="block">+{r.surcharges.length - 3} more</span>}</td>
                  </>)}
                  <td className="p-2 whitespace-nowrap text-[#F4EFE6]">{r.transitDays !== undefined ? `${r.transitDays} days` : '—'}</td>
                  <td className="p-2 whitespace-nowrap text-[#F4EFE6]"><span className="block">POL {r.freeDaysPol ?? '—'}</span><span className="block">POD {r.freeDaysPod ?? '—'}</span></td>
                  <td className="p-2 whitespace-nowrap text-[#F4EFE6]">{formatDateStandard(r.validTo)}{r.badge && <span className="block mt-1 px-2 py-0.5 rounded-full bg-amber-950/60 text-amber-300 border border-amber-700/60 w-fit text-[10px]" data-expiry-badge>{r.badge}</span>}</td>
                  <td className="p-2 text-[#A8A299]">{r.service || '—'}{r.contractRef && canSeeBuy ? <span className="block">Contract {r.contractRef}</span> : null}{r.remarks && canSeeBuy ? <span className="block">{r.remarks}</span> : null}</td>
                  <td className="p-2 text-right hidden sm:table-cell">{quote}</td>
                </tr>);
            })}</tbody>
          </table></div>
        </div>
      )}
      {canSeeBuy && !loading && rows && older.length > 0 && (
        <div className={card} data-older-rates><h2 className="text-sm font-bold text-[#F4EFE6]">Older rates for this lane (last 6 months)</h2>
          <ul className="space-y-1 text-[#A8A299]">{older.slice(0, 12).map(o => <li key={o.key} className="flex flex-wrap gap-x-3"><span className="font-mono text-[#F4EFE6]">{usd(o.allInUsd)}</span><span>{o.carrierName}{o.service ? `, ${o.service}` : ''}</span><span>ended {formatDateStandard(o.validTo)}</span></li>)}</ul></div>
      )}

      {uploads && uploads.length > 0 && (
        <div className={card}><h2 className="text-sm font-bold text-[#F4EFE6]">Uploaded sheets</h2>
          <ul className="divide-y divide-[#1C2D4A]">{uploads.slice(0, 50).map(u => (
            <li key={u.uploadId} data-rate-upload={u.carrierName} className="py-2 flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0"><strong className="text-[#F4EFE6]">{u.carrierName}</strong><span className="text-[#A8A299]"> · {u.count} rates · {formatDateStandard(u.validFrom)} to {formatDateStandard(u.validTo)}</span><span className="block text-[11px] text-[#A8A299] break-words">{u.sourceFile || 'no file name'}, added {formatDateStandard(u.createdAt.slice(0, 10))}</span></span>
              {canUpload && <button type="button" disabled={busy === u.uploadId} onClick={() => void undo(u)} className={`${btn} border border-[#26395A] text-[#F4EFE6] flex items-center gap-1.5`}><Undo2 className="w-3.5 h-3.5" />Undo this upload</button>}
            </li>))}</ul></div>
      )}
      {canSeeBuy && (carrierRates || []).length > 0 && (
        <div className={card} data-old-rate-list><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-bold text-[#F4EFE6]">Older rates ({carrierRates.length}, read only)</h2>
          {canUpload && (oldMoved ? <span className="text-emerald-300">Copied to the rate library</span> : <button type="button" disabled={busy === 'old' || uploads === null} onClick={() => void moveOld()} className={`${btn} border border-[#26395A] text-[#F4EFE6]`}>Move to the rate library</button>)}</div>
          <ul className="space-y-1 text-[#A8A299]">{carrierRates.slice(0, 20).map(r => <li key={r.id}>{r.carrierName}: {r.polCode} → {r.podCode}, {r.equipmentType}, {usd(allInOf({ currency: 'USD', baseFreight: r.baseFreightUSD, surcharges: [{ code: 'BAF', amount: r.bafUSD || 0, currency: 'USD' }, { code: 'CAF', amount: r.cafUSD || 0, currency: 'USD' }] }, () => 0).usd)}, till {r.validTo ? formatDateStandard(r.validTo) : '—'}</li>)}</ul></div>
      )}
    </div>
  );
};
export default RateDesk;
