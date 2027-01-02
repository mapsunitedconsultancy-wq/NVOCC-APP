import { findIgmForNotice, isImportJobForNotice } from '../../lib/arrivalNoticeRules';
import React, { useState, useMemo } from 'react';
import { newRecordId } from '../../lib/recordIds';
import { useApp } from '../../context/AppContext';
import { ArrivalNoticeRecord } from '../../types';
import { DEFAULT_ARRIVAL_NOTICE_CLAUSES } from '../../data/phase3MockData';
import { Modal } from '../../components/common/Modal';
import { formatINR, formatINRFull } from '../../utils/formatters';
import { makeRateFor } from '../../lib/moneyFacts';
import { priceLinesFor, priceContextOfJob, fillableLines, fillText } from '../../lib/priceFinder';
import { FilledNote } from '../../components/common/FilledNote';
import { formatDocDate, parseManifestDate } from '../../lib/manifestDocs';
import { formatDateStandard, getSystemDate, getSystemDateISO } from '../../utils/systemClock';
import { mailtoLink, waMeLink } from '../../lib/messagingAdapter';
import { getPrimaryBankAccount } from '../../lib/tenantPrintGate';
import { invoiceMoney } from '../../lib/invoicePayments';
import { noticeIsPaid } from '../../lib/arrivalNoticeView';
import { missingNotices, buildNoticeChargeLine, canMarkAcknowledged, cleanNoticeCharges, enrichArrivalNotice, findNoticeJob, FREE_TIME_FROM_ARRIVAL, noticeDate, noticeFreeTime, noticeMissingFields, noticeRecipient, sumNoticeCharges } from '../../lib/arrivalNoticeView';
import { buildUpiLink } from '../../components/common/UpiQr';
import {
  Bell,
  Mail,
  MessageSquare,
  Printer,
  FileText,
  Edit3,
  CheckCircle2,
  Clock,
  Search,
  AlertTriangle,
  Plus,
  RotateCcw,
  Ship
} from 'lucide-react';

function parseFlexibleDate(dateStr: string): Date | null {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  // dd-mm-yyyy or dd/mm/yyyy
  const dmy = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(trimmed);
  if (dmy) {
    return new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
  }
  const parsed = new Date(trimmed);
  return isNaN(parsed.getTime()) ? null : parsed;
}

function addDaysFormatted(baseDateStr: string, days: number): string {
  const base = parseFlexibleDate(baseDateStr);
  if (!base || !(days > 0)) return '';
  const next = new Date(base.getTime());
  next.setDate(next.getDate() + days);
  return formatDocDate(next);
}

function getEtaAlertStatus(etaStr: string, status: ArrivalNoticeRecord['status']): 'PASSED' | 'CRITICAL_72H' | 'UPCOMING' | 'NORMAL' {
  if (status === 'ACKNOWLEDGED') return 'NORMAL';
  const etaDate = parseFlexibleDate(etaStr);
  if (!etaDate) return 'NORMAL';
  const now = getSystemDate();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const etaStart = new Date(etaDate.getFullYear(), etaDate.getMonth(), etaDate.getDate()).getTime();
  if (etaStart < todayStart) return 'PASSED';
  const diffHours = (etaDate.getTime() - now.getTime()) / (1000 * 60 * 60);
  if (diffHours <= 72) return 'CRITICAL_72H';
  if (diffHours <= 168) return 'UPCOMING';
  return 'NORMAL';
}

export const ArrivalNoticePage: React.FC = () => {
  const {
    arrivalNotices,
    addArrivalNotice,
    updateArrivalNotice,
    dispatchArrivalNotice,
    arrivalNoticeClauses,
    updateArrivalNoticeClauses,
    igmRecords,
    hbls,
    invoices,
    mbls,
    chargeMaster,
    shipments,
    ddTariffs,
    managedContainers,
    sailings,
    exchangeRates,
    firmDetails,
    parties,
    setActivePrintDoc,
    addAuditLog,
    showToast,
    tariffRates,
    customerRates,
    srrs,
    salesQuotations,
    quoteLaneTemplates
  } = useApp();

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'DRAFT' | 'SENT' | 'ACKNOWLEDGED'>('ALL');
  const [selectedNotice, setSelectedNotice] = useState<ArrivalNoticeRecord | null>(null);

  // Clause template modal
  const [isClauseModalOpen, setIsClauseModalOpen] = useState(false);
  const [draftClauses, setDraftClauses] = useState<string[]>(arrivalNoticeClauses);

  // Edit notice modal
  const [editingNotice, setEditingNotice] = useState<ArrivalNoticeRecord | null>(null);
  const [editFreeDays, setEditFreeDays] = useState(0);
  const [editFreeDaysTyped, setEditFreeDaysTyped] = useState(false);
  const [editFreeExpiry, setEditFreeExpiry] = useState('');
  const [editCfs, setEditCfs] = useState('');
  const [editNotifyParty, setEditNotifyParty] = useState('');
  // C1: the editable Charges block (charge head, currency, rate, quantity, GST %); amounts are worked out from these
  type ChargeDraft = { description: string; currency: string; rate: string; quantity: string; roe: string; gstRate: string };
  const [editCharges, setEditCharges] = useState<ChargeDraft[]>([]);
  // Fix 16 1.5: "Fill from tariff" on the notice's charges (import heads of the one price finder); one Undo
  const [noticeFill, setNoticeFill] = useState<{ text: string; undo: () => void } | null>(null);

  // Quick dispatch recipient modal
  const [dispatchTarget, setDispatchTarget] = useState<{
    notice: ArrivalNoticeRecord;
    channel: 'Email' | 'WhatsApp';
  } | null>(null);
  const [dispatchRecipient, setDispatchRecipient] = useState('');

  const filteredNotices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    // R9: blanks on a stored notice are read from the import job / HBL / MBL (charges, free days, route, dates)
    const enriched = arrivalNotices.map(an => enrichArrivalNotice(an as any, { shipments: shipments as any[], hbls: hbls as any[], mbls: (mbls || []) as any[], chargeMaster: (chargeMaster || []) as any[], ddTariffs, managedContainers: (managedContainers || []) as any[], sailings: (sailings || []) as any[], rateFor: makeRateFor(invoices as any[], exchangeRates as any[]) }) as ArrivalNoticeRecord);
    return enriched.filter(an => {
      if (statusFilter !== 'ALL' && an.status !== statusFilter) return false;
      if (!q) return true;
      return (
        an.hblNumber.toLowerCase().includes(q) ||
        an.consigneeName.toLowerCase().includes(q) ||
        an.vesselName.toLowerCase().includes(q) ||
        an.podName.toLowerCase().includes(q) ||
        an.containers.some(c => c.containerNumber.toLowerCase().includes(q))
      );
    });
  }, [arrivalNotices, shipments, hbls, mbls, chargeMaster, searchQuery, statusFilter]);

  const urgent72hCount = useMemo(
    // Fix 11 E3: the 72h flag reads the live job ETA (a revised ETA moves it), the notice's own only without a job
    () => arrivalNotices.filter(an => getEtaAlertStatus(findNoticeJob(an as any, shipments as any[], hbls as any[])?.eta || an.eta, an.status) === 'CRITICAL_72H' && an.status === 'DRAFT').length,
    [arrivalNotices]
  );

  // The number on the button: IGM lines of import jobs that do not have an arrival notice yet (it drops as notices are made)
  const noticeCtx = {
    arrivalNotices: arrivalNotices as any[], hbls: hbls as any[], shipments: shipments as any[], parties: parties as any[], firm: firmDetails, ddTariffs,
    now: formatDateStandard(getSystemDate()), newId: () => newRecordId('an'), upiId: getPrimaryBankAccount(firmDetails)?.upiId,
  };
  const pendingFromIgmCount = useMemo(() => missingNotices(igmRecords as any[], noticeCtx).notices.length,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [arrivalNotices, igmRecords, hbls, shipments]);

  const handleBulkGenerateFromIgm = () => {
    const { notices, exportLines } = missingNotices(igmRecords as any[], noticeCtx);
    notices.forEach(n => addArrivalNotice(n as ArrivalNoticeRecord, { quiet: true }));
    const createdCount = notices.length;
    if (exportLines > 0) {
      showToast('info', 'Export jobs skipped', `${exportLines} line${exportLines === 1 ? ' belongs' : 's belong'} to export jobs. Arrival notices are only for import jobs.`);
    }
    if (createdCount === 0) {
      showToast('info', 'Nothing to make', igmRecords.length === 0 ? 'There is no IGM yet. Add the import job to an IGM first (Import Manifest).' : 'Every import HBL on your IGMs already has an arrival notice.');
    } else {
      showToast('success', `${createdCount} arrival notice${createdCount === 1 ? '' : 's'} made`, 'Open each one, check it and send it.');
    }
  };

  // Fix 9 D6: free days prefill from the one free-days rule; the expiry is worked out (real arrival + free days), not typed
  const noticeJobOf = (an: ArrivalNoticeRecord) => findNoticeJob(an as any, shipments as any[], hbls as any[]);
  const noticeClockCtx = { shipments: shipments as any[], managedContainers: (managedContainers || []) as any[], sailings: (sailings || []) as any[], ddTariffs };
  const openEditModal = (an: ArrivalNoticeRecord) => {
    setEditingNotice(an);
    setNoticeFill(null);
    const job = noticeJobOf(an);
    // Fix 11 E3: the same D&D clock as Container Control (typed-on-notice days only when typed)
    const ft = noticeFreeTime(an as any, job, noticeClockCtx);
    setEditFreeDays(ft.freeDays);
    setEditFreeDaysTyped(an.freeDaysTyped === true);
    setEditFreeExpiry(ft.expiry);
    setEditCfs(an.cfsName);
    setEditNotifyParty(an.notifyPartyName);
    setEditCharges((an.charges || []).map(c => ({
      description: c.description,
      currency: c.currency || 'INR',
      rate: String(c.rate ?? c.amountINR ?? ''),
      quantity: String(c.quantity ?? 1),
      roe: String(c.roe ?? 1),
      gstRate: String(c.gstRate ?? 18),
    })));
  };

  const fillNoticeFromTariff = () => {
    if (!editingNotice) return;
    const job = noticeJobOf(editingNotice);
    if (!job) { showToast('info', 'No import job for this notice', 'Link the notice to its import job first; the tariff prices the job.'); return; }
    const hblCount = hbls.filter(h => h.shipmentId === job.id && !(h as any).deletedAt).length;
    const ctx = priceContextOfJob(job, hblCount, getSystemDateISO(), { direction: 'Import' });
    const lines = fillableLines(priceLinesFor(ctx, { tariffRates, customerRates, chargeMaster, srrs: srrs as any[], shipments: shipments.filter(j => j.id !== job.id) as any[], quotes: salesQuotations as any[], templates: quoteLaneTemplates as any[], today: getSystemDateISO() })).filter(l => !l.isCost);
    const rateFor = makeRateFor(invoices as any[], exchangeRates as any[]);
    const have = new Set(editCharges.map(r => r.description.trim().toUpperCase()).filter(Boolean));
    const add = lines.filter(l => !have.has(String(l.name || l.chargeCode).trim().toUpperCase()) && !have.has(l.chargeCode.toUpperCase()));
    if (!add.length) { showToast('info', lines.length ? 'Nothing to add' : 'No tariff price for this job', lines.length ? 'Every priced charge is already on the notice.' : 'Add import rows in Commercial > Tariff for this lane, or type the charges.'); return; }
    const before = editCharges;
    const roeOf = (cur: string) => (cur === 'INR' ? 1 : (cur === 'USD' && Number((job as any).roe) > 0 ? Number((job as any).roe) : rateFor(cur)));
    const rows: ChargeDraft[] = add.map(l => ({
      description: l.name || l.chargeCode, currency: l.currency, rate: String(l.minApplied ? l.amount : l.rate), quantity: String(l.minApplied ? 1 : l.quantity),
      roe: String(roeOf(l.currency) || ''), gstRate: String(l.gstRate),
    }));
    setEditCharges([...before.filter(r => r.description.trim() || r.rate !== ''), ...rows]);
    setNoticeFill({ text: fillText(ctx, add), undo: () => { setEditCharges(before); setNoticeFill(null); } });
  };

  const chargeDraftLines = editCharges.map(r => buildNoticeChargeLine({ ...r, rate: r.rate === '' ? 0 : r.rate }));
  const chargeDraftTotals = sumNoticeCharges(cleanNoticeCharges(editCharges).map(l => l));
  const setChargeField = (i: number, field: keyof ChargeDraft, value: string) =>
    setEditCharges(prev => prev.map((r, idx) => (idx === i ? { ...r, [field]: value } : r)));

  const handleSaveNoticeEdits = () => {
    if (!editingNotice) return;
    const lines = cleanNoticeCharges(editCharges);
    const totals = sumNoticeCharges(lines);
    const upiId = getPrimaryBankAccount(firmDetails)?.upiId;
    const patch: Partial<ArrivalNoticeRecord> = {
      // Fix 11 E3: the free days win only when the person typed them; the expiry is worked out, never stored
      grantedFreeDays: editFreeDays,
      freeDaysTyped: editFreeDaysTyped,
      freeDaysExpiryDate: '',
      cfsName: editCfs,
      notifyPartyName: editNotifyParty.trim() || 'SAME AS CONSIGNEE',
      charges: lines,
      chargesEdited: true,
      totalPayableINR: totals.total,
      // the payment link follows the grand total; a company without a UPI ID has none
      upiPaymentLink: upiId && totals.total > 0 ? buildUpiLink(upiId, firmDetails.tradeName || firmDetails.legalName, { amount: totals.total, note: editingNotice.hblNumber }) : '',
    };
    updateArrivalNotice(editingNotice.id, patch);
    const before = (editingNotice.charges || []).reduce((a, c) => a + (Number(c.totalINR) || 0), 0);
    if (JSON.stringify(editingNotice.charges || []) !== JSON.stringify(lines)) {
      addAuditLog('Edited Arrival Notice Charges', 'Arrival Notice', editingNotice.hblNumber, `${lines.length} charge line(s), grand total ${formatINR(totals.total)} (was ${formatINR(before)})`);
    }
    if (selectedNotice?.id === editingNotice.id) {
      setSelectedNotice({ ...editingNotice, ...patch } as ArrivalNoticeRecord);
    }
    setEditingNotice(null);
    showToast('success', 'Arrival Notice Updated', `Saved free-day expiry, notify and charges for ${editingNotice.hblNumber}.`);
  };

  const openDispatchModal = (notice: ArrivalNoticeRecord, channel: 'Email' | 'WhatsApp') => {
    setDispatchTarget({ notice, channel });
    // The consignee's own email / phone (notice or Party Master). Never a prefilled outside address.
    setDispatchRecipient(noticeRecipient(channel, notice, parties as any[]));
  };

  const handleConfirmDispatch = () => {
    if (!dispatchTarget || !dispatchRecipient.trim()) return;
    // Fix 10 D11 / R-f: the app sends nothing. Open the user's mail app (mailto) or WhatsApp (wa.me); they send it.
    // Fix 11 E3: the notice as shown (live ETA, free time from the D&D clock), not the stored copy
    const n = enrichArrivalNotice(dispatchTarget.notice as any, { shipments: shipments as any[], hbls: hbls as any[], mbls: (mbls || []) as any[], chargeMaster: (chargeMaster || []) as any[], ddTariffs, managedContainers: (managedContainers || []) as any[], sailings: (sailings || []) as any[], rateFor: makeRateFor(invoices as any[], exchangeRates as any[]) }) as ArrivalNoticeRecord;
    const subject = `Import Arrival Notice — B/L ${n.hblNumber} (${n.vesselName}/${n.voyageNo})`;
    const body = `Dear ${n.consigneeName},\n\nThis is the arrival notice for B/L ${n.hblNumber}.\nVessel / Voyage: ${n.vesselName} ${n.voyageNo}\nETA: ${formatDateStandard(n.eta)}\nPOD / CFS: ${n.podName} / ${n.cfsName}\nPayable for DO: ${formatINRFull(Number(n.totalPayableINR || 0))}\nFree days expire: ${n.freeDaysExpiryDate ? formatDateStandard(n.freeDaysExpiryDate) : 'from arrival date'}\n\nThe arrival notice is attached. Please arrange clearance and collection.\n\nRegards,\n${firmDetails?.tradeName || firmDetails?.legalName || ''}`;
    if (dispatchTarget.channel === 'Email') {
      window.open(mailtoLink({ to: dispatchRecipient.trim(), subject, body }), '_blank');
    } else {
      const link = waMeLink(dispatchRecipient.trim(), `${subject}\n\n${body}`);
      if (link) window.open(link, '_blank');
    }
    dispatchArrivalNotice(dispatchTarget.notice.id, dispatchTarget.channel, dispatchRecipient.trim());
    setDispatchTarget(null);
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-[#F4EFE6] flex items-center gap-2">
              <Bell className="w-6 h-6 text-[#E88B2A]" />
              Import Arrival Notices
            </h1>
          </div>
          <p className="text-xs text-[#A8A299] mt-0.5">
            Make the notice from the IGM, check it, print it and send it by email or WhatsApp.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setDraftClauses([...arrivalNoticeClauses]);
              setIsClauseModalOpen(true);
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1e3252] border border-[#26395A] text-[#F4EFE6] font-semibold"
          >
            <Edit3 className="w-3.5 h-3.5 text-[#E88B2A]" />
            <span>Customize Legal Clauses</span>
          </button>

          <button
            type="button"
            onClick={handleBulkGenerateFromIgm}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold shadow-sm"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Bulk Generate from IGM ({pendingFromIgmCount})</span>
          </button>
        </div>
      </div>

      {/* KPI Strip + ETA 72h Alert Banner */}
      {urgent72hCount > 0 && (
        <div className="bg-amber-950/35 border border-amber-700/70 rounded-xl p-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-amber-200">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
            <div>
              <strong className="text-xs uppercase tracking-wider">ETA -72h Pre-Arrival Trigger Active:</strong>{' '}
              <span>{urgent72hCount} inbound Arrival Notice(s) still in DRAFT within 72 hours of vessel ETA. Send the arrival notice to the consignee.</span>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3">
          <span className="text-[10px] font-bold uppercase text-[#A8A299]">Total Notices</span>
          <p className="text-2xl font-black font-mono text-[#F4EFE6] mt-1">{arrivalNotices.length}</p>
        </div>
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3">
          <span className="text-[10px] font-bold uppercase text-amber-400">Draft / Pending Send</span>
          <p className="text-2xl font-black font-mono text-amber-400 mt-1">
            {arrivalNotices.filter(a => a.status === 'DRAFT').length}
          </p>
        </div>
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3">
          <span className="text-[10px] font-bold uppercase text-sky-400">Sent to Importer</span>
          <p className="text-2xl font-black font-mono text-sky-400 mt-1">
            {arrivalNotices.filter(a => a.status === 'SENT').length}
          </p>
        </div>
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3">
          {/* Fix 9 D25: two counts: acknowledged notices, and notices whose job invoices are fully paid */}
          <span className="text-[10px] font-bold uppercase text-emerald-400">Acknowledged / Paid</span>
          <p className="text-2xl font-black font-mono text-emerald-400 mt-1" data-an-ack-paid>
            <span data-an-ack-count>{arrivalNotices.filter(a => a.status === 'ACKNOWLEDGED').length}</span>
            <span className="text-[#6E6A64] mx-1">/</span>
            <span data-an-paid-count>{arrivalNotices.filter(a => noticeIsPaid(a as any, shipments as any[], hbls as any[], invoices as any[], inv => invoiceMoney(inv, invoices as any[]))).length}</span>
          </p>
          <span className="text-[10px] text-[#A8A299]">acknowledged · invoices paid</span>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['ALL', 'DRAFT', 'SENT', 'ACKNOWLEDGED'] as const).map(st => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-lg font-bold text-[11px] transition-colors ${
                statusFilter === st
                  ? 'bg-[#E88B2A] text-[#0A1628]'
                  : 'bg-[#16263F] text-[#A8A299] hover:text-[#F4EFE6]'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#A8A299]" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search B/L, Consignee, Vessel, Container..."
            className="w-full sm:w-72 pl-9 pr-3 py-1.5 rounded-lg bg-[#16263F] border border-[#26395A] text-[#F4EFE6] placeholder-[#6E6A64] focus:outline-none focus:border-[#E88B2A]"
          />
        </div>
      </div>

      {/* Notices Table */}
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0A1628] text-[#A8A299] border-b border-[#1C2D4A] font-semibold text-[11px]">
              <tr>
                <th className="p-3">B/L No &amp; Date</th>
                <th className="p-3">Consignee &amp; Notify</th>
                <th className="p-3">Vessel / Voy &amp; Route</th>
                <th className="p-3">Containers &amp; Free Time</th>
                <th className="p-3 text-right">DO Payable (INR)</th>
                <th className="p-3 text-center">Status and sending</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1C2D4A] text-[#F4EFE6]">
              {filteredNotices.map(an => {
                const liveIgm = findIgmForNotice(igmRecords, an);
                const resolvedIgmNo = liveIgm?.lineIgmNumber || an.lineIgmNumber;
                const etaFlag = getEtaAlertStatus(findNoticeJob(an, shipments, hbls)?.eta || an.eta, an.status) // Fix 11 E3: the job's live ETA first;
                const notifyLabel =
                  !an.notifyPartyName ||
                  an.notifyPartyName.toUpperCase() === 'SAME AS CONSIGNEE' ||
                  an.notifyPartyName.toUpperCase() === an.consigneeName.toUpperCase()
                    ? 'SAME AS CONSIGNEE'
                    : an.notifyPartyName;

                return (
                  <tr key={an.id} className="hover:bg-[#16263F]/50 transition-colors">
                    <td className="p-3 font-mono">
                      <span className="font-bold text-[#E88B2A] block">{an.hblNumber}</span>
                      <span className="text-[10px] text-[#A8A299]">Notice: {formatDateStandard(an.noticeDate)}</span>
                      {resolvedIgmNo && (
                        <span className="text-[10px] text-[#A8A299] block">
                          IGM: {resolvedIgmNo}{(liveIgm?.lineIgmDate || an.lineIgmDate) ? ` (${noticeDate(liveIgm?.lineIgmDate || an.lineIgmDate)})` : ''}
                        </span>
                      )}
                    </td>

                    <td className="p-3 max-w-[230px]">
                      <span className="font-bold text-[#F4EFE6] block truncate">{an.consigneeName}</span>
                      <span className="text-[10px] text-[#A8A299] block truncate">Notify: {notifyLabel}</span>
                    </td>

                    <td className="p-3">
                      <span className="font-mono font-bold text-[#F4EFE6] block">
                        <Ship className="w-3 h-3 inline mr-1 text-sky-400" />
                        {[an.vesselName, an.voyageNo].filter(Boolean).join(' / ') || '—'}
                      </span>
                      <span className="text-[10px] text-[#A8A299] block">
                        {an.polName || '—'} &rarr; {an.podName || '—'}
                      </span>
                      {noticeMissingFields(an).length > 0 && (
                        <span className="text-[10px] text-rose-300 block" title="Open PDF / Print to see where to fix each one">
                          Missing: {noticeMissingFields(an).map(f => f.label).join(', ')}
                        </span>
                      )}
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <span className="text-[10px] font-mono text-sky-400 font-bold">ETA: {noticeDate(an.eta) || '—'}</span>
                        {etaFlag === 'CRITICAL_72H' && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-700 text-[9px] font-bold">
                            ETA &le; 72H
                          </span>
                        )}
                        {etaFlag === 'PASSED' && (() => {
                          const linkedJob = findNoticeJob(an as any, shipments as any[], hbls as any[]) as any; // Fix 11 D9: the HBL record's own job first
                          const hasArrived = Boolean(linkedJob?.actualArrival || linkedJob?.status === 'discharged' || linkedJob?.status === 'destination_cfs' || linkedJob?.status === 'delivered');
                          return (
                            <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${hasArrived ? 'bg-emerald-950 text-emerald-300 border-emerald-700' : 'bg-amber-950 text-amber-300 border-amber-700'}`}>
                              {hasArrived ? 'ARRIVED' : 'ETA PASSED'}
                            </span>
                          );
                        })()}
                      </div>
                    </td>

                    <td className="p-3 font-mono">
                      <span className="font-semibold text-[#F4EFE6] block">
                        {an.containers.map(c => c.containerNumber).join(', ')}
                      </span>
                      <span className="text-[10px] text-amber-300 block">
                        {an.grantedFreeDays > 0 ? `${an.grantedFreeDays} Free Days` : 'Free days not set'}{an.freeDaysExpiryDate ? ` • Exp: ${noticeDate(an.freeDaysExpiryDate)}` : an.grantedFreeDays > 0 ? ` • ${FREE_TIME_FROM_ARRIVAL}` : ''}
                      </span>
                    </td>

                    <td className="p-3 text-right font-mono font-bold text-[#F4EFE6]">
                      {an.totalPayableINR > 0 ? formatINR(an.totalPayableINR) : '—'}
                      {an.charges.length > 0 && <span className="block text-[10px] font-normal text-[#A8A299]">{an.charges.length} charge line{an.charges.length === 1 ? '' : 's'} incl. GST</span>}
                    </td>

                    <td className="p-3 text-center">
                      <span className={`inline-block px-2 py-0.5 rounded text-[9.5px] font-bold uppercase border ${
                        an.status === 'ACKNOWLEDGED'
                          ? 'bg-emerald-950 text-emerald-300 border-emerald-700'
                          : an.status === 'SENT'
                          ? 'bg-sky-950 text-sky-300 border-sky-700'
                          : 'bg-amber-950 text-amber-300 border-amber-700'
                      }`}>
                        {an.status}
                      </span>
                      <span className="text-[10px] text-[#A8A299] block mt-1">
                        {an.dispatchLogs.length > 0
                          ? `Last: ${an.dispatchLogs[0].channel} (${an.dispatchLogs[0].sentAt})`
                          : 'Not sent yet'}
                      </span>
                    </td>

                    <td className="p-3 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedNotice(an)}
                          title="See what was sent"
                          className="px-2 py-1 rounded bg-[#16263F] hover:bg-[#1e3252] border border-[#26395A] text-[#A8A299] hover:text-[#F4EFE6] shrink-0"
                        >
                          <FileText className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(an)}
                          title="Edit Free Days / CFS / Notify / Charges"
                          className="px-2 py-1 rounded bg-[#16263F] hover:bg-[#1e3252] border border-[#26395A] text-[#A8A299] hover:text-[#F4EFE6] shrink-0"
                        >
                          <Edit3 className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openDispatchModal(an, 'WhatsApp')}
                          title="Send via WhatsApp"
                          className="px-2 py-1 rounded bg-emerald-950/70 hover:bg-emerald-900 border border-emerald-800 text-emerald-300 font-semibold flex items-center gap-1 whitespace-nowrap shrink-0"
                        >
                          <MessageSquare className="w-3 h-3" />
                          <span>WA</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openDispatchModal(an, 'Email')}
                          title="Send via Email"
                          className="px-2 py-1 rounded bg-sky-950/70 hover:bg-sky-900 border border-sky-800 text-sky-300 font-semibold flex items-center gap-1 whitespace-nowrap shrink-0"
                        >
                          <Mail className="w-3 h-3" />
                          <span>Email</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setActivePrintDoc({ type: 'ARRIVAL_NOTICE', data: an })}
                          title="Preview & Download Official Arrival Notice PDF"
                          className="px-2.5 py-1 rounded bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold flex items-center justify-center gap-1 min-w-[92px] whitespace-nowrap shrink-0"
                        >
                          <Printer className="w-3 h-3" />
                          <span>PDF / Print</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredNotices.length === 0 && (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-[#A8A299]">
                    {arrivalNotices.length === 0 ? <>No arrival notices yet. Press &ldquo;Bulk Generate from IGM&rdquo; to make one for every import HBL on your IGMs.</> : 'No arrival notice matches this search or filter.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Selected Notice Dispatch Log Drawer Card */}
      {selectedNotice && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-[#1C2D4A] pb-2">
            <div>
              <h3 className="font-bold text-sm text-[#F4EFE6]">
                Sent messages &mdash; <span className="font-mono text-[#E88B2A]">{selectedNotice.hblNumber}</span> ({selectedNotice.consigneeName})
              </h3>
              <p className="text-[11px] text-[#A8A299]">
                CFS: {selectedNotice.cfsName} &bull; Free Time: {selectedNotice.grantedFreeDays} Days (Exp: {noticeDate(selectedNotice.freeDaysExpiryDate) || (selectedNotice.grantedFreeDays > 0 ? FREE_TIME_FROM_ARRIVAL : '—')})
              </p>
            </div>
            <div className="flex items-center gap-2">
              {canMarkAcknowledged(selectedNotice.status) && (
                <button
                  type="button"
                  onClick={() => {
                    updateArrivalNotice(selectedNotice.id, { status: 'ACKNOWLEDGED' });
                    setSelectedNotice({ ...selectedNotice, status: 'ACKNOWLEDGED' });
                    showToast('success', 'Marked Acknowledged', `${selectedNotice.hblNumber} acknowledged by consignee/CHA.`);
                  }}
                  className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] flex items-center gap-1"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Mark Acknowledged</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedNotice(null)}
                className="px-2.5 py-1 rounded-lg bg-[#16263F] text-[#A8A299] hover:text-[#F4EFE6]"
              >
                Close
              </button>
            </div>
          </div>

          {selectedNotice.dispatchLogs.length === 0 ? (
            <p className="text-[#A8A299] italic">No Email or WhatsApp transmissions logged yet.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {selectedNotice.dispatchLogs.map(log => (
                <div key={log.id} className="bg-[#16263F] border border-[#26395A] rounded-lg p-2.5 flex items-center justify-between">
                  <div>
                    <span className="font-bold text-[#F4EFE6]">{log.channel} &rarr; {log.recipient}</span>
                    <span className="text-[10px] text-[#A8A299] block">Sent by {log.sentBy} &bull; {log.sentAt}</span>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-800 text-[10px] font-bold">
                    {log.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Customize Clauses Modal */}
      <Modal
        isOpen={isClauseModalOpen}
        onClose={() => setIsClauseModalOpen(false)}
        title="Customize Import Arrival Notice Legal Clauses"
        maxWidth="2xl"
      >
        <div className="space-y-3 text-xs">
          <p className="text-[#A8A299]">
            These 4 statutory notice paragraphs print in Block 7 of every Import Arrival Notice. Use <code className="text-[#E88B2A]">{'{TENANT_LEGAL_NAME}'}</code> to dynamically insert your company&rsquo;s registered legal name.
          </p>

          {draftClauses.map((clause, idx) => (
            <div key={idx} className="space-y-1">
              <label className="font-bold text-[#F4EFE6] block">Clause {idx + 1}</label>
              <textarea
                rows={3}
                value={clause}
                onChange={e => {
                  const next = [...draftClauses];
                  next[idx] = e.target.value;
                  setDraftClauses(next);
                }}
                className="w-full rounded-lg bg-[#16263F] border border-[#26395A] p-2.5 text-xs text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A]"
              />
            </div>
          ))}

          <div className="flex justify-between items-center pt-2">
            <button
              type="button"
              onClick={() => setDraftClauses([...DEFAULT_ARRIVAL_NOTICE_CLAUSES])}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#16263F] text-[#A8A299] hover:text-[#F4EFE6] font-semibold"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Standard Defaults</span>
            </button>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setIsClauseModalOpen(false)}
                className="px-3.5 py-1.5 rounded-lg bg-[#16263F] text-[#A8A299] font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  updateArrivalNoticeClauses(draftClauses);
                  setIsClauseModalOpen(false);
                }}
                className="px-4 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold"
              >
                Save Clauses
              </button>
            </div>
          </div>
        </div>
      </Modal>

      {/* Edit Notice Modal */}
      <Modal
        isOpen={Boolean(editingNotice)}
        onClose={() => setEditingNotice(null)}
        title={`Edit Notice Terms & Charges — ${editingNotice?.hblNumber || ''}`}
        maxWidth="4xl"
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="font-bold text-[#A8A299] block mb-1">Notify Party (leave blank or SAME AS CONSIGNEE)</label>
            <input
              type="text"
              value={editNotifyParty}
              onChange={e => setEditNotifyParty(e.target.value)}
              className="w-full rounded-lg bg-[#16263F] border border-[#26395A] px-3 py-2 text-[#F4EFE6]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-bold text-[#A8A299] block mb-1">Granted Free Days</label>
              <input
                type="number"
                min={0}
                value={editFreeDays}
                onChange={e => {
                  const days = Math.max(0, Number(e.target.value) || 0);
                  setEditFreeDays(days);
                  setEditFreeDaysTyped(days > 0);
                  // Fix 9 D6 / Fix 11 E3: the expiry follows the real arrival + free days on the same D&D clock (never the ETA)
                  const ft = editingNotice ? noticeFreeTime({ ...editingNotice, grantedFreeDays: days, freeDaysTyped: days > 0 } as any, noticeJobOf(editingNotice), noticeClockCtx) : null;
                  setEditFreeExpiry(ft?.expiry || '');
                }}
                className="w-full rounded-lg bg-[#16263F] border border-[#26395A] px-3 py-2 text-[#F4EFE6] font-mono"
              />
            </div>
            <div>
              <label className="font-bold text-[#A8A299] block mb-1">Free-Day Expiry Date</label>
              <div className="w-full rounded-lg bg-[#16263F]/60 border border-[#26395A] px-3 py-2 text-[#F4EFE6] font-mono" data-notice-expiry>
                {editFreeExpiry ? noticeDate(editFreeExpiry) : editFreeDays > 0 ? FREE_TIME_FROM_ARRIVAL : '—'}
              </div>
              <span className="text-[10px] text-[#A8A299] block mt-0.5">Arrival / discharge date + free days</span>
            </div>
          </div>
          <div>
            <label className="font-bold text-[#A8A299] block mb-1">Designated CFS / Terminal</label>
            <input
              type="text"
              value={editCfs}
              onChange={e => setEditCfs(e.target.value)}
              className="w-full rounded-lg bg-[#16263F] border border-[#26395A] px-3 py-2 text-[#F4EFE6]"
            />
          </div>

          {/* C1: Charges block. Prefilled from the import job's charges when it has them; add, edit or remove rows. */}
          <div data-notice-charges className="space-y-2 pt-1">
            <div className="flex items-center justify-between">
              <label className="font-bold text-[#A8A299]">Charges payable at destination</label>
              <span className="flex-1" />
              <button
                type="button"
                data-fill-from-tariff
                onClick={fillNoticeFromTariff}
                className="mr-2 px-2.5 py-1 rounded-lg bg-[#E88B2A] text-[#0A1628] font-bold"
              >
                Fill from tariff
              </button>
              <button
                type="button"
                onClick={() => setEditCharges(prev => [...prev, { description: '', currency: 'INR', rate: '', quantity: '1', roe: '1', gstRate: '18' }])}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#16263F] hover:bg-[#1e3252] border border-[#26395A] text-[#F4EFE6] font-semibold"
              >
                <Plus className="w-3 h-3" /> <span>Add charge</span>
              </button>
            </div>
            {noticeFill && <FilledNote text={noticeFill.text} onUndo={noticeFill.undo} onClose={() => setNoticeFill(null)} />}
            {editCharges.length === 0 ? (
              <p className="text-[#A8A299]">No charges yet. Tap Fill from tariff, or add a row for THC-D, DO fee, cleaning, documentation and so on.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[11px]">
                  <thead className="text-[#A8A299] uppercase text-[10px]">
                    <tr>
                      <th className="py-1 pr-2">Charge head</th>
                      <th className="py-1 pr-2">Currency</th>
                      <th className="py-1 pr-2 text-right">Rate</th>
                      <th className="py-1 pr-2 text-right">Qty</th>
                      <th className="py-1 pr-2 text-right">ROE</th>
                      <th className="py-1 pr-2 text-right">Amount (INR)</th>
                      <th className="py-1 pr-2 text-right">GST %</th>
                      <th className="py-1 pr-2 text-right">GST</th>
                      <th className="py-1 pr-2 text-right">Total</th>
                      <th className="py-1"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1C2D4A]">
                    {editCharges.map((r, i) => (
                      <tr key={i}>
                        <td className="py-1 pr-2"><input type="text" value={r.description} onChange={e => setChargeField(i, 'description', e.target.value)} placeholder="e.g. THC-D" className="w-full min-w-[120px] rounded bg-[#16263F] border border-[#26395A] px-2 py-1 text-[#F4EFE6]" /></td>
                        <td className="py-1 pr-2">
                          <select value={r.currency} onChange={e => setChargeField(i, 'currency', e.target.value)} className="rounded bg-[#16263F] border border-[#26395A] px-1.5 py-1 text-[#F4EFE6]">
                            {['INR', 'USD', 'EUR', 'AED'].map(c => <option key={c} value={c}>{c}</option>)}
                          </select>
                        </td>
                        <td className="py-1 pr-2"><input type="number" min={0} value={r.rate} onFocus={e => e.target.select()} onChange={e => setChargeField(i, 'rate', e.target.value)} className="w-20 rounded bg-[#16263F] border border-[#26395A] px-2 py-1 text-right font-mono text-[#F4EFE6]" /></td>
                        <td className="py-1 pr-2"><input type="number" min={0} value={r.quantity} onFocus={e => e.target.select()} onChange={e => setChargeField(i, 'quantity', e.target.value)} className="w-14 rounded bg-[#16263F] border border-[#26395A] px-2 py-1 text-right font-mono text-[#F4EFE6]" /></td>
                        <td className="py-1 pr-2"><input type="number" min={0} value={r.currency === 'INR' ? '1' : r.roe} disabled={r.currency === 'INR'} onFocus={e => e.target.select()} onChange={e => setChargeField(i, 'roe', e.target.value)} className="w-16 rounded bg-[#16263F] border border-[#26395A] px-2 py-1 text-right font-mono text-[#F4EFE6] disabled:opacity-50" /></td>
                        <td className="py-1 pr-2 text-right font-mono">{formatINR(chargeDraftLines[i].amountINR)}</td>
                        <td className="py-1 pr-2"><input type="number" min={0} max={28} value={r.gstRate} onFocus={e => e.target.select()} onChange={e => setChargeField(i, 'gstRate', e.target.value)} className="w-14 rounded bg-[#16263F] border border-[#26395A] px-2 py-1 text-right font-mono text-[#F4EFE6]" /></td>
                        <td className="py-1 pr-2 text-right font-mono">{formatINR(chargeDraftLines[i].gstAmountINR)}</td>
                        <td className="py-1 pr-2 text-right font-mono font-bold">{formatINR(chargeDraftLines[i].totalINR)}</td>
                        <td className="py-1 text-right"><button type="button" aria-label="Remove charge" onClick={() => setEditCharges(prev => prev.filter((_, idx) => idx !== i))} className="px-2 py-1 rounded bg-rose-950/60 border border-rose-800 text-rose-300 font-bold">×</button></td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="font-mono">
                    <tr><td colSpan={5} className="pt-2 text-right text-[#A8A299]">Sub total</td><td className="pt-2 pr-2 text-right">{formatINR(chargeDraftTotals.amount)}</td><td></td><td className="pt-2 pr-2 text-right">{formatINR(chargeDraftTotals.gst)}</td><td className="pt-2 pr-2 text-right font-bold text-[#E88B2A]">{formatINR(chargeDraftTotals.total)}</td><td></td></tr>
                  </tfoot>
                </table>
                {(editingNotice?.charges || []).some((c: any) => c.gstAssumed) && (
                  <p className="text-[11px] text-amber-300 mt-1.5" data-gst-assumed>
                    {(editingNotice?.charges || []).filter((c: any) => c.gstAssumed).map(c => c.description).join(', ')}: not in your Charge Master, so 18% GST is used here. Add it in Settings &gt; Charge Master; the invoice needs its SAC and GST rate.
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditingNotice(null)}
              className="px-3.5 py-1.5 rounded-lg bg-[#16263F] text-[#A8A299] font-semibold"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveNoticeEdits}
              className="px-4 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold"
            >
              Save Changes
            </button>
          </div>
        </div>
      </Modal>

      {/* Dispatch Email / WhatsApp Modal */}
      <Modal
        isOpen={Boolean(dispatchTarget)}
        onClose={() => setDispatchTarget(null)}
        title={`Send arrival notice by ${dispatchTarget?.channel || ''}`}
        maxWidth="md"
      >
        <div className="space-y-3 text-xs">
          <p className="text-[#A8A299]">
            Arrival notice for <strong className="text-[#F4EFE6] font-mono">{dispatchTarget?.notice.hblNumber}</strong> ({dispatchTarget?.notice.consigneeName}).
          </p>
          <div>
            <label className="font-bold text-[#A8A299] block mb-1">
              Recipient {dispatchTarget?.channel === 'Email' ? 'Email Address' : 'WhatsApp Number'}
            </label>
            <input
              type="text"
              value={dispatchRecipient}
              onChange={e => setDispatchRecipient(e.target.value)}
              className="w-full rounded-lg bg-[#16263F] border border-[#26395A] px-3 py-2 text-[#F4EFE6] font-mono"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDispatchTarget(null)}
              className="px-3.5 py-1.5 rounded-lg bg-[#16263F] text-[#A8A299] font-semibold"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirmDispatch}
              className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1.5"
            >
              <span>Send &amp; Log {dispatchTarget?.channel}</span>
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
