import { Shown } from '../../components/common/EmptyList';
import { buildFreeTime, nearFreeTimeEnd } from '../../lib/freeTime';
import { trackingUrlOf, useJobTrackingToken } from '../../lib/useTrackingLink';
import { partyWhatsAppNumber } from '../../lib/waNumber';
import { useOpenRecord } from '../../utils/useOpenRecord';
import { numberKey } from '../../lib/globalSearch';
import React, { useState, useMemo, useEffect } from 'react';
import { carrierFilterOptions, matchesCarrier } from '../../lib/carrierOptions';
import { useApp } from '../../context/AppContext';
import {
  ManagedContainer,
  LifecycleStage,
  RiskLevel,
  CFSTariff,
  CFS_TARIFF_MASTER,
  calculateCFSCharges,
  WHATSAPP_ALERT_TEMPLATES,
  fillWhatsAppTemplate,
  pickDdAlertTemplateId,
  CONTAINER_CONTROL_PRICING_PLANS
} from '../../data/container-control';
import {
  Boxes,
  Clock,
  AlertTriangle,
  ShieldCheck,
  Search,
  Filter,
  Plus,
  ArrowRight,
  ExternalLink,
  MapPin,
  CheckCircle2,
  RefreshCw,
  FileText,
  DollarSign,
  Download,
  MessageSquare,
  QrCode,
  Calendar,
  Layers,
  ChevronRight,
  LayoutGrid,
  Table as TableIcon,
  Check,
  FileSpreadsheet,
  Send,
  Eye,
  Sliders,
  PhoneCall,
  Coins,
  TrendingUp,
  Percent,
  CheckSquare,
  Square,
  X,
  Mail
} from 'lucide-react';
import { EmailDraftModal } from '../../components/common/EmailDraftModal';
import { formatINR, validateISO6346 } from '../../utils/formatters';
import { auditTimeText, formatDateStandard, getSystemDateISO } from '../../utils/systemClock';
import { getToday } from '../../lib/time';
import { requestJobTab } from '../../lib/jobTab';
import { jobNumberOf } from '../../lib/jobNumber';
import { canAccessModule } from '../../utils/rbac';
import { computeDnD, ddDirectionLabel, getDdExchangeRate, yardStayDays, yardStayText } from '../../lib/ddTariffs';
import { advanceStageOptions, ALL_STAGES_IN_ORDER, formatStageTimestampDisplay, jobStatusAheadLabel } from '../../lib/containerStageSync';
import { shortCarrierName } from '../../lib/carrierLabel';
import { DdTariffManager } from '../../components/container-control/DdTariffManager';
import { auditContainerFleetAnomalies } from '../../lib/iso6346';
import { getActiveTelemetry, getFleetShipments } from '../../lib/jobPnl';
import { demoOnly, isNewTenantWorkspace } from '../../lib/tenantWorkspace';
import { buildActiveFleetContainers, containerPartyName, ddAccruedText, ddGroupOf, fleetRowDnD, stageDaysText, summarizeFleetRisk } from '../../lib/containerFleet';
import { jobCarrierScac } from '../../lib/trackingMilestones';
import { EirEntryModal } from '../../components/container-control/EirEntryModal';
import { WhatsAppPreviewModal } from '../../components/common/WhatsAppPreviewModal';
import { AddContainerModal } from '../../components/container-control/AddContainerModal';
import { BulkImportContainersModal } from '../../components/container-control/BulkImportContainersModal';
import { ContainerInvoiceModal } from '../../components/container-control/ContainerInvoiceModal';
import { CreateDdInvoiceButton, DdBoxesToBill, DdInvoicesList } from '../../components/container-control/DdBillingPanel';
import { ContainerDetailsEditor, EmptyStockPanel, useEmptyStock } from '../../components/container-control/EmptyStockPanel';
import { ddBillingClocks, ddBillingText, ddBoxBilling, ddInvoiceList } from '../../lib/ddInvoice';
import { PublicContainerTrackingView } from '../../components/container-control/PublicContainerTrackingView';
import { boxStageGate } from '../../lib/boxStageGate';
import { can } from '../../utils/rbac';

const FreeTimePanel = React.lazy(() => import('../../components/container-control/FreeTimePanel'));

export const ContainerControlPage: React.FC = () => {
  const {
    managedContainers,
    updateContainerStage,
    sendContainerWhatsAppAlert,
    saveCfsChargeToShipment,
    containerControlInvoices,
    markContainerInvoicePaid,
    customerLedgers,
    shipments,
    setActiveView,
    setViewParam,
    viewParam,
    showToast,
    currentUser,
    setActivePrintDoc,
    mbls,
    hbls,
    vgmDeclarations,
    sailings,
    deliveryOrders,
    ddTariffs,
    firmDetails,
    invoices,
    parties,
    dgShipments
  } = useApp();
  const mayOpenJobs = canAccessModule(currentUser?.role as any, 'shipments');

  // Active top-level sub-module tab
  const [activeTab, setActiveTab] = useState<'fleet' | 'dnd' | 'cfs' | 'alerts' | 'billing' | 'ledger' | 'empty' | 'free_time'>('fleet');
  // Fix 9 C16: empty stock (same fleet rows)
  const emptyStock = useEmptyStock();

  // Sub-Module 1 view mode (Table, Kanban, Risk Grid, CFS View)
  const [fleetViewMode, setFleetViewMode] = useState<'table' | 'kanban' | 'risk_grid' | 'cfs_view'>('table');

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [directionFilter, setDirectionFilter] = useState<'ALL' | 'Import' | 'Export'>('ALL');
  const [stageFilter, setStageFilter] = useState<string>('ALL');
  const [riskFilter, setRiskFilter] = useState<'ALL' | 'Safe' | 'Watch' | 'Critical' | 'Overdue'>('ALL');
  const [cfsFilter, setCfsFilter] = useState<string>('ALL');
  // Fix 11 B11: the CFS filter lists the company's own CFS names (from its boxes); the demo company also sees the samples
  const cfsFilterNames = useMemo(() => {
    const own = (managedContainers || []).map(c => String(c.cfsName || '').trim()).filter(Boolean);
    const samples = isNewTenantWorkspace() ? [] : CFS_TARIFF_MASTER.map(c => c.name);
    return [...new Set([...samples, ...own])];
  }, [managedContainers]);
  const [carrierFilter, setCarrierFilter] = useState<string>('ALL');

  // Multi-selection for bulk actions
  const [selectedContainerIds, setSelectedContainerIds] = useState<string[]>([]);

  // Modals state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  // C4: the lifecycle window keeps only the id of the box; the row itself is always read from the shared state below, so it never goes stale
  const [lifecycleId, setLifecycleId] = useState<string | null>(null);
  const setSelectedContainerForLifecycle = (c: ManagedContainer | null) => setLifecycleId(c ? c.id : null);
  const [vgmGateStagePending, setVgmGateStagePending] = useState<string>('');
  // C1: the date the new stage happened (blank = today)
  const [vgmOverrideReason, setVgmOverrideReason] = useState<string>('');
  const [advanceDate, setAdvanceDate] = useState<string>('');
  const [selectedContainerForPublic, setSelectedContainerForPublic] = useState<string | null>(null);
  const [selectedContainerForWa, setSelectedContainerForWa] = useState<ManagedContainer | null>(null);
  const [emailContainer, setEmailContainer] = useState<ManagedContainer | null>(null);
  const [selectedInvoiceForView, setSelectedInvoiceForView] = useState<any | null>(null);

  // Sub-Module 4: CFS Calculator State (5 steps)
  const [cfsStep, setCfsStep] = useState<number>(1);
  // Fix 11 B11: the sample CFS tariffs are shown to the demo company only, labelled "Examples (not used)"
  const cfsSamples = isNewTenantWorkspace() ? [] : CFS_TARIFF_MASTER;
  const [selectedCfsId, setSelectedCfsId] = useState<string>(cfsSamples[0]?.id || '');
  // Round 11c fix 2 (Part 2.5): track the job to save the CFS estimate to;
  // default to the first active shipment but let the user pick any shipment.
  const [selectedCfsJobId, setSelectedCfsJobId] = useState<string>('');
  const [selectedEquipType, setSelectedEquipType] = useState<string>("40'HC");
  const [selectedCargoType, setSelectedCargoType] = useState<'General Cargo' | 'Hazardous / DG' | 'Reefer' | 'ODC / OOG'>('General Cargo');
  const [cfsDays, setCfsDays] = useState<number>(7);
  const [forkliftMoves, setForkliftMoves] = useState<number>(2);
  const [hasWeighment, setHasWeighment] = useState<boolean>(true);
  const [hasFumigation, setHasFumigation] = useState<boolean>(false);
  const [isWeekend, setIsWeekend] = useState<boolean>(false);
  const [isBaselineTest, setIsBaselineTest] = useState<boolean>(false);

  // Sub-Module 5: WhatsApp Simulator State
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('tpl-72h-warning');
  const [customPhone, setCustomPhone] = useState<string>('');
  const [simulatedContainerNo, setSimulatedContainerNo] = useState<string>('');

  // Sub-Module 3: Fleet D&D Calculator State
  // B6: the calculator offers the company's own tariffs, then a built-in default only for a line and port this company really ships on (see dndOptions below)
  const [dndTariffId, setDndTariffId] = useState<string>('');
  // blank = take the size from the chosen tariff, so the free days are never read for the wrong size
  const [dndEquip, setDndEquip] = useState<string>('');
  const [dndTotalDays, setDndTotalDays] = useState<number>(12);
  const [dndCustomFreeDays, setDndCustomFreeDays] = useState<number | null>(null);

  // ══════════════════════════════════════════════════════════════════════════
  // METRICS COMPUTATION (Single Source: getActiveTelemetry -> v_active_shipments JOIN shipment_containers + computeDnD)
  // ══════════════════════════════════════════════════════════════════════════
  const {
    activeShipments,
    activeShipmentIds,
    activeShipmentsCount,
    activeContainersCount,
    importActiveContainersCount,
    exportActiveContainersCount,
  } = useMemo(() => getActiveTelemetry(shipments), [shipments]);

  // B4: ONE timer for the whole page (never one per row). Every minute the days, hours and status are worked out again, with no reload.
  // It stops when the page closes.
  const [clockTick, setClockTick] = useState(0);
  React.useEffect(() => {
    const timer = window.setInterval(() => setClockTick(n => n + 1), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const activeFleetContainers: ManagedContainer[] = useMemo(
    // Fix 11 E6: an import box gated out but not returned stays listed (and keeps its clock) after the DO is delivered
    () => buildActiveFleetContainers(getFleetShipments(shipments, managedContainers as any[]), managedContainers, ddTariffs, mbls, hbls, sailings as any[], { vgms: vgmDeclarations as any[] }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shipments, managedContainers, ddTariffs, mbls, hbls, sailings, clockTick, vgmDeclarations]
  );

  // B6: the company's own tariffs first, then a built-in default only for a line and port on this company's own jobs
  // Fix 9 E10: only the company's own tariffs are offered; the built-in example rows are never used for a charge
  const dndOptions = useMemo(() => (
    ddTariffs.map(t => ({ id: t.id, line: t.line, port: t.port, size: t.size as string, direction: t.direction as string, freeDays: t.freeDays, own: true }))
  ), [ddTariffs]);
  const activeDndOption = dndOptions.find(o => o.id === dndTariffId) || dndOptions[0];
  const dndEquipEffective = dndEquip || (activeDndOption?.size === '20' ? "20'GP" : "40'HC");

  const selectedContainerForLifecycle: ManagedContainer | null = useMemo(
    // Fix 9 C16: an empty box on a finished job is opened from Empty stock (same fleet function, all jobs)
    () => (lifecycleId ? activeFleetContainers.find(c => c.id === lifecycleId) || emptyStock.fleet.find(c => c.id === lifecycleId) || null : null),
    [lifecycleId, activeFleetContainers, emptyStock.fleet]
  );

  // Fix 14 N1: "open:<job>|<box>" (search, Today, Free time) shows that one box in the fleet list and opens its window
  useOpenRecord(id => {
    const [jobId, ...rest] = id.split('|'); const no = numberKey(rest.join('|'));
    const same = (c: ManagedContainer) => (rest.length ? c.shipmentId === jobId && numberKey(c.containerNumber) === no : c.id === id);
    const box = activeFleetContainers.find(same) || emptyStock.fleet.find(same);
    if (!box) return false;
    setActiveTab('fleet'); setFleetViewMode('table'); setDirectionFilter('ALL'); setStageFilter('ALL'); setRiskFilter('ALL'); setCfsFilter('ALL'); setCarrierFilter('ALL');
    setSearchTerm(box.containerNumber || box.shipmentId); setLifecycleId(box.id);
    return true;
  });

  // Item 9: Escape closes the container lifecycle modal
  React.useEffect(() => {
    if (!selectedContainerForLifecycle) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedContainerForLifecycle(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedContainerForLifecycle]);

  // C2: one column for every stage a box can be in, in lifecycle order, plus any other stage a box already holds (no box disappears)
  const kanbanStages = useMemo<string[]>(() => {
    const known = new Set<string>(ALL_STAGES_IN_ORDER);
    const extra = Array.from(new Set(activeFleetContainers.map(c => String(c.currentStage)).filter(st => st && !known.has(st))));
    return [...ALL_STAGES_IN_ORDER, ...extra];
  }, [activeFleetContainers]);

  // B5: the cards and every row come from this ONE result, so the cards add up exactly the rows shown
  const fleetSummary = useMemo(
    () => summarizeFleetRisk(activeFleetContainers, shipments, ddTariffs, { sailings: sailings as any[] }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeFleetContainers, shipments, ddTariffs, sailings, clockTick]
  );
  const dndByContainerId = fleetSummary.byRowId;
  // Fix 9 C15: what is left to bill on each box ("To bill: Rs X" / "Billed"), from the same D&D clocks
  const ddBillingById = useMemo(() => {
    const m = new Map<string, ReturnType<typeof ddBoxBilling>>();
    activeFleetContainers.forEach(c => m.set(c.id, ddBoxBilling(c as any, ddBillingClocks(c as any, shipments as any[], ddTariffs, { sailings: sailings as any[] }), invoices as any[])));
    return m;
  }, [activeFleetContainers, shipments, ddTariffs, sailings, invoices]);

  // Fix 14 N4: the free-time list reads the same clocks as the fleet table
  const freeTimeRows = useMemo(() => buildFreeTime(activeFleetContainers, shipments, ddTariffs, { sailings: sailings as any[], byRowId: dndByContainerId }), [activeFleetContainers, shipments, ddTariffs, sailings, dndByContainerId]);
  useEffect(() => { if (viewParam === 'tab:dd_billing') { setActiveTab('dnd'); setViewParam(undefined); } }, [viewParam, setViewParam]); // Fix 14 N6: My tasks > D&D boxes to bill
  useEffect(() => { if (viewParam === 'tab:free_time') { setActiveTab('free_time'); setViewParam(undefined); } }, [viewParam, setViewParam]);

  // B6: the alert hub works on this company's own boxes. Near the end of free time = clock started, rate set, not closed, 3 days or less left.
  const nearExpiryBoxes = useMemo(() => {
    return activeFleetContainers
      .map(c => ({ c, dd: dndByContainerId.get(c.id) }))
      .filter(x => x.dd && x.dd.hasRate && x.dd.clockStarted && !x.dd.isClosed && x.dd.daysRemaining <= 3)
      .sort((a, b) => a.dd!.daysRemaining - b.dd!.daysRemaining);
  }, [activeFleetContainers, dndByContainerId]);
  const previewBox = nearExpiryBoxes.find(x => x.c.containerNumber === simulatedContainerNo) || nearExpiryBoxes[0] || null;
  const previewToken = useJobTrackingToken(activeTab === 'alerts' ? previewBox?.c.shipmentId : undefined);
  const previewLink = previewToken ? trackingUrlOf(previewToken) : '';
  // B28: suggest the template that fits the previewed box's own clock (overdue / 24h / 48h / 72h). The user can still
  // pick a different template from the buttons; selecting another box re-suggests the one that fits it.
  useEffect(() => {
    if (previewBox?.dd) setSelectedTemplateId(pickDdAlertTemplateId(previewBox.dd.daysRemaining));
  }, [previewBox?.c.containerNumber, previewBox?.dd?.daysRemaining]);
  // The alert log is only from containers on active (non-deleted) jobs (newest first)
  const alertHistory = useMemo(
    () => managedContainers
      .filter(c => activeShipmentIds.has(c.shipmentId))
      .flatMap(c => (c.alertsSent || []).map(a => ({ ...a, containerNumber: c.containerNumber })))
      .sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp))),
    [managedContainers, activeShipmentIds]
  );
  const alertCounts = useMemo(() => {
    const total = alertHistory.length;
    const opened = alertHistory.filter(a => ['read', 'replied', 'action_taken'].includes(a.status)).length;
    const acted = alertHistory.filter(a => a.status === 'action_taken').length;
    return { total, opened, acted };
  }, [alertHistory]);

  // B5: counts are the boxes shown (each container number once)
  const totalFleetCount = fleetSummary.total;
  const importCount = fleetSummary.imports;
  const exportCount = fleetSummary.exports;
  const { safe: safeCount, watch: watchCount, critical: criticalCount, overdue: overdueCount, exposureINR: totalDemurrageExposureINR } = fleetSummary;
  const totalCfsAccruedINR = activeFleetContainers.reduce((sum, c) => sum + (c.cfsChargesAccruedINR || 0), 0);

  // ══════════════════════════════════════════════════════════════════════════
  // FILTERED CONTAINERS (strictly joined to v_active_shipments)
  // ══════════════════════════════════════════════════════════════════════════
  const filteredContainers = useMemo(() => {
    return activeFleetContainers.filter(c => {
      const dd = dndByContainerId.get(c.id);
      const effectiveRisk = dd ? dd.riskLevel : c.riskLevel;
      const matchSearch =
        c.containerNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
        c.shipperName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        c.consigneeName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        c.shipmentId.toLowerCase().includes(searchTerm.toLowerCase()) ||
        c.carrierName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        c.sealNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
        c.cfsName.toLowerCase().includes(searchTerm.toLowerCase());

      const matchDirection = directionFilter === 'ALL' || c.direction === directionFilter;
      const matchStage = stageFilter === 'ALL' || c.currentStage === stageFilter;
      const matchRisk = riskFilter === 'ALL' || effectiveRisk === riskFilter;
      const matchCfs = cfsFilter === 'ALL' || c.cfsName.toLowerCase().includes(cfsFilter.toLowerCase());
      const matchCarrier = matchesCarrier(carrierFilter, c.carrierName);

      return matchSearch && matchDirection && matchStage && matchRisk && matchCfs && matchCarrier;
    });
  }, [activeFleetContainers, dndByContainerId, searchTerm, directionFilter, stageFilter, riskFilter, cfsFilter, carrierFilter]);

  const carrierOptions = useMemo(() => carrierFilterOptions(parties || [], activeFleetContainers), [parties, activeFleetContainers]);

  // Bulk Selection Helpers
  const handleToggleSelectAll = () => {
    if (selectedContainerIds.length === filteredContainers.length) {
      setSelectedContainerIds([]);
    } else {
      setSelectedContainerIds(filteredContainers.map(c => c.id));
    }
  };

  const handleToggleSelectContainer = (id: string) => {
    setSelectedContainerIds(prev =>
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const handleBulkWhatsApp = () => {
    let drafted = 0;
    selectedContainerIds.forEach(id => {
      // B28: each box gets the template that fits its own clock (overdue / 24h / 48h / 72h), not a blanket 72h notice.
      const dd = dndByContainerId.get(id);
      // Fix 11 I3: the box's own D&D figures go into the message; the recipient is the party's phone on file
      if (sendContainerWhatsAppAlert(id, pickDdAlertTemplateId(dd?.daysRemaining), undefined, dd as any)) drafted++;
    });
    // Fix 11 I3 / R9: nothing is sent (no WhatsApp gateway is connected); the alerts are saved as drafts
    showToast('info', 'Alert drafts saved (not sent)', `${drafted} of ${selectedContainerIds.length} WhatsApp alerts saved as drafts. No WhatsApp gateway is connected: send them from WhatsApp yourself.`);
    setSelectedContainerIds([]);
  };

  const handleExportCSV = () => {
    const headers = ['Container #', 'Shipment #', 'Direction', 'Stage', 'Days at Stage', 'Risk Level', 'Free Time End', 'CFS Facility', 'Accrued CFS (INR)', 'Demurrage (INR)'];
    const rows = filteredContainers.map(c => {
      const dd = dndByContainerId.get(c.id);
      return [
        c.containerNumber,
        c.shipmentId,
        c.direction,
        c.currentStage,
        c.stageSince ? c.daysAtStage : '—',
        dd ? dd.riskLevel : c.riskLevel,
        dd ? dd.expiryDateISO : c.freeTimeEnd,
        `"${c.cfsName}"`,
        c.cfsChargesAccruedINR,
        dd ? dd.accruedChargesINR : 0
      ];
    });

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Container_Control_Fleet_${getSystemDateISO()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('success', 'CSV Exported', 'Container fleet report downloaded to your computer.');
  };

  // CFS Calculator Calculation
  const cfsCalculationResult = useMemo(() => {
    return calculateCFSCharges({
      cfsId: selectedCfsId,
      equipmentType: selectedEquipType,
      cargoType: selectedCargoType,
      days: cfsDays,
      forkliftMoves,
      hasWeighment,
      hasFumigation,
      isWeekendGateout: isWeekend,
      isBaselineBenchmark: isBaselineTest
    });
  }, [selectedCfsId, selectedEquipType, selectedCargoType, cfsDays, forkliftMoves, hasWeighment, hasFumigation, isWeekend, isBaselineTest]);

  // D&D Fleet Calculator Calculation (Single Source of Truth: computeDnD + ddTariffs)
  const dndResult = useMemo(() => {
    const selectedTariff = activeDndOption;
    return computeDnD('TARIFF-PREVIEW', {
      lineOrScac: selectedTariff?.line,
      portCode: selectedTariff?.port,
      equipmentType: dndEquipEffective,
      direction: selectedTariff?.direction as any,
      freeDaysOverride: dndCustomFreeDays ?? undefined,
      totalDaysOverride: dndTotalDays,
      companyTariffs: ddTariffs,
    });
  }, [activeDndOption, dndEquipEffective, dndTotalDays, dndCustomFreeDays, ddTariffs]);
  const ddFx = getDdExchangeRate();
  // Fix 14 N4: with no USD rate saved there is nothing to convert with (this used to show "USD 1 = ₹0.00" and $Infinity)
  const ddFxLabel = ddFx.rate > 0 ? `USD 1 = ₹${ddFx.rate.toFixed(2)}${ddFx.date ? ` (${ddFx.date})` : ''}` : 'no USD rate saved yet';

  // If public tracking preview is open
  if (selectedContainerForPublic) {
    return (
      <PublicContainerTrackingView
        containerNumber={selectedContainerForPublic}
        onBack={() => setSelectedContainerForPublic(null)}
      />
    );
  }

  return (
    <div className="space-y-5 text-xs">
      
      {/* ══════════════════════════════════════════════════════════════════════════
         TOP HEADER BAR
         ══════════════════════════════════════════════════════════════════════════ */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-3 border-b border-[#1C2D4A]">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-[#F4EFE6] flex items-center gap-2">
              <Boxes className="w-6 h-6 text-[#E88B2A]" />
              Container Control
            </h1>
          </div>
          <p className="text-xs text-[#A8A299] mt-0.5">
            Where every box is, how much free time is left, and what is to be billed
          </p>
        </div>

        {/* Global Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setIsAddModalOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs transition-all shadow-md shadow-[#E88B2A]/20"
          >
            <Plus className="w-3.5 h-3.5 stroke-[3]" />
            <span>Add Container</span>
          </button>

          <button
            onClick={() => { setActiveTab('cfs'); setCfsStep(1); }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1E3558] text-[#F4EFE6] font-semibold text-xs border border-[#26395A] transition-colors"
          >
            <Sliders className="w-3.5 h-3.5 text-[#E88B2A]" />
            <span>CFS Calculator</span>
          </button>

          <button
            onClick={() => setIsBulkModalOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1E3558] text-[#F4EFE6] font-semibold text-xs border border-[#26395A] transition-colors"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
            <span>Bulk Import (CSV)</span>
          </button>

          <button
            onClick={() => setIsScannerOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1E3558] text-[#F4EFE6] font-semibold text-xs border border-[#26395A] transition-colors"
          >
            <QrCode className="w-3.5 h-3.5 text-sky-400" />
            <span>Record EIR</span>
          </button>

          <button
            onClick={() => setActiveTab('alerts')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-950/80 hover:bg-emerald-900 text-emerald-300 font-bold text-xs border border-emerald-800 transition-colors shadow-sm"
          >
            <Send className="w-3.5 h-3.5 text-emerald-400" />
            <span>D&D messages</span>
          </button>
        </div>
      </div>

      {/* ══════════════════════════════════════════════════════════════════════════
         TOP 4 METRIC STRIP (Module 10 Integration)
         ══════════════════════════════════════════════════════════════════════════ */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {/* Card 1: Fleet Under Custody */}
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold text-[#A8A299] uppercase tracking-wider block">
              Boxes on active jobs
            </span>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-bold font-mono text-[#F4EFE6]">{totalFleetCount}</span>
              <span className="text-xs text-[#A8A299]">boxes</span>
            </div>
            {totalFleetCount === 0 && <p className="text-[10px] text-[#A8A299] mt-1" data-no-containers>No containers yet</p>}
            <div className="flex items-center gap-2 mt-1 text-[10px] text-[#A8A299]">
              <span className="text-emerald-400 font-semibold">{importCount} Import</span>
              <span>•</span>
              <span className="text-sky-400 font-semibold">{exportCount} Export</span>
              <span>•</span>
              <span className="text-[#E88B2A] font-semibold">{activeShipmentsCount} Active Jobs</span>
            </div>
          </div>
          <Boxes className="w-6 h-6 text-[#E88B2A]" />
        </div>

        {/* Card 2: Free-Time Expiry Alert */}
        <div className="bg-[#0F1D33] border border-amber-800/40 rounded-xl p-3.5 shadow-sm flex items-center justify-between bg-gradient-to-br from-[#0F1D33] to-amber-950/15">
          <div>
            <span className="text-[10px] font-bold text-amber-300 uppercase tracking-wider block">
              Free time ending
            </span>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-bold font-mono text-amber-200">{watchCount + criticalCount}</span>
              <span className="text-[10px] px-1.5 py-0.2 rounded font-bold uppercase bg-amber-900/60 text-amber-300 border border-amber-700/50">
                &lt; 72H LEFT
              </span>
            </div>
            <p className="text-[10px] text-amber-300/70 mt-1">
              {criticalCount} Critical (&lt;24h) • {watchCount} on Watch
            </p>
          </div>
          <Clock className="w-6 h-6 text-amber-400 animate-pulse" />
        </div>

        {/* Card 3: Demurrage Penal Risk (₹2,45,000 Exposure) */}
        <div className="bg-[#0F1D33] border border-rose-800/50 rounded-xl p-3.5 shadow-sm flex items-center justify-between bg-gradient-to-br from-[#0F1D33] to-rose-950/20">
          <div>
            <span className="text-[10px] font-bold text-rose-300 uppercase tracking-wider block">
              D&D charge so far
            </span>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl sm:text-2xl font-bold font-mono text-rose-200">
                {formatINR(totalDemurrageExposureINR)}
              </span>
            </div>
            <p className="text-[10px] text-rose-300/80 mt-1">
              {overdueCount} Overdue accruing daily
            </p>
          </div>
          <AlertTriangle className="w-6 h-6 text-rose-400" />
        </div>

        {/* Card 4: CFS Charges Accrued MTD */}
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold text-[#A8A299] uppercase tracking-wider block">
              CFS Charges Accrued
            </span>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl sm:text-2xl font-bold font-mono text-emerald-400">
                {formatINR(totalCfsAccruedINR)}
              </span>
            </div>
            <p className="text-[10px] text-[#A8A299] mt-1">
              On the boxes in this list
            </p>
          </div>
          <DollarSign className="w-6 h-6 text-emerald-400" />
        </div>
      </div>

      {/* ══════════════════════════════════════════════════════════════════════════
         SUB-MODULE NAVIGATION TABS (All 7 Sub-Modules)
         ══════════════════════════════════════════════════════════════════════════ */}
      <div className="flex flex-wrap items-center gap-1.5 overflow-x-auto pb-1 border-b border-[#1C2D4A]">
        {[
          { id: 'fleet', label: '1. Container Fleet', icon: Boxes, badge: `${filteredContainers.length}` },
          { id: 'dnd', label: '2. D&D rates and billing', icon: Clock, badge: `${ddTariffs.length} rate${ddTariffs.length === 1 ? '' : 's'}` },
          { id: 'cfs', label: '3. CFS Charge Calculator', icon: Sliders, badge: cfsSamples.length ? `${cfsSamples.length} examples` : '' },
          { id: 'alerts', label: '4. WhatsApp messages', icon: MessageSquare, badge: `${WHATSAPP_ALERT_TEMPLATES.length} messages` },
          { id: 'billing', label: '5. Invoices & Billing', icon: FileText, badge: `${ddInvoiceList(invoices as any[]).length + (isNewTenantWorkspace() ? 0 : containerControlInvoices.length)}` },
          { id: 'ledger', label: '6. Customer accounts', icon: Coins, badge: '' },
          { id: 'empty', label: '7. Empty stock', icon: Boxes, badge: `${emptyStock.rows.length}` },
          { id: 'free_time', label: '8. Free time', icon: Clock, badge: `${nearFreeTimeEnd(freeTimeRows).length} due` }
        ].map(tab => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-t-lg font-bold text-xs whitespace-nowrap transition-all border-b-2 ${
                isActive
                  ? 'border-[#E88B2A] text-[#E88B2A] bg-[#16263F]/70'
                  : 'border-transparent text-[#A8A299] hover:text-[#F4EFE6] hover:bg-[#16263F]/40'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
              {tab.badge && <span className={`text-[10px] px-1.5 py-0.2 rounded font-mono ${
                isActive ? 'bg-[#E88B2A]/20 text-[#E88B2A]' : 'bg-[#0F1D33] text-[#A8A299]'
              }`}>
                {tab.badge}
              </span>}
            </button>
          );
        })}
      </div>

      {/* ══════════════════════════════════════════════════════════════════════════
         SUB-MODULE 1 & 2: CONTAINER FLEET LIST & LIFECYCLE
         ══════════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'fleet' && (
        <div className="space-y-4">
          {(() => {
            const { invalidContainers, duplicateOpenContainers } = auditContainerFleetAnomalies(shipments, managedContainers, mbls);
            if (invalidContainers.length === 0 && duplicateOpenContainers.length === 0) return null;
            return (
              <div className="p-3.5 rounded-xl bg-rose-950/35 border border-rose-700/60 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-rose-200 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-rose-400" />
                    Containers Requiring Fix ({invalidContainers.length} Invalid ISO 6346, {duplicateOpenContainers.length} Active Duplicate{duplicateOpenContainers.length === 1 ? '' : 's'})
                  </span>
                </div>
                {invalidContainers.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {invalidContainers.map((item, idx) => (
                      <span key={idx} className="px-2 py-0.5 rounded bg-[#0F1D33] border border-rose-800/70 text-[11px] font-mono text-rose-200" title={item.reason}>
                        {item.containerNumber} ({item.source}) — {item.reason}
                      </span>
                    ))}
                  </div>
                )}
                {duplicateOpenContainers.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {duplicateOpenContainers.map((dup, idx) => (
                      <span key={idx} className="px-2 py-0.5 rounded bg-[#0F1D33] border border-amber-700/70 text-[11px] font-mono text-amber-200">
                        {dup.containerNumber} active on {dup.openJobs.length > 1 ? `jobs ${dup.openJobs.join(', ')}` : `MBLs ${dup.openMbls.join(', ')}`}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Controls Bar: Search, Filters & View Toggles */}
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5 space-y-3 shadow-sm">
            <div className="flex flex-col md:flex-row items-center justify-between gap-3">
              {/* Search Bar */}
              <div className="relative flex-1 w-full md:max-w-md">
                <Search className="w-4 h-4 text-[#A8A299] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                  placeholder="Search container # (MSKU), shipment, shipper, carrier, CFS..."
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg pl-9 pr-3 py-1.5 text-xs text-[#F4EFE6] placeholder-[#6E6A64] focus:outline-none focus:border-[#E88B2A]"
                />
              </div>

              {/* View Switchers */}
              <div className="flex flex-wrap items-center gap-2 w-full md:w-auto justify-end">
                <div className="flex items-center bg-[#16263F] border border-[#26395A] rounded-lg p-0.5">
                  <button
                    onClick={() => setFleetViewMode('table')}
                    className={`px-2.5 py-1 rounded text-xs font-semibold flex items-center gap-1 transition-colors ${
                      fleetViewMode === 'table' ? 'bg-[#0F1D33] text-[#E88B2A] shadow' : 'text-[#A8A299] hover:text-[#F4EFE6]'
                    }`}
                  >
                    <TableIcon className="w-3.5 h-3.5" />
                    <span>Table</span>
                  </button>
                  <button
                    onClick={() => setFleetViewMode('kanban')}
                    className={`px-2.5 py-1 rounded text-xs font-semibold flex items-center gap-1 transition-colors ${
                      fleetViewMode === 'kanban' ? 'bg-[#0F1D33] text-[#E88B2A] shadow' : 'text-[#A8A299] hover:text-[#F4EFE6]'
                    }`}
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                    <span>Kanban</span>
                  </button>
                  <button
                    onClick={() => setFleetViewMode('risk_grid')}
                    className={`px-2.5 py-1 rounded text-xs font-semibold flex items-center gap-1 transition-colors ${
                      fleetViewMode === 'risk_grid' ? 'bg-[#0F1D33] text-[#E88B2A] shadow' : 'text-[#A8A299] hover:text-[#F4EFE6]'
                    }`}
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>Risk Grid</span>
                  </button>
                  <button
                    onClick={() => setFleetViewMode('cfs_view')}
                    className={`px-2.5 py-1 rounded text-xs font-semibold flex items-center gap-1 transition-colors ${
                      fleetViewMode === 'cfs_view' ? 'bg-[#0F1D33] text-[#E88B2A] shadow' : 'text-[#A8A299] hover:text-[#F4EFE6]'
                    }`}
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    <span>CFS Yard</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Filter Pills Row */}
            <div className="flex flex-wrap items-center gap-2 text-xs pt-1 border-t border-[#1C2D4A]">
              {/* Direction */}
              <select
                value={directionFilter}
                onChange={e => setDirectionFilter(e.target.value as any)}
                className="bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1 text-xs text-[#F4EFE6] font-semibold"
              >
                <option value="ALL">Direction: All (Import & Export)</option>
                <option value="Import">Import Only ({importCount})</option>
                <option value="Export">Export Only ({exportCount})</option>
              </select>

              {/* Risk Level */}
              <select
                value={riskFilter}
                onChange={e => setRiskFilter(e.target.value as any)}
                className="bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1 text-xs text-[#F4EFE6] font-semibold"
              >
                <option value="ALL">Risk Status: All</option>
                <option value="Safe">🟢 Safe (&gt; 72h)</option>
                <option value="Watch">🟡 Watch (24-72h)</option>
                <option value="Critical">🔴 Critical (&lt; 24h)</option>
                <option value="Overdue">⚫ Overdue (Accruing Demurrage)</option>
              </select>

              {/* CFS Location */}
              <select
                value={cfsFilter}
                onChange={e => setCfsFilter(e.target.value)}
                className="bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1 text-xs text-[#F4EFE6] font-semibold"
              >
                <option value="ALL">CFS Yard: All</option>
                {cfsFilterNames.map(name => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>

              {/* Carrier */}
              <select
                value={carrierFilter}
                onChange={e => setCarrierFilter(e.target.value)}
                className="bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1 text-xs text-[#F4EFE6] font-semibold"
              >
                <option value="ALL">Shipping Line: All</option>
                {/* Fix 9 C18: the company's carriers (Party Master type Carrier + carriers on its jobs) */}
                {carrierOptions.map(name => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>

              {(searchTerm || directionFilter !== 'ALL' || riskFilter !== 'ALL' || cfsFilter !== 'ALL' || carrierFilter !== 'ALL') && (
                <button
                  onClick={() => {
                    setSearchTerm('');
                    setDirectionFilter('ALL');
                    setRiskFilter('ALL');
                    setCfsFilter('ALL');
                    setCarrierFilter('ALL');
                  }}
                  className="text-xs text-[#E88B2A] hover:underline ml-auto font-semibold"
                >
                  Clear Filters
                </button>
              )}
            </div>

            {/* Bulk Actions Banner (When selected) */}
            {selectedContainerIds.length > 0 && (
              <div className="bg-[#E88B2A]/10 border border-[#E88B2A]/40 rounded-lg p-2 flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2">
                  <CheckSquare className="w-4 h-4 text-[#E88B2A]" />
                  <span className="font-bold text-[#F4EFE6]">
                    {selectedContainerIds.length} container(s) selected
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={handleBulkWhatsApp}
                    className="flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] transition-colors"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Save WhatsApp alert drafts</span>
                  </button>

                  <button
                    onClick={handleExportCSV}
                    className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#16263F] hover:bg-[#1E3558] text-[#F4EFE6] border border-[#26395A] font-semibold text-[11px] transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export CSV</span>
                  </button>

                  <button
                    onClick={() => {
                      selectedContainerIds.forEach(id => updateContainerStage(id, 'DELIVERED', undefined, { base: activeFleetContainers.find(c => c.id === id) }));
                      setSelectedContainerIds([]);
                    }}
                    className="flex items-center gap-1 px-2.5 py-1 rounded bg-teal-800 hover:bg-teal-700 text-white font-semibold text-[11px] transition-colors"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Mark Delivered</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* ══════════════════════════════════════════════════════════════════════
             VIEW 1: TABLE VIEW (Sub-Module 1)
             ══════════════════════════════════════════════════════════════════════ */}
          {fleetViewMode === 'table' && (
            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden shadow-sm">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs min-w-[1050px]">
                  <thead className="bg-[#16263F] text-[#A8A299] border-b border-[#26395A] font-semibold uppercase text-[10px] tracking-wider">
                    <tr>
                      <th className="p-3 w-8 text-center">
                        <input
                          type="checkbox"
                          checked={selectedContainerIds.length === filteredContainers.length && filteredContainers.length > 0}
                          onChange={handleToggleSelectAll}
                          className="rounded border-[#26395A] bg-[#0F1D33] text-[#E88B2A]"
                        />
                      </th>
                      <th className="px-2 py-3">Container #</th>
                      <th className="px-2 py-3">Shipment</th>
                      <th className="px-2 py-3">Shipper / Account</th>
                      <th className="px-2 py-3">Lifecycle Stage</th>
                      <th className="px-2 py-3 min-w-[165px]">Free Time Clock</th>
                      <th className="px-2 py-3">D&D Risk</th>
                      <th className="px-2 py-3 text-right">CFS Accrued (₹)</th>
                      <th className="px-2 py-3">CFS Location</th>
                      <th className="px-2 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1C2D4A] font-mono">
                    {activeFleetContainers.length === 0 && (
                      <tr data-no-containers>
                        <td colSpan={10} className="p-6 text-center font-sans text-[#A8A299]">No containers yet</td>
                      </tr>
                    )}
                    <Shown list={filteredContainers} colSpan={10}>{c => {
                      const isSelected = selectedContainerIds.includes(c.id);
                      return (
                        <tr
                          key={c.id}
                          className={`hover:bg-[#16263F]/50 transition-colors ${
                            isSelected ? 'bg-[#E88B2A]/5' : ''
                          }`}
                        >
                          <td className="px-2 py-3 text-center">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => handleToggleSelectContainer(c.id)}
                              className="rounded border-[#26395A] bg-[#0F1D33] text-[#E88B2A]"
                            />
                          </td>

                          {/* Container # & Equipment */}
                          <td className="px-2 py-3 font-bold text-[#E88B2A]">
                            <div className="flex items-center gap-1.5">
                              <span>{c.containerNumber}</span>
                              <span className="text-[9px] px-1.5 py-0.2 rounded font-sans font-bold bg-[#16263F] text-[#A8A299] border border-[#26395A]">
                                {c.equipmentType}
                              </span>
                            </div>
                            <span className="text-[10px] text-[#A8A299] font-sans block">
                              Seal: {c.sealNumber} • {shortCarrierName(c.carrierName, c.carrierScac)}
                            </span>
                            {c.eirLog && c.eirLog.length > 0 && (() => {
                              const latestEir = c.eirLog[c.eirLog.length - 1];
                              const tip = c.eirLog
                                .map(e => `EIR ${e.eirNumber} (${e.direction}) · ${formatStageTimestampDisplay(`${e.date}${e.time ? ` ${e.time}` : ''}`)}${e.condition ? ` · ${e.condition}` : ''} · By ${e.recordedBy}`)
                                .join('\n');
                              return (
                                <span
                                  title={tip}
                                  className="inline-block mt-0.5 px-1.5 py-0.2 rounded bg-sky-950/70 text-sky-300 border border-sky-800/60 text-[9px] font-mono"
                                >
                                  EIR {latestEir.eirNumber} ({latestEir.direction})
                                </span>
                              );
                            })()}
                          </td>

                          {/* Shipment Clickable */}
                          <td className="px-2 py-3 font-mono font-bold text-sky-400">
                            <button
                              onClick={() => {
                                setActiveView('shipments');
                                setViewParam(c.shipmentId);
                              }}
                              className="hover:underline flex items-center gap-1"
                            >
                              <span>{c.shipmentId}</span>
                              <ExternalLink className="w-3 h-3 text-[#A8A299]" />
                            </button>
                            <span className="text-[10px] text-[#A8A299] font-sans block">
                              {c.direction}
                            </span>
                          </td>

                          {/* Shipper / Account — Round 11c fix 2 (Part 2.5):
                              for import jobs the billing party is the consignee, not the shipper. */}
                          <td className="px-2 py-3 font-sans font-medium text-[#F4EFE6] max-w-[170px] truncate">
                            {containerPartyName(c)}
                            {c.isHold && (
                              <span className="text-[9.5px] text-rose-400 block font-semibold truncate">
                                ⚠ {c.holdReason?.split(':')[0]}
                              </span>
                            )}
                          </td>

                          {/* Current Stage */}
                          <td className="px-2 py-3 font-sans">
                            <button
                              onClick={() => setSelectedContainerForLifecycle(c)}
                              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-[#16263F] hover:bg-[#1E3558] text-[#F4EFE6] border border-[#26395A] transition-colors"
                              title="Click to view full chevron lifecycle progression"
                            >
                              <span className="w-1.5 h-1.5 rounded-full bg-[#E88B2A]"></span>
                              <span>{c.currentStage}</span>
                              <ChevronRight className="w-3 h-3 text-[#A8A299]" />
                            </button>
                            {(() => {
                              const linkedJob = shipments.find(s => s.id === c.shipmentId);
                              const aheadLabel = jobStatusAheadLabel(linkedJob as any, c.currentStage, {
                                vgms: vgmDeclarations as any[],
                                containers: activeFleetContainers as any[],
                                hbls: hbls as any[],
                                sailings: sailings as any[],
                                deliveryOrders: deliveryOrders as any[],
                              });
                              return aheadLabel ? (
                                <span className="inline-block mt-1 px-1.5 py-0.2 rounded bg-sky-950/70 text-sky-300 border border-sky-800/60 text-[9px] font-bold">
                                  Job: {aheadLabel}
                                </span>
                              ) : null;
                            })()}
                            <span className="text-[9.5px] text-[#A8A299] block mt-0.5 font-mono">
                              {stageDaysText(c)}
                            </span>
                          </td>

                          {/* Free Time Clock (Single Canonical Source: computeDnD -> dd_tariffs) */}
                          {(() => {
                            const dd = dndByContainerId.get(c.id) || fleetRowDnD(c, shipments, ddTariffs, { sailings: sailings as any[] });
                            const isClosed = dd.isClosed;
                            const effectiveRisk = dd.riskLevel;
                            const badgeText = dd.badgeText;
                            return (
                              <>
                                <td className="px-2 py-3 font-sans">
                                  {!dd.clockStarted && !isClosed ? (
                                    <span className="font-mono text-[#F4EFE6] font-semibold text-xs block">
                                      {dd.statusText}
                                    </span>
                                  ) : !dd.hasRate ? (
                                    <span className="font-mono text-amber-300 font-semibold text-xs block">
                                      {dd.rateMissingMessage}
                                    </span>
                                  ) : isClosed ? (
                                    <span className="font-mono text-emerald-400 font-semibold text-xs block">
                                      {dd.displayText}
                                    </span>
                                  ) : effectiveRisk === 'Overdue' ? (
                                    <span className="font-mono text-rose-400 font-bold text-xs block">
                                      {dd.displayText}
                                    </span>
                                  ) : (
                                    <span className="font-mono text-[#F4EFE6] font-semibold text-xs block">
                                      {dd.displayText}
                                    </span>
                                  )}
                                  <span className="text-[10px] text-[#A8A299] block font-mono">
                                    {/* B1/B2/Item 1/5: clock starts at saved stage/EIR event; no invented rate when unset */}
                                    {!dd.hasRate
                                      ? (dd.clockStarted ? `${dd.clockKind} from ${dd.startDateFormatted} (${dd.daysUsed}d)${dd.isClosed && dd.endDateFormatted ? ` · stopped on ${dd.endDateFormatted}${dd.clockEndNote ? ` · ${dd.clockEndNote}` : ''}` : ''}` : dd.rateMissingMessage)
                                      : dd.clockStarted
                                      ? `${dd.clockKind} from ${dd.startDateFormatted} • ${dd.daysUsed}d used of ${dd.freeDays}d free • ${dd.endDateFormatted ? `Final charge ₹${dd.accruedChargesINR.toLocaleString('en-IN')}` : `Exp: ${dd.expiryDateFormatted}`}`
                                      : `starts at ${dd.clockEvent}`}
                                  </span>
                                  {!dd.isClosed && ddAccruedText(dd) && (
                                    <span className="text-[10px] font-bold block font-mono text-rose-400" data-dd-accrued={c.containerNumber}>{ddAccruedText(dd)}</span>
                                  )}
                                  {(() => { const t = ddBillingById.get(c.id); const txt = t ? ddBillingText(t) : ''; return txt ? <span className={`text-[10px] font-bold block font-mono ${t!.toBill > 0 ? 'text-amber-300' : 'text-emerald-400'}`} data-dd-bill-text={c.containerNumber}>{txt}</span> : null; })()}
                                </td>

                                {/* Risk Status */}
                                <td className="px-2 py-3 font-sans">
                                  <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-extrabold uppercase tracking-wider border ${
                                    effectiveRisk === 'Safe'
                                      ? 'bg-emerald-950 text-emerald-300 border-emerald-800'
                                      : effectiveRisk === 'Watch'
                                      ? 'bg-amber-950 text-amber-300 border-amber-800'
                                      : effectiveRisk === 'Critical'
                                      ? 'bg-rose-950 text-rose-300 border-rose-800 animate-pulse'
                                      : 'bg-zinc-900 text-rose-400 border-rose-900 font-black'
                                  }`}>
                                    {badgeText}
                                  </span>
                                </td>
                              </>
                            );
                          })()}

                          {/* CFS Accrued */}
                          <td className="px-2 py-3 text-right font-mono font-bold text-emerald-400">
                            {formatINR(c.cfsChargesAccruedINR)}
                            <span className="text-[9px] text-[#A8A299] font-sans block">
                              {yardStayText(yardStayDays(c))}
                            </span>
                          </td>

                          {/* CFS Location */}
                          <td className="px-2 py-3 font-sans max-w-[150px] truncate text-[#A8A299]">
                            <span className="text-[#F4EFE6] font-semibold block truncate">
                              {c.cfsName.split(',')[0] || '—'}
                            </span>
                            <span className="text-[10px] truncate block">
                              {c.cfsLocation.split(',')[0] || '—'}
                            </span>
                          </td>

                          {/* Actions */}
                          <td className="px-2 py-3 text-right">
                            <div className="flex flex-wrap items-center justify-end gap-1.5 font-sans w-[104px] ml-auto">
                              {/* Open Lifecycle Drawer */}
                              <button
                                onClick={() => setSelectedContainerForLifecycle(c)}
                                className="p-1.5 rounded-lg bg-[#16263F] hover:bg-[#1E3558] text-[#A8A299] hover:text-[#F4EFE6] border border-[#26395A] transition-colors"
                                title="Open the box: history and next stage"
                              >
                                <Boxes className="w-3.5 h-3.5 text-[#E88B2A]" />
                              </button>

                              {/* Fix 9 C15: D&D invoice from the clock */}
                              <CreateDdInvoiceButton row={c} billing={ddBillingById.get(c.id)} compact />

                              {/* WhatsApp Direct Alert */}
                              <button
                                onClick={() => setSelectedContainerForWa(c)}
                                className="p-1.5 rounded-lg bg-emerald-950/70 hover:bg-emerald-900 text-emerald-300 border border-emerald-800 transition-colors"
                                title="Prepare a WhatsApp message about free time"
                              >
                                <MessageSquare className="w-3.5 h-3.5 text-emerald-400" />
                              </button>

                              {/* Fix 10 D11: D&D reminder email draft */}
                              <button
                                data-email-dd
                                onClick={() => setEmailContainer(c)}
                                className="p-1.5 rounded-lg bg-[#16263F] hover:bg-[#1E3558] text-sky-300 border border-[#26395A] transition-colors"
                                title="Email a detention / demurrage reminder (you send it)"
                              >
                                <Mail className="w-3.5 h-3.5" />
                              </button>

                              {/* Public Tracking Client Link */}
                              <button
                                onClick={() => setSelectedContainerForPublic(c.containerNumber)}
                                className="p-1.5 rounded-lg bg-[#16263F] hover:bg-[#1E3558] text-sky-400 border border-[#26395A] transition-colors"
                                title="Open Client Self-Service Tracking Page (/ccontrol)"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    }}</Shown>
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ══════════════════════════════════════════════════════════════════════
             VIEW 2: KANBAN BOARD BY LIFECYCLE STAGE
             ══════════════════════════════════════════════════════════════════════ */}
          {fleetViewMode === 'kanban' && activeFleetContainers.length === 0 && (
            <div data-no-containers className="p-6 text-center text-[#A8A299] border border-dashed border-[#1C2D4A] rounded-xl">No containers yet</div>
          )}
          {fleetViewMode === 'kanban' && activeFleetContainers.length > 0 && (
            <div className="overflow-x-auto pb-4">
              <div className="flex items-start gap-3" style={{ minWidth: `${kanbanStages.length * 232}px` }}>
                {kanbanStages.map(stage => {
                  const stageContainers = filteredContainers.filter(c => c.currentStage === stage);
                  return (
                    <div key={stage} className="flex-1 bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 space-y-2.5 min-w-[220px]">
                      <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
                        <span className="font-bold text-xs text-[#F4EFE6] uppercase tracking-wider flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-[#E88B2A]"></span>
                          {stage}
                        </span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[#16263F] text-[#A8A299] font-bold">
                          {stageContainers.length}
                        </span>
                      </div>

                      <div className="space-y-2 max-h-[500px] overflow-y-auto">
                        <Shown list={stageContainers} step={30}>{c => {
                          const dd = dndByContainerId.get(c.id);
                          const effRisk = dd ? dd.riskLevel : c.riskLevel;
                          return (
                            <div
                              key={c.id}
                              onClick={() => setSelectedContainerForLifecycle(c)}
                              className="p-2.5 rounded-lg bg-[#16263F] hover:bg-[#1E3558] border border-[#26395A] cursor-pointer transition-all space-y-1.5 shadow-sm group"
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-mono font-bold text-xs text-[#E88B2A]">
                                  {c.containerNumber}
                                </span>
                                <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded uppercase ${
                                  effRisk === 'Overdue' ? 'bg-rose-950 text-rose-300' : effRisk === 'Critical' ? 'bg-amber-950 text-amber-300' : 'bg-emerald-950 text-emerald-300'
                                }`}>
                                  {effRisk}
                                </span>
                              </div>
                              <p className="text-[11px] text-[#F4EFE6] font-medium truncate">
                                {c.shipperName}
                              </p>
                              <div className="flex items-center justify-between text-[10px] text-[#A8A299] font-mono pt-1 border-t border-[#1C2D4A]/60">
                                <span>{c.equipmentType}</span>
                                <span className="text-emerald-400 font-bold">{formatINR(c.cfsChargesAccruedINR)}</span>
                              </div>
                            </div>
                          );
                        }}</Shown>
                        {stageContainers.length === 0 && (
                          <div className="p-4 text-center text-[#6E6A64] text-xs border border-dashed border-[#1C2D4A] rounded-lg">
                            No boxes at this stage
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ══════════════════════════════════════════════════════════════════════
             VIEW 3: RISK GRID (Grouped by Safe, Watch, Critical, Overdue)
             ══════════════════════════════════════════════════════════════════════ */}
          {fleetViewMode === 'risk_grid' && (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              {[
                { title: 'Safe Fleet (> 72h)', level: 'Safe', color: 'emerald', count: safeCount, desc: 'Ample free time remaining' },
                { title: 'Watch List (24-72h)', level: 'Watch', color: 'amber', count: watchCount, desc: 'Expiring within 3 days' },
                { title: 'Critical Risk (< 24h)', level: 'Critical', color: 'rose', count: criticalCount, desc: 'Demurrage clock imminent' },
                { title: 'Demurrage Overdue', level: 'Overdue', color: 'purple', count: overdueCount, desc: 'Penal charges accumulating daily' }
              ].map(group => {
                const groupContainers = filteredContainers.filter(c => (dndByContainerId.get(c.id)?.riskLevel || c.riskLevel) === group.level);
                return (
                  <div key={group.level} className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5 space-y-3 shadow-sm flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
                        <div>
                          <h3 className="font-bold text-xs text-[#F4EFE6]">{group.title}</h3>
                          <p className="text-[10px] text-[#A8A299]">{group.desc}</p>
                        </div>
                        <span className="text-lg font-bold font-mono text-[#E88B2A]">{groupContainers.length}</span>
                      </div>

                      <div className="mt-3 space-y-2 max-h-[480px] overflow-y-auto">
                        <Shown list={groupContainers} step={60}>{c => {
                          const dd = dndByContainerId.get(c.id);
                          const effRisk = dd ? dd.riskLevel : c.riskLevel;
                          return (
                            <div
                              key={c.id}
                              onClick={() => setSelectedContainerForLifecycle(c)}
                              className="p-2.5 rounded-lg bg-[#16263F] hover:bg-[#1E3558] border border-[#26395A] cursor-pointer transition-all space-y-1 shadow-sm"
                            >
                              <div className="flex items-center justify-between font-mono">
                                <span className="font-bold text-xs text-[#F4EFE6]">{c.containerNumber}</span>
                                <span className="text-[10px] font-bold text-rose-400">
                                  {/* Fix 9 D26: a closed / not-started / no-rate box shows its group, never a countdown */}
                                  {dd && ddGroupOf(dd) !== 'Safe' && ddGroupOf(dd) !== 'Watch' && ddGroupOf(dd) !== 'Critical' && ddGroupOf(dd) !== 'Overdue'
                                    ? <span data-dd-group-text>{ddGroupOf(dd)}{dd.isClosed && dd.accruedChargesINR > 0 ? ` · ${formatINR(dd.accruedChargesINR)}` : ''}</span>
                                    : effRisk === 'Overdue'
                                    ? formatINR(dd ? dd.accruedChargesINR : 0)
                                    : `${dd ? Math.max(0, dd.hoursRemaining) : 0}h left`}
                                </span>
                              </div>
                              <p className="text-[10px] text-[#A8A299] truncate">{c.shipperName}</p>
                              <div className="text-[9px] text-[#6E6A64] flex justify-between font-mono pt-1">
                                <span>{c.cfsName.split(' ')[0] || '—'}</span>
                                <span>₹{(dd ? dd.currentDailyRateINR : c.demurragePerDayINR).toLocaleString('en-IN')}/day</span>
                              </div>
                            </div>
                          );
                        }}</Shown>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* ══════════════════════════════════════════════════════════════════════
             VIEW 4: CFS YARD LOCATION VIEW (All 12 CFSs)
             ══════════════════════════════════════════════════════════════════════ */}
          {fleetViewMode === 'cfs_view' && (() => {
            // C5: count the boxes whose stage is At CFS / gated-in, grouped by the CFS each box is at
            const atCfs = filteredContainers.filter(c => ['AT CFS', 'GATE-IN'].includes(String(c.currentStage).toUpperCase()));
            const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, '');
            const groups = new Map<string, { label: string; master?: (typeof CFS_TARIFF_MASTER)[number]; boxes: ManagedContainer[] }>();
            for (const c of atCfs) {
              const raw = (c.cfsName || '').trim();
              const master = raw ? cfsSamples.find(m => norm(raw).includes(norm(m.name)) || norm(m.name).includes(norm(raw))) : undefined;
              const label = master ? master.name : (raw || 'CFS name not set');
              const g = groups.get(label) || { label, master, boxes: [] };
              g.boxes.push(c);
              groups.set(label, g);
            }
            if (groups.size === 0) {
              return (
                <div className="p-8 text-center text-[#A8A299] text-xs border border-dashed border-[#26395A] rounded-xl bg-[#0F1D33]">
                  No boxes at a CFS
                </div>
              );
            }
            return (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {Array.from(groups.values()).map(({ label, master, boxes: cfsContainers }) => {
                  const cfsTotalAccrued = cfsContainers.reduce((sum, c) => sum + c.cfsChargesAccruedINR, 0);
                  return (
                    <div key={label} className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3 shadow-sm flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
                          <div>
                            <h3 className="font-bold text-xs text-[#F4EFE6]">{label}</h3>
                            {master && <span className="text-[10px] text-[#A8A299] block">{master.zone}</span>}
                          </div>
                          <span className="text-sm font-bold font-mono px-2 py-0.5 rounded bg-emerald-950 text-emerald-400 border border-emerald-800">
                            {cfsContainers.length} {cfsContainers.length === 1 ? 'Box' : 'Boxes'}
                          </span>
                        </div>

                        <div className="mt-2.5 space-y-1.5 text-[11px]">
                          <div className="flex justify-between">
                            <span className="text-[#A8A299]">Total CFS Accrued:</span>
                            <span className="font-mono font-bold text-emerald-400">{formatINR(cfsTotalAccrued)}</span>
                          </div>
                        </div>

                        {/* Mini container badges */}
                        <div className="mt-3 flex flex-wrap gap-1">
                          <Shown list={cfsContainers} step={60}>{c => (
                            <span
                              key={c.id}
                              onClick={() => setSelectedContainerForLifecycle(c)}
                              className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-[#16263F] hover:bg-[#1E3558] text-[#E88B2A] border border-[#26395A] cursor-pointer"
                            >
                              {c.containerNumber}
                            </span>
                          )}</Shown>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════════
         SUB-MODULE 3: D&D EXPOSURE ENGINE & FLEET CALCULATOR
         ══════════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'empty' && <EmptyStockPanel onOpenBox={row => setSelectedContainerForLifecycle(row)} />}
      {activeTab === 'free_time' && <React.Suspense fallback={null}><FreeTimePanel rows={freeTimeRows} onOpenBox={setLifecycleId} onAddRate={() => { setActiveTab('dnd'); window.setTimeout(() => document.querySelector('[data-dd-tariffs]')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60); }} /></React.Suspense>}
      {activeTab === 'dnd' && <DdBoxesToBill />}
      {activeTab === 'dnd' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Left 2 Cols: Carrier Tariff Master & Live Calculator */}
          <div className="lg:col-span-2 space-y-4">
            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-[#1C2D4A]">
                <div>
                  <h2 className="text-sm font-bold text-[#F4EFE6] uppercase tracking-wider flex items-center gap-2">
                    <Clock className="w-4 h-4 text-[#E88B2A]" />
                    Demurrage & detention calculator
                  </h2>
                  <p className="text-[11px] text-[#A8A299]">
                    Worked out from your own D&D rates. {ddFx.rate > 0 ? `USD amounts are converted at ${ddFxLabel}.` : 'Add a USD rate in Settings > Exchange Rates to see USD amounts.'}
                  </p>
                </div>
              </div>

              {/* Calculator Inputs */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="text-[10px] font-bold text-[#A8A299] uppercase tracking-wider block mb-1">
                    Shipping Line:
                  </label>
                  <select
                    value={activeDndOption?.id || ''}
                    onChange={e => {
                      setDndTariffId(e.target.value);
                      const matched = dndOptions.find(t => t.id === e.target.value);
                      if (matched) {
                        setDndCustomFreeDays(null);
                        setDndEquip(matched.size === '20' ? "20'GP" : "40'HC");
                      }
                    }}
                    className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-xs text-[#F4EFE6]"
                  >
                    {dndOptions.map(t => (
                      <option key={t.id} value={t.id}>
                        {t.own ? 'Your tariff · ' : 'Default · '}{t.line} · {t.port} ({t.size}') {ddDirectionLabel(t.direction)} — {t.freeDays}d Free
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-bold text-[#A8A299] uppercase tracking-wider block mb-1">
                    Container Size:
                  </label>
                  <select
                    value={dndEquipEffective}
                    onChange={e => setDndEquip(e.target.value)}
                    className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-xs text-[#F4EFE6]"
                  >
                    <option value="20'GP">20' Standard Dry (20'GP)</option>
                    <option value="40'HC">40' High Cube Dry (40'HC)</option>
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-bold text-[#A8A299] uppercase tracking-wider block mb-1">
                    Free Time Days:
                  </label>
                  <input
                    type="number"
                    value={dndCustomFreeDays ?? dndResult.freeDays}
                    onChange={e => setDndCustomFreeDays(Number(e.target.value))}
                    min={1}
                    max={30}
                    className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#F4EFE6]"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-bold text-[#A8A299] uppercase tracking-wider block mb-1">
                    Total Stay Days:
                  </label>
                  <input
                    type="number"
                    value={dndTotalDays}
                    onChange={e => setDndTotalDays(Number(e.target.value))}
                    min={1}
                    max={60}
                    className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#F4EFE6]"
                  />
                </div>
              </div>

              {/* Slider for Days */}
              <div className="pt-2">
                <div className="flex justify-between text-xs text-[#A8A299] mb-1 font-mono">
                  <span>Day 1 (Gate-in)</span>
                  <span className="font-bold text-[#E88B2A]">{dndTotalDays} Total Days</span>
                  <span>Day 45 (Severe Penal)</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={45}
                  value={dndTotalDays}
                  onChange={e => setDndTotalDays(Number(e.target.value))}
                  className="w-full accent-[#E88B2A] cursor-pointer"
                />
              </div>

              {/* Calculation Output Box (Single Source: computeDnD) */}
              <div className="bg-[#16263F] border border-[#26395A] rounded-xl p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
                <div>
                  <span className="font-sans text-[#A8A299] text-[10px] block">Days Exceeded:</span>
                  <span className={`text-xl font-bold ${dndResult.expiredDays > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                    {dndResult.expiredDays} Days
                  </span>
                </div>
                <div>
                  <span className="font-sans text-[#A8A299] text-[10px] block">Current Daily Rate:</span>
                  {dndResult.hasRate ? (
                    <>
                      <span className="text-xl font-bold text-[#F4EFE6]">
                        ₹{dndResult.currentDailyRateINR.toLocaleString('en-IN')}/d
                      </span>
                      <span className="text-[10px] text-[#A8A299] font-sans block">
                        ({dndResult.tariffSource === 'company' ? 'your tariff' : 'built-in default'}, {dndResult.tariffCurrency})
                      </span>
                    </>
                  ) : (
                    <span className="text-xs font-bold text-amber-300 font-sans block">
                      No D&amp;D rate set - add one in D&amp;D rates
                    </span>
                  )}
                </div>
                <div>
                  <span className="font-sans text-[#A8A299] text-[10px] block">{ddDirectionLabel(activeDndOption?.direction)} (USD equiv):</span>
                  <span className="text-xl font-bold text-amber-400">
                    {dndResult.hasRate && ddFx.rate > 0 ? `$${Math.round(dndResult.accruedChargesINR / ddFx.rate)}` : '—'}
                  </span>
                  <span className="text-[10px] text-[#A8A299] font-sans block">{ddFxLabel}</span>
                </div>
                <div>
                  <span className="font-sans text-[#A8A299] text-[10px] block">Total {ddDirectionLabel(activeDndOption?.direction).toLowerCase()} (INR):</span>
                  <span className="text-xl font-bold text-rose-400">
                    {dndResult.hasRate ? formatINR(dndResult.accruedChargesINR) : '—'}
                  </span>
                </div>
              </div>
            </div>

            {/* B4: company tariffs (editable by Super Admin) + read-only built-in defaults */}
            <div data-dd-tariffs className="scroll-mt-4"><DdTariffManager /></div>
          </div>

          {/* Right Col: Fuel Gauge & Overdue Exposure List */}
          <div className="space-y-4">
            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-5 shadow-sm space-y-4">
              <h3 className="font-bold text-xs text-[#F4EFE6] uppercase tracking-wider flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400" />
                Fleet Demurrage Fuel Gauge
              </h3>

              {/* Visual Meter */}
              <div className="space-y-2">
                <div className="flex justify-between text-xs font-mono">
                  <span className="text-emerald-400 font-bold">{fleetSummary.running} Safe ({Math.round((fleetSummary.running / Math.max(1, totalFleetCount)) * 100)}%)</span>
                  <span className="text-amber-400 font-bold">{watchCount + criticalCount} Warning</span>
                  <span className="text-rose-400 font-bold">{overdueCount} Overdue</span>
                </div>
                {/* Fix 9 D2: boxes whose clock has not started, that have no D&D rate, or whose clock is closed are their own groups */}
                <div className="flex flex-wrap justify-between gap-2 text-[10.5px] font-mono text-[#A8A299]" data-dd-gauge-groups>
                  <span data-dd-gauge-running>{fleetSummary.running} Running</span>
                  <span data-dd-gauge-not-started>{fleetSummary.notStarted} Not started</span>
                  <span data-dd-gauge-no-rate>{fleetSummary.noRate} No rate</span>
                  <span data-dd-gauge-closed>{fleetSummary.closed} Closed</span>
                </div>
                <div className="w-full bg-[#16263F] h-3 rounded-full overflow-hidden flex">
                  <div className="bg-emerald-500 h-full" style={{ width: `${(fleetSummary.running / Math.max(1, totalFleetCount)) * 100}%` }}></div>
                  <div className="bg-amber-500 h-full" style={{ width: `${((watchCount + criticalCount) / Math.max(1, totalFleetCount)) * 100}%` }}></div>
                  <div className="bg-rose-600 h-full" style={{ width: `${(overdueCount / Math.max(1, totalFleetCount)) * 100}%` }}></div>
                  <div className="bg-zinc-500 h-full" style={{ width: `${((fleetSummary.notStarted + fleetSummary.noRate + fleetSummary.closed) / Math.max(1, totalFleetCount)) * 100}%` }}></div>
                </div>
              </div>

              {/* Overdue Items List */}
              <div className="pt-3 border-t border-[#1C2D4A] space-y-2">
                <span className="text-[10px] font-bold text-[#A8A299] uppercase tracking-wider block">
                  Top Demurrage Accruing Boxes:
                </span>
                <Shown step={10} list={activeFleetContainers
                  .filter(c => (dndByContainerId.get(c.id)?.accruedChargesINR || 0) > 0)
                  .sort((a, b) => (dndByContainerId.get(b.id)?.accruedChargesINR || 0) - (dndByContainerId.get(a.id)?.accruedChargesINR || 0))}>{c => {
                    const dd = dndByContainerId.get(c.id)!;
                    return (
                      <div key={c.id} className="p-2.5 rounded-lg bg-[#16263F] border border-rose-900/50 flex justify-between items-center text-xs">
                        <div>
                          <span className="font-mono font-bold text-rose-300 block">{c.containerNumber}</span>
                          <span className="text-[10px] text-[#A8A299]">{c.shipperName} ({c.shipmentId})</span>
                        </div>
                        <div className="text-right">
                          <span className="font-mono font-bold text-rose-400 block">{formatINR(dd.accruedChargesINR)}</span>
                          <span className="text-[9px] text-[#A8A299]">Accrued ({dd.expiredDays}d)</span>
                        </div>
                      </div>
                    );
                  }}</Shown>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════════
         SUB-MODULE 4: CFS CHARGE CALCULATOR (THE BIG ONE)
         ══════════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'cfs' && cfsSamples.length === 0 && (
        <div data-cfs-no-samples className="p-8 text-center text-xs text-[#A8A299] border border-dashed border-[#26395A] rounded-xl bg-[#0F1D33]">
          No CFS tariff is set for your company. The sample CFS rates are not shown here (they are not any company's real tariff).
        </div>
      )}
      {activeTab === 'cfs' && cfsSamples.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Left 2 Cols: 5-Step Workflow UI */}
          <div className="lg:col-span-2 space-y-4">
            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-5 shadow-sm space-y-5">
              
              {/* Step indicator */}
              <div className="flex items-center justify-between pb-3 border-b border-[#1C2D4A]">
                <div>
                  <h2 className="text-sm font-bold text-[#F4EFE6] uppercase tracking-wider flex items-center gap-2">
                    <Sliders className="w-4 h-4 text-[#E88B2A]" />
                    5-Step CFS Charge & Ground Rent Estimator
                  </h2>
                  <p className="text-[11px] text-[#A8A299]">
                    Select CFS yard, container size, cargo classification, and days to calculate statutory GST charges
                  </p>
                </div>

                {/* Baseline 5-Day Test Button */}
                {!isNewTenantWorkspace() && (
                <button
                  onClick={() => {
                    setSelectedCfsId('cfs-allcargo-mun');
                    setSelectedEquipType("20'GP");
                    setSelectedCargoType('General Cargo');
                    setCfsDays(5);
                    setIsBaselineTest(true);
                    showToast('info', 'Loaded Audit Baseline', "Allcargo 20'GP General 5 days loaded = ₹45,626 exact match test.");
                  }}
                  className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-emerald-950 text-emerald-300 border border-emerald-800 hover:bg-emerald-900 transition-colors"
                >
                  Load Allcargo 5-Day Test (₹45,626)
                </button>
                )}
              </div>

              {/* Step 1: Pick CFS (12 CFS Grid) */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider flex items-center justify-between">
                  <span>Step 1: Pick Container Freight Station (Examples (not used))</span>
                  <span className="text-[10px] text-[#E88B2A] font-mono">
                    Selected: {CFS_TARIFF_MASTER.find(c => c.id === selectedCfsId)?.name}
                  </span>
                </label>
                {/* Round 11c fix 2 (Part 2.5): label these as reference tariffs so they do not
                    read as the company's own rate card. */}
                <p className="text-[10px] text-[#A8A299] font-mono">
                  Sample rates — set your own. These example rates are for calculator previews only; they are not the real tariff of any company named here and not your billed rates.
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                  {cfsSamples.map(cfs => {
                    const isSelected = selectedCfsId === cfs.id;
                    return (
                      <button
                        key={cfs.id}
                        type="button"
                        onClick={() => { setSelectedCfsId(cfs.id); setIsBaselineTest(false); }}
                        className={`p-2 rounded-lg text-left border transition-all text-xs flex flex-col justify-between ${
                          isSelected
                            ? 'bg-[#E88B2A]/20 border-[#E88B2A] text-[#F4EFE6] shadow'
                            : 'bg-[#16263F] border-[#26395A] text-[#A8A299] hover:text-[#F4EFE6] hover:bg-[#1E3558]'
                        }`}
                      >
                        <span className="font-bold text-[11px] truncate block">{cfs.name.split(',')[0]}</span>
                        <span className="text-[9.5px] text-[#A8A299] block">{cfs.zone}</span>
                        <span className="text-[9px] font-mono text-[#E88B2A] mt-1">{cfs.typicalCostRange.split(' ')[0]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step 2: Pick Container Type */}
              <div className="space-y-2 pt-2 border-t border-[#1C2D4A]">
                <label className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider block">
                  Step 2: Pick Container Equipment Specification
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {["20'GP", "40'GP", "40'HC", "20'RF", "40'RF", "20'OT", "40'OT", "20'FR", "40'FR", "20'TK"].map(t => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => { setSelectedEquipType(t); setIsBaselineTest(false); }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition-colors ${
                        selectedEquipType === t
                          ? 'bg-[#E88B2A] text-[#0A1628]'
                          : 'bg-[#16263F] text-[#A8A299] hover:text-[#F4EFE6] border border-[#26395A]'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              {/* Step 3: Pick Cargo Type */}
              <div className="space-y-2 pt-2 border-t border-[#1C2D4A]">
                <label className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider block">
                  Step 3: Cargo Nature & IMDG Surcharges
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { id: 'General Cargo', label: 'General Dry Cargo', desc: 'Standard tariff' },
                    { id: 'Hazardous / DG', label: 'Hazardous (IMDG)', desc: '1.5x - 1.7x ground rent' },
                    { id: 'Reefer', label: 'Reefer Temperature', desc: 'Daily plug power + 2.5x' },
                    { id: 'ODC / OOG', label: 'Over-Dimensional (ODC)', desc: '2.0x heavy crane rate' }
                  ].map(cg => (
                    <button
                      key={cg.id}
                      type="button"
                      onClick={() => { setSelectedCargoType(cg.id as any); setIsBaselineTest(false); }}
                      className={`p-2.5 rounded-lg text-left border transition-colors ${
                        selectedCargoType === cg.id
                          ? 'bg-[#E88B2A]/20 border-[#E88B2A] text-[#F4EFE6]'
                          : 'bg-[#16263F] border-[#26395A] text-[#A8A299] hover:text-[#F4EFE6]'
                      }`}
                    >
                      <span className="font-bold text-xs block">{cg.label}</span>
                      <span className="text-[10px] text-[#A8A299]">{cg.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Step 4: Days Slider */}
              <div className="space-y-2 pt-2 border-t border-[#1C2D4A]">
                <div className="flex justify-between items-center text-xs font-bold">
                  <span className="text-[#F4EFE6] uppercase tracking-wider">
                    Step 4: Duration at CFS Yard (Days of Ground Rent)
                  </span>
                  <span className="text-base font-mono text-[#E88B2A]">{cfsDays} Days</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={60}
                  value={cfsDays}
                  onChange={e => { setCfsDays(Number(e.target.value)); setIsBaselineTest(false); }}
                  className="w-full accent-[#E88B2A] cursor-pointer"
                />
                <div className="flex justify-between text-[10px] text-[#A8A299] font-mono">
                  <span>Day 1 (Free/Base)</span>
                  <span>Day 7 (Normal)</span>
                  <span>Day 15 (Penal Tier 3)</span>
                  <span>Day 30+ (Penal Tier 5)</span>
                </div>
              </div>

              {/* Step 4b: Additional CFS Extras */}
              <div className="pt-2 border-t border-[#1C2D4A] flex flex-wrap items-center gap-4 text-xs">
                <label className="flex items-center gap-1.5 cursor-pointer text-[#F4EFE6]">
                  <input
                    type="checkbox"
                    checked={hasWeighment}
                    onChange={e => setHasWeighment(e.target.checked)}
                    className="rounded border-[#26395A] bg-[#16263F] text-[#E88B2A]"
                  />
                  <span>Electronic Weighbridge (VGM)</span>
                </label>

                <label className="flex items-center gap-1.5 cursor-pointer text-[#F4EFE6]">
                  <input
                    type="checkbox"
                    checked={hasFumigation}
                    onChange={e => setHasFumigation(e.target.checked)}
                    className="rounded border-[#26395A] bg-[#16263F] text-[#E88B2A]"
                  />
                  <span>Fumigation Bay Preparation</span>
                </label>

                <label className="flex items-center gap-1.5 cursor-pointer text-[#F4EFE6]">
                  <input
                    type="checkbox"
                    checked={isWeekend}
                    onChange={e => setIsWeekend(e.target.checked)}
                    className="rounded border-[#26395A] bg-[#16263F] text-[#E88B2A]"
                  />
                  <span>Weekend / Port Holiday Gate-out (1.25x)</span>
                </label>
              </div>

            </div>
          </div>

          {/* Right Col: Step 5 See Breakdown & Rules Fired */}
          <div className="space-y-4">
            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-5 shadow-sm space-y-4">
              <div className="pb-3 border-b border-[#1C2D4A]">
                <span className="text-[10px] font-bold text-[#E88B2A] uppercase tracking-widest block font-mono">
                  STEP 5: TARIFF BREAKDOWN
                </span>
                <h3 className="font-bold text-sm text-[#F4EFE6]">
                  {cfsCalculationResult.cfs.name}
                </h3>
                <p className="text-[10px] text-[#A8A299]">
                  {selectedEquipType} • {selectedCargoType} • {cfsDays} Days
                </p>
              </div>

              {/* Itemized Line Items */}
              <div className="space-y-2 text-xs font-mono">
                <div className="flex justify-between py-1 border-b border-[#1C2D4A]/50">
                  <span className="font-sans text-[#A8A299]">Ground Rent:</span>
                  <span className="text-[#F4EFE6]">₹{cfsCalculationResult.breakdown.groundRent.toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-[#1C2D4A]/50">
                  <span className="font-sans text-[#A8A299]">Handling (THC):</span>
                  <span className="text-[#F4EFE6]">₹{cfsCalculationResult.breakdown.handling.toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-[#1C2D4A]/50">
                  <span className="font-sans text-[#A8A299]">EIR & Documentation:</span>
                  <span className="text-[#F4EFE6]">₹{cfsCalculationResult.breakdown.documentation.toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-[#1C2D4A]/50">
                  <span className="font-sans text-[#A8A299]">Forklift (2 moves):</span>
                  <span className="text-[#F4EFE6]">₹{cfsCalculationResult.breakdown.forklift.toLocaleString('en-IN')}</span>
                </div>
                {cfsCalculationResult.breakdown.weighment > 0 && (
                  <div className="flex justify-between py-1 border-b border-[#1C2D4A]/50">
                    <span className="font-sans text-[#A8A299]">Weighment (VGM):</span>
                    <span className="text-[#F4EFE6]">₹{cfsCalculationResult.breakdown.weighment.toLocaleString('en-IN')}</span>
                  </div>
                )}
                {cfsCalculationResult.breakdown.specialSurcharges > 0 && (
                  <div className="flex justify-between py-1 border-b border-[#1C2D4A]/50 text-amber-300">
                    <span className="font-sans">Special Surcharges:</span>
                    <span>₹{cfsCalculationResult.breakdown.specialSurcharges.toLocaleString('en-IN')}</span>
                  </div>
                )}

                <div className="pt-2 border-t border-[#1C2D4A] flex justify-between font-bold text-sm text-[#F4EFE6]">
                  <span className="font-sans">Subtotal:</span>
                  <span>₹{cfsCalculationResult.breakdown.subtotal.toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between text-xs text-[#A8A299]">
                  <span className="font-sans">GST @ 18% (SAC 996611):</span>
                  <span>₹{cfsCalculationResult.breakdown.gst18.toLocaleString('en-IN')}</span>
                </div>
                <div className="pt-2 border-t-2 border-[#E88B2A]/40 flex justify-between text-base font-black text-emerald-400">
                  <span className="font-sans">TOTAL (INR):</span>
                  <span>₹{cfsCalculationResult.breakdown.total.toLocaleString('en-IN')}</span>
                </div>
              </div>

              {/* Estimate Range */}
              <div className="p-2.5 rounded-lg bg-[#16263F] text-[10px] space-y-1">
                <span className="font-bold text-[#A8A299] uppercase block font-sans">Confidence Range:</span>
                <div className="flex justify-between font-mono text-[#F4EFE6]">
                  <span>Low: ₹{cfsCalculationResult.estimateRange.low.toLocaleString('en-IN')}</span>
                  <span className="font-bold text-emerald-400">Likely: ₹{cfsCalculationResult.estimateRange.likely.toLocaleString('en-IN')}</span>
                  <span>High: ₹{cfsCalculationResult.estimateRange.high.toLocaleString('en-IN')}</span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="space-y-2 pt-2">
                {/* Round 11c fix 2 (Part 2.5): pick the job explicitly so this does not save
                    to the first shipment every time. */}
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-[#A8A299] uppercase tracking-wider block">
                    Save to Job
                  </label>
                  <select
                    value={selectedCfsJobId}
                    onChange={e => setSelectedCfsJobId(e.target.value)}
                    className="w-full bg-[#0F1D33] border border-[#26395A] rounded px-2 py-1.5 text-xs text-[#F4EFE6] font-mono"
                  >
                    <option value="">— Select a job —</option>
                    {shipments.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.id} · {s.shipperName || s.consigneeName || ''}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  onClick={() => {
                    const target = selectedCfsJobId || '';
                    if (!target) {
                      showToast('error', 'Pick a job first', 'Choose which job to save these CFS charges to.');
                      return;
                    }
                    if (!shipments.some(s => s.id === target)) {
                      showToast('error', 'Job not found', `Shipment ${target} is no longer in the list.`);
                      return;
                    }
                    saveCfsChargeToShipment(target, {
                      cfsName: cfsCalculationResult.cfs.name,
                      total: cfsCalculationResult.breakdown.total,
                      subtotal: cfsCalculationResult.breakdown.subtotal
                    });
                  }}
                  className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs transition-colors shadow-md"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Save to Shipment Charges</span>
                </button>

                <button
                  onClick={() => {
                    showToast('info', 'Opening Print Dialog', 'Select "Save as PDF" to download high-resolution CFS estimate.');
                    window.print();
                  }}
                  className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#16263F] hover:bg-[#1E3558] text-[#F4EFE6] border border-[#26395A] font-semibold text-xs transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export Estimate PDF</span>
                </button>
              </div>

              {/* Terms Evaluator */}
              <div className="pt-3 border-t border-[#1C2D4A] space-y-1.5">
                <span className="text-[10px] font-bold text-[#A8A299] uppercase tracking-wider block">
                  Tariff Rules Fired:
                </span>
                <div className="space-y-1 text-[9.5px] text-[#A8A299]">
                  {cfsCalculationResult.rulesFired.map((r, idx) => (
                    <div key={idx} className="flex items-center gap-1.5">
                      <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                      <span>{r}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════════
         SUB-MODULE 5: WHATSAPP ALERT ENGINE & SIMULATOR
         ══════════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'alerts' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Left 2 Cols: Alert Templates & Interactive Simulator */}
          <div className="lg:col-span-2 space-y-4">
            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-[#1C2D4A]">
                <div>
                  <h2 className="text-sm font-bold text-[#F4EFE6] uppercase tracking-wider flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-emerald-400" />
                    Free-time messages
                  </h2>
                  <p className="text-[11px] text-[#A8A299]">
                    Message wording preview built from one of your containers that is near the end of free time.
                  </p>
                </div>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-300 border border-slate-600 uppercase">
                  PREVIEW ONLY
                </span>
              </div>

              {/* Template Selectors */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                {WHATSAPP_ALERT_TEMPLATES.map(t => (
                  <button
                    key={t.id}
                    onClick={() => setSelectedTemplateId(t.id)}
                    className={`p-3 rounded-lg text-left border transition-all ${
                      selectedTemplateId === t.id
                        ? 'bg-emerald-950/40 border-emerald-500 text-[#F4EFE6] shadow'
                        : 'bg-[#16263F] border-[#26395A] text-[#A8A299] hover:text-[#F4EFE6]'
                    }`}
                  >
                    <span className="font-bold text-xs block">{t.name}</span>
                    <span className="text-[10px] text-[#A8A299] mt-0.5 block">{t.triggerEvent}</span>
                  </button>
                ))}
              </div>

              {/* Live Preview & Send Box */}
              <div className="bg-[#16263F] border border-[#26395A] rounded-xl p-4 space-y-3">
                <div className="flex flex-col sm:flex-row items-center justify-between gap-2 pb-2 border-b border-[#26395A]">
                  <span className="font-bold text-xs text-[#F4EFE6]">
                    Preview:
                  </span>

                  <div className="flex items-center gap-2 w-full sm:w-auto">
                    <select
                      value={previewBox?.c.containerNumber || ''}
                      onChange={e => setSimulatedContainerNo(e.target.value)}
                      disabled={nearExpiryBoxes.length === 0}
                      className="bg-[#0F1D33] border border-[#26395A] rounded px-2 py-1 text-xs text-[#F4EFE6] font-mono"
                    >
                      {nearExpiryBoxes.length === 0 && <option value="">No containers near free-time end</option>}
                      {nearExpiryBoxes.map(({ c }) => (
                        <option key={c.id} value={c.containerNumber}>{c.containerNumber} ({String(c.shipperName || '').split(' ')[0] || '—'})</option>
                      ))}
                    </select>

                    <input
                      type="text"
                      value={customPhone}
                      placeholder="Recipient WhatsApp number"
                      onChange={e => setCustomPhone(e.target.value)}
                      className="bg-[#0F1D33] border border-[#26395A] rounded px-2 py-1 text-xs text-[#F4EFE6] font-mono w-44"
                    />
                  </div>
                </div>

                {/* Preformatted WhatsApp Bubble */}
                {previewBox ? (
                  <div className="bg-[#075E54]/20 border border-[#128C7E]/40 rounded-xl p-4 font-sans text-xs text-[#F4EFE6] whitespace-pre-line leading-relaxed shadow-inner">
                    {fillWhatsAppTemplate(selectedTemplateId, {
                      SHIPPER_NAME: previewBox.c.shipperName || 'Customer',
                      'CONTAINER#': previewBox.c.containerNumber,
                      CFS_NAME: previewBox.c.cfsName || 'the CFS',
                      EXPIRY_DATE: previewBox.dd!.expiryDateFormatted,
                      CURRENT_CFS_COST: (previewBox.c.cfsChargesAccruedINR || 0).toLocaleString('en-IN'),
                      DEMURRAGE_RATE: previewBox.dd!.currentDailyRateINR.toLocaleString('en-IN'),
                      DAILY_RATE: previewBox.dd!.currentDailyRateINR.toLocaleString('en-IN'),
                      DAYS_OVERDUE: String(previewBox.dd!.expiredDays),
                      TOTAL_ACCRUED: previewBox.dd!.accruedChargesINR.toLocaleString('en-IN'),
                      TRACKING_LINK: previewLink,
                      CONTACT_PHONE: (firmDetails as any)?.whatsappNumber || firmDetails?.phone || '—',
                      FIRM_NAME: firmDetails?.tradeName || firmDetails?.legalName || 'Operations Desk',
                    })}
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-[#26395A] p-4 text-xs text-[#A8A299] text-center">
                    No containers near free-time end
                  </div>
                )}

                <div className="flex justify-end">
                  <button
                    disabled={!previewBox || !customPhone.trim()}
                    title={!previewBox ? 'No containers near free-time end' : !customPhone.trim() ? 'Enter the recipient number first' : undefined}
                    onClick={() => {
                      if (!previewBox) return;
                      if (!managedContainers.some(m => m.containerNumber === previewBox.c.containerNumber)) {
                        showToast('error', 'Alert not recorded', 'Save a stage for this container first so the alert can be logged against it.');
                        return;
                      }
                      // Fix 11 I3: saved as a draft with the box's own D&D figures (nothing is sent)
                      if (sendContainerWhatsAppAlert(previewBox.c.containerNumber, selectedTemplateId, customPhone.trim(), { ...(previewBox.dd as any), trackingLink: previewLink })) {
                        showToast('info', 'Alert draft saved (not sent)', `No WhatsApp gateway is connected. Send it to ${customPhone.trim()} from WhatsApp yourself.`);
                      }
                    }}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-xs transition-colors shadow-md"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Save alert draft</span>
                  </button>
                </div>
              </div>
            </div>

            {/* 50+ Alert History Log Table */}
            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden shadow-sm">
              <div className="p-4 border-b border-[#1C2D4A] bg-[#16263F] flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-xs text-[#F4EFE6] uppercase tracking-wider">
                    Messages prepared ({alertHistory.length})
                  </h3>
                  <p className="text-[10px] text-[#A8A299]">
                    {alertCounts.total === 0 ? 'No messages prepared yet' : `${alertCounts.opened} of ${alertCounts.total} opened or replied · ${alertCounts.acted} acted on`}
                  </p>
                </div>
              </div>

              <div className="max-h-[360px] overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#16263F]/50 text-[#A8A299] text-[10px] font-bold border-b border-[#26395A]">
                    <tr>
                      <th className="p-2.5">Time</th>
                      <th className="p-2.5">Alert Type</th>
                      <th className="p-2.5">Recipient</th>
                      <th className="p-2.5">Message Preview</th>
                      <th className="p-2.5 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1C2D4A] font-mono text-[11px]">
                    {alertHistory.slice(0, 15).map(alt => (
                      <tr key={alt.id} className="hover:bg-[#16263F]/40">
                        <td className="p-2.5 text-[#A8A299]">{auditTimeText(alt.timestamp)}</td>
                        <td className="p-2.5 font-bold text-[#E88B2A]">{alt.type}</td>
                        <td className="p-2.5 font-sans text-[#F4EFE6]">{alt.recipient}</td>
                        <td className="p-2.5 font-sans text-[#A8A299] max-w-xs truncate">{alt.messagePreview}</td>
                        <td className="p-2.5 text-right">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            alt.status === 'action_taken' ? 'bg-teal-950 text-teal-300' : alt.status === 'replied' ? 'bg-emerald-950 text-emerald-300' : 'bg-blue-950 text-blue-300'
                          }`}>
                            {alt.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Right Col: Performance Stats */}
          <div className="space-y-4">
            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-5 shadow-sm space-y-4">
              <h3 className="font-bold text-xs text-[#F4EFE6] uppercase tracking-wider">
                Messages prepared
              </h3>

              {alertCounts.total === 0 ? (
                <p className="text-xs text-[#A8A299]">No messages prepared yet</p>
              ) : (
                <div className="space-y-3 text-xs">
                  {[
                    { label: 'Prepared', value: alertCounts.total, bar: 'bg-emerald-500', pct: 100 },
                    { label: 'Opened or replied', value: alertCounts.opened, bar: 'bg-emerald-500', pct: (alertCounts.opened / alertCounts.total) * 100 },
                    { label: 'Action taken', value: alertCounts.acted, bar: 'bg-sky-500', pct: (alertCounts.acted / alertCounts.total) * 100 },
                  ].map(r => (
                    <div key={r.label}>
                      <div className="flex justify-between text-[#A8A299] mb-1">
                        <span>{r.label}:</span>
                        <span className="font-mono font-bold text-[#F4EFE6]">{r.value}</span>
                      </div>
                      <div className="w-full bg-[#16263F] h-2 rounded-full overflow-hidden">
                        <div className={`${r.bar} h-full`} style={{ width: `${r.pct}%` }}></div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════════
         SUB-MODULE 6: BILLING & INVOICES (GST SAC 996611 @ 18%)
         ══════════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'billing' && (
        <div className="space-y-4">
          {/* Pricing Models Comparison Strip */}
          {/* MAPS's own price list is only shown on the demo company. Customer companies never see it. */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {demoOnly(CONTAINER_CONTROL_PRICING_PLANS).map(plan => (
              <div
                key={plan.id}
                className={`bg-[#0F1D33] border rounded-xl p-4 shadow-sm flex flex-col justify-between ${
                  plan.isPopular ? 'border-[#E88B2A] ring-1 ring-[#E88B2A]/40' : 'border-[#26395A]'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
                    <span className="font-bold text-sm text-[#F4EFE6]">{plan.name}</span>
                    <span className="text-[9px] font-bold px-2 py-0.5 rounded bg-[#16263F] text-[#E88B2A] border border-[#26395A]">
                      {plan.badge}
                    </span>
                  </div>
                  <div className="mt-2 text-base font-bold font-mono text-[#E88B2A]">
                    {plan.priceLabel}
                  </div>
                  <p className="text-[11px] text-[#A8A299] mt-1">
                    {plan.description}
                  </p>
                  <ul className="mt-3 space-y-1.5 text-[10.5px] text-[#F4EFE6]">
                    {plan.features.map((f, i) => (
                      <li key={i} className="flex items-center gap-1.5">
                        <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ))}
          </div>

          {/* Fix 9 C15: the company's real D&D billing: boxes with unbilled D&D and the D&D invoices made from the clock */}
          <DdBoxesToBill />
          <DdInvoicesList />

          {/* 8 Container Control Invoices Table (demo sample only; a customer company never sees it) */}
          {!isNewTenantWorkspace() && (
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-[#1C2D4A] bg-[#16263F] flex flex-col sm:flex-row items-center justify-between gap-2">
              <div>
                <h3 className="font-bold text-xs text-[#F4EFE6] uppercase tracking-wider">
                  Container Control Monthly Invoices (GST SAC 996611 @ 18%)
                </h3>
                <p className="text-[10px] text-[#A8A299]">
                  One bill per customer for the month, with your bank details
                </p>
              </div>

              <span className="px-2 py-1 rounded bg-[#0F1D33] border border-[#26395A] text-[10px] font-bold text-[#A8A299]" data-cc-demo-sample>
                Demo sample (demo company only). Real D&amp;D billing is in &quot;Boxes to bill&quot; above.
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs min-w-[900px]">
                <thead className="bg-[#16263F]/50 text-[#A8A299] text-[10px] font-bold border-b border-[#26395A]">
                  <tr>
                    <th className="p-3">Invoice #</th>
                    <th className="p-3">Customer / Party</th>
                    <th className="p-3">Billing Model</th>
                    <th className="p-3">Date</th>
                    <th className="p-3">Due Date</th>
                    <th className="p-3 text-right">Subtotal</th>
                    <th className="p-3 text-right">Total (INR)</th>
                    <th className="p-3">Status</th>
                    <th className="p-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1C2D4A] font-mono">
                  {containerControlInvoices.length === 0 && (
                    <tr><td colSpan={9} className="p-4 text-center font-sans text-[11px] text-[#6E6A64]">No container invoices yet.</td></tr>
                  )}
                  {containerControlInvoices.map(inv => (
                    <tr key={inv.id} className="hover:bg-[#16263F]/40 transition-colors">
                      <td className="p-3 font-bold text-[#E88B2A]">{inv.invoiceNumber}</td>
                      <td className="p-3 font-sans font-medium text-[#F4EFE6]">{inv.customerName}</td>
                      <td className="p-3 font-sans text-[#A8A299]">{inv.billingModel}</td>
                      <td className="p-3 text-[#A8A299]">{formatDateStandard(inv.invoiceDate)}</td>
                      <td className="p-3 text-[#F4EFE6]">{formatDateStandard(inv.dueDate)}</td>
                      <td className="p-3 text-right text-[#A8A299]">₹{inv.subtotal.toLocaleString('en-IN')}</td>
                      <td className="p-3 text-right font-bold text-emerald-400">₹{inv.totalINR.toLocaleString('en-IN')}</td>
                      <td className="p-3 font-sans">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          inv.status === 'Paid'
                            ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                            : inv.status === 'Overdue'
                            ? 'bg-rose-950 text-rose-300 border border-rose-800'
                            : 'bg-amber-950 text-amber-300 border border-amber-800'
                        }`}>
                          {inv.status} {inv.daysOverdue ? `(${inv.daysOverdue}d)` : ''}
                        </span>
                      </td>
                      <td className="p-3 text-right font-sans">
                        <div className="flex items-center justify-end gap-1.5">
                          {inv.status !== 'Paid' && (
                            <button
                              onClick={() => markContainerInvoicePaid(inv.id)}
                              className="px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold whitespace-nowrap shrink-0"
                            >
                              Mark Paid
                            </button>
                          )}
                          <button
                            onClick={() => setSelectedInvoiceForView(inv)}
                            className="px-2.5 py-1 rounded bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] text-xs font-bold whitespace-nowrap shrink-0"
                          >
                            View Invoice
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          )}
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════════
         SUB-MODULE 7: PARTY LEDGER WITH AGING (5 Buckets)
         ══════════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'ledger' && (
        <div className="space-y-4">
          {customerLedgers.length === 0 && (
            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-6 text-center text-[11px] text-[#6E6A64]">
              No party ledgers yet. A ledger appears here once a customer has container invoices or payments.
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {customerLedgers.map(led => (
              <div key={led.customerId} className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 shadow-sm space-y-3 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
                    <div>
                      <h3 className="font-bold text-xs text-[#F4EFE6]">{led.customerName}</h3>
                      <span className="text-[10px] text-[#A8A299] font-mono">GSTIN: {led.gstin}</span>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] text-[#A8A299] block">Closing Balance:</span>
                      <span className={`text-base font-bold font-mono ${led.closingBalance > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                        {formatINR(led.closingBalance)} {led.closingBalance > 0 ? '(Dr)' : '(Nil)'}
                      </span>
                    </div>
                  </div>

                  {/* Aging Stacked Bar */}
                  <div className="space-y-1.5 pt-2">
                    <span className="text-[10px] font-bold text-[#A8A299] uppercase tracking-wider block">
                      Ageing:
                    </span>
                    <div className="w-full bg-[#16263F] h-2.5 rounded-full overflow-hidden flex">
                      <div className="bg-emerald-500 h-full" style={{ width: `${led.aging.current > 0 ? 30 : 0}%` }}></div>
                      <div className="bg-amber-500 h-full" style={{ width: `${led.aging.days16to30 > 0 ? 30 : 0}%` }}></div>
                      <div className="bg-orange-500 h-full" style={{ width: `${led.aging.days31to60 > 0 ? 25 : 0}%` }}></div>
                      <div className="bg-rose-600 h-full" style={{ width: `${led.aging.days61to90 > 0 ? 15 : 0}%` }}></div>
                    </div>
                    <div className="flex justify-between text-[9px] font-mono text-[#A8A299]">
                      <span>0-15d: ₹{led.aging.current}</span>
                      <span>16-30d: ₹{led.aging.days16to30}</span>
                      <span>31-60d: ₹{led.aging.days31to60}</span>
                      <span>61-90d: ₹{led.aging.days61to90}</span>
                    </div>
                  </div>

                  {/* Transactions Table */}
                  <div className="mt-3 border border-[#1C2D4A] rounded-lg overflow-hidden">
                    <table className="w-full text-left text-[10px]">
                      <thead className="bg-[#16263F] text-[#A8A299] border-b border-[#26395A]">
                        <tr>
                          <th className="p-1.5">Date</th>
                          <th className="p-1.5">Description</th>
                          <th className="p-1.5 text-right">Debit (₹)</th>
                          <th className="p-1.5 text-right">Credit (₹)</th>
                          <th className="p-1.5 text-right">Balance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1C2D4A] font-mono">
                        {led.entries.map(e => (
                          <tr key={e.id}>
                            <td className="p-1.5 text-[#A8A299]">{e.date}</td>
                            <td className="p-1.5 font-sans text-[#F4EFE6]">{e.description}</td>
                            <td className="p-1.5 text-right text-rose-300">{e.debit > 0 ? e.debit.toLocaleString('en-IN') : '-'}</td>
                            <td className="p-1.5 text-right text-emerald-400">{e.credit > 0 ? e.credit.toLocaleString('en-IN') : '-'}</td>
                            <td className="p-1.5 text-right font-bold text-[#F4EFE6]">₹{e.runningBalance.toLocaleString('en-IN')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    onClick={() => {
                      showToast('info', 'Opening Statement', `Generating monthly ledger statement for ${led.customerName}`);
                      window.print();
                    }}
                    className="flex items-center gap-1 px-3 py-1 text-xs font-semibold rounded bg-[#16263F] hover:bg-[#1E3558] text-[#F4EFE6] border border-[#26395A]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Monthly Statement</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════════
         MODAL: LIFECYCLE PROGRESSION & ADVANCE STAGE (Sub-Module 2)
         ══════════════════════════════════════════════════════════════════════════ */}
      {selectedContainerForLifecycle && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 animate-fade-in no-print">
          <div className="relative w-full max-w-3xl bg-[#0F1D33] border border-[#26395A] rounded-2xl shadow-2xl p-6 space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-[#1C2D4A]">
              <div>
                <span className="text-[10px] font-mono text-[#E88B2A] font-bold uppercase tracking-wider">
                  CONTAINER
                </span>
                <h2 className="text-lg font-bold text-[#F4EFE6]">
                  {selectedContainerForLifecycle.containerNumber} ({selectedContainerForLifecycle.direction})
                </h2>
                <p className="text-xs text-[#A8A299]">
                  {[containerPartyName(selectedContainerForLifecycle), selectedContainerForLifecycle.cfsName].filter(Boolean).join(' • ')}
                </p>
              </div>
              <button
                onClick={() => setSelectedContainerForLifecycle(null)}
                className="p-1.5 rounded-lg text-[#A8A299] hover:text-[#F4EFE6] hover:bg-[#1D3251]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Current Stage Highlight */}
            <div className="bg-[#16263F] border border-[#26395A] rounded-xl p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4 text-xs">
              <div className="min-w-0 flex-1">
                <span className="text-[#A8A299] block">Stage now:</span>
                <span className="text-base font-bold text-[#E88B2A] uppercase">
                  {selectedContainerForLifecycle.currentStage}
                </span>
                <p className="text-[11px] text-[#A8A299] mt-0.5 font-mono">
                  Current location: {selectedContainerForLifecycle.cfsLocation || '—'} • {(() => {
                    const ddc = dndByContainerId.get(selectedContainerForLifecycle.id) || fleetRowDnD(selectedContainerForLifecycle, shipments, ddTariffs, { sailings: sailings as any[] });
                    if (!ddc.clockStarted && !ddc.isClosed) return ddc.statusText;
                    if (!ddc.hasRate) return ddc.rateMissingMessage;
                    return ddc.clockStarted && !ddc.isClosed
                      ? `D&D clock running (${ddc.clockKind.toLowerCase()} since ${ddc.startDateFormatted})${ddAccruedText(ddc) ? ` • ${ddAccruedText(ddc)}` : ''}`
                      : ddc.isClosed ? `${ddc.statusText} • ${ddc.daysUsed} day${ddc.daysUsed === 1 ? '' : 's'} used • Final charge ₹${ddc.accruedChargesINR.toLocaleString('en-IN')}` : ddc.statusText;
                  })()}
                </p>
                {(() => {
                  const ddf = dndByContainerId.get(selectedContainerForLifecycle.id) || fleetRowDnD(selectedContainerForLifecycle, shipments, ddTariffs, { sailings: sailings as any[] });
                  return <p className="text-[10px] text-[#A8A299] mt-0.5 font-mono" data-free-days-source>{ddf.freeDaysText}</p>;
                })()}
                {(() => {
                  const lb = ddBillingById.get(selectedContainerForLifecycle.id);
                  const txt = lb ? ddBillingText(lb) : '';
                  return (
                    <div className="mt-1 flex flex-wrap items-center gap-2" data-lifecycle-dd-billing>
                      {txt && <span className={`text-[11px] font-bold font-mono ${lb!.toBill > 0 ? 'text-amber-300' : 'text-emerald-400'}`}>{txt}</span>}
                      <CreateDdInvoiceButton row={selectedContainerForLifecycle} billing={lb} />
                    </div>
                  );
                })()}
              </div>

              {/* Fast Advance Dropdown */}
              <div className="grid grid-cols-1 gap-1.5 sm:w-60 shrink-0">
                <span className="text-xs text-[#F4EFE6] font-semibold">Move to the next stage</span>
                <input
                  type="date"
                  value={advanceDate}
                  max={getSystemDateISO()}
                  onChange={e => setAdvanceDate(e.target.value)}
                  title="Date this stage happened (blank = today)"
                  className="bg-[#0F1D33] border border-[#26395A] rounded-lg px-2 py-1.5 text-xs text-[#F4EFE6] font-mono"
                />
                <select
                  onChange={e => {
                    const nextStage = e.target.value;
                    if (nextStage) {
                      const ok = updateContainerStage(selectedContainerForLifecycle.id, nextStage as any, undefined, { stageDate: advanceDate || undefined, base: selectedContainerForLifecycle });
                      if (ok) {
                        setVgmGateStagePending('');
                        setVgmOverrideReason('');
                        setAdvanceDate('');
                        setSelectedContainerForLifecycle(null);
                      } else {
                        setVgmGateStagePending(nextStage);
                        e.target.value = '';
                      }
                    }
                  }}
                  className="bg-[#0F1D33] border border-[#E88B2A] rounded-lg px-3 py-1.5 text-xs text-[#F4EFE6] font-bold"
                  defaultValue=""
                >
                  <option value="" disabled>Choose the stage</option>
                  {advanceStageOptions(
                    selectedContainerForLifecycle.direction === 'Import' ? 'Import' : 'Export',
                    selectedContainerForLifecycle.currentStage
                  ).map((stg, i) => (
                    // Fix 11 E5: the next stage; anything further is a skip and asks for a reason
                    <option key={stg} value={stg}>{i === 0 ? stg : `Skip to ${stg} (reason needed)`}</option>
                  ))}
                </select>
              </div>
            </div>

            <ContainerDetailsEditor key={selectedContainerForLifecycle.id} row={selectedContainerForLifecycle} />

            {vgmGateStagePending && (
              <div className="bg-rose-950/40 border border-rose-700/70 rounded-xl p-3 space-y-2 text-xs">
                {(() => {
                  // Fix 11 D2 / D14 / E5: the same gate the save uses, so the reasons shown are the reasons it refused
                  const gate = boxStageGate(selectedContainerForLifecycle as any, vgmGateStagePending, {
                    job: shipments.find(j => j.id === selectedContainerForLifecycle.shipmentId) as any,
                    vgms: vgmDeclarations as any[], deliveryOrders: deliveryOrders as any[], dgShipments: dgShipments as any[],
                  });
                  const blockedOverride = gate.overrideAction && !can(currentUser, gate.overrideAction);
                  return (
                    <>
                      <p className="text-rose-200 font-bold">{selectedContainerForLifecycle.containerNumber} cannot move to {vgmGateStagePending} yet:</p>
                      <ul className="list-disc pl-4 text-[11px] text-rose-100/90 space-y-0.5">{gate.problems.map(p => <li key={p.message}>{p.message}</li>)}</ul>
                      <p className="text-[11px] text-rose-100/80">
                        {blockedOverride ? 'Only Finance or a Super Admin can override the Delivery Order check.' : 'Fix these first, OR enter an override reason (saved in the audit log):'}
                      </p>
                    </>
                  );
                })()}
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={vgmOverrideReason}
                    onChange={e => setVgmOverrideReason(e.target.value)}
                    placeholder="Reason (e.g., Weighbridge slip WB-991 verified manually; carrier ACK pending)"
                    className="flex-1 bg-[#0A1628] border border-rose-700/60 rounded-lg px-2.5 py-1.5 text-xs text-[#F4EFE6]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!vgmOverrideReason.trim()) {
                        showToast('error', 'Override Reason Required', 'Enter a reason before moving the container without these checks.');
                        return;
                      }
                      const ok = updateContainerStage(
                        selectedContainerForLifecycle.id,
                        vgmGateStagePending as any,
                        `[OVERRIDE: ${vgmOverrideReason.trim()}]`,
                        { stageDate: advanceDate || undefined, base: selectedContainerForLifecycle }
                      );
                      if (ok) {
                        setAdvanceDate('');
                        setVgmGateStagePending('');
                        setVgmOverrideReason('');
                        setSelectedContainerForLifecycle(null);
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-slate-950 font-bold whitespace-nowrap"
                  >
                    Log Override &amp; Advance
                  </button>
                  <button
                    type="button"
                    onClick={() => { setVgmGateStagePending(''); setVgmOverrideReason(''); }}
                    className="px-2.5 py-1.5 rounded-lg bg-[#16263F] text-[#A8A299] font-semibold"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* Equipment Interchange Receipts (EIR) */}
            {(selectedContainerForLifecycle.eirLog && selectedContainerForLifecycle.eirLog.length > 0) && (
              <div className="space-y-2">
                <span className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider block">
                  Equipment Interchange Receipts (EIR):
                </span>
                <div className="space-y-1.5 max-h-36 overflow-y-auto">
                  {selectedContainerForLifecycle.eirLog.map((eir, idx) => (
                    <div key={idx} className="p-2.5 rounded-lg bg-[#16263F] border border-sky-800/60 flex justify-between items-start gap-2 text-xs">
                      <div>
                        <span className="font-bold text-sky-300 font-mono">
                          EIR {eir.eirNumber} • {eir.direction === 'IN' ? 'EIR In' : 'EIR Out'}
                        </span>
                        <span className="text-[10px] text-[#A8A299] block">
                          Condition: {eir.condition || '—'} • By {eir.recordedBy}
                        </span>
                      </div>
                      <span className="font-mono text-[10px] text-[#A8A299] shrink-0">
                        {formatStageTimestampDisplay(`${eir.date}${eir.time ? ` ${eir.time}` : ''}`)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Audit History Log */}
            <div className="space-y-2">
              <span className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider block">
                Stages recorded
              </span>
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {selectedContainerForLifecycle.stageHistory.length === 0 && <p className="text-[11px] text-[#A8A299]">No stage recorded on this box yet. The stage above follows the job.</p>}
                {selectedContainerForLifecycle.stageHistory.map((h, i) => (
                  <div key={i} className="p-2.5 rounded-lg bg-[#16263F] border border-[#26395A] flex justify-between items-center text-xs">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      <div>
                        <span className="font-bold text-[#F4EFE6] uppercase">{h.stage}</span>
                        {h.notes && <span className="text-[10px] text-sky-300 block">{h.notes}</span>}
                        <span className="text-[10px] text-[#A8A299] block">{h.location || '—'} • By {h.updatedBy}</span>
                      </div>
                    </div>
                    <span className="font-mono text-[10px] text-[#A8A299] shrink-0">{formatStageTimestampDisplay(h.timestamp)}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-between items-center pt-3 border-t border-[#1C2D4A]">
              <button
                onClick={() => {
                  setSelectedContainerForPublic(selectedContainerForLifecycle.containerNumber);
                  setSelectedContainerForLifecycle(null);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#16263F] hover:bg-[#1E3558] text-xs font-semibold text-sky-400 border border-[#26395A]"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>See what the customer sees</span>
              </button>
              {mayOpenJobs && shipments.some(j => j.id === selectedContainerForLifecycle.shipmentId) && (
                <button
                  data-box-open-job
                  onClick={() => { const id = selectedContainerForLifecycle.shipmentId!; setSelectedContainerForLifecycle(null); requestJobTab(id, 'containers'); setActiveView('shipments'); setViewParam(id); }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#16263F] hover:bg-[#1E3558] text-xs font-semibold text-[#E88B2A] border border-[#26395A] ml-2 mr-auto"
                >
                  Open job {jobNumberOf(shipments.find(j => j.id === selectedContainerForLifecycle.shipmentId))}
                </button>
              )}

              <button
                onClick={() => setSelectedContainerForLifecycle(null)}
                className="px-4 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════════
         GLOBAL MODALS INTEGRATION
         ══════════════════════════════════════════════════════════════════════════ */}
      <AddContainerModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
      />

      <BulkImportContainersModal
        isOpen={isBulkModalOpen}
        onClose={() => setIsBulkModalOpen(false)}
      />

      <EirEntryModal isOpen={isScannerOpen} onClose={() => setIsScannerOpen(false)} fleet={activeFleetContainers} />

      <ContainerInvoiceModal
        invoice={selectedInvoiceForView}
        onClose={() => setSelectedInvoiceForView(null)}
      />

      {selectedContainerForWa && (() => {
        const waDd = dndByContainerId.get(selectedContainerForWa.id) || fleetRowDnD(selectedContainerForWa, shipments, ddTariffs, { sailings: sailings as any[] });
        return (
          <WhatsAppPreviewModal
            isOpen={true}
            onClose={() => setSelectedContainerForWa(null)}
            recipientName={selectedContainerForWa.shipperName}
            phoneNumber={partyWhatsAppNumber(parties as any[], selectedContainerForWa.shipperName)}
            shipmentId={selectedContainerForWa.shipmentId}
            defaultMessage={`Dear ${selectedContainerForWa.shipperName},\n\nYour container *${selectedContainerForWa.containerNumber}* (${selectedContainerForWa.equipmentType}) at *${selectedContainerForWa.cfsName}* has *${waDd.statusText}*.\n\nFree time expires: ${waDd.expiryDateFormatted}\nDaily demurrage if delayed: ₹${waDd.currentDailyRateINR.toLocaleString('en-IN')}/day`}
          />
        );
      })()}

      {/* Fix 10 D11: D&D reminder email draft */}
      {emailContainer && (() => {
        const dd = dndByContainerId.get(emailContainer.id) || fleetRowDnD(emailContainer, shipments, ddTariffs, { sailings: sailings as any[] });
        return (
          <EmailDraftModal
            isOpen={true}
            onClose={() => setEmailContainer(null)}
            kind="dd_reminder"
            shipmentId={emailContainer.shipmentId}
            context={{
              docNumber: emailContainer.containerNumber,
              partyName: emailContainer.shipperName,
              containerText: `${emailContainer.containerNumber} (${emailContainer.equipmentType})`,
              amountText: dd?.accruedChargesINR ? `₹${Number(dd.accruedChargesINR).toLocaleString('en-IN')}` : undefined,
              extraLine: dd?.expiryDateFormatted ? `Free time expires: ${dd.expiryDateFormatted}.` : undefined,
            }}
          />
        );
      })()}

    </div>
  );
};
