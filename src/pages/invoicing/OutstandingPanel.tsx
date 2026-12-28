import { Shown } from '../../components/common/EmptyList';
import React, { useMemo, useState } from 'react';
import { Download, MessageSquare } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { getPrimaryBankAccount } from '../../lib/tenantPrintGate';
import { formatINR } from '../../utils/formatters';
import { getSystemDateISO } from '../../utils/systemClock';
import { getToday } from '../../lib/time';
import { downloadXlsxBytes } from '../../utils/xlsxExporter';
import { buildOutstanding, buildOutstandingWorkbook, buildReminder, outstandingFileName, type OutstandingRow } from '../../lib/outstanding';
import { customerStatementDoc } from '../../lib/statementDoc';
import type { ChaseMessage } from '../../lib/cutoffBoard';

const ShipperMessagesModal = React.lazy(() => import('../../components/common/ShipperMessagesModal').then(m => ({ default: m.ShipperMessagesModal })));

/** Fix 14 N3: one line per customer: how much, how old, when they last paid, and whether they are over their credit limit. */
const OutstandingPanel: React.FC<{ search?: string; onStatement: (party: { id?: string; name: string }) => void }> = ({ search = '', onStatement }) => {
  const { invoices, openingBalances, parties, shipments, firmDetails, setActivePrintDoc, showToast } = useApp();
  const todayIso = getSystemDateISO();
  const today = useMemo(() => getToday(), [todayIso]);
  const [salesperson, setSalesperson] = useState('');
  const [reminder, setReminder] = useState<ChaseMessage | null>(null);
  const st = useMemo(() => ({ parties: parties as any[], invoices: invoices as any[], openingBalances, shipments: shipments as any[] }), [parties, invoices, openingBalances, shipments]);
  const report = useMemo(() => buildOutstanding(st, today, { salesperson, search }), [st, today, salesperson, search]);
  const firmName = String((firmDetails as any)?.legalName || (firmDetails as any)?.tradeName || '');
  const bank = getPrimaryBankAccount(firmDetails as any) as any;

  const excel = () => {
    try { downloadXlsxBytes(buildOutstandingWorkbook(report, firmName, today, [salesperson ? `Bills of ${salesperson}'s jobs only.` : '', search.trim() ? `Search: "${search.trim()}".` : ''].filter(Boolean).join(' ')), outstandingFileName(today)); showToast('success', 'Excel downloaded', `${report.rows.length} customers, ${formatINR(report.total.total)}.`); }
    catch { showToast('error', 'Excel not made', 'The file could not be made. Try again.'); }
  };
  const remind = (r: OutstandingRow) => {
    const m = buildReminder(r, st, { name: firmName, bank }, today);
    if (m) setReminder(m); else showToast('info', 'Nothing open', `${r.name} has no open bill.`);
  };
  const cell = (n: number, late = false) => <td className={`px-2 py-2.5 text-right font-mono ${n > 0 ? (late ? 'text-rose-300' : 'text-[#F4EFE6]') : 'text-[#6E6A64]'}`}>{n > 0 ? formatINR(n) : '—'}</td>;
  const filtered = Boolean(search.trim() || salesperson);

  return (
    <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl space-y-3 p-4" data-outstanding-report>
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <h2 className="font-bold text-sm text-[#F4EFE6]">Outstanding by customer</h2>
          <p className="text-[11px] text-[#A8A299]">Who owes you, how much and since when. Biggest first.</p>
        </div>
        {report.salespeople.length > 1 && (
          <select value={salesperson} onChange={e => setSalesperson(e.target.value)} aria-label="Salesperson" className="bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-xs text-[#F4EFE6]">
            <option value="">All salespeople</option>{report.salespeople.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
        )}
        <button type="button" onClick={excel} disabled={report.rows.length === 0} title={report.rows.length === 0 ? 'Nothing to download' : undefined} data-outstanding-excel className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs disabled:opacity-50 disabled:cursor-not-allowed"><Download className="w-4 h-4" /> Excel</button>
      </div>
      {report.rows.length === 0 ? (
        <p className="py-8 text-center text-xs text-[#A8A299]">{filtered ? 'No customer with money open matches this.' : invoices.length === 0 && openingBalances.length === 0 ? 'No invoices yet. Customers who owe you show here once you raise an invoice.' : 'Nobody owes you anything today.'}</p>
      ) : (
        <div className="overflow-x-auto border border-[#26395A] rounded-lg">
          <table className="w-full text-left text-xs whitespace-nowrap">
            <thead className="bg-[#16263F] text-[#A8A299] text-[10px] uppercase">
              <tr><th className="px-2 py-2.5">Customer</th><th className="px-2 py-2.5 text-right">Total</th><th className="px-2 py-2.5 text-right">0-30 days</th><th className="px-2 py-2.5 text-right">31-60</th><th className="px-2 py-2.5 text-right">61-90</th><th className="px-2 py-2.5 text-right">90+</th><th className="px-2 py-2.5 text-right">Oldest</th><th className="px-2 py-2.5">Last payment</th><th className="px-2 py-2.5">Credit</th><th className="px-2 py-2.5 text-right">Follow up</th></tr>
            </thead>
            <tbody className="divide-y divide-[#1C2D4A]">
              <Shown list={report.rows} colSpan={10}>{r => (
                <tr key={r.key} data-outstanding-row={r.name} className="hover:bg-[#16263F]/40">
                  <td className="px-2 py-2.5"><button type="button" onClick={() => onStatement({ id: r.partyId || undefined, name: r.name })} title="Open the statement" className="font-semibold text-[#F4EFE6] hover:text-[#E88B2A] text-left">{r.name}</button><span className="block text-[11px] text-[#A8A299]">{r.bills} open bill{r.bills === 1 ? '' : 's'}</span></td>
                  <td className="px-2 py-2.5 text-right font-mono font-bold text-[#E88B2A]">{formatINR(r.total)}</td>
                  <td className="px-2 py-2.5 text-right font-mono text-[#F4EFE6]">{r.b0_30 > 0 ? formatINR(r.b0_30) : <span className="text-[#6E6A64]">—</span>}{r.notDue > 0 && <span className="block text-[11px] font-sans text-[#A8A299]">{r.notDue === r.b0_30 ? 'not due yet' : `${formatINR(r.notDue)} not due yet`}</span>}</td>
                  {cell(r.b31_60, true)}{cell(r.b61_90, true)}{cell(r.b90, true)}
                  <td className={`px-2 py-2.5 text-right ${r.oldestDays > 30 ? 'text-rose-300 font-semibold' : 'text-[#F4EFE6]'}`}>{r.oldestDays > 0 ? `${r.oldestDays} day${r.oldestDays === 1 ? '' : 's'} late` : 'Not late'}</td>
                  <td className="px-2 py-2.5 text-[#F4EFE6]">{r.lastPayment}</td>
                  <td className="px-2 py-2.5"><span className={r.credit === 'hold' ? 'text-rose-300 font-semibold' : 'text-[#A8A299]'}>{r.creditText}</span></td>
                  <td className="px-2 py-2.5"><div className="flex justify-end gap-1.5">
                    <button type="button" onClick={() => onStatement({ id: r.partyId || undefined, name: r.name })} className="px-2.5 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] text-sky-300 font-semibold">Statement</button>
                    <button type="button" data-prepare-reminder title="Prepare a payment reminder. Nothing is sent until you open it." onClick={() => remind(r)} className="px-2.5 py-1.5 rounded-lg bg-emerald-950/70 hover:bg-emerald-900 border border-emerald-800 text-emerald-300 font-semibold inline-flex items-center gap-1"><MessageSquare className="w-3.5 h-3.5" /> Reminder</button>
                  </div></td>
                </tr>
              )}</Shown>
            </tbody>
            <tfoot><tr data-outstanding-total className="bg-[#16263F] font-bold text-[#F4EFE6]">
              <td className="px-2 py-2.5">{report.total.name}</td><td className="px-2 py-2.5 text-right font-mono text-[#E88B2A]">{formatINR(report.total.total)}</td>
              {[report.total.b0_30, report.total.b31_60, report.total.b61_90, report.total.b90].map((n, i) => <td key={i} className="p-2.5 text-right font-mono">{n > 0 ? formatINR(n) : '—'}</td>)}
              <td className="px-2 py-2.5 text-right">{report.total.oldestDays > 0 ? `${report.total.oldestDays} days late` : 'Not late'}</td><td className="px-2 py-2.5">{report.total.lastPayment}</td><td className="px-2 py-2.5" /><td className="px-2 py-2.5" />
            </tr></tfoot>
          </table>
        </div>
      )}
      {report.rows.length > 0 && <p className="text-[11px] text-[#A8A299]">Days are counted from the due date, the same way as on the statement. A bill that is not due yet is inside 0-30 days.</p>}
      {reminder && (
        <React.Suspense fallback={null}>
          <ShipperMessagesModal title={`Payment reminder: ${reminder.partyName}`} who="customer" messages={[reminder]} onClose={() => setReminder(null)}
            attach={{ label: 'Statement PDF', open: m => setActivePrintDoc(customerStatementDoc(st.invoices, { id: m.partyId || undefined, name: m.partyName }, bank, today, openingBalances) as any) }} />
        </React.Suspense>
      )}
    </div>
  );
};
export default OutstandingPanel;
