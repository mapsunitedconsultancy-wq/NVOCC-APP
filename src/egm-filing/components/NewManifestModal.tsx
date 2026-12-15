import React, { useMemo, useState } from 'react';
import { X, Ship, Plus, AlertCircle } from 'lucide-react';
import { NewManifestPayload } from '../types';
import { Sailing } from '../../types';
import { demoSample } from '../../lib/tenantWorkspace';
import { formatDateDMY } from '../../utils/systemClock';
import { sailedDateProblem } from '../../lib/manifestDocs';
import { EgmLineSource, listVoyageCandidates } from '../utils/egmLines';
import { listIndianPols, listOverseasPorts, formatPortLabel } from '../../lib/manifestPorts';

interface NewManifestModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (payload: NewManifestPayload) => void;
  /** The company's own HBLs / jobs; lines are PICKED from them, never typed. */
  lineSource?: Pick<EgmLineSource, 'hbls' | 'shipments'>;
  sailings?: Sailing[];
}

export const NewManifestModal: React.FC<NewManifestModalProps> = ({
  isOpen,
  onClose,
  onSubmit,
  lineSource,
  sailings = []
}) => {
  const [vesselName, setVesselName] = useState('');
  const [voyageNumber, setVoyageNumber] = useState('');
  const [carrierName, setCarrierName] = useState(demoSample('Ocean Network Express (ONE)', ''));
  const [pol, setPol] = useState(demoSample('Mundra (INMUN)', ''));
  const [pod, setPod] = useState(demoSample('Jebel Ali (AEJEA)', ''));
  const [sailedDate, setSailedDate] = useState(() => {
    const d = new Date();
    return `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
  });
  const sailedProblem = sailedDateProblem(sailedDate);
  const [imoNumber, setImoNumber] = useState('');
  const [flag, setFlag] = useState('');
  const [berth, setBerth] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState('');

  const candidates = useMemo(
    () => listVoyageCandidates(vesselName, voyageNumber, lineSource || { hbls: [], shipments: [] }),
    [vesselName, voyageNumber, lineSource]
  );
  const pickedLines = candidates.filter(c => picked.includes(c.hblNumber));
  const pickedContainers = pickedLines.reduce((s, c) => s + c.containerCount, 0);
  const pickedWeight = pickedLines.reduce((s, c) => s + c.grossWeightKg, 0);

  const applySailing = (id: string) => {
    const sl = sailings.find(x => x.id === id);
    if (!sl) return;
    setVesselName(sl.vesselName || '');
    setVoyageNumber(sl.voyageNo || '');
    if (sl.carrierName) setCarrierName(sl.carrierName);
    if (sl.polName) setPol(sl.polName.includes('(') ? sl.polName : `${sl.polName} (${sl.polCode})`);
    if (sl.podName) setPod(sl.podName.includes('(') ? sl.podName : `${sl.podName} (${sl.podCode})`);
    if (sl.atd) setSailedDate(formatDateDMY(sl.atd));
    setImoNumber(sl.imoNumber || '');
    setFlag(sl.flag || '');
    setBerth(sl.berth || '');
    setPicked([]);
  };

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!vesselName.trim() || !voyageNumber.trim()) {
      setError('Please provide both Vessel Name and Voyage Number.');
      return;
    }
    if (!pol || !pod) {
      setError('Please choose the Port of Loading and the Port of Discharge.');
      return;
    }
    // Round 11 fix 1 (B5): refuse a future (or invalid) sailed date
    const dateProblem = sailedDateProblem(sailedDate);
    if (dateProblem) {
      setError(dateProblem);
      return;
    }
    // Round 11 fix 1 (B3): lines are the company's real HBLs on this vessel-voyage
    if (picked.length === 0 || pickedLines.length === 0) {
      setError(candidates.length === 0
        ? 'No HBLs found for this vessel and voyage. Create the HBL against this voyage first.'
        : 'Select at least one House Bill of Lading from the list.');
      return;
    }

    setError('');
    onSubmit({
      vesselName: vesselName.trim(),
      voyageNumber: voyageNumber.trim(),
      carrierName,
      pol,
      pod,
      sailedDate,
      hblList: pickedLines.map(c => c.hblNumber),
      containerCount: pickedContainers,
      totalGrossWtKg: pickedWeight,
      imoNumber: imoNumber.trim() || undefined,
      flag: flag.trim() || undefined,
      berth: berth.trim() || undefined,
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-2xl w-full max-w-lg p-6 space-y-4 shadow-2xl animate-in fade-in zoom-in-95 duration-150">
        <div className="flex justify-between items-center pb-2 border-b border-[#1C2D4A]">
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-lg bg-[#E88B2A]/20 text-[#E88B2A] border border-[#E88B2A]/30">
              <Ship className="w-4 h-4" />
            </span>
            <h3 className="font-bold text-sm text-[#F4EFE6] uppercase tracking-wider">
              Initiate New Vessel EGM Manifest
            </h3>
          </div>
          <button
            onClick={onClose}
            className="text-[#A8A299] hover:text-[#F4EFE6] p-1 rounded-lg hover:bg-[#16263F]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-[#A8A299]">
          Register a sailed voyage to start tracking the mandatory 7-day ICEGATE EGM lodgment window under Section 41.
        </p>

        <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
          {sailings.length > 0 && (
            <div>
              <label className="text-[#A8A299] font-semibold block mb-1">Pick one of your sailings (optional)</label>
              <select
                defaultValue=""
                onChange={e => applySailing(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-xl p-2.5 text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A]"
              >
                <option value="">Choose vessel / voyage…</option>
                {sailings.map(sl => (
                  <option key={sl.id} value={sl.id}>{sl.vesselName} / {sl.voyageNo}{sl.polCode ? ` · ${sl.polCode} → ${sl.podCode}` : ''}</option>
                ))}
              </select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[#A8A299] font-semibold block mb-1">Vessel Name *</label>
              <input
                type="text"
                placeholder="e.g. ONE COMMITMENT"
                value={vesselName}
                onChange={e => setVesselName(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-xl p-2.5 text-[#F4EFE6] uppercase font-mono focus:outline-none focus:border-[#E88B2A]"
                required
              />
            </div>
            <div>
              <label className="text-[#A8A299] font-semibold block mb-1">Voyage Number *</label>
              <input
                type="text"
                placeholder="e.g. 054W"
                value={voyageNumber}
                onChange={e => setVoyageNumber(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-xl p-2.5 text-[#F4EFE6] uppercase font-mono focus:outline-none focus:border-[#E88B2A]"
                required
              />
            </div>
          </div>

          <div>
            <label className="text-[#A8A299] font-semibold block mb-1">Shipping Line / Carrier</label>
            <input
              type="text"
              value={carrierName}
              onChange={e => setCarrierName(e.target.value)}
              className="w-full bg-[#16263F] border border-[#26395A] rounded-xl p-2.5 text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[#A8A299] font-semibold block mb-1">Port of Loading (POL)</label>
              <select
                value={pol}
                onChange={e => setPol(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-xl p-2.5 text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A]"
              >
                {!pol && <option value="">Select port…</option>}
                {listIndianPols().map(p => (
                  <option key={p.code} value={formatPortLabel(p.code)}>
                    {formatPortLabel(p.code)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[#A8A299] font-semibold block mb-1">Port of Discharge (POD)</label>
              <select
                value={pod}
                onChange={e => setPod(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-xl p-2.5 text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A]"
              >
                {!pod && <option value="">Select port…</option>}
                {listOverseasPorts().map(p => (
                  <option key={p.code} value={formatPortLabel(p.code)}>
                    {formatPortLabel(p.code)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="text-[#A8A299] font-semibold block mb-1">Sailed Date (ATD)</label>
              <input
                type="text"
                placeholder="DD-MM-YYYY"
                value={sailedDate}
                onChange={e => setSailedDate(e.target.value)}
                className={`w-full bg-[#16263F] border rounded-xl p-2.5 text-[#F4EFE6] font-mono focus:outline-none focus:border-[#E88B2A] ${sailedProblem ? 'border-rose-700' : 'border-[#26395A]'}`}
              />
              {sailedProblem && <span className="text-[10px] text-rose-300 block mt-1">{sailedProblem}</span>}
            </div>
            <div>
              <label className="text-[#A8A299] font-semibold block mb-1">Vessel IMO No.</label>
              <input
                type="text"
                value={imoNumber}
                onChange={e => setImoNumber(e.target.value.replace(/[^0-9]/g, '').slice(0, 7))}
                placeholder="7 digits"
                className="w-full bg-[#16263F] border border-[#26395A] rounded-xl p-2.5 text-[#F4EFE6] font-mono focus:outline-none focus:border-[#E88B2A]"
              />
            </div>
            <div>
              <label className="text-[#A8A299] font-semibold block mb-1">Flag</label>
              <input
                type="text"
                value={flag}
                onChange={e => setFlag(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-xl p-2.5 text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A]"
              />
            </div>
          </div>

          <div>
            <label className="text-[#A8A299] font-semibold block mb-1">
              House Bills of Lading on this vessel / voyage ({picked.length} selected
              {pickedLines.length > 0 ? ` · ${pickedContainers} container(s) · ${pickedWeight.toLocaleString()} KG` : ''})
            </label>
            <div className="max-h-40 overflow-y-auto rounded-xl border border-[#26395A] bg-[#16263F] divide-y divide-[#1C2D4A]">
              {candidates.length === 0 ? (
                <p className="p-3 text-[11px] text-[#A8A299]">
                  {vesselName.trim() && voyageNumber.trim()
                    ? 'No HBLs of yours are booked on this vessel and voyage yet. Create the HBL against this voyage, then add it here.'
                    : 'Enter the vessel and voyage (or choose a sailing) to list your HBLs.'}
                </p>
              ) : candidates.map(c => (
                <label key={c.hblNumber} className="flex items-start gap-2 p-2.5 cursor-pointer hover:bg-[#1D3251]">
                  <input
                    type="checkbox"
                    checked={picked.includes(c.hblNumber)}
                    onChange={e => setPicked(prev => e.target.checked ? [...prev, c.hblNumber] : prev.filter(x => x !== c.hblNumber))}
                    className="mt-0.5"
                  />
                  <span className="min-w-0">
                    <span className="font-mono font-bold text-[#E88B2A] block">{c.hblNumber}</span>
                    <span className="text-[10px] text-[#A8A299] block truncate">
                      {c.shipperName || '—'} → {c.consigneeName || '—'} · {c.containerCount} cntr · {c.grossWeightKg.toLocaleString()} KG
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-1.5 p-2.5 bg-rose-950/60 border border-rose-800 rounded-lg text-rose-300 text-[11px]">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-[#1C2D4A]">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg bg-[#16263F] text-xs font-semibold text-[#A8A299] hover:text-[#F4EFE6] transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs transition-colors shadow-sm"
            >
              <Plus className="w-4 h-4" />
              <span>Create Vessel Manifest</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
