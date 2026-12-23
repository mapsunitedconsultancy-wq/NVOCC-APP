import React from 'react';
import {
  ArrowLeft,
  FileSpreadsheet,
  CheckCircle2,
  RefreshCw,
  ShieldCheck,
  Container,
  Scale,
  Printer,
  Calendar,
  AlertTriangle
} from 'lucide-react';
import { EgmFiling, EgmConsignmentDetail } from '../types';
import { getSailedDaysAgoLabel } from '../utils/icegateExport';
import { noticeDate } from '../../lib/arrivalNoticeView';
import { EgmLineSource, egmCompleteness, egmTotals, resolveEgmLines } from '../utils/egmLines';

interface EgmDetailViewProps {
  filing: EgmFiling;
  consignments: Record<string, EgmConsignmentDetail>;
  /** The company's own HBLs / jobs / VGMs: the same lines the print uses. */
  lineSource?: EgmLineSource;
  onBack: () => void;
  onExportCsv: (filing: EgmFiling) => void;
  onOpenIemModal: () => void;
  onOpenAmendModal: () => void;
  onPrintEgm?: (filing: EgmFiling) => void;
}

export const EgmDetailView: React.FC<EgmDetailViewProps> = ({
  filing,
  consignments,
  lineSource,
  onBack,
  onExportCsv,
  onOpenIemModal,
  onOpenAmendModal,
  onPrintEgm
}) => {
  // Round 11 fix 1 (B3): lines come from the company's real HBLs/jobs; builder and print use the same function.
  const lines = resolveEgmLines(filing, consignments, lineSource || { hbls: [], shipments: [], vgmDeclarations: [] });
  const totals = egmTotals(lines);
  const hasLiveTotals = lines.length > 0;
  const incomplete = lines.filter(l => !l.validated);
  // Fix 9 D8: complete only against EVERY export job on this voyage; before sailing there is no deadline yet
  const comp = egmCompleteness(filing, lines, lineSource || { hbls: [], shipments: [] });
  return (
    <div className="space-y-4 animate-in fade-in duration-150">
      {/* Top Header Card */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-[#16263F] border border-[#26395A] rounded-2xl p-4 shadow-sm">
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            className="p-2 rounded-xl bg-[#0F1D33] text-[#A8A299] hover:text-[#F4EFE6] border border-[#26395A] transition-colors"
            title="Back to Manifest List"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-base sm:text-lg font-bold text-[#F4EFE6] font-mono tracking-tight">
                {filing.vesselVoyage}
              </h2>
              <span
                className={`px-2.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                  filing.status === 'Filed'
                    ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                    : filing.status === 'Amended'
                    ? 'bg-sky-950 text-sky-300 border border-sky-800'
                    : 'bg-amber-950 text-amber-300 border border-amber-800'
                }`}
              >
                {filing.status}
              </span>
              {filing.status === 'Draft' && filing.hoursRemaining <= 0 && (
                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-950 text-rose-300 border border-rose-800 animate-pulse">
                  Overdue by {Math.max(1, Math.ceil(Math.abs(filing.hoursRemaining) / 24))} days
                </span>
              )}
              {filing.status === 'Draft' && filing.hoursRemaining > 0 && filing.isDeadlineUrgent && (
                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-950 text-amber-300 border border-amber-800">
                  Urgent • {filing.hoursRemaining}h Remaining
                </span>
              )}
            </div>
            <p className="text-xs text-[#A8A299] mt-0.5">
              POL: <strong className="text-[#F4EFE6]">{filing.pol}</strong> &bull; POD:{' '}
              <strong className="text-[#F4EFE6]">{filing.pod}</strong> &bull;{' '}
              {comp.sailed ? (
                <>
                  Sailed: {noticeDate(filing.sailedDate)} ({getSailedDaysAgoLabel(filing.sailedDate).label}) &bull; Deadline:{' '}
                  <span className="text-rose-400 font-bold">{noticeDate(filing.filingDeadline)}</span>
                </>
              ) : (
                <span data-egm-before-sailing>
                  {filing.sailedDate ? `Sailing ${noticeDate(filing.sailedDate)}` : 'Sailing date not set'} &bull; Deadline starts at sailing
                </span>
              )}
            </p>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => onExportCsv(filing)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F1D33] hover:bg-[#1D3251] border border-[#26395A] text-[#F4EFE6] text-xs font-semibold transition-colors"
            title="Download official ICEGATE flat file"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
            <span>Download ICEGATE CSV</span>
          </button>

          {onPrintEgm && (
            <button
              onClick={() => onPrintEgm(filing)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] text-xs font-bold transition-colors shadow-sm"
              title="Open EGM print preview"
            >
              <Printer className="w-4 h-4" />
              <span>Print EGM</span>
            </button>
          )}

          {filing.status === 'Draft' && (
            <button
              onClick={onOpenIemModal}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors shadow-sm"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Mark as Filed (Enter IEM)</span>
            </button>
          )}

          {filing.status === 'Filed' && (
            <button
              onClick={onOpenAmendModal}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold transition-colors shadow-sm"
            >
              <RefreshCw className="w-4 h-4" />
              <span>File Supplementary Amendment</span>
            </button>
          )}
        </div>
      </div>

      {/* 3 Metric Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5 flex items-center justify-between">
          <div>
            <span className="text-xs text-[#A8A299] block font-medium">{comp.sailed ? 'Total Sailed HBLs' : 'HBLs'}</span>
            <span className="text-xl font-bold text-[#F4EFE6] font-mono mt-0.5 block">
              {filing.hblList.length} Consignments
            </span>
            <span className={`text-[11px] block mt-0.5 ${comp.ready ? 'text-emerald-400' : 'text-amber-300'}`} data-egm-complete={comp.percent}>
              {comp.ready
                ? `100% Manifest Complete (${hasLiveTotals ? totals.containers : filing.containerCount} Containers)`
                : `${comp.percent}% complete · ${comp.validated} of ${comp.total} job${comp.total === 1 ? '' : 's'} ready (${hasLiveTotals ? totals.containers : filing.containerCount} Containers)`}
            </span>
            {comp.missingJobs.length > 0 && (
              <span className="text-[11px] text-rose-300 block mt-0.5" data-egm-missing-jobs>
                Not on this EGM: {comp.missingJobs.join(', ')}
              </span>
            )}
          </div>
          <div className="p-2.5 rounded-xl bg-[#16263F] text-[#E88B2A] border border-[#26395A]">
            <Container className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5 flex items-center justify-between">
          <div>
            <span className="text-xs text-[#A8A299] block font-medium">Total Gross Cargo Weight</span>
            <span className="text-xl font-bold text-[#F4EFE6] font-mono mt-0.5 block">
              {((hasLiveTotals ? totals.grossKg : filing.totalGrossWtKg) / 1000).toFixed(1)} MT
            </span>
            <span className="text-[11px] text-[#A8A299] block mt-0.5 font-mono">
              {(hasLiveTotals ? totals.grossKg : filing.totalGrossWtKg).toLocaleString()} KG
            </span>
          </div>
          <div className="p-2.5 rounded-xl bg-[#16263F] text-sky-400 border border-[#26395A]">
            <Scale className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5 flex items-center justify-between">
          <div>
            <span className="text-xs text-[#A8A299] block font-medium">ICEGATE IEM Reference</span>
            <span className="text-sm font-bold text-[#E88B2A] font-mono mt-0.5 block truncate max-w-[200px]">
              {filing.iemNumber || 'Pending Lodgment'}
            </span>
            <span className="text-[11px] text-[#A8A299] block mt-0.5">
              {filing.filedAt ? `Lodged on ${filing.filedAt}` : comp.sailed ? '7-day statutory deadline active' : 'Deadline starts at sailing'}
            </span>
          </div>
          <div className="p-2.5 rounded-xl bg-[#16263F] text-emerald-400 border border-[#26395A]">
            <ShieldCheck className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Consignments Table */}
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden shadow-sm">
        <div className="px-4 py-3 border-b border-[#1C2D4A] flex justify-between items-center bg-[#16263F]/50">
          <h3 className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider">
            Consignments Included in Manifest ({filing.hblList.length} Items)
          </h3>
          <span className={`text-[11px] font-mono ${comp.ready ? 'text-emerald-400' : 'text-amber-300'}`} data-egm-file-ready={comp.ready ? 'yes' : 'no'}>
            {comp.ready ? 'CHA handoff file ready (ICEGATE flat file, format FGM)' : `File not ready: ${comp.missingJobs.length > 0 ? `${comp.missingJobs.length} job(s) not on the EGM` : ''}${comp.missingJobs.length > 0 && comp.incompleteLines > 0 ? ', ' : ''}${comp.incompleteLines > 0 ? `${comp.incompleteLines} line(s) incomplete` : ''}${comp.total === 0 ? 'no HBLs yet' : ''}`}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0A1628] text-[#A8A299] border-b border-[#1C2D4A] font-semibold text-[11px]">
              <tr>
                <th className="p-3">Line</th>
                <th className="p-3">House B/L No</th>
                <th className="p-3">Shipper / Consignee</th>
                <th className="p-3">Container & Seal</th>
                <th className="p-3">Size</th>
                <th className="p-3">Gross Wt (KG)</th>
                <th className="p-3">Cargo Description</th>
                <th className="p-3 text-right">ICEGATE Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1C2D4A] text-[#F4EFE6]">
              {filing.hblList.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-6 text-center text-[#A8A299] text-xs">
                    No HBLs linked yet — attach the company's own HBLs for this sailing.
                  </td>
                </tr>
              ) : lines.map((line, idx) => {
                return (
                  <tr key={idx} className="hover:bg-[#16263F]/50 transition-colors">
                    <td className="p-3 font-mono text-[#A8A299]">{idx + 1}</td>
                    <td className="p-3 font-mono font-bold text-[#E88B2A]">{line.hblNumber}</td>
                    <td className="p-3">
                      <span className="font-semibold block truncate max-w-[220px]">
                        {line.shipperName || '—'}
                      </span>
                      <span className="text-[10px] text-[#A8A299] block truncate max-w-[220px]">
                        {line.consigneeName || '—'}
                      </span>
                    </td>
                    <td className="p-3 font-mono text-[11px]">
                      {line.containers.length === 0 ? '—' : line.containers.map(c => (
                        <span key={c.containerNumber} className="block">
                          {c.containerNumber}
                          <span className="text-[10px] text-[#A8A299] block">Seal: {c.sealNumber || '—'}</span>
                        </span>
                      ))}
                    </td>
                    <td className="p-3 text-[11px] font-mono">
                      {line.containers.length === 0 ? '—' : line.containers.map(c => (
                        <span key={c.containerNumber} className="block">{c.sizeType || '—'}</span>
                      ))}
                    </td>
                    <td className="p-3 font-mono font-semibold">
                      {line.grossWeightKg.toLocaleString()}
                    </td>
                    <td className="p-3 text-[11px] text-[#A8A299] max-w-[220px] truncate">
                      {line.cargoDescription || '—'}
                    </td>
                    <td className="p-3 text-right">
                      {line.validated ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-950 text-emerald-300 border border-emerald-800">
                          VALIDATED
                        </span>
                      ) : line.missing.length === 0 && line.pendingSbLeo ? (
                        <span
                          className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-950 text-amber-300 border border-amber-800"
                          title="Enter the Shipping Bill number and the LEO date (Customs / CHA)"
                        >
                          Pending SB/LEO
                        </span>
                      ) : (
                        <span
                          className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-950 text-amber-300 border border-amber-800"
                          title={`Missing: ${line.missing.join(', ')}`}
                        >
                          INCOMPLETE · {line.missing.join(', ')}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Supplementary Amendment History */}
      {filing.amendments && filing.amendments.length > 0 && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4">
          <h3 className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
            <RefreshCw className="w-3.5 h-3.5 text-sky-400" />
            <span>Supplementary EGM Filing History</span>
          </h3>
          <div className="space-y-2">
            {filing.amendments.map((amend, idx) => (
              <div
                key={amend.id || idx}
                className="p-3 rounded-lg bg-[#16263F] border border-[#26395A] text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sky-300 font-mono">{amend.reasonCode}</span>
                    <span className="text-[#F4EFE6]">{amend.reasonDescription}</span>
                  </div>
                  <span className="text-[10px] text-[#A8A299] block mt-0.5">
                    Authorized: {amend.approvedBy} &bull; Filed on {amend.filedAt}
                  </span>
                </div>
                <div className="font-mono text-xs text-[#F4EFE6] bg-[#0F1D33] px-2.5 py-1 rounded border border-[#26395A] shrink-0">
                  Revised Gross Wt: <strong className="text-emerald-400">{(amend.newValues.totalGrossWtKg || 0).toLocaleString()} KG</strong>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
