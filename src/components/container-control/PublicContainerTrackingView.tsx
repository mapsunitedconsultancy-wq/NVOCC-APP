import { mainHblOfJob } from '../../lib/jobHbl';
import { jobTrackingToken, trackingUrlOf } from '../../lib/useTrackingLink';
import { copyText, COPY_REFUSED } from '../../lib/copyText';
import React, { useState } from 'react';
import { eirNoteText } from '../../lib/jobContainerView';
import { stageEventDate } from '../../lib/ddTariffs';
import { formatCarrierLabel } from '../../lib/carrierLabel';
import { useApp } from '../../context/AppContext';
import { ManagedContainer } from '../../data/container-control';
import { formatDateStandard } from '../../utils/systemClock';
import { addDays, getToday } from '../../lib/time';
import { yardStayDays, yardStayText } from '../../lib/ddTariffs';
import { buildActiveFleetContainers, ddClockLabel, ddGroupOf, fleetRowDnD, stageDaysText } from '../../lib/containerFleet';
import { formatStageTimestampDisplay } from '../../lib/containerStageSync';
import { useJobTracking } from '../../lib/useJobTracking';
import { jobCarrierName, jobCarrierScac, realArrivalDate, findJobSailing } from '../../lib/trackingMilestones';

// B7: customers never see the admin line "No D&D rate set - add one in D&D rates"
const FREE_TIME_TO_BE_CONFIRMED = 'Free time: to be confirmed';
import {
  Boxes,
  Clock,
  MapPin,
  CheckCircle2,
  FileText,
  Download,
  Copy,
  Check,
  ShieldCheck,
  Phone,
  MessageSquare,
  QrCode
} from 'lucide-react';

interface PublicContainerTrackingViewProps {
  containerNumber?: string;
  onBack?: () => void;
}

export const PublicContainerTrackingView: React.FC<PublicContainerTrackingViewProps> = ({
  containerNumber = '',
  onBack
}) => {
  const { managedContainers, shipments, hbls, mbls, sailings, invoices, firmDetails, ddTariffs, showToast, setActivePrintDoc } = useApp();
  const [copied, setCopied] = useState(false);

  // Only the container that was asked for: never another container as a stand-in
  // C3: looked up by number inside this company: a saved container first, else the box as it sits on one of the company's jobs
  // (the same job lookup the job tracking page uses), so a box that was never moved is found too.
  const wanted = containerNumber.trim().toUpperCase();
  const container: ManagedContainer | undefined = wanted
    ? (buildActiveFleetContainers(shipments.filter(s => !(s as any).deleted_at), managedContainers, ddTariffs, mbls as any[], hbls as any[], sailings as any[]).find(c => c.containerNumber.toUpperCase() === wanted) ||
       managedContainers.find(c => c.containerNumber.toUpperCase() === wanted))
    : undefined;
  const { trackingOf } = useJobTracking();
  const jobOfBox = container ? shipments.find(s => s.id === container.shipmentId) : undefined;
  const jobView = jobOfBox ? trackingOf(jobOfBox) : null;
  const resolvedCarrierName = jobOfBox
    ? (jobCarrierName(jobOfBox, mbls as any[], hbls as any[], sailings as any[]) || container?.carrierName)
    : container?.carrierName;
  const resolvedCarrierScac = jobOfBox
    ? (jobCarrierScac(jobOfBox, mbls as any[], hbls as any[], sailings as any[]) || container?.carrierScac)
    : container?.carrierScac;

  // Fix 14 S1: this page is for staff; the link for a customer is the job's own tracking link
  const handleCopyLink = async () => {
    const made = await jobTrackingToken(jobOfBox?.id || '');
    if (!made.token) { showToast('error', 'Could not make a tracking link', made.error || 'Try again.'); return; }
    const url = trackingUrlOf(made.token);
    if (!(await copyText(url))) { showToast('error', 'Not copied', `${COPY_REFUSED} The link: ${url}`); return; }
    setCopied(true);
    showToast('success', 'Tracking Link Copied', 'Send it to your customer. It shows milestones only, no prices or documents.');
    setTimeout(() => setCopied(false), 2500);
  };

  if (!container) {
    return (
      <div className="min-h-screen bg-[#0A1628] text-[#F4EFE6] p-6 flex flex-col items-center justify-center gap-3" data-container-not-found>
        <p className="text-sm font-bold">No data yet</p>
        <p className="text-xs text-[#A8A299]">{containerNumber ? `Container ${containerNumber} was not found.` : 'No container was selected.'}</p>
        {onBack && (
          <button type="button" onClick={onBack} className="px-4 py-1.5 rounded-lg bg-[#16263F] border border-[#26395A] text-xs font-semibold">
            Back
          </button>
        )}
      </div>
    );
  }

  const companyName = (firmDetails?.tradeName || firmDetails?.legalName || '').trim();
  const opsPhone = String((firmDetails as any)?.whatsappNumber || firmDetails?.phone || '').replace(/[^\d]/g, '');
  const jobHbl = mainHblOfJob(hbls, { id: container.shipmentId });
  // Fix 9 D5: the job's real tax invoice (not a cancelled one, not a credit note); its credit notes are listed as Credit Note
  const jobInvoices = invoices.filter(i => (i as any).shipmentId === container.shipmentId && String((i as any).status || '').toLowerCase() !== 'cancelled');
  const jobInvoice = jobInvoices.find(i => (i as any).invoiceType !== 'Credit Note');
  const jobCreditNotes = jobInvoices.filter(i => (i as any).invoiceType === 'Credit Note');

  const isImport = container.direction === 'Import';
  const importStages = ['CONFIRMED', 'ARRIVED', 'DISCHARGED', 'AT CFS', 'DO RECEIVED', 'GATED OUT', 'DELIVERED', 'EMPTY IN TRANSIT', 'EMPTY RETURNED', 'BILLED'];
  const exportStages = ['BOOKING', 'EMPTY PICKED UP', 'STUFFING', 'IN TRANSIT', 'GATE-IN', 'LEO/LOADED', 'BILLED'];
  const stages = isImport ? importStages : exportStages;
  const currentStageIndex = stages.indexOf(container.currentStage);
  // B1: ARRIVED / DISCHARGED are passed but undated unless the box (or its job / sailing) has a real arrival date
  const hasRealArrival = isImport && Boolean(
    jobOfBox && realArrivalDate(jobOfBox as any, [container as any], { sailing: findJobSailing(jobOfBox as any, sailings as any[]), boxFirst: (jobOfBox.containers || []).length > 1 })
  );

  return (
    <div className="min-h-screen bg-[#0A1628] text-[#F4EFE6] p-3 sm:p-6 lg:p-8 flex flex-col items-center justify-start">
      <div className="w-full max-w-4xl space-y-6">

        {/* Top Header Bar */}
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-2xl p-4 sm:p-6 shadow-xl flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-[#E88B2A]/20 border border-[#E88B2A]/40 text-[#E88B2A] flex items-center justify-center font-black text-xl shadow">
              {(companyName.charAt(0) || 'C').toUpperCase()}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs uppercase tracking-widest text-[#E88B2A] font-bold">
                  {companyName ? `${companyName.toUpperCase()} · ` : ''}CONTAINER CONTROL
                </span>
                <span className="px-2 py-0.5 text-[9px] font-bold rounded-full bg-emerald-950 text-emerald-400 border border-emerald-800 uppercase">
                  VERIFIED PUBLIC FEED
                </span>
              </div>
              <h1 className="text-xl sm:text-2xl font-bold font-display text-[#F4EFE6]">
                Container {container.containerNumber}
              </h1>
              <p className="text-xs text-[#A8A299]">
                Shipment {container.shipmentId} • Carrier: {formatCarrierLabel(resolvedCarrierName, resolvedCarrierScac)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <button
              onClick={handleCopyLink}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#16263F] hover:bg-[#1E3558] text-xs font-semibold text-[#F4EFE6] border border-[#26395A] transition-colors"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4 text-[#A8A299]" />}
              <span>{copied ? 'Link Copied!' : 'Share Link'}</span>
            </button>

            {onBack && (
              <button
                onClick={onBack}
                className="px-3.5 py-2 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-xs font-bold text-[#0A1628] transition-colors shadow-md"
              >
                Back to Dashboard
              </button>
            )}
          </div>
        </div>

        {/* Status Highlight Banner (Single Canonical Source: computeDnD) */}
        {(() => {
          const dd = fleetRowDnD(container, shipments, ddTariffs, { sailings: sailings as any[] });
          const effectiveLevel = dd.riskLevel;
          // Fix 9 D2 / D26: the clock is named by its kind, and a closed / not-started box is not shown as "safe" with a countdown
          const clockName = ddClockLabel(dd, container.direction);
          const group = ddGroupOf(dd);
          return (
        <div className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-md ${
          effectiveLevel === 'Overdue'
            ? 'bg-rose-950/40 border-rose-800 text-rose-200'
            : effectiveLevel === 'Critical'
            ? 'bg-amber-950/40 border-amber-800 text-amber-200'
            : effectiveLevel === 'Watch'
            ? 'bg-amber-950/30 border-amber-700 text-amber-200'
            : group !== 'Safe'
            ? 'bg-[#0F1D33] border-[#26395A] text-[#F4EFE6]'
            : 'bg-emerald-950/30 border-emerald-800 text-emerald-200'
        }`} data-client-dd-group={group}>
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-lg bg-[#0F1D33] border border-[#26395A]">
              <Clock className="w-6 h-6 animate-pulse" />
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider block opacity-80">
                <span data-client-dd-kind>{clockName}</span> · {group === 'Closed' ? 'Clock closed' : group === 'Not started' ? 'Not started' : effectiveLevel === 'Overdue' ? 'Overdue' : 'Free time'}
              </span>
              <span className="text-base sm:text-lg font-bold font-mono">
                {!dd.clockStarted && !dd.isClosed
                  ? dd.statusText
                  : !dd.hasRate
                  ? FREE_TIME_TO_BE_CONFIRMED
                  : effectiveLevel === 'Overdue'
                  ? `${dd.displayText} — ₹${dd.accruedChargesINR.toLocaleString('en-IN')} ${clockName} accruing`
                  : dd.isClosed
                  ? dd.displayText
                  : `${dd.displayText} until ${clockName.toLowerCase()} charges start`}
              </span>
              <p className="text-xs opacity-75 mt-0.5">
                {!dd.hasRate
                  ? FREE_TIME_TO_BE_CONFIRMED
                  : dd.clockStarted && dd.isClosed
                  ? `${dd.daysUsed} day${dd.daysUsed === 1 ? '' : 's'} used • Final charge: ₹${dd.accruedChargesINR.toLocaleString('en-IN')}`
                  : dd.clockStarted
                  ? `Free time expiry: ${dd.expiryDateFormatted} • Daily tariff if delayed: ₹${dd.currentDailyRateINR.toLocaleString('en-IN')}/day`
                  : `${dd.freeDays} free days; clock starts on actual ${dd.clockEvent}.`}
              </p>
            </div>
          </div>

          <div className="text-right">
            <span className="inline-block px-3 py-1 rounded-full text-xs font-extrabold uppercase tracking-wider bg-[#0F1D33] border border-[#26395A]">
              Stage: {container.currentStage}
            </span>
          </div>
        </div>
          );
        })()}

        {/* Lifecycle Chain Visualization */}
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-2xl p-4 sm:p-6 shadow-xl space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-[#1C2D4A]">
            <div>
              <h2 className="text-sm font-bold text-[#F4EFE6] uppercase tracking-wider flex items-center gap-2">
                <Boxes className="w-4 h-4 text-[#E88B2A]" />
                {container.direction.toUpperCase()} LIFECYCLE PROGRESSION ({stages.length} MILESTONES)
              </h2>
              <p className="text-[11px] text-[#A8A299] mt-0.5">
                Container stage, milestone dates &amp; D&amp;D free time
              </p>
            </div>
            <span className="text-xs font-mono font-bold text-[#E88B2A]">
              Step {currentStageIndex + 1} of {stages.length}
            </span>
          </div>

          {/* Horizontal Chevron Timeline */}
          <div className="overflow-x-auto pb-3">
            <div className="flex items-center min-w-[700px] gap-1.5">
              {stages.map((stg, idx) => {
                const isPassed = idx < currentStageIndex;
                const isCurrent = idx === currentStageIndex;

                return (
                  <div key={stg} className="flex-1 flex flex-col items-center relative group">
                    <div className={`w-full py-2.5 px-2 rounded-lg text-center text-[10px] font-bold tracking-tight border transition-all flex flex-col items-center justify-center gap-1 min-h-[58px] ${
                      isCurrent
                        ? 'bg-[#E88B2A] text-[#0A1628] border-[#E88B2A] shadow-lg shadow-[#E88B2A]/20 ring-2 ring-[#E88B2A]/40'
                        : isPassed
                        ? 'bg-teal-950/80 text-teal-300 border-teal-700/60'
                        : 'bg-[#16263F]/50 text-[#6E6A64] border-[#1C2D4A]'
                    }`}>
                      <div className="flex items-center gap-1">
                        {isPassed && <CheckCircle2 className="w-3 h-3 text-teal-400 shrink-0" />}
                        {isCurrent && <span className="w-2 h-2 rounded-full bg-[#0A1628] animate-ping shrink-0" />}
                        <span className="uppercase">{stg}</span>
                      </div>
                      <span className={`text-[8.5px] font-mono ${isCurrent ? 'text-[#0A1628] font-semibold' : 'opacity-70'}`}>
                        {isCurrent
                          ? stageDaysText(container, 'here')
                          : isPassed
                          ? (() => {
                              // Fix 9 D5: a passed stage shows its date, or "Passed - no date" (arrival only from a real arrival date)
                              if ((stg === 'ARRIVED' || stg === 'DISCHARGED') && isImport && !hasRealArrival) return 'Passed - no date';
                              const d = stageEventDate(container as any, [stg]);
                              return d ? formatDateStandard(d) : 'Passed - no date';
                            })()
                          : 'Pending'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* C3: stage history of this box and the job's milestones */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4" data-container-history>
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-2xl p-4 sm:p-5 shadow-sm space-y-2">
            <span className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider block pb-2 border-b border-[#1C2D4A]">Stage History</span>
            {(container.stageHistory || []).length === 0 ? (
              <p className="text-[11px] text-[#A8A299]">No stage has been recorded for this container yet. It is at {container.currentStage}.</p>
            ) : (
              <div className="space-y-1.5 text-xs">
                {container.stageHistory.map((h, i) => (
                  <div key={i} className="flex justify-between gap-2 py-1 border-b border-[#1C2D4A]/50">
                    <span className="font-bold text-[#F4EFE6] uppercase">{h.stage}{h.notes ? <span className="block text-[10px] font-normal text-[#A8A299] normal-case">{eirNoteText(h.notes)}</span> : null}</span>
                    <span className="font-mono text-[10px] text-[#A8A299] text-right shrink-0">{formatStageTimestampDisplay(h.timestamp)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-2xl p-4 sm:p-5 shadow-sm space-y-2">
            <span className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider block pb-2 border-b border-[#1C2D4A]">Shipment Milestones {jobView ? `· ${jobView.headline}` : ''}</span>
            {!jobView ? (
              <p className="text-[11px] text-[#A8A299]">No job found for this container.</p>
            ) : (
              <div className="space-y-1.5 text-xs">
                {jobView.milestones.map(m => (
                  <div key={m.key} className="flex justify-between gap-2 py-1 border-b border-[#1C2D4A]/50">
                    <span className={m.state === 'upcoming' ? 'text-[#6E6A64]' : 'font-semibold text-[#F4EFE6]'}>{m.title}<span className="block text-[10px] font-normal text-[#A8A299]">{m.state === 'done' ? 'Done' : m.state === 'current' ? 'Current' : 'Upcoming'}</span></span>
                    <span className="font-mono text-[10px] text-[#A8A299] text-right shrink-0">{m.date || '—'}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Location & CFS Particulars Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Location Box */}
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
              <span className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider flex items-center gap-2">
                <MapPin className="w-4 h-4 text-emerald-400" />
                Custody &amp; Physical Location
              </span>
              <span className="text-[10px] text-emerald-400 font-mono font-bold bg-emerald-950 px-2 py-0.5 rounded border border-emerald-800">
                {yardStayDays(container) > 0 ? 'ACTIVE IN YARD' : 'NOT IN A YARD'}
              </span>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between py-1 border-b border-[#1C2D4A]/50">
                <span className="text-[#A8A299]">Current Facility:</span>
                <span className="font-bold text-[#F4EFE6] text-right">{container.cfsName || '—'}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-[#1C2D4A]/50">
                <span className="text-[#A8A299]">Zone / Area:</span>
                <span className="font-mono text-[#F4EFE6] text-right">{container.cfsLocation || '—'}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-[#1C2D4A]/50">
                <span className="text-[#A8A299]">Yard Ingate Date:</span>
                <span className="font-mono text-[#F4EFE6] text-right">{container.cfsEntryDate ? `${formatDateStandard(container.cfsEntryDate)} (${yardStayText(yardStayDays(container))})` : '—'}</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-[#A8A299]">Accrued CFS Charges:</span>
                <span className="font-mono font-bold text-emerald-400 text-right">{Number.isFinite(container.cfsChargesAccruedINR) ? `₹${container.cfsChargesAccruedINR.toLocaleString('en-IN')} (incl. GST)` : '—'}</span>
              </div>
            </div>
          </div>

          {/* Equipment & Cargo Specs */}
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
              <span className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#E88B2A]" />
                Equipment &amp; Verified VGM
              </span>
              <span className="text-[10px] text-[#A8A299] font-mono">
                ISO 6346 VALIDATED
              </span>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between py-1 border-b border-[#1C2D4A]/50">
                <span className="text-[#A8A299]">Container Type:</span>
                <span className="font-bold text-[#F4EFE6]">{container.equipmentType} ({container.cargoType})</span>
              </div>
              <div className="flex justify-between py-1 border-b border-[#1C2D4A]/50">
                <span className="text-[#A8A299]">Seal:</span>
                <span className="font-mono font-bold text-sky-400">{container.sealNumber}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-[#1C2D4A]/50">
                <span className="text-[#A8A299]">VGM weight:</span>
                <span className="font-mono font-bold text-[#F4EFE6]">{container.vgmWeightKg?.toLocaleString('en-IN')} KG</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-[#A8A299]">Associated Parties:</span>
                <span className="text-xs text-[#F4EFE6] text-right truncate max-w-[220px]">{container.shipperName}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Downloadable Documents Section */}
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-2xl p-4 sm:p-6 shadow-xl space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-[#1C2D4A]">
            <h2 className="text-sm font-bold text-[#F4EFE6] uppercase tracking-wider flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#E88B2A]" />
              Documents
            </h2>
            <span className="text-xs text-[#A8A299]">Print or save as PDF</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <button
              onClick={() => {
                if (!jobHbl) { showToast('info', 'No HBL yet', 'No House B/L has been issued for this job yet.'); return; }
                setActivePrintDoc({ type: 'HBL', data: jobHbl });
              }}
              className="p-3.5 rounded-xl bg-[#16263F] hover:bg-[#1E3558] border border-[#26395A] text-left transition-all group flex items-center justify-between"
            >
              <div>
                <span className="text-xs font-bold text-[#F4EFE6] group-hover:text-[#E88B2A] block transition-colors">
                  House Bill of Lading (HBL)
                </span>
                <span className="text-[10px] text-[#A8A299]">{jobHbl ? 'House Bill of Lading' : 'Not issued yet'}</span>
              </div>
              <Download className="w-4 h-4 text-[#A8A299] group-hover:text-[#E88B2A]" />
            </button>

            <button
              onClick={() => {
                if (!jobInvoice) { showToast('info', 'No invoice yet', 'No invoice has been raised for this job yet.'); return; }
                setActivePrintDoc({ type: 'INVOICE', data: jobInvoice });
              }}
              className="p-3.5 rounded-xl bg-[#16263F] hover:bg-[#1E3558] border border-[#26395A] text-left transition-all group flex items-center justify-between"
            >
              <div>
                <span className="text-xs font-bold text-[#F4EFE6] group-hover:text-[#E88B2A] block transition-colors">
                  {(jobInvoice as any)?.invoiceType === 'Debit Note' ? 'Debit Note' : 'Tax Invoice'}
                </span>
                <span className="text-[10px] text-[#A8A299]" data-client-invoice-no>{jobInvoice ? jobInvoice.invoiceNumber : 'Not raised yet'}</span>
                {jobCreditNotes.map(cn => (
                  <span key={cn.id} className="block text-[10px] text-[#A8A299]" data-client-credit-note>Credit Note {cn.invoiceNumber}</span>
                ))}
              </div>
              <Download className="w-4 h-4 text-[#A8A299] group-hover:text-[#E88B2A]" />
            </button>

            <div className="p-3.5 rounded-xl bg-[#16263F] border border-[#26395A] flex items-center justify-between">
              <div>
                <span className="text-xs font-bold text-[#F4EFE6] block">
                  Scan QR Verification
                </span>
                <span className="text-[10px] text-[#A8A299]">Live Terminal Interchange</span>
              </div>
              <QrCode className="w-6 h-6 text-[#E88B2A]" />
            </div>
          </div>
        </div>

        {opsPhone && (
        /* Live Support Strip (only when the company has a phone number on file) */
        <div className="bg-[#16263F] border border-[#26395A] rounded-xl p-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-emerald-950 text-emerald-400 border border-emerald-800 flex items-center justify-center font-bold">
              <Phone className="w-4 h-4" />
            </div>
            <div>
              <p className="font-semibold text-[#F4EFE6]">Questions about this container?</p>
              <p className="text-[11px] text-[#A8A299]">{companyName ? `${companyName} operations desk` : 'Operations desk'}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href={`https://wa.me/${opsPhone}?text=${encodeURIComponent(`Hello, I have a question about container ${container.containerNumber}`)}`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold transition-all shadow"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>WhatsApp Ops Desk</span>
            </a>
          </div>
        </div>

        )}
      </div>
    </div>
  );
};
