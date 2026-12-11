import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { Sailing } from '../../types';
import { Modal } from '../../components/common/Modal';
import { buildTdrRows, buildSailingPackZip, validateTdrExport } from '../../utils/sailingGenerators';
import { triggerFileDownload } from '../../utils/xlsxExporter';
import { addDaysFormatted, getSystemDate } from '../../utils/systemClock';
import {
  Ship,
  PackageCheck,
  FileSpreadsheet,
  Anchor,
  Plus,
  Download,
  Clock,
  CheckCircle2,
  AlertTriangle,
  ArrowRight
} from 'lucide-react';

export const SailingHubPage: React.FC = () => {
  const {
    sailings,
    addSailing,
    updateSailing,
    reportVesselDelay,
    hbls,
    firmDetails,
    parties,
    selectedSailingId,
    setSelectedSailingId,
    setActiveView,
    addAuditLog,
    showToast
  } = useApp();

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [carrierFilter, setCarrierFilter] = useState('ALL');
  const [editingScheduleSailing, setEditingScheduleSailing] = useState<Sailing | null>(null);
  const [editDocCutoff, setEditDocCutoff] = useState('');
  const [editVgmCutoff, setEditVgmCutoff] = useState('');
  const [editCyCutoff, setEditCyCutoff] = useState('');
  const [editEtd, setEditEtd] = useState('');
  const [editEta, setEditEta] = useState('');
  const [delayDaysDelta, setDelayDaysDelta] = useState(0);
  const [vesselName, setVesselName] = useState('MSC ORION');
  const [voyageNo, setVoyageNo] = useState('502W');
  const [slotOperatorName, setSlotOperatorName] = useState('DIAMOND MARITIME');
  const [polCode, setPolCode] = useState('INMUN');
  const [podCode, setPodCode] = useState('AEJEA');
  const [selectedHblIds, setSelectedHblIds] = useState<string[]>([]);

  const slotOperators = parties.filter(p => (p.type === 'Slot Operator' || p.type === 'Carrier') && !p.deleted_at);
  const carrierList = Array.from(new Set(sailings.map(s => s.slotOperatorName || s.carrierName).filter(Boolean)));
  const filteredSailings = carrierFilter === 'ALL'
    ? sailings
    : sailings.filter(s => (s.slotOperatorName || s.carrierName) === carrierFilter);
  const activeSailing = filteredSailings.find(s => s.id === selectedSailingId) || filteredSailings[0] || sailings[0];

  const openScheduleEditor = (s: Sailing) => {
    setEditingScheduleSailing(s);
    setEditDocCutoff(s.docCutoff);
    setEditVgmCutoff(s.vgmCutoff);
    setEditCyCutoff(s.cyCutoff);
    setEditEtd(s.etd);
    setEditEta(s.eta);
    setDelayDaysDelta(0);
  };

  const handleSaveScheduleCutoffs = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingScheduleSailing) return;
    updateSailing(editingScheduleSailing.id, {
      docCutoff: editDocCutoff,
      vgmCutoff: editVgmCutoff,
      cyCutoff: editCyCutoff,
      etd: editEtd,
      eta: editEta,
    });
    if (delayDaysDelta > 0) {
      reportVesselDelay(editingScheduleSailing.vesselName, delayDaysDelta, editEta);
    } else {
      showToast('success', 'Schedule & Cutoffs Updated', `${editingScheduleSailing.vesselName} / ${editingScheduleSailing.voyageNo} cutoffs and ETA updated.`);
    }
    setEditingScheduleSailing(null);
  };

  const getLinkedHbls = (s: Sailing) => {
    const byId = hbls.filter(h => s.hblIds.includes(h.id) || s.hblIds.includes(h.hblNumber));
    if (byId.length > 0) return byId;
    return hbls.filter(
      h =>
        h.oceanVessel.toUpperCase() === s.vesselName.toUpperCase() &&
        h.voyageNo.toUpperCase() === s.voyageNo.toUpperCase()
    );
  };

  const handleGenerateSailingPack = (sailing: Sailing) => {
    const linked = getLinkedHbls(sailing);
    const val = validateTdrExport(sailing, linked, { requireVgm: true, requireCustomsClearance: true });
    if (!val.isValid) {
      showToast('error', 'Sailing Pack Readiness Failed', val.errors[0]);
      return;
    }

    const zipBlob = buildSailingPackZip(sailing, linked, firmDetails.legalName);
    const fname = `SAILING_PACK_${sailing.vesselName.replace(/\s+/g, '_')}_${sailing.voyageNo}.zip`;
    triggerFileDownload(zipBlob, fname);

    // SH1: Exporting Pre-Alert / Sailing Pack ZIP is strictly read-only — never regresses or mutates sailing status
    addAuditLog('Generated Sailing Pack', 'Sailing Hub', sailing.id, `Read-only export of TDR + Cargo Manifest + EGM + Pre-Alert ZIP (${linked.length} B/Ls)`);
    showToast('success', 'Sailing Pack Downloaded (.zip)', `Generated EGM + TDR + Cargo Manifest + Pre-Alert Pack for ${sailing.vesselName} / ${sailing.voyageNo}`);
  };

  const handleCreateSailing = (e: React.FormEvent) => {
    e.preventDefault();
    const sysDate = getSystemDate();
    const newSailing: Sailing = {
      id: `SAIL-${vesselName.slice(0, 3).toUpperCase()}-${voyageNo.toUpperCase()}`,
      vesselName: vesselName.toUpperCase(),
      voyageNo: voyageNo.toUpperCase(),
      carrierName: slotOperatorName,
      slotOperatorName: slotOperatorName.toUpperCase(),
      polCode: polCode.toUpperCase(),
      polName: polCode === 'INMUN' ? 'MUNDRA, INDIA' : polCode,
      podCode: podCode.toUpperCase(),
      podName: podCode === 'AEJEA' ? 'JEBEL ALI, UAE' : podCode === 'AEKLF' ? 'KHOR FAKKAN, UAE' : podCode,
      etd: addDaysFormatted(sysDate, 2),
      eta: addDaysFormatted(sysDate, 10),
      docCutoff: addDaysFormatted(sysDate, 0),
      vgmCutoff: addDaysFormatted(sysDate, 1),
      cyCutoff: addDaysFormatted(sysDate, 1),
      customsCutoff: addDaysFormatted(sysDate, 1),
      status: 'OPEN',
      hblIds: selectedHblIds
    };
    addSailing(newSailing);
    setSelectedSailingId(newSailing.id);
    setShowCreateModal(false);
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-[#F4EFE6] flex items-center gap-2">
              <Ship className="w-6 h-6 text-[#E88B2A]" />
              The Sailing Hub — One Object, Four Outputs
            </h1>
            <span className="px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-400 font-mono text-[10px] font-bold border border-emerald-800">
              EGM + TDR + MANIFEST + PRE-ALERT
            </span>
          </div>
          <p className="text-xs text-[#A8A299] mt-0.5">
            Single vessel-voyage source generating ICEGATE EGM, TDR Onboard List, Slot Cargo Manifest, and Agent Pre-Alert Pack in one click.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={carrierFilter}
            onChange={e => setCarrierFilter(e.target.value)}
            className="bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6]"
          >
            <option value="ALL">All Carrier Schedules ({sailings.length})</option>
            {carrierList.map(c => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>

          <button
            onClick={() => setShowCreateModal(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] transition-all shadow-md"
          >
            <Plus className="w-4 h-4 stroke-[3]" />
            New Vessel Sailing
          </button>
        </div>
      </div>

      {/* Sailings Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {filteredSailings.map(s => {
          const linked = getLinkedHbls(s);
          const { rows, totalTeu, totalGrossKg } = buildTdrRows(s, linked);
          const val = validateTdrExport(s, linked, { requireVgm: true, requireCustomsClearance: true });
          const isSelected = activeSailing?.id === s.id;

          return (
            <div
              key={s.id}
              onClick={() => setSelectedSailingId(s.id)}
              className={`bg-[#0F1D33] border rounded-2xl p-4 space-y-3 cursor-pointer transition-all ${
                isSelected ? 'border-[#E88B2A] ring-1 ring-[#E88B2A]/40' : 'border-[#26395A] hover:border-[#3A5785]'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-base font-black text-[#F4EFE6]">
                      {s.vesselName} / {s.voyageNo}
                    </span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                      s.status === 'MANIFESTED'
                        ? 'bg-emerald-950 text-emerald-300 border-emerald-800'
                        : s.status === 'SAILED'
                        ? 'bg-sky-950 text-sky-300 border-sky-800'
                        : 'bg-amber-950 text-amber-300 border-amber-800'
                    }`}>
                      {s.status}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#A8A299] mt-0.5 break-words">
                    Slot Operator: <strong className="text-[#E88B2A]">{s.slotOperatorName}</strong> • {s.polName} &rarr; {s.podName}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={e => { e.stopPropagation(); handleGenerateSailingPack(s); }}
                  className="flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-bold text-[11px] shadow-md max-w-full"
                >
                  <PackageCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>Generate Sailing Pack (.zip)</span>
                </button>
              </div>

              {/* Cutoffs & ETA Tracking */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 p-2.5 bg-[#16263F] rounded-xl border border-[#26395A] font-mono text-[10px]">
                <div><span className="text-[#A8A299] font-sans block">DOC Cutoff</span><strong className="text-[#F4EFE6]">{s.docCutoff}</strong></div>
                <div><span className="text-[#A8A299] font-sans block">VGM Cutoff</span><strong className="text-[#F4EFE6]">{s.vgmCutoff}</strong></div>
                <div><span className="text-[#A8A299] font-sans block">CY Gate-In</span><strong className="text-[#F4EFE6]">{s.cyCutoff}</strong></div>
                <div><span className="text-[#A8A299] font-sans block">ETD / ATD</span><strong className="text-emerald-400">{s.atd || s.etd}</strong></div>
                <div className="flex items-center justify-between gap-1">
                  <div>
                    <span className="text-[#A8A299] font-sans block">POD ETA</span>
                    <strong className="text-sky-400">{s.eta}</strong>
                  </div>
                  <button
                    type="button"
                    onClick={e => { e.stopPropagation(); openScheduleEditor(s); }}
                    className="px-1.5 py-0.5 rounded bg-[#0F1D33] hover:bg-[#1D3251] border border-[#26395A] text-[9px] font-sans font-bold text-[#E88B2A]"
                    title="Manage cutoffs & ETA tracking"
                  >
                    Edit
                  </button>
                </div>
              </div>

              {/* Aggregated Stats */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                <div className="flex items-center gap-3">
                  <span className="text-[#F4EFE6]"><strong>{linked.length}</strong> HBLs</span>
                  <span className="text-[#E88B2A]"><strong>{rows.length}</strong> Containers ({totalTeu} TEU)</span>
                  <span className="text-sky-400"><strong>{totalGrossKg.toLocaleString()}</strong> KG</span>
                </div>
                {val.isValid ? (
                  <span className="text-emerald-400 font-sans flex items-center gap-1 text-[10px] font-bold">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Ready for All 4 Outputs
                  </span>
                ) : (
                  <span className="text-amber-400 font-sans flex items-center gap-1 text-[10px] font-bold">
                    <AlertTriangle className="w-3.5 h-3.5" /> {val.errors.length} Check(s)
                  </span>
                )}
              </div>

              {/* 4 Output Action Strip */}
              <div className="pt-2 border-t border-[#1C2D4A] grid grid-cols-2 sm:grid-cols-4 gap-2">
                <button
                  type="button"
                  onClick={e => { e.stopPropagation(); setSelectedSailingId(s.id); setActiveView('export_manifest'); }}
                  className="px-2.5 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] text-[#F4EFE6] font-semibold flex items-center justify-between text-[11px]"
                >
                  <span>1. EGM</span><ArrowRight className="w-3 h-3 text-[#E88B2A]" />
                </button>
                <button
                  type="button"
                  onClick={e => { e.stopPropagation(); setSelectedSailingId(s.id); setActiveView('tdr'); }}
                  className="px-2.5 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] text-[#E88B2A] font-bold flex items-center justify-between text-[11px]"
                >
                  <span>2. TDR List</span><ArrowRight className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={e => { e.stopPropagation(); setSelectedSailingId(s.id); setActiveView('cargo_manifest'); }}
                  className="px-2.5 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] text-sky-400 font-bold flex items-center justify-between text-[11px]"
                >
                  <span>3. Manifest</span><ArrowRight className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={e => { e.stopPropagation(); handleGenerateSailingPack(s); }}
                  className="px-2.5 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] text-emerald-400 font-bold flex items-center justify-between text-[11px]"
                >
                  <span>4. Pre-Alert</span><Download className="w-3 h-3" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Linked HBL Preview for Selected Sailing */}
      {activeSailing && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-[#1C2D4A] pb-2">
            <span className="font-bold text-sm text-[#F4EFE6]">
              Manifested B/Ls on {activeSailing.vesselName} — {activeSailing.voyageNo}
            </span>
            <span className="text-[11px] font-mono text-[#A8A299]">
              Destination Agent: {activeSailing.destinationAgentName || 'Appointed Overseas Agent'}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#16263F] text-[#A8A299] uppercase text-[10px]">
                <tr>
                  <th className="p-2.5">B/L Number</th>
                  <th className="p-2.5">Shipper</th>
                  <th className="p-2.5">Containers</th>
                  <th className="p-2.5">POL &rarr; POD &rarr; FPOD</th>
                  <th className="p-2.5 text-right">Gross Weight</th>
                  <th className="p-2.5">Free Days</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C2D4A] font-mono">
                {getLinkedHbls(activeSailing).map(h => (
                  <tr key={h.id} className="hover:bg-[#16263F]/40">
                    <td className="p-2.5 font-bold text-[#E88B2A]">{h.hblNumber}</td>
                    <td className="p-2.5 font-sans text-[#F4EFE6]">{h.shipperName}</td>
                    <td className="p-2.5 text-sky-400">
                      {h.containers?.map(c => c.containerNumber).join(', ') || '1 Container'}
                    </td>
                    <td className="p-2.5 font-sans text-[#A8A299]">
                      {h.portOfLoading} &rarr; {h.portOfDischarge} &rarr; <strong className="text-emerald-400">{h.fpodName || h.placeOfDelivery}</strong>
                    </td>
                    <td className="p-2.5 text-right text-[#F4EFE6]">{h.grossWeightKg.toLocaleString()} KG</td>
                    <td className="p-2.5 font-sans text-emerald-400">{h.freeDaysText || `${h.freeDaysQty || 14} DAYS FREE`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Cutoff Management & ETA Tracking Modal */}
      {editingScheduleSailing && (
        <Modal
          isOpen={true}
          onClose={() => setEditingScheduleSailing(null)}
          title={`Manage Cutoffs & ETA — ${editingScheduleSailing.vesselName} / ${editingScheduleSailing.voyageNo}`}
          subtitle={`${editingScheduleSailing.slotOperatorName} • ${editingScheduleSailing.polName} → ${editingScheduleSailing.podName}`}
          maxWidth="md"
        >
          <form onSubmit={handleSaveScheduleCutoffs} className="space-y-3 text-xs">
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">DOC Cutoff</label>
                <input type="text" value={editDocCutoff} onChange={e => setEditDocCutoff(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 font-mono text-[#F4EFE6]" />
              </div>
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">VGM Cutoff</label>
                <input type="text" value={editVgmCutoff} onChange={e => setEditVgmCutoff(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 font-mono text-[#F4EFE6]" />
              </div>
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">CY Gate-In Cutoff</label>
                <input type="text" value={editCyCutoff} onChange={e => setEditCyCutoff(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 font-mono text-[#F4EFE6]" />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">Vessel ETD</label>
                <input type="text" value={editEtd} onChange={e => setEditEtd(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 font-mono text-emerald-400" />
              </div>
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">POD ETA</label>
                <input type="text" value={editEta} onChange={e => setEditEta(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 font-mono text-sky-400" />
              </div>
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">Report Delay (Days)</label>
                <input type="number" min={0} max={45} value={delayDaysDelta} onChange={e => setDelayDaysDelta(Number(e.target.value))} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 font-mono text-amber-300" />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-[#1C2D4A]">
              <button type="button" onClick={() => setEditingScheduleSailing(null)} className="px-3.5 py-1.5 rounded-lg bg-[#16263F] text-[#A8A299]">
                Cancel
              </button>
              <button type="submit" className="px-4 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold">
                Save Schedule &amp; Cutoffs
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* New Sailing Modal */}
      <Modal
        isOpen={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        title="Register New Vessel Sailing"
        subtitle="Create a sailing schedule and link House B/Ls for unified EGM, TDR, Manifest & Pre-Alert generation"
        maxWidth="2xl"
      >
        <form onSubmit={handleCreateSailing} className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Vessel Name *</label>
              <input type="text" required value={vesselName} onChange={e => setVesselName(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] uppercase" />
            </div>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Voyage No *</label>
              <input type="text" required value={voyageNo} onChange={e => setVoyageNo(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 font-mono text-[#F4EFE6] uppercase" />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Slot Operator</label>
              <select value={slotOperatorName} onChange={e => setSlotOperatorName(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]">
                {slotOperators.map(so => <option key={so.id} value={so.name.toUpperCase()}>{so.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">POL LOCODE</label>
              <input type="text" value={polCode} onChange={e => setPolCode(e.target.value.toUpperCase())} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 font-mono text-[#F4EFE6]" maxLength={5} />
            </div>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">POD LOCODE</label>
              <input type="text" value={podCode} onChange={e => setPodCode(e.target.value.toUpperCase())} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 font-mono text-[#F4EFE6]" maxLength={5} />
            </div>
          </div>
          <div>
            <label className="block text-[#A8A299] font-semibold mb-1">Link HBLs to Sailing</label>
            <div className="max-h-40 overflow-y-auto p-2 bg-[#16263F] border border-[#26395A] rounded-lg space-y-1">
              {hbls.slice(0, 12).map(h => (
                <label key={h.id} className="flex items-center gap-2 cursor-pointer text-[#F4EFE6]">
                  <input
                    type="checkbox"
                    checked={selectedHblIds.includes(h.id)}
                    onChange={e => setSelectedHblIds(prev => e.target.checked ? [...prev, h.id] : prev.filter(id => id !== h.id))}
                  />
                  <span className="font-mono text-[#E88B2A]">{h.hblNumber}</span>
                  <span className="text-[#A8A299] truncate">— {h.shipperName}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="flex justify-end">
            <button type="submit" className="px-4 py-2 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold">Create Sailing</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
