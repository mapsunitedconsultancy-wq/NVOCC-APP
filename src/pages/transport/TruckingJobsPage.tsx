import { jobNumberOf } from '../../lib/jobNumber';
import { EmptyRow } from '../../components/common/EmptyList';
import { demoOnly } from '../../lib/tenantWorkspace';
import React, { useMemo, useState } from 'react';
import { DateTimeField } from '../../components/common/DateTimeField';
import { FileUploadField } from '../../components/common/FileUploadField';
import { FilePreview } from '../../components/common/FilePreview';
import { canViewFinancialMetrics } from '../../utils/rbac';
import { TRIP_STEPS, duplicateTripOf, hasPod, jobPlacesOf, nextTripStep, tripCounts, tripFormProblems, tripStepOf, tripTime } from '../../lib/truckingTrips';
import { useApp } from '../../context/AppContext';
import { TruckingTrip, TransporterRateMatrix } from '../../types/v4Types';
import { buildEwayBillJson } from '../../lib/eInvoice';
import { MOCK_TRANSPORTER_RATES } from '../../data/v4DemoData';
import { formatSystemTimestamp } from '../../utils/systemClock';
import { getNow } from '../../lib/time';
import {
  Truck,
  Plus,
  Search,
  Filter,
  CheckCircle2,
  Clock,
  AlertCircle,
  FileText,
  MapPin,
  Phone,
  DollarSign,
  Camera,
  X,
  ChevronRight,
  ArrowLeft
} from 'lucide-react';

export const TruckingJobsPage: React.FC = () => {
  // Sample transporter rate cards belong to the demo company only
  const transporterRates = demoOnly(MOCK_TRANSPORTER_RATES);
  const { truckingTrips, addTruckingTrip, updateTruckingTrip, showToast, shipments, parties, currentUser, advanceTruckingTrip, setTripPod, setActivePrintDoc, firmDetails } = useApp();

  const [activeTab, setActiveTab] = useState<'trips' | 'rate_cards' | 'new_trip'>('trips');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [selectedTrip, setSelectedTrip] = useState<TruckingTrip | null>(null);

  // New Trip form state (Fix 9 C8: nothing prefilled, nothing invented)
  const [tripShipmentId, setTripShipmentId] = useState('');
  const [containerNumber, setContainerNumber] = useState('');
  const [tripType, setTripType] = useState<TruckingTrip['tripType']>('Factory to CFS');
  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState('');
  const [transporterId, setTransporterId] = useState('');
  const [transporterName, setTransporterName] = useState('');
  const [truckNumber, setTruckNumber] = useState('');
  const [driverName, setDriverName] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [scheduledPickup, setScheduledPickup] = useState('');
  const [agreedRateINR, setAgreedRateINR] = useState('');
  const [fuelSurchargeINR, setFuelSurchargeINR] = useState('');
  const [tripProblems, setTripProblems] = useState<string[]>([]);
  const [dupConfirmedFor, setDupConfirmedFor] = useState('');
  // Trip card step inputs
  const [stepAt, setStepAt] = useState('');
  const [receiverName, setReceiverName] = useState('');
  const [pendingPod, setPendingPod] = useState<any>(null);
  const [delayReason, setDelayReason] = useState('');

  const counts = tripCounts(truckingTrips);
  const tripJobs = useMemo(() => (shipments as any[]).filter(j => !j.deleted_at), [shipments]);
  const tripJob = tripJobs.find(j => j.id === tripShipmentId);
  const jobBoxes: string[] = (tripJob?.containers || []).map((c: any) => String(c.containerNumber || '')).filter(Boolean);
  const transporters = (parties as any[]).filter(p => p.type === 'Transporter' && p.isActive !== false);
  const places = jobPlacesOf(tripJob);
  const dupTrip = duplicateTripOf(truckingTrips, containerNumber, tripType);
  const canPrintFreight = canViewFinancialMetrics(currentUser?.role);
  const liveTrip = selectedTrip ? (truckingTrips.find(t => t.id === selectedTrip.id) || selectedTrip) : null;

  const ratedTrips = truckingTrips.filter(t => Number((t as any).agreedRateINR) > 0);
  const avgHaulage = ratedTrips.length ? Math.round(ratedTrips.reduce((a, t) => a + Number((t as any).agreedRateINR), 0) / ratedTrips.length) : 0;

  const filteredTrips = truckingTrips.filter(t => {
    const matchStatus = filterStatus === 'ALL' || t.status === filterStatus;
    const matchQuery = t.tripNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.containerNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.transporterName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.truckNumber.toLowerCase().includes(searchQuery.toLowerCase());
    return matchStatus && matchQuery;
  });

  const resetTripForm = () => {
    setTripShipmentId(''); setContainerNumber(''); setOrigin(''); setDestination(''); setTransporterId(''); setTransporterName('');
    setTruckNumber(''); setDriverName(''); setDriverPhone(''); setScheduledPickup(''); setAgreedRateINR(''); setFuelSurchargeINR('');
    setTripProblems([]); setDupConfirmedFor('');
  };

  const handleCreateTrip = async (e: React.FormEvent) => {
    e.preventDefault();
    const problems = tripFormProblems({ shipmentId: tripShipmentId, containerNumber, transporterName, truckNumber, origin, destination, scheduledPickup });
    setTripProblems(problems);
    if (problems.length) return;
    // TRK3: warn before saving a second open trip for the same box and leg; a second click saves anyway
    const dupKey = `${containerNumber.trim().toUpperCase()}|${tripType}`;
    if (dupTrip && dupConfirmedFor !== dupKey) {
      setDupConfirmedFor(dupKey);
      return;
    }
    // Fix 11 B6: trip and LR numbers come from the server when the trip is saved (never random, never a browser counter)
    const newTrip: TruckingTrip = {
      id: '',
      tripNumber: '',
      shipmentId: tripShipmentId,
      containerNumber: containerNumber.trim().toUpperCase(),
      tripType,
      origin: origin.trim(),
      destination: destination.trim(),
      transporterId,
      transporterName: transporterName.trim(),
      lrNumber: '',
      truckNumber: truckNumber.trim().toUpperCase(),
      driverName: driverName.trim(),
      driverPhone: driverPhone.trim(),
      scheduledPickup,
      status: 'Assigned',
      agreedRateINR: Number(agreedRateINR) || 0,
      fuelSurchargeINR: Number(fuelSurchargeINR) || 0,
      detentionChargeINR: 0,
    };
    if (!(await addTruckingTrip(newTrip))) return;
    resetTripForm();
    setActiveTab('trips');
  };

  const nowLocal = () => {
    const d = getNow();
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  };

  const handleStep = (tripId: string, status: TruckingTrip['status']) => {
    const ok = advanceTruckingTrip(tripId, status === 'Delayed'
      ? { status, reason: delayReason, at: stepAt || undefined }
      : { status, at: stepAt, receiverName, podFile: pendingPod || undefined });
    if (ok) {
      setStepAt(''); setReceiverName(''); setPendingPod(null); setDelayReason('');
      showToast('success', status === 'Delayed' ? 'Trip marked delayed' : `Trip ${status}`, status === 'Completed' ? 'Delivery recorded.' : 'Step saved.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#0F1D33] border border-[#26395A] rounded-2xl p-4 sm:p-5 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-xl bg-[#E88B2A]/20 text-[#E88B2A]">
              <Truck className="w-5 h-5" />
            </span>
            <div>
              <h1 className="text-xl font-display font-black text-[#F4EFE6] tracking-tight">
                Transporter / Trucking Jobs
              </h1>
              <p className="text-xs text-[#A8A299]">
                Container Drayage &bull; Factory-to-CFS Haulage &bull; Lorry Receipts (LR) &bull; Transporter Rate Matrices
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#16263F] rounded-lg">
            <button
              onClick={() => setActiveTab('trips')}
              className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors ${
                activeTab === 'trips' ? 'bg-[#E88B2A] text-[#0A1628]' : 'text-[#A8A299] hover:text-[#F4EFE6]'
              }`}
            >
              Trip Dashboard
            </button>
            <button
              onClick={() => setActiveTab('rate_cards')}
              className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors ${
                activeTab === 'rate_cards' ? 'bg-[#E88B2A] text-[#0A1628]' : 'text-[#A8A299] hover:text-[#F4EFE6]'
              }`}
            >
              Rate Cards
            </button>
            <button
              onClick={() => setActiveTab('new_trip')}
              className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors ${
                activeTab === 'new_trip' ? 'bg-[#E88B2A] text-[#0A1628]' : 'text-[#A8A299] hover:text-[#F4EFE6]'
              }`}
            >
              + Create Trip
            </button>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Active Trips</span>
            <span className="p-1.5 rounded-lg bg-sky-950/60 text-sky-400">
              <Truck className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-[#F4EFE6] font-mono" data-trip-card-active>{counts.active}</span>
          <span className="text-[11px] text-[#A8A299] block mt-1">Not completed{counts.delayed ? ` · ${counts.delayed} delayed` : ''}</span>
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">En Route</span>
            <span className="p-1.5 rounded-lg bg-amber-950/60 text-amber-400">
              <Clock className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-amber-400 font-mono">
            <span data-trip-card-enroute>{counts.enRoute}</span>
          </span>
          {/* Round 11c fix 2 (Part 1.14): no claim of live tracking unless a tracking integration is connected. */}
          <span className="text-[11px] text-amber-300/80 block mt-1">On the road · No GPS feed connected</span>
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Completed Deliveries</span>
            <span className="p-1.5 rounded-lg bg-emerald-950/60 text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-emerald-400 font-mono">
            <span data-trip-card-completed>{counts.completed}</span>
          </span>
          <span className="text-[11px] text-emerald-300/80 block mt-1">{counts.withPod > 0 ? `POD & EIR signed off: ${counts.withPod} of ${counts.completed}` : counts.completed > 0 ? 'No POD file attached yet' : 'None yet'}</span>
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Avg Haulage Cost</span>
            <span className="p-1.5 rounded-lg bg-teal-950/60 text-teal-400">
              <DollarSign className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-[#F4EFE6] font-mono">{avgHaulage > 0 ? `₹${avgHaulage.toLocaleString('en-IN')}` : '—'}</span>
          <span className="text-[11px] text-[#A8A299] block mt-1">{avgHaulage > 0 ? `Average of ${ratedTrips.length} trips` : 'No trips with a rate yet'}</span>
        </div>
      </div>

      {/* Trip Card Detail View */}
      {liveTrip ? (() => {
        const t = liveTrip;
        const next = nextTripStep(t);
        const job = (shipments as any[]).find(j => j.id === t.shipmentId);
        return (
        <div className="space-y-4" data-trip-card>
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-[#16263F] border border-[#26395A] rounded-xl p-3 sm:p-4">
            <div className="flex items-center gap-3">
              <button
                onClick={() => setSelectedTrip(null)}
                className="p-1.5 rounded-lg bg-[#0F1D33] text-[#A8A299] hover:text-[#F4EFE6] border border-[#26395A]"
              >
                &larr; Back
              </button>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold text-[#F4EFE6] font-mono">
                    {t.tripNumber} &bull; {t.containerNumber}
                  </h2>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                    t.status === 'Completed'
                      ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                      : t.status === 'Delayed' ? 'bg-rose-950 text-rose-300 border border-rose-800'
                      : 'bg-amber-950 text-amber-300 border border-amber-800'
                  }`} data-trip-status>
                    {t.status}
                  </span>
                </div>
                <p className="text-xs text-[#A8A299]">
                  Transporter: <strong className="text-[#F4EFE6]">{t.transporterName}</strong> &bull; Truck: <strong className="font-mono text-[#E88B2A]">{t.truckNumber}</strong> &bull; LR: <span className="font-mono">{t.lrNumber || '—'}</span>{job ? <> &bull; Job: <span className="font-mono">{jobNumberOf(job)}</span></> : null}
                </p>
                {t.status === 'Delayed' && <p className="text-[11px] text-rose-300">Delayed{t.delayedAt ? ` at ${tripTime(t.delayedAt)}` : ''}: {t.delayReason || '—'}</p>}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setActivePrintDoc({ type: 'LR', data: { ...t, job } })}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0F1D33] border border-[#26395A] text-[#F4EFE6] font-bold text-xs"
                data-trip-lr-print
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Print LR (Bilty)</span>
              </button>
              {/* Fix 10 D9: e-way bill JSON for this trip (upload on the e-way portal; the app never files it) */}
              <button
                type="button"
                data-trip-eway-json
                onClick={() => {
                  const g = {
                    fromGstin: firmDetails?.gstin || 'URP', fromPlace: t.origin, fromStateCode: (firmDetails?.gstin || '').slice(0, 2),
                    toPlace: t.destination, toStateCode: (firmDetails?.gstin || '').slice(0, 2),
                    docNo: t.lrNumber || t.tripNumber, docDate: t.lrDate || t.scheduledPickup,
                    value: Number(t.agreedRateINR || 0) + Number(t.fuelSurchargeINR || 0), vehicleNo: t.truckNumber,
                    transMode: '1' as const, hsnCode: '9965',
                  };
                  const blob = new Blob([JSON.stringify(buildEwayBillJson(g), null, 2)], { type: 'application/json' });
                  const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `eway_${(t.lrNumber || t.tripNumber).replace(/[^\w-]/g, '_')}.json`; a.click(); URL.revokeObjectURL(url);
                  showToast('success', 'e-way bill JSON downloaded', 'Upload it on the e-way bill portal. The app never files it (DRAFT — check with your CA).');
                }}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0F1D33] border border-[#26395A] text-sky-300 font-bold text-xs"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>e-way bill JSON</span>
              </button>
              <label className={`flex items-center gap-1.5 text-[11px] ${canPrintFreight ? 'text-[#A8A299]' : 'text-[#6E6A64]'}`} title={canPrintFreight ? 'Print the freight amount on the LR (else "As agreed")' : 'Needs Finance or Super Admin'}>
                <input type="checkbox" disabled={!canPrintFreight} checked={Boolean(t.printFreightAmount)} onChange={e => updateTruckingTrip(t.id, { printFreightAmount: e.target.checked })} data-trip-print-freight />
                Print freight amount on LR
              </label>
            </div>
          </div>

          {/* Steps, each with its time */}
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3" data-trip-steps>
            <span className="text-[10px] text-[#A8A299] uppercase font-bold block">Trip steps</span>
            <ol className="grid grid-cols-1 sm:grid-cols-5 gap-2 text-[11px]">
              {TRIP_STEPS.map((st, i) => {
                const reached = TRIP_STEPS.findIndex(x => x.status === tripStepOf(t)) >= i;
                const when = st.timeField ? (t as any)[st.timeField] : t.scheduledPickup;
                return (
                  <li key={st.status} className={`p-2 rounded-lg border ${reached ? 'border-emerald-800 bg-emerald-950/30 text-emerald-200' : 'border-[#26395A] text-[#A8A299]'}`}>
                    <span className="font-bold block">{st.label}</span>
                    <span className="block">{st.timeLabel}: <span className="font-mono">{tripTime(when)}</span></span>
                    {st.status === 'Completed' && t.receiverName && <span className="block">Received by {t.receiverName}</span>}
                  </li>
                );
              })}
            </ol>
            {next ? (
              <div className="flex flex-wrap items-end gap-2 pt-2 border-t border-[#1C2D4A] text-xs">
                <div>
                  <label className="text-[#A8A299] block mb-1">{next.timeLabel} time</label>
                  <div className="flex gap-1">
                    <DateTimeField value={stepAt} onChange={setStepAt} withTime ariaLabel={`${next.timeLabel} time`} className="bg-[#16263F] border border-[#26395A] rounded-lg p-1.5 text-[#F4EFE6]" />
                    <button type="button" onClick={() => setStepAt(nowLocal())} className="px-2 rounded-lg bg-[#16263F] border border-[#26395A] text-[#A8A299]">Now</button>
                  </div>
                </div>
                {next.status === 'Completed' && (
                  <>
                    <div>
                      <label className="text-[#A8A299] block mb-1">Receiver name</label>
                      <input value={receiverName} onChange={e => setReceiverName(e.target.value)} className="bg-[#16263F] border border-[#26395A] rounded-lg p-1.5 text-[#F4EFE6]" data-trip-receiver />
                    </div>
                    <div>
                      <label className="text-[#A8A299] block mb-1">POD (photo / PDF)</label>
                      <FileUploadField module="trucking" recordId={t.id} label={pendingPod ? `POD: ${pendingPod.fileName}` : 'Upload POD'} allowed={['pdf', 'png', 'jpg', 'jpeg', 'webp']} onUploaded={ref => setPendingPod(ref)} />
                    </div>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => handleStep(t.id, next.status)}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs"
                  data-trip-next
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{next.status === 'Completed' ? 'Mark Delivered at Gate' : `Move to ${next.label}`}</span>
                </button>
                <span className="flex-1" />
                <input value={delayReason} onChange={e => setDelayReason(e.target.value)} placeholder="Delay reason" className="bg-[#16263F] border border-[#26395A] rounded-lg p-1.5 text-[#F4EFE6]" data-trip-delay-reason />
                <button type="button" onClick={() => handleStep(t.id, 'Delayed')} className="px-3 py-1.5 rounded-lg bg-rose-950 border border-rose-800 text-rose-200 font-bold text-xs" data-trip-delay>
                  Mark delayed
                </button>
              </div>
            ) : (
              <p className="text-[11px] text-emerald-300">Trip completed.</p>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2">
              <span className="text-[10px] text-[#A8A299] uppercase font-bold">Route Particulars</span>
              <div className="text-xs">
                <span className="text-[#A8A299] block">Origin / Pickup:</span>
                <span className="font-semibold text-[#F4EFE6] block">{t.origin}</span>
                <span className="text-[#A8A299] block mt-2">Destination / Delivery:</span>
                <span className="font-semibold text-sky-400 block">{t.destination}</span>
                <span className="text-[10px] text-[#6E6A64] block mt-2">No GPS feed connected: times are as entered.</span>
              </div>
            </div>

            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2">
              <span className="text-[10px] text-[#A8A299] uppercase font-bold">Driver &amp; Vehicle</span>
              <div className="text-xs space-y-1">
                <p><span className="text-[#A8A299]">Driver:</span> <strong className="text-[#F4EFE6]">{t.driverName || '—'}</strong></p>
                <p><span className="text-[#A8A299]">Phone:</span> <strong className="font-mono text-emerald-400">{t.driverPhone || '—'}</strong></p>
                <p><span className="text-[#A8A299]">Truck:</span> <strong className="font-mono text-[#F4EFE6]">{t.truckNumber}</strong></p>
              </div>
            </div>

            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2">
              <span className="text-[10px] text-[#A8A299] uppercase font-bold">Financials &amp; Charges</span>
              <div className="text-xs space-y-1 font-mono">
                <p className="flex justify-between"><span className="text-[#A8A299]">Base Rate:</span> <span>{t.agreedRateINR ? `₹${t.agreedRateINR.toLocaleString('en-IN')}` : '—'}</span></p>
                <p className="flex justify-between"><span className="text-[#A8A299]">Fuel Surcharge:</span> <span>{t.fuelSurchargeINR ? `₹${t.fuelSurchargeINR.toLocaleString('en-IN')}` : '—'}</span></p>
                <p className="flex justify-between font-bold text-emerald-400 border-t border-[#26395A] pt-1">
                  <span>Total Payable:</span> <span>{(t.agreedRateINR + t.fuelSurchargeINR) > 0 ? `₹${(t.agreedRateINR + t.fuelSurchargeINR).toLocaleString('en-IN')}` : '—'}</span>
                </p>
              </div>
            </div>
          </div>

          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2" data-trip-pod>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] text-[#A8A299] uppercase font-bold">Proof of delivery</span>
              {t.status === 'Completed' && (
                <FileUploadField module="trucking" recordId={t.id} label={hasPod(t) ? 'Replace POD' : 'Upload POD'} allowed={['pdf', 'png', 'jpg', 'jpeg', 'webp']} onUploaded={ref => setTripPod(t.id, ref)} />
              )}
            </div>
            {t.podFile ? (
              <FilePreview file={t.podFile} height={260} />
            ) : (
              <p className="text-[11px] text-[#6E6A64]">{t.status === 'Completed' ? 'No POD file attached yet.' : 'The POD is added when the trip is completed.'}</p>
            )}
          </div>
        </div>
        );
      })() : activeTab === 'trips' ? (
        /* Screen 1: Trips Table */
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#0F1D33] border border-[#26395A] rounded-xl p-3">
            <div className="flex items-center gap-1 p-1 bg-[#16263F] rounded-lg">
              {['ALL', 'Assigned', 'En Route', 'At Terminal/CFS', 'Gate Out', 'Delayed', 'Completed'].map(st => (
                <button
                  key={st}
                  onClick={() => setFilterStatus(st)}
                  className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors ${
                    filterStatus === st ? 'bg-[#E88B2A] text-[#0A1628]' : 'text-[#A8A299] hover:text-[#F4EFE6]'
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
                placeholder="Search container, transporter, truck..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full sm:w-64 pl-9 pr-3 py-1.5 text-xs bg-[#16263F] border border-[#26395A] rounded-lg text-[#F4EFE6] placeholder-[#6E6A64] focus:outline-none focus:border-[#E88B2A]"
              />
            </div>
          </div>

          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0A1628] text-[#A8A299] border-b border-[#1C2D4A] font-semibold text-[11px]">
                  <tr>
                    <th className="p-3.5">Trip Number</th>
                    <th className="p-3.5">Container No</th>
                    <th className="p-3.5">Trip Type</th>
                    <th className="p-3.5">Route</th>
                    <th className="p-3.5">Transporter &amp; Truck</th>
                    <th className="p-3.5 text-center">Status</th>
                    <th className="p-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1C2D4A] text-[#F4EFE6]">
                  <EmptyRow show={filteredTrips.length === 0} colSpan={7} total={truckingTrips.length} none="No trips yet. Add a trip to follow a box by road." />
                  {filteredTrips.map(trip => (
                    <tr key={trip.id} className="hover:bg-[#16263F]/50 transition-colors">
                      <td className="p-3.5 font-mono">
                        <span className="font-bold text-[#E88B2A] block">{trip.tripNumber}</span>
                        <span className="text-[10px] text-[#A8A299] block">{trip.lrNumber}</span>
                      </td>

                      <td className="p-3.5 font-mono font-bold text-[#F4EFE6]">
                        {trip.containerNumber}
                      </td>

                      <td className="p-3.5">
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#16263F] border border-[#26395A] text-amber-300">
                          {trip.tripType}
                        </span>
                      </td>

                      <td className="p-3.5 text-[11px]">
                        <span className="text-[#A8A299] block truncate max-w-[180px]">{trip.origin}</span>
                        <span className="text-sky-400 font-semibold block truncate max-w-[180px]">&rarr; {trip.destination}</span>
                      </td>

                      <td className="p-3.5">
                        <span className="font-semibold block">{trip.transporterName}</span>
                        <span className="text-[10px] text-[#A8A299] font-mono block">
                          {trip.truckNumber}{trip.driverName?.trim() ? ` (${trip.driverName.trim().split(' ')[0]})` : ''}
                        </span>
                      </td>

                      <td className="p-3.5 text-center">
                        <span className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                          trip.status === 'Completed'
                            ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                            : 'bg-amber-950 text-amber-300 border border-amber-800'
                        }`}>
                          {trip.status}
                        </span>
                      </td>

                      <td className="p-3.5 text-right">
                        <button
                          onClick={() => setSelectedTrip(trip)}
                          className="px-2.5 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs"
                        >
                          Trip Card
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : activeTab === 'rate_cards' ? (
        /* Screen 3: Transporter Rate Card */
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden shadow-sm">
          <div className="px-4 py-3 border-b border-[#1C2D4A] flex justify-between items-center bg-[#16263F]/50">
            <h3 className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider">
              Standard Transporter Haulage Rate Cards
            </h3>
            <span className="text-[11px] text-[#A8A299]">For reference only (not applied to trips)</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0A1628] text-[#A8A299] border-b border-[#1C2D4A] font-semibold text-[11px]">
                <tr>
                  <th className="p-3.5">Transporter Name</th>
                  <th className="p-3.5">Origin &rarr; Destination</th>
                  <th className="p-3.5">Equipment</th>
                  <th className="p-3.5">Base Rate (INR)</th>
                  <th className="p-3.5">Fuel Surcharge %</th>
                  <th className="p-3.5">Waiting Time Policy</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C2D4A] text-[#F4EFE6]">
                <EmptyRow show={transporterRates.length === 0} colSpan={8} total={0} none="No transporter rates yet." />
                {transporterRates.map(r => (
                  <tr key={r.id} className="hover:bg-[#16263F]/50 transition-colors">
                    <td className="p-3.5 font-bold text-[#F4EFE6]">{r.transporterName}</td>
                    <td className="p-3.5 font-semibold text-sky-400">{r.origin} &rarr; {r.destination}</td>
                    <td className="p-3.5 font-mono">{r.containerType}</td>
                    <td className="p-3.5 font-mono font-bold text-emerald-400">₹{r.baseRateINR.toLocaleString()}</td>
                    <td className="p-3.5 font-mono">{r.fuelSurchargePercent}%</td>
                    <td className="p-3.5 text-[#A8A299]">{r.freeWaitingHours} hrs free &bull; ₹{r.waitingPerHourINR}/hr thereafter</td>
                  </tr>
                ))}
                {transporterRates.length === 0 && (
                  <tr>
                    <td colSpan={6} className="p-6 text-center text-[#6E6A64] italic">No transporter rate cards yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Create Trip Form */
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-2xl p-6 max-w-2xl mx-auto space-y-4">
          <div className="flex justify-between items-center pb-3 border-b border-[#1C2D4A]">
            <h2 className="text-base font-bold text-[#F4EFE6]">New trip</h2>
            <button onClick={() => { resetTripForm(); setActiveTab('trips'); }} className="px-3 py-1 text-xs text-[#A8A299] bg-[#16263F] rounded-lg">
              Cancel
            </button>
          </div>

          <form onSubmit={handleCreateTrip} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[#A8A299] block mb-1">Job:</label>
                <select
                  value={tripShipmentId}
                  onChange={e => {
                    const id = e.target.value;
                    setTripShipmentId(id);
                    const job = tripJobs.find(j => j.id === id);
                    const boxes = (job?.containers || []).map((c: any) => c.containerNumber).filter(Boolean);
                    setContainerNumber(boxes.length === 1 ? boxes[0] : '');
                  }}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                  data-trip-job
                >
                  <option value="">Pick the job…</option>
                  {tripJobs.map((j: any) => <option key={j.id} value={j.id}>{jobNumberOf(j)}{j.shipperName ? ` · ${j.shipperName}` : ''}</option>)}
                </select>
              </div>
              <div>
                <label className="text-[#A8A299] block mb-1">Container Number:</label>
                {jobBoxes.length > 0 ? (
                  <select value={containerNumber} onChange={e => setContainerNumber(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono" data-trip-container>
                    <option value="">Pick the container…</option>
                    {jobBoxes.map(b => <option key={b} value={b}>{b}</option>)}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={containerNumber}
                    disabled={!tripShipmentId}
                    placeholder={tripShipmentId ? 'This job has no container yet: type it' : 'Pick the job first'}
                    onChange={e => setContainerNumber(e.target.value)}
                    className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono disabled:opacity-50"
                    data-trip-container
                  />
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[#A8A299] block mb-1">Trip Type:</label>
                <select
                  value={tripType}
                  onChange={e => setTripType(e.target.value as any)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                >
                  <option value="Factory to CFS">Factory to CFS (Export)</option>
                  <option value="CFS to Port">CFS to Port (Direct Loading)</option>
                  <option value="Port to Factory">Port to Factory (Import Destuff)</option>
                  <option value="Empty Return">Empty Return to Depot</option>
                  <option value="Empty Pickup">Empty Pickup from Yard</option>
                </select>
              </div>
              <div>
                <label className="text-[#A8A299] block mb-1">Scheduled Pickup:</label>
                <DateTimeField value={scheduledPickup} onChange={setScheduledPickup} withTime ariaLabel="Scheduled pickup" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]" />
              </div>
            </div>

            <datalist id="trip-job-places">
              {places.map(pl => <option key={pl} value={pl} />)}
            </datalist>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[#A8A299] block mb-1">Pickup Origin:</label>
                <input
                  type="text"
                  list="trip-job-places"
                  value={origin}
                  placeholder={places.length ? 'Pick from the job or type' : 'Type the pickup place'}
                  onChange={e => setOrigin(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="text-[#A8A299] block mb-1">Delivery Destination:</label>
                <input
                  type="text"
                  list="trip-job-places"
                  value={destination}
                  placeholder={places.length ? 'Pick from the job or type' : 'Type the delivery place'}
                  onChange={e => setDestination(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="text-[#A8A299] block mb-1">Transporter:</label>
                <input
                  type="text"
                  list="trip-transporters"
                  value={transporterName}
                  placeholder={transporters.length ? 'Pick from Party Master' : 'No transporter in Party Master: type the name'}
                  onChange={e => {
                    const v = e.target.value;
                    setTransporterName(v);
                    const hit = transporters.find((p: any) => String(p.name).trim().toLowerCase() === v.trim().toLowerCase());
                    setTransporterId(hit?.id || '');
                  }}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                  data-trip-transporter
                />
                <datalist id="trip-transporters">
                  {transporters.map((p: any) => <option key={p.id} value={p.name} />)}
                </datalist>
              </div>
              <div>
                <label className="text-[#A8A299] block mb-1">Truck Number:</label>
                <input
                  type="text"
                  value={truckNumber}
                  onChange={e => setTruckNumber(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                />
              </div>
              <div>
                <label className="text-[#A8A299] block mb-1">Agreed Rate (INR):</label>
                <input
                  type="number"
                  min={0}
                  value={agreedRateINR}
                  placeholder="Type the agreed rate"
                  onChange={e => setAgreedRateINR(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono font-bold text-emerald-400"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="text-[#A8A299] block mb-1">Driver Name:</label>
                <input type="text" value={driverName} onChange={e => setDriverName(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]" />
              </div>
              <div>
                <label className="text-[#A8A299] block mb-1">Driver Phone:</label>
                <input type="tel" value={driverPhone} onChange={e => setDriverPhone(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono" />
              </div>
              <div>
                <label className="text-[#A8A299] block mb-1">Fuel Surcharge (INR):</label>
                <input type="number" min={0} value={fuelSurchargeINR} placeholder="If any" onChange={e => setFuelSurchargeINR(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono" />
              </div>
            </div>

            {dupTrip && (
              <div className="p-2.5 rounded-lg border border-amber-700 bg-amber-950/40 text-amber-200 text-[11px]" data-trip-duplicate>
                Container {dupTrip.containerNumber} already has an open {dupTrip.tripType} trip: {dupTrip.tripNumber} ({dupTrip.status}, {dupTrip.transporterName}).
                {dupConfirmedFor === `${containerNumber.trim().toUpperCase()}|${tripType}` ? ' Press Save trip again to save anyway.' : ' Check before you add another.'}
              </div>
            )}
            {tripProblems.length > 0 && (
              <ul className="p-2.5 rounded-lg border border-rose-800 bg-rose-950/40 text-rose-200 text-[11px] list-disc pl-5 space-y-0.5" data-trip-problems>
                {tripProblems.map(p => <li key={p}>{p}</li>)}
              </ul>
            )}

            <div className="flex justify-end gap-2 pt-3 border-t border-[#1C2D4A]">
              <button
                type="button"
                onClick={() => setActiveTab('trips')}
                className="px-4 py-2 rounded-xl bg-[#16263F] text-xs font-semibold text-[#A8A299]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs"
              >
                Save trip
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
