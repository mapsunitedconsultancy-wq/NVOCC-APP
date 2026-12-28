import { jobTrackingToken, trackingUrlOf } from '../../lib/useTrackingLink';
import { copyText, COPY_REFUSED } from '../../lib/copyText';
import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { Ship, Search, Share2, Anchor, ArrowLeft, AlertCircle } from 'lucide-react';
import { StatusPill } from '../../components/common/StatusPill';
import { formatEtaDisplay } from '../../lib/time';
import { useJobTracking } from '../../lib/useJobTracking';
import { jobCarrierName, statusPillLabel } from '../../lib/trackingMilestones';
import { getPortDisplayName, sanitizePortText } from '../../utils/portUtils';
import { resolveJobRoute, ORIGIN_MISSING_LABEL } from '../../lib/importRoute';
import { formatDateStandard } from '../../utils/systemClock';
import { firmImage } from '../../services/brandingService';
import { fetchPublicTracking, type PublicTrackResult } from '../../services/customerPortalService';

interface PublicTrackingProps {
  initialShipmentId?: string;
  isAuthenticated?: boolean;
  onNavigateHome?: () => void;
}

export const PublicTrackingPage: React.FC<PublicTrackingProps> = ({
  initialShipmentId,
  isAuthenticated = false,
  onNavigateHome,
}) => {
  const { shipments, mbls, hbls, sailings, showToast, firmDetails, setViewParam } = useApp();
  const { trackingOf, carrierOf } = useJobTracking();

  const [searchId, setSearchId] = useState(initialShipmentId || '');
  const [activeShipmentId, setActiveShipmentId] = useState(initialShipmentId || '');
  // Fix 10 D12 / B23: an outsider (no login, so no snapshot) resolves a per-job token through the customer-portal
  // Edge Function, which returns milestones ONLY.
  const [remoteTrack, setRemoteTrack] = useState<PublicTrackResult | null>(null);
  const [remoteLoading, setRemoteLoading] = useState(false);

  useEffect(() => {
    if (initialShipmentId) {
      setSearchId(initialShipmentId);
      setActiveShipmentId(initialShipmentId);
    }
  }, [initialShipmentId]);

  const query = activeShipmentId.trim().toUpperCase();
  const shipment = shipments.find(s =>
    s.id.toUpperCase() === query ||
    (s.hblNo && s.hblNo.toUpperCase() === query) ||
    (s.bookingNo && s.bookingNo.toUpperCase() === query) ||
    (s.containers || []).some(c => c.containerNumber.toUpperCase() === query)
  );

  // Outsider path: when the shipment is not in the (empty for a visitor) local list, treat the query as a token and
  // ask the Edge Function. It only ever returns milestones. Never invents data (R-c).
  useEffect(() => {
    const q = activeShipmentId.trim();
    if (!q || shipment) { setRemoteTrack(null); return; }
    let alive = true;
    setRemoteLoading(true);
    fetchPublicTracking(q)
      .then(r => { if (alive) setRemoteTrack(r); })
      .catch(() => { if (alive) setRemoteTrack({ ok: false, error: 'This tracking link is not valid.' }); })
      .finally(() => { if (alive) setRemoteLoading(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeShipmentId, Boolean(shipment)]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = searchId.trim(); // a tracking code is case-sensitive; job and box numbers are compared without case
    if (cleaned) {
      setActiveShipmentId(cleaned);
      setViewParam(cleaned);
    }
  };

  // Fix 10 B23: share an OPAQUE per-job token link (never the raw shipment id), resolved server-side for outsiders.
  const handleShareWhatsApp = async () => {
    if (!shipment) return;
    const made = await jobTrackingToken(shipment.id);
    if (!made.token) { showToast('error', 'Could not make a tracking link', made.error || 'Try again, or share from an online session.'); return; }
    const url = trackingUrlOf(made.token);
    if (!(await copyText(url))) { showToast('error', 'Not copied', `${COPY_REFUSED} The link: ${url}`); return; }
    showToast('success', 'Tracking Link Copied', 'Public tracking link copied. It shows milestones only, no prices or documents.');
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 text-xs pb-12">
      {/* Public Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#1C2D4A]">
        <div className="flex items-center gap-2.5">
          {firmImage(firmDetails as any, 'logo') ? (
            <img src={firmImage(firmDetails as any, 'logo')} alt="Carrier Logo" className="h-9 max-w-[120px] object-contain bg-white rounded px-1.5 py-0.5" />
          ) : (
            <div className="w-8 h-8 rounded-lg bg-[#E88B2A] flex items-center justify-center font-bold text-slate-950">
              <Ship className="w-5 h-5 text-slate-950" />
            </div>
          )}
          <div>
            <h1 className="font-display font-bold text-base text-[#F4EFE6] tracking-tight">
              {(firmDetails?.tradeName || firmDetails?.legalName || '').toUpperCase()} PUBLIC CARGO TRACKER
            </h1>
            <p className="text-[10px] text-[#A8A299]">Customer Live Container &amp; Vessel Tracking Portal</p>
          </div>
        </div>

        {isAuthenticated && onNavigateHome ? (
          <button
            type="button"
            onClick={onNavigateHome}
            className="px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#E88B2A] border border-[#26395A] font-semibold flex items-center gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Tracking Hub</span>
          </button>
        ) : (
          <span className="px-2.5 py-1 rounded-full bg-emerald-950/80 text-emerald-300 border border-emerald-800/80 font-mono text-[10px] font-bold uppercase tracking-wider">
            Live Customer Feed
          </span>
        )}
      </div>

      {/* Search Bar */}
      <form onSubmit={handleSearch} className="flex gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#A8A299] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchId}
            onChange={e => setSearchId(e.target.value)}
            placeholder="Enter Shipment ID, House B/L number or Container Number..."
            className="w-full bg-[#0F1D33] border border-[#26395A] rounded-xl pl-9 pr-3 py-2.5 text-sm text-[#F4EFE6] placeholder-[#6E6A64] font-mono focus:border-[#E88B2A]"
          />
        </div>
        <button
          type="submit"
          className="px-5 py-2.5 rounded-xl font-bold bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] transition-all shrink-0"
        >
          Track Cargo
        </button>
      </form>

      {/* Fix 10 D12 / B23: outsider view — milestones only, resolved from a per-job token by the Edge Function */}
      {!shipment && remoteTrack?.ok && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-2xl p-5 space-y-4 shadow-xl" data-public-track-remote>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
            <div>
              <span className="font-mono text-lg font-bold text-[#E88B2A]">{remoteTrack.jobRef}</span>
              <p className="text-[11px] text-[#A8A299] mt-0.5">{remoteTrack.pol || '—'} → {remoteTrack.pod || '—'}{remoteTrack.eta ? ` · ETA ${formatDateStandard(remoteTrack.eta)}` : ''}</p>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-emerald-950/80 text-emerald-300 border border-emerald-800/80 font-mono text-[10px] font-bold uppercase tracking-wider">{remoteTrack.statusLabel || remoteTrack.status || 'In transit'}</span>
          </div>
          {(remoteTrack.milestones || []).length === 0 ? (
            <p className="text-xs text-[#A8A299]">No milestone has been recorded yet.</p>
          ) : (
            <ol className="space-y-2">
              {(remoteTrack.milestones || []).map((m, i) => (
                <li key={i} className="flex items-start gap-2 text-xs" data-public-track-milestone>
                  <Anchor className="w-3.5 h-3.5 text-[#E88B2A] mt-0.5 shrink-0" />
                  <span className="text-[#F4EFE6]">{m.title}{m.location ? ` · ${m.location}` : ''}{m.date ? ` · ${formatDateStandard(m.date)}` : ''}</span>
                </li>
              ))}
            </ol>
          )}
          <p className="text-[10px] text-[#6E6A64]">This public link shows shipment milestones only — no prices, invoices or documents.</p>
        </div>
      )}

      {/* Shipment Tracker Card or Not Found State */}
      {!shipment && !remoteTrack?.ok && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-2xl p-8 text-center space-y-3">
          <AlertCircle className="w-8 h-8 text-[#E88B2A] mx-auto" />
          <h3 className="font-bold text-base text-[#F4EFE6]">{remoteLoading ? 'Looking up your tracking link…' : activeShipmentId.trim() ? `No Shipment Found for "${activeShipmentId}"` : 'Enter a Shipment ID or Container Number'}</h3>
          <p className="text-xs text-[#A8A299] max-w-md mx-auto">
            {remoteLoading ? 'One moment.' : 'Please verify the Shipment ID, House B/L number, or Container number — or use the tracking link your forwarder shared with you.'}
          </p>
        </div>
      )}

      {shipment && (() => {
        // A1: milestones are built from the job's real data (booking, gate-in, sailing, arrival, DO, delivery); nothing is invented
        const tracking = trackingOf(shipment);
        const derivedStatus = tracking.status;

        return (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-2xl p-5 space-y-6 shadow-xl">
          {/* Header Info */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#1C2D4A]">
            <div>
              <div className="flex items-center gap-3">
                <span className="font-mono text-xl font-bold text-[#E88B2A]">{shipment.id}</span>
                <StatusPill status={derivedStatus} label={statusPillLabel(tracking)} size="sm" pulse={derivedStatus === 'on_vessel' || derivedStatus === 'sailed'} />
                {tracking.inTransit && (
                  <span className="text-[11px] font-bold uppercase tracking-wider text-sky-300">In transit</span>
                )}
              </div>
              <p className="text-xs text-[#A8A299] mt-1 font-mono">
                Container: <strong className="text-[#F4EFE6]">{shipment.containers?.[0]?.containerNumber || 'Not yet assigned'}</strong> {shipment.containers?.[0]?.equipmentType ? `(${shipment.containers[0].equipmentType})` : ''}
              </p>
            </div>

            <button
              onClick={handleShareWhatsApp}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-400 border border-emerald-800/60 font-semibold"
            >
              <Share2 className="w-3.5 h-3.5" />
              Share Tracking Link
            </button>
          </div>

          {/* Route Display */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-[#16263F] border border-[#26395A]">
            {(() => {
              const route = resolveJobRoute(shipment as any);
              return (
                <>
            <div>
              <span className="text-[10px] uppercase font-bold text-[#6E6A64]">Port of Loading</span>
              {route.isImport && route.originMissing ? (
                <p className="text-base font-bold text-rose-400 mt-0.5">{ORIGIN_MISSING_LABEL}</p>
              ) : (
                <p className="text-base font-bold text-[#F4EFE6] mt-0.5">{getPortDisplayName(route.polName, route.polCode)}</p>
              )}
              <p className="text-xs text-[#A8A299]">
                {shipment.atd ? `Sailed (ATD): ${formatDateStandard(shipment.atd)}` : `Scheduled ETD: ${formatDateStandard(shipment.etd) || '—'}`}
              </p>
            </div>
            <div>
              <span className="text-[10px] uppercase font-bold text-[#6E6A64]">Port of Discharge</span>
              <p className="text-base font-bold text-sky-400 mt-0.5">{getPortDisplayName(route.podName, route.podCode)}</p>
              {(shipment.fpodName || shipment.placeOfDelivery) && (
                <p className="text-[11px] text-emerald-400 font-semibold mt-0.5">
                  FPOD: {sanitizePortText(shipment.fpodName || shipment.placeOfDelivery)}
                </p>
              )}
              {(() => {
                const etaInfo = formatEtaDisplay(shipment.eta, derivedStatus, tracking.arrivalDate);
                return (
                  <p className={`text-xs font-semibold ${etaInfo.passed ? 'text-amber-400' : 'text-emerald-400'}`}>
                    {etaInfo.text}
                  </p>
                );
              })()}
            </div>
                </>
              );
            })()}
          </div>

          {/* Vessel Badge */}
          <div className="p-3 bg-[#16263F]/50 rounded-lg border border-[#1C2D4A] flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
            <span className="flex items-center gap-2 text-zinc-300">
              <Anchor className="w-4 h-4 text-[#E88B2A]" />
              Ocean Vessel: <strong className="text-[#F4EFE6]">{shipment.vesselName} (Voy: {shipment.voyageNumber})</strong>
            </span>
            <span className="text-[#A8A299]">Carrier: {carrierOf(shipment) || jobCarrierName(shipment, mbls as any[], hbls as any[], sailings as any[]) || '—'}</span>
          </div>

          {/* Milestone Event Journey — Real Recorded Events Only (T2) */}
          <div className="space-y-3">
            <h3 className="font-bold text-sm text-[#F4EFE6] uppercase tracking-wider">Milestone Event Journey</h3>
            <div className="relative border-l-2 border-[#1C2D4A] ml-3 pl-4 space-y-4 pt-1">
              {tracking.milestones.map(m => (
                <div key={m.key} className="relative" data-milestone={m.key} data-state={m.state}>
                  <div className={`absolute -left-[23px] top-1 w-3 h-3 rounded-full ring-4 ring-[#0F1D33] ${
                    m.state === 'done' ? 'bg-emerald-400' : m.state === 'current' ? 'bg-[#E88B2A] animate-pulse' : 'bg-[#26395A]'
                  }`}></div>
                  <div className="flex items-baseline justify-between gap-2">
                    <h4 className={`font-semibold text-sm ${m.state === 'upcoming' ? 'text-[#6E6A64]' : 'text-[#F4EFE6]'}`}>{m.title}</h4>
                    <span className="text-[10px] font-mono text-[#A8A299] shrink-0">
                      {m.date ? `${m.note ? `${m.note}: ` : ''}${m.date}` : (m.state === 'done' ? (m.key === 'booked' ? 'Confirmed' : m.key === 'arrived' ? '—' : 'Recorded') : '—')}
                    </span>
                  </div>
                  <span className="text-[10px] text-[#6E6A64] font-mono mt-0.5 block">
                    {m.state === 'done' ? 'Done' : m.state === 'current' ? 'Current' : 'Upcoming'}{m.location ? ` · Location: ${m.location}` : ''}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
        );
      })()}
    </div>
  );
};
