import React, { useMemo, useState } from 'react';
import { ArrowLeft, Download, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useJobTracking } from '../../lib/useJobTracking';
import { carrierMasterName } from '../../lib/carrierOptions';
import { makeRateFor } from '../../lib/moneyFacts';
import { formatINR } from '../../utils/formatters';
import { downloadXlsxBytes } from '../../utils/xlsxExporter';
import { canAccessModule } from '../../utils/rbac';
import { getNow } from '../../lib/time';
import { buildProfitReport, buildProfitWorkbook, GROUP_LABEL, profitFileName, profitFilterText, profitJobLines, profitNotes, type KpiGroupBy, type ProfitOptions } from '../../lib/jobProfit';

const GROUPS: Array<[KpiGroupBy, string]> = [['month', 'By month'], ['customer', 'By customer'], ['lane', 'By lane'], ['salesperson', 'By salesperson']];
const field = 'bg-[#16263F] border border-[#26395A] rounded-lg px-2 py-1.5 text-xs text-[#F4EFE6]';
const money = (n: number) => (n < 0 ? 'text-rose-400' : 'text-emerald-400');

/** Fix 14 N2: what the jobs made, by month, customer, lane or salesperson. Press a line to see its jobs. */
const ProfitReportPanel: React.FC = () => {
  const { shipments, invoices, vendorBills, agentTransactions, exchangeRates, parties, firmDetails, setActiveView, setViewParam, showToast, currentUser } = useApp();
  const opensJobs = canAccessModule(currentUser?.role, 'shipments');
  const { carrierOf: jobLine, carrierScacOf } = useJobTracking();
  const [groupBy, setGroupBy] = useState<KpiGroupBy>('month');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [jobType, setJobType] = useState<'All' | 'Export' | 'Import'>('All');
  const [carrier, setCarrier] = useState('');
  const [openKey, setOpenKey] = useState<string | null>(null);

  const rateFor = useMemo(() => makeRateFor(invoices as any[], exchangeRates as any[]), [invoices, exchangeRates]);
  const lineByJob = useMemo(() => new Map(shipments.map(s => [s.id, carrierMasterName(jobLine(s), carrierScacOf(s), parties as any[])])), [shipments, jobLine, carrierScacOf, parties]);
  const carriers = useMemo(() => [...new Set(lineByJob.values())].filter(Boolean).sort((a, b) => a.localeCompare(b)), [lineByJob]);
  const st = useMemo(() => ({ shipments, invoices, vendorBills, agentTransactions: agentTransactions as any[] }), [shipments, invoices, vendorBills, agentTransactions]);
  const backwards = Boolean(from && to && from > to);
  const opts: ProfitOptions = useMemo(() => ({ groupBy, from, to, jobType, carrier, carrierOf: s => lineByJob.get(s.id) || '', rateFor }), [groupBy, from, to, jobType, carrier, lineByJob, rateFor]);
  const report = useMemo(() => buildProfitReport(st, opts), [st, opts]);
  const open = report.rows.find(r => r.key === openKey) || null;
  const jobs = useMemo(() => (open ? profitJobLines(open.jobIds, st, rateFor) : []), [open, st, rateFor]);

  const excel = () => {
    try { downloadXlsxBytes(buildProfitWorkbook(report, opts, String((firmDetails as any)?.legalName || (firmDetails as any)?.tradeName || ''), getNow()), profitFileName(groupBy, getNow())); showToast('success', 'Excel downloaded', `Profit by ${GROUP_LABEL[groupBy].toLowerCase()}, ${report.total.jobs} jobs.`); }
    catch { showToast('error', 'Excel not made', 'The file could not be made. Try again.'); }
  };
  const openJob = (id: string) => { setActiveView('shipments'); setViewParam(id); };

  return (
    <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3" data-profit-report>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="font-bold text-sm text-[#F4EFE6] block">Profit</span>
          <span className="text-[11px] text-[#A8A299]">Sell, buy and profit of your jobs in INR, before GST. {profitFilterText(opts)}.</span>
        </div>
        <button type="button" onClick={excel} disabled={report.rows.length === 0} title={report.rows.length === 0 ? 'Nothing to download for these filters' : undefined} data-profit-excel
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold disabled:opacity-50 disabled:cursor-not-allowed"><Download className="w-4 h-4" /> Excel</button>
      </div>
      <div className="flex flex-wrap items-end gap-2 pb-3 border-b border-[#1C2D4A]">
        <div className="flex flex-wrap gap-1">
          {GROUPS.map(([v, label]) => <button key={v} type="button" data-profit-group={v} onClick={() => { setGroupBy(v); setOpenKey(null); }} className={`px-2.5 py-1.5 rounded-lg font-semibold border ${groupBy === v ? 'bg-[#16263F] text-[#E88B2A] border-[#E88B2A]' : 'bg-[#0F1D33] text-[#A8A299] border-[#26395A] hover:text-[#F4EFE6]'}`}>{label}</button>)}
        </div>
        <label className="text-[11px] text-[#A8A299]">Booked from<br /><input type="date" value={from} onChange={e => setFrom(e.target.value)} className={field} /></label>
        <label className="text-[11px] text-[#A8A299]">to<br /><input type="date" value={to} onChange={e => setTo(e.target.value)} className={field} /></label>
        <label className="text-[11px] text-[#A8A299]">Jobs<br /><select value={jobType} onChange={e => setJobType(e.target.value as any)} className={field}><option value="All">Export and import</option><option value="Export">Export</option><option value="Import">Import</option></select></label>
        <label className="text-[11px] text-[#A8A299]">Line<br /><select value={carrier} onChange={e => setCarrier(e.target.value)} className={`${field} max-w-[190px]`}><option value="">All lines</option>{carriers.map(c => <option key={c} value={c}>{c}</option>)}</select></label>
        {(from || to || carrier || jobType !== 'All') && <button type="button" onClick={() => { setFrom(''); setTo(''); setCarrier(''); setJobType('All'); }} className="px-2.5 py-1.5 rounded-lg border border-[#26395A] text-[#A8A299] hover:text-[#F4EFE6] flex items-center gap-1"><X className="w-3.5 h-3.5" /> Clear</button>}
      </div>

      {backwards ? <p className="py-6 text-center text-amber-300">The first date is after the last date. Change one of them.</p>
        : report.rows.length === 0 ? <p className="py-6 text-center text-[#A8A299]">{shipments.length === 0 ? 'No jobs yet. Profit shows here once you create a job and add its charges.' : 'No jobs match these filters.'}</p>
        : open ? (
          <div className="space-y-2" data-profit-jobs>
            <button type="button" onClick={() => setOpenKey(null)} className="flex items-center gap-1.5 text-[#E88B2A] font-semibold"><ArrowLeft className="w-4 h-4" /> Back</button>
            <p className="font-bold text-sm text-[#F4EFE6]">{open.label}: {open.jobs} job{open.jobs === 1 ? '' : 's'}, profit <span className={money(open.profitINR)}>{formatINR(open.profitINR)}</span></p>
            <div className="overflow-x-auto border border-[#26395A] rounded-lg">
              <table className="w-full text-left whitespace-nowrap">
                <thead className="bg-[#16263F] text-[#A8A299] text-[10px] uppercase"><tr><th className="p-2.5">Job</th><th className="p-2.5">Customer</th><th className="p-2.5">Lane</th><th className="p-2.5">Booked</th><th className="p-2.5 text-right">Sell</th><th className="p-2.5 text-right">Buy</th><th className="p-2.5 text-right">Profit</th><th className="p-2.5 text-right">Margin %</th><th className="p-2.5">Figures</th></tr></thead>
                <tbody className="divide-y divide-[#1C2D4A]">
                  {jobs.map(j => (
                    <tr key={j.id} className="hover:bg-[#16263F]/40">
                      <td className="p-2.5 font-mono font-bold text-[#E88B2A]">{opensJobs ? <button type="button" data-profit-job={j.id} onClick={() => openJob(j.id)} className="hover:underline">{j.id}</button> : <span data-profit-job={j.id}>{j.id}</span>}</td>
                      <td className="p-2.5 text-[#F4EFE6]">{j.customer}</td><td className="p-2.5 text-[#A8A299]">{j.lane}</td><td className="p-2.5 text-[#A8A299]">{j.date}</td>
                      <td className="p-2.5 text-right font-mono text-[#F4EFE6]">{formatINR(j.sellINR)}</td><td className="p-2.5 text-right font-mono text-[#F4EFE6]">{formatINR(j.buyINR)}</td>
                      <td className={`p-2.5 text-right font-mono font-bold ${j.rebill ? 'text-amber-300' : money(j.profitINR)}`}>{j.rebill ? 'New invoice needed' : formatINR(j.profitINR)}</td><td className="p-2.5 text-right font-mono text-[#F4EFE6]">{j.pct}</td><td className="p-2.5 text-[#A8A299]">{j.basis}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto border border-[#26395A] rounded-lg">
            <table className="w-full text-left whitespace-nowrap">
              <thead className="bg-[#16263F] text-[#A8A299] text-[10px] uppercase"><tr><th className="p-2.5">{GROUP_LABEL[groupBy]}</th><th className="p-2.5 text-right">Jobs</th><th className="p-2.5 text-right">TEU</th><th className="p-2.5 text-right">Sell</th><th className="p-2.5 text-right">Buy</th><th className="p-2.5 text-right">Profit</th><th className="p-2.5 text-right">Margin %</th></tr></thead>
              <tbody className="divide-y divide-[#1C2D4A]">
                {report.rows.map(r => (
                  <tr key={r.key} data-profit-row={r.label} onClick={() => setOpenKey(r.key)} className="hover:bg-[#16263F]/40 cursor-pointer">
                    <td className="p-2.5"><button type="button" className="text-left font-semibold text-[#F4EFE6] hover:text-[#E88B2A]" title="See the jobs">{r.label}</button></td>
                    <td className="p-2.5 text-right font-mono text-[#F4EFE6]">{r.jobs}</td><td className="p-2.5 text-right font-mono text-[#F4EFE6]">{r.teu}</td>
                    <td className="p-2.5 text-right font-mono text-[#F4EFE6]">{formatINR(r.sellINR)}</td><td className="p-2.5 text-right font-mono text-[#F4EFE6]">{formatINR(r.buyINR)}</td>
                    <td className={`p-2.5 text-right font-mono font-bold ${money(r.profitINR)}`}>{formatINR(r.profitINR)}</td><td className="p-2.5 text-right font-mono text-[#F4EFE6]">{r.pct}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr data-profit-total className="bg-[#16263F] font-bold text-[#F4EFE6]"><td className="p-2.5">Total</td><td className="p-2.5 text-right font-mono">{report.total.jobs}</td><td className="p-2.5 text-right font-mono">{report.total.teu}</td><td className="p-2.5 text-right font-mono">{formatINR(report.total.sellINR)}</td><td className="p-2.5 text-right font-mono">{formatINR(report.total.buyINR)}</td><td className={`p-2.5 text-right font-mono ${money(report.total.profitINR)}`}>{formatINR(report.total.profitINR)}</td><td className="p-2.5 text-right font-mono">{report.total.pct}</td></tr></tfoot>
            </table>
          </div>
        )}
      {report.rows.length > 0 && !backwards && profitNotes(report.total).map(t => <p key={t} className="text-[11px] text-[#A8A299]">{t}</p>)}
    </div>
  );
};
export default ProfitReportPanel;
