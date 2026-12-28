import { jobNumberOf } from '../../lib/jobNumber';
import { EmptyRow } from '../../components/common/EmptyList';
import React, { useMemo, useState } from 'react';
import { FileUploadField } from '../../components/common/FileUploadField';
import { FilePreview } from '../../components/common/FilePreview';
import { chaDateProblems, chaRelatedCosts, chaStatusHistory, duplicateSbOf, sbNumberWarning } from '../../lib/shippingBill';
import { tdrVoyagesWithContainers } from '../../lib/tdrView';
import { getToday } from '../../lib/time';
import { useApp } from '../../context/AppContext';
import { ChaJob } from '../../types/v4Types';
import { formatDateDMY, formatSystemTimestamp } from '../../utils/systemClock';
import { formatDocDate, parseManifestDate } from '../../lib/manifestDocs';

// G7: every date on this screen reads DD-MMM-YYYY, whatever form it was stored in
const showDate = (raw?: string | null): string => {
  const d = parseManifestDate(raw);
  return d ? formatDocDate(d) : String(raw ?? '').trim();
};
// Fix 9 C6: any stored date form -> YYYY-MM-DD for the checks ('' when it is not a date)
const isoOf = (raw?: string | null): string => {
  const d = parseManifestDate(raw);
  return d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : '';
};
import {
  FileCheck,
  Search,
  Filter,
  ExternalLink,
  ShieldCheck,
  Clock,
  CheckCircle2,
  AlertCircle,
  Plus,
  RefreshCw,
  FileText,
  User,
  X,
  Upload
} from 'lucide-react';

export const ChaTrackerPage: React.FC = () => {
  const { chaJobs, addChaJob, updateChaJob, showToast, viewParam, setViewParam, setActiveView, shipments, hbls, auditLogs, vendorBills, sailings, mbls, setSelectedSailingId } = useApp();
  // Fix 9 C6: dates are checked against today (company clock), never filled with it
  const todayIso = (() => { const t = getToday(); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; })();
  const [leoDateInput, setLeoDateInput] = useState('');

  const [selectedJob, setSelectedJob] = useState<ChaJob | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStage, setFilterStage] = useState<string>('ALL');
  const [showNewJobModal, setShowNewJobModal] = useState(false);

  const activeDetailJob = viewParam && !viewParam.startsWith('filter:')
    ? (chaJobs.find(j => j.id === viewParam || j.shippingBillNumber === viewParam) || selectedJob)
    : selectedJob;

  // New Job state (G6, CHA2: clean empty form + separated Export SB vs Import BOE categories)
  const [direction, setDirection] = useState<'Export' | 'Import'>('Export');
  const [shipmentId, setShipmentId] = useState('');
  const [hblNumber, setHblNumber] = useState('');
  const [chaName, setChaName] = useState('');
  const [chaContact, setChaContact] = useState('');
  const [shippingBillNumber, setShippingBillNumber] = useState('');
  // Fix 9 C6: no default date (the SB date is the one on the Shipping Bill); LEO date typed when Customs grants it
  const [shippingBillDate, setShippingBillDate] = useState('');
  const [newLeoDate, setNewLeoDate] = useState('');
  const [formProblems, setFormProblems] = useState<string[]>([]);
  const [scheme, setScheme] = useState<ChaJob['scheme']>('RoDTEP');
  const [schemeReference, setSchemeReference] = useState('');
  const [boeType, setBoeType] = useState<string>('RoDTEP Shipping Bill');
  const [boeNumber, setBoeNumber] = useState('');
  const [bondNumber, setBondNumber] = useState('');
  const [boeFilter, setBoeFilter] = useState<'ALL' | 'RODTEP' | 'ADV_EPCG' | 'FREE'>('ALL');
  const [manualIcegateNote, setManualIcegateNote] = useState('');
  const [manualStage, setManualStage] = useState<ChaJob['currentStage'] | ''>('');

  const filteredJobs = chaJobs.filter(j => {
    const matchStage = filterStage === 'ALL' || j.currentStage === filterStage;
    const matchBoe =
      boeFilter === 'ALL' ||
      (boeFilter === 'RODTEP' && (j.scheme === 'RoDTEP' || j.scheme === 'Duty Drawback (DBK)')) ||
      (boeFilter === 'ADV_EPCG' && (j.scheme === 'Advance Authorization' || j.scheme === 'EPCG' || j.scheme === 'SEZ Zero Rated')) ||
      (boeFilter === 'FREE' && j.scheme === 'None');
    const matchQuery = j.shippingBillNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
      j.chaName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      j.hblNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (j.boeNumber || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      j.shipmentId.toLowerCase().includes(searchQuery.toLowerCase());
    return matchStage && matchBoe && matchQuery;
  });

  // CHA1: Honest manual customs milestone recording (no fake ICEGATE API simulation)
  const handleManualCustomsUpdate = (job: ChaJob) => {
    if (!manualStage) {
      showToast('error', 'Select Customs Status', 'Choose a milestone stage from the dropdown before logging.');
      return;
    }
    if ((manualStage === 'LEO' || manualStage === 'Loaded') && !job.shippingBillNumber?.trim()) {
      showToast('error', 'Shipping Bill Required', 'Shipping Bill number must be logged before recording Customs LEO.');
      return;
    }
    const timeStr = formatSystemTimestamp();
    // Fix 9 C6: the LEO date is typed (it used to be today's date when the stage changed)
    const leoTyped = leoDateInput.trim();
    if ((manualStage === 'LEO' || manualStage === 'Loaded') && !job.leoDate && !leoTyped) {
      showToast('error', 'LEO date needed', 'Pick the LEO date from the Customs LEO before logging this stage.');
      return;
    }
    if (leoTyped) {
      const probs = chaDateProblems(/^\d{4}-\d{2}-\d{2}$/.test(job.shippingBillDate) ? job.shippingBillDate : isoOf(job.shippingBillDate), leoTyped, todayIso).filter(p => p.startsWith('LEO'));
      if (probs.length) { showToast('error', 'LEO date not saved', probs.join(' ')); return; }
    }
    const nextStatus = manualIcegateNote.trim() || (manualStage === 'LEO' ? 'LEO Granted (Operator Logged from ICEGATE Receipt)' : manualStage === 'Loaded' ? 'Sailed / EGM Filed (Operator Logged)' : `${manualStage} (Operator Logged)`);
    updateChaJob(job.id, {
      icegateStatus: nextStatus,
      currentStage: manualStage,
      ...(leoTyped ? { leoDate: leoTyped } : {}),
      lastCheckedIcegateAt: timeStr
    });
    if (selectedJob && selectedJob.id === job.id) {
      setSelectedJob(prev => prev ? { ...prev, currentStage: manualStage, ...(leoTyped ? { leoDate: leoTyped } : {}), lastCheckedIcegateAt: timeStr, icegateStatus: nextStatus } : null);
    }
    setLeoDateInput('');
    setManualIcegateNote('');
    setManualStage('');
    showToast('success', 'CHA Milestone Logged', `SB ${job.shippingBillNumber} updated to ${manualStage} manually at ${timeStr}.`);
  };

  const handleCreateJob = (e: React.FormEvent) => {
    e.preventDefault();
    // Fix 9 C6: every problem is listed in the form, one line per field
    const problems: string[] = [];
    if (!shipmentId) problems.push('Job: pick the job from the list.');
    if (!hblNumber.trim()) problems.push('House B/L: pick the HBL of the job.');
    if (!chaName.trim()) problems.push('CHA agency name is required.');
    if (!shippingBillNumber.trim()) problems.push(direction === 'Import' ? 'Bill of Entry number is required.' : 'Shipping Bill number is required.');
    problems.push(...chaDateProblems(shippingBillDate, newLeoDate, todayIso));
    setFormProblems(problems);
    if (problems.length > 0) return;
    const newJob: ChaJob = {
      id: 'chajob-' + Date.now(),
      direction,
      shipmentId: shipmentId.trim(),
      hblNumber: hblNumber.trim().toUpperCase(),
      chaId: 'cha-' + Date.now(),
      chaName: chaName.trim(),
      chaContact: chaContact.trim(),
      shippingBillNumber: shippingBillNumber.trim().toUpperCase(),
      shippingBillDate,
      ...(newLeoDate ? { leoDate: newLeoDate } : {}),
      dutyStatus: 'Exempted',
      dutyPaidAmountINR: 0,
      currentStage: newLeoDate ? 'LEO' : 'SB Filed',
      scheme: direction === 'Import' ? 'None' : scheme,
      schemeReference: schemeReference.trim(),
      boeType,
      boeNumber: boeNumber.trim() || undefined,
      bondNumber: bondNumber.trim() || undefined,
      icegateStatus: 'SB Filed — Awaiting Appraisement / LEO',
      lastCheckedIcegateAt: formatSystemTimestamp(),
      documents: []
    };
    addChaJob(newJob);
    setShowNewJobModal(false);
    setShipmentId('');
    setHblNumber('');
    setChaName('');
    setChaContact('');
    setShippingBillNumber('');
    setShippingBillDate('');
    setNewLeoDate('');
    setFormProblems([]);
    setSchemeReference('');
    setBoeNumber('');
    setBondNumber('');
  };

  // Fix 9 C6: the job and HBL pickers (export jobs for a Shipping Bill, import jobs for a Bill of Entry)
  const jobChoices = useMemo(() => (shipments as any[]).filter(j => !j.deleted_at && (direction === 'Import' ? j.jobType === 'Import' : j.jobType !== 'Import')), [shipments, direction]);
  const hblChoices = useMemo(() => {
    const job = (shipments as any[]).find(j => j.id === shipmentId);
    const list = (hbls as any[]).filter(h => h.shipmentId === shipmentId && h.status !== 'Cancelled').map(h => String(h.hblNumber));
    if (job?.hblNo && !list.includes(job.hblNo)) list.push(String(job.hblNo));
    return list;
  }, [hbls, shipments, shipmentId]);
  const sbWarn = sbNumberWarning(shippingBillNumber);
  const sbDup = duplicateSbOf(shippingBillNumber, chaJobs);

  /** The sailing of a CHA record's job, for "Open Cargo Manifest" / "Open EGM". */
  const sailingOf = (job: ChaJob) => {
    const sh = (shipments as any[]).find(x => x.id === job.shipmentId);
    if (!sh) return null;
    const n = (v?: string) => String(v || '').trim().toUpperCase();
    const voyages = tdrVoyagesWithContainers(sailings as any, shipments as any, hbls as any, mbls as any);
    return voyages.find(v => n(v.vesselName) === n(sh.vesselName) && n(v.voyageNo) === n(sh.voyageNumber)) || null;
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#0F1D33] border border-[#26395A] rounded-2xl p-4 sm:p-5 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-xl bg-[#E88B2A]/20 text-[#E88B2A]">
              <FileCheck className="w-5 h-5" />
            </span>
            <div>
              <h1 className="text-xl font-display font-black text-[#F4EFE6] tracking-tight">
                CHA &amp; Shipping Bill (SB) Tracker
              </h1>
              <p className="text-xs text-[#A8A299]">
                Shipping bills, LEO and export incentives (RoDTEP, drawback)
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowNewJobModal(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs transition-colors shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Assign CHA Job</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Active CHA Jobs</span>
            <span className="p-1.5 rounded-lg bg-sky-950/60 text-sky-400">
              <FileCheck className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-[#F4EFE6] font-mono">{chaJobs.length}</span>
          <span className="text-[11px] text-[#A8A299] block mt-1">Export customs clearance</span>
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">LEO Cleared</span>
            <span className="p-1.5 rounded-lg bg-emerald-950/60 text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-emerald-400 font-mono">
            {chaJobs.filter(j => j.currentStage === 'LEO' || j.currentStage === 'Loaded').length}
          </span>
          <span className="text-[11px] text-emerald-300/80 block mt-1">Let Export Order received</span>
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Under Examination</span>
            <span className="p-1.5 rounded-lg bg-amber-950/60 text-amber-400">
              <Clock className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-amber-400 font-mono">
            {chaJobs.filter(j => j.currentStage === 'Examined' || j.currentStage === 'SB Filed').length}
          </span>
          <span className="text-[11px] text-[#A8A299] block mt-1">Physical/X-Ray dock survey</span>
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Incentive Schemes</span>
            <span className="p-1.5 rounded-lg bg-purple-950/60 text-purple-400">
              <ShieldCheck className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-purple-400 font-mono">
            {chaJobs.filter(j => j.scheme && j.scheme !== 'None').length}
          </span>
          <span className="text-[11px] text-purple-300/80 block mt-1">RoDTEP / DBK linked</span>
        </div>
      </div>

      {/* Detail or Table View */}
      {activeDetailJob ? (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#16263F] border border-[#26395A] rounded-xl p-3 sm:p-4">
            <div className="flex items-center gap-3">
              <button
                onClick={() => {
                  setSelectedJob(null);
                  setViewParam(undefined);
                }}
                className="p-1.5 rounded-lg bg-[#0F1D33] text-[#A8A299] hover:text-[#F4EFE6] border border-[#26395A]"
              >
                &larr; Back
              </button>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold text-[#F4EFE6] font-mono">
                    Shipping Bill: {activeDetailJob.shippingBillNumber}
                  </h2>
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-emerald-950 text-emerald-300 border border-emerald-800">
                    {activeDetailJob.currentStage}
                  </span>
                </div>
                <p className="text-xs text-[#A8A299]">
                  CHA: <strong className="text-[#F4EFE6]">{activeDetailJob.chaName}</strong> ({activeDetailJob.chaContact}) &bull; HBL: <strong className="text-[#E88B2A]">{activeDetailJob.hblNumber}</strong> &bull; SB Date: {showDate(activeDetailJob.shippingBillDate) || '—'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeDetailJob.shipmentId && (
                <button
                  onClick={() => {
                    setViewParam(activeDetailJob.shipmentId);
                    setActiveView('shipments');
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F1D33] hover:bg-[#1D3251] border border-[#26395A] text-[#F4EFE6] font-semibold text-xs"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-[#E88B2A]" />
                  <span>Open Shipment ({activeDetailJob.shipmentId})</span>
                </button>
              )}
              <a
                href="https://enquiry.icegate.gov.in/enquiryatices/sbTrack"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F1D33] hover:bg-[#1D3251] border border-[#26395A] text-emerald-400 font-semibold text-xs"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open ICEGATE SB Track</span>
              </a>
              <select
                value={manualStage}
                onChange={e => setManualStage(e.target.value as any)}
                className="bg-[#0F1D33] border border-[#26395A] rounded-lg px-2 py-1.5 text-xs text-[#F4EFE6]"
              >
                <option value="" disabled>-- Select status --</option>
                <option value="SB Filed">SB Filed</option>
                <option value="Examined">Examined</option>
                <option value="LEO">LEO Granted</option>
                <option value="Loaded">Loaded on Vessel</option>
              </select>
              {(manualStage === 'LEO' || manualStage === 'Loaded') && !activeDetailJob.leoDate && (
                <input
                  type="date"
                  value={leoDateInput}
                  max={todayIso}
                  onChange={e => setLeoDateInput(e.target.value)}
                  aria-label="LEO date"
                  title="LEO date"
                  className="bg-[#0F1D33] border border-[#26395A] rounded-lg px-2 py-1 text-xs text-[#F4EFE6]"
                  data-cha-detail-leo
                />
              )}
              <button
                type="button"
                onClick={() => handleManualCustomsUpdate(activeDetailJob)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Log Customs Status</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5 space-y-1">
              <span className="text-[10px] text-[#A8A299] uppercase font-bold">Duty Status</span>
              <p className="text-sm font-bold text-[#F4EFE6]">{activeDetailJob.dutyStatus || '—'}</p>
              <span className="text-[10px] text-[#A8A299] font-mono block">Paid: ₹{activeDetailJob.dutyPaidAmountINR}</span>
            </div>
            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5 space-y-1">
              <span className="text-[10px] text-[#A8A299] uppercase font-bold">Export Incentive Scheme</span>
              <p className="text-sm font-bold text-purple-400">{activeDetailJob.scheme || '—'}</p>
              <span className="text-[10px] text-[#A8A299] font-mono block">Ref: {activeDetailJob.schemeReference || 'N/A'}</span>
            </div>
            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5 space-y-1">
              <span className="text-[10px] text-[#A8A299] uppercase font-bold">ICEGATE Status</span>
              <p className="text-sm font-bold text-emerald-400">{activeDetailJob.icegateStatus || '—'}</p>
              <span className="text-[10px] text-[#A8A299] block">Checked: {activeDetailJob.lastCheckedIcegateAt || 'Recently'}</span>
            </div>
          </div>

          {/* Fix 9 C6: details — LEO, documents, status history, related costs, manifest and EGM */}
          {(() => {
            const job = activeDetailJob;
            const sailing = sailingOf(job);
            const history = chaStatusHistory(auditLogs as any, job);
            const costs = chaRelatedCosts(vendorBills as any[], job);
            const noSailing = job.direction === 'Import' ? 'Import job: the export manifest and EGM do not apply' : !sailing ? "No sailing found for this job's vessel / voyage" : '';
            return (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3" data-cha-details>
                <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5 space-y-2">
                  <span className="text-[10px] text-[#A8A299] uppercase font-bold block">Customs dates</span>
                  <p className="text-xs text-[#F4EFE6]">SB date: <strong>{showDate(job.shippingBillDate) || 'Not set'}</strong> · LEO date: <strong>{showDate(job.leoDate) || 'Not set'}</strong></p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button type="button" disabled={Boolean(noSailing)} title={noSailing || 'Open the Cargo Manifest for this voyage'}
                      onClick={() => { if (sailing) { setSelectedSailingId(sailing.id); setActiveView('cargo_manifest'); } }}
                      className="px-3 py-1.5 rounded-lg bg-[#16263F] border border-[#26395A] text-[#F4EFE6] text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed" data-cha-open-manifest>
                      Open Cargo Manifest
                    </button>
                    <button type="button" disabled={Boolean(noSailing)} title={noSailing || 'Open the EGM for this voyage'}
                      onClick={() => { if (sailing) { setViewParam(`voyage:${sailing.id}`); setActiveView('export_manifest'); } }}
                      className="px-3 py-1.5 rounded-lg bg-[#16263F] border border-[#26395A] text-[#F4EFE6] text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed" data-cha-open-egm>
                      Open EGM
                    </button>
                  </div>
                  {noSailing && <p className="text-[10px] text-[#6E6A64]">{noSailing}.</p>}
                </div>

                <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5 space-y-2" data-cha-documents>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] text-[#A8A299] uppercase font-bold">Documents</span>
                    <FileUploadField
                      module="cha"
                      recordId={job.id}
                      label="Upload document"
                      allowed={['pdf', 'png', 'jpg', 'jpeg', 'webp', 'xlsx', 'xls', 'csv', 'docx']}
                      onUploaded={ref => updateChaJob(job.id, { documents: [...(job.documents || []), { name: ref.fileName, type: /leo/i.test(ref.fileName) ? 'LEO' : /\bsb\b|shipping/i.test(ref.fileName) ? 'SB' : 'Other', uploadedAt: ref.uploadedAt, file: ref, shipmentId: job.shipmentId }] })}
                    />
                  </div>
                  {(job.documents || []).length === 0 ? (
                    <p className="text-[11px] text-[#6E6A64]">No documents yet. Upload the Shipping Bill, LEO copy or other customs papers.</p>
                  ) : (
                    <ul className="space-y-2">
                      {(job.documents || []).map((d, i) => (
                        <li key={i} className="text-[11px] text-[#F4EFE6]">
                          <span className="font-semibold">{d.type}</span> · {d.name} · {showDate(d.uploadedAt) || '—'}
                          {d.file ? <div className="mt-1"><FilePreview file={d.file} height={220} compact /></div> : <span className="text-[#6E6A64]"> (name only; the file itself was not saved)</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5 space-y-2" data-cha-history>
                  <span className="text-[10px] text-[#A8A299] uppercase font-bold block">Status history</span>
                  {history.length === 0 ? <p className="text-[11px] text-[#6E6A64]">No status changes recorded yet.</p> : (
                    <ul className="space-y-1 text-[11px]">
                      {history.map((h, i) => (
                        <li key={i} className="text-[#F4EFE6]"><span className="font-mono text-[#A8A299]">{h.at}</span> · {h.by} · {h.action}{h.to ? `: ${h.from || '—'} → ${h.to}` : ''}</li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5 space-y-2" data-cha-costs>
                  <span className="text-[10px] text-[#A8A299] uppercase font-bold block">Related costs (vendor bills of this CHA on the job, read-only)</span>
                  {costs.length === 0 ? <p className="text-[11px] text-[#6E6A64]">No vendor bill from {job.chaName || 'this CHA'} on this job.</p> : (
                    <table className="w-full text-[11px]">
                      <thead className="text-[#A8A299]"><tr><th className="text-left">Bill</th><th className="text-left">Date</th><th className="text-right">Amount (INR)</th><th className="text-right">Status</th></tr></thead>
                      <tbody className="text-[#F4EFE6]">
                        {costs.map((b: any) => (
                          <tr key={b.id}><td className="font-mono">{b.billNumber || b.vendorInvoiceNo || b.id}</td><td>{showDate(b.billDate) || '—'}</td><td className="text-right font-mono">{Number(b.totalAmountINR || 0).toLocaleString('en-IN')}</td><td className="text-right">{b.status}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            );
          })()}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Filter Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#0F1D33] border border-[#26395A] rounded-xl p-3">
            <div className="flex items-center gap-1 p-1 bg-[#16263F] rounded-lg">
              {['ALL', 'SB Filed', 'Examined', 'LEO', 'Loaded'].map(st => (
                <button
                  key={st}
                  onClick={() => setFilterStage(st)}
                  className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors ${
                    filterStage === st ? 'bg-[#E88B2A] text-[#0A1628]' : 'text-[#A8A299] hover:text-[#F4EFE6]'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'ALL', label: 'All Export Filings' },
                { id: 'RODTEP', label: 'RoDTEP / DBK' },
                { id: 'ADV_EPCG', label: 'Advance Auth / EPCG / SEZ' },
                { id: 'FREE', label: 'Free Shipping Bill' },
              ].map(f => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setBoeFilter(f.id as any)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                    boeFilter === f.id
                      ? 'bg-[#E88B2A]/20 text-[#E88B2A] border-[#E88B2A]/40'
                      : 'bg-[#16263F] text-[#A8A299] border-[#26395A] hover:text-[#F4EFE6]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#A8A299]" />
              <input
                type="text"
                placeholder="Search SB No, CHA, HBL..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full sm:w-64 pl-9 pr-3 py-1.5 text-xs bg-[#16263F] border border-[#26395A] rounded-lg text-[#F4EFE6] placeholder-[#6E6A64] focus:outline-none focus:border-[#E88B2A]"
              />
            </div>
          </div>

          {/* Table */}
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0A1628] text-[#A8A299] border-b border-[#1C2D4A] font-semibold text-[11px]">
                  <tr>
                    <th className="p-3.5">Shipping Bill No</th>
                    <th className="p-3.5">HBL / Shipment</th>
                    <th className="p-3.5">CHA Name</th>
                    <th className="p-3.5">SB Date / LEO Date</th>
                    <th className="p-3.5">Incentive Scheme</th>
                    <th className="p-3.5 text-center">Stage</th>
                    <th className="p-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1C2D4A] text-[#F4EFE6]">
                  <EmptyRow show={filteredJobs.length === 0} colSpan={7} total={chaJobs.length} none="No shipping bills yet. They show here once an export job has one." />
                  {filteredJobs.map(job => (
                    <tr
                      key={job.id}
                      onClick={() => {
                        setSelectedJob(job);
                        setViewParam(job.id || job.shippingBillNumber);
                      }}
                      className="hover:bg-[#16263F]/50 transition-colors cursor-pointer"
                    >
                      <td className="p-3.5 font-mono">
                        <span className="font-bold text-[#E88B2A] block">{job.shippingBillNumber}</span>
                        <span className="text-[10px] text-[#A8A299] block">{job.icegateStatus}</span>
                      </td>

                      <td className="p-3.5 font-mono">
                        <span className="font-bold text-[#F4EFE6] block">{job.hblNumber}</span>
                        <span className="text-[10px] text-[#A8A299] block">{job.shipmentId}</span>
                      </td>

                      <td className="p-3.5">
                        <span className="font-semibold block">{job.chaName}</span>
                        <span className="text-[10px] text-[#A8A299] font-mono block">{job.chaContact}</span>
                      </td>

                      <td className="p-3.5 font-mono text-[11px]">
                        <span className="text-[#A8A299] block">SB: {showDate(job.shippingBillDate) || '—'}</span>
                        <span className={job.leoDate ? 'text-emerald-400 font-bold block' : 'text-[#6E6A64] block'}>
                          LEO: {showDate(job.leoDate) || 'Pending'}
                        </span>
                      </td>

                      <td className="p-3.5">
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-purple-950 text-purple-300 border border-purple-800 block w-fit">
                          {job.direction === 'Import' ? 'Import BOE' : job.scheme}
                        </span>
                        <span className="text-[10px] text-sky-300 font-mono block mt-1">
                          {job.boeType || (job.direction === 'Import' ? 'Home Consumption (Sec 46)' : `${job.scheme === 'None' ? 'Free Export' : job.scheme} Shipping Bill`)}
                          {job.bondNumber ? ` · Bond ${job.bondNumber}` : ''}
                        </span>
                      </td>

                      <td className="p-3.5 text-center">
                        <span className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                          job.currentStage === 'Loaded'
                            ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                            : job.currentStage === 'LEO'
                            ? 'bg-teal-950 text-teal-300 border border-teal-800'
                            : 'bg-amber-950 text-amber-300 border border-amber-800'
                        }`}>
                          {job.currentStage}
                        </span>
                      </td>

                      <td onClick={e => e.stopPropagation()} className="p-3.5 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => {
                              setManualStage('');
                              setSelectedJob(job);
                              setViewParam(job.id || job.shippingBillNumber);
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] text-sky-400 font-semibold text-xs flex items-center gap-1"
                            title="Log customs milestone status manually"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>Log Status</span>
                          </button>
                          <button
                            onClick={() => {
                              setSelectedJob(job);
                              setViewParam(job.id || job.shippingBillNumber);
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs"
                          >
                            Details
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* New Job Modal */}
      {showNewJobModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-2xl w-full max-w-lg p-6 space-y-4 shadow-2xl">
            <div className="flex justify-between items-center pb-2 border-b border-[#1C2D4A]">
              <h3 className="font-bold text-sm text-[#F4EFE6] uppercase tracking-wider">
                Assign CHA Job &amp; Record Shipping Bill
              </h3>
              <button onClick={() => setShowNewJobModal(false)} className="text-[#A8A299] hover:text-[#F4EFE6]">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateJob} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[#A8A299] block mb-1">Shipment Reference:</label>
                  <select
                    value={shipmentId}
                    onChange={e => {
                      const id = e.target.value;
                      setShipmentId(id);
                      const first = (hbls as any[]).find(h => h.shipmentId === id && h.status !== 'Cancelled')?.hblNumber || (shipments as any[]).find(j => j.id === id)?.hblNo || '';
                      setHblNumber(first);
                    }}
                    className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                    data-cha-job-picker
                  >
                    <option value="">Pick a {direction === 'Import' ? 'import' : 'export'} job…</option>
                    {jobChoices.map((j: any) => <option key={j.id} value={j.id}>{jobNumberOf(j)}{j.shipperName ? ` · ${j.shipperName}` : ''}</option>)}
                  </select>
                  {jobChoices.length === 0 && <p className="text-[10px] text-amber-300 mt-1">No {direction === 'Import' ? 'import' : 'export'} jobs yet.</p>}
                </div>
                <div>
                  <label className="text-[#A8A299] block mb-1">House B/L Number:</label>
                  <select
                    value={hblNumber}
                    onChange={e => setHblNumber(e.target.value)}
                    disabled={!shipmentId}
                    className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono disabled:opacity-50"
                    data-cha-hbl-picker
                  >
                    <option value="">{shipmentId ? (hblChoices.length ? 'Pick the HBL…' : 'This job has no HBL yet') : 'Pick the job first'}</option>
                    {hblChoices.map(h => <option key={h} value={h}>{h}</option>)}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[#A8A299] block mb-1">CHA Agency Name:</label>
                  <input
                    type="text"
                    required
                    value={chaName}
                    onChange={e => setChaName(e.target.value)}
                    className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                  />
                </div>
                <div>
                  <label className="text-[#A8A299] block mb-1">CHA Contact Phone:</label>
                  <input
                    type="text"
                    value={chaContact}
                    onChange={e => setChaContact(e.target.value)}
                    className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[#A8A299] block mb-1">Shipping Bill No (ICEGATE):</label>
                  <input
                    type="text"
                    required
                    value={shippingBillNumber}
                    onChange={e => setShippingBillNumber(e.target.value)}
                    className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                  />
                  {direction === 'Export' && sbWarn && <p className="text-[10px] text-amber-300 mt-1" data-cha-sb-warning>{sbWarn}</p>}
                  {sbDup && <p className="text-[10px] text-amber-300 mt-1" data-cha-sb-duplicate>The same number is already on job {sbDup.shipmentId || '—'} (HBL {sbDup.hblNumber || '—'}). Check it.</p>}
                </div>
                <div>
                  <label className="text-[#A8A299] block mb-1">Shipping Bill Date:</label>
                  <input
                    type="date"
                    value={shippingBillDate}
                    max={todayIso}
                    onChange={e => setShippingBillDate(e.target.value)}
                    className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                    data-cha-sb-date
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[#A8A299] block mb-1">LEO Date (when Customs grants it):</label>
                  <input
                    type="date"
                    value={newLeoDate}
                    min={shippingBillDate || undefined}
                    max={todayIso}
                    onChange={e => setNewLeoDate(e.target.value)}
                    className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                    data-cha-leo-date
                  />
                </div>
              </div>

              {formProblems.length > 0 && (
                <ul className="p-2.5 rounded-lg border border-rose-800 bg-rose-950/40 text-rose-200 text-[11px] list-disc pl-5 space-y-0.5" data-cha-form-problems>
                  {formProblems.map(p => <li key={p}>{p}</li>)}
                </ul>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[#A8A299] block mb-1">Customs Flow Direction:</label>
                  <select
                    value={direction}
                    onChange={e => {
                      const nextDir = e.target.value as 'Export' | 'Import';
                      setDirection(nextDir);
                      setBoeType(nextDir === 'Import' ? 'Home Consumption (Sec 46)' : 'RoDTEP Shipping Bill');
                    }}
                    className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                  >
                    <option value="Export">Export — Shipping Bill (ICEGATE)</option>
                    <option value="Import">Import — Bill of Entry (Sec 46/68)</option>
                  </select>
                </div>
                <div>
                  <label className="text-[#A8A299] block mb-1">
                    {direction === 'Import' ? 'Import Bill of Entry Type (Sec 46/68):' : 'Export Shipping Bill Type (CHA2):'}
                  </label>
                  <select
                    value={boeType}
                    onChange={e => setBoeType(e.target.value)}
                    className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                  >
                    {direction === 'Import' ? (
                      <>
                        <option value="Home Consumption (Sec 46)">Home Consumption (Sec 46)</option>
                        <option value="Warehousing BOE (Into-Bond Sec 59)">Warehousing BOE (Into-Bond Sec 59)</option>
                        <option value="Ex-Bond Clearance (Sec 68)">Ex-Bond Clearance (Sec 68)</option>
                      </>
                    ) : (
                      <>
                        <option value="RoDTEP Shipping Bill">RoDTEP Shipping Bill</option>
                        <option value="Drawback (DBK) Shipping Bill">Duty Drawback (DBK) Shipping Bill</option>
                        <option value="Free Export Shipping Bill">Free Export Shipping Bill</option>
                        <option value="Advance Authorisation / DEEC SB">Advance Authorisation / DEEC SB</option>
                        <option value="EPCG Shipping Bill">EPCG Shipping Bill</option>
                        <option value="EOU / SEZ Shipping Bill">EOU / SEZ Shipping Bill</option>
                        <option value="Jobbing Shipping Bill">Jobbing Shipping Bill</option>
                      </>
                    )}
                  </select>
                </div>
              </div>
              <div>
                <label className="text-[#A8A299] block mb-1">Customs Port Code / LEO Ref:</label>
                <input
                  type="text"
                  value={boeNumber}
                  onChange={e => setBoeNumber(e.target.value.toUpperCase())}
                  placeholder="e.g. INMUN1 / LEO-98120"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                />
              </div>

              <div>
                <label className="text-[#A8A299] block mb-1">Incentive / Customs Scheme:</label>
                <select
                  value={scheme}
                  onChange={e => setScheme(e.target.value as any)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                >
                  <option value="RoDTEP">RoDTEP (Remission of Duties on Export Products)</option>
                  <option value="Duty Drawback (DBK)">Duty Drawback (DBK)</option>
                  <option value="Advance Authorization">Advance Authorization</option>
                  <option value="EPCG">EPCG Scheme</option>
                  <option value="SEZ Zero Rated">SEZ Zero Rated Supply</option>
                  <option value="None">Standard Free Shipping Bill</option>
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#1C2D4A]">
                <button
                  type="button"
                  onClick={() => setShowNewJobModal(false)}
                  className="px-3.5 py-1.5 rounded-lg bg-[#16263F] text-xs font-semibold text-[#A8A299]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs"
                >
                  Save CHA Job
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
