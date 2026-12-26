import React, { useEffect } from 'react';
import {
  Ship,
  Clock,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Plus,
  Package,
  Download
} from 'lucide-react';
import { EgmFiling, EgmConsignmentDetail, NewManifestPayload } from '../types';
import { Sailing } from '../../types';
import { useEgmManager } from '../hooks/useEgmManager';
import { EgmManifestList } from './EgmManifestList';
import { EgmDetailView } from './EgmDetailView';
import { IemLodgmentModal } from './IemLodgmentModal';
import { SupplementaryAmendmentModal } from './SupplementaryAmendmentModal';
import { NewManifestModal } from './NewManifestModal';
import { bucketSailings } from '../../lib/manifestDocs';
import { EgmLineSource, resolveEgmLines, egmTotals, egmFilingBlockers } from '../utils/egmLines';
import { exportVoyageRows } from '../../lib/egmVoyages';

export interface EgmFilingModuleProps {
  initialFilings?: EgmFiling[];
  initialConsignments?: Record<string, EgmConsignmentDetail>;
  sailings?: Sailing[];
  currentUser?: { name: string; title: string };
  onToast?: (type: 'success' | 'error' | 'warning' | 'info', title: string, desc?: string) => void;
  onDownloadPackage?: () => void;
  onFilingsChange?: (filings: EgmFiling[]) => void;
  /** Fix 11 B6: gets the EGM number from the server */
  requestNumber?: (docDateIso: string) => Promise<{ ok: true; number: string } | { ok: false; error: string; offline?: boolean }>;
  onPrintEgm?: (filing: EgmFiling, consignments: Record<string, EgmConsignmentDetail>) => void;
  /** Fix 11 D12: called once an EGM is recorded as filed */
  onFiled?: (filing: EgmFiling, overrideReason?: string) => void;
  /** The company's own HBLs / jobs / VGMs. Manifest lines are built from these, never typed in. */
  lineSource?: EgmLineSource;
  /** G6: open the desk on this vessel + voyage (from the Sailing Hub "1. EGM" button). */
  focusVoyage?: { vesselName: string; voyageNo: string };
  className?: string;
}

export const EgmFilingModule: React.FC<EgmFilingModuleProps> = ({
  initialFilings,
  initialConsignments,
  sailings = [],
  currentUser,
  onToast,
  onDownloadPackage,
  onFilingsChange,
  requestNumber,
  onPrintEgm,
  onFiled,
  lineSource,
  focusVoyage,
  className = ''
}) => {
  const {
    filings,
    selectedFiling,
    setSelectedFilingId,
    activeTab,
    setActiveTab,
    searchQuery,
    setSearchQuery,
    filteredFilings,
    pendingCount,
    overdueCount,
    urgentCount,
    filedCount,
    amendedCount,
    consignments,
    // Modals
    showIemModal,
    setShowIemModal,
    showAmendModal,
    setShowAmendModal,
    showNewManifestModal,
    setShowNewManifestModal,
    // Actions
    addNewManifest,
    fileWithIem,
    fileSupplementaryAmendment,
    exportCsv
  } = useEgmManager({
    initialFilings,
    initialConsignments,
    sailings,
    currentUser,
    onToast,
    onFilingsChange,
    requestNumber,
    onFiled
  });

  // G6: open on the voyage the person came from: its filing when there is one, else the list narrowed to that vessel
  useEffect(() => {
    if (!focusVoyage?.vesselName) {
      setSearchQuery('');
      return;
    }
    const n = (v?: string) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const hit = filings.find(f => n(f.vesselName) === n(focusVoyage.vesselName) && n(f.voyageNumber) === n(focusVoyage.voyageNo));
    if (hit) {
      setSelectedFilingId(hit.id);
      setSearchQuery('');
    } else {
      setSearchQuery(focusVoyage.vesselName);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusVoyage?.vesselName, focusVoyage?.voyageNo]);

  return (
    <div className={`space-y-6 ${className}`}>
      {/* Module Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#0F1D33] border border-[#26395A] rounded-2xl p-4 sm:p-5 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="p-2.5 rounded-xl bg-[#E88B2A]/20 text-[#E88B2A] border border-[#E88B2A]/30">
            <Ship className="w-5 h-5" />
          </span>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-display font-black text-[#F4EFE6] tracking-tight">
                Export General Manifest (EGM)
              </h1>
              {urgentCount > 0 && (
                <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-amber-950 text-amber-300 border border-amber-800">
                  {urgentCount} Urgent (&lt; 48h)
                </span>
              )}
              {overdueCount > 0 && (
                <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-rose-950 text-rose-300 border border-rose-800 animate-pulse">
                  {overdueCount} Overdue (&gt; 7d)
                </span>
              )}
            </div>
            <p className="text-xs text-[#A8A299]">
              Export Manifest — CHA Handoff Pack &bull; Reference copy (SCMTR: SDM filed on ICEGATE 2.0; filed via licensed CHA)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {onDownloadPackage && (
            <button
              onClick={onDownloadPackage}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] text-[#F4EFE6] text-xs font-semibold transition-colors"
              title="Download standalone EGM code bundle for integration"
            >
              <Package className="w-4 h-4 text-[#E88B2A]" />
              <span>Download EGM Code (.zip)</span>
            </button>
          )}

          <button
            onClick={() => setShowNewManifestModal(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs transition-colors shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>+ New Vessel Manifest</span>
          </button>
        </div>
      </div>

      {/* 4 Stat KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Pending Filings</span>
            <span className="p-1.5 rounded-lg bg-amber-950/60 text-amber-400">
              <Clock className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-[#F4EFE6] font-mono">{pendingCount}</span>
          {(() => {
            // Round 11 fix 1 (B5): "older than 7 days" counts ONLY sailings more than 7 days in the past.
            const pending = filings.filter(f => f.status === 'Draft');
            const b = bucketSailings(pending.map(f => f.sailedDate));
            const parts: string[] = [];
            if (b.within7 > 0) parts.push(`${b.within7} sailed within last 7 days`);
            if (b.olderThan7 > 0) parts.push(`${b.olderThan7} older (>7d)`);
            if (b.notSailed > 0) parts.push(`${b.notSailed} not sailed yet`);
            return (
              <span className="text-[11px] text-[#A8A299] block mt-1">
                {pendingCount === 0
                  ? 'No pending EGM filings'
                  : b.olderThan7 === 0 && b.notSailed === 0
                  ? 'All sailed within 7-day statutory window'
                  : parts.join(' • ')}
              </span>
            );
          })()}
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Urgent (&lt; 48 Hours)</span>
            <span className="p-1.5 rounded-lg bg-rose-950/60 text-rose-400">
              <AlertTriangle className="w-4 h-4" />
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-2xl font-black text-amber-300 font-mono">{urgentCount}</span>
            <span className="px-2 py-0.5 rounded bg-rose-950/80 border border-rose-800 text-[11px] font-mono font-bold text-rose-300">
              Overdue: {overdueCount}
            </span>
          </div>
          <span className="text-[11px] text-[#A8A299] block mt-1">
            Due within 48h (past-due tracked separately as Overdue)
          </span>
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Shared with CHA</span>
            <span className="p-1.5 rounded-lg bg-emerald-950/60 text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-emerald-400 font-mono">{filedCount}</span>
          <span className="text-[11px] text-emerald-300/80 block mt-1">CHA Handoff Pack Ready / Logged</span>
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Amended EGM</span>
            <span className="p-1.5 rounded-lg bg-sky-950/60 text-sky-400">
              <RefreshCw className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-sky-400 font-mono">{amendedCount}</span>
          <span className="text-[11px] text-[#A8A299] block mt-1">Supplementary filed</span>
        </div>
      </div>

      {/* Main View: Detail / Builder vs Tabbed List */}
      {selectedFiling ? (
        <EgmDetailView
          filing={selectedFiling}
          consignments={consignments}
          lineSource={lineSource}
          onBack={() => setSelectedFilingId(null)}
          onExportCsv={f => exportCsv(f, lineSource ? resolveEgmLines(f, consignments, lineSource) : undefined)}
          onOpenIemModal={() => setShowIemModal(true)}
          onOpenAmendModal={() => setShowAmendModal(true)}
          onPrintEgm={onPrintEgm ? (f) => onPrintEgm(f, consignments) : undefined}
        />
      ) : (
        <EgmManifestList
          filings={filteredFilings}
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          pendingCount={pendingCount}
          urgentCount={urgentCount}
          onSelectFiling={f => setSelectedFilingId(f.id)}
          onExportCsv={exportCsv}
          voyageRows={lineSource ? exportVoyageRows(lineSource.shipments, lineSource.hbls, lineSource.chaJobs || []) : []}
          containerCountFor={lineSource ? (f => egmTotals(resolveEgmLines(f, consignments, lineSource)).containers) : undefined}
        />
      )}

      {/* Modals */}
      {selectedFiling && (
        <>
          {(() => {
            // Fix 11 D12: live totals from the resolved lines (never the copies taken when the EGM was made) and the
            // reasons it is not ready to file
            const liveLines = lineSource ? resolveEgmLines(selectedFiling, consignments, lineSource) : [];
            const liveTotals = lineSource ? egmTotals(liveLines) : null;
            return (
              <IemLodgmentModal
                filing={selectedFiling}
                isOpen={showIemModal}
                liveHblCount={liveTotals ? liveLines.length : undefined}
                liveContainerCount={liveTotals ? liveTotals.containers : undefined}
                blockers={lineSource ? egmFilingBlockers(selectedFiling, liveLines, lineSource) : []}
                onClose={() => setShowIemModal(false)}
                onSubmit={(iemNumber, overrideReason) => {
                  fileWithIem(selectedFiling.id, iemNumber, overrideReason);
                  setShowIemModal(false);
                }}
              />
            );
          })()}

          <SupplementaryAmendmentModal
            filing={selectedFiling}
            isOpen={showAmendModal}
            onClose={() => setShowAmendModal(false)}
            onSubmit={params => {
              fileSupplementaryAmendment(selectedFiling.id, params);
              setShowAmendModal(false);
            }}
          />
        </>
      )}

      <NewManifestModal
        isOpen={showNewManifestModal}
        lineSource={lineSource}
        sailings={sailings}
        onClose={() => setShowNewManifestModal(false)}
        onSubmit={async payload => {
          const created = await addNewManifest(payload);
          if (!created) return; // refused (e.g. future sailed date): keep the form open
          setShowNewManifestModal(false);
          setSelectedFilingId(created.id);
        }}
      />
    </div>
  );
};
