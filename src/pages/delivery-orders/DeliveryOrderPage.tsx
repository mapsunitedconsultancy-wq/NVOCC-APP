import { partyWhatsAppNumber } from '../../lib/waNumber';
import { doExtendProblem } from '../../lib/doExtend';
import React, { useState } from 'react';
import { doDeliveredBeforeArrival } from '../../lib/doForm';
import { can, canEditModule, rolesAllowedText } from '../../utils/rbac';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { useApp } from '../../context/AppContext';
import { DeliveryOrderItem } from '../../types';
import { buildPortPortalCsv, DPD_NOTE } from '../../lib/portPortalExport';
import {
  FileCheck,
  Plus,
  Download,
  Printer,
  Share2,
  Calendar,
  Building2,
  Ship,
  Search,
  Filter,
  AlertTriangle,
  Clock,
  CheckCircle2,
  XCircle,
  Truck,
  ExternalLink,
  ChevronRight,
  Boxes,
  MapPin,
  RefreshCw,
  ShieldAlert,
  Unlock,
  X,
  ArrowLeft,
  Eye,
  Mail
} from 'lucide-react';
import { EmailDraftModal } from '../../components/common/EmailDraftModal';
import { formatINR } from '../../utils/formatters';
import { WhatsAppPreviewModal } from '../../components/common/WhatsAppPreviewModal';
import { addDays, formatDateDMY, formatDateStandard, getSystemDate, getSystemDateISO, parseStandardDate } from '../../utils/systemClock';
import { cleanPackagesText } from '../../lib/packageKind';

interface DeliveryOrderPageProps {
  onOpenNewDo: () => void;
}

export const DeliveryOrderPage: React.FC<DeliveryOrderPageProps> = ({ onOpenNewDo }) => {
  const { deliveryOrders, updateDeliveryOrder, setActivePrintDoc, showToast, addAuditLog, currentUser, users, firmDetails, viewParam, setViewParam, setActiveView, approvalRequests, createApprovalRequest, shipments, managedContainers, ddTariffs, invoices, sailings, parties } = useApp();

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'issued' | 'pending' | 'expired' | 'delivered'>('all');
  const [selectedDoForWa, setSelectedDoForWa] = useState<DeliveryOrderItem | null>(null);
  const [emailDo, setEmailDo] = useState<DeliveryOrderItem | null>(null);
  const [blockedDoModal, setBlockedDoModalState] = useState<DeliveryOrderItem | null>(null);
  const [deliverConfirmId, setDeliverConfirmId] = useState<string | null>(null); // C13: confirm Delivered-before-arrival
  // Fix 9 E17: the Finance / Super Admin waiver needs a typed reason, saved in the audit row
  const [waiverReason, setWaiverReason] = useState('');
  const setBlockedDoModal = (d: DeliveryOrderItem | null) => { setBlockedDoModalState(d); setWaiverReason(''); };

  const sysDate = getSystemDate();
  const todayStart = new Date(sysDate.getFullYear(), sysDate.getMonth(), sysDate.getDate());

  // Helper to check validity expiration dynamically at day granularity
  const isDoExpired = (validTillDate: string) => {
    try {
      const vDate = parseStandardDate(validTillDate);
      return !isNaN(vDate.getTime()) && vDate < todayStart;
    } catch {
      return false;
    }
  };

  const detailDo = viewParam && !viewParam.startsWith('filter:')
    ? deliveryOrders.find(d => d.id === viewParam || d.doNumber === viewParam)
    : null;

  // Filter Delivery Orders
  const filteredOrders = deliveryOrders.filter(d => {
    const term = searchTerm.toLowerCase();
    const matchSearch =
      d.doNumber.toLowerCase().includes(term) ||
      d.blNumber.toLowerCase().includes(term) ||
      d.consigneeName.toLowerCase().includes(term) ||
      d.deliverToParty.toLowerCase().includes(term) ||
      d.cfsName.toLowerCase().includes(term) ||
      d.vesselVoyage.toLowerCase().includes(term) ||
      d.containers.some(c => c.containerNumber.toLowerCase().includes(term));

    const expired = isDoExpired(d.validTillDate);
    const effectiveStatus = expired && d.status !== 'Delivered' ? 'Expired' : d.status;

    const matchStatus =
      statusFilter === 'all' ||
      (statusFilter === 'issued' && effectiveStatus === 'Issued') ||
      (statusFilter === 'pending' && effectiveStatus === 'Pending Charges') ||
      (statusFilter === 'expired' && effectiveStatus === 'Expired') ||
      (statusFilter === 'delivered' && effectiveStatus === 'Delivered');

    return matchSearch && matchStatus;
  });

  // KPI calculations
  const totalOrders = deliveryOrders.length;
  const activeValidCount = deliveryOrders.filter(d => !isDoExpired(d.validTillDate) && d.status === 'Issued').length;
  const pendingChargesCount = deliveryOrders.filter(d => d.status === 'Pending Charges' || !d.paymentCleared).length;
  const totalSecurityDeposit = deliveryOrders.reduce((acc, d) => acc + (d.securityDepositINR || 0), 0);

  const handleOpenDoDocument = (doItem: DeliveryOrderItem) => {
    // Hard Security Gate (A-02): If charges are pending or payment is not cleared, block view/download
    if (doItem.status === 'Pending Charges' || !doItem.paymentCleared) {
      addAuditLog(
        'BLOCKED_DO_ACCESS_ATTEMPT',
        'DELIVERY_ORDERS',
        doItem.doNumber,
        `Blocked attempt to access/print Delivery Order ${doItem.doNumber} due to Pending Charges (Payment not cleared). User: ${currentUser.name}`
      );
      setBlockedDoModal(doItem);
      return;
    }

    setActivePrintDoc({ type: 'DO', data: doItem });
  };

  const handleManagerOverride = (doItem: DeliveryOrderItem) => {
    // B7: DO Release Waiver is a Finance decision; Super Admin may step in only when there is no active Finance user.
    const hasActiveFinanceUser = (users || []).some(u => u.role === 'finance' && u.status === 'active');
    const doApproverCtx = { approverRole: 'finance', hasActiveFinanceUser };
    const isApprover = can(currentUser, 'approval.decide', doApproverCtx);
    const approvedReq = approvalRequests.some(
      r => r.entityType === 'DO_RELEASE_UNPAID' && (r.entityId === doItem.doNumber || r.entityId === doItem.id) && r.status === 'Approved'
    );
    if (!isApprover && !approvedReq) {
      const pending = approvalRequests.some(
        r => r.entityType === 'DO_RELEASE_UNPAID' && (r.entityId === doItem.doNumber || r.entityId === doItem.id) && r.status === 'Pending'
      );
      if (!pending) {
        createApprovalRequest({
          ruleId: 'rule-03',
          ruleTitle: 'DO Release with Unpaid Invoice',
          entityType: 'DO_RELEASE_UNPAID',
          entityId: doItem.doNumber,
          entityReference: `DO ${doItem.doNumber} (${doItem.consigneeName})`,
          requestedBy: `${currentUser.name} (${currentUser.role})`,
          requiredRole: 'finance',
          amountOrPercent: doItem.securityDepositINR || 0,
          reason: waiverReason.trim() || `Requested DO override for ${doItem.blNumber} with unpaid charges.`,
        });
      }
      showToast('error', 'Approval Required (DO Unpaid)', `DO ${doItem.doNumber} release blocked until ${rolesAllowedText('approval.decide', doApproverCtx)} approves.`);
      return;
    }
    const reason = waiverReason.trim();
    if (!approvedReq && !reason) {
      showToast('error', 'Reason needed', 'Type the reason for releasing this DO without payment clearance.');
      return;
    }
    const released = updateDeliveryOrder(
      doItem.id,
      { status: 'Issued', paymentCleared: true },
      { approvedByRequest: approvedReq }
    );
    if (!released) return;
    addAuditLog(
      'MANAGER_CREDIT_OVERRIDE_DO',
      'DELIVERY_ORDERS',
      doItem.doNumber,
      `DO Release Waiver used by ${currentUser.name} (${currentUser.role}). Delivery Order released without payment clearance.${reason ? ` Reason: ${reason}` : approvedReq ? ' Approved request on file.' : ''}`
    );
    showToast('success', 'Credit Override Approved', `Delivery Order ${doItem.doNumber} released under Manager Credit Override.`);
    setBlockedDoModal(null);
    setActivePrintDoc({ type: 'DO', data: { ...doItem, status: 'Issued', paymentCleared: true } });
  };

  // Fix 11 E4: extending needs do.extend and no unbilled D&D on the DO's boxes (same clock as Container Control)
  const extendProblemOf = (d: DeliveryOrderItem | null | undefined) =>
    doExtendProblem(d as any, { user: currentUser as any, shipments: shipments as any[], managedContainers: managedContainers as any[], ddTariffs, invoices: invoices as any[], sailings: sailings as any[] });
  const handleExtendValidity = (doId: string) => {
    const existing = deliveryOrders.find(d => d.id === doId);
    const problem = extendProblemOf(existing);
    if (problem) { showToast('error', 'Cannot extend the DO', problem); return; }
    const baseDate = existing?.validTillDate ? parseStandardDate(existing.validTillDate) : getSystemDate();
    const effectiveBase = isNaN(baseDate.getTime()) || baseDate < getSystemDate() ? getSystemDate() : baseDate;
    const extendedDate = addDays(effectiveBase, 7);
    const formattedDMY = formatDateDMY(extendedDate);
    updateDeliveryOrder(doId, {
      validTillDate: formattedDMY,
      containers: existing?.containers?.map(c => ({ ...c, doValidTill: formattedDMY })),
      // Fix 11 E4: an expired DO is valid again; a DO waiting for charges stays waiting (extending never releases it)
      ...(existing?.status === 'Expired' ? { status: 'Issued' as const } : {}),
    });
    addAuditLog('DO_VALIDITY_EXTENDED', 'DELIVERY_ORDERS', existing?.doNumber || doId, `Validity extended by 7 days to ${formatDateStandard(extendedDate)} by ${currentUser.name}.`);
    showToast('success', 'DO Validity Extended', `Extended validity by 7 days to ${formatDateStandard(extendedDate)}.`);
  };

  const doMarkDelivered = (doId: string) => {
    const ok = updateDeliveryOrder(doId, { status: 'Delivered' });
    if (!ok) return;
    showToast('success', 'Cargo Delivered', 'The job is now marked Delivered.');
  };

  const handleMarkDelivered = (doId: string) => {
    const doRec = deliveryOrders.find(d => d.id === doId);
    // C13: a DO marked Delivered before the vessel's actual arrival asks the user to confirm first (never blocks).
    if (doDeliveredBeforeArrival(doRec, shipments as any[], managedContainers as any[])) {
      setDeliverConfirmId(doId);
      return;
    }
    doMarkDelivered(doId);
  };

  const exportRegisterCsv = () => {
    const headers = 'DO Number,DO Date,BL Number,Vessel Voyage,Arrival Date,POL,POD,Destuffing,CFS,Consignee,Deliver To,Containers,Gross Wt,Status,Valid Till,Security Deposit (INR)\n';
    const rows = filteredOrders.map(d =>
      `"${d.doNumber}","${formatDateStandard(d.doDate)}","${d.blNumber}","${d.vesselVoyage.replace(/"/g, '""')}","${formatDateStandard(d.arrivalDate)}","${d.loadPort}","${d.dischargePort}","${d.destuffingType}","${d.cfsName.replace(/"/g, '""')}","${d.consigneeName.replace(/"/g, '""')}","${d.deliverToParty.replace(/"/g, '""')}","${d.containers.map(c => c.containerNumber).join('; ')}","${d.totalGrossWt}","${d.status}","${formatDateStandard(d.validTillDate)}","${d.securityDepositINR}"`
    ).join('\n');

    const blob = new Blob([headers + rows], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Delivery_Orders_Register_${getSystemDateISO()}.csv`;
    a.click();
    showToast('success', 'DO Register Exported', 'Delivery orders register exported as CSV.');
  };

  // D15: port / e-DO export — a CSV for the port community / EXIM portal (one row per container). No API (R-f).
  const exportPortPortal = (dos: DeliveryOrderItem[], label: string) => {
    if (!dos || dos.length === 0) { showToast('error', 'Nothing to export', 'No delivery orders match this view.'); return; }
    const blob = new Blob([buildPortPortalCsv(dos)], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Port_Portal_${label.replace(/[^A-Za-z0-9_-]/g, '_')}_${getSystemDateISO()}.csv`;
    a.click();
    addAuditLog('Exported for port portal', 'Delivery Orders', label, `${currentUser.name} exported ${dos.length} delivery order(s) for the port portal.`);
    showToast('success', 'Port Portal File Ready', `${dos.length} delivery order(s) exported. Upload it on the port community / EXIM portal.`);
  };

  if (viewParam && !viewParam.startsWith('filter:')) {
    if (!detailDo) {
      return (
        <div className="p-8 text-center text-xs bg-[#0F1D33] border border-[#26395A] rounded-xl">
          <p className="text-rose-400 font-semibold">Delivery Order not found: {viewParam}</p>
          <button
            onClick={() => setViewParam(undefined)}
            className="mt-3 px-4 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] border border-[#26395A] font-semibold"
          >
            Back to Delivery Orders
          </button>
        </div>
      );
    }

    const detailEffectiveStatus = isDoExpired(detailDo.validTillDate) && detailDo.status !== 'Delivered'
      ? 'Expired'
      : detailDo.status;

    return (
      <div className="space-y-4 text-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
          <div>
            <button
              onClick={() => setViewParam(undefined)}
              className="flex items-center gap-1.5 text-xs text-[#A8A299] hover:text-[#F4EFE6] transition-colors mb-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to Delivery Orders
            </button>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl sm:text-2xl font-bold font-mono tracking-tight text-[#E88B2A]">
                {detailDo.doNumber}
              </h1>
              <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                detailEffectiveStatus === 'Issued'
                  ? 'bg-emerald-950 text-emerald-300 border-emerald-800'
                  : detailEffectiveStatus === 'Pending Charges'
                  ? 'bg-amber-950 text-amber-300 border-amber-800'
                  : detailEffectiveStatus === 'Delivered'
                  ? 'bg-teal-950 text-teal-300 border-teal-800'
                  : 'bg-rose-950 text-rose-300 border-rose-800'
              }`}>
                {detailEffectiveStatus}
              </span>
              <span className="text-xs font-mono text-[#A8A299]">
                Valid Till: <strong className="text-emerald-400">{formatDateStandard(detailDo.validTillDate) || detailDo.validTillDate}</strong>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {detailDo.shipmentId && (
              <button
                onClick={() => {
                  setViewParam(detailDo.shipmentId);
                  setActiveView('shipments');
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-sky-300 border border-[#26395A] font-semibold"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open Shipment ({detailDo.shipmentId})
              </button>
            )}
            {detailDo.status !== 'Delivered' && (
              <button
                onClick={() => handleExtendValidity(detailDo.id)}
                disabled={Boolean(extendProblemOf(detailDo))}
                title={extendProblemOf(detailDo) || 'Extend the DO validity by 7 days'}
                data-do-extend
                className="px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] border border-[#26395A] font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Extend Validity (+7d)
              </button>
            )}
            {detailDo.status === 'Issued' && (
              <button
                onClick={() => handleMarkDelivered(detailDo.id)}
                className="px-3 py-1.5 rounded-lg bg-teal-950 hover:bg-teal-900 text-teal-300 border border-teal-800 font-semibold"
              >
                Mark Delivered
              </button>
            )}
            <button
              onClick={() => setSelectedDoForWa(detailDo)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-950/80 hover:bg-emerald-900 text-emerald-300 border border-emerald-800 font-semibold"
            >
              <Share2 className="w-3.5 h-3.5" />
              WhatsApp
            </button>
            <button
              data-email-do
              onClick={() => setEmailDo(detailDo)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-sky-300 border border-[#26395A] font-semibold"
            >
              <Mail className="w-3.5 h-3.5" />
              Email
            </button>
            <button
              onClick={() => exportPortPortal([detailDo], detailDo.doNumber)}
              data-do-port-export
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-sky-300 border border-[#26395A] font-semibold"
              title="Download a CSV to upload to the port community / EXIM portal"
            >
              <Download className="w-3.5 h-3.5" />
              Export for port portal
            </button>
            <button
              onClick={() => handleOpenDoDocument(detailDo)}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-bold shadow-md ${
                detailDo.status === 'Pending Charges' || !detailDo.paymentCleared
                  ? 'bg-amber-950/80 hover:bg-amber-900 text-amber-300 border border-amber-700'
                  : 'bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628]'
              }`}
            >
              <Download className="w-3.5 h-3.5" />
              View &amp; Download DO PDF
            </button>
          </div>
        </div>

        {/* D15: Direct Port Delivery flag + 48-hour note */}
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 flex flex-wrap items-center justify-between gap-2" data-do-dpd>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#E88B2A]">Direct Port Delivery (DPD)</span>
            <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${detailDo.directPortDelivery ? 'bg-emerald-950 text-emerald-300 border-emerald-800' : 'bg-[#16263F] text-[#A8A299] border-[#26395A]'}`}>
              {detailDo.directPortDelivery ? 'YES' : 'NO'}
            </span>
            {detailDo.directPortDelivery && <span className="text-[10px] text-[#A8A299]">{DPD_NOTE}</span>}
          </div>
          {(() => {
            const canEditDpd = canEditModule(currentUser.role, 'delivery_orders'); // Fix 11 G2 (was a role-name check)
            return (
              <button
                type="button"
                disabled={!canEditDpd}
                title={canEditDpd ? 'Toggle Direct Port Delivery' : 'Only Operations or Super Admin can change this'}
                onClick={() => {
                  const next = !detailDo.directPortDelivery;
                  updateDeliveryOrder(detailDo.id, { directPortDelivery: next });
                  addAuditLog('Set Direct Port Delivery', 'Delivery Orders', detailDo.doNumber, `${currentUser.name} set DPD = ${next ? 'YES' : 'NO'} on ${detailDo.doNumber}.`);
                }}
                className="px-2.5 py-1 rounded bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] border border-[#26395A] font-semibold text-[11px] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {detailDo.directPortDelivery ? 'Turn off DPD' : 'Mark as DPD'}
              </button>
            );
          })()}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#E88B2A] block">Consignee &amp; Bearer</span>
            <p className="font-bold text-sm text-[#F4EFE6]">{detailDo.consigneeName}</p>
            <p className="text-[#A8A299]">{detailDo.consigneeAddress}</p>
            <div className="pt-2 border-t border-[#1C2D4A]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#A8A299] block">Deliver To</span>
              <p className="text-[#F4EFE6] font-semibold">{detailDo.deliverToParty}</p>
            </div>
          </div>

          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2 font-mono">
            <span className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#E88B2A] block">B/L &amp; Vessel Details</span>
            <div className="flex justify-between"><span className="text-[#A8A299] font-sans">HBL / BL No:</span><span className="text-[#F4EFE6] font-bold">{detailDo.blNumber}</span></div>
            <div className="flex justify-between"><span className="text-[#A8A299] font-sans">MBL No:</span><span className="text-[#F4EFE6]">{detailDo.mblNumber}</span></div>
            <div className="flex justify-between"><span className="text-[#A8A299] font-sans">Vessel / Voy:</span><span className="text-[#F4EFE6]">{detailDo.vesselVoyage}</span></div>
            <div className="flex justify-between"><span className="text-[#A8A299] font-sans">Route:</span><span className="text-sky-400">{detailDo.loadPort} → {detailDo.dischargePort}</span></div>
            <div className="flex justify-between"><span className="text-[#A8A299] font-sans">Arrival Date:</span><span className="text-[#F4EFE6]">{formatDateStandard(detailDo.arrivalDate)}</span></div>
          </div>

          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#E88B2A] block">CFS Pickup &amp; Empty Return</span>
            <p className="font-bold text-[#F4EFE6]">{detailDo.cfsName}</p>
            <p className="text-[#A8A299]">{detailDo.cfsAddress}</p>
            <div className="pt-2 border-t border-[#1C2D4A]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#A8A299] block">Empty Return Yard ({detailDo.destuffingType})</span>
              <p className="font-bold text-teal-300">{detailDo.emptyReturnDepot}</p>
              <p className="text-[#A8A299]">{detailDo.emptyReturnAddress}</p>
              <p className="font-mono text-[#E88B2A] mt-1">Deposit Held: {formatINR(detailDo.securityDepositINR)} • {detailDo.paymentCleared ? 'Payment Cleared' : 'Payment Pending'}</p>
            </div>
          </div>
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#1C2D4A]">
            <span className="font-bold text-sm text-[#F4EFE6]">Container Release Schedule ({detailDo.totalContainersSummary})</span>
            <span className="font-mono text-[#A8A299]">{cleanPackagesText(detailDo.packageCount)} • Gross Wt: <strong className="text-[#F4EFE6]">{detailDo.totalGrossWt}</strong></span>
          </div>
          <div className="border border-[#26395A] rounded-lg overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-[#16263F] text-[#A8A299] border-b border-[#26395A]">
                <tr>
                  <th className="p-2.5">Container Number</th>
                  <th className="p-2.5">Size / Type</th>
                  <th className="p-2.5">Seal Number</th>
                  <th className="p-2.5">DO Valid Till</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C2D4A] font-mono">
                {detailDo.containers.map((c, idx) => (
                  <tr key={idx} className="hover:bg-[#16263F]/40">
                    <td className="p-2.5 font-bold text-[#E88B2A]">{c.containerNumber}</td>
                    <td className="p-2.5 text-[#F4EFE6]">{c.sizeType}</td>
                    <td className="p-2.5 text-[#A8A299]">{c.sealNumber}</td>
                    <td className="p-2.5 text-emerald-400">{formatDateStandard(c.doValidTill || detailDo.validTillDate) || c.doValidTill || detailDo.validTillDate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="p-3 rounded-lg bg-[#16263F] border border-[#26395A]">
            <span className="text-[10px] font-bold uppercase text-[#A8A299] block">Cargo Description (HS {detailDo.hsCode || '—'})</span>
            <p className="text-[#F4EFE6] mt-0.5">{detailDo.cargoDescription}</p>
          </div>
        </div>

        {selectedDoForWa && (
          <WhatsAppPreviewModal
            isOpen={!!selectedDoForWa}
            onClose={() => setSelectedDoForWa(null)}
            recipientName={selectedDoForWa.consigneeName}
            phoneNumber={partyWhatsAppNumber(parties as any[], selectedDoForWa.consigneeName)}
            shipmentId={selectedDoForWa.shipmentId}
            docTitle={`Delivery Order ${selectedDoForWa.doNumber}`}
            defaultMessage={`Dear ${selectedDoForWa.consigneeName},\n\nOfficial Delivery Order (DO) *${selectedDoForWa.doNumber}* has been issued for your import consignment.\n\n📄 *B/L No:* ${selectedDoForWa.blNumber}\n🚢 *Vessel/Voyage:* ${selectedDoForWa.vesselVoyage}\n📍 *Discharge Port:* ${selectedDoForWa.dischargePort}\n🏢 *Destination CFS:* ${selectedDoForWa.cfsName}\n📦 *Containers:* ${selectedDoForWa.containers.map(c => c.containerNumber).join(', ')}\n⏳ *DO Valid Till:* ${formatDateStandard(selectedDoForWa.validTillDate) || selectedDoForWa.validTillDate}\n\nEmpty containers must be returned to *${selectedDoForWa.emptyReturnDepot}* within DO validity.\n\nWarm regards,\n*${firmDetails?.legalName || firmDetails?.tradeName || ''}*`}
          />
        )}

        {blockedDoModal && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-[#0F1D33] border border-rose-800/80 rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4">
              <div className="flex items-start gap-3">
                <div className="p-3 bg-rose-950/80 rounded-xl border border-rose-800 text-rose-400 shrink-0">
                  <ShieldAlert className="w-6 h-6" />
                </div>
                <div className="flex-1">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-bold text-[#F4EFE6]">Delivery Order Release Blocked</h3>
                    <button onClick={() => setBlockedDoModal(null)} className="text-[#A8A299] hover:text-[#F4EFE6]">
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                  <p className="text-xs text-rose-300 font-mono mt-0.5">
                    DO #{blockedDoModal.doNumber} • Consignee: {blockedDoModal.consigneeName}
                  </p>
                </div>
              </div>
              <div className="space-y-1" data-do-waiver-reason>
                <label className="text-[10px] font-bold uppercase tracking-wider text-[#A8A299] block">Reason for the waiver (saved in the audit log)</label>
                <textarea
                  value={waiverReason}
                  onChange={e => setWaiverReason(e.target.value)}
                  rows={2}
                  placeholder="e.g. Payment confirmed by phone, UTR to follow"
                  className="w-full bg-[#0A1628] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-xs text-[#F4EFE6]"
                />
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-[#1C2D4A]">
                <button
                  onClick={() => setBlockedDoModal(null)}
                  className="px-4 py-2 rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] text-xs font-semibold border border-[#26395A]"
                >
                  Close
                </button>
                <button
                  onClick={() => handleManagerOverride(blockedDoModal)}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-[#0A1628] text-xs font-bold transition-all shadow-md"
                >
                  <Unlock className="w-4 h-4" />
                  <span>Owner Credit Override</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#0F1D33] border border-[#26395A] rounded-2xl p-4 sm:p-5 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-xl bg-[#E88B2A]/20 text-[#E88B2A]">
              <FileCheck className="w-5 h-5" />
            </span>
            <div>
              <h1 className="text-xl font-display font-black text-[#F4EFE6] tracking-tight">
                Delivery Order (DO) Issuance
              </h1>
              <p className="text-xs text-[#A8A299]">
                {(() => {
                  const branch = (firmDetails as any)?.branch || (firmDetails as any)?.city || '';
                  const port = (firmDetails as any)?.primaryPort || (firmDetails as any)?.polName || '';
                  const bits = [branch, port].filter(Boolean).join(' • ');
                  return bits ? `${bits} • CFS Release & Empty Container Return Clearance` : 'CFS Release & Empty Container Return Clearance';
                })()}
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            onClick={exportRegisterCsv}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#16263F] hover:bg-[#1D3251] text-xs font-semibold text-[#F4EFE6] border border-[#26395A] transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-[#A8A299]" />
            <span>Export Register</span>
          </button>

          {/* D15: export the current (optionally vessel-filtered) import list for the port community / EXIM portal */}
          <button
            onClick={() => exportPortPortal(filteredOrders, 'list')}
            data-do-port-export-list
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#16263F] hover:bg-[#1D3251] text-xs font-semibold text-sky-300 border border-[#26395A] transition-colors"
            title="Download a CSV of this list to upload to the port community / EXIM portal"
          >
            <Download className="w-3.5 h-3.5 text-sky-300" />
            <span>Export for port portal</span>
          </button>

          <button
            onClick={onOpenNewDo}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#E88B2A] hover:bg-[#d47b1c] text-xs font-bold text-[#0A1628] shadow-md shadow-[#E88B2A]/20 transition-all hover:scale-[1.02]"
          >
            <Plus className="w-4 h-4" />
            <span>+ Issue Delivery Order</span>
          </button>
        </div>
      </div>

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Total DOs Issued</span>
            <span className="p-1.5 rounded-lg bg-sky-950/60 text-sky-400">
              <FileCheck className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-[#F4EFE6] font-mono">{totalOrders}</span>
          <span className="text-[11px] text-[#A8A299] block mt-1">{(() => {
            const port = (firmDetails as any)?.primaryPort || (firmDetails as any)?.polName || '';
            return port ? `${port} import corridor` : 'Import corridor';
          })()}</span>
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Active & Valid</span>
            <span className="p-1.5 rounded-lg bg-emerald-950/60 text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-emerald-400 font-mono">{activeValidCount}</span>
          <span className="text-[11px] text-[#A8A299] block mt-1">Cleared for CFS gate-out</span>
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Pending Payment / D&D</span>
            <span className="p-1.5 rounded-lg bg-amber-950/60 text-[#E88B2A]">
              <Clock className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-[#E88B2A] font-mono">{pendingChargesCount}</span>
          <span className="text-[11px] text-[#A8A299] block mt-1">THC / security deposit due</span>
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Security Deposit Held</span>
            <span className="p-1.5 rounded-lg bg-teal-950/60 text-teal-400">
              <Building2 className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-teal-400 font-mono">
            {formatINR(totalSecurityDeposit)}
          </span>
          <span className="text-[11px] text-[#A8A299] block mt-1">Refundable on empty return</span>
        </div>
      </div>

      {/* Filters & Search Bar */}
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        {/* Status Filter Chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all', label: 'All Orders' },
            { id: 'issued', label: 'Issued (Valid)' },
            { id: 'pending', label: 'Pending Charges' },
            { id: 'delivered', label: 'Delivered' },
            { id: 'expired', label: 'Expired' }
          ].map(f => (
            <button
              key={f.id}
              onClick={() => setStatusFilter(f.id as any)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                statusFilter === f.id
                  ? 'bg-[#E88B2A] text-[#0A1628]'
                  : 'bg-[#16263F] text-[#A8A299] hover:text-[#F4EFE6] border border-[#26395A]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* Search Input */}
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-[#A8A299] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            placeholder="Search DO#, BL#, Consignee, Container..."
            className="w-full bg-[#16263F] border border-[#26395A] rounded-lg pl-9 pr-3 py-1.5 text-xs text-[#F4EFE6] placeholder:text-[#6E6A64] focus:outline-none focus:border-[#E88B2A]"
          />
        </div>
      </div>

      {/* Stacked Full-Width Delivery Orders List (No Horizontal Scroll) */}
      <div className="space-y-3">
        {filteredOrders.length === 0 ? (
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-2xl p-8 text-center text-[#A8A299]">
            <FileCheck className="w-8 h-8 text-[#6E6A64] mx-auto mb-2 opacity-50" />
            <p className="font-semibold text-sm text-[#F4EFE6]">No Delivery Orders Found</p>
            <p className="text-xs text-[#6E6A64] mt-0.5">Click "+ Issue Delivery Order" above to create one.</p>
          </div>
        ) : (
          filteredOrders.map((doItem, idx) => (
            <div
              key={`${doItem.id || doItem.doNumber}-${idx}`}
              onClick={() => setViewParam(doItem.id || doItem.doNumber)}
              className="bg-[#0F1D33] border border-[#26395A] hover:border-[#E88B2A]/60 rounded-xl p-4 shadow-sm transition-colors cursor-pointer"
            >
              {/* Row Top Strip: DO # & Status + Consignee + Uniform Right-Aligned Action Bar */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1 min-w-0">
                  {/* Col A: DO Number, Date & Status */}
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-sm text-[#E88B2A] break-all">
                        {doItem.doNumber}
                      </span>
                      {(() => {
                        const effectiveStatus = isDoExpired(doItem.validTillDate) && doItem.status !== 'Delivered'
                          ? 'Expired'
                          : doItem.status;
                        return (
                          <span
                            className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider shrink-0 ${
                              effectiveStatus === 'Issued'
                                ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                                : effectiveStatus === 'Pending Charges'
                                ? 'bg-amber-950 text-amber-300 border border-amber-800'
                                : effectiveStatus === 'Delivered'
                                ? 'bg-teal-950 text-teal-300 border border-teal-800'
                                : 'bg-rose-950 text-rose-300 border border-rose-800'
                            }`}
                          >
                            {effectiveStatus}
                          </span>
                        );
                      })()}
                    </div>
                    <span className="text-[11px] text-[#A8A299] font-mono block">
                      DO Date: <strong className="text-[#F4EFE6]">{formatDateStandard(doItem.doDate)}</strong>
                    </span>
                  </div>

                  {/* Col B: Consignee & Deliver-To */}
                  <div className="min-w-0">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#A8A299] block">
                      Consignee &amp; Deliver-To
                    </span>
                    <span className="font-bold text-xs text-[#F4EFE6] block break-words mt-0.5">
                      {doItem.consigneeName}
                    </span>
                    <span className="text-[11px] text-[#A8A299] block break-words">
                      Bearer: {doItem.deliverToParty.split(' or bearer')[0]}
                    </span>
                  </div>
                </div>

                {/* Col C: Aligned Action Buttons */}
                <div
                  onClick={e => e.stopPropagation()}
                  className="flex flex-wrap items-center justify-start lg:justify-end gap-2 shrink-0"
                >
                  <button
                    onClick={() => setViewParam(doItem.id || doItem.doNumber)}
                    className="h-8 w-8 flex items-center justify-center rounded-lg bg-[#16263F] hover:bg-[#1E3558] text-[#A8A299] hover:text-[#F4EFE6] border border-[#26395A] transition-colors shrink-0"
                    title="Open Delivery Order Detail View"
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>
                  {doItem.status === 'Issued' && (
                    <button
                      onClick={() => handleMarkDelivered(doItem.id)}
                      className="h-8 px-2.5 flex items-center gap-1 rounded-lg bg-teal-950 hover:bg-teal-900 border border-teal-800 text-teal-300 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0"
                      title="Mark Cargo Delivered to Consignee"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Delivered</span>
                    </button>
                  )}

                  {doItem.status !== 'Delivered' && (
                    <button
                      onClick={() => handleExtendValidity(doItem.id)}
                      disabled={Boolean(extendProblemOf(doItem))}
                      className="h-8 px-2.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] text-[#A8A299] hover:text-[#F4EFE6] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
                      title={extendProblemOf(doItem) || 'Extend DO Validity by 7 Days'}
                    >
                      +7d
                    </button>
                  )}

                  <button
                    onClick={() => setSelectedDoForWa(doItem)}
                    className="h-8 flex items-center justify-center gap-1.5 min-w-[96px] px-2.5 rounded-lg bg-emerald-950/80 hover:bg-emerald-900 border border-emerald-800 text-emerald-300 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                    title="Dispatch Delivery Order via WhatsApp to CHA/Consignee"
                  >
                    <Share2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>WhatsApp</span>
                  </button>

                  <button
                    onClick={() => handleOpenDoDocument(doItem)}
                    className={`h-8 flex items-center justify-center gap-1.5 min-w-[168px] px-3 rounded-lg font-bold text-xs transition-colors shadow-sm whitespace-nowrap shrink-0 ${
                      doItem.status === 'Pending Charges' || !doItem.paymentCleared
                        ? 'bg-amber-950/80 hover:bg-amber-900/90 text-amber-300 border border-amber-700/60'
                        : 'bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628]'
                    }`}
                    title={doItem.status === 'Pending Charges' || !doItem.paymentCleared ? 'Charges Pending - Gate Blocked' : 'View and Download official PDF Delivery Order'}
                  >
                    {doItem.status === 'Pending Charges' || !doItem.paymentCleared ? (
                      <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    ) : (
                      <Download className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>View &amp; Download DO</span>
                  </button>
                </div>
              </div>

              {/* Row Stacked Details Grid (Fits Inside Page Width) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3">
                {/* Block 1: B/L Particulars & Release Mode */}
                <div className="bg-[#16263F]/65 border border-[#1C2D4A] rounded-lg p-2.5 min-w-0">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#A8A299] block">
                    B/L Particulars
                  </span>
                  <span className="font-mono font-bold text-xs text-[#F4EFE6] block mt-1 break-all">
                    {doItem.blNumber}
                  </span>
                  <span className="text-[11px] text-teal-400 font-semibold block">
                    {doItem.destuffingType} • Deposit {formatINR(doItem.securityDepositINR)}
                  </span>
                </div>

                {/* Block 2: Vessel / Voyage & Arrival */}
                <div className="bg-[#16263F]/65 border border-[#1C2D4A] rounded-lg p-2.5 min-w-0">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#A8A299] flex items-center gap-1">
                    <Ship className="w-3 h-3 text-sky-400 shrink-0" />
                    <span>Vessel / Voyage</span>
                  </span>
                  <span className="font-semibold text-xs text-[#F4EFE6] block mt-1 break-words">
                    {doItem.vesselVoyage}
                  </span>
                  <span className="text-[11px] text-[#A8A299] block font-mono">
                    POD: {doItem.dischargePort} • Arr: {formatDateStandard(doItem.arrivalDate)}
                  </span>
                </div>

                {/* Block 3: CFS & Empty Return Yard */}
                <div className="bg-[#16263F]/65 border border-[#1C2D4A] rounded-lg p-2.5 min-w-0">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#A8A299] flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-[#E88B2A] shrink-0" />
                    <span>CFS / Empty Return</span>
                  </span>
                  <span className="font-semibold text-xs text-[#F4EFE6] block mt-1 break-words">
                    {doItem.cfsName.split(',')[0]}
                  </span>
                  <span className="text-[11px] text-[#A8A299] block break-words">
                    Empty to: {doItem.emptyReturnDepot}
                  </span>
                </div>

                {/* Block 4: Containers & Validity */}
                <div className="bg-[#16263F]/65 border border-[#1C2D4A] rounded-lg p-2.5 min-w-0">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#A8A299] flex items-center gap-1">
                    <Boxes className="w-3 h-3 text-emerald-400 shrink-0" />
                    <span>Containers &amp; Validity</span>
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                    {doItem.containers.map((c, cIdx) => (
                      <span key={cIdx} className="inline-flex items-center gap-1 font-mono text-[11px]">
                        <span className="font-bold text-[#F4EFE6]">{c.containerNumber}</span>
                        <span className="px-1 py-0.2 rounded bg-amber-950/60 border border-amber-800 text-[#E88B2A] text-[9px] font-bold">
                          {c.sizeType}
                        </span>
                      </span>
                    ))}
                  </div>
                  <span className="text-[11px] text-emerald-400 font-semibold block mt-1">
                    Valid Till: {formatDateStandard(doItem.validTillDate) || doItem.validTillDate}
                  </span>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* WhatsApp Dispatch Modal */}
      {selectedDoForWa && (
        <WhatsAppPreviewModal
          isOpen={!!selectedDoForWa}
          onClose={() => setSelectedDoForWa(null)}
          recipientName={selectedDoForWa.consigneeName}
          docTitle={`Delivery Order ${selectedDoForWa.doNumber}`}
          defaultMessage={`Dear ${selectedDoForWa.consigneeName},\n\nOfficial Delivery Order (DO) *${selectedDoForWa.doNumber}* has been issued for your import consignment.\n\n📄 *B/L No:* ${selectedDoForWa.blNumber}\n🚢 *Vessel/Voyage:* ${selectedDoForWa.vesselVoyage}\n📍 *Discharge Port:* ${selectedDoForWa.dischargePort}\n🏢 *Destination CFS:* ${selectedDoForWa.cfsName}\n📦 *Containers:* ${selectedDoForWa.containers.map(c => c.containerNumber).join(', ')}\n⏳ *DO Valid Till:* ${formatDateStandard(selectedDoForWa.validTillDate) || selectedDoForWa.validTillDate}\n\nEmpty containers must be returned to *${selectedDoForWa.emptyReturnDepot}* within DO validity.\n\nWarm regards,\n*${firmDetails?.legalName || firmDetails?.tradeName || ''}*`}
        />
      )}

      {/* Fix 10 D11: Email draft for a Delivery Order */}
      {emailDo && (
        <EmailDraftModal
          isOpen={true}
          onClose={() => setEmailDo(null)}
          kind="do"
          shipmentId={emailDo.shipmentId}
          context={{ docNumber: emailDo.doNumber, partyName: emailDo.consigneeName, containerText: emailDo.containers.map(c => c.containerNumber).join(', ') }}
          onDownloadPdf={() => setActivePrintDoc({ type: 'DO', data: emailDo })}
        />
      )}

      {/* Hard Security Gate Blocked Modal (A-02) */}
      {blockedDoModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0F1D33] border border-rose-800/80 rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-3 bg-rose-950/80 rounded-xl border border-rose-800 text-rose-400 shrink-0">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <div className="flex-1">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold text-[#F4EFE6]">Delivery Order Release Blocked</h3>
                  <button onClick={() => setBlockedDoModal(null)} className="text-[#A8A299] hover:text-[#F4EFE6]">
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <p className="text-xs text-rose-300 font-mono mt-0.5">
                  DO #{blockedDoModal.doNumber} • Consignee: {blockedDoModal.consigneeName}
                </p>
              </div>
            </div>

            <div className="bg-rose-950/30 border border-rose-800/50 rounded-xl p-3.5 space-y-2 text-xs">
              <div className="font-semibold text-rose-200">Release Gate Requirements Failed:</div>
              <ul className="list-disc pl-4 space-y-1 text-[#F4EFE6]/90 text-[11.5px]">
                {!blockedDoModal.paymentCleared && (
                  <li>
                    <strong className="text-rose-300">Pending Charges:</strong> Destination THC / Delivery Order administration charges have not been cleared by accounts.
                  </li>
                )}
                {blockedDoModal.status === 'Pending Charges' && (
                  <li>
                    <strong className="text-rose-300">Status Check:</strong> Document status is flagged as <em>Pending Charges</em> in liner EBMS.
                  </li>
                )}
                <li>
                  <strong className="text-amber-300">Security Clearance:</strong> Original B/L surrender or Bank Guarantee verification pending.
                </li>
              </ul>
            </div>

            <p className="text-[11px] text-[#A8A299] leading-relaxed">
              In accordance with maritime release protocols, Delivery Orders cannot be generated or dispatched until payment and BL release conditions are satisfied. An audit entry has been logged.
            </p>

            <div className="space-y-1" data-do-waiver-reason>
              <label className="text-[10px] font-bold uppercase tracking-wider text-[#A8A299] block">Reason for the waiver (saved in the audit log)</label>
              <textarea
                value={waiverReason}
                onChange={e => setWaiverReason(e.target.value)}
                rows={2}
                placeholder="e.g. Payment confirmed by phone, UTR to follow"
                className="w-full bg-[#0A1628] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-xs text-[#F4EFE6]"
              />
              </div>
            <div className="flex items-center justify-between pt-2 border-t border-[#1C2D4A]">
              <button
                onClick={() => setBlockedDoModal(null)}
                className="px-4 py-2 rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] text-xs font-semibold border border-[#26395A]"
              >
                Close
              </button>

              <button
                onClick={() => handleManagerOverride(blockedDoModal)}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-[#0A1628] text-xs font-bold transition-all shadow-md"
              >
                <Unlock className="w-4 h-4" />
                <span>Owner Credit Override</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* C13: confirm before marking a DO Delivered when the job has no actual arrival / discharge date yet */}
      <ConfirmDialog
        open={!!deliverConfirmId}
        tone="primary"
        title="Mark Delivered before arrival?"
        message={`${deliveryOrders.find(d => d.id === deliverConfirmId)?.doNumber || 'This DO'} has no actual arrival / discharge date on the job yet. Mark the cargo Delivered anyway? You can still enter the real arrival date on the job afterwards.`}
        confirmLabel="Yes, mark Delivered"
        cancelLabel="Not yet"
        onCancel={() => setDeliverConfirmId(null)}
        onConfirm={() => { const id = deliverConfirmId; setDeliverConfirmId(null); if (id) doMarkDelivered(id); }}
      />
    </div>
  );
};
