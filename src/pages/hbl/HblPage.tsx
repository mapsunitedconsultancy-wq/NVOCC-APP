import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { HBL } from '../../types';
import {
  FileText,
  Plus,
  Download,
  Eye,
  CheckCircle2,
  Search,
  ShieldCheck,
  MessageSquare,
  DollarSign,
  Boxes,
  ChevronDown,
  Ship,
  MapPin
} from 'lucide-react';
import { formatUSD } from '../../utils/formatters';
import { getSystemDateISO } from '../../utils/systemClock';
import { WhatsAppPreviewModal } from '../../components/common/WhatsAppPreviewModal';

interface HblPageProps {
  onOpenNewHbl: () => void;
}

export const HblPage: React.FC<HblPageProps> = ({ onOpenNewHbl }) => {
  const { hbls, updateHBL, setActivePrintDoc, showToast, firmDetails } = useApp();

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [selectedHblForWa, setSelectedHblForWa] = useState<HBL | null>(null);
  const [viewParticularsHbl, setViewParticularsHbl] = useState<HBL | null>(null);
  const [expandedHblId, setExpandedHblId] = useState<string | null>(null);

  const rawFilteredHbls = hbls.filter(h => {
    const matchSearch =
      h.hblNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
      h.shipperName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      h.oceanVessel.toLowerCase().includes(searchTerm.toLowerCase()) ||
      h.portOfDischarge.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (h.mblNumber && h.mblNumber.toLowerCase().includes(searchTerm.toLowerCase()));
    const matchStatus = statusFilter === 'all' || h.status.toLowerCase() === statusFilter.toLowerCase();
    return matchSearch && matchStatus;
  });

  const filteredHbls = rawFilteredHbls.filter((h, idx, self) =>
    idx === self.findIndex(t => (t.id && t.id === h.id) || (t.hblNumber && t.hblNumber === h.hblNumber))
  );

  // KPI Calculations
  const totalHblsCount = hbls.length;
  const originalsReleasedCount = hbls.filter(h => h.status === 'Original Released' || h.status === 'Telex Released').length;
  const totalFreightUSD = hbls.reduce((sum, h) => sum + (h.totalFreightUSD || 0), 0);
  const surrenderedCount = hbls.filter(h => h.status === 'Surrendered' || h.status === 'Telex Released').length;

  const handleStatusChange = (hblId: string, newStatus: HBL['status']) => {
    updateHBL(hblId, { status: newStatus });
    showToast('success', 'HBL Status Updated', `Bill of Lading status changed to ${newStatus}.`);
  };

  const exportHblManifestCsv = () => {
    const headers = 'HBL Number,Parent MBL,Status,Shipper,Consignee,Vessel,Voyage,POL,POD,Place Of Delivery,Containers & Seals,Packages,Gross Weight (KG),Volume (CBM),Freight Term,Total Freight (USD)\n';
    const rows = filteredHbls.map(h => 
      `"${h.hblNumber}","${h.mblNumber || ''}","${h.status}","${h.shipperName.replace(/"/g, '""')}","${(h.consigneeText || '').replace(/"/g, '""').replace(/\n/g, ' ')}","${h.oceanVessel}","${h.voyageNo}","${h.portOfLoading}","${h.portOfDischarge}","${h.placeOfDelivery}","${h.containerAndSeals.replace(/\n/g, ' ')}","${h.packageCountAndType}","${h.grossWeightKg}","${h.measurementCbm}","${h.freightTerm}","${h.totalFreightUSD}"`
    ).join('\n');
    const blob = new Blob([headers + rows], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `HBL_Manifest_${getSystemDateISO()}.csv`;
    a.click();
    showToast('success', 'Manifest Exported', 'HBL Cargo Manifest CSV saved to your computer.');
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-[#F4EFE6] flex items-center gap-2">
              <FileText className="w-6 h-6 text-[#E88B2A]" />
              House Bill of Lading (HBL) Register
            </h1>
            <span className="px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-400 font-mono text-[10px] font-bold border border-emerald-800 hidden sm:inline-block">
              MTO DG SHIPPING CERTIFIED
            </span>
          </div>
          <p className="text-xs text-[#A8A299] mt-0.5">
            {filteredHbls.length} Active Bills of Lading • Carrier: {firmDetails?.legalName || 'MAPS NVOCC App'} ({(() => {
              const parts = (firmDetails?.registeredAddress || '').split(',').map(p => p.trim()).filter(Boolean);
              return parts.length > 2 ? parts[parts.length - 2] : 'Gandhidham';
            })()} / Mundra)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={exportHblManifestCsv}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] border border-[#26395A] transition-colors"
            title="Export full HBL manifest data to CSV/Excel"
          >
            <Download className="w-3.5 h-3.5 text-[#E88B2A]" />
            Export Manifest (CSV)
          </button>

          <button
            onClick={onOpenNewHbl}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] transition-all shadow-md shadow-[#E88B2A]/20"
          >
            <Plus className="w-4 h-4 stroke-[3]" />
            + Issue New HBL
          </button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold text-[#A8A299] uppercase tracking-wider block">Total Bills Issued</span>
            <span className="text-xl font-bold font-mono text-[#F4EFE6]">{totalHblsCount} Documents</span>
          </div>
          <FileText className="w-5 h-5 text-[#E88B2A]" />
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold text-[#A8A299] uppercase tracking-wider block">3-Originals Released</span>
            <span className="text-xl font-bold font-mono text-emerald-400">{originalsReleasedCount} Dispatched</span>
          </div>
          <CheckCircle2 className="w-5 h-5 text-emerald-400" />
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold text-[#A8A299] uppercase tracking-wider block">Ocean Freight Handled</span>
            <span className="text-xl font-bold font-mono text-sky-400">{formatUSD(totalFreightUSD)}</span>
          </div>
          <DollarSign className="w-5 h-5 text-sky-400" />
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold text-[#A8A299] uppercase tracking-wider block">Surrendered / Telex</span>
            <span className="text-xl font-bold font-mono text-purple-400">{surrenderedCount} Released</span>
          </div>
          <ShieldCheck className="w-5 h-5 text-purple-400" />
        </div>
      </div>

      {/* Controls */}
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs shadow-sm">
        <div className="relative flex-1 w-full sm:max-w-md">
          <Search className="w-4 h-4 text-[#A8A299] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            placeholder="Search B/L Number, shipper, consignee, vessel, destination, MBL..."
            className="w-full bg-[#16263F] border border-[#26395A] rounded-lg pl-9 pr-3 py-1.5 text-xs text-[#F4EFE6] placeholder-[#6E6A64] focus:outline-none focus:border-[#E88B2A]"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            className="bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-1.5 text-xs text-[#F4EFE6] font-semibold"
          >
            <option value="all">All HBL Statuses</option>
            <option value="issued">Issued</option>
            <option value="original released">Original Released</option>
            <option value="draft">Draft</option>
            <option value="surrendered">Surrendered</option>
            <option value="telex released">Telex Released</option>
          </select>
        </div>
      </div>

      {/* Stacked Full-Width HBL Rows (No Horizontal Scroll) */}
      <div className="space-y-3">
        {filteredHbls.length === 0 ? (
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-8 text-center text-[#A8A299]">
            No House Bills of Lading match your current search or filter.
          </div>
        ) : (
          filteredHbls.map((hbl, idx) => {
            const cntrCount = hbl.containers?.length || 1;
            const isExpanded = expandedHblId === hbl.id;
            return (
              <div
                key={`${hbl.id || hbl.hblNumber}-${idx}`}
                className="bg-[#0F1D33] border border-[#26395A] hover:border-[#E88B2A]/45 rounded-xl p-4 shadow-sm transition-colors"
              >
                {/* Row Top Strip: HBL ID + Status + Shipper + Uniform Right-Aligned Action Bar */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1 min-w-0">
                    {/* Col A: HBL Number & Parent MBL & Status */}
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-sm text-[#E88B2A] break-all">
                          {hbl.hblNumber}
                        </span>
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border shrink-0 ${
                            hbl.status === 'Issued'
                              ? 'bg-blue-950 text-blue-300 border-blue-800'
                              : hbl.status === 'Original Released'
                              ? 'bg-emerald-950 text-emerald-300 border-emerald-800'
                              : hbl.status === 'Surrendered' || hbl.status === 'Telex Released'
                              ? 'bg-purple-950 text-purple-300 border-purple-800'
                              : 'bg-zinc-800 text-zinc-400 border-zinc-700'
                          }`}
                        >
                          {hbl.status}
                        </span>
                      </div>
                      <span className="block text-[11px] font-mono text-[#A8A299]">
                        Parent MBL: <strong className="text-[#F4EFE6]">{hbl.mblNumber || 'MEDUMUN782910'}</strong>
                      </span>
                    </div>

                    {/* Col B: Shipper / Exporter */}
                    <div className="min-w-0">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#A8A299] block">
                        Shipper / Exporter
                      </span>
                      <span className="font-semibold text-xs text-[#F4EFE6] break-words block mt-0.5">
                        {hbl.shipperName}
                      </span>
                      <span className="text-[11px] text-[#A8A299] break-words block">
                        Receipt: {hbl.placeOfReceipt}
                      </span>
                    </div>
                  </div>

                  {/* Col C: Aligned Action Buttons */}
                  <div className="flex flex-wrap items-center justify-start lg:justify-end gap-2 shrink-0">
                    {hbl.status === 'Issued' && (
                      <button
                        onClick={() => handleStatusChange(hbl.id, 'Original Released')}
                        className="h-8 px-2.5 text-[11px] font-semibold rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-emerald-400 border border-[#26395A] whitespace-nowrap shrink-0 transition-colors"
                      >
                        Release
                      </button>
                    )}

                    {hbl.status === 'Original Released' && (
                      <button
                        onClick={() => handleStatusChange(hbl.id, 'Telex Released')}
                        className="h-8 px-2.5 text-[11px] font-semibold rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-purple-400 border border-[#26395A] whitespace-nowrap shrink-0 transition-colors"
                      >
                        Telex
                      </button>
                    )}

                    <button
                      onClick={() => setViewParticularsHbl(hbl)}
                      className="h-8 w-8 flex items-center justify-center rounded-lg bg-[#16263F] hover:bg-[#1E3558] text-[#A8A299] hover:text-[#F4EFE6] border border-[#26395A] transition-colors shrink-0"
                      title="View Full B/L Particulars"
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>

                    <button
                      onClick={() => setSelectedHblForWa(hbl)}
                      className="h-8 flex items-center justify-center gap-1.5 min-w-[104px] px-2.5 text-xs font-semibold rounded-lg bg-emerald-950/80 hover:bg-emerald-900 text-emerald-300 border border-emerald-800/60 transition-colors whitespace-nowrap shrink-0"
                      title="Preview & Send WhatsApp notification with HBL PDF"
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span>WhatsApp</span>
                    </button>

                    <button
                      onClick={() => setActivePrintDoc({ type: 'HBL', data: hbl })}
                      className="h-8 flex items-center justify-center gap-1.5 min-w-[168px] px-3 text-xs font-bold rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] transition-colors shadow-sm whitespace-nowrap shrink-0"
                      title="View and Download official House Bill of Lading PDF"
                    >
                      <Download className="w-3.5 h-3.5 shrink-0" />
                      <span>View & Download HBL</span>
                    </button>
                  </div>
                </div>

                {/* Row Stacked Details Grid (Fits Inside Page Width) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3">
                  {/* Card Block 1: Containers (B-1) */}
                  <div className="bg-[#16263F]/65 border border-[#1C2D4A] rounded-lg p-2.5 flex flex-col justify-between gap-1.5 min-w-0">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#A8A299]">
                      Containers (B-1)
                    </span>
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setExpandedHblId(isExpanded ? null : hbl.id)}
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#0F1D33] hover:bg-[#1D3251] border border-[#26395A] text-[11px] font-bold text-[#E88B2A] transition-colors"
                        title="Expand container breakdown"
                      >
                        <Boxes className="w-3.5 h-3.5 shrink-0" />
                        <span>{cntrCount} {cntrCount === 1 ? 'Box' : 'Boxes'}</span>
                        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                      </button>
                      <span className="font-mono text-[11px] text-[#F4EFE6]">
                        {hbl.grossWeightKg.toLocaleString()} KG
                      </span>
                    </div>
                  </div>

                  {/* Card Block 2: Vessel & Voyage */}
                  <div className="bg-[#16263F]/65 border border-[#1C2D4A] rounded-lg p-2.5 min-w-0">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#A8A299] flex items-center gap-1">
                      <Ship className="w-3 h-3 text-sky-400 shrink-0" />
                      <span>Vessel &amp; Voyage</span>
                    </span>
                    <span className="font-semibold text-xs text-[#F4EFE6] block mt-1 break-words">
                      {hbl.oceanVessel}
                    </span>
                    <span className="text-[11px] font-mono text-[#A8A299] block">
                      Voy: {hbl.voyageNo}
                    </span>
                  </div>

                  {/* Card Block 3: Routing */}
                  <div className="bg-[#16263F]/65 border border-[#1C2D4A] rounded-lg p-2.5 min-w-0">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#A8A299] flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-[#E88B2A] shrink-0" />
                      <span>Routing (POL → POD → FPOD)</span>
                    </span>
                    <div className="text-xs font-medium mt-1 break-words">
                      <span className="text-[#F4EFE6]">{hbl.portOfLoading.split(',')[0]}</span>{' '}
                      <span className="text-[#E88B2A] font-mono">→</span>{' '}
                      <span className="text-sky-400 font-bold">{hbl.portOfDischarge.split(',')[0]}</span>
                    </div>
                    <span className="text-[11px] text-emerald-400 block break-words">
                      FPOD: {hbl.fpodName || hbl.placeOfDelivery}
                    </span>
                  </div>

                  {/* Card Block 4: Freight Term, Ocean Freight & Originals */}
                  <div className="bg-[#16263F]/65 border border-[#1C2D4A] rounded-lg p-2.5 min-w-0">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#A8A299] block">
                      Freight &amp; Originals
                    </span>
                    <div className="flex flex-wrap items-center justify-between gap-2 mt-1">
                      <span className="px-2 py-0.5 rounded bg-[#0F1D33] border border-[#26395A] text-[10px] font-semibold text-zinc-200">
                        {hbl.freightTerm}
                      </span>
                      <span className="font-mono font-bold text-sm text-emerald-400">
                        {formatUSD(hbl.totalFreightUSD)}
                      </span>
                    </div>
                    <span className="text-[11px] text-[#A8A299] block mt-0.5">
                      <strong className="font-mono text-[#F4EFE6]">3 Orig</strong> / 3 Copy • {hbl.measurementCbm} CBM
                    </span>
                  </div>
                </div>

                {/* Expandable Container Manifest Panel Below Row */}
                {isExpanded && (
                  <div className="mt-3 pt-3 border-t border-[#1C2D4A] grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
                    <div className="space-y-1.5">
                      <span className="text-[10px] font-bold uppercase text-[#E88B2A] block">
                        Container Manifest ({cntrCount})
                      </span>
                      {(hbl.containers && hbl.containers.length > 0
                        ? hbl.containers
                        : [
                            {
                              containerNumber: hbl.containerAndSeals.split('\n')[0],
                              containerType: "40'HC",
                              sealNumber: 'VERIFIED',
                              grossWeightKg: hbl.grossWeightKg,
                              vgmKg: hbl.grossWeightKg + 3950
                            }
                          ]
                      ).map((c: any, cIdx: number) => (
                        <div
                          key={cIdx}
                          className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg bg-[#16263F] border border-[#26395A] font-mono"
                        >
                          <span className="text-[#F4EFE6] font-bold">
                            {c.containerNumber} ({c.containerType})
                          </span>
                          <span className="text-[#A8A299]">Seal: {c.sealNumber}</span>
                          <span className="text-emerald-400">
                            VGM: {(c.vgmKg || c.grossWeightKg || 0).toLocaleString()} KG
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="p-2.5 rounded-lg bg-[#16263F] border border-[#26395A] space-y-1.5">
                      <span className="text-[10px] font-bold uppercase text-sky-400 block">
                        Structured Cargo &amp; Destination Terms
                      </span>
                      <p className="text-[#F4EFE6]">
                        <strong>HS Codes:</strong> {hbl.hsCodes?.join(', ') || '69089090'} •{' '}
                        <strong>Free Days:</strong> {hbl.freeDaysText || '14 DAYS FREE DETENTION'}
                      </p>
                      <p className="text-[#A8A299]">
                        <strong>Shipping Bills:</strong>{' '}
                        {hbl.shippingBills?.map(s => s.sbNo).join(', ') || 'On File'} •{' '}
                        <strong>Slot Operator:</strong> {hbl.slotOperatorName || 'Carrier Direct'}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* B/L Particulars Drawer Modal */}
      {viewParticularsHbl && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 animate-fade-in">
          <div className="relative w-full max-w-2xl bg-[#0F1D33] border border-[#26395A] rounded-2xl shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#1C2D4A]">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-[#E88B2A]" />
                <h3 className="text-base font-bold text-[#F4EFE6]">
                  House B/L Particulars & Carrier Manifest
                </h3>
              </div>
              <button
                onClick={() => setViewParticularsHbl(null)}
                className="p-1.5 rounded-lg text-[#A8A299] hover:text-[#F4EFE6]"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A]">
                <span className="text-[10px] text-[#A8A299] font-bold uppercase block">HBL Number</span>
                <span className="font-mono text-base font-bold text-[#E88B2A]">{viewParticularsHbl.hblNumber}</span>
              </div>
              <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A]">
                <span className="text-[10px] text-[#A8A299] font-bold uppercase block">Parent MBL</span>
                <span className="font-mono text-base font-bold text-[#F4EFE6]">{viewParticularsHbl.mblNumber || 'MEDUMUN782910'}</span>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A] space-y-1">
                <span className="text-[10px] text-[#A8A299] font-bold uppercase block">Shipper Details</span>
                <p className="font-bold text-[#F4EFE6]">{viewParticularsHbl.shipperName}</p>
                <p className="text-[#A8A299] whitespace-pre-line">{viewParticularsHbl.shipperAddress}</p>
              </div>

              <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A] space-y-1">
                <span className="text-[10px] text-[#A8A299] font-bold uppercase block">Consignee</span>
                <p className="font-bold text-[#F4EFE6]">{viewParticularsHbl.consigneeText}</p>
              </div>

              <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A] space-y-1">
                <span className="text-[10px] text-[#A8A299] font-bold uppercase block">Container & Seal Particulars ({viewParticularsHbl.containers?.length || 1} Container(s))</span>
                {viewParticularsHbl.containers && viewParticularsHbl.containers.length > 0 ? (
                  <div className="space-y-1 my-1">
                    {viewParticularsHbl.containers.map((c, idx) => (
                      <div key={idx} className="flex justify-between font-mono text-[11px] bg-[#0F1D33] px-2 py-1 rounded border border-[#26395A]">
                        <span className="text-[#E88B2A] font-bold">{c.containerNumber} ({c.containerType})</span>
                        <span className="text-[#A8A299]">Seal: {c.sealNumber}</span>
                        <span className="text-emerald-400">Gross: {(c.grossWeightKg || 0).toLocaleString()} KG | VGM: {(c.vgmKg || 0).toLocaleString()} KG</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="font-mono text-[#E88B2A] font-bold">{viewParticularsHbl.containerAndSeals}</p>
                )}
                <p className="text-[#F4EFE6]">{viewParticularsHbl.packageCountAndType} • {viewParticularsHbl.cargoDescription}</p>
                <p className="font-mono text-[#A8A299]">Gross Weight: {viewParticularsHbl.grossWeightKg.toLocaleString()} KG • Volume: {viewParticularsHbl.measurementCbm} CBM</p>
                {viewParticularsHbl.freeDaysText && (
                  <p className="font-mono text-emerald-400 text-[11px] pt-1">Free Time: {viewParticularsHbl.freeDaysText}</p>
                )}
              </div>
            </div>

            <div className="pt-3 border-t border-[#1C2D4A] flex justify-end gap-2">
              <button
                onClick={() => {
                  const target = viewParticularsHbl;
                  setViewParticularsHbl(null);
                  setActivePrintDoc({ type: 'HBL', data: target });
                }}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs"
              >
                <Download className="w-4 h-4" />
                View & Download HBL PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* WhatsApp Preview Modal for HBL */}
      {selectedHblForWa && (
        <WhatsAppPreviewModal
          isOpen={!!selectedHblForWa}
          onClose={() => setSelectedHblForWa(null)}
          recipientName={selectedHblForWa.shipperName}
          shipmentId={selectedHblForWa.shipmentId}
          docTitle={`House B/L ${selectedHblForWa.hblNumber}`}
          defaultMessage={`Dear ${selectedHblForWa.shipperName},\n\nYour House Bill of Lading *${selectedHblForWa.hblNumber}* has been issued by ${firmDetails?.legalName || 'MAPS NVOCC App'}.\n\n🚢 *Vessel:* ${selectedHblForWa.oceanVessel} (${selectedHblForWa.voyageNo})\n📍 *Route:* ${selectedHblForWa.portOfLoading} ➔ ${selectedHblForWa.portOfDischarge}${selectedHblForWa.fpodName ? ` ➔ ${selectedHblForWa.fpodName}` : ''}\n📦 *Containers & Seals:* ${selectedHblForWa.containerAndSeals}\n📄 *Status:* ${selectedHblForWa.status}\n\nWarm regards,\n*${firmDetails?.legalName || 'MAPS NVOCC App'}*`}
        />
      )}
    </div>
  );
};
