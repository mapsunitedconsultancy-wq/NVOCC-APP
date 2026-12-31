import { EmptyRow, Shown } from '../../components/common/EmptyList';
import { carrierFilterOptions, matchesCarrier as carrierMatches } from '../../lib/carrierOptions';
import React, { useState } from 'react';
import { assignedPersonText } from '../../lib/userAdmin';
import { statusPillLabel } from '../../lib/trackingMilestones';
import { shipmentOnLane, tradeLanes } from '../../lib/dashboardMetrics';
import { findPort } from '../../lib/portList';
import { formatDateStandard as fmtLaneDate } from '../../utils/systemClock';
const LaneMap = React.lazy(() => import('./LaneMap'));
import { activeTimelineJobs, buildTimeline } from '../../lib/timelineView';
import { useApp } from '../../context/AppContext';
import { Shipment, ShipmentStatus } from '../../types';
import { StatusPill } from '../../components/common/StatusPill';
import { formatINR, getShipmentStatusBadge } from '../../utils/formatters';
import { shipmentDeleteBlockReason } from '../../lib/shipmentDelete';
import { canViewFinancialMetrics, cannotReason } from '../../utils/rbac';
import { computeJobPnl, getActiveTelemetry } from '../../lib/jobPnl';
import { makeRateFor } from '../../lib/moneyFacts';
import { getToday, getVoyageDateFlags } from '../../lib/time';
import { resolveJobRoute, ORIGIN_MISSING_LABEL } from '../../lib/importRoute';
import { formatDateStandard, getSystemDate } from '../../utils/systemClock';
import { buildCsv } from '../../lib/csvCell';
import { useJobTracking } from '../../lib/useJobTracking';
import { useNextSteps } from '../../lib/useNextSteps';
import { StatusDot } from '../../components/common/NextStepLine';
import {
  Ship,
  Plus,
  Download,
  Upload,
  LayoutList,
  Kanban,
  CalendarRange,
  Globe,
  Filter,
  Search,
  MoreVertical,
  Eye,
  FileText,
  MessageSquare,
  Trash2,
  Copy,
  ChevronDown,
  CheckSquare,
  Square,
  AlertTriangle,
  Pin
} from 'lucide-react';

interface ShipmentsPageProps {
  onOpenNewShipment: () => void;
  onSelectShipment: (id: string) => void;
}

export const ShipmentsPage: React.FC<ShipmentsPageProps> = ({
  onOpenNewShipment,
  onSelectShipment
}) => {
  const { shipments, parties, sailings, deleteShipment, togglePinShipment, showToast, currentUser, viewParam, invoices, vendorBills, hbls, mbls, documents, deliveryOrders, vgmDeclarations, exchangeRates } = useApp();
  // Fix 11 C8 (found in self-review): the CSV revenue is the job's invoiced revenue (computeJobPnl, as Reports), never a
  // figure stored on the job
  const rateFor = React.useMemo(() => makeRateFor(invoices as any[], exchangeRates as any[]), [invoices, exchangeRates]);
  const deleteContext = { invoices, vendorBills, hbls, mbls, documents, deliveryOrders, vgmDeclarations };
  // A2: the status shown comes from the job's recorded events, the same on every screen
  const { trackingOf, carrierScacOf } = useJobTracking();
  const { activeShipmentsCount, activeContainersCount } = getActiveTelemetry(shipments);
  // Fix 9 C1: one lane list (POL -> POD, grouped by port code) for the lane cards AND the world map.
  const portRows = React.useMemo(() => tradeLanes(shipments, { portName: code => findPort(code)?.name }), [shipments]);
  const [laneFilter, setLaneFilter] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<'table' | 'kanban' | 'timeline' | 'map'>('table');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [carrierFilter, setCarrierFilter] = useState<string>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showFilters, setShowFilters] = useState(false);
  // G5: a dashboard card can open the register on exactly the jobs it counts ("filter:ids:MT-1,MT-2")
  const [idFilter, setIdFilter] = useState<string[] | null>(null);
  // Fix 15b S1: every job's next step, worked out once per data change (not per row); "Late only" filter
  const { steps: nextSteps, failed: nextStepsFailed, now: nextStepNow } = useNextSteps();
  const [lateOnly, setLateOnly] = useState(false);
  const lateJobs = React.useMemo(() => (nextSteps ? [...nextSteps.values()].filter(x => x?.late).length : 0), [nextSteps]);

  // Sync drilldown filters from KPI clicks
  React.useEffect(() => {
    if (viewParam?.startsWith('filter:ids:')) {
      setIdFilter(viewParam.slice('filter:ids:'.length).split(',').filter(Boolean));
    } else if (viewParam && viewParam.startsWith('filter:')) {
      setIdFilter(null);
    }
    if (viewParam) {
      if (viewParam === 'filter:late') setLateOnly(true);
      if (viewParam === 'filter:delayed') {
        setStatusFilter('delayed');
      } else if (viewParam === 'filter:active') {
        setStatusFilter('at_port');
      } else if (viewParam === 'filter:transit') {
        setStatusFilter('on_vessel');
      }
    }
  }, [viewParam]);

  // Filtered dataset
  const filteredShipments = shipments.filter(s => {
    if (laneFilter && !shipmentOnLane(s, laneFilter)) return false;
    const matchesSearch =
      searchTerm.trim() === '' ||
      s.id.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.shipperName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.consigneeName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.vesselName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.containers.some(c => c.containerNumber.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (s.hblNo && s.hblNo.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (s.podCode || '').toLowerCase() === searchTerm.trim().toLowerCase();

    const matchesStatus = statusFilter === 'all' || trackingOf(s).status === statusFilter;
    const matchesCarrier = carrierFilter === 'all' || carrierMatches(carrierFilter, s.carrierName);

    return matchesSearch && matchesStatus && matchesCarrier && (!idFilter || idFilter.includes(s.id)) && (!lateOnly || Boolean(nextSteps?.get(s.id)?.late));
  });

  const toggleSelectAll = () => {
    if (selectedIds.length === filteredShipments.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredShipments.map(s => s.id));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds(prev =>
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const handleExportCSV = () => {
    const showFinance = canViewFinancialMetrics(currentUser.role);
    const headers = [
      'Shipment ID', 'Shipper', 'Consignee', 'POL', 'POD', 'Carrier', 'Vessel / Voyage', 'Status', 'Container', 'ETD', 'ETA',
      ...(showFinance ? ['Revenue (INR)'] : []),
    ];
    // G4: the import POL is the overseas origin (never Mundra to Mundra); every container on the job is listed; no "undefined" or "NaN"
    const rows = filteredShipments.map(s => {
      const route = resolveJobRoute(s);
      return [
        s.id,
        s.shipperName,
        s.consigneeName,
        route.isImport && route.originMissing ? '' : route.polName,
        route.podName,
        s.carrierName,
        [s.vesselName, s.voyageNumber].filter(Boolean).join(' '),
        trackingOf(s).statusLabel || s.status,
        (s.containers || []).map(c => c.containerNumber).filter(Boolean).join('; '),
        formatDateStandard(s.etd),
        formatDateStandard(s.eta),
        ...(showFinance ? [Number(computeJobPnl(s, invoices, vendorBills, rateFor).invoicedRevenueINR || 0).toFixed(2)] : []),
      ];
    });

    const blob = new Blob([buildCsv(headers, rows)], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Shipments_${formatDateStandard(getSystemDate())}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast('success', 'Export Generated', `Exported ${filteredShipments.length} shipments to CSV`);
  };

  // Kanban Columns covering every master shipment status so 0 jobs ever vanish (BRD1)
  const kanbanColumns: { status: ShipmentStatus; label: string }[] = [
    { status: 'draft', label: 'Draft' },
    { status: 'booked', label: 'Booked' },
    { status: 'pickup_scheduled', label: 'Empty picked up' },
    { status: 'at_cfs', label: 'At CFS' },
    { status: 'customs_cleared', label: 'Customs LEO' },
    { status: 'at_port', label: 'Port Gate' },
    { status: 'loaded', label: 'Loaded' },
    { status: 'on_vessel', label: 'On Vessel' },
    { status: 'sailed', label: 'Sailed' },
    { status: 'transhipment', label: 'Transhipment' },
    { status: 'discharged', label: 'Arrived / Discharged' },
    // Fix 11 C2: "DO issued" is a status an import shows; without its column those jobs vanished from the board
    { status: 'destination_cfs', label: 'DO issued' },
    { status: 'delayed', label: 'Delayed' },
    { status: 'delivered', label: 'Delivered' }
  ];

  return (
    <div className="space-y-4">
      {/* 1. Header with Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-[#F4EFE6] flex items-center gap-2">
            <Ship className="w-6 h-6 text-[#E88B2A]" />
            Shipment Operations Management
          </h1>
          <p className="text-xs text-[#A8A299] mt-0.5">
            {activeShipmentsCount} active {activeShipmentsCount === 1 ? 'job' : 'jobs'} · {activeContainersCount} {activeContainersCount === 1 ? 'container' : 'containers'} · {shipments.length} total ({filteredShipments.length} shown) • Export, Import &amp; Cross-trade tracking
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {selectedIds.length > 0 && (
            <div className="flex items-center gap-1.5 px-3 py-1 bg-amber-950/60 border border-amber-800/60 rounded-lg text-xs font-semibold text-amber-300">
              <span>{selectedIds.length} Selected</span>
              {/* Fix 11 I3 / R9 / R10: no message gateway is connected, so nothing can be queued or sent from here;
                  the button stays, shown disabled with the reason (a job's WhatsApp box saves a message draft) */}
              <button
                disabled
                title="No WhatsApp or e-mail gateway is connected, so updates can't be sent from here. Open a job to save a message draft."
                className="ml-2 text-xs underline opacity-50 cursor-not-allowed"
              >
                Send Updates
              </button>
            </div>
          )}

          <button
            onClick={handleExportCSV}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] border border-[#26395A] transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-[#A8A299]" />
            Export CSV
          </button>

          <button
            onClick={onOpenNewShipment}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] transition-all shadow-md shadow-[#E88B2A]/20"
          >
            <Plus className="w-4 h-4 stroke-[3]" />
            New Shipment
          </button>
        </div>
      </div>

      {/* 2. Filters & View Switchers */}
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-sm text-xs">
        {/* Search & Filter Toggles */}
        <div className="flex items-center gap-2 flex-1 max-w-xl">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#A8A299] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="Filter by ID, container #, shipper, vessel..."
              className="w-full bg-[#16263F] border border-[#26395A] rounded-lg pl-9 pr-3 py-1.5 text-xs text-[#F4EFE6] placeholder-[#6E6A64] focus:outline-none focus:border-[#E88B2A]"
            />
          </div>

          <button
            onClick={() => setShowFilters(!showFilters)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border transition-colors ${
              showFilters ? 'bg-[#E88B2A]/20 text-[#E88B2A] border-[#E88B2A]' : 'bg-[#16263F] text-[#A8A299] border-[#26395A]'
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            Filters
          </button>
        </div>

        {/* View Switchers */}
        <div className="flex items-center gap-1 bg-[#16263F] p-1 rounded-lg border border-[#26395A]">
          <button
            onClick={() => setViewMode('table')}
            className={`flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium transition-colors ${
              viewMode === 'table' ? 'bg-[#E88B2A] text-[#0A1628] font-bold' : 'text-[#A8A299] hover:text-[#F4EFE6]'
            }`}
          >
            <LayoutList className="w-3.5 h-3.5" /> Table
          </button>
          <button
            onClick={() => setViewMode('kanban')}
            className={`flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium transition-colors ${
              viewMode === 'kanban' ? 'bg-[#E88B2A] text-[#0A1628] font-bold' : 'text-[#A8A299] hover:text-[#F4EFE6]'
            }`}
          >
            <Kanban className="w-3.5 h-3.5" /> Board
          </button>
          <button
            onClick={() => setViewMode('timeline')}
            className={`flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium transition-colors ${
              viewMode === 'timeline' ? 'bg-[#E88B2A] text-[#0A1628] font-bold' : 'text-[#A8A299] hover:text-[#F4EFE6]'
            }`}
          >
            <CalendarRange className="w-3.5 h-3.5" /> Timeline
          </button>
          <button
            onClick={() => setViewMode('map')}
            className={`flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium transition-colors ${
              viewMode === 'map' ? 'bg-[#E88B2A] text-[#0A1628] font-bold' : 'text-[#A8A299] hover:text-[#F4EFE6]'
            }`}
          >
            <Globe className="w-3.5 h-3.5" /> Ports
          </button>
        </div>
      </div>

      {/* Collapsible Filter Drawer */}
      {showFilters && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs animate-in fade-in">
          <div>
            <label className="block text-[#A8A299] mb-1 font-semibold uppercase text-[10px]">Shipment Status</label>
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
              className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-1.5 text-[#F4EFE6]"
            >
              <option value="all">All Statuses</option>
              <option value="booked">Booked</option>
              <option value="at_cfs">At CFS</option>
              <option value="customs_cleared">Customs LEO</option>
              <option value="at_port">At Port</option>
              <option value="loaded">Loaded</option>
              <option value="on_vessel">On Vessel</option>
              <option value="sailed">Sailed</option>
              <option value="transhipment">Transhipment</option>
              <option value="discharged">Discharged</option>
              <option value="delivered">Delivered</option>
              <option value="delayed">Delayed</option>
            </select>
          </div>

          <div>
            <label className="block text-[#A8A299] mb-1 font-semibold uppercase text-[10px]">Carrier Line</label>
            <select
              value={carrierFilter}
              onChange={e => setCarrierFilter(e.target.value)}
              className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-1.5 text-[#F4EFE6]"
            >
              <option value="all">All Carriers</option>
              {carrierFilterOptions(parties, shipments).map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>

          <div className="col-span-2 flex items-end justify-between gap-2">
            {/* Fix 15b S1: only the jobs whose next step is late */}
            <label className="flex items-center gap-1.5 text-[#F4EFE6] pb-1.5 cursor-pointer select-none">
              <input type="checkbox" data-late-only checked={lateOnly} onChange={e => setLateOnly(e.target.checked)} className="accent-[#E88B2A]" />
              Late only{nextSteps ? ` (${lateJobs})` : ''}
            </label>
            <button
              onClick={() => { setStatusFilter('all'); setCarrierFilter('all'); setSearchTerm(''); setIdFilter(null); setLateOnly(false); }}
              className="text-xs text-[#E88B2A] hover:underline pb-1.5"
            >
              Reset All Filters
            </button>
          </div>
        </div>
      )}

      {idFilter && (
        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-amber-950/40 border border-amber-800/60 text-xs text-amber-200">
          <span>Showing the {idFilter.length} job{idFilter.length === 1 ? '' : 's'} from the dashboard card.</span>
          <button type="button" onClick={() => setIdFilter(null)} className="underline font-semibold hover:text-[#F4EFE6]">Show all jobs</button>
        </div>
      )}

      {laneFilter && (() => {
        const lane = portRows.find(l => l.key === laneFilter);
        return (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-sky-950/40 border border-sky-800/60 text-xs text-sky-200" data-lane-filter>
            <span>Showing the jobs on lane {lane ? `${lane.polName} → ${lane.podName}` : laneFilter.replace('>', ' → ')}.</span>
            <button type="button" onClick={() => setLaneFilter(null)} className="underline font-semibold hover:text-[#F4EFE6]">Show all jobs</button>
          </div>
        );
      })()}

      {/* 3. VIEW MODE 1: TABLE */}
      {viewMode === 'table' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#16263F] text-[#A8A299] border-b border-[#26395A] font-semibold tracking-wider uppercase text-[10px]">
                <tr>
                  <th className="p-3 w-8 text-center">
                    <button onClick={toggleSelectAll}>
                      {selectedIds.length === filteredShipments.length && filteredShipments.length > 0 ? (
                        <CheckSquare className="w-4 h-4 text-[#E88B2A]" />
                      ) : (
                        <Square className="w-4 h-4 text-[#6E6A64]" />
                      )}
                    </button>
                  </th>
                  <th className="p-3">Job ID</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Next step</th>
                  <th className="p-3">Shipper</th>
                  <th className="p-3">Consignee</th>
                  <th className="p-3">POL → POD</th>
                  <th className="p-3">Container (ISO 6346)</th>
                  <th className="p-3">Vessel & Voyage</th>
                  <th className="p-3">ETD / ETA</th>
                  <th className="p-3">Assigned</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C2D4A] font-mono">
                <EmptyRow show={filteredShipments.length === 0} colSpan={12} total={shipments.length} none="No jobs yet. Create your first job and it shows here." action={{ label: 'Create a job', onClick: onOpenNewShipment }} />
                <Shown list={filteredShipments} colSpan={12}>{shipment => {
                  const isSelected = selectedIds.includes(shipment.id);

                  return (
                    <tr
                      key={shipment.id}
                      onClick={() => onSelectShipment(shipment.id)}
                      className={`hover:bg-[#16263F]/50 cursor-pointer transition-colors ${
                        isSelected ? 'bg-[#16263F]/70' : ''
                      }`}
                    >
                      <td className="p-3 text-center" onClick={e => e.stopPropagation()}>
                        <button onClick={() => toggleSelectOne(shipment.id)}>
                          {isSelected ? (
                            <CheckSquare className="w-4 h-4 text-[#E88B2A]" />
                          ) : (
                            <Square className="w-4 h-4 text-[#6E6A64]" />
                          )}
                        </button>
                      </td>
                      <td className="p-3 font-bold text-[#E88B2A]">
                        {shipment.id}
                        {shipment.isPinned && (
                          <Pin className="w-3 h-3 text-[#E88B2A] inline ml-1 fill-current" />
                        )}
                      </td>
                      <td className="p-3 font-sans">
                        <StatusPill status={trackingOf(shipment).status} label={statusPillLabel(trackingOf(shipment))} size="xs" pulse={trackingOf(shipment).status === 'on_vessel' || shipment.status === 'delayed'} />
                        {(() => {
                          // G1: voyage dates drive these flags (ETD passed => status behind voyage, ETA passed => arrival not updated)
                          const flags = getVoyageDateFlags({ ...shipment, status: trackingOf(shipment).status }, sailings) /* Fix 11 C1: shown status */;
                          return (
                            <>
                              {flags.behindVoyage && (
                                <span className="block mt-1 text-[9px] font-bold text-amber-300">Status behind voyage</span>
                              )}
                              {flags.arrivalNotUpdated && (
                                <span className="block mt-1 text-[9px] font-bold text-rose-300">Arrival not updated</span>
                              )}
                            </>
                          );
                        })()}
                      </td>
                      {/* Fix 15b S1: the dot and the next step (from the one pass above) */}
                      <td className="p-3 font-sans text-[11px] max-w-[220px]" data-next-step-cell>
                        {nextStepsFailed ? <span className="text-[10px] text-[#A8A299]">Couldn't load next step</span> : !nextSteps ? null : (() => {
                          const ns = nextSteps.get(shipment.id);
                          if (!ns) return <span className="flex items-center gap-1.5 text-[#6E6A64]"><StatusDot step={null} now={nextStepNow} />—</span>;
                          return (
                            <span className="flex items-start gap-1.5">
                              <span className="mt-1"><StatusDot step={ns} now={nextStepNow} /></span>
                              <span className={ns.late ? 'text-rose-300 font-semibold' : 'text-[#F4EFE6]'}>
                                {ns.label}
                                {ns.dueText && <span className="block text-[10px] font-normal text-[#A8A299]">{ns.late ? 'was due' : 'due'} {ns.dueText}</span>}
                              </span>
                            </span>
                          );
                        })()}
                      </td>
                      <td className="p-3 font-sans font-medium text-[#F4EFE6]">
                        {shipment.shipperName}
                      </td>
                      <td className="p-3 font-sans text-[#A8A299]">
                        {shipment.consigneeName} ({shipment.consigneeCountry})
                      </td>
                      <td className="p-3 font-sans text-slate-300">
                        {(() => {
                          const route = resolveJobRoute(shipment as any);
                          const polDisplay = route.isImport && route.originMissing
                            ? <span className="text-rose-400 font-semibold">{ORIGIN_MISSING_LABEL}</span>
                            : <>{route.polCode || route.polName || '—'}</>;
                          return <>{polDisplay} → <span className="text-sky-400 font-bold">{route.podCode || route.podName || '—'}</span></>;
                        })()}
                      </td>
                      <td className="p-3 text-[#F4EFE6]">
                        {shipment.containers[0]?.containerNumber || 'TBD'}
                        <span className="text-[10px] text-[#A8A299] block font-sans">
                          {shipment.containers[0]?.equipmentType || "40'HC"}
                        </span>
                      </td>
                      <td className="p-3 font-sans text-slate-300">
                        {shipment.vesselName}
                        <span className="text-[10px] text-[#6E6A64] block font-mono">
                          {shipment.voyageNumber}{carrierScacOf(shipment) ? ` (${carrierScacOf(shipment)})` : ''}
                        </span>
                      </td>
                      <td className="p-3 text-zinc-300">
                        {/* Round 11c fix 2 (Part 3.1): render ETD/ETA as DD-MMM-YYYY consistently. */}
                        {formatDateStandard(shipment.etd) || '—'}
                        <span className="text-[10px] text-sky-400 block font-mono">
                          ETA {formatDateStandard(shipment.eta) || '—'}
                        </span>
                      </td>
                      <td className="p-3 font-sans text-zinc-400 text-[11px]">
                        {assignedPersonText(shipment.assignedTo)}
                      </td>
                      <td className="p-3 text-right" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1.5">
                          {(() => {
                            // Fix 11 G2 / R13: shown to everyone, disabled with the reason (role or linked records)
                            const blockReason = cannotReason(currentUser, 'job.delete') || shipmentDeleteBlockReason({ id: shipment.id }, deleteContext);
                            return (
                              <button
                                disabled={Boolean(blockReason)}
                                data-delete-blocked={blockReason ? 'true' : undefined}
                                onClick={() => { if (!blockReason) deleteShipment(shipment.id); }}
                                className="p-1 rounded hover:bg-rose-950 text-[#6E6A64] hover:text-rose-400 shrink-0 disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-[#6E6A64]"
                                title={blockReason || 'Delete job'}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            );
                          })()}
                          <button
                            onClick={() => onSelectShipment(shipment.id)}
                            className="p-1 rounded hover:bg-[#1D3251] text-[#A8A299] hover:text-[#F4EFE6] shrink-0"
                            title="View Detail"
                          >
                            <Eye className="w-3.5 h-3.5" />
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

      {/* 4. VIEW MODE 2: KANBAN BOARD */}
      {viewMode === 'kanban' && (
        <div className="space-y-2">
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-lg px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-[#F4EFE6]">
              Shipment Board · {activeShipmentsCount} Active {activeShipmentsCount === 1 ? 'Job' : 'Jobs'} · {activeContainersCount} {activeContainersCount === 1 ? 'Container' : 'Containers'}
            </span>
            <span className="text-[11px] text-[#A8A299]">Active jobs only (delivered and cancelled excluded)</span>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-4 text-xs">
          {kanbanColumns.map(col => {
            const colShipments = filteredShipments.filter(s => trackingOf(s).status === col.status);

            return (
              <div
                key={col.status}
                className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 flex flex-col w-[240px] shrink-0"
              >
                <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A] mb-3">
                  <span className="font-bold text-xs uppercase tracking-wider text-[#F4EFE6]">
                    {col.label}
                  </span>
                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-[#16263F] text-[#E88B2A] font-mono font-bold">
                    {colShipments.length}
                  </span>
                </div>

                <div className="space-y-2.5 flex-1 overflow-y-auto max-h-[600px] pr-1">
                  <Shown list={colShipments} step={30}>{s => (
                    <div
                      key={s.id}
                      onClick={() => onSelectShipment(s.id)}
                      className="p-2.5 rounded-lg bg-[#16263F] border border-[#1C2D4A] hover:border-[#E88B2A]/60 cursor-pointer transition-all shadow-sm group"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-xs text-[#E88B2A] group-hover:underline">
                          {s.id}
                        </span>
                        <span className="text-[10px] text-[#A8A299] font-mono">{s.podCode}</span>
                      </div>
                      <p title={s.shipperName} className="font-semibold text-xs text-[#F4EFE6] mt-1 line-clamp-1">{s.shipperName}</p>
                      <p title={`To: ${s.consigneeName} (${s.podName})`} className="text-[10px] text-[#A8A299] mt-0.5 line-clamp-1">To: {s.consigneeName}</p>
                      
                      <div className="mt-2 pt-1.5 border-t border-[#1C2D4A] flex items-center justify-between text-[10px] text-[#6E6A64]">
                        <span>{s.containers[0]?.equipmentType || "40'HC"}</span>
                        <span>ETA: {formatDateStandard(s.eta) || '—'}</span>
                      </div>
                    </div>
                  )}</Shown>
                  {colShipments.length === 0 && (
                    <div className="p-4 text-center text-[10px] text-[#6E6A64] border border-dashed border-[#1C2D4A] rounded-lg">
                      No active jobs
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          </div>
        </div>
      )}

      {/* 5. VIEW MODE 3: TIMELINE (ETD to ETA of every open job) */}
      {viewMode === 'timeline' && (() => {
        const timeline = buildTimeline(filteredShipments, getToday());
        const barOf = (id: string) => timeline.bars.find(b => b.jobId === id);
        const openJobs = activeTimelineJobs(filteredShipments);
        // same order as the bars: by ETD
        const ordered = timeline.bars.map(b => openJobs.find(j => j.id === b.jobId)).filter((j): j is Shipment => Boolean(j));
        return (
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3 text-xs" data-register-timeline>
            <div className="pb-2 border-b border-[#1C2D4A] flex flex-wrap gap-1 justify-between items-center">
              <span className="font-bold text-sm text-[#F4EFE6]">
                {timeline.title}{timeline.rangeLabel ? ` (${timeline.rangeLabel})` : ''}
              </span>
              <span className="text-[10px] text-[#A8A299]">Each bar runs from ETD to ETA. The line is today.</span>
            </div>

            <div className="space-y-3">
              {ordered.length === 0 && <p className="text-[#6E6A64]">No data yet</p>}
              {ordered.map(s => {
                const bar = barOf(s.id);
                return (
                  <div key={s.id} onClick={() => onSelectShipment(s.id)} className="cursor-pointer group" data-timeline-job={s.id}>
                    <div className="flex flex-wrap justify-between items-center gap-x-3 mb-1 text-[11px]">
                      <span className="font-mono font-bold text-[#E88B2A] group-hover:underline">
                        {s.id} • {s.shipperName || 'Shipper not set'}{s.podName ? ` → ${s.podName}` : ''}
                      </span>
                      <span className="text-[#A8A299]">
                        {s.vesselName ? `Vessel: ${s.vesselName}` : 'Vessel not set'} · {statusPillLabel(trackingOf(s)) || getShipmentStatusBadge(trackingOf(s).status as ShipmentStatus).label}
                      </span>
                    </div>
                    <div className="relative w-full bg-[#16263F] h-4 rounded-full overflow-hidden">
                      {bar && bar.startPct !== null && bar.widthPct !== null ? (
                        <div
                          style={{ left: `${bar.startPct}%`, width: `${bar.widthPct}%` }}
                          className={`absolute top-0.5 bottom-0.5 rounded-full ${s.status === 'delayed' ? 'bg-rose-500' : 'bg-[#E88B2A]'}`}
                        />
                      ) : null}
                      {timeline.todayPct !== null && (
                        <div style={{ left: `${timeline.todayPct}%` }} className="absolute top-0 bottom-0 w-px bg-sky-300/80" />
                      )}
                    </div>
                    <div className="flex justify-between mt-0.5 text-[10px] text-[#A8A299]">
                      <span className="whitespace-nowrap">{bar && bar.etd ? `ETD ${formatDateStandard(bar.etd)}` : 'ETD not set'}</span>
                      <span className="whitespace-nowrap">{bar && bar.eta ? `ETA ${formatDateStandard(bar.eta)}` : 'ETA not set'}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* 6. VIEW MODE 4: PORT MAP */}
      {viewMode === 'map' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 text-xs space-y-4">
          <div className="pb-2 border-b border-[#1C2D4A] flex justify-between items-center">
            <span className="font-bold text-sm text-[#F4EFE6]">
              Global Destination Network Throughput
            </span>
            <span className="text-emerald-400 font-mono">{portRows.length} Trade {portRows.length === 1 ? 'Lane' : 'Lanes'} Active</span>
          </div>

          <React.Suspense fallback={<p className="text-[#A8A299]">Loading map…</p>}>
            <LaneMap lanes={portRows} onPickLane={key => { setLaneFilter(key); setViewMode('table'); }} />
          </React.Suspense>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {portRows.map(p => (
              <div
                key={p.key}
                className="p-3 bg-[#16263F] border border-[#26395A] rounded-lg hover:border-[#E88B2A]/50 transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <h4 className="font-bold text-sm text-[#F4EFE6] truncate">{p.polName} → {p.podName}</h4>
                  <span className="font-mono text-[#E88B2A] font-bold shrink-0">{p.jobs} {p.jobs === 1 ? 'Job' : 'Jobs'}</span>
                </div>
                <p className="text-[10px] text-[#A8A299] mt-1">{p.direction} • {p.teu} TEU Volume{p.carriers.length ? ` • Carriers: ${p.carriers.join(' / ')}` : ''}</p>
                <p className="text-[10px] text-[#A8A299]">Next ETD {p.nextEtd ? fmtLaneDate(p.nextEtd) : '—'} • Next ETA {p.nextEta ? fmtLaneDate(p.nextEta) : '—'}</p>
                <div className="mt-2 pt-2 border-t border-[#1C2D4A] flex justify-between items-center text-[10px]">
                  <span className="text-emerald-400">{[p.polCode, p.podCode].filter(Boolean).join(' → ')}</span>
                  <span className="underline text-sky-400 cursor-pointer" onClick={() => { setLaneFilter(p.key); setViewMode('table'); }}>Filter Lane</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
