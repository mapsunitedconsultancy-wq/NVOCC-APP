/**
 * Fix 15b F2: Invoicing > Money not billed. One list: D&D and charges not invoiced, vendor bills with no sales invoice,
 * jobs with cost above sell (margins roles only) and DOs released while unpaid. Each line opens the existing invoice
 * (or D&D invoice) form filled in; nothing is saved until the person saves. Finance only. Loaded when opened.
 */
import React from 'react';
import { useApp } from '../../context/AppContext';
import { useUnbilled } from '../../lib/useUnbilled';
import { UNBILLED_KIND_LABEL, type UnbilledLine } from '../../lib/unbilled';
import { useDdBilling } from '../../components/container-control/DdBillingPanel';
import { Shown } from '../../components/common/EmptyList';
import { requestJobTab } from '../../lib/jobTab';
import { formatINR } from '../../utils/formatters';
import { formatDateStandard, getSystemDate, getSystemDateISO } from '../../utils/systemClock';
import { buildXlsxBytes, downloadXlsxBytes, type XlsxCell } from '../../utils/xlsxExporter';

const UnbilledPanel: React.FC = () => {
  const { openJobInvoice, setActiveView, setViewParam, showToast, firmDetails } = useApp();
  const { data, failed, fleet } = useUnbilled(true);
  const dd = useDdBilling();

  const act = (l: UnbilledLine) => {
    if (l.kind === 'dd') {
      const row = fleet.find(f => f.containerNumber === l.containerNumber);
      if (row) dd.create(row); else showToast('info', 'Box not found', `${l.containerNumber} is no longer in Container Control.`);
      return;
    }
    if (l.kind === 'charges' || l.kind === 'vendor_bill' || (l.kind === 'do_unpaid' && l.action === 'Make invoice draft')) { openJobInvoice(l.jobId); return; }
    if (l.kind === 'do_unpaid') { setActiveView('invoicing'); setViewParam(`tab:outstanding|${l.party}`); return; }
    requestJobTab(l.jobId, 'charges');
    setActiveView('shipments'); setViewParam(l.jobId);
  };
  const openJob = (jobId: string) => { setActiveView('shipments'); setViewParam(jobId); };

  const exportExcel = () => {
    if (!data) return;
    const heads = ['What', 'Job', 'Customer', 'Detail', 'Amount (INR)', 'Days', 'Next step'];
    const today = getSystemDate();
    const cells: XlsxCell[] = [
      { row: 1, col: 1, value: (firmDetails as any)?.tradeName || (firmDetails as any)?.legalName || '—', style: 'title' },
      { row: 2, col: 1, value: `Money not billed as on ${formatDateStandard(today)}`, style: 'bold' },
    ];
    heads.forEach((h, i) => cells.push({ row: 3, col: i + 1, value: h, style: 'header' }));
    data.lines.forEach((l, r) => [UNBILLED_KIND_LABEL[l.kind], l.jobId, l.party, l.what, l.amountINR, l.ageDays ?? '—', l.action]
      .forEach((value, c) => cells.push({ row: 4 + r, col: c + 1, value, style: c === 4 ? 'inr' : 'default' })));
    try {
      downloadXlsxBytes(buildXlsxBytes({ sheetName: 'Money not billed', cells, merges: ['A1:G1', 'A2:G2'], colWidths: { 1: 28, 2: 14, 3: 30, 4: 44, 5: 16, 6: 8, 7: 24 }, freezeRow: 3, fitWidth: true }), `Money_not_billed_${getSystemDateISO(today)}.xlsx`);
      showToast('success', 'Excel downloaded', `${data.lines.length} lines.`);
    } catch (e: any) { showToast('error', 'Excel not made', String(e?.message || e)); }
  };

  if (failed) return <p className="p-6 text-center text-xs text-[#A8A299]" data-unbilled-failed>Couldn't load money not billed. The rest of Invoicing works as usual.</p>;
  if (!data) return <p className="p-6 text-center text-xs text-[#A8A299]">Loading…</p>;
  return (
    <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden shadow-sm" data-unbilled-panel>
      <div className="px-4 py-3 border-b border-[#1C2D4A] flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-bold text-sm text-[#F4EFE6]">Money not billed</h2>
          <p className="text-[11px] text-[#A8A299]">Work done with no invoice yet, biggest first. "Make invoice draft" opens the invoice form filled in; you check it and save.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-mono text-xs font-bold text-amber-300" data-unbilled-total>To bill: {formatINR(data.toBillINR)}</span>
          {data.atRiskINR > 0 && <span className="font-mono text-xs text-rose-300">At risk: {formatINR(data.atRiskINR)}</span>}
          <button type="button" onClick={exportExcel} disabled={!data.lines.length} className="px-3 py-1.5 rounded-lg bg-[#16263F] border border-[#26395A] text-[#F4EFE6] text-xs font-semibold disabled:opacity-40 min-h-[36px]">Excel</button>
        </div>
      </div>
      {!data.lines.length ? (
        <p className="p-6 text-center text-xs text-[#A8A299]">Nothing waiting: every job that sailed or arrived is invoiced.</p>
      ) : (
        <div className="divide-y divide-[#1C2D4A]">
          <Shown list={data.lines}>
            {l => (
              <div key={l.key} className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center gap-2 text-xs" data-unbilled-line={l.kind}>
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${l.kind === 'loss' || l.kind === 'do_unpaid' ? 'bg-rose-950/60 text-rose-300 border border-rose-800/60' : 'bg-amber-950/50 text-amber-300 border border-amber-800/50'}`}>{UNBILLED_KIND_LABEL[l.kind]}</span>
                    <button type="button" onClick={() => openJob(l.jobId)} className="font-mono font-bold text-[#E88B2A] hover:underline">{l.jobId}</button>
                    <span className="text-[#F4EFE6] truncate">{l.party}</span>
                  </div>
                  <p className="text-[11px] text-[#A8A299] mt-0.5">{l.what}{l.ageDays !== null ? ` · ${l.ageDays} day${l.ageDays === 1 ? '' : 's'}` : ''}</p>
                </div>
                <span className="font-mono font-bold text-[#F4EFE6] sm:w-32 sm:text-right">{formatINR(l.amountINR)}</span>
                <button type="button" onClick={() => act(l)} className="px-3 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold min-h-[36px] sm:w-44">{l.action}</button>
              </div>
            )}
          </Shown>
        </div>
      )}
    </div>
  );
};

export default UnbilledPanel;
