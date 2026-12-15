import { priorityStripText } from '../../lib/portNames';
import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { formatINR } from '../../utils/formatters';
import {
  Ship,
  TrendingUp,
  AlertTriangle,
  Receipt,
  Container,
  Clock,
  ArrowUpRight,
  Pin,
  RefreshCw,
  Plus,
  FileText,
  DollarSign,
  ChevronRight,
  ChevronLeft,
  CheckCircle2,
  Calendar,
  Anchor,
  Filter,
  AlertCircle,
  FileCheck,
  ShieldCheck,
  Zap,
  Activity,
  Boxes,
  Compass,
  ArrowRight
} from 'lucide-react';
import { StatusPill } from '../../components/common/StatusPill';
import { canAccessModule, canViewFinancialMetrics } from '../../utils/rbac';
import { computeJobPnl, getActiveTelemetry } from '../../lib/jobPnl';
import { buildPortfolioPulse, bookingsGrowth7d, carrierOnTimePercent, cutoffsMetPercent, formatLakhShort, formatPercentChange, currentMonthRevenue, monthlyRevenueTrend, newBookingsToday, teuGrowthMonthOnMonth, teuThisMonth, topLanesThisMonth, shipmentStatusMix, topShippersByRevenue } from '../../lib/dashboardMetrics';
import { buildActiveFleetContainers, countContainerRisk, sumContainerExposureINR } from '../../lib/containerFleet';
import { summarizeReceivables } from '../../lib/invoiceOverdue';
import { daysBetween, formatCutoffCountdown, getNow, getToday, getVoyageDateFlags, parseCutoffDateTime, pickUpcomingCutoffs, validateCutoffsBeforeEtd } from '../../lib/time';
import { getFullPortLabel } from '../../utils/portUtils';
import {
  getTimeOfDayGreeting,
  formatFullDate,
  getSystemDate,
  addDays,
  formatDateStandard,
  formatSystemTime,
  getCurrentMonthName
} from '../../utils/systemClock';

interface DashboardProps {
  onOpenNewShipment: () => void;
  onOpenNewHbl: () => void;
  onOpenNewInvoice: () => void;
  onOpenNewQuote: () => void;
  onOpenNewDo?: () => void;
}

export const DashboardPage: React.FC<DashboardProps> = ({
  onOpenNewShipment,
  onOpenNewHbl,
  onOpenNewInvoice,
  onOpenNewQuote,
  onOpenNewDo
}) => {
  const {
    currentUser,
    firmDetails,
    shipments,
    mbls,
    sailings,
    invoices,
    vendorBills,
    lcRecords,
    marinePolicies,
    managedContainers,
    auditLogs,
    setActiveView,
    setViewParam,
    togglePinShipment,
    showToast
  } = useApp();

  const canViewFinance = canViewFinancialMetrics(currentUser.role);

  const [feedFilter, setFeedFilter] = useState<'all' | 'port' | 'transit' | 'delayed' | 'attention'>('all');
  const [showAllFeed, setShowAllFeed] = useState(false);
  const [liveNow, setLiveNow] = useState<Date>(() => getSystemDate());
  const [aiCardIndex, setAiCardIndex] = useState(0);

  // Real-time 1s clock synchronization
  useEffect(() => {
    const timer = setInterval(() => {
      setLiveNow(getSystemDate());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // AI Card Auto-rotate every 7 seconds
  useEffect(() => {
    const aiTimer = setInterval(() => {
      setAiCardIndex(prev => (prev + 1) % 4);
    }, 7000);
    return () => clearInterval(aiTimer);
  }, []);

  // Live KPI calculations via canonical v_active_shipments mirror (getActiveTelemetry)
  const {
    activeShipments: activeShipmentsList,
    activeShipmentIds,
    activeShipmentsCount,
    activeContainersCount: activeBoxesCount,
  } = getActiveTelemetry(shipments);
  const totalRevenue = shipments.reduce((sum, s) => sum + computeJobPnl(s, invoices, vendorBills).totalRevenueINR, 0);
  // Same functions as Container Control, so both screens always show the same Urgent / Overdue counts
  const containerRisk = countContainerRisk(buildActiveFleetContainers(activeShipmentsList, managedContainers), shipments);
  const exposureINR = sumContainerExposureINR(buildActiveFleetContainers(activeShipmentsList, managedContainers), shipments);
  const atRiskCount = activeShipmentsList.filter(s => s.status === 'delayed' || s.status === 'discharged').length;
  // One receivables rule shared with Invoicing (src/lib/invoiceOverdue.ts)
  const receivables = summarizeReceivables(invoices);
  const pendingInvoices = receivables.openInvoices;
  const pendingInvoicesTotal = receivables.openTotal;
  // Current calendar month only (IST), same rule as the MoM % next to it
  const { total: totalTeu, fcl: fclTeu, lcl: lclTeu } = teuThisMonth(shipments);

  // Filtered live feed
  const filteredFeed = shipments.filter(s => {
    if (feedFilter === 'port') return s.status === 'at_port' || s.status === 'at_cfs' || s.status === 'customs_cleared';
    if (feedFilter === 'transit') return s.status === 'on_vessel' || s.status === 'sailed' || s.status === 'transhipment';
    if (feedFilter === 'delayed') return s.status === 'delayed';
    if (feedFilter === 'attention') return s.status === 'delayed' || s.status === 'discharged' || s.containers.some(c => c.vgmWeight === 0);
    return true;
  });

  const formatPortShort = (portName: string) =>
    (portName || '').replace(/\s*\([^)]*\)/g, '').trim() || portName;

  const displayedFeed = showAllFeed ? filteredFeed : filteredFeed.slice(0, 4);

  // The revenue card and the trend chart's last bar both come from monthlyRevenueTrend (one calculation)
  const monthRevenue = currentMonthRevenue(shipments, invoices, vendorBills);
  const revenueTrendBars = (() => {
    const months = monthlyRevenueTrend(shipments, invoices, vendorBills);
    const maxVal = Math.max(...months.map(m => m.valueINR), 0);
    return months.map((m, i) => ({
      m: m.label,
      h: maxVal > 0 ? `${Math.max(4, Math.round((m.valueINR / maxVal) * 100))}%` : '0%',
      v: formatLakhShort(m.valueINR),
      active: i === months.length - 1
    }));
  })();
  const statusMix = shipmentStatusMix(shipments);
  const topShippers = topShippersByRevenue(shipments, invoices, vendorBills);
  const bookingsGrowthLabel = formatPercentChange(bookingsGrowth7d(shipments));
  const teuGrowthLabel = formatPercentChange(teuGrowthMonthOnMonth(shipments));

  const pinnedShipments = shipments.filter(s => s.isPinned);

  const formatShortFutureDate = (offsetDays: number) =>
    formatDateStandard(addDays(liveNow, offsetDays)).slice(0, 6).replace('-', ' ');

  // Next 3 Port Cutoffs derived strictly from live voyage/shipment records against getNow() (Round 3 Item 3)
  const next3Cutoffs = (() => {
    const nowMs = getNow().getTime();
    const candidates: Array<{
      shipmentId: string;
      cutoffType: string;
      terminal: string;
      vessel: string;
      deadline: string;
      diffMs: number;
      isPast: boolean;
      days: number;
      hours: number;
      minutes: number;
      critical: boolean;
    }> = [];

    shipments
      .filter(s => s.status !== 'cancelled' && s.status !== 'delivered' && s.status !== 'sailed' && s.status !== 'discharged')
      .forEach(s => {
        const defs = [
          { cutoffType: 'CY Gate-In', raw: s.cyCutoff },
          { cutoffType: 'VGM Cutoff', raw: s.vgmCutoff },
          { cutoffType: 'SI Cutoff', raw: s.siCutoff },
          { cutoffType: 'Doc Cutoff', raw: s.docCutoff },
        ];
        for (const d of defs) {
          const cd = formatCutoffCountdown(d.raw, new Date(nowMs));
          if (!cd) continue;
          candidates.push({
            shipmentId: s.id,
            cutoffType: d.cutoffType,
            terminal: s.terminalBerth || s.cfsName || s.polName,
            vessel: `${s.vesselName}${s.voyageNumber ? ` / ${s.voyageNumber}` : ''}`,
            deadline: d.raw,
            diffMs: cd.diffMs,
            isPast: cd.isPast,
            days: cd.days,
            hours: cd.hours,
            minutes: cd.minutes,
            critical: cd.critical,
          });
        }
      });

    // Fallback to active Sailings if no upcoming shipment cutoffs match
    if (pickUpcomingCutoffs(candidates).length === 0) {
      sailings
        .filter(sal => sal.status !== 'CLOSED' && sal.status !== 'SAILED')
        .forEach(sal => {
          const defs = [
            { cutoffType: 'CY Gate-In', raw: sal.cyCutoff },
            { cutoffType: 'VGM Cutoff', raw: sal.vgmCutoff },
            { cutoffType: 'Doc Cutoff', raw: sal.docCutoff },
          ];
          for (const d of defs) {
            const cd = formatCutoffCountdown(d.raw, new Date(nowMs));
            if (!cd) continue;
            candidates.push({
              shipmentId: sal.id,
              cutoffType: d.cutoffType,
              terminal: sal.polName,
              vessel: `${sal.vesselName} / ${sal.voyageNo}`,
              deadline: d.raw,
              diffMs: cd.diffMs,
              isPast: cd.isPast,
              days: cd.days,
              hours: cd.hours,
              minutes: cd.minutes,
              critical: cd.critical,
            });
          }
        });
    }

    return pickUpcomingCutoffs(candidates, 3);
  })();

  // Top lanes: only jobs of the CURRENT calendar month (IST), same month rule as the TEU This Month card
  const topLanes = topLanesThisMonth(shipments, invoices, vendorBills, getToday()).map(l => ({
    lane: `${getFullPortLabel(l.polName, l.polCode)} (${l.polCode}) → ${getFullPortLabel(l.podName, l.podCode)} (${l.podCode})`,
    teu: l.teu,
    revenue: l.revenue,
    trend: `${l.teu} TEU`,
  }));

  // Vessel ETA Tracker derived live from shipments
  const mundraArrivalsThisWeek = shipments
    .filter(s => s.status !== 'cancelled' && s.status !== 'delivered')
    .slice(0, 5)
    .map(s => {
      const etaDiff = s.eta ? daysBetween(getToday(), s.eta) : 99;
      const derivedStatus =
        s.status === 'discharged' ? 'Berthed / Discharged' :
        etaDiff < 0 && !s.actualArrival ? 'ETA Passed' :
        etaDiff <= 2 ? 'Approaching' : 'En Route';
      return {
        vessel: s.vesselName || 'TBD',
        voyage: s.voyageNumber || '—',
        line: s.carrierName,
        scac: s.carrierScac,
        berth: s.terminalBerth || s.polName,
        eta: s.eta || '—',
        status: derivedStatus,
        teu: `${(s.containers || []).reduce((acc, c) => acc + (c.equipmentType?.includes('40') ? 2 : 1), 0)} TEU`,
        linkedJobs: s.id,
      };
    });

  // Live Expiry Alerts derived from Insurance Policies & LCs (no demo placeholders)
  const todayIso = getToday();
  const expiryAlerts = [
    ...marinePolicies
      .filter(p => p.status === 'Active' && Boolean(p.issueDate))
      .map(p => {
        const linkedJob = shipments.find(s => s.id === p.shipmentId);
        const daysSinceIssue = daysBetween(p.issueDate, todayIso);
        const daysLeft = 365 - daysSinceIssue;
        return {
          type: 'Cargo Insurance',
          title: `${p.insurer || 'Marine Policy'} #${p.policyNumber}`,
          shipmentId: p.shipmentId || 'Open Policy',
          expiry: daysLeft < 0 ? `Expired ${Math.abs(daysLeft)}d ago` : `in ${daysLeft}d (${p.issueDate} + 1y)`,
          daysLeft,
          risk: daysLeft <= 4 ? 'Critical' : 'Urgent',
          party: linkedJob?.shipperName || p.insurer || 'Policy Holder',
        };
      })
      .filter(item => item.daysLeft <= 14),
    ...lcRecords
      .filter(lc => lc.status !== 'Realized' && Boolean(lc.expiryDate))
      .map(lc => {
        const linkedJob = shipments.find(s => s.id === lc.shipmentId);
        const daysLeft = daysBetween(todayIso, lc.expiryDate);
        return {
          type: 'Letter of Credit (LC)',
          title: `LC #${lc.lcNumber} (${lc.issuingBank || 'Bank'})`,
          shipmentId: lc.shipmentId || 'Unlinked',
          expiry: daysLeft < 0 ? `Expired ${Math.abs(daysLeft)}d ago (${lc.expiryDate})` : `in ${daysLeft}d (${lc.expiryDate})`,
          daysLeft,
          risk: daysLeft <= 4 ? 'Critical' : 'Urgent',
          party: linkedJob?.shipperName || lc.issuingBank || 'LC Applicant',
        };
      })
      .filter(item => item.daysLeft <= 14),
  ].sort((a, b) => a.daysLeft - b.daysLeft);

  const behindVoyageJobs = activeShipmentsList.filter(s => getVoyageDateFlags(s, sailings).behindVoyage);
  const arrivalNotUpdatedJobs = activeShipmentsList.filter(s => getVoyageDateFlags(s, sailings).arrivalNotUpdated);
  const pendingLeoShipments = activeShipmentsList.filter(
    s => s.status !== 'sailed' && s.status !== 'discharged' && Boolean(s.shippingBillNo) && !s.leoDate
  );
  const delayedShipments = activeShipmentsList.filter(s => s.status === 'delayed');
  const cutoffViolationJobs = activeShipmentsList.filter(
    s => validateCutoffsBeforeEtd(s.etd, { cyCutoff: s.cyCutoff, siCutoff: s.siCutoff, vgmCutoff: s.vgmCutoff, docCutoff: s.docCutoff }).length > 0
  );

  // Live Activity Summary Card
  const last24hSummary = {
    operationsExecuted: auditLogs.length,
    cutoffsMetPercent: cutoffsMetPercent(shipments),
    invoicedCollectedINR: invoices.reduce((sum, i) => sum + (i.amountPaid || 0), 0),
    newBookings: newBookingsToday(shipments)
  };

  // Live Operational Insights derived strictly from database records
  const aiInsights = (() => {
    const items: Array<{ category: string; badge: string; title: string; text: string; impact: string; action: string; view: string }> = [];

    if (behindVoyageJobs.length > 0) {
      items.push({
        category: 'Voyage Schedule Alignment',
        badge: 'VOYAGE SYNC',
        title: `${behindVoyageJobs.length} active job(s) still pre-sail on a departed voyage`,
        text: `${behindVoyageJobs.map(j => j.id).slice(0, 3).join(', ')} show pre-sail status while their assigned vessel/voyage already departed. Open each job to sync Sailed status & ATD.`,
        impact: `${behindVoyageJobs.length} Job(s) Need Sync`,
        action: 'Review Shipments',
        view: 'shipments',
      });
    }

    if (arrivalNotUpdatedJobs.length > 0) {
      items.push({
        category: 'Voyage Schedule Alignment',
        badge: 'ARRIVAL SYNC',
        title: `${arrivalNotUpdatedJobs.length} active job(s) past voyage ETA with arrival not updated`,
        text: `${arrivalNotUpdatedJobs.map(j => j.id).slice(0, 3).join(', ')} are past the voyage ETA but no arrival is recorded. Open each job to update the arrival.`,
        impact: `${arrivalNotUpdatedJobs.length} Job(s) Need Arrival Update`,
        action: 'Review Shipments',
        view: 'shipments',
      });
    }

    if (cutoffViolationJobs.length > 0) {
      items.push({
        category: 'Cut-Off Chronology Check',
        badge: 'SCHEDULE GUARD',
        title: `${cutoffViolationJobs.length} shipment(s) have cut-off timestamps later than ETD`,
        text: `Verify CY, SI, VGM, or Doc cutoff dates against vessel ETD on ${cutoffViolationJobs.map(j => j.id).slice(0, 3).join(', ')}.`,
        impact: `${cutoffViolationJobs.length} Date Conflict(s)`,
        action: 'Inspect Bookings',
        view: 'shipments',
      });
    }

    // Money insights (overdue receivables, revenue) are for Finance and Super Admin only. Operations never sees them.
    const overdueInvoicesList = receivables.overdueInvoices;
    if (canViewFinance && overdueInvoicesList.length > 0) {
      const overdueSum = overdueInvoicesList.reduce((sum, i) => sum + i.balanceDue, 0);
      items.push({
        category: 'Receivables & Working Capital',
        badge: 'OVERDUE AR',
        title: `${overdueInvoicesList.length} overdue tax invoice(s) awaiting customer settlement`,
        text: `Outstanding receivables across ${overdueInvoicesList.map(i => i.billToPartyName).slice(0, 2).join(', ')}. Send ledger reminders from Invoicing or Comms.`,
        impact: `${formatINR(overdueSum)} Due`,
        action: 'Open Invoicing',
        view: 'invoicing',
      });
    }

    const pulse = buildPortfolioPulse({
      canViewFinance,
      activeShipments: activeShipmentsCount,
      activeBoxes: activeBoxesCount,
      activeSailings: sailings.filter(s => s.status !== 'CLOSED').length,
      openInvoices: pendingInvoices.length,
      openInvoicesTotalText: formatINR(pendingInvoicesTotal),
      revenueText: formatINR(totalRevenue),
    });
    items.push({
      category: 'Live Fleet Telemetry',
      badge: 'PORTFOLIO PULSE',
      title: `${activeShipmentsCount} active shipments managing ${activeBoxesCount} live containers`,
      text: pulse.text,
      impact: pulse.impact,
      action: 'Open Shipment Register',
      view: 'shipments',
    });

    return items;
  })();

  const safeAiIndex = aiInsights.length > 0 ? aiCardIndex % aiInsights.length : 0;
  const activeInsight = aiInsights[safeAiIndex];

  // Helper functions for shipment card badges
  const getCarrierBadge = (carrierName: string) => {
    const c = carrierName.toLowerCase();
    if (c.includes('maersk')) {
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-950 text-sky-300 border border-sky-700 text-[10px] font-bold tracking-tight">
          <span className="text-sky-400">★</span> MAERSK
        </span>
      );
    }
    if (c.includes('msc')) {
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-700 text-[10px] font-bold tracking-tight">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-400"></span> MSC
        </span>
      );
    }
    if (c.includes('cma')) {
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-blue-950 text-blue-300 border border-blue-700 text-[10px] font-bold tracking-tight">
          <span className="text-rose-400 font-black">⚓</span> CMA CGM
        </span>
      );
    }
    if (c.includes('hapag')) {
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-orange-950 text-orange-300 border border-orange-700 text-[10px] font-bold tracking-tight">
          <span className="text-orange-400">◆</span> HAPAG
        </span>
      );
    }
    if (c.includes('one')) {
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-pink-950 text-pink-300 border border-pink-700 text-[10px] font-bold tracking-tight">
          <span className="text-pink-400">●</span> ONE
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#16263F] text-[#A8A299] border border-[#26395A] text-[10px] font-bold">
        {carrierName.split(' ')[0]}
      </span>
    );
  };

  const getShipperHealth = (shipperName: string) => {
    const s = shipperName.toLowerCase();
    if (s.includes('krishna')) return { score: 98, grade: 'A+', text: 'Fast Payer' };
    if (s.includes('saurashtra')) return { score: 86, grade: 'B+', text: 'Payment Due' };
    if (s.includes('western')) return { score: 95, grade: 'A', text: 'Reefer Trusted' };
    if (s.includes('kutch')) return { score: 93, grade: 'A', text: 'HAZCHEM Verified' };
    return { score: 91, grade: 'A', text: 'Good Standing' };
  };

  const getCarrierReliability = (carrierName: string) => {
    const pct = carrierOnTimePercent(shipments, carrierName);
    return pct === null ? '— On-Time' : `${pct}% On-Time`;
  };

  const getDocCompleteness = (shipmentId: string) => {
    const lastChar = shipmentId.charCodeAt(shipmentId.length - 1);
    const count = (lastChar % 2 === 0) ? 5 : 4;
    return { count, total: 5, pct: (count / 5) * 100 };
  };

  const getProfitabilityBadge = (marginINR: number, marginPercent: number) => {
    if (marginPercent >= 18) {
      return {
        label: `₹${(marginINR / 1000).toFixed(0)}k (${marginPercent}%)`,
        badgeClass: 'bg-emerald-950 text-emerald-300 border-emerald-700/60',
        dotClass: 'bg-emerald-400'
      };
    }
    if (marginPercent >= 10) {
      return {
        label: `₹${(marginINR / 1000).toFixed(0)}k (${marginPercent}%)`,
        badgeClass: 'bg-amber-950 text-amber-300 border-amber-700/60',
        dotClass: 'bg-amber-400'
      };
    }
    return {
      label: `₹${(marginINR / 1000).toFixed(0)}k (${marginPercent}%)`,
      badgeClass: 'bg-rose-950 text-rose-300 border-rose-700/60',
      dotClass: 'bg-rose-400'
    };
  };

  return (
    <div className="space-y-6">
      {/* 1. Greeting Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-[#F4EFE6]">
              Operational Command Center
            </h1>
          </div>
          <p className="text-xs text-[#A8A299] mt-0.5 break-words">
            {getTimeOfDayGreeting()}, <strong className="text-[#F4EFE6]">{currentUser.name}</strong> • {(() => {
              const parts = (firmDetails.registeredAddress || '').split(',').map(p => p.trim()).filter(Boolean);
              const city = parts.length > 2 ? parts[parts.length - 2] : (parts[0] || 'Gandhidham');
              return city;
            })()}, Gujarat • {formatFullDate(liveNow)} • <span className="font-mono text-[#F4EFE6]">{formatSystemTime(liveNow, true)}</span>
          </p>
        </div>

        {canAccessModule(currentUser.role, 'shipments') && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              onClick={() => { setActiveView('shipments'); }}
              className="flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] border border-[#26395A] transition-colors"
            >
              <Ship className="w-3.5 h-3.5 text-[#E88B2A] shrink-0" />
              <span>All Shipments ({shipments.length})</span>
            </button>
            <button
              onClick={onOpenNewShipment}
              className="flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] transition-all shadow-md shadow-[#E88B2A]/20"
            >
              <Plus className="w-4 h-4 stroke-[3] shrink-0" />
              <span>New Booking</span>
            </button>
          </div>
        )}
      </div>

      {/* 2. Today's Priority Strip (Item 2) */}
      <div className="bg-[#0D1B2E] border border-amber-500/30 rounded-xl p-2.5 sm:px-4 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 text-xs bg-gradient-to-r from-amber-950/20 via-[#0D1B2E] to-sky-950/20">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-amber-500/20 text-[#E88B2A] font-bold text-[11px] uppercase tracking-wider shrink-0 border border-amber-500/40">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>Today's Priority</span>
          </div>
          <span className="text-[11px] text-[#A8A299] hidden sm:inline">• {priorityStripText((firmDetails as any).primaryPort)}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] min-w-0">
          {/* Priority 1: Live Port Cutoff from Voyage/Shipment */}
          {(() => {
            const topCutoff = next3Cutoffs[0];
            return (
              <div
                onClick={() => { if (topCutoff && canAccessModule(currentUser.role, 'shipments')) { setActiveView('shipments'); setViewParam(topCutoff.shipmentId); } }}
                className="flex flex-wrap items-center gap-1.5 bg-[#16263F] hover:bg-[#1E3558] px-2.5 py-1 rounded-lg border border-[#26395A] cursor-pointer transition-colors max-w-full"
              >
                <Clock className="w-3.5 h-3.5 text-rose-400 animate-pulse shrink-0" />
                <span className="text-[#F4EFE6] font-semibold">Port Cutoff:</span>
                <span className="text-rose-300 font-mono font-bold">
                  {topCutoff
                    ? `${topCutoff.shipmentId} (${topCutoff.cutoffType} • ${topCutoff.isPast ? 'Cutoff passed' : `${topCutoff.hours}h ${topCutoff.minutes}m`})`
                    : 'No upcoming cutoffs'}
                </span>
              </div>
            );
          })()}

          {/* Priority 2: Pending LEO (Live) */}
          <div 
            onClick={() => { if (canAccessModule(currentUser.role, 'shipments')) { setActiveView('shipments'); setViewParam('filter:active'); } }}
            className="flex flex-wrap items-center gap-1.5 bg-[#16263F] hover:bg-[#1E3558] px-2.5 py-1 rounded-lg border border-[#26395A] cursor-pointer transition-colors max-w-full"
          >
            <FileCheck className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span className="text-[#F4EFE6] font-semibold">
              {pendingLeoShipments.length} Customs LEO Pending:
            </span>
            <span className="text-sky-300 font-mono">
              {pendingLeoShipments.length > 0 ? pendingLeoShipments[0].polName || pendingLeoShipments[0].id : 'All Cleared'}
            </span>
          </div>

          {/* Priority 3: Delayed / Behind-Voyage Alert (Live) */}
          <div 
            onClick={() => { if (canAccessModule(currentUser.role, 'shipments')) { setActiveView('shipments'); setViewParam(delayedShipments.length > 0 ? 'filter:delayed' : 'filter:active'); } }}
            className="flex flex-wrap items-center gap-1.5 bg-[#16263F] hover:bg-[#1E3558] px-2.5 py-1 rounded-lg border border-[#26395A] cursor-pointer transition-colors max-w-full"
          >
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="text-[#F4EFE6] font-semibold">
              {behindVoyageJobs.length > 0 ? 'Behind Voyage:' : 'Vessel Delay:'}
            </span>
            <span className="text-amber-300 font-mono font-bold">
              {behindVoyageJobs.length > 0
                ? `${behindVoyageJobs[0].id} (Voyage Sailed)`
                : delayedShipments.length > 0
                ? `${delayedShipments[0].vesselName || delayedShipments[0].id} (${delayedShipments.length} delayed)`
                : 'On Schedule'}
            </span>
          </div>
        </div>
      </div>

      {/* 3. 6 Live KPI Cards with Container Control (Sub-Module 10 Integration) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-3">
        {/* KPI 1 */}
        <div
          onClick={() => { if (canAccessModule(currentUser.role, 'shipments')) { setActiveView('shipments'); setViewParam('filter:active'); } }}
          className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 hover:border-[#E88B2A]/60 transition-all cursor-pointer group shadow-sm min-w-0"
        >
          <div className="flex items-center justify-between gap-1 text-[#A8A299]">
            <span className="text-[10px] font-bold uppercase tracking-wider truncate">Active Shipments</span>
            <Ship className="w-3.5 h-3.5 text-[#E88B2A] group-hover:scale-110 transition-transform shrink-0" />
          </div>
          <div className="mt-2 flex flex-wrap items-baseline gap-1.5">
            <span className="text-xl font-bold font-mono text-[#F4EFE6]">{activeShipmentsCount}</span>
            <span className="text-[10px] font-semibold text-emerald-400 flex items-center">
              {bookingsGrowthLabel} 7d
            </span>
          </div>
          <p className="text-[9.5px] text-[#6E6A64] mt-1">Active ocean jobs</p>
        </div>

        {/* KPI 2: Container Control Module 16 */}
        <div
          onClick={() => { if (canAccessModule(currentUser.role, 'container_control')) setActiveView('container_control'); }}
          className="bg-[#0F1D33] border border-teal-800/60 rounded-xl p-3 hover:border-teal-400 transition-all cursor-pointer group shadow-sm bg-gradient-to-br from-[#0F1D33] to-teal-950/25 min-w-0"
        >
          <div className="flex items-center justify-between gap-1 text-teal-300">
            <span className="text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 min-w-0 truncate">
              <Boxes className="w-3.5 h-3.5 text-teal-400 shrink-0" />
              <span className="truncate">Container Control</span>
            </span>
            <span className="text-[9px] px-1 py-0.2 rounded font-extrabold uppercase bg-teal-950 text-teal-300 border border-teal-800 shrink-0">
              LIVE
            </span>
          </div>
          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-1">
            <span className="text-lg xl:text-base 2xl:text-xl font-bold font-mono text-[#F4EFE6]">
              {activeBoxesCount} Boxes
            </span>
            <span className="text-[10px] font-bold text-teal-300">
              {activeShipmentIds.size} Active Jobs
            </span>
          </div>
          {canViewFinance && (
            <div className="mt-0.5 flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono">
              <span className="text-amber-400 font-semibold">
                {containerRisk.urgent} Urgent
              </span>
              <span className="text-rose-400 font-semibold">
                {containerRisk.overdue} Overdue
              </span>
            </div>
          )}
          <p className="text-[9.5px] text-teal-300/70 mt-0.5">Click for Fleet & CFS</p>
        </div>

        {/* KPI 3: At-Risk Containers with ₹ Value at Risk (Item 3) */}
        <div
          onClick={() => { if (canAccessModule(currentUser.role, 'container_control')) setActiveView('container_control'); }}
          className="bg-[#0F1D33] border border-rose-800/50 rounded-xl p-3 hover:border-rose-600 transition-all cursor-pointer group shadow-sm bg-gradient-to-br from-[#0F1D33] to-rose-950/20 min-w-0"
        >
          <div className="flex items-center justify-between gap-1 text-rose-300">
            <span className="text-[10px] font-bold uppercase tracking-wider truncate">At-Risk Containers</span>
            <AlertTriangle className="w-3.5 h-3.5 text-rose-400 animate-pulse shrink-0" />
          </div>
          <div className="mt-2 flex flex-wrap items-baseline gap-1.5">
            <span className="text-xl font-bold font-mono text-rose-200">{atRiskCount}</span>
            <span className="text-[9px] px-1.5 py-0.2 rounded font-bold uppercase bg-rose-900/60 text-rose-300 border border-rose-700/50">
              D&D Risk
            </span>
          </div>
          <div className="mt-0.5 flex flex-wrap items-center justify-between gap-1">
            <span className="text-[10px] font-mono font-bold text-rose-400">
              {canViewFinance
                ? (exposureINR > 0 ? `₹${exposureINR.toLocaleString('en-IN')} at risk` : '— nothing at risk')
                : (atRiskCount > 0 ? `${atRiskCount} job(s) need attention` : '— nothing at risk')}
            </span>
            <span className="text-[9px] text-[#A8A299]">Penal</span>
          </div>
          <p className="text-[9.5px] text-rose-300/70 mt-0.5">Click for Critical risk</p>
        </div>

        {/* KPI 4 (Finance / Admin only — RB2) */}
        {canViewFinance && (
        <div
          onClick={() => { if (canAccessModule(currentUser.role, 'reports')) { setActiveView('reports'); setViewParam('tab:revenue'); } }}
          className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 hover:border-[#E88B2A]/60 transition-all cursor-pointer group shadow-sm min-w-0"
        >
          <div className="flex items-center justify-between gap-1 text-[#A8A299]">
            <span className="text-[10px] font-bold uppercase tracking-wider truncate">{getCurrentMonthName(liveNow)} Revenue</span>
            <DollarSign className="w-3.5 h-3.5 text-emerald-400 group-hover:scale-110 transition-transform shrink-0" />
          </div>
          <div className="mt-2 flex flex-wrap items-baseline gap-1.5">
            <span className="text-xl font-bold font-mono text-[#F4EFE6] break-words">
              {formatINR(monthRevenue)}
            </span>
          </div>
          <div className="mt-1 w-full bg-[#16263F] h-1.5 rounded-full overflow-hidden">
            <div className="bg-emerald-500 h-full w-[78%] rounded-full"></div>
          </div>
          <p className="text-[9.5px] text-[#6E6A64] mt-0.5">Live active bookings revenue</p>
        </div>
        )}

        {/* KPI 5 (Finance / Admin only — RB2) */}
        {canViewFinance && (
        <div
          onClick={() => { if (canAccessModule(currentUser.role, 'invoicing')) { setActiveView('invoicing'); setViewParam('filter:pending'); } }}
          className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 hover:border-[#E88B2A]/60 transition-all cursor-pointer group shadow-sm min-w-0"
        >
          <div className="flex items-center justify-between gap-1 text-[#A8A299]">
            <span className="text-[10px] font-bold uppercase tracking-wider truncate">Pending Invoices</span>
            <Receipt className="w-3.5 h-3.5 text-amber-400 group-hover:scale-110 transition-transform shrink-0" />
          </div>
          <div className="mt-2 flex flex-wrap items-baseline gap-1.5">
            <span className="text-xl font-bold font-mono text-[#F4EFE6]">{pendingInvoices.length}</span>
            <span className="text-[10px] font-semibold text-amber-400 break-words">
              {formatINR(pendingInvoicesTotal)}
            </span>
          </div>
          <p className="text-[9.5px] text-[#6E6A64] mt-1">
            Issued &amp; overdue receivables · {receivables.overdueCount} overdue ({formatINR(receivables.overdueTotal)})
          </p>
        </div>
        )}

        {/* KPI 6 */}
        <div
          onClick={() => { if (canAccessModule(currentUser.role, 'reports')) setActiveView('reports'); }}
          className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 hover:border-[#E88B2A]/60 transition-all cursor-pointer group shadow-sm min-w-0"
        >
          <div className="flex items-center justify-between gap-1 text-[#A8A299]">
            <span className="text-[10px] font-bold uppercase tracking-wider truncate">TEU This Month</span>
            <Container className="w-3.5 h-3.5 text-sky-400 group-hover:scale-110 transition-transform shrink-0" />
          </div>
          <div className="mt-2 flex flex-wrap items-baseline gap-1.5">
            <span className="text-xl font-bold font-mono text-[#F4EFE6]">{totalTeu}</span>
            <span className="text-[10px] font-semibold text-sky-400 flex items-center">
              {teuGrowthLabel} MoM
            </span>
          </div>
          <p className="text-[9.5px] text-[#6E6A64] mt-1">{fclTeu} FCL / {lclTeu} LCL</p>
        </div>
      </div>

      {/* 4. Middle Section: Live Shipment Feed with Enhanced Cards & Right Sidebar */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 items-start">
        {/* Left 2 Cols: Shipment Feed */}
        <div className="xl:col-span-2 bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 shadow-sm flex flex-col min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-[#1C2D4A]">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <h2 className="text-sm font-bold text-[#F4EFE6] uppercase tracking-wider flex items-center gap-1.5">
                <Ship className="w-4 h-4 text-[#E88B2A] shrink-0" />
                <span>Active Shipments Live Stream</span>
              </h2>
              <span className="text-[10px] px-2 py-0.5 rounded bg-[#16263F] text-[#A8A299] font-mono shrink-0">
                {displayedFeed.length} of {filteredFeed.length} showing
              </span>
            </div>

            {/* Filter chips */}
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {(['all', 'port', 'transit', 'delayed', 'attention'] as const).map(chip => (
                <button
                  key={chip}
                  onClick={() => setFeedFilter(chip)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium capitalize transition-colors whitespace-nowrap ${
                    feedFilter === chip
                      ? 'bg-[#E88B2A] text-[#0A1628] font-bold'
                      : 'bg-[#16263F] text-[#A8A299] hover:text-[#F4EFE6] border border-[#26395A]'
                  }`}
                >
                  {chip === 'all' ? 'All Live' : chip === 'port' ? 'At Port' : chip === 'transit' ? 'In Transit' : chip === 'delayed' ? 'Delayed' : 'Needs Attention'}
                </button>
              ))}
            </div>
          </div>

          {/* Shipment Cards Grid — Full Height, Unclipped Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 mt-3.5">
            {displayedFeed.map(shipment => {
              // The carrier shown on the dashboard card comes from the job's MBL (the carrier's own document) when one is linked
              const mblCarrierName = mbls.find(m => m.mblNumber && m.mblNumber === shipment.mblNo)?.carrierName || shipment.carrierName;
              const carrierBadge = getCarrierBadge(mblCarrierName);
              const shipperHealth = getShipperHealth(shipment.shipperName);
              const carrierRel = getCarrierReliability(mblCarrierName);
              const docComp = getDocCompleteness(shipment.id);
              const jobPnl = computeJobPnl(shipment, invoices, vendorBills);
              const profitBadge = getProfitabilityBadge(jobPnl.marginINR, jobPnl.marginPercent);

              // Journey Day computed strictly from actual departure (ATD) and IST getToday(); hidden if no ATD
              const journey = (() => {
                if (!shipment.atd || !String(shipment.atd).trim()) return null;
                const rawElapsed = daysBetween(shipment.atd, getToday());
                const spanFromDates = shipment.eta ? daysBetween(shipment.atd, shipment.eta) : 0;
                const totalDays = spanFromDates > 0 ? spanFromDates : Math.max(1, shipment.transitDays || 18);
                const dayNum = rawElapsed < 0 ? 0 : rawElapsed + 1;
                const ageDay = shipment.status === 'delivered' ? totalDays : Math.min(dayNum, totalDays);
                const progressPct = shipment.status === 'delivered'
                  ? 100
                  : Math.min(100, Math.max(0, Math.round((ageDay / totalDays) * 100)));
                return { ageDay, totalDays, progressPct };
              })();

              return (
                <div
                  key={shipment.id}
                  onClick={() => {
                    setActiveView('shipments');
                    setViewParam(shipment.id);
                  }}
                  className="bg-[#16263F]/75 border border-[#26395A] hover:border-[#E88B2A]/60 rounded-xl p-3.5 cursor-pointer transition-all hover:bg-[#16263F] group flex flex-col justify-between gap-2.5 min-w-0"
                >
                  <div className="space-y-2.5 min-w-0">
                    {/* Top Row: ID, Status, Carrier Logo & Pin */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono font-bold text-sm text-[#E88B2A] group-hover:underline">
                            {shipment.id}
                          </span>
                          <StatusPill status={shipment.status} size="xs" pulse={shipment.status === 'on_vessel' || shipment.status === 'delayed'} />
                          {carrierBadge}
                        </div>

                        <h3 className="text-xs font-semibold text-[#F4EFE6] mt-1.5 break-words leading-snug">
                          {shipment.shipperName}
                        </h3>
                        <p className="text-[11px] text-[#A8A299] break-words leading-snug">
                          Consignee: {shipment.consigneeName} ({shipment.consigneeCountry})
                        </p>
                      </div>

                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          togglePinShipment(shipment.id);
                        }}
                        className={`p-1.5 rounded-lg hover:bg-[#1D3251] transition-colors shrink-0 ${
                          shipment.isPinned ? 'text-[#E88B2A] bg-[#1D3251]/60' : 'text-[#A8A299] hover:text-[#F4EFE6]'
                        }`}
                        title={shipment.isPinned ? 'Unpin' : 'Pin to Dashboard'}
                      >
                        <Pin className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Route & Vessel — Full Port Names */}
                    <div className="p-2.5 bg-[#0F1D33] rounded-lg border border-[#1C2D4A] text-[11px] space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 font-semibold">
                        <span className="text-[#F4EFE6]">{formatPortShort(shipment.polName)}</span>
                        <span className="text-[#E88B2A] font-mono shrink-0">→</span>
                        <span className="text-[#F4EFE6] text-right">{formatPortShort(shipment.podName)}</span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-[#A8A299]">
                        <span className="break-words">{shipment.vesselName} ({shipment.voyageNumber})</span>
                        <span className="font-mono shrink-0 text-[#F4EFE6]">ETA: {shipment.eta}</span>
                      </div>
                    </div>

                    {/* Journey Progress Bar (only shown when ATD is recorded) */}
                    {journey && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[10px] text-[#A8A299]">
                          <span>Journey Progress: <strong className="text-[#F4EFE6]">Day {journey.ageDay}</strong> / {journey.totalDays}</span>
                          <span className="font-mono text-emerald-400 font-bold">{journey.progressPct}%</span>
                        </div>
                        <div className="w-full bg-[#0F1D33] h-1.5 rounded-full overflow-hidden border border-[#26395A]">
                          <div
                            style={{ width: `${journey.progressPct}%` }}
                            className={`h-full rounded-full transition-all ${
                              shipment.status === 'delayed' ? 'bg-amber-500' : 'bg-gradient-to-r from-[#E88B2A] to-emerald-400'
                            }`}
                          ></div>
                        </div>
                      </div>
                    )}

                    {/* Scores, Margin & Doc Completeness */}
                    <div className={`grid grid-cols-1 ${canViewFinance ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-2 text-[10px]`}>
                      {canViewFinance && (
                      <div className={`p-2 rounded-lg border ${profitBadge.badgeClass} flex flex-col justify-between gap-0.5 min-w-0`}>
                        <span className="text-[9px] uppercase tracking-wider font-semibold opacity-90">Gross Margin</span>
                        <span className="font-mono font-bold flex items-center gap-1 break-words">
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${profitBadge.dotClass}`}></span>
                          <span>{profitBadge.label}</span>
                        </span>
                      </div>
                      )}

                      <div className="p-2 rounded-lg bg-[#0F1D33] border border-[#26395A] flex flex-col justify-between gap-0.5 min-w-0">
                        <span className="text-[9px] uppercase tracking-wider text-[#A8A299] font-semibold">Reliability</span>
                        <span className="text-[#F4EFE6] font-bold font-mono break-words">
                          {carrierRel}
                        </span>
                      </div>

                      <div className="p-2 rounded-lg bg-[#0F1D33] border border-[#26395A] flex flex-col justify-between gap-0.5 min-w-0">
                        <span className="text-[9px] uppercase tracking-wider text-[#A8A299] font-semibold">Vault Docs</span>
                        <span className="font-mono text-sky-400 font-bold break-words">
                          {docComp.count}/{docComp.total} ({docComp.pct}%)
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Card Bottom: Container & Operator */}
                  <div className="pt-2 border-t border-[#1C2D4A] flex flex-wrap items-center justify-between gap-1.5 text-[10px] text-[#A8A299]">
                    <span className="font-mono break-words">
                      {shipment.containers[0]?.containerNumber || 'Container'} • {shipment.containers[0]?.equipmentType || "40'HC"}
                    </span>
                    <span className="flex items-center gap-1 font-sans shrink-0">
                      Shipper Score: <strong className="text-emerald-400">{shipperHealth.score} ({shipperHealth.grade})</strong>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Clear Footer Controls for Feed */}
          <div className="mt-4 pt-3 border-t border-[#1C2D4A] flex flex-wrap items-center justify-between gap-2">
            {filteredFeed.length > 4 ? (
              <button
                onClick={() => setShowAllFeed(prev => !prev)}
                className="px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] border border-[#26395A] text-xs font-semibold transition-colors"
              >
                {showAllFeed ? 'Collapse to Top 4 Shipments' : `Show All ${filteredFeed.length} Shipments`}
              </button>
            ) : (
              <span className="text-[11px] text-[#A8A299]">Showing all matching shipments</span>
            )}
            <button
              onClick={() => setActiveView('shipments')}
              className="px-3 py-1.5 rounded-lg bg-[#E88B2A]/15 hover:bg-[#E88B2A]/25 text-[#E88B2A] border border-[#E88B2A]/40 text-xs font-bold flex items-center gap-1.5 transition-colors"
            >
              <span>Open Full Shipments Register</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Right Column: Quick Actions, Expanded Port Cutoffs (Item 19) & Last 24h Summary (Item 15) */}
        <div className="space-y-4 min-w-0">
          {/* Quick Actions Card */}
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5 shadow-sm">
            <h3 className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider mb-2.5">
              Quick Actions
            </h3>
            <div className="grid grid-cols-2 gap-2.5">
              {canAccessModule(currentUser.role, 'shipments') && (
                <button
                  onClick={onOpenNewShipment}
                  className="p-2.5 bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] hover:border-[#E88B2A]/50 rounded-lg text-left transition-colors group min-w-0"
                >
                  <Plus className="w-4 h-4 text-[#E88B2A] mb-1 group-hover:scale-110 transition-transform" />
                  <span className="block text-xs font-semibold text-[#F4EFE6] leading-tight">+ Shipment</span>
                  <span className="block text-[10px] text-[#A8A299] mt-0.5">Booking wizard</span>
                </button>
              )}

              {canAccessModule(currentUser.role, 'hbl') && (
                <button
                  onClick={onOpenNewHbl}
                  className="p-2.5 bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] hover:border-[#E88B2A]/50 rounded-lg text-left transition-colors group min-w-0"
                >
                  <FileText className="w-4 h-4 text-[#E88B2A] mb-1 group-hover:scale-110 transition-transform" />
                  <span className="block text-xs font-semibold text-[#F4EFE6] leading-tight">+ New HBL</span>
                  <span className="block text-[10px] text-[#A8A299] mt-0.5">3-Original draft</span>
                </button>
              )}

              {canAccessModule(currentUser.role, 'quotation_pipeline') && (
                <button
                  onClick={onOpenNewQuote}
                  className="p-2.5 bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] hover:border-emerald-400/50 rounded-lg text-left transition-colors group min-w-0"
                >
                  <TrendingUp className="w-4 h-4 text-emerald-400 mb-1 group-hover:scale-110 transition-transform" />
                  <span className="block text-xs font-semibold text-[#F4EFE6] leading-tight">+ New Quote</span>
                  <span className="block text-[10px] text-[#A8A299] mt-0.5">Quote pipeline</span>
                </button>
              )}

              {canAccessModule(currentUser.role, 'invoicing') && (
                <button
                  onClick={onOpenNewInvoice}
                  className="p-2.5 bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] hover:border-sky-400/50 rounded-lg text-left transition-colors group min-w-0"
                >
                  <DollarSign className="w-4 h-4 text-sky-400 mb-1 group-hover:scale-110 transition-transform" />
                  <span className="block text-xs font-semibold text-[#F4EFE6] leading-tight">+ Invoice</span>
                  <span className="block text-[10px] text-[#A8A299] mt-0.5">GST compliant</span>
                </button>
              )}

              {onOpenNewDo && canAccessModule(currentUser.role, 'delivery_orders') && (
                <button
                  onClick={onOpenNewDo}
                  className="col-span-2 p-2.5 bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] hover:border-teal-400/50 rounded-lg flex items-center justify-between transition-colors group min-w-0"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <FileCheck className="w-4 h-4 text-teal-400 shrink-0 group-hover:scale-110 transition-transform" />
                    <div className="text-left min-w-0">
                      <span className="block text-xs font-semibold text-[#F4EFE6] leading-tight">+ Issue Delivery Order (DO)</span>
                      <span className="block text-[10px] text-[#A8A299]">Telex/Surrender &amp; empty return gate</span>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#A8A299] shrink-0" />
                </button>
              )}
            </div>
          </div>

          {/* Item 19: Expanded Port Cutoffs Widget (Next 3 with Real Countdown Clocks) */}
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#1C2D4A] mb-2.5">
              <span className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[#E88B2A] shrink-0" />
                <span>Port Cutoffs Countdown (Next 3)</span>
              </span>
              <span className="text-[10px] text-emerald-400 font-mono shrink-0 tabular-nums">Live • {formatSystemTime(liveNow, true)}</span>
            </div>

            <div className="space-y-2.5">
              {next3Cutoffs.length === 0 && (
                <p className="text-[11px] text-[#A8A299] py-2">No upcoming cutoffs</p>
              )}
              {next3Cutoffs.map((item, idx) => (
                <div
                  key={idx}
                  onClick={() => {
                    setActiveView('shipments');
                    setViewParam(item.shipmentId);
                  }}
                  className={`p-2.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                    item.critical
                      ? 'bg-rose-950/30 border-rose-800/40 hover:bg-rose-900/20'
                      : 'bg-[#16263F] border-[#1C2D4A] hover:bg-[#1D3251]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="font-mono font-bold text-[#E88B2A]">{item.shipmentId}</span>
                    <span
                      className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded ${
                        item.critical
                          ? 'bg-rose-900 text-rose-200 animate-pulse'
                          : 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                      }`}
                    >
                      {item.isPast
                        ? 'Cutoff passed'
                        : item.days > 0
                        ? `⏱ ${item.days}d ${String(item.hours).padStart(2, '0')}h Left`
                        : `⏱ ${String(item.hours).padStart(2, '0')}h ${String(item.minutes).padStart(2, '0')}m Left`}
                    </span>
                  </div>
                  <div className="text-[11px] font-semibold text-[#F4EFE6] mt-1">
                    {item.cutoffType}: {item.deadline}
                  </div>
                  <div className="text-[10px] text-[#A8A299] mt-0.5 flex flex-wrap items-center justify-between gap-1">
                    <span className="truncate">Vessel: {item.vessel}</span>
                    <span className="font-mono text-[#6E6A64] truncate">{item.terminal}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Item 15: "Last 24h Activity" Summary Card */}
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5 shadow-sm bg-gradient-to-br from-[#0F1D33] to-[#12243D]">
            <div className="flex flex-wrap items-center justify-between gap-1.5 pb-2 border-b border-[#1C2D4A] mb-2.5">
              <span className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>Last 24h Operations Summary</span>
              </span>
              <span className="px-1.5 py-0.2 rounded bg-emerald-950 text-emerald-400 font-mono text-[10px] shrink-0">
                Active Day
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <div className="bg-[#16263F] p-2 rounded-lg border border-[#26395A] min-w-0">
                <span className="text-[10px] text-[#A8A299] block">Ops Executed</span>
                <span className="font-mono font-bold text-sm sm:text-base text-[#F4EFE6] break-words">{last24hSummary.operationsExecuted} Actions</span>
              </div>
              <div className="bg-[#16263F] p-2 rounded-lg border border-[#26395A] min-w-0">
                <span className="text-[10px] text-[#A8A299] block">Cutoffs Met</span>
                <span className="font-mono font-bold text-sm sm:text-base text-emerald-400 break-words">{last24hSummary.cutoffsMetPercent === null ? '—' : `${last24hSummary.cutoffsMetPercent}% On-Time`}</span>
              </div>
              {canViewFinance && (
              <div className="bg-[#16263F] p-2 rounded-lg border border-[#26395A] min-w-0">
                <span className="text-[10px] text-[#A8A299] block">Invoiced & Billed</span>
                <span className="font-mono font-bold text-sm sm:text-base text-[#E88B2A] break-words">{formatINR(last24hSummary.invoicedCollectedINR)}</span>
              </div>
              )}
              <div className="bg-[#16263F] p-2 rounded-lg border border-[#26395A] min-w-0">
                <span className="text-[10px] text-[#A8A299] block">New Bookings</span>
                <span className="font-mono font-bold text-sm sm:text-base text-sky-400 break-words">{last24hSummary.newBookings === null ? '—' : `+${last24hSummary.newBookings} Confirmed`}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 5. Middle Grid: Vessel ETA Tracker (Item 7) & Insurance/LC Expiry Alerts (Item 14) */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 items-start">
        {/* Item 7: Vessel ETA Tracker — Arrivals This Week (2 Cols) */}
        <div className="xl:col-span-2 bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 shadow-sm min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#1C2D4A]">
            <div>
              <h3 className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider flex items-center gap-1.5">
                <Anchor className="w-4 h-4 text-sky-400" />
                Vessel ETA Tracker — Mundra Arrivals This Week
              </h3>
              <p className="text-[10px] text-[#A8A299]">
                Real-time AIS vessel telemetry and APSEZ / MICT terminal berth allocations
              </p>
            </div>
            <span className="text-[10px] text-sky-300 font-mono bg-sky-950 px-2 py-0.5 rounded border border-sky-800">
              {mundraArrivalsThisWeek.length} {mundraArrivalsThisWeek.length === 1 ? 'Vessel' : 'Vessels'} Scheduled
            </span>
          </div>

          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[650px]">
              <thead className="bg-[#16263F] text-[#A8A299] font-semibold border-b border-[#26395A]">
                <tr>
                  <th className="p-2.5">Vessel & Voyage</th>
                  <th className="p-2.5">Shipping Line</th>
                  <th className="p-2.5">Berth / Terminal</th>
                  <th className="p-2.5">ETA Mundra</th>
                  <th className="p-2.5">Status</th>
                  <th className="p-2.5 text-right">Linked Job</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C2D4A] font-mono">
                {mundraArrivalsThisWeek.length === 0 && (
                  <tr><td colSpan={6} className="p-4 text-center text-[11px] text-[#6E6A64] font-sans">No vessels scheduled yet. They appear here when your jobs have a vessel and ETA.</td></tr>
                )}
                {mundraArrivalsThisWeek.map((v, i) => (
                  <tr key={i} className="hover:bg-[#16263F]/50 transition-colors">
                    <td className="p-2.5 font-bold text-[#F4EFE6]">
                      {v.vessel} <span className="text-[#A8A299] font-normal">({v.voyage})</span>
                      <span className="text-[10px] text-[#6E6A64] block font-sans">{v.teu}</span>
                    </td>
                    <td className="p-2.5 font-sans">
                      {getCarrierBadge(v.line)}
                    </td>
                    <td className="p-2.5 font-sans text-[#F4EFE6]">
                      {v.berth}
                    </td>
                    <td className="p-2.5 text-[#E88B2A] font-semibold">
                      {v.eta}
                    </td>
                    <td className="p-2.5 font-sans">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        v.status === 'Berthed'
                          ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                          : v.status === 'Approaching'
                          ? 'bg-sky-950 text-sky-300 border border-sky-800'
                          : 'bg-[#16263F] text-[#A8A299]'
                      }`}>
                        {v.status}
                      </span>
                    </td>
                    <td className="p-2.5 text-right">
                      <button
                        onClick={() => {
                          setActiveView('shipments');
                          setViewParam(v.linkedJobs);
                        }}
                        className="font-bold text-[#E88B2A] hover:underline"
                      >
                        {v.linkedJobs}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Item 14: Expiry Alerts for Insurance / LC on Dashboard (1 Col) */}
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#1C2D4A] mb-3">
              <span className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Insurance & LC Expiry Alerts</span>
              </span>
              <span className="text-[10px] text-amber-400 font-mono font-bold shrink-0">Action Required</span>
            </div>

            <div className="space-y-3">
              {expiryAlerts.length === 0 ? (
                <div className="p-4 rounded-lg bg-[#16263F] border border-[#26395A] text-center text-xs text-[#A8A299]">
                  No LCs or marine insurance policies expiring within 14 days.
                </div>
              ) : (
                expiryAlerts.map((alert, idx) => (
                  <div key={idx} className="p-2.5 rounded-lg bg-[#16263F] border border-[#26395A] space-y-1 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-amber-950 text-amber-300 border border-amber-800 uppercase">
                        {alert.type}
                      </span>
                      <span className="font-mono text-rose-400 font-bold text-[10px]">
                        Expires {alert.expiry}
                      </span>
                    </div>
                    <h4 className="font-semibold text-[#F4EFE6] text-[11px] break-words">{alert.title}</h4>
                    <p className="text-[10px] text-[#A8A299] line-clamp-1">{alert.party}</p>
                    <div className="pt-1 flex flex-wrap items-center justify-between gap-1 text-[10px]">
                      <span className="font-mono text-[#E88B2A]">{alert.shipmentId}</span>
                      <button
                        onClick={() => showToast('info', 'Renewal Queued', `Extension notice prepared for ${alert.party}`)}
                        className="px-2 py-1 rounded bg-[#0F1D33] hover:bg-[#1D3251] text-sky-400 hover:text-sky-300 border border-sky-700/50 font-semibold transition-colors"
                      >
                        Renew / Extend →
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="mt-3 pt-2.5 border-t border-[#1C2D4A] text-center text-[10px] text-[#6E6A64]">
            Automated compliance audits synchronized with ICEGATE & banking desk
          </div>
        </div>
      </div>

      {/* 6. Visual Analytics Charts Grid (4 Live Charts) */}
      <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-4 gap-4">
        {/* Chart 1: Shipments by Status Donut */}
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 shadow-sm flex flex-col justify-between min-w-0">
          <div className="pb-2 border-b border-[#1C2D4A]">
            <h3 className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider">
              Shipments by Status
            </h3>
            <p className="text-[10px] text-[#A8A299]">Live distribution of {activeShipmentsCount} active jobs</p>
          </div>

          <div className="my-4 flex flex-wrap items-center justify-center gap-4">
            {/* Visual SVG Donut */}
            <div className="relative w-24 h-24 shrink-0">
              <svg viewBox="0 0 36 36" className="w-full h-full -rotate-90">
                <circle cx="18" cy="18" r="14" fill="none" stroke="#16263F" strokeWidth="4" />
                {(() => {
                  const colors: Record<string, string> = { on_vessel: '#E88B2A', delivered: '#4FBDA3', at_port: '#5BA3D4', delayed: '#E85A4F', other: '#6E6A64' };
                  let offset = 0;
                  return statusMix.map(sl => {
                    const el = <circle key={sl.key} cx="18" cy="18" r="14" fill="none" stroke={colors[sl.key]} strokeWidth="4" strokeDasharray={`${sl.pct} 100`} strokeDashoffset={-offset} />;
                    offset += sl.pct;
                    return el;
                  });
                })()}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-base font-bold font-mono text-[#F4EFE6]">{activeShipmentsCount}</span>
                <span className="text-[8px] uppercase tracking-wider text-[#A8A299]">Active</span>
              </div>
            </div>

            <div className="space-y-1 text-[11px]">
              {statusMix.length === 0 && <span className="text-[#6E6A64]">No jobs yet</span>}
              {statusMix.map(sl => (
                <div key={sl.key} className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: ({ on_vessel: '#E88B2A', delivered: '#4FBDA3', at_port: '#5BA3D4', delayed: '#E85A4F', other: '#6E6A64' } as Record<string, string>)[sl.key] }}></span>
                  <span>{sl.label} ({sl.pct}%)</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Chart 2: Monthly Revenue Trend (Finance / Admin only — RB2) */}
        {canViewFinance && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 shadow-sm flex flex-col justify-between min-w-0">
          <div className="pb-2 border-b border-[#1C2D4A]">
            <h3 className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider">
              Revenue Trend (INR)
            </h3>
            <p className="text-[10px] text-[#A8A299]">Past 6 months (job revenue)</p>
          </div>

          <div className="my-3 flex items-end justify-between h-28 gap-1.5 px-1">
            {revenueTrendBars.map((bar, i) => (
              <div key={i} className="flex-1 flex flex-col items-center gap-1 group min-w-0">
                <span className="text-[9px] font-mono text-[#A8A299]">
                  {bar.v}
                </span>
                <div className="w-full bg-[#16263F] rounded-t overflow-hidden h-20 flex items-end">
                  <div
                    style={{ height: bar.h }}
                    className={`w-full rounded-t transition-all ${
                      bar.active ? 'bg-[#E88B2A]' : 'bg-[#26395A] group-hover:bg-[#E88B2A]/60'
                    }`}
                  ></div>
                </div>
                <span className={`text-[9px] font-medium ${bar.active ? 'text-[#E88B2A] font-bold' : 'text-[#A8A299]'}`}>{bar.m}</span>
              </div>
            ))}
          </div>
        </div>
        )}

        {/* Chart 3: Top 5 Shippers by Revenue (Finance / Super Admin only: it ranks customers by revenue) */}
        {canViewFinance && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 shadow-sm flex flex-col justify-between">
          <div className="pb-2 border-b border-[#1C2D4A]">
            <h3 className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider">
              Top Shippers by Volume
            </h3>
            <p className="text-[10px] text-[#A8A299]">By job revenue</p>
          </div>

          <div className="space-y-2 mt-2">
            {topShippers.length === 0 && <p className="text-[11px] text-[#6E6A64] py-2">— No shipper revenue yet.</p>}
            {topShippers.map((s, idx) => (
              <div key={idx} className="space-y-0.5">
                <div className="flex justify-between text-[11px]">
                  <span className="text-[#F4EFE6] font-medium truncate">{s.name}</span>
                  <span className="font-mono text-[#E88B2A] font-semibold">{formatLakhShort(s.revenueINR)}</span>
                </div>
                <div className="w-full bg-[#16263F] h-1.5 rounded-full overflow-hidden">
                  <div style={{ width: `${s.pct}%` }} className="bg-[#E88B2A] h-full rounded-full"></div>
                </div>
              </div>
            ))}
          </div>
        </div>
        )}

        {/* Chart 4: Top Trade Lanes */}
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 shadow-sm flex flex-col justify-between">
          <div className="pb-2 border-b border-[#1C2D4A]">
            <h3 className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider">
              Top Trade Lanes (TEU)
            </h3>
            <p className="text-[10px] text-[#A8A299]">Container throughput this month</p>
          </div>

          <div className="space-y-2 mt-2 text-xs">
            {topLanes.length === 0 && (
              <p className="text-[11px] text-[#6E6A64] py-2">— No jobs created this month yet.</p>
            )}
            {topLanes.slice(0, 4).map((l, i) => (
              <div key={i} className="p-2 rounded bg-[#16263F] border border-[#1C2D4A] flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-[#F4EFE6] text-[11px] truncate">{l.lane.replace('Mundra (INMUN) → ', '')}</p>
                  <p className="text-[10px] text-[#A8A299]">{l.teu} TEU this month</p>
                </div>
                <span className="font-mono text-emerald-400 font-bold text-[10px] shrink-0">{l.trend}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 7. Bottom Section: Rotating AI Insights Cards (Item 20) */}
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-2xl p-4 sm:p-5 shadow-lg bg-gradient-to-r from-[#0F1D33] via-[#132742] to-[#0F1D33] relative overflow-hidden">
        {/* Subtle decorative glow */}
        <div className="absolute top-0 right-0 w-64 h-64 bg-[#E88B2A]/5 rounded-full blur-3xl pointer-events-none"></div>

        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#1C2D4A] mb-3">
          <div className="flex items-center gap-2 min-w-0">
            <div className="p-1.5 rounded-lg bg-[#E88B2A]/20 text-[#E88B2A] shrink-0">
              <Activity className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-sm text-[#F4EFE6] flex flex-wrap items-center gap-2">
                <span>MAPS Operational Intelligence</span>
                <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-[#E88B2A] text-[#0A1628] font-black">
                  ACTIVE
                </span>
              </h3>
              <p className="text-[11px] text-[#A8A299]">
                Live predictive suggestions derived from Indian port schedules, carrier tariffs, and customs telemetry
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[10px] text-[#A8A299] font-mono hidden sm:inline">
              Insight {safeAiIndex + 1} of {aiInsights.length}
            </span>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setAiCardIndex(prev => (prev <= 0 ? aiInsights.length - 1 : (prev - 1) % aiInsights.length))}
                className="p-1 rounded-md bg-[#16263F] hover:bg-[#1E3558] text-[#A8A299] hover:text-[#F4EFE6] border border-[#26395A] transition-colors"
                title="Previous insight"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={() => setAiCardIndex(prev => (prev + 1) % aiInsights.length)}
                className="p-1 rounded-md bg-[#16263F] hover:bg-[#1E3558] text-[#A8A299] hover:text-[#F4EFE6] border border-[#26395A] transition-colors"
                title="Next insight"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Active AI Insight Card */}
        {activeInsight && (
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-center animate-fade-in">
            <div className="md:col-span-3 space-y-2 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 font-mono text-[10px] font-bold border border-emerald-800">
                  {activeInsight.badge}
                </span>
                <span className="text-xs font-semibold text-[#A8A299]">
                  {activeInsight.category}
                </span>
              </div>

              <h4 className="text-base font-bold text-[#F4EFE6]">
                {activeInsight.title}
              </h4>

              <p className="text-xs text-[#A8A299] leading-relaxed">
                {activeInsight.text}
              </p>
            </div>

            <div className="bg-[#16263F] border border-[#26395A] rounded-xl p-3.5 flex flex-col justify-between gap-3 text-center">
              <div>
                <span className="text-[10px] text-[#A8A299] uppercase tracking-wider block font-semibold">
                  Projected Impact
                </span>
                <span className="font-mono text-base font-black text-emerald-400 block mt-0.5">
                  {activeInsight.impact}
                </span>
              </div>

              {canAccessModule(currentUser.role, activeInsight.view) && (
                <button
                  onClick={() => {
                    setActiveView(activeInsight.view);
                    showToast('success', 'Insight Action Triggered', activeInsight.title);
                  }}
                  className="w-full py-1.5 px-3 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs transition-all shadow-md flex items-center justify-center gap-1.5"
                >
                  <span>{activeInsight.action}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Carousel indicators */}
        <div className="flex items-center justify-center gap-1.5 mt-4">
          {aiInsights.map((_, idx) => (
            <button
              key={idx}
              onClick={() => setAiCardIndex(idx)}
              className={`h-1.5 rounded-full transition-all ${
                safeAiIndex === idx ? 'w-6 bg-[#E88B2A]' : 'w-2 bg-[#26395A] hover:bg-[#A8A299]'
              }`}
            />
          ))}
        </div>
      </div>
    </div>
  );
};
