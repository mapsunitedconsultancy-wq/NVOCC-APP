import { VoyageBlockers } from '../../components/common/VoyageBlockers';
import { roleDisplayName } from '../../lib/userAdmin';
import { manifestSlotOperator, overridesFor } from '../../lib/cargoManifestRecord';
import { cargoManifestVoyages } from '../../lib/tdrView';
import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { can, permissionButtonProps } from '../../utils/rbac';
import { buildCargoManifestRows, cargoBlockSectionStatus, manifestLeoText, validateCargoManifestExport } from '../../utils/sailingGenerators';
import { getVoyageLinkedHbls } from '../../lib/voyageReadiness';
import { tdrVoyagesWithContainers } from '../../lib/tdrView';
import { triggerFileDownload } from '../../utils/xlsxExporter';
import { buildCargoManifestXlsxSpec } from '../../utils/sailingGenerators';
import { downloadXlsx } from '../../utils/xlsxExporter';
import { Modal } from '../../components/common/Modal';
import jsPDF from 'jspdf';
import {
  Anchor,
  Download,
  FileSpreadsheet,
  FileText,
  AlertTriangle,
  CheckCircle2,
  Edit3,
  RotateCcw
} from 'lucide-react';

export const CargoManifestPage: React.FC = () => {
  const {
    sailings,
    selectedSailingId,
    setSelectedSailingId,
    hbls,
    mbls,
    shipments,
    vgmDeclarations,
    dgShipments,
    chaJobs,
    approvalRequests,
    parties,
    firmDetails,
    currentUser,
    addAuditLog,
    showToast,
    cargoManifests,
    saveManifestOverride
  } = useApp();

  // Round 11c fix 2 (Part 1.8): the Cargo Manifest's voyage picker uses the same list as TDR — Sailing Hub sailings
  // plus every (vessel, voyage) pair that only appears on a job or HBL. This way an older job's voyage is not missed.
  // Fix 9 D9: export voyages only (a voyage whose jobs are all import jobs is left out)
  const voyages = useMemo(() => cargoManifestVoyages(tdrVoyagesWithContainers(sailings, shipments as any, hbls as any, mbls as any), shipments as any), [sailings, shipments, hbls, mbls]);
  const activeSailing = voyages.find(s => s.id === selectedSailingId) || voyages[0];

  // Manual Cargo Description overrides keyed by `${hblNumber}::${containerNumber}`
  // Fix 9 D9: saved on the voyage's manifest record (synced), with the reason, instead of page state
  const overrides = useMemo(
    () => (activeSailing ? overridesFor(cargoManifests, activeSailing.vesselName, activeSailing.voyageNo) : {}),
    [cargoManifests, activeSailing]
  );
  const [editingRow, setEditingRow] = useState<{
    key: string;
    containerNo: string;
    hblNumber: string;
    autoBlock: string;
    draft: string;
    reason: string;
  } | null>(null);

  const isSuperAdmin = can(currentUser, 'manifest.override'); // Fix 11 G2: through can() (Super Admin by default)

  const linkedHbls = useMemo(() => {
    if (!activeSailing) return [];
    return getVoyageLinkedHbls(activeSailing, { hbls, mbls, shipments });
  }, [activeSailing, hbls, mbls, shipments]);

  const rows = useMemo(
    () => (activeSailing ? buildCargoManifestRows(activeSailing, linkedHbls, overrides, dgShipments, parties, { shipments, mbls, chaJobs }) : []),
    [activeSailing, linkedHbls, overrides, dgShipments, parties, shipments, mbls]
  );

  // Build ordered key index matching buildCargoManifestRows order so every row maps to `${hblNumber}::${containerNo}`
  const rowKeys = useMemo(() => {
    const keys: { key: string; hblNumber: string; autoBlock: string }[] = [];
    rows.forEach(r => {
      keys.push({
        key: `${r.blNumber}::${r.containerNo}`,
        hblNumber: r.blNumber,
        autoBlock: r.cargoDescriptionBlock,
      });
    });
    return keys;
  }, [rows]);

  // One B/L = one group: its details (vessel, ports, parties) are shown once, then one line per container
  const blGroups = useMemo(() => {
    const spans: number[] = [];
    rows.forEach((r, i) => {
      if (i > 0 && rows[i - 1].blNumber === r.blNumber) { spans.push(0); return; }
      let n = 1;
      while (i + n < rows.length && rows[i + n].blNumber === r.blNumber) n++;
      spans.push(n);
    });
    return spans;
  }, [rows]);

  const validation = activeSailing
    ? validateCargoManifestExport(activeSailing, linkedHbls, {
        requireVgm: true,
        requireCustomsClearance: true,
        overrides,
        state: { mbls, shipments, vgmDeclarations, dgShipments, chaJobs, approvalRequests, parties },
      })
    : { isValid: false, errors: ['No active sailing selected.'], warnings: [] as string[] };

  const handleExportXlsx = () => {
    if (!activeSailing || !validation.isValid) return;
    const spec = buildCargoManifestXlsxSpec(activeSailing, linkedHbls, overrides, dgShipments, parties, { shipments, mbls, chaJobs });
    const filename = `CARGO MANIFEST - ${activeSailing.vesselName} - ${activeSailing.voyageNo}.xlsx`;
    downloadXlsx(spec, filename);
    addAuditLog('Exported Cargo Manifest (.xlsx)', 'Cargo Manifest', activeSailing.id, `${rows.length} rows exported for ${activeSailing.vesselName}`);
    showToast('success', 'Cargo Manifest .xlsx Downloaded', filename);
  };

  const handleExportCsv = () => {
    if (!activeSailing || !validation.isValid) return;
    const headers = [
      'VSL/VOY',
      'B/L No',
      'POL',
      'POD',
      'FPOD',
      'Container No',
      'Size',
      'Seal No',
      'Packages',
      'Gross Wt (KG)',
      'HS Code',
      'Cargo Description',
      'Uses Of Product',
      'Used in which industry',
      'Shipper Name & Address',
      'Consignee Name & Address',
      'Notify Party Name & Address',
      'UN Number',
      'IMDG Class',
      'Packing Group',
      'Proper Shipping Name',
      'Shipping Bill No',
      'LEO Date'
    ];
    const esc = (val: string) => `"${String(val || '').replace(/"/g, '""')}"`;
    const lines = [
      `Slot Operator,${esc(manifestSlotOperator(activeSailing))}`,
      headers.map(esc).join(','),
      ...rows.map(r =>
        [
          r.vslVoy,
          r.blNumber,
          r.polLocode,
          r.podName,
          r.fpodName,
          r.containerNo,
          r.containerSize,
          r.sealNumber,
          r.packageCountAndType,
          String(r.grossWeightKg),
          r.hsCode,
          r.cargoDescriptionBlock,
          r.usesOfProduct,
          r.usedInIndustry,
          r.shipperBlock,
          r.consigneeBlock,
          r.notifyBlock,
          r.unNumber,
          r.imdgClass,
          r.packingGroup,
          r.properShippingName,
          r.sbNumber,
          manifestLeoText(r.leoDate)
        ]
          .map(esc)
          .join(',')
      )
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const filename = `CARGO MANIFEST - ${activeSailing.vesselName} - ${activeSailing.voyageNo}.csv`;
    triggerFileDownload(blob, filename);
    addAuditLog('Exported Cargo Manifest (.csv)', 'Cargo Manifest', activeSailing.id, `${rows.length} rows exported as CSV`);
    showToast('success', 'Cargo Manifest .csv Downloaded', filename);
  };

  const handleExportPdf = () => {
    if (!activeSailing || !validation.isValid) return;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text('CARGO MANIFEST', 148, 12, { align: 'center' });
    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'normal');
    doc.text(`Issuer: ${firmDetails.legalName}`, 12, 18);
    doc.text(`Slot Operator: ${manifestSlotOperator(activeSailing).toUpperCase()}  |  Vessel/Voyage: ${activeSailing.vesselName} - ${activeSailing.voyageNo}`, 12, 23);

    let y = 30;
    rows.forEach((r, idx) => {
      if (y > 180) {
        doc.addPage();
        y = 15;
      }
      doc.setDrawColor(180);
      doc.rect(12, y - 4, 273, 30);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.text(`#${idx + 1}  B/L: ${r.blNumber}  |  ${r.containerNo} (${r.containerSize}) Seal:${r.sealNumber}  |  ${r.packageCountAndType}  |  ${r.grossWeightKg} KG  |  HS:${r.hsCode}`, 14, y);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      const descLines = doc.splitTextToSize(r.cargoDescriptionBlock.replace(/\n/g, ' | '), 125);
      doc.text(descLines.slice(0, 4), 14, y + 5);
      const partyText = `SHIPPER: ${r.shipperBlock.replace(/\n/g, ', ')} | CONSIGNEE: ${r.consigneeBlock.replace(/\n/g, ', ')} | NOTIFY: ${r.notifyBlock.replace(/\n/g, ', ')}`;
      doc.text(doc.splitTextToSize(partyText, 130).slice(0, 5), 145, y + 5);
      const dgText = r.unNumber ? `DG: UN ${r.unNumber} | Class ${r.imdgClass}${r.packingGroup ? ` | PG ${r.packingGroup}` : ''}${r.properShippingName ? ` | ${r.properShippingName}` : ''}` : '';
      const usesText = [r.usesOfProduct && `Uses: ${r.usesOfProduct}`, r.usedInIndustry && `Industry: ${r.usedInIndustry}`].filter(Boolean).join(' | ');
      if (usesText) doc.text(usesText, 145, y + 19);
      if (dgText) doc.text(doc.splitTextToSize(dgText, 130).slice(0, 2), 145, y + 23);
      y += 33;
    });

    const filename = `CARGO MANIFEST - ${activeSailing.vesselName} - ${activeSailing.voyageNo}.pdf`;
    doc.save(filename);
    addAuditLog('Exported Cargo Manifest (.pdf)', 'Cargo Manifest', activeSailing.id, `${rows.length} rows exported as PDF`);
    showToast('success', 'Cargo Manifest .pdf Downloaded', filename);
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-[#F4EFE6] flex items-center gap-2">
              <Anchor className="w-6 h-6 text-[#E88B2A]" />
              Cargo Manifest Generator (Slot Operator Spec)
            </h1>
            <span className="px-2 py-0.5 rounded-full bg-indigo-950 text-indigo-300 font-mono text-[10px] font-bold border border-indigo-800">
              17 COLS B..R • 9-PART CARGO BLOCK
            </span>
          </div>
          <p className="text-xs text-[#A8A299] mt-0.5">
            Slot Operator manifest with LOCODE POL, 9-section Shipping Bill / Batch / HS Cargo Description block, Uses &amp; Independent Notify Party.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={activeSailing?.id || ''}
            onChange={e => setSelectedSailingId(e.target.value)}
            className="bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-1.5 text-xs font-mono font-bold text-[#F4EFE6]"
          >
            {voyages.length === 0 && <option value="">No voyages yet</option>}
            {voyages.map(s => (
              <option key={s.id} value={s.id}>{s.vesselName} - {s.voyageNo} ({s.polCode})</option>
            ))}
          </select>

          <button
            type="button"
            disabled={!validation.isValid}
            onClick={handleExportXlsx}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold disabled:opacity-40"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Download .xlsx</span>
          </button>

          <button
            type="button"
            disabled={!validation.isValid}
            onClick={handleExportCsv}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1e3252] border border-[#26395A] text-[#F4EFE6] font-semibold disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5 text-sky-400" />
            <span>CSV</span>
          </button>

          <button
            type="button"
            disabled={!validation.isValid}
            onClick={handleExportPdf}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1e3252] border border-[#26395A] text-[#F4EFE6] font-semibold disabled:opacity-40"
          >
            <FileText className="w-3.5 h-3.5 text-rose-400" />
            <span>PDF</span>
          </button>
        </div>
      </div>

      {/* Pre-Export Validation */}
      {(validation.warnings || []).length > 0 && (
        <VoyageBlockers title="Cargo Manifest warnings" errors={validation.warnings || []} hbls={linkedHbls} tone="warning" />
      )}
      {!validation.isValid ? (
        <VoyageBlockers title="Cargo Manifest Export Blocked" errors={validation.errors} hbls={linkedHbls} />
      ) : (
        <div className="bg-emerald-950/30 border border-emerald-800/70 rounded-xl p-2.5 flex items-center justify-between text-emerald-300">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" />
            <span>
              Validation passed: {rows.length} container manifest row(s) ready &bull; Slot Operator:{' '}
              <strong className="font-mono text-emerald-200">{manifestSlotOperator(activeSailing).toUpperCase()}</strong>
            </span>
          </div>
          <span className="text-[11px] font-mono text-emerald-200">
            {Object.keys(overrides).length > 0 ? `${Object.keys(overrides).length} custom cargo override(s)` : 'Auto 9-section assembly'}
          </span>
        </div>
      )}

      {/* Spreadsheet Preview Matrix */}
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden shadow-sm">
        <div className="p-3 bg-[#16263F] border-b border-[#26395A] flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-[10px] font-mono uppercase text-[#A8A299] block">SHEET PREVIEW • MERGED HEADER F2:K3</span>
            <h2 className="text-sm font-black tracking-widest text-[#F4EFE6]">CARGO MANIFEST</h2>
          </div>
          <div className="bg-[#0A1628] border border-[#26395A] rounded-lg px-3 py-1.5 font-mono text-[11px]">
            <span className="text-[#A8A299]">B5 Slot Operator:</span>{' '}
            <strong className="text-[#E88B2A]">{manifestSlotOperator(activeSailing).toUpperCase()}</strong>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-[11px] border-collapse">
            <thead className="bg-[#0A1628] text-[#A8A299] border-b border-[#1C2D4A] font-bold">
              <tr>
                <th className="p-2.5 whitespace-nowrap">VSL/VOY</th>
                <th className="p-2.5 whitespace-nowrap">B/L No</th>
                <th className="p-2.5 whitespace-nowrap">POL</th>
                <th className="p-2.5 whitespace-nowrap">POD</th>
                <th className="p-2.5 whitespace-nowrap">FPOD</th>
                <th className="p-2.5 whitespace-nowrap">Container No</th>
                <th className="p-2.5 whitespace-nowrap">Size</th>
                <th className="p-2.5 whitespace-nowrap">Seal No</th>
                <th className="p-2.5 whitespace-nowrap">Packages</th>
                <th className="p-2.5 text-right whitespace-nowrap">Wt (KG)</th>
                <th className="p-2.5 whitespace-nowrap">HS Code</th>
                <th className="p-2.5 min-w-[290px]">Cargo Description (9-Section Block)</th>
                <th className="p-2.5 whitespace-nowrap">Uses Of Product</th>
                <th className="p-2.5 whitespace-nowrap">Industry</th>
                <th className="p-2.5 min-w-[210px]">Shipper Name &amp; Address</th>
                <th className="p-2.5 min-w-[210px]">Consignee Name &amp; Address</th>
                <th className="p-2.5 min-w-[210px]">Notify Party Name &amp; Address</th>
                <th className="p-2.5 whitespace-nowrap">UN Number</th>
                <th className="p-2.5 whitespace-nowrap">IMDG Class</th>
                <th className="p-2.5 whitespace-nowrap">Packing Group</th>
                <th className="p-2.5 whitespace-nowrap">Proper Shipping Name</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1C2D4A] text-[#F4EFE6] align-top">
              {rows.map((r, idx) => {
                const meta = rowKeys[idx];
                const isOverridden = meta ? Boolean(overrides[meta.key]) : false;
                return (
                  <tr key={idx} className="hover:bg-[#16263F]/50 transition-colors" data-manifest-row={r.blNumber}>
                    {blGroups[idx] > 0 && (
                      <>
                        <td rowSpan={blGroups[idx]} className="p-2.5 font-mono whitespace-nowrap border-r border-[#1C2D4A]">{r.vslVoy}</td>
                        <td rowSpan={blGroups[idx]} className="p-2.5 font-mono font-bold text-[#F4EFE6] whitespace-nowrap border-r border-[#1C2D4A]" data-bl-group-head>{r.blNumber}</td>
                        <td rowSpan={blGroups[idx]} className="p-2.5 font-mono font-bold text-sky-400 border-r border-[#1C2D4A]">{r.polLocode}</td>
                        <td rowSpan={blGroups[idx]} className="p-2.5 font-mono border-r border-[#1C2D4A]">{r.podName}</td>
                        <td rowSpan={blGroups[idx]} className="p-2.5 font-mono text-amber-300 border-r border-[#1C2D4A]">{r.fpodName}</td>
                      </>
                    )}
                    <td className="p-2.5 font-mono font-bold text-[#E88B2A] whitespace-nowrap">{r.containerNo}</td>
                    <td className="p-2.5 font-mono whitespace-nowrap">{r.containerSize}</td>
                    <td className="p-2.5 font-mono whitespace-nowrap">{r.sealNumber}</td>
                    <td className="p-2.5 font-sans whitespace-nowrap">
                      {r.packageCountAndType || '—'}
                      {r.packageKindMissing && (
                        <span className="block text-[10px] text-amber-300 font-semibold" data-package-kind-missing>Package kind not set</span>
                      )}
                    </td>
                    <td className="p-2.5 font-mono text-right whitespace-nowrap">{r.grossWeightKg}</td>
                    <td className="p-2.5 font-mono whitespace-nowrap">{r.hsCode}</td>
                    <td className="p-2.5">
                      <div className="space-y-1.5">
                        <pre className="whitespace-pre-wrap font-mono text-[10px] leading-snug bg-[#0A1628] border border-[#26395A] rounded p-2 text-[#F4EFE6]">
                          {r.cargoDescriptionBlock}
                        </pre>
                        {(() => {
                          const h = linkedHbls.find(x => x.hblNumber === r.blNumber);
                          const c = h?.containers?.find(x => x.containerNumber === r.containerNo);
                          if (!h || !c) return null;
                          const st = cargoBlockSectionStatus(h, c, shipments.find(sh => sh.id === h.shipmentId), chaJobs);
                          return (
                            <span
                              data-sections-status
                              className={`inline-block text-[10px] font-sans font-semibold ${st.missing.length === 0 ? 'text-emerald-400' : 'text-amber-300'}`}
                            >
                              {st.present.length}/9 sections{st.missing.length > 0 ? `, missing: ${st.missing.join(', ')}` : ''}
                            </span>
                          );
                        })()}
                        {meta && (
                          <button
                            type="button"
                            {...permissionButtonProps(currentUser, 'manifest.override')}
                            onClick={() => isSuperAdmin &&
                              setEditingRow({
                                key: meta.key,
                                containerNo: r.containerNo,
                                hblNumber: meta.hblNumber,
                                autoBlock: meta.autoBlock,
                                draft: r.cargoDescriptionBlock,
                                reason: ''
                              })
                            }
                            className="inline-flex items-center gap-1 text-[10px] font-semibold text-sky-400 hover:text-sky-300 disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>
                              {isOverridden ? 'Edit Custom Override' : 'Override Block'}
                            </span>
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="p-2.5 font-mono text-[10px]">{r.usesOfProduct}</td>
                    <td className="p-2.5 font-mono text-[10px]">{r.usedInIndustry}</td>
                    {/* R18: shipper, consignee and notify are printed on every container row */}
                    <td className="p-2.5 whitespace-pre-line text-[10px] leading-snug border-l border-[#1C2D4A]">{r.shipperBlock}</td>
                    <td className="p-2.5 whitespace-pre-line text-[10px] leading-snug">{r.consigneeBlock}</td>
                    <td className="p-2.5 whitespace-pre-line text-[10px] leading-snug text-teal-200">{r.notifyBlock}</td>
                    <td className="p-2.5 font-mono whitespace-nowrap">{r.unNumber || '—'}</td>
                    <td className="p-2.5 font-mono whitespace-nowrap">{r.imdgClass || '—'}</td>
                    <td className="p-2.5 font-mono whitespace-nowrap">{r.packingGroup || '—'}</td>
                    <td className="p-2.5 text-[10px] whitespace-nowrap">{r.properShippingName || '—'}</td>
                  </tr>
                );
              })}

              {rows.length === 0 && (
                <tr>
                  <td colSpan={21} className="p-8 text-center text-[#A8A299]">
                    No container rows linked to this sailing. Link HBLs in Sailing Hub first.
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot className="bg-[#16263F] border-t-2 border-[#26395A] font-mono font-bold text-xs">
              <tr>
                <td colSpan={9} className="p-3 text-[#E88B2A]">
                  TOTAL: {rows.length} MANIFEST LINE{rows.length === 1 ? '' : 'S'}
                </td>
                <td colSpan={8} className={`p-3 text-right text-[10px] font-sans font-bold ${validation.isValid ? 'text-emerald-400' : 'text-rose-300'}`}>
                  {validation.isValid
                    ? 'Ready for destination agent'
                    : `Blocked: ${validation.errors.length} problem${validation.errors.length === 1 ? '' : 's'}`}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Override Modal */}
      <Modal
        isOpen={Boolean(editingRow)}
        onClose={() => setEditingRow(null)}
        title={`Override Cargo Description — ${editingRow?.hblNumber || ''} / ${editingRow?.containerNo || ''}`}
        maxWidth="2xl"
      >
        <div className="space-y-3 text-xs">
          <p className="text-[#A8A299]">
            {isSuperAdmin
              ? 'Super Admin override: provide an audit reason to customize the 9-section Cargo Description block for this container row.'
              : 'Cargo Description overrides alter manifested customs data and require Super Admin approval. Submit a request with reason below.'}
          </p>
          <textarea
            rows={9}
            value={editingRow?.draft || ''}
            onChange={e => editingRow && setEditingRow({ ...editingRow, draft: e.target.value })}
            className="w-full rounded-lg bg-[#0A1628] border border-[#26395A] p-3 font-mono text-[11px] text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A]"
          />
          <div>
            <label className="block text-[11px] font-bold text-[#F4EFE6] mb-1">
              Mandatory Override / Compliance Reason *
            </label>
            <input
              type="text"
              value={editingRow?.reason || ''}
              onChange={e => editingRow && setEditingRow({ ...editingRow, reason: e.target.value })}
              placeholder="e.g., Shipper amended batch date per LC amendment #2"
              className="w-full rounded-lg bg-[#0A1628] border border-[#26395A] px-3 py-2 text-xs text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A]"
            />
          </div>
          <div className="flex justify-between items-center pt-2">
            {isSuperAdmin ? (
              <button
                type="button"
                onClick={() => {
                  if (!editingRow) return;
                  if (!activeSailing) return;
                  if (!saveManifestOverride(activeSailing.vesselName, activeSailing.voyageNo, editingRow.key, null, editingRow.reason, overrides[editingRow.key] || '')) return;
                  setEditingRow(null);
                  showToast('info', 'Reset to Automated Block', `Restored auto-generated cargo description for ${editingRow.containerNo}.`);
                }}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#16263F] text-[#A8A299] hover:text-[#F4EFE6] font-semibold"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Auto Assembly</span>
              </button>
            ) : (
              <span className="text-[10px] text-amber-300 font-semibold">
                Direct override locked for role: {roleDisplayName(currentUser.role)}
              </span>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="px-3.5 py-1.5 rounded-lg bg-[#16263F] text-[#A8A299] font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!editingRow || !isSuperAdmin) return;
                  if (!activeSailing) return;
                  if (!saveManifestOverride(activeSailing.vesselName, activeSailing.voyageNo, editingRow.key, editingRow.draft, editingRow.reason, editingRow.autoBlock)) return;
                  setEditingRow(null);
                  showToast('success', 'Cargo Block Overridden', `Saved manifest text override for ${editingRow.containerNo}.`);
                }}
                className="px-4 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold"
              >
                {isSuperAdmin ? 'Save Override' : 'Submit for Super Admin Approval'}
              </button>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
};
