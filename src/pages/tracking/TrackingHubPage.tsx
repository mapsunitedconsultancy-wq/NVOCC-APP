import { EmptyRow, Shown } from '../../components/common/EmptyList';
import { isCustomerLogin } from '../../utils/rbac';
import { jobTrackingToken, trackingUrlOf } from '../../lib/useTrackingLink';
import { copyText, COPY_REFUSED } from '../../lib/copyText';
import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { StatusPill } from '../../components/common/StatusPill';
import { formatEtaDisplay } from '../../lib/time';
import { useJobTracking } from '../../lib/useJobTracking';
import { getPortDisplayName } from '../../utils/portUtils';
import { Ship, Search, ExternalLink, Copy, Check, MapPin, Anchor, Container } from 'lucide-react';

export const TrackingHubPage: React.FC = () => {
  const { shipments, setActiveView, setViewParam, showToast, currentUser } = useApp();
  const isCustomer = isCustomerLogin(currentUser); // the link is made by staff; a customer already sees the job here
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const { trackingOf } = useJobTracking();
  const shownStatus = (s: any) => trackingOf(s).status; // Fix 11 C1: the one shown status

  const filteredShipments = shipments.filter(s => {
    const q = searchTerm.toLowerCase();
    const matchSearch =
      !q ||
      s.id.toLowerCase().includes(q) ||
      (s.hblNo || '').toLowerCase().includes(q) ||
      (s.vesselName || '').toLowerCase().includes(q) ||
      (s.shipperName || '').toLowerCase().includes(q) ||
      (s.containers || []).some(c => c.containerNumber.toLowerCase().includes(q));
    const matchStatus = statusFilter === 'all' || shownStatus(s) === statusFilter;
    return matchSearch && matchStatus;
  });

  const handleOpenPublicTracking = (shipmentId: string) => {
    setViewParam(shipmentId);
    setActiveView('public_tracking');
  };

  const handleCopyPublicUrl = async (shipmentId: string) => {
    const made = await jobTrackingToken(shipmentId);
    if (!made.token) { showToast('error', 'Could not make a tracking link', made.error || 'Try again.'); return; }
    const url = trackingUrlOf(made.token);
    if (!(await copyText(url))) { showToast('error', 'Not copied', `${COPY_REFUSED} The link: ${url}`); return; }
    setCopiedId(shipmentId);
    showToast('success', 'Customer link copied', `Job ${shipmentId}: the customer sees the milestones only, no prices or documents.`);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-[#F4EFE6] flex items-center gap-2">
            <Anchor className="w-6 h-6 text-[#E88B2A]" />
            Shipment Tracking Directory
          </h1>
          <p className="text-xs text-[#A8A299] mt-0.5">
            See any job the way your customer sees it, and copy a link to send them (milestones only, no prices or documents)
          </p>
        </div>

        <span className="px-2.5 py-1 rounded-lg bg-[#16263F] border border-[#26395A] text-[11px] font-mono text-[#E88B2A]">
          {filteredShipments.length} Tracked Jobs
        </span>
      </div>

      {/* Filters */}
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="relative flex-1 w-full sm:max-w-md">
          <Search className="w-4 h-4 text-[#A8A299] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            placeholder="Search by Job ID, HBL, Container #, Vessel, or Shipper..."
            className="w-full bg-[#16263F] border border-[#26395A] rounded-lg pl-9 pr-3 py-1.5 text-xs text-[#F4EFE6] placeholder-[#6E6A64] focus:outline-none focus:border-[#E88B2A]"
          />
        </div>

        <select
          value={statusFilter}
          onChange={e => setStatusFilter(e.target.value)}
          className="bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-1.5 text-xs text-[#F4EFE6]"
        >
          <option value="all">All Recorded Milestones</option>
          <option value="booked">Booked</option>
          <option value="loaded">Loaded</option>
          <option value="on_vessel">On Vessel</option>
          <option value="sailed">Sailed</option>
          <option value="discharged">Discharged</option>
          <option value="delivered">Delivered</option>
          <option value="delayed">Delayed</option>
        </select>
      </div>

      {/* Tracking Table */}
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-[#16263F] text-[#A8A299] border-b border-[#26395A] font-semibold uppercase text-[10px] tracking-wider">
              <tr>
                <th className="p-3">Shipment / HBL</th>
                <th className="p-3">Container &amp; Vessel</th>
                <th className="p-3">Corridor</th>
                <th className="p-3">ETA</th>
                <th className="p-3">Milestone Status</th>
                <th className="p-3 text-right">Customer Public Link</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1C2D4A]">
              <EmptyRow show={filteredShipments.length === 0} colSpan={7} total={shipments.length} none="No jobs yet. Every job you create can be tracked here." />
              <Shown list={filteredShipments} colSpan={7}>{s => (
                <tr key={s.id} className="hover:bg-[#16263F]/40 transition-colors">
                  <td className="p-3">
                    <span className="font-mono font-bold text-[#E88B2A] block">{s.id}</span>
                    <span className="text-[10px] text-[#A8A299] block truncate max-w-[180px]">{s.shipperName}</span>
                  </td>
                  <td className="p-3">
                    <div className="flex items-center gap-1 font-mono text-[#F4EFE6]">
                      <Container className="w-3 h-3 text-sky-400" />
                      <span>{s.containers?.[0]?.containerNumber || 'TBD'}</span>
                    </div>
                    <div className="flex items-center gap-1 text-[10px] text-[#A8A299] mt-0.5">
                      <Ship className="w-3 h-3" />
                      <span>{s.vesselName} / {s.voyageNumber}</span>
                    </div>
                  </td>
                  <td className="p-3 text-[#F4EFE6]">
                    <div className="flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-[#E88B2A]" />
                      <span>{s.polCode} → {s.podCode}</span>
                    </div>
                    <span className="text-[10px] text-[#A8A299] block">
                      {getPortDisplayName(s.polName, s.polCode)} → {getPortDisplayName(s.podName, s.podCode)}
                    </span>
                  </td>
                  <td className="p-3 font-mono font-semibold">
                    {(() => {
                      const view = trackingOf(s); // Fix 11 C1 / C6: the shown status and the real arrival date
                      const etaInfo = formatEtaDisplay(s.eta, view.status, view.arrivalDate);
                      return (
                        <span className={etaInfo.passed ? 'text-amber-400 text-[11px]' : 'text-emerald-400'}>
                          {etaInfo.text}
                        </span>
                      );
                    })()}
                  </td>
                  <td className="p-3">
                    {(() => {
                      const derivedStatus = shownStatus(s);
                      return <StatusPill status={derivedStatus} size="sm" pulse={derivedStatus === 'on_vessel' || derivedStatus === 'sailed'} />;
                    })()}
                  </td>
                  <td className="p-3 text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      {/* Fix 14 S1: the server can look links up now (fix 10 D12), so the copy button is back */}
                      {!isCustomer && (
                      <button
                        type="button"
                        data-copy-link={s.id}
                        onClick={() => void handleCopyPublicUrl(s.id)}
                        title="Copy the link to send your customer"
                        className="px-2.5 py-1 min-h-8 rounded-lg bg-[#16263F] border border-[#26395A] text-[#F4EFE6] hover:border-[#E88B2A] font-bold flex items-center gap-1 text-[10px]"
                      >
                        {copiedId === s.id ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedId === s.id ? 'Copied' : 'Copy customer link'}</span>
                      </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleOpenPublicTracking(s.id)}
                        className="px-2.5 py-1 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-slate-950 font-bold flex items-center gap-1 text-[10px]"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Preview tracking view</span>
                      </button>
                    </div>
                  </td>
                </tr>
              )}</Shown>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
