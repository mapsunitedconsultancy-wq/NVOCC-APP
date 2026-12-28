import { EmptyList, Shown } from '../../components/common/EmptyList';
import { shortCarrierName } from '../../lib/carrierLabel';
import { askYesNo } from '../../lib/questionDialog';
import { can } from '../../utils/rbac';
import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { MBL } from '../../types';
import {
  Layers,
  Plus,
  CheckCircle2,
  AlertCircle,
  FileText,
  ExternalLink,
  Printer,
  Download,
  Search,
  Filter,
  Ship,
  Boxes,
  DollarSign,
  Clock,
  Radio,
  Check,
  ShieldCheck,
  ArrowRight,
  MessageSquare,
  RefreshCw,
  LayoutGrid,
  Table as TableIcon,
  ArrowLeft,
  Eye
} from 'lucide-react';
import { formatUSD } from '../../utils/formatters';
import { getPortDisplayName } from '../../utils/portUtils';
import { isLiveMbl, mblCancelBlock, mblEditRule } from '../../lib/mblActions';
import { usePermission } from '../../utils/usePermission';
import { FilePreview } from '../../components/common/FilePreview';
import { legacyFileRef } from '../../lib/fileStore';
import { RecordMblModal } from './RecordMblModal';
import { waitingRead } from '../../lib/readHandoff';
import { useDocMatch } from '../../lib/useDocMatch';
import { DocDiffBadge } from '../../components/common/DocDiffBadge';
import { OverrideReasonDialog } from '../../components/common/OverrideReasonDialog';
import { formatSystemTimestamp, formatDateStandard, getSystemDate, getSystemDateISO } from '../../utils/systemClock';
import { buildCsnPackCsv, buildCsnPackJson } from '../../lib/csnPack';
import { getNow } from '../../lib/time';
import { reconcileMblRecord } from '../../lib/iso6346';
import { buildCsv } from '../../lib/csvCell';
import { reconciledBadgeText, summariseMblReconciliation } from '../../lib/mblReconView';
import { WhatsAppPreviewModal } from '../../components/common/WhatsAppPreviewModal';
import { voyageSlotSummary } from '../../lib/slotPurchases';
import { companyRateFor } from '../../lib/companyFx';
import { formatINR } from '../../utils/formatters';

export const MblPage: React.FC = () => {
  const { mbls, updateMBL, setActivePrintDoc, showToast, hbls, currentUser, firmDetails, viewParam, setViewParam, setActiveView, addAuditLog, cancelMBL, deliveryOrders, shipments, invoices, exchangeRates } = useApp();
  const mblFxRate = companyRateFor('USD', invoices, exchangeRates).rate;
  const perm = usePermission();
  // Fix 9 C4: edit and cancel a saved MBL
  const [editingMbl, setEditingMbl] = useState<MBL | null>(null);
  const [cancelAsk, setCancelAsk] = useState<MBL | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const editWhy = (m: MBL) => perm.why('mbl.edit') || mblEditRule(m).blockReason;
  const cancelWhy = (m: MBL) => perm.why('mbl.cancel') || (m.status === 'Cancelled' ? 'Already cancelled' : mblCancelBlock(m, deliveryOrders));
  // A cancelled MBL keeps its record but drops out of open counts and reconciliation.
  const liveMbls = mbls.filter(isLiveMbl);

  // Fix 13 B3: the document check of every job under an MBL (its own job and the jobs of its HBLs)
  const { match: docMatch } = useDocMatch();
  const jobsUnder = (m: MBL): string[] => [...new Set([m.shipmentId || '', ...hbls.filter(h => h.status !== 'Cancelled' && ((m.linkedHbls || []).includes(h.hblNumber) || (m.mblNumber && h.mblNumber === m.mblNumber))).map(h => h.shipmentId)].filter(Boolean))];
  const diffBadge = (m: MBL) => (m.status === 'Cancelled' ? null : <DocDiffBadge jobIds={jobsUnder(m)} match={docMatch} title={`Document check · MBL ${m.mblNumber}`} />);

  const [searchTerm, setSearchTerm] = useState('');
  const [carrierFilter, setCarrierFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');

  const [isRecordModalOpen, setIsRecordModalOpen] = useState(() => waitingRead('carrier_mbl')); // Fix 13: an MBL read in the Vault opens the form
  const [reconcileMbl, setReconcileMbl] = useState<MBL | null>(null);
  const [overrideAsk, setOverrideAsk] = useState<{ mbl: MBL; issues: string[] } | null>(null);
  const [ediMbl, setEdiMbl] = useState<MBL | null>(null);
  const [selectedMblForWa, setSelectedMblForWa] = useState<MBL | null>(null);

  const detailMbl = viewParam && !viewParam.startsWith('filter:')
    ? mbls.find(m => m.id === viewParam || m.mblNumber === viewParam)
    : null;

  const mblReconMap = React.useMemo(() => {
    const map = new Map<string, ReturnType<typeof reconcileMblRecord>>();
    mbls.forEach(item => {
      // Fix 9 C14: a cancelled HBL is out of MBL reconciliation
      map.set(item.id, reconcileMblRecord(item, hbls.filter(h => h.status !== 'Cancelled'), mbls));
    });
    return map;
  }, [mbls, hbls]);

  const reconciledMblsCount = liveMbls.filter(m => mblReconMap.get(m.id)?.isReconciled).length;

  // Filtered MBL list
  const filteredMbls = mbls.filter(m => {
    const matchesSearch =
      m.mblNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
      m.carrierName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      m.carrierBookingRef.toLowerCase().includes(searchTerm.toLowerCase()) ||
      m.vesselVoyage.toLowerCase().includes(searchTerm.toLowerCase()) ||
      m.pod.toLowerCase().includes(searchTerm.toLowerCase()) ||
      m.containerNumbers.some(c => c.toLowerCase().includes(searchTerm.toLowerCase())) ||
      m.linkedHbls.some(h => h.toLowerCase().includes(searchTerm.toLowerCase()));

    const matchesCarrier =
      carrierFilter === 'ALL' ||
      m.carrierName.toLowerCase().includes(carrierFilter.toLowerCase());

    const matchesStatus =
      statusFilter === 'ALL' ||
      m.status.toLowerCase() === statusFilter.toLowerCase();

    return matchesSearch && matchesCarrier && matchesStatus;
  });

  // KPI Metrics
  const totalTeuCount = liveMbls.reduce((sum, m) => sum + (m.totalTeu || 0), 0);
  const totalFreightCommitted = liveMbls.reduce((sum, m) => sum + (m.freightAmountUSD || 0), 0);
  const originalsReceivedCount = liveMbls.filter(m => m.status === 'Originals Received' || m.status === 'Telex Released').length;

  const getCarrierBadge = (carrierName: string) => {
    const c = carrierName.toLowerCase();
    if (c.includes('msc')) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-700 text-[10px] font-bold">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-400"></span> MSC
        </span>
      );
    }
    if (c.includes('maersk')) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-950 text-sky-300 border border-sky-700 text-[10px] font-bold">
          <span className="text-sky-400">★</span> MAERSK
        </span>
      );
    }
    if (/\bcma\b/.test(c)) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-950 text-blue-300 border border-blue-700 text-[10px] font-bold">
          <span className="text-rose-400 font-bold">⚓</span> CMA CGM
        </span>
      );
    }
    if (c.includes('hapag')) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-orange-950 text-orange-300 border border-orange-700 text-[10px] font-bold">
          <span className="text-orange-400">◆</span> HAPAG
        </span>
      );
    }
    if (/\bone\b/.test(c)) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-pink-950 text-pink-300 border border-pink-700 text-[10px] font-bold">
          <span className="text-pink-400">●</span> ONE
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#16263F] text-[#A8A299] border border-[#26395A] text-[10px] font-bold">
        {shortCarrierName(carrierName)}
      </span>
    );
  };

  const getStatusBadge = (status: MBL['status']) => {
    switch (status) {
      case 'Originals Received':
        return 'bg-emerald-950 text-emerald-300 border-emerald-800';
      case 'Telex Released':
        return 'bg-purple-950 text-purple-300 border-purple-800';
      case 'Issued':
        return 'bg-blue-950 text-blue-300 border-blue-800';
      case 'Surrendered':
        return 'bg-amber-950 text-amber-300 border-amber-800';
      case 'Cancelled':
        return 'bg-rose-950 text-rose-300 border-rose-800';
      case 'Carrier Draft':
      default:
        return 'bg-zinc-800 text-zinc-300 border-zinc-700';
    }
  };

  const exportMblManifestCsv = () => {
    const headers = ['MBL Number', 'Carrier', 'SCAC', 'Booking Ref', 'Vessel & Voyage', 'POL', 'POD', 'ETD', 'ETA', 'Total TEU', 'Gross Wt (KG)', 'Freight (USD)', 'Payment Status', 'Status', 'Containers', 'Linked HBLs'];
    // G4: blank (never "undefined" or "NaN") when a value was not entered; dates DD-MMM-YYYY
    const rows = filteredMbls.map(m => [
      m.mblNumber, m.carrierName, m.carrierScac, m.carrierBookingRef, m.vesselVoyage, m.pol, m.pod,
      formatDateStandard(m.etd), formatDateStandard(m.eta),
      m.totalTeu, m.totalWeightKg, m.freightAmountUSD, m.paymentStatus, m.status,
      (m.containerNumbers || []).join('; '), (m.linkedHbls || []).join('; '),
    ]);
    const blob = new Blob([buildCsv(headers, rows)], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `MBL_Register_${formatDateStandard(getSystemDate())}.csv`;
    a.click();
    showToast('success', 'Carrier Manifest Exported', 'Downloaded full MBL ocean manifest in CSV format.');
  };

  // D2: CSN pack (per vessel/voyage) — CSV for Excel or JSON, built from this voyage's HBLs. No ICEGATE call (R-f).
  const downloadCsnPack = (mbl: MBL, voyageHbls: typeof hbls, kind: 'csv' | 'json') => {
    const safe = (mbl.vesselVoyage || mbl.mblNumber || 'voyage').replace(/[^A-Za-z0-9_-]/g, '_');
    const content = kind === 'csv'
      ? buildCsnPackCsv(voyageHbls)
      : buildCsnPackJson(voyageHbls, mbls, { vesselVoyage: mbl.vesselVoyage, filedBy: currentUser.name, generatedAt: formatSystemTimestamp(getSystemDate()) });
    const blob = new Blob([content], { type: kind === 'csv' ? 'text/csv;charset=utf-8;' : 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `CSN_Pack_${safe}_${getSystemDateISO()}.${kind}`;
    a.click();
    addAuditLog('Exported CSN pack', 'MBL', mbl.mblNumber, `${currentUser.name} exported the CSN pack (${kind.toUpperCase()}) for ${mbl.vesselVoyage || mbl.mblNumber} (${voyageHbls.length} HBL(s)).`);
    showToast('success', 'CSN Pack Ready', `CSN pack for ${voyageHbls.length} HBL(s) downloaded as ${kind.toUpperCase()}. DRAFT — confirm with your customs broker before filing.`);
  };

  return (
    <div className="space-y-4 text-xs">
      {viewParam && !viewParam.startsWith('filter:') ? (
        !detailMbl ? (
          <div className="p-8 text-center text-xs bg-[#0F1D33] border border-[#26395A] rounded-xl">
            <p className="text-rose-400 font-semibold">Master Bill of Lading not found: {viewParam}</p>
            <button
              onClick={() => setViewParam(undefined)}
              className="mt-3 px-4 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] border border-[#26395A] font-semibold"
            >
              Back to MBL Operations
            </button>
          </div>
        ) : (() => {
          const matchingHbls = hbls.filter(h => !(h as any).deletedAt && ((!!h.mblNumber && h.mblNumber === detailMbl.mblNumber) || (detailMbl.linkedHbls || []).includes(h.hblNumber)));
          return (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
                <div>
                  <button
                    onClick={() => setViewParam(undefined)}
                    className="flex items-center gap-1.5 text-xs text-[#A8A299] hover:text-[#F4EFE6] transition-colors mb-1.5"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" /> Back to MBL Operations
                  </button>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h1 className="text-xl sm:text-2xl font-bold font-mono tracking-tight text-[#E88B2A]">
                      {detailMbl.mblNumber}
                    </h1>
                    {getCarrierBadge(detailMbl.carrierName)}
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${getStatusBadge(detailMbl.status)}`}>
                      {detailMbl.status}
                    </span>
                    {diffBadge(detailMbl)}
                    {detailMbl.status === 'Cancelled' && (
                      <span className="px-2 py-0.5 rounded text-[11px] font-black tracking-widest border-2 border-rose-500 text-rose-400" data-mbl-cancelled-mark>CANCELLED</span>
                    )}
                  </div>
                  {detailMbl.status === 'Cancelled' && (
                    <p className="text-[11px] text-rose-300 mt-1">Cancelled{detailMbl.cancelledAt ? ` on ${formatDateStandard(detailMbl.cancelledAt)}` : ''}{detailMbl.cancelledBy ? ` by ${detailMbl.cancelledBy}` : ''}. Reason: {detailMbl.cancelReason || '—'}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingMbl(detailMbl)}
                    disabled={Boolean(editWhy(detailMbl))}
                    title={editWhy(detailMbl) || 'Edit this MBL'}
                    data-mbl-edit
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1E3558] text-[#F4EFE6] border border-[#26395A] font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => { setCancelReason(''); setCancelAsk(detailMbl); }}
                    disabled={Boolean(cancelWhy(detailMbl))}
                    title={cancelWhy(detailMbl) || 'Cancel this MBL (reason required)'}
                    data-mbl-cancel
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-950/50 hover:bg-rose-900/60 text-rose-300 border border-rose-800 font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Cancel MBL
                  </button>
                  <button
                    onClick={() => setReconcileMbl(detailMbl)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1E3558] text-[#F4EFE6] border border-[#26395A] font-semibold"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    Audit HBLs
                  </button>
                  {/* D2: CSN pack for this voyage (Excel-openable CSV + JSON). No ICEGATE call (R-f). */}
                  <button
                    data-csn-pack-csv
                    onClick={() => downloadCsnPack(detailMbl, matchingHbls, 'csv')}
                    disabled={matchingHbls.length === 0}
                    title={matchingHbls.length === 0 ? 'No consolidated HBLs on this voyage yet' : 'Download the CSN pack as CSV (opens in Excel)'}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1E3558] text-sky-300 border border-[#26395A] font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Download className="w-3.5 h-3.5" />
                    CSN pack (Excel)
                  </button>
                  <button
                    data-csn-print
                    onClick={() => setActivePrintDoc({ type: 'CSN', data: { hbls: matchingHbls, voyage: detailMbl.vesselVoyage || detailMbl.mblNumber, isImport: shipments.find(s => s.id === matchingHbls[0]?.shipmentId)?.jobType === 'Import' } })}
                    disabled={matchingHbls.length === 0}
                    title={matchingHbls.length === 0 ? 'No consolidated HBLs on this voyage yet' : 'Voyage list and one page per House B/L. A draft copy for your customs broker, not a filing.'}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1E3558] text-sky-300 border border-[#26395A] font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Print CSN copy
                  </button>
                  <button
                    data-csn-pack-json
                    onClick={() => downloadCsnPack(detailMbl, matchingHbls, 'json')}
                    disabled={matchingHbls.length === 0}
                    title={matchingHbls.length === 0 ? 'No consolidated HBLs on this voyage yet' : 'Download the CSN pack as JSON'}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1E3558] text-sky-300 border border-[#26395A] font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Download className="w-3.5 h-3.5" />
                    CSN pack (JSON)
                  </button>
                  <button
                    onClick={() => setEdiMbl(detailMbl)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1E3558] text-sky-400 border border-[#26395A] font-semibold"
                  >
                    <Radio className="w-3.5 h-3.5" />
                    Line messages
                  </button>
                  <button
                    onClick={() => setSelectedMblForWa(detailMbl)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-950/70 hover:bg-emerald-900 text-emerald-300 border border-emerald-800 font-semibold"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    WhatsApp
                  </button>
                  <button
                    onClick={() => setActivePrintDoc({ type: 'MBL', data: detailMbl })}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold shadow-md"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    View / Print MBL PDF
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2 font-mono">
                  <span className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#E88B2A] block">Carrier Contract &amp; Vessel</span>
                  <div className="flex justify-between"><span className="text-[#A8A299] font-sans">Carrier:</span><span className="text-[#F4EFE6] font-bold">{detailMbl.carrierName}</span></div>
                  <div className="flex justify-between"><span className="text-[#A8A299] font-sans">Booking Ref:</span><span className="text-[#F4EFE6]">{detailMbl.carrierBookingRef}</span></div>
                  <div className="flex justify-between"><span className="text-[#A8A299] font-sans">Vessel / Voy:</span><span className="text-[#F4EFE6] font-bold">{detailMbl.vesselVoyage}</span></div>
                  <div className="flex justify-between"><span className="text-[#A8A299] font-sans">Freight (USD):</span><span className="text-emerald-400 font-bold">{formatUSD(detailMbl.freightAmountUSD)} ({detailMbl.paymentStatus})</span></div>
                </div>

                <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2 font-mono">
                  <span className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#E88B2A] block">Routing &amp; Schedule</span>
                  <div className="flex justify-between"><span className="text-[#A8A299] font-sans">POL:</span><span className="text-emerald-400 font-bold">{detailMbl.pol}</span></div>
                  <div className="flex justify-between"><span className="text-[#A8A299] font-sans">POD:</span><span className="text-sky-400 font-bold">{detailMbl.pod}</span></div>
                  <div className="flex justify-between"><span className="text-[#A8A299] font-sans">ETD:</span><span className="text-[#F4EFE6]">{formatDateStandard(detailMbl.etd)}</span></div>
                  <div className="flex justify-between"><span className="text-[#A8A299] font-sans">ETA:</span><span className="text-[#F4EFE6]">{formatDateStandard(detailMbl.eta)}</span></div>
                </div>

                <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#E88B2A] block">Slot Containers ({detailMbl.containerNumbers.length})</span>
                  <p className="font-mono text-[#F4EFE6]">{detailMbl.totalTeu} TEU • {(detailMbl.totalWeightKg || 0).toLocaleString()} KG</p>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {detailMbl.containerNumbers.map(c => (
                      <span key={c} className="px-2 py-0.5 rounded bg-[#16263F] border border-[#26395A] font-mono text-[11px] text-[#E88B2A]">{c}</span>
                    ))}
                  </div>
                </div>
              </div>

              {/* D19: slots bought vs used for this voyage (jobs linked through the consolidated HBLs) */}
              {(() => {
                const voyageJobs = shipments.filter(s => matchingHbls.some(h => h.shipmentId === s.id));
                const summary = voyageSlotSummary(voyageJobs, mblFxRate);
                if (summary.purchases.length === 0 && summary.bought === 0) return null;
                return (
                  <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2" data-mbl-slots>
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#E88B2A] block">Slots bought vs used (this voyage)</span>
                      <div className="flex items-center gap-3 text-[11px] text-[#A8A299]">
                        <span>Bought: <strong className="text-[#F4EFE6]">{summary.bought} TEU</strong></span>
                        <span>Used: <strong className="text-[#F4EFE6]">{summary.used} TEU</strong></span>
                        <span className={summary.bought - summary.used >= 0 ? 'text-emerald-300' : 'text-amber-300'}>
                          {summary.bought - summary.used >= 0 ? `Spare: ${summary.bought - summary.used} TEU` : `Short: ${summary.used - summary.bought} TEU`}
                        </span>
                        <span>Cost: <strong className="text-[#F4EFE6]">{formatINR(summary.costINR)}</strong></span>
                      </div>
                    </div>
                    {summary.purchases.map(p => (
                      <div key={p.id} className="text-[11px] text-[#F4EFE6] bg-[#16263F] border border-[#26395A] rounded px-2 py-1">
                        {p.jobNo || p.jobId} · {p.soldByName} · {p.teu} TEU @ {p.currency} {p.costPerTeu.toLocaleString('en-IN')}/TEU{p.reference ? ` · ${p.reference}` : ''}
                      </div>
                    ))}
                  </div>
                );
              })()}

              <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
                <span className="font-bold text-sm text-[#F4EFE6] block pb-2 border-b border-[#1C2D4A]">
                  Consolidated House Bills of Lading ({matchingHbls.length || detailMbl.linkedHbls.length})
                </span>
                <div className="flex flex-wrap gap-2">
                  {detailMbl.linkedHbls.map(hblNo => (
                    <button
                      key={hblNo}
                      onClick={() => {
                        setViewParam(hblNo);
                        setActiveView('hbl');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1E3558] border border-amber-800/60 text-[#E88B2A] font-mono font-bold flex items-center gap-1.5"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>{hblNo}</span>
                      <ExternalLink className="w-3 h-3 text-[#A8A299]" />
                    </button>
                  ))}
                </div>
              </div>

              {(detailMbl.uploadedCopy || detailMbl.uploadedCopyUrl) && (
                <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2" data-mbl-file>
                  <span className="font-bold text-sm text-[#F4EFE6] block">Carrier MBL file</span>
                  <FilePreview file={detailMbl.uploadedCopy || legacyFileRef(detailMbl.uploadedCopyUrl, detailMbl.uploadedCopyName || 'Carrier MBL')} height={360} />
                </div>
              )}

              <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2" data-mbl-history>
                <span className="font-bold text-sm text-[#F4EFE6] block pb-2 border-b border-[#1C2D4A]">History</span>
                {(detailMbl.history || []).length === 0 ? (
                  <p className="text-[11px] text-[#6E6A64]">No edits or cancellation recorded.</p>
                ) : (
                  <ul className="space-y-2 text-[11px]">
                    {[...(detailMbl.history || [])].reverse().map((hEntry, i) => (
                      <li key={i} className="p-2 rounded bg-[#16263F] border border-[#26395A]">
                        <p className="text-[#F4EFE6] font-semibold">{hEntry.action} · {formatSystemTimestamp(hEntry.at)} · {hEntry.by}</p>
                        <p className="text-[#A8A299]">Reason: {hEntry.reason || '—'}</p>
                        <ul className="mt-1 space-y-0.5 font-mono text-[10px] text-zinc-300">
                          {hEntry.changes.map((c, j) => <li key={j}>{c.field}: {c.from} → {c.to}</li>)}
                        </ul>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          );
        })()
      ) : (
        <>
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-[#F4EFE6] flex items-center gap-2">
              <Layers className="w-6 h-6 text-[#E88B2A]" />
              Master Bill of Lading (MBL) Carrier Operations
            </h1>
            <span className={`px-2 py-0.5 rounded-full font-mono text-[10px] font-bold border hidden sm:inline-block ${
              liveMbls.length > 0 && reconciledMblsCount === liveMbls.length
                ? 'bg-emerald-950 text-emerald-400 border-emerald-800'
                : 'bg-amber-950 text-amber-300 border-amber-700'
            }`}>
              {reconciledBadgeText(reconciledMblsCount, liveMbls.length)}
            </span>
          </div>
          <p className="text-xs text-[#A8A299] mt-0.5">
            The BL each shipping line gave you: its containers, its house BLs, and originals or telex release
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={exportMblManifestCsv}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] border border-[#26395A] transition-colors"
            title="Export carrier MBL list and manifest to CSV"
          >
            <Download className="w-3.5 h-3.5 text-[#E88B2A]" />
            Export Manifest (CSV)
          </button>

          <button
            onClick={() => setIsRecordModalOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] transition-all shadow-md shadow-[#E88B2A]/20"
          >
            <Plus className="w-4 h-4 stroke-[3]" />
            Record Carrier MBL
          </button>
        </div>
      </div>

      {/* KPI Cards Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold text-[#A8A299] uppercase tracking-wider block">Carrier MBLs</span>
            <span className="text-xl font-bold font-mono text-[#F4EFE6]">{liveMbls.length} Contracts</span>
          </div>
          <Ship className="w-5 h-5 text-[#E88B2A]" />
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold text-[#A8A299] uppercase tracking-wider block">Total Slot Capacity</span>
            <span className="text-xl font-bold font-mono text-sky-400">{totalTeuCount} TEUs</span>
          </div>
          <Boxes className="w-5 h-5 text-sky-400" />
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold text-[#A8A299] uppercase tracking-wider block">Freight Committed</span>
            <span className="text-xl font-bold font-mono text-emerald-400">{formatUSD(totalFreightCommitted)}</span>
          </div>
          <DollarSign className="w-5 h-5 text-emerald-400" />
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold text-[#A8A299] uppercase tracking-wider block">Originals / Telex</span>
            <span className="text-xl font-bold font-mono text-purple-400">{originalsReceivedCount} Cleared</span>
          </div>
          <ShieldCheck className="w-5 h-5 text-purple-400" />
        </div>
      </div>

      {/* Search & Filter Bar */}
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 flex flex-col md:flex-row items-center justify-between gap-3 text-xs shadow-sm">
        <div className="relative flex-1 w-full">
          <Search className="w-4 h-4 text-[#A8A299] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            placeholder="Search MBL number, carrier, booking ref, vessel, container, or linked HBL..."
            className="w-full bg-[#16263F] border border-[#26395A] rounded-lg pl-9 pr-3 py-1.5 text-xs text-[#F4EFE6] placeholder-[#6E6A64] focus:outline-none focus:border-[#E88B2A]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          {/* Carrier Filter */}
          <select
            value={carrierFilter}
            onChange={e => setCarrierFilter(e.target.value)}
            className="bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-xs text-[#F4EFE6] font-semibold"
          >
            <option value="ALL">All Shipping Lines</option>
{Array.from(new Set(mbls.filter(m => !(m as any).deleted_at).map(m => String(m.carrierName || '').trim()).filter(Boolean))).sort().map(n => <option key={n} value={n}>{n}</option>)}
          </select>

          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            className="bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-xs text-[#F4EFE6] font-semibold"
          >
            <option value="ALL">All Statuses</option>
            <option value="Carrier Draft">Carrier Draft</option>
            <option value="Issued">Issued</option>
            <option value="Originals Received">Originals Received</option>
            <option value="Surrendered">Surrendered</option>
            <option value="Telex Released">Telex Released</option>
            <option value="Cancelled">Cancelled</option>
          </select>

          {/* View Toggle */}
          <div className="flex items-center bg-[#16263F] border border-[#26395A] rounded-lg p-0.5">
            <button
              onClick={() => setViewMode('grid')}
              className={`p-1 rounded ${viewMode === 'grid' ? 'bg-[#0F1D33] text-[#E88B2A]' : 'text-[#A8A299] hover:text-[#F4EFE6]'}`}
              title="Grid Cards View"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setViewMode('table')}
              className={`p-1 rounded ${viewMode === 'table' ? 'bg-[#0F1D33] text-[#E88B2A]' : 'text-[#A8A299] hover:text-[#F4EFE6]'}`}
              title="Table View"
            >
              <TableIcon className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* ══════════════════════════════════════════════════════════════════════════
         GRID CARDS VIEW
         ══════════════════════════════════════════════════════════════════════════ */}
      {filteredMbls.length === 0 && <EmptyList total={mbls.length} none="No master B/L yet. Record the one you receive from the shipping line." />}
      {viewMode === 'grid' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Shown list={filteredMbls} step={50}>{mbl => (
            <div
              key={mbl.id}
              onClick={() => setViewParam(mbl.id || mbl.mblNumber)}
              className="bg-[#0F1D33] border border-[#26395A] hover:border-[#E88B2A]/60 transition-all rounded-xl p-4 space-y-3.5 shadow-sm flex flex-col justify-between cursor-pointer"
            >
              <div>
                {/* Header Row */}
                <div className="flex items-center justify-between pb-2.5 border-b border-[#1C2D4A]">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-sm text-[#E88B2A]">
                      {mbl.mblNumber}
                    </span>
                    {getCarrierBadge(mbl.carrierName)}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {(() => {
                      const rec = mblReconMap.get(mbl.id);
                      const ok = rec?.isReconciled;
                      return (
                        <span
                          className={`text-[9px] font-bold px-1.5 py-0.5 rounded border uppercase ${
                            ok
                              ? 'bg-emerald-950/70 text-emerald-300 border-emerald-800'
                              : 'bg-rose-950/70 text-rose-300 border-rose-800'
                          }`}
                          title={ok ? 'All HBLs, ports, containers & weights match' : rec?.issues.join(' | ')}
                        >
                          {ok ? 'Reconciled' : `${rec?.issues.length || 1} Issue${(rec?.issues.length || 1) === 1 ? '' : 's'}`}
                        </span>
                      );
                    })()}
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded border uppercase ${getStatusBadge(mbl.status)}`}>
                      {mbl.status}
                    </span>
                    {diffBadge(mbl)}
                  </div>
                </div>

                {/* Details */}
                <div className="mt-2.5 space-y-2">
                  <div className="flex justify-between items-baseline">
                    <span className="text-[#A8A299]">Vessel & Voyage:</span>
                    <span className="font-bold text-[#F4EFE6] font-mono text-right">{mbl.vesselVoyage}</span>
                  </div>

                  <div className="flex justify-between items-baseline">
                    <span className="text-[#A8A299]">Ocean Route:</span>
                    <span className="font-semibold text-sky-400 text-right">
                      {getPortDisplayName(mbl.pol)} &rarr; {getPortDisplayName(mbl.pod)}
                    </span>
                  </div>

                  <div className="flex justify-between items-baseline font-mono">
                    <span className="text-[#A8A299] font-sans">Booking Ref:</span>
                    <span className="text-[#F4EFE6]">{mbl.carrierBookingRef}</span>
                  </div>

                  <div className="flex justify-between items-baseline font-mono">
                    <span className="text-[#A8A299] font-sans">Ocean Freight:</span>
                    <span className="font-bold text-emerald-400">
                      {formatUSD(mbl.freightAmountUSD)} ({mbl.paymentStatus})
                    </span>
                  </div>

                  <div className="flex justify-between items-baseline font-mono">
                    <span className="text-[#A8A299] font-sans">Slot / Weight:</span>
                    <span className="text-[#F4EFE6]">
                      {mbl.totalTeu} TEU ({mbl.totalWeightKg?.toLocaleString()} KG)
                    </span>
                  </div>
                </div>

                {/* Container Tags */}
                <div className="mt-3 pt-2 border-t border-[#1C2D4A] space-y-1">
                  <span className="font-bold text-[#A8A299] uppercase text-[9.5px] block">
                    Containers ({mbl.containerNumbers.length}):
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {mbl.containerNumbers.map(c => (
                      <span
                        key={c}
                        className="px-1.5 py-0.5 rounded bg-[#16263F] border border-[#26395A] text-[#F4EFE6] font-mono text-[10px]"
                      >
                        {c}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Linked HBLs */}
                <div className="mt-2 pt-2 border-t border-[#1C2D4A] space-y-1">
                  <span className="font-bold text-[#A8A299] uppercase text-[9.5px] block">
                    Linked House Bills of Lading:
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {mbl.linkedHbls.map((h, hIdx) => (
                      <span
                        key={`${h}-${hIdx}`}
                        className="px-2 py-0.5 rounded bg-amber-950/40 border border-amber-800 text-[#E88B2A] font-mono font-semibold text-[10px]"
                      >
                        {h}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div onClick={e => e.stopPropagation()} className="pt-3 border-t border-[#1C2D4A] space-y-2">
                <div className="flex items-center justify-between gap-1.5">
                  <button
                    onClick={() => setActivePrintDoc({ type: 'MBL', data: mbl })}
                    className="flex-1 flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs transition-colors shadow-sm"
                    title="View, Print and Download official carrier Master Bill of Lading"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>View / Print MBL</span>
                  </button>

                  <button
                    onClick={() => setViewParam(mbl.id || mbl.mblNumber)}
                    className="p-1.5 rounded-lg bg-[#16263F] hover:bg-[#1E3558] text-[#A8A299] hover:text-[#F4EFE6] border border-[#26395A] transition-colors"
                    title="Open MBL Detail View"
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>

                  <button
                    onClick={() => setReconcileMbl(mbl)}
                    className="px-2.5 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1E3558] text-[#F4EFE6] border border-[#26395A] font-semibold text-xs transition-colors flex items-center gap-1"
                    title="Audit HBL weights vs Carrier MBL"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Audit</span>
                  </button>

                  <button
                    onClick={() => setEdiMbl(mbl)}
                    className="p-1.5 rounded-lg bg-[#16263F] hover:bg-[#1E3558] text-sky-400 border border-[#26395A] transition-colors"
                    title="Messages from the line"
                  >
                    <Radio className="w-3.5 h-3.5" />
                  </button>

                  <button
                    onClick={() => setSelectedMblForWa(mbl)}
                    className="p-1.5 rounded-lg bg-emerald-950/70 hover:bg-emerald-900 text-emerald-300 border border-emerald-800 transition-colors"
                    title="Share MBL particulars with Overseas Agent via WhatsApp"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Status progression quick switch */}
                <div className="flex items-center justify-between text-[10px] text-[#A8A299] pt-1 border-t border-[#1C2D4A]/60">
                  <span>Change Status:</span>
                  <div className="flex items-center gap-1">
                    {mbl.status === 'Carrier Draft' && (
                      <button
                        onClick={async () => {
                          if (!(await askYesNo({ title: `Mark ${mbl.mblNumber} as issued?`, message: 'Use this once the line has issued the final master BL.', confirmLabel: 'Mark as issued' }))) return;
                          updateMBL(mbl.id, { status: 'Issued' });
                          addAuditLog('Issued MBL (final)', 'MBL', mbl.mblNumber, `${currentUser.name} marked ${mbl.mblNumber} as Issued (was Carrier Draft).`);
                        }}
                        className="text-blue-300 hover:underline font-semibold"
                        title="The carrier has issued the final Master B/L"
                      >
                        Issue MBL (final)
                      </button>
                    )}
                    {mbl.status !== 'Originals Received' && (
                      <button
                        onClick={() => updateMBL(mbl.id, { status: 'Originals Received' })}
                        className="text-emerald-400 hover:underline font-semibold"
                      >
                        Originals Received
                      </button>
                    )}
                    {mbl.status === 'Originals Received' && (
                      <button
                        onClick={() => updateMBL(mbl.id, { status: 'Telex Released' })}
                        className="text-purple-400 hover:underline font-semibold"
                      >
                        Telex Release
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}</Shown>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════════
         OPERATIONS TABLE VIEW
         ══════════════════════════════════════════════════════════════════════════ */}
      {viewMode === 'table' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[950px]">
              <thead className="bg-[#16263F] text-[#A8A299] border-b border-[#26395A] font-semibold uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="p-3">MBL Number</th>
                  <th className="p-3">Carrier Line</th>
                  <th className="p-3">Vessel & Voyage</th>
                  <th className="p-3">Route (POL &rarr; POD)</th>
                  <th className="p-3">TEU / Wt</th>
                  <th className="p-3">Freight (USD)</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C2D4A] font-mono">
                <Shown list={filteredMbls} colSpan={9}>{mbl => (
                  <tr
                    key={mbl.id}
                    onClick={() => setViewParam(mbl.id || mbl.mblNumber)}
                    className="hover:bg-[#16263F]/50 transition-colors cursor-pointer"
                  >
                    <td className="p-3 font-bold text-[#E88B2A]">
                      {mbl.mblNumber}
                      <span className="text-[10px] text-[#A8A299] font-normal block font-sans">
                        BKG: {mbl.carrierBookingRef}
                      </span>
                    </td>

                    <td className="p-3 font-sans">
                      {getCarrierBadge(mbl.carrierName)}
                    </td>

                    <td className="p-3 font-sans text-slate-300">
                      {mbl.vesselVoyage}
                    </td>

                    <td className="p-3 font-sans">
                      <span className="text-[#F4EFE6]">{getPortDisplayName(mbl.pol)}</span> &rarr;{' '}
                      <span className="text-sky-400 font-bold">{getPortDisplayName(mbl.pod)}</span>
                    </td>

                    <td className="p-3">
                      {mbl.totalTeu} TEU
                      <span className="text-[10px] text-[#A8A299] block font-sans">
                        {mbl.totalWeightKg?.toLocaleString()} KG
                      </span>
                    </td>

                    <td className="p-3 font-bold text-emerald-400">
                      {formatUSD(mbl.freightAmountUSD)}
                      <span className="text-[10px] text-[#A8A299] block font-sans font-normal">
                        {mbl.paymentStatus}
                      </span>
                    </td>

                    <td className="p-3 font-sans">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${getStatusBadge(mbl.status)}`}>
                        {mbl.status}
                      </span>
                      <div className="mt-1">{diffBadge(mbl)}</div>
                    </td>

                    <td onClick={e => e.stopPropagation()} className="p-3 text-right">
                      <div className="flex items-center justify-end gap-1.5 font-sans">
                        <button
                          onClick={() => setReconcileMbl(mbl)}
                          className="px-2 py-1 text-xs font-medium rounded bg-[#16263F] hover:bg-[#1E3558] text-[#F4EFE6] border border-[#26395A] whitespace-nowrap shrink-0"
                        >
                          Reconcile
                        </button>

                        <button
                          onClick={() => setActivePrintDoc({ type: 'MBL', data: mbl })}
                          className="flex items-center justify-center gap-1 px-2.5 py-1 text-xs font-bold rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] transition-colors whitespace-nowrap shrink-0 min-w-[110px]"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>View / PDF</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                )}</Shown>
              </tbody>
            </table>
          </div>
        </div>
      )}
        </>
      )}

      {/* ══════════════════════════════════════════════════════════════════════════
         RECONCILIATION AUDIT MODAL
         ══════════════════════════════════════════════════════════════════════════ */}
      {reconcileMbl && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 animate-fade-in">
          <div className="relative w-full max-w-2xl bg-[#0F1D33] border border-[#26395A] rounded-2xl shadow-2xl overflow-hidden p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#1C2D4A]">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                <h3 className="text-base font-bold text-[#F4EFE6]">
                  MBL Manifest Reconciliation & Weight Audit
                </h3>
              </div>
              <button
                onClick={() => setReconcileMbl(null)}
                className="p-1.5 rounded-lg text-[#A8A299] hover:text-[#F4EFE6] hover:bg-[#16263F]"
              >
                ✕
              </button>
            </div>

            <div className="bg-[#16263F] p-3.5 rounded-xl border border-[#26395A] space-y-2">
              <div className="flex justify-between items-center text-xs">
                <span className="text-[#A8A299]">Master B/L:</span>
                <span className="font-mono font-bold text-[#E88B2A]">{reconcileMbl.mblNumber}</span>
              </div>
              <div className="flex justify-between items-center text-xs">
                <span className="text-[#A8A299]">Shipping Line:</span>
                <span className="font-bold text-[#F4EFE6]">{reconcileMbl.carrierName}</span>
              </div>
              <div className="flex justify-between items-center text-xs">
                <span className="text-[#A8A299]">Carrier VGM Weight:</span>
                <span className="font-mono font-bold text-[#F4EFE6]">{reconcileMbl.totalWeightKg.toLocaleString()} KG</span>
              </div>
            </div>

            {(() => {
              const rec = mblReconMap.get(reconcileMbl.id) || reconcileMblRecord(reconcileMbl, hbls, mbls);
              return (
                <>
                  <div className={`p-3 rounded-xl border text-xs space-y-1 ${
                    rec.isReconciled
                      ? 'bg-emerald-950/40 border-emerald-700/60 text-emerald-200'
                      : 'bg-rose-950/40 border-rose-700/60 text-rose-200'
                  }`}>
                    <div className="font-bold">
                      {rec.isReconciled
                        ? `${summariseMblReconciliation(rec, reconcileMbl.totalWeightKg).percent}% reconciled (${summariseMblReconciliation(rec, reconcileMbl.totalWeightKg).matching}/${summariseMblReconciliation(rec, reconcileMbl.totalWeightKg).linked} linked HBLs match) — HBL weight ${rec.totalLinkedHblWeightKg.toLocaleString()} KG of ${reconcileMbl.totalWeightKg.toLocaleString()} KG`
                        : `Reconciliation Blocked (${rec.issues.length} issue${rec.issues.length === 1 ? '' : 's'})`}
                    </div>
                    {rec.issues.map((iss, i) => (
                      <div key={i} className="text-[11px] font-mono">• {iss}</div>
                    ))}
                  </div>

                  {/* Reconciliation Comparison Table */}
                  <div className="space-y-1.5">
                    <span className="text-[11px] font-bold text-[#A8A299] uppercase tracking-wider block">
                      Audited Linked House Bills of Lading ({rec.totalLinkedHblWeightKg.toLocaleString()} / {reconcileMbl.totalWeightKg.toLocaleString()} KG):
                    </span>
                    <div className="border border-[#26395A] rounded-xl overflow-hidden">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#16263F] text-[#A8A299] border-b border-[#26395A]">
                          <tr>
                            <th className="p-2.5">HBL Number</th>
                            <th className="p-2.5">Shipper</th>
                            <th className="p-2.5 text-right">Declared Wt</th>
                            <th className="p-2.5 text-center">Checks</th>
                            <th className="p-2.5 text-center">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#1C2D4A] font-mono">
                          {rec.hblBreakdowns.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="p-4 text-center font-sans text-amber-300">
                                No linked HBLs attached to this MBL.
                              </td>
                            </tr>
                          ) : rec.hblBreakdowns.map((hb, rIdx) => (
                            <tr key={`${hb.hblNumber}-${rIdx}`} className="hover:bg-[#16263F]/50">
                              <td className="p-2.5 text-[#E88B2A] font-bold">{hb.hblNumber}</td>
                              <td className="p-2.5 font-sans">{hb.shipperName}</td>
                              <td className="p-2.5 text-right font-bold text-[#F4EFE6]">{hb.declaredWeightKg.toLocaleString()} KG</td>
                              <td className="p-2.5 text-center font-sans text-[11px] text-[#A8A299]">
                                {hb.issues.length === 0 ? 'POL / POD / Vessel OK' : hb.issues.join('; ')}
                              </td>
                              <td className="p-2.5 text-center font-sans">
                                <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                                  hb.issues.length === 0 && hb.linkedFound
                                    ? 'bg-emerald-950 text-emerald-300 border-emerald-800'
                                    : 'bg-rose-950 text-rose-300 border-rose-800'
                                }`}>
                                  {hb.issues.length === 0 && hb.linkedFound ? 'Matched' : 'Mismatch'}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              );
            })()}

                  {reconcileMbl && (() => {
                    const recModal = mblReconMap.get(reconcileMbl.id) || reconcileMblRecord(reconcileMbl, hbls, mbls);
                    return (
                      <div className="pt-3 border-t border-[#1C2D4A] flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              if (!recModal.isReconciled) {
                                // C11: in-app form (role checked, reason required and logged) instead of the browser prompt
                                setOverrideAsk({ mbl: reconcileMbl, issues: recModal.issues });
                                return;
                              }
                              updateMBL(reconcileMbl.id, { status: 'Originals Received' });
                              setReconcileMbl(null);
                            }}
                            className={`px-3.5 py-2 rounded-lg text-xs font-bold border ${
                              recModal.isReconciled
                                ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-500'
                                : 'bg-rose-950/70 text-rose-200 border-rose-700 hover:bg-rose-900'
                            }`}
                          >
                            {recModal.isReconciled ? 'Mark Originals Received' : `Blocked (${recModal.issues.length} Issues) — Originals Received`}
                          </button>
                        </div>
                        <button
                          onClick={() => setReconcileMbl(null)}
                          className="px-4 py-2 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs"
                        >
                          Done
                        </button>
                      </div>
                    );
                  })()}
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════════
         CARRIER MESSAGES MODAL
         ══════════════════════════════════════════════════════════════════════════ */}
      {ediMbl && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 animate-fade-in">
          <div className="relative w-full max-w-lg bg-[#0F1D33] border border-[#26395A] rounded-2xl shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#1C2D4A]">
              <div className="flex items-center gap-2">
                <Radio className="w-5 h-5 text-sky-400" />
                <h3 className="text-base font-bold text-[#F4EFE6]">
                  Messages from the line
                </h3>
              </div>
              <button
                onClick={() => setEdiMbl(null)}
                className="p-1.5 rounded-lg text-[#A8A299] hover:text-[#F4EFE6]"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A] space-y-1">
                <span className="text-[10px] text-[#A8A299] uppercase font-bold block">Carrier:</span>
                <p className="font-mono text-[#F4EFE6]"><strong>{ediMbl.carrierName}</strong></p>
                <p className="font-mono text-[#E88B2A]">MBL: {ediMbl.mblNumber}{ediMbl.carrierBookingRef ? ` • Booking: ${ediMbl.carrierBookingRef}` : ''}</p>
              </div>

              <div className="p-4 rounded-lg border border-dashed border-[#26395A] text-center space-y-1" data-edi-empty>
                <p className="font-semibold text-[#F4EFE6]">No messages yet</p>
                <p className="text-[11px] text-[#A8A299]">The shipping lines’ message systems (EDI) are not connected, so nothing is listed here.</p>
              </div>
            </div>

            <div className="pt-3 border-t border-[#1C2D4A] flex justify-end">
              <button
                onClick={() => setEdiMbl(null)}
                className="px-4 py-2 rounded-lg bg-[#16263F] hover:bg-[#1E3558] text-[#F4EFE6] font-semibold text-xs border border-[#26395A]"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Record MBL Modal */}
      {isRecordModalOpen && (
        <RecordMblModal
          isOpen={isRecordModalOpen}
          onClose={() => setIsRecordModalOpen(false)}
        />
      )}
      {editingMbl && (
        <RecordMblModal
          isOpen={Boolean(editingMbl)}
          editMbl={editingMbl}
          onClose={() => setEditingMbl(null)}
        />
      )}
      {cancelAsk && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4" data-mbl-cancel-dialog>
          <div className="w-full max-w-md bg-[#0F1D33] border border-rose-800 rounded-xl p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-rose-300">Cancel MBL {cancelAsk.mblNumber}?</h3>
            <p className="text-[#A8A299]">The record is kept with a CANCELLED mark and leaves the open counts and reconciliation. This cannot be undone here.</p>
            <label className="block text-[#A8A299] font-semibold">Reason *</label>
            <input type="text" value={cancelReason} onChange={e => setCancelReason(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]" autoFocus />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCancelAsk(null)} className="px-3 py-1.5 rounded-lg text-[#A8A299] hover:text-[#F4EFE6]">Keep MBL</button>
              <button
                type="button"
                disabled={!cancelReason.trim()}
                onClick={() => { if (cancelMBL(cancelAsk.id, cancelReason)) setCancelAsk(null); }}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Cancel MBL
              </button>
            </div>
          </div>
        </div>
      )}

      {/* C11: Director override as an in-app form (role checked, reason logged) */}
      <OverrideReasonDialog
        open={!!overrideAsk}
        title={overrideAsk ? `MBL ${overrideAsk.mbl.mblNumber} has ${overrideAsk.issues.length} reconciliation issue(s)` : ''}
        issues={overrideAsk?.issues || []}
        actionLabel="Mark Originals Received"
        allowed={can(currentUser, 'mbl.override')}
        onCancel={() => setOverrideAsk(null)}
        onConfirm={reason => {
          if (overrideAsk) updateMBL(overrideAsk.mbl.id, { status: 'Originals Received', directorOverrideReason: reason } as any);
          setOverrideAsk(null);
          setReconcileMbl(null);
        }}
      />

      {/* WhatsApp Preview Modal for MBL */}
      {selectedMblForWa && (
        <WhatsAppPreviewModal
          isOpen={!!selectedMblForWa}
          onClose={() => setSelectedMblForWa(null)}
          recipientName={`Destination Agent (${selectedMblForWa.pod.split(' ')[0]})`}
          docTitle={`Master B/L ${selectedMblForWa.mblNumber}`}
          defaultMessage={`Dear Overseas Agency Desk,\n\nPlease find Master Bill of Lading particulars for upcoming vessel arrival:\n\n🚢 *Carrier & Vessel:* ${selectedMblForWa.carrierName} - ${selectedMblForWa.vesselVoyage}\n📄 *Master B/L:* ${selectedMblForWa.mblNumber} (Booking: ${selectedMblForWa.carrierBookingRef})\n📍 *Route:* ${selectedMblForWa.pol} ➔ ${selectedMblForWa.pod}\n📦 *Containers:* ${selectedMblForWa.containerNumbers.join(', ')}\n📑 *Linked House Bs/L:* ${selectedMblForWa.linkedHbls.join(', ')}\n💰 *Ocean Freight:* ${formatUSD(selectedMblForWa.freightAmountUSD)} (${selectedMblForWa.paymentStatus})\n✅ *Status:* ${selectedMblForWa.status}\n\nWarm regards,\n*${firmDetails?.legalName || firmDetails?.tradeName || ''}*`}
        />
      )}
    </div>
  );
};
