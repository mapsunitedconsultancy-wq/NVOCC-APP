/** Fix 14 N5: History on the job page. Shows buildJobHistory (src/lib/jobHistory.ts); read only. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Printer, RotateCw } from 'lucide-react';
import type { Shipment } from '../../types';
import { useApp } from '../../context/AppContext';
import { buildJobHistory, filterHistory, historyCsv, HISTORY_FILTERS, jobRefs, NO_HISTORY, type HistoryKind, type HistoryRow } from '../../lib/jobHistory';
import { auditTimeText } from '../../utils/systemClock';

const KIND_STYLE: Record<HistoryKind, string> = { documents: 'text-sky-300', money: 'text-emerald-300', status: 'text-[#E88B2A]', messages: 'text-violet-300', other: 'text-[#A8A299]' };
const KIND_NAME: Record<HistoryKind, string> = { documents: 'Document', money: 'Money', status: 'Status', messages: 'Message', other: 'Job' };
/** The PDF font has no ₹ or arrow. */
const pdfText = (t: string) => t.replace(/₹\s?/g, 'Rs ').replace(/→/g, '->').replace(/[–—]/g, '-').replace(/[•·]/g, '|').replace(/[^\x20-\x7e\n]/g, ' ');

export const JobHistoryTab: React.FC<{ shipment: Shipment }> = ({ shipment }) => {
  const app = useApp();
  const { currentUser, loadJobHistory, setActiveView, setViewParam, showToast, firmDetails } = app;
  const [kind, setKind] = useState<HistoryKind | 'all'>('all'); const [search, setSearch] = useState(''); const [who, setWho] = useState('ALL'); const [what, setWhat] = useState('ALL');
  const [loading, setLoading] = useState(true); const [problem, setProblem] = useState('');
  const rows = useMemo(() => buildJobHistory(shipment, app as any, currentUser as any), [shipment, app.auditLogs, app.hbls, app.mbls, app.managedContainers, app.shippingInstructions, app.vgmDeclarations, app.deliveryOrders, app.invoices, app.vendorBills, app.documents, app.communications, app.sailings, app.truckingTrips, app.chaJobs, app.dgShipments, app.salesQuotations, app.arrivalNotices, app.shipments, currentUser]);
  const shown = filterHistory(rows, { kind, search, who, what });
  const people = useMemo(() => [...new Set(rows.map(r => r.who))].filter(w => w !== '—').sort(), [rows]); const actions = useMemo(() => [...new Set(rows.map(r => r.what))].sort(), [rows]);

  // the rows older than the ones the app loads at start are read from the database once, when the tab opens
  const alive = useRef(true); useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const load = async () => { setLoading(true); const why = await loadJobHistory(shipment.id, [...jobRefs(shipment, app as any).keys()].concat(shipment.id, shipment.hblNo || '', shipment.mblNo || '')); if (!alive.current) return; setProblem(why); setLoading(false); };
  useEffect(() => { void load(); }, [shipment.id]);

  const open = (r: HistoryRow) => { if (!r.open) return; setActiveView(r.open.view as any); setViewParam(r.open.param); };
  const csv = () => {
    const url = URL.createObjectURL(new Blob([`\ufeff${historyCsv(shown)}`], { type: 'text/csv;charset=utf-8;' })); const a = document.createElement('a'); a.href = url; a.download = `History_${shipment.id.replace(/[^\w-]+/g, '-')}.csv`; a.click(); URL.revokeObjectURL(url);
    showToast('success', 'History downloaded', `${shown.length} line${shown.length === 1 ? '' : 's'} of ${shipment.id} (CSV).`);
  };
  const pdf = async () => {
    const { default: JsPDF } = await import('jspdf'); const doc = new JsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const company = pdfText(firmDetails?.legalName || firmDetails?.tradeName || ''); let y = 16; doc.setFont('helvetica', 'bold');
    if (company) { doc.setFontSize(11); doc.text(company, 14, y); y += 6; } doc.setFontSize(14); doc.text(pdfText(`History of job ${shipment.id}`), 14, y); y += 6;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.text(pdfText([[shipment.vesselName, shipment.voyageNumber].filter(Boolean).join(' '), [shipment.polCode, shipment.podCode].filter(Boolean).join(' -> '), `${shown.length} lines`, `Printed ${auditTimeText(new Date())}`].filter(Boolean).join(' | ')), 14, y); y += 3; doc.line(14, y, 196, y); y += 7;
    for (const r of shown) {
      const detail = r.detail ? doc.splitTextToSize(pdfText(r.detail), 178) as string[] : []; if (y + 4.5 + detail.length * 4.2 > 284) { doc.addPage(); y = 18; }
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.text(pdfText(`${r.when}  ${r.what}`), 14, y); doc.setFont('helvetica', 'normal'); doc.text(pdfText(r.who), 196, y, { align: 'right' }); y += 4.4;
      for (const line of detail) { if (y > 286) { doc.addPage(); y = 18; } doc.text(line, 18, y); y += 4.2; } y += 2.4;
    }
    const pages = doc.getNumberOfPages(); for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFontSize(8); doc.text(`Page ${i} of ${pages}`, 196, 292, { align: 'right' }); }
    doc.save(`History_${shipment.id.replace(/[^\w-]+/g, '-')}.pdf`); showToast('success', 'History downloaded', `${shown.length} line${shown.length === 1 ? '' : 's'} of ${shipment.id} (PDF).`);
  };
  const field = 'bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-1.5 text-xs text-[#F4EFE6] min-w-0';

  return (
    <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3 text-xs" data-job-history>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-[#1C2D4A]">
        <div>
          <span className="font-bold text-sm text-[#F4EFE6]">History ({shown.length})</span>
          <p className="text-[11px] text-[#A8A299]">Who changed what on {shipment.id}, newest first. Nothing here can be edited.</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={csv} disabled={!shown.length} className="px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1E3860] border border-[#26395A] text-[#F4EFE6] font-semibold flex items-center gap-1.5 disabled:opacity-40"><Download className="w-3.5 h-3.5 text-[#E88B2A]" /> Export CSV</button>
          <button type="button" onClick={() => { void pdf().catch(() => showToast('error', 'PDF not made', 'Please try again.')); }} disabled={!shown.length} className="px-3 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold flex items-center gap-1.5 disabled:opacity-40"><Printer className="w-3.5 h-3.5" /> Export PDF</button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Show">
        {HISTORY_FILTERS.map(f => { const n = f.id === 'all' ? rows.length : rows.filter(r => r.kind === f.id).length; if (f.id === 'money' && !n) return null; return (
          <button key={f.id} type="button" data-history-filter={f.id} aria-pressed={kind === f.id} onClick={() => setKind(f.id)} className={`px-3 py-1.5 rounded-lg border font-semibold ${kind === f.id ? 'bg-[#E88B2A] border-[#E88B2A] text-[#0A1628]' : 'bg-[#16263F] border-[#26395A] text-[#F4EFE6] hover:bg-[#1E3860]'}`}>{f.label} ({n})</button>
        ); })}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search the history" aria-label="Search the history" className={field} />
        <select value={what} onChange={e => setWhat(e.target.value)} aria-label="Kind of change" className={field}><option value="ALL">Every change</option>{actions.map(a => <option key={a} value={a}>{a}</option>)}</select>
        <select value={who} onChange={e => setWho(e.target.value)} aria-label="Person" className={field}><option value="ALL">Everyone</option>{people.map(p => <option key={p} value={p}>{p}</option>)}</select>
      </div>

      {loading && <p className="text-[11px] text-[#A8A299]" role="status">Loading older changes…</p>}
      {!loading && problem && <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-lg border border-rose-800 bg-rose-950/40 text-rose-200" role="alert"><span>Older changes may be missing. {problem}</span><button type="button" onClick={() => void load()} className="px-2.5 py-1 rounded border border-rose-700 font-semibold flex items-center gap-1"><RotateCw className="w-3 h-3" /> Try again</button></div>}

      <div className="space-y-2 max-h-[560px] overflow-y-auto pr-1">
        {shown.map(r => (
          <div key={r.id} data-history-row={r.kind} className="p-2.5 rounded-lg bg-[#16263F] border border-[#1C2D4A] flex flex-col sm:flex-row sm:items-start justify-between gap-1 sm:gap-3">
            <div className="min-w-0">
              <p className="text-[#F4EFE6]"><span className={`text-[10px] font-bold mr-2 ${KIND_STYLE[r.kind]}`}>{KIND_NAME[r.kind]}</span><span className="font-semibold">{r.what}</span></p>
              {r.detail && <p className="text-[#F4EFE6] mt-0.5 break-words">{r.detail}</p>}
              {r.open && <button type="button" data-history-open={r.open.view} onClick={() => open(r)} className="mt-1 text-[11px] text-sky-400 hover:underline">Open {r.open.label}</button>}
            </div>
            <div className="sm:text-right shrink-0"><span className="block font-mono text-[10px] text-[#A8A299]" data-audit-time>{r.when}</span><span className="block text-[11px] text-[#A8A299]">{r.who}</span></div>
          </div>
        ))}
        {!shown.length && !loading && <p className="py-8 text-center text-[#A8A299]" data-no-history>{rows.length ? 'Nothing matches this filter.' : NO_HISTORY}</p>}
      </div>
    </div>
  );
};
export default JobHistoryTab;
