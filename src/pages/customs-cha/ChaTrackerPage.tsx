import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { ChaJob } from '../../types/v4Types';
import { formatDateDMY, formatSystemTimestamp } from '../../utils/systemClock';
import { formatDocDate, parseManifestDate } from '../../lib/manifestDocs';

// G7: every date on this screen reads DD-MMM-YYYY, whatever form it was stored in
const showDate = (raw?: string | null): string => {
  const d = parseManifestDate(raw);
  return d ? formatDocDate(d) : String(raw ?? '').trim();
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
  const { chaJobs, addChaJob, updateChaJob, showToast, viewParam, setViewParam, setActiveView } = useApp();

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
  const [shippingBillDate, setShippingBillDate] = useState(() => showDate(formatDateDMY()));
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
      showToast('error', 'Shipping Bill Required (G5)', 'Shipping Bill number must be logged before recording Customs LEO.');
      return;
    }
    const timeStr = formatSystemTimestamp();
    const todayIso = new Date().toISOString().slice(0, 10);
    const nextStatus = manualIcegateNote.trim() || (manualStage === 'LEO' ? 'LEO Granted (Operator Logged from ICEGATE Receipt)' : manualStage === 'Loaded' ? 'Sailed / EGM Filed (Operator Logged)' : `${manualStage} (Operator Logged)`);
    updateChaJob(job.id, {
      icegateStatus: nextStatus,
      currentStage: manualStage,
      ...(manualStage === 'LEO' && !job.leoDate ? { leoDate: todayIso } : {}),
      lastCheckedIcegateAt: timeStr
    });
    if (selectedJob && selectedJob.id === job.id) {
      setSelectedJob(prev => prev ? { ...prev, currentStage: manualStage, ...(manualStage === 'LEO' && !prev.leoDate ? { leoDate: todayIso } : {}), lastCheckedIcegateAt: timeStr, icegateStatus: nextStatus } : null);
    }
    setManualIcegateNote('');
    setManualStage('');
    showToast('success', 'CHA Milestone Logged', `SB ${job.shippingBillNumber} updated to ${manualStage} manually at ${timeStr}.`);
  };

  const handleCreateJob = (e: React.FormEvent) => {
    e.preventDefault();
    if (!shippingBillNumber.trim() || !chaName.trim() || !hblNumber.trim()) {
      showToast('error', 'Missing CHA Fields', 'Shipping Bill / BOE No, CHA Agency, and HBL Number are required.');
      return;
    }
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
      dutyStatus: 'Exempted',
      dutyPaidAmountINR: 0,
      currentStage: 'SB Filed',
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
    setSchemeReference('');
    setBoeNumber('');
    setBondNumber('');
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
                Custom House Agent Coordination &bull; ICEGATE Shipping Bill &amp; LEO Tracking &bull; RoDTEP / DBK Incentive Schemes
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
            <span>+ Assign CHA Job</span>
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
            {chaJobs.filter(j => j.scheme !== 'None').length}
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
              <p className="text-sm font-bold text-[#F4EFE6]">{activeDetailJob.dutyStatus}</p>
              <span className="text-[10px] text-[#A8A299] font-mono block">Paid: ₹{activeDetailJob.dutyPaidAmountINR}</span>
            </div>
            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5 space-y-1">
              <span className="text-[10px] text-[#A8A299] uppercase font-bold">Export Incentive Scheme</span>
              <p className="text-sm font-bold text-purple-400">{activeDetailJob.scheme}</p>
              <span className="text-[10px] text-[#A8A299] font-mono block">Ref: {activeDetailJob.schemeReference || 'N/A'}</span>
            </div>
            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5 space-y-1">
              <span className="text-[10px] text-[#A8A299] uppercase font-bold">ICEGATE Status</span>
              <p className="text-sm font-bold text-emerald-400">{activeDetailJob.icegateStatus}</p>
              <span className="text-[10px] text-[#A8A299] block">Checked: {activeDetailJob.lastCheckedIcegateAt || 'Recently'}</span>
            </div>
          </div>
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
                  <input
                    type="text"
                    required
                    value={shipmentId}
                    onChange={e => setShipmentId(e.target.value)}
                    className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                  />
                </div>
                <div>
                  <label className="text-[#A8A299] block mb-1">House B/L Number:</label>
                  <input
                    type="text"
                    required
                    value={hblNumber}
                    onChange={e => setHblNumber(e.target.value)}
                    className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                  />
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
                </div>
                <div>
                  <label className="text-[#A8A299] block mb-1">Shipping Bill Date:</label>
                  <input
                    type="text"
                    value={shippingBillDate}
                    onChange={e => setShippingBillDate(e.target.value)}
                    className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                  />
                </div>
              </div>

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
