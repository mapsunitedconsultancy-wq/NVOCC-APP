import { teuUnknownNote, jobTeuInfo } from '../../utils/equipmentMaster';
import { priorityStripText } from '../../lib/portNames';
import { mtoExpiryWarning, mtoExpired } from '../../lib/mtoRegistration';
import { personDisplayName } from '../../lib/userAdmin';
import { statusPillLabel } from '../../lib/trackingMilestones';
import { isActiveShipment } from '../../lib/jobPnl';
import React, { useState, useEffect, useMemo } from 'react';
import { computeMyTasks, openTaskLines, tasksForUser } from '../../lib/myTasks';
import { useDocMatch } from '../../lib/useDocMatch';
import { loadBoard, useCutoffBoard } from '../../lib/useCutoffBoard';
import { preloadLib } from '../../lib/useLib';
import { NextCutoffsCard } from '../../components/common/NextCutoffsCard';
import { useApp } from '../../context/AppContext';
import { formatINR } from '../../utils/formatters';
import {
  Ship,
  TrendingUp,
  AlertTriangle,
  CheckSquare,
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
import { computeJobPnl, getActiveTelemetry, getFleetShipments } from '../../lib/jobPnl';
import { makeRateFor } from '../../lib/moneyFacts';
import { buildPortfolioPulse, bookingsGrowth7d, carrierOnTimePercent, cutoffsMetPercent, formatLakhShort, formatPercentChange, currentMonthRevenue, monthlyRevenueTrend, newBookingsToday, teuGrowthMonthOnMonth, teuThisMonth, topLanesThisMonth, shipmentStatusMix, topShippersByRevenue } from '../../lib/dashboardMetrics';
import { buildActiveFleetContainers, countContainerRisk, sumContainerExposureINR } from '../../lib/containerFleet';
import { summarizeReceivables } from '../../lib/invoiceOverdue';
import { daysBetween, formatCutoffCountdown, getNow, getToday, getVoyageDateFlags, isBehindVoyageJob, parseCutoffDateTime, pickUpcomingCutoffs, validateCutoffsBeforeEtd } from '../../lib/time';
import { getFullPortLabel } from '../../utils/portUtils';
import { useJobTracking } from '../../lib/useJobTracking';
import { jobCarrierName } from '../../lib/trackingMilestones';
import { jobAttentionReasons } from '../../lib/jobAttention';
import { VesselPromptList, useNotYet, useVesselPrompts } from '../../components/common/StatusPrompts';
import { usePermission } from '../../utils/usePermission';
import { moduleShown } from '../../lib/moduleSwitches';
import { lazyNow } from '../../lib/lazyNow';
const SetupChecklistCard = React.lazy(() => import('./SetupChecklistCard'));
import { activeSailingCount, hubActiveSailingCount, buildLast24h, buildTodaysPriority, buildVesselTracker, docCompleteness, formatDashDate, formatDashDateTime, isRealLane, jobsWithCutoffs, type PriorityItem } from '../../lib/dashboardView';
import { marginNeedsCheck } from '../../lib/jobMarginView';
import {
  getTimeOfDayGreeting,
  formatFullDate,
  getSystemDate,
  addDays,
  formatDateStandard,
  formatSystemTime,
  getCurrentMonthName
} from '../../utils/systemClock';

// Fix 14 N6 (fix 15b X: lazyNow, so Today draws as soon as its code is here; see src/lib/lazyNow.ts)
const { Component: TodaySection, preload: loadTodaySection } = lazyNow(() => import('./TodaySection'));
// the cut-off code is already part of the app; hand it to the Dashboard's first pass so Today is not one redraw late
preloadLib(loadBoard);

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
    firmDetails, moduleSwitches,
    shipments,
    mbls,
    hbls,
    sailings,
    invoices, openingBalances,
    vendorBills,
    managedContainers,
    auditLogs,
    setActiveView,
    setViewParam,
    togglePinShipment,
    showToast,
    ddTariffs,
    shippingInstructions,
    deliveryOrders,
    vgmDeclarations,
    egmFilings,
    exchangeRates,
    agentTransactions,
  } = useApp();

  const canViewFinance = canViewFinancialMetrics(currentUser.role);
  // A2/A3: one status and in-transit rule for every screen
  const { trackingOf } = useJobTracking();

  const [feedFilter, setFeedFilter] = useState<'all' | 'port' | 'transit' | 'delayed' | 'attention'>('all');
  const [showAllFeed, setShowAllFeed] = useState(false);
  const [liveNow, setLiveNow] = useState<Date>(() => getSystemDate());
  const [aiCardIndex, setAiCardIndex] = useState(0);
  const [showAllTasks, setShowAllTasks] = useState(false);

  const { state: docState, match: docMatch, lib: docLib } = useDocMatch();
  // Fix 15b F1: "MSC ANNA 451W sailed? 6 jobs" on Today; the button opens the same question on the Sailing Hub
  const statusNotYet = useNotYet();
  const { vessels: statusAsks } = useVesselPrompts(statusNotYet.map);
  const perm = usePermission();
  const { board: cutoffBoard, now: cutoffNow, lib: cutoffLib } = useCutoffBoard();
  // Fix 15b X: fetch Today's code as soon as the Dashboard is on screen, so Today shows from the data already in this
  // browser instead of waiting behind the company data from the server (a race of a few ms decided 3 s of waiting)
  useEffect(() => { void loadTodaySection().catch(() => undefined); }, []);
  const cutoffsDue24 = useMemo(() => cutoffLib?.jobsDueWithin(cutoffBoard, cutoffNow, 24).length, [cutoffLib, cutoffBoard, cutoffNow]);
  const [ratesExpiring, setRatesExpiring] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (!canAccessModule(currentUser.role, 'quotation_pipeline')) return;
    let on = true;
    void import('../../services/rateRowsService').then(m => m.expiringRates(7)).then(r => { if (on && r.ok) setRatesExpiring(r.data.reduce((n, x) => n + x.count, 0)); }).catch(() => undefined);
    return () => { on = false; };
  }, [currentUser.role]);
  // D7: "My tasks today" — counts from the same module functions. Fleet built once (same as Container Control).
  const myTasks = useMemo(() => {
    const fleet = buildActiveFleetContainers(
      (shipments as any[]).filter(s => !s.deleted_at && !s.deletedAt && String(s.status || '').toLowerCase() !== 'cancelled') as any,
      managedContainers, ddTariffs as any, mbls as any[], hbls as any[], sailings as any[],
    );
    return openTaskLines(tasksForUser(computeMyTasks({
      sailings: sailings as any[], openingBalances: openingBalances as any,
      shipments, invoices, hbls, shippingInstructions: shippingInstructions as any, deliveryOrders: deliveryOrders as any,
      vgmDeclarations: vgmDeclarations as any, egmFilings: egmFilings as any, fleet, ddTariffs, now: getSystemDate(), cutoffsDue24, ratesExpiring,
      docDifferenceJobs: docLib?.jobsWithDifferencesSailing(docState, docMatch, getSystemDate()).map(x => x.jobId),
    }), currentUser)).filter(t => moduleShown(currentUser, t.view, moduleSwitches)); // Fix 15b S2: switched-off modules leave Today
  }, [moduleSwitches, currentUser, openingBalances, ratesExpiring, cutoffsDue24, docLib, docState, docMatch, shipments, invoices, hbls, shippingInstructions, deliveryOrders, vgmDeclarations, egmFilings, managedContainers, ddTariffs, mbls, sailings]);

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
  // Fix 11 C8 / F1: one company rate function for every conversion on this screen (no built-in rate)
  const rateFor = makeRateFor(invoices as any[], exchangeRates as any[]);
  // Same functions as Container Control, so both screens always show the same Urgent / Overdue counts
  // Fix 9 D2: with the company's own D&D rates, exactly as Container Control; At-Risk = Container Control overdue + critical
  // Fix 11 E6: the same fleet jobs as Container Control (unreturned import boxes included)
  const dashboardFleet = useMemo(() => buildActiveFleetContainers(getFleetShipments(shipments, managedContainers as any[]), managedContainers, ddTariffs, mbls, hbls, sailings as any[]), [shipments, managedContainers, ddTariffs, mbls, hbls, sailings]);
  const containerRisk = countContainerRisk(dashboardFleet, shipments, ddTariffs, { sailings: sailings as any[] });
  const exposureINR = sumContainerExposureINR(dashboardFleet, shipments, ddTariffs, { sailings: sailings as any[] });
  const atRiskCount = containerRisk.overdue + containerRisk.urgent;
  // One receivables rule shared with Invoicing (src/lib/invoiceOverdue.ts)
  const receivables = summarizeReceivables(invoices, undefined, openingBalances);
  const pendingInvoices = receivables.openInvoices;
  const pendingInvoicesTotal = receivables.openTotal;
  // Current calendar month only (IST), same rule as the MoM % next to it
  const { total: totalTeu, fcl: fclTeu, lcl: lclTeu, unknownBoxes: teuUnknownBoxes } = teuThisMonth(shipments);

  // Filtered live feed. Statuses come from the job's recorded events (same rule as every other screen).
  // Fix 9 D10: the live stream lists active jobs only (isActiveShipment), as the register shows them
  const filteredFeed = shipments.filter(s => {
    const view = trackingOf(s);
    if (!isActiveShipment(s) || view.status === 'delivered') return false;
    if (feedFilter === 'port') return view.status === 'at_port' || view.status === 'at_cfs' || view.status === 'customs_cleared';
    // A3: every job whose vessel has sailed and not yet arrived
    if (feedFilter === 'transit') return !s.deleted_at && view.inTransit;
    if (feedFilter === 'delayed') return s.status === 'delayed';
    // A4: only jobs that have at least one real reason to need attention
    if (feedFilter === 'attention') {
      return jobAttentionReasons(s, { hbls: hbls as any[], invoices: invoices as any[], containers: managedContainers as any[], now: getNow(), today: getToday(), shownStatus: view.status, sailings: sailings as any[], ddTariffs: ddTariffs as any[], shipments: shipments as any[] }).length > 0;
    }
    return true;
  });

  const formatPortShort = (portName: string) =>
    (portName || '').replace(/\s*\([^)]*\)/g, '').trim() || portName;

  const displayedFeed = showAllFeed ? filteredFeed : filteredFeed.slice(0, 4);

  // The revenue card and the trend chart's last bar both come from monthlyRevenueTrend (one calculation)
  const monthRevenue = currentMonthRevenue(shipments, invoices, vendorBills, getToday(), rateFor);
  const revenueTrendBars = (() => {
    const months = monthlyRevenueTrend(shipments, invoices, vendorBills, getToday(), 6, rateFor);
    const maxVal = Math.max(...months.map(m => m.valueINR), 0);
    return months.map((m, i) => ({
      m: m.label,
      h: maxVal > 0 ? `${Math.max(4, Math.round((m.valueINR / maxVal) * 100))}%` : '0%',
      v: formatLakhShort(m.valueINR),
      active: i === months.length - 1
    }));
  })();
  const statusMix = shipmentStatusMix(shipments, s => trackingOf(s).status);
  const topShippers = topShippersByRevenue(shipments, invoices, vendorBills, 5, rateFor);
  const bookingsGrowthLabel = formatPercentChange(bookingsGrowth7d(shipments));
  // G5: jobs created in the last 7 days, same window as the growth figure
  const jobsLast7d = shipments.filter(s => {
    const d = new Date(s.createdDate);
    if (isNaN(d.getTime())) return false;
    const age = Math.floor((getToday().getTime() - d.getTime()) / 86400000);
    return age >= 0 && age < 7;
  }).length;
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

    // Round 11c (C8): cut-offs belong to export jobs; an import job never shows a CY / VGM / SI / Doc countdown
    jobsWithCutoffs(shipments)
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
  const topLanes = topLanesThisMonth(shipments, invoices, vendorBills, getToday(), 20, rateFor).filter(isRealLane).slice(0, 5).map(l => ({
    lane: `${getFullPortLabel(l.polName, l.polCode)} (${l.polCode}) → ${getFullPortLabel(l.podName, l.podCode)} (${l.podCode})`,
    teu: l.teu,
    revenue: l.revenue,
    trend: `${l.teu} TEU`,
  }));

  // Vessel ETA Tracker: import arrivals (or, when there is no import job, upcoming export sailings), sorted by date
  const vesselTracker = buildVesselTracker(shipments, getToday(), 6, { carrierOf: j => jobCarrierName(j, mbls as any[], hbls as any[], sailings as any[]), statusOf: j => trackingOf(j).statusLabel });


  // B14: one shared predicate (isBehindVoyageJob) for "pre-sail on a departed voyage" — Dashboard and Intelligence agree.
  // Fix 11 C1: both checks read the status the screens show (trackingOf), not the stored one
  const behindVoyageJobs = activeShipmentsList.filter(s => isBehindVoyageJob({ ...s, status: trackingOf(s).status } as any, sailings));
  const arrivalNotUpdatedJobs = activeShipmentsList.filter(s => getVoyageDateFlags({ ...s, status: trackingOf(s).status } as any, sailings).arrivalNotUpdated);
  const pendingLeoShipments = activeShipmentsList.filter(
    s => s.status !== 'sailed' && s.status !== 'discharged' && Boolean(s.shippingBillNo) && !s.leoDate
  );
  const delayedShipments = activeShipmentsList.filter(s => s.status === 'delayed');
  const cutoffViolationJobs = activeShipmentsList.filter(
    s => validateCutoffsBeforeEtd(s.etd, { cyCutoff: s.cyCutoff, siCutoff: s.siCutoff, vgmCutoff: s.vgmCutoff, docCutoff: s.docCutoff }).length > 0
  );

  // Live Activity Summary Card: only the last 24 hours, from real records
  const last24hSummary = buildLast24h({
    auditLogs,
    invoices,
    shipments,
    now: getNow(),
    cutoffsMetPercent: cutoffsMetPercent(shipments),
  });
  const todaysPriority: PriorityItem[] = buildTodaysPriority({ shipments, invoices, now: getNow(), today: getToday(), statusOf: (j: any) => trackingOf(j).status });

  // Live Good to know derived strictly from database records
  const aiInsights = (() => {
    const items: Array<{ category: string; badge: string; title: string; text: string; impact: string; action: string; view: string; param?: string }> = [];

    if (behindVoyageJobs.length > 0) {
      const n = behindVoyageJobs.length;
      items.push({
        category: 'Job status and voyage',
        badge: 'Sailed?',
        title: `${n} active ${n === 1 ? 'job' : 'jobs'} not marked as sailed, but the vessel has left`,
        text: `${behindVoyageJobs.map(j => j.id).slice(0, 3).join(', ')} are not marked as sailed, but their vessel has left. Open each job and update it.`,
        impact: `${n} ${n === 1 ? 'Job' : 'Jobs'} ${n === 1 ? 'Needs' : 'Need'} an update`,
        action: 'Review Shipments',
        view: 'shipments',
        param: `filter:ids:${behindVoyageJobs.map(j => j.id).join(',')}`,
      });
    }

    if (arrivalNotUpdatedJobs.length > 0) {
      const n = arrivalNotUpdatedJobs.length;
      items.push({
        category: 'Job status and voyage',
        badge: 'Arrived?',
        title: `${n} active ${n === 1 ? 'job' : 'jobs'} past voyage ETA with arrival not updated`,
        text: `${arrivalNotUpdatedJobs.map(j => j.id).slice(0, 3).join(', ')} are past the voyage ETA but no arrival is recorded. Open each job to update the arrival.`,
        impact: `${n} ${n === 1 ? 'Job' : 'Jobs'} ${n === 1 ? 'Needs' : 'Need'} an arrival date`,
        action: 'Review Shipments',
        view: 'shipments',
        param: `filter:ids:${arrivalNotUpdatedJobs.map(j => j.id).join(',')}`,
      });
    }

    if (cutoffViolationJobs.length > 0) {
      const n = cutoffViolationJobs.length;
      items.push({
        category: 'Cut-off dates',
        badge: 'Check dates',
        title: `${n} ${n === 1 ? 'shipment has' : 'shipments have'} a cut-off later than the ETD`,
        text: `Check the CY, SI, VGM and document cut-offs against the ETD on ${cutoffViolationJobs.map(j => j.id).slice(0, 3).join(', ')}.`,
        impact: `${n} Date ${n === 1 ? 'Conflict' : 'Conflicts'}`,
        action: 'Open the jobs',
        view: 'shipments',
        param: `filter:ids:${cutoffViolationJobs.map(j => j.id).join(',')}`,
      });
    }

    // Money insights (overdue receivables, revenue) are for Finance and Super Admin only. Operations never sees them.
    const overdueInvoicesList = receivables.overdueInvoices;
    if (canViewFinance && overdueInvoicesList.length > 0) {
      const n = overdueInvoicesList.length;
      const overdueSum = overdueInvoicesList.reduce((sum, i) => sum + i.balanceDue, 0);
      items.push({
        category: 'Money to collect',
        badge: 'Overdue',
        title: `${n} overdue tax ${n === 1 ? 'invoice' : 'invoices'} not paid yet`,
        text: `Owed by ${overdueInvoicesList.map(i => i.billToPartyName).slice(0, 2).join(', ')}. Prepare reminders in Invoicing > Outstanding.`,
        impact: `${formatINR(overdueSum)} Due`,
        action: 'Open Invoicing',
        view: 'invoicing',
      });
    }

    const pulse = buildPortfolioPulse({
      canViewFinance,
      activeShipments: activeShipmentsCount,
      activeBoxes: activeBoxesCount,
      // Fix 9 E8: with saved sailings, counted like the Sailing Hub; else the vessel voyages of the active jobs
      activeSailings: (sailings || []).some(s => !(s as any).deleted_at) ? hubActiveSailingCount(sailings as any[]) : activeSailingCount(activeShipmentsList),
      openInvoices: pendingInvoices.length,
      openInvoicesTotalText: formatINR(pendingInvoicesTotal),
      revenueText: formatINR(monthRevenue),
      savedSailings: (sailings || []).filter(s => !(s as any).deleted_at).length,
    });
    items.push({
      category: 'Containers',
      badge: 'Now',
      title: `${activeShipmentsCount} active shipments with ${activeBoxesCount} containers`,
      text: pulse.text,
      impact: pulse.impact,
      action: 'Open Shipments',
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

  const getCarrierReliability = (carrierName: string) => {
    const pct = carrierOnTimePercent(shipments, carrierName);
    return pct === null ? 'No data yet' : `${pct}% On-Time`;
  };

  const getDocCompleteness = (shipment: any) => docCompleteness(shipment, { hbls: hbls as any[], invoices: invoices as any[] });

  const getProfitabilityBadge = (pnl: { totalRevenueINR: number; marginINR: number; marginPercent: number; awaitingRebill?: boolean }) => {
    const { marginINR, marginPercent } = pnl;
    // D7: every invoice of the job is credited and nothing was billed again: no margin figure
    if (pnl.awaitingRebill) {
      return { label: 'Invoice credited — re-bill needed', badgeClass: 'bg-amber-950 text-amber-300 border-amber-700/60', dotClass: 'bg-amber-400', check: false };
    }
    const label = `${formatINR(marginINR)} (${marginPercent}%)`;
    if (marginNeedsCheck(pnl)) {
      return { label, badgeClass: 'bg-rose-950 text-rose-300 border-rose-700/60', dotClass: 'bg-rose-400', check: true };
    }
    if (marginPercent >= 18) {
      return { label, badgeClass: 'bg-emerald-950 text-emerald-300 border-emerald-700/60', dotClass: 'bg-emerald-400', check: false };
    }
    if (marginPercent >= 10) {
      return { label, badgeClass: 'bg-amber-950 text-amber-300 border-amber-700/60', dotClass: 'bg-amber-400', check: false };
    }
    return { label, badgeClass: 'bg-rose-950 text-rose-300 border-rose-700/60', dotClass: 'bg-rose-400', check: false };
  };

  return (
    <div className="space-y-6">
      {/* 1. Greeting Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-[#F4EFE6]">
              Dashboard
            </h1>
          </div>
          <p className="text-xs text-[#A8A299] mt-0.5 break-words">
            {getTimeOfDayGreeting()}, <strong className="text-[#F4EFE6]" data-greeting-name>{personDisplayName(currentUser.name, currentUser.email)}</strong> • {formatFullDate(liveNow)} • <span className="font-mono text-[#F4EFE6]">{formatSystemTime(liveNow, true)}</span>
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

      {/* Fix 15b E4: setup checklist for a new company (Super Admin and Finance: who can change settings or see money) */}
      {(perm.can('settings.edit') || perm.can('finance.view')) && (
        <React.Suspense fallback={null}><SetupChecklistCard /></React.Suspense>
      )}

      {/* D14: DG Shipping MTO registration expiry warning (30 days out) / expired block notice */}
      {(() => {
        const mtoMsg = mtoExpiryWarning(firmDetails as any, getSystemDate());
        if (!mtoMsg) return null;
        const expired = mtoExpired(firmDetails as any, getSystemDate());
        return (
          <div data-mto-warning className={`rounded-xl p-2.5 sm:px-4 text-xs font-semibold flex items-center gap-2 border ${expired ? 'bg-rose-950/60 border-rose-700 text-rose-200' : 'bg-amber-950/50 border-amber-700 text-amber-200'}`}>
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{mtoMsg}</span>
          </div>
        );
      })()}

      {/* Fix 14 N6: Today. The rest of the dashboard stays below as it was; "My tasks today" is its last card */}
      <React.Suspense fallback={<div className="h-40 rounded-xl bg-[#0D1B2E] border border-[#26395A] animate-pulse" aria-label="Reading today's work" />}>
        {cutoffLib && <TodaySection board={cutoffBoard} now={cutoffNow} fleet={dashboardFleet} />}
      </React.Suspense>

      {canAccessModule(currentUser.role, 'sailing_hub') && (
        <VesselPromptList vessels={statusAsks} onMark={v => { setActiveView('sailing_hub'); setViewParam(`ask:${v.kind}:${v.sailingId}`); }} onNotYet={v => statusNotYet.say('vessel', v.sailingId)} />
      )}

      {/* D7: My tasks today — counts from the same module functions; each line opens its screen */}
      <div data-my-tasks className="bg-[#0D1B2E] border border-[#26395A] rounded-xl p-3 sm:px-4 shadow-sm space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-bold text-sm text-[#F4EFE6] flex items-center gap-1.5"><CheckSquare className="w-4 h-4 text-[#E88B2A]" /> My tasks today</h2>
          {myTasks.length > (showAllTasks ? 0 : 4) && (
            <button data-my-tasks-toggle onClick={() => setShowAllTasks(v => !v)} className="text-[11px] font-semibold text-[#E88B2A] hover:underline">
              {showAllTasks ? 'Show less' : `View all (${myTasks.length})`}
            </button>
          )}
        </div>
        {myTasks.length === 0 ? (
          <p className="text-[11px] text-[#6E6A64]" data-my-tasks-empty>Nothing due right now. New tasks appear here as jobs move.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
            {(showAllTasks ? myTasks : myTasks.slice(0, 6)).map(t => (
              <button
                key={t.key}
                data-my-task={t.key}
                onClick={() => { setActiveView(t.view); if (t.param) setViewParam(t.param); }}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] text-left text-[11px]"
              >
                <span className="text-[#F4EFE6]">{t.label}{t.hint ? ` · ${t.hint}` : ''}</span>
                <span className="font-mono font-bold text-[#E88B2A] shrink-0">{t.count}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {canAccessModule(currentUser.role, 'sailing_hub') && <NextCutoffsCard board={cutoffBoard} ready={Boolean(cutoffLib)} onOpen={key => { setActiveView('sailing_hub'); setViewParam(`tab:cutoffs${key ? `:${key}` : ''}`); }} />}

      {/* 2. Today's Priority: built only from real records (cut-offs within 48h, EGM due, overdue invoices) */}
      <div data-todays-priority className="bg-[#0D1B2E] border border-[#26395A] rounded-xl p-2.5 sm:px-4 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-amber-500/20 text-[#E88B2A] font-bold text-[11px] uppercase tracking-wider shrink-0 border border-amber-500/40">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>Today's Priority</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] min-w-0 flex-1 lg:justify-end">
          {todaysPriority.length === 0 && (
            <span data-priority-empty className="text-[#A8A299] px-2.5 py-1">Nothing urgent today</span>
          )}
          {todaysPriority.map((item, idx) => (
            <div
              key={`${item.kind}-${idx}`}
              onClick={() => {
                if (item.view === 'invoicing' ? canAccessModule(currentUser.role, 'invoicing') : canAccessModule(currentUser.role, 'shipments')) {
                  setActiveView(item.view === 'egm_filing' ? 'shipments' : item.view);
                  if (item.jobId) setViewParam(item.jobId);
                }
              }}
              className="flex flex-wrap items-center gap-1.5 bg-[#16263F] hover:bg-[#1E3558] px-2.5 py-1 rounded-lg border border-[#26395A] cursor-pointer transition-colors max-w-full"
            >
              {item.kind === 'cutoff' ? <Clock className="w-3.5 h-3.5 text-rose-400 shrink-0" /> : item.kind === 'egm' ? <FileCheck className="w-3.5 h-3.5 text-sky-400 shrink-0" /> : <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
              <span className="text-[#F4EFE6] font-semibold">{item.text}</span>
            </div>
          ))}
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
              {jobsLast7d} {jobsLast7d === 1 ? 'job' : 'jobs'} · last 7 days
            </span>
          </div>
          <p className="text-[9.5px] text-[#6E6A64] mt-1">Active ocean jobs</p>
        </div>

        {/* KPI 2: Container Control Module 16 */}
        <div
          onClick={() => { if (canAccessModule(currentUser.role, 'container_control')) setActiveView('container_control'); }}
          className="bg-[#0F1D33] border border-teal-800/60 rounded-xl p-3 hover:border-teal-400 transition-all cursor-pointer group shadow-sm bg-gradient-to-br from-[#0F1D33] to-teal-950/25 min-w-0"
        >
          <div className="flex flex-wrap items-center justify-between gap-x-1 gap-y-0.5 text-teal-300">
            <span className="text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 whitespace-nowrap">
              <Boxes className="w-3.5 h-3.5 text-teal-400 shrink-0" />
              <span>Container Control</span>
            </span>
            <span className="text-[9px] px-1 py-0.2 rounded font-extrabold uppercase bg-teal-950 text-teal-300 border border-teal-800 shrink-0">
              Now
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
                : (atRiskCount > 0 ? `${atRiskCount} ${atRiskCount === 1 ? 'box needs' : 'boxes need'} attention` : '— nothing at risk')}
            </span>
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
          <p className="text-[9.5px] text-[#6E6A64] mt-1">This month's jobs</p>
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
          {teuUnknownBoxes > 0 && <p data-teu-unknown className="text-[9.5px] text-amber-400 mt-0.5">{teuUnknownNote(teuUnknownBoxes)}</p>}
        </div>
      </div>

      {/* 4. Round 11c (E1): each column stacks its own cards, so a tall card on one side never leaves a gap on the other */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 items-start">
        <div data-dash-col="left" className="xl:col-span-2 flex flex-col gap-5 min-w-0">
        <div data-dash-card="feed" className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 shadow-sm flex flex-col min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-[#1C2D4A]">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <h2 className="text-sm font-bold text-[#F4EFE6] uppercase tracking-wider flex items-center gap-1.5">
                <Ship className="w-4 h-4 text-[#E88B2A] shrink-0" />
                <span>Active shipments</span>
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
          {displayedFeed.length === 0 && (
            <p data-dash-empty="feed" className="mt-4 p-6 text-center text-xs text-[#A8A299] bg-[#16263F]/50 border border-[#1C2D4A] rounded-xl">
              {shipments.length === 0 ? 'No data yet. Create your first booking to see live shipments here.' : 'No shipments match this filter.'}
            </p>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 mt-3.5">
            {displayedFeed.map(shipment => {
              // The carrier shown on the dashboard card comes from the job's MBL / shipping line when linked
              const mblCarrierName = jobCarrierName(shipment, mbls as any[], hbls as any[], sailings as any[]);
              const carrierBadge = getCarrierBadge(mblCarrierName);
              const carrierRel = getCarrierReliability(mblCarrierName);
              const docComp = getDocCompleteness(shipment);
              const jobPnl = computeJobPnl(shipment, invoices, vendorBills, rateFor, { agentTx: agentTransactions as any[] });
              const profitBadge = getProfitabilityBadge(jobPnl);

              // Journey Day computed strictly from actual departure (ATD) and IST getToday(); hidden if no ATD
              const journey = (() => {
                if (!shipment.atd || !String(shipment.atd).trim()) return null;
                const rawElapsed = daysBetween(shipment.atd, getToday());
                const spanFromDates = shipment.eta ? daysBetween(shipment.atd, shipment.eta) : 0;
                if (!(spanFromDates > 0)) return null; // no ETA: the length of the voyage is not known, so no "day x of y"
                const totalDays = spanFromDates;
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
                          <StatusPill status={trackingOf(shipment).status} label={statusPillLabel(trackingOf(shipment))} size="xs" pulse={shipment.status === 'on_vessel' || shipment.status === 'delayed'} />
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
                        <span className="font-mono shrink-0 text-[#F4EFE6] whitespace-nowrap">ETA: {formatDashDate(shipment.eta) || 'Not set'}</span>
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
                        {profitBadge.check && (
                          <span data-check-margin className="text-[9px] font-bold uppercase text-rose-300">Check margin</span>
                        )}
                      </div>
                      )}

                      <div className="p-2 rounded-lg bg-[#0F1D33] border border-[#26395A] flex flex-col justify-between gap-0.5 min-w-0">
                        <span className="text-[9px] uppercase tracking-wider text-[#A8A299] font-semibold">Reliability</span>
                        <span className="text-[#F4EFE6] font-bold font-mono break-words">
                          {carrierRel}
                        </span>
                      </div>

                      <div className="p-2 rounded-lg bg-[#0F1D33] border border-[#26395A] flex flex-col justify-between gap-0.5 min-w-0">
                        <span className="text-[9px] uppercase tracking-wider text-[#A8A299] font-semibold">Records ready</span>
                        <span className="font-mono text-sky-400 font-bold break-words">
                          {docComp.count}/{docComp.total} ({docComp.pct}%)
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Card Bottom: Container & Operator */}
                  <div className="pt-2 border-t border-[#1C2D4A] flex flex-wrap items-center justify-between gap-1.5 text-[10px] text-[#A8A299]">
                    <span className="font-mono break-words">
                      {shipment.containers[0]
                        ? `${shipment.containers[0].containerNumber || 'Container no. pending'}${shipment.containers[0].equipmentType ? ` • ${shipment.containers[0].equipmentType}` : ''}${shipment.containers.length > 1 ? ` +${shipment.containers.length - 1}` : ''}`
                        : 'No containers yet'}
                    </span>
                    <span className="flex items-center gap-1 font-sans shrink-0">
                      {shipment.jobType}{shipment.serviceType ? ` • ${shipment.serviceType}` : ''}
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
        {/* Round 11c (C8, E4): the tracker's title says what it lists; dates in one format; sorted by date */}
        <div data-dash-card="vessel-tracker" className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 shadow-sm min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#1C2D4A]">
            <div>
              <h3 className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider flex items-center gap-1.5">
                <Anchor className="w-4 h-4 text-sky-400" />
                {vesselTracker.title}
              </h3>
              <p className="text-[10px] text-[#A8A299]">
                {vesselTracker.mode === 'import'
                  ? 'Import vessels from your own jobs, nearest ETA first'
                  : vesselTracker.mode === 'export'
                  ? 'No import arrivals yet. Upcoming export sailings from your own jobs, nearest ETD first'
                  : 'From your own jobs'}
              </p>
            </div>
            <span className="text-[10px] text-sky-300 font-mono bg-sky-950 px-2 py-0.5 rounded border border-sky-800">
              {vesselTracker.rows.length} {vesselTracker.rows.length === 1 ? 'Vessel' : 'Vessels'}
            </span>
          </div>

          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[620px]">
              <thead className="bg-[#16263F] text-[#A8A299] font-semibold border-b border-[#26395A]">
                <tr>
                  <th className="p-2.5">Vessel & Voyage</th>
                  <th className="p-2.5">Shipping Line</th>
                  <th className="p-2.5">{vesselTracker.dateLabel} (Port)</th>
                  <th className="p-2.5">Status</th>
                  <th className="p-2.5 text-right">Linked Job</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C2D4A] font-mono">
                {vesselTracker.rows.length === 0 && (
                  <tr><td colSpan={5} className="p-4 text-center text-[11px] text-[#6E6A64] font-sans">No data yet. Vessels appear here when your jobs have a vessel and an {vesselTracker.dateLabel}.</td></tr>
                )}
                {vesselTracker.rows.map((v, i) => (
                  <tr key={`${v.jobId}-${i}`} className="hover:bg-[#16263F]/50 transition-colors">
                    <td className="p-2.5 font-bold text-[#F4EFE6]">
                      {v.vessel || 'Vessel not set'} {v.voyage && <span className="text-[#A8A299] font-normal">({v.voyage})</span>}
                      <span className="text-[10px] text-[#6E6A64] block font-sans">{v.teu} TEU</span>
                    </td>
                    <td className="p-2.5 font-sans">{v.line ? getCarrierBadge(v.line) : <span className="text-[#6E6A64]">Not set</span>}</td>
                    <td className="p-2.5 text-[#E88B2A] font-semibold whitespace-nowrap">
                      {v.date}
                      <span className="text-[10px] text-[#A8A299] block font-sans font-normal">{v.port || 'Port not set'}</span>
                    </td>
                    <td className="p-2.5 font-sans">
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#16263F] text-[#F4EFE6] border border-[#26395A] whitespace-nowrap">{v.status || 'Status not set'}</span>
                    </td>
                    <td className="p-2.5 text-right">
                      <button
                        onClick={() => { setActiveView('shipments'); setViewParam(v.jobId); }}
                        className="font-bold text-[#E88B2A] hover:underline"
                      >
                        {v.jobId}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        </div>

        {/* Right Column: Quick Actions, Expanded Port Cutoffs (Item 19) & Last 24h Summary (Item 15) */}
        <div data-dash-col="right" className="flex flex-col gap-5 min-w-0">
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
                  <span className="block text-xs font-semibold text-[#F4EFE6] leading-tight">Shipment</span>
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
                  <span className="block text-[10px] text-[#A8A299] mt-0.5">GST tax invoice</span>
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
                    {item.cutoffType}: <span className="whitespace-nowrap">{formatDashDateTime(item.deadline)}</span>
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
              <span className="px-1.5 py-0.5 rounded bg-[#16263F] text-[#A8A299] font-mono text-[10px] shrink-0">
                Last 24 hours
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <div className="bg-[#16263F] p-2 rounded-lg border border-[#26395A] min-w-0">
                <span className="text-[10px] text-[#A8A299] block">Ops Executed</span>
                <span className="font-mono font-bold text-sm sm:text-base text-[#F4EFE6] break-words">{last24hSummary.actions} {last24hSummary.actions === 1 ? 'Action' : 'Actions'}</span>
              </div>
              <div className="bg-[#16263F] p-2 rounded-lg border border-[#26395A] min-w-0">
                <span className="text-[10px] text-[#A8A299] block">Cutoffs Met</span>
                <span className="font-mono font-bold text-sm sm:text-base text-emerald-400 break-words">{last24hSummary.cutoffsMetPercent === null ? 'No data yet' : `${last24hSummary.cutoffsMetPercent}% On-Time`}</span>
              </div>
              {canViewFinance && (
              <div className="bg-[#16263F] p-2 rounded-lg border border-[#26395A] min-w-0">
                <span className="text-[10px] text-[#A8A299] block">Invoiced (Last 24h)</span>
                <span className="font-mono font-bold text-sm sm:text-base text-[#E88B2A] break-words block">{formatINR(last24hSummary.invoicedINR)}<span className="block text-[10px] text-[#A8A299] font-sans font-normal">{last24hSummary.invoicesRaised} {last24hSummary.invoicesRaised === 1 ? 'invoice' : 'invoices'} in past 24h</span></span>
              </div>
              )}
              <div className="bg-[#16263F] p-2 rounded-lg border border-[#26395A] min-w-0">
                <span className="text-[10px] text-[#A8A299] block">New Bookings</span>
                <span className="font-mono font-bold text-sm sm:text-base text-sky-400 break-words">{last24hSummary.newBookings === 0 ? 'None yet' : `+${last24hSummary.newBookings} New`}</span>
              </div>
            </div>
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
            <p className="text-[10px] text-[#A8A299]">Split of {activeShipmentsCount} active jobs</p>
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
            {topShippers.length === 0 && <p className="text-[11px] text-[#6E6A64] py-2">No data yet. Shippers appear here after invoices are raised.</p>}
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
              <p className="text-[11px] text-[#6E6A64] py-2">No data yet. Lanes appear when jobs are created this month.</p>
            )}
            {topLanes.slice(0, 4).map((l, i) => (
              <div key={i} className="p-2 rounded bg-[#16263F] border border-[#1C2D4A] flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-[#F4EFE6] text-[11px] break-words" title={l.lane}>{l.lane}</p>
                  <p className="text-[10px] text-[#A8A299]">{l.teu} TEU this month</p>
                </div>
                <span className="font-mono text-emerald-400 font-bold text-[10px] shrink-0">{l.trend}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 7. Bottom Section: Rotating AI Insights Cards (Item 20) */}
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 sm:p-5 shadow-sm bg-gradient-to-r from-[#0F1D33] via-[#132742] to-[#0F1D33] relative overflow-hidden">
        {/* Subtle decorative glow */}
        <div className="absolute top-0 right-0 w-64 h-64 bg-[#E88B2A]/5 rounded-full blur-3xl pointer-events-none"></div>

        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#1C2D4A] mb-3">
          <div className="flex items-center gap-2 min-w-0">
            <div className="p-1.5 rounded-lg bg-[#E88B2A]/20 text-[#E88B2A] shrink-0">
              <Activity className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-sm text-[#F4EFE6] flex flex-wrap items-center gap-2">
                <span>Good to know</span>
              </h3>
              <p className="text-[11px] text-[#A8A299]">
                Notes built from your own jobs, invoices and cut-offs
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[10px] text-[#A8A299] font-mono hidden sm:inline">
              {safeAiIndex + 1} of {aiInsights.length}
            </span>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setAiCardIndex(prev => (prev <= 0 ? aiInsights.length - 1 : (prev - 1) % aiInsights.length))}
                className="p-1 rounded-md bg-[#16263F] hover:bg-[#1E3558] text-[#A8A299] hover:text-[#F4EFE6] border border-[#26395A] transition-colors"
                title="Previous note"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={() => setAiCardIndex(prev => (prev + 1) % aiInsights.length)}
                className="p-1 rounded-md bg-[#16263F] hover:bg-[#1E3558] text-[#A8A299] hover:text-[#F4EFE6] border border-[#26395A] transition-colors"
                title="Next note"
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
                  In short
                </span>
                <span className="font-mono text-base font-black text-emerald-400 block mt-0.5">
                  {activeInsight.impact}
                </span>
              </div>

              {canAccessModule(currentUser.role, activeInsight.view) && (
                <button
                  onClick={() => {
                    setActiveView(activeInsight.view);
                    // G5: the register opens filtered to the jobs the card counts
                    if (activeInsight.param) setViewParam(activeInsight.param);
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
              aria-label={`Show card ${idx + 1}`}
              className={`h-1.5 rounded-full transition-all relative after:absolute after:-inset-x-0.5 after:-inset-y-2.5 after:content-[""] ${
                safeAiIndex === idx ? 'w-6 bg-[#E88B2A]' : 'w-2 bg-[#26395A] hover:bg-[#A8A299]'
              }`}
            />
          ))}
        </div>
      </div>
    </div>
  );
};
