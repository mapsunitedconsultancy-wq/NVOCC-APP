import React, { useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { buildTdrRows, buildTdrXlsxSpec, validateTdrExport } from '../../utils/sailingGenerators';
import { getVoyageLinkedHbls } from '../../lib/voyageReadiness';
import { downloadXlsx } from '../../utils/xlsxExporter';
import { validateContainerNo } from '../../lib/iso6346';
import { isEmail, tdrAgentRecipient, tdrContainerText, tdrDateText, tdrVoyages } from '../../lib/tdrView';
import {
  FileSpreadsheet,
  Download,
  Send,
  AlertTriangle,
  CheckCircle2,
  Ship,
  Mail
} from 'lucide-react';

export const TdrPage: React.FC = () => {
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
    sendMessage,
    addAuditLog,
    showToast
  } = useApp();

  // Every voyage that has jobs is listed, not only the saved sailings
  const voyages = tdrVoyages(sailings, shipments, hbls);
  const activeSailing = voyages.find(s => s.id === selectedSailingId) || voyages[0];
  const recipient = tdrAgentRecipient(activeSailing, shipments, parties);
  const [agentEmail, setAgentEmail] = useState(recipient.email);

  // The address comes from the jobs' overseas agent; it is never a prefilled outside address
  useEffect(() => {
    setAgentEmail(recipient.email);
  }, [activeSailing?.id, recipient.email]);

  const linkedHbls = activeSailing
    ? getVoyageLinkedHbls(activeSailing, { hbls, mbls, shipments })
    : [];

  const { rows, totalTeu, totalGrossKg } = activeSailing
    ? buildTdrRows(activeSailing, linkedHbls, { sanitizeForAgent: true, dgItems: dgShipments, mbls })
    : { rows: [], totalTeu: 0, totalGrossKg: 0 };

  const validation = activeSailing
    ? validateTdrExport(activeSailing, linkedHbls, {
        requireVgm: true,
        requireCustomsClearance: true,
        requireSeal: true,
        requireCleanGoods: true,
        state: { mbls, shipments, vgmDeclarations, dgShipments, chaJobs, approvalRequests },
      })
    : { isValid: false, errors: ['No active sailing selected.'] };

  const handleExportXlsx = () => {
    if (!activeSailing || !validation.isValid) {
      showToast('error', 'TDR Export Blocked', 'Fix all validation offenders before exporting TDR.');
      return;
    }
    const spec = buildTdrXlsxSpec(activeSailing, linkedHbls, firmDetails.legalName, { sanitizeForAgent: true, dgItems: dgShipments, mbls });
    const filename = `TDR - ${activeSailing.vesselName} - ${activeSailing.voyageNo}.xlsx`;
    downloadXlsx(spec, filename);
    addAuditLog('Exported TDR (.xlsx)', 'TDR Onboard List', activeSailing.id, `Exported ONBOARD LIST (${rows.length} containers, ${totalTeu} TEU)`);
    showToast('success', 'TDR Exported (.xlsx)', `Sheet "ONBOARD LIST" downloaded as ${filename}`);
  };

  const handleSendToAgent = () => {
    if (!activeSailing || !validation.isValid) {
      showToast('error', 'Cannot Dispatch TDR', 'Fix validation checks before dispatching TDR to destination agent.');
      return;
    }
    if (!isEmail(agentEmail)) {
      showToast('error', 'Agent e-mail needed', 'Add an e-mail address to the overseas agent in the Party Master, or type one in the box above the list.');
      return;
    }
    handleExportXlsx();
    sendMessage({
      partyName: recipient.name || activeSailing.destinationAgentName || 'Destination Agent',
      recipient: agentEmail,
      channel: 'Email',
      direction: 'Outbound',
      // The app does not send e-mail itself; the file is downloaded and the message is only logged
      status: 'Not sent',
      subject: `TDR / ONBOARD LIST — ${activeSailing.vesselName} V.${activeSailing.voyageNo} (${rows.length} Boxes / ${totalTeu} TEU)`,
      body: `Dear Import Desk,\n\nPlease find attached the Terminal Departure Report (ONBOARD LIST .xlsx) for ${activeSailing.vesselName} - ${activeSailing.voyageNo} sailed from ${activeSailing.polName}.\nTotal Containers: ${rows.length} (${totalTeu} TEU), Total Gross Wt: ${totalGrossKg.toLocaleString()} KG.\n\nRegards,\n${firmDetails.legalName}`,
      attachments: [`TDR - ${activeSailing.vesselName} - ${activeSailing.voyageNo}.xlsx`]
    });
    addAuditLog('Prepared TDR for Destination Agent', 'TDR Onboard List', activeSailing.id, `ONBOARD LIST prepared for ${agentEmail} (downloaded and logged; not e-mailed by the app)`);
    showToast('info', 'TDR downloaded and logged', `Attach the downloaded .xlsx and send it to ${agentEmail} from your own mail. The app does not send e-mail.`);
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-[#F4EFE6] flex items-center gap-2">
              <FileSpreadsheet className="w-6 h-6 text-[#E88B2A]" />
              TDR / Onboard List Generator (Standard Carrier Spec)
            </h1>
            <span className="px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-400 font-mono text-[10px] font-bold border border-emerald-800">
              SHEET: ONBOARD LIST
            </span>
          </div>
          <p className="text-xs text-[#A8A299] mt-0.5">
            One row per container sorted by B/L No &rarr; Container No, merged header rows, wrap-text Column K &amp; destination free-day terms.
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
              <option key={s.id} value={s.id}>{s.vesselName} - {s.voyageNo}{s.polCode ? ` (${s.polCode})` : ''}</option>
            ))}
          </select>

          <button
            type="button"
            disabled={!validation.isValid}
            onClick={handleExportXlsx}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] disabled:opacity-40 shadow-md"
          >
            <Download className="w-4 h-4" /> Export TDR (.xlsx)
          </button>

          <button
            type="button"
            disabled={!validation.isValid || !isEmail(agentEmail)}
            title={!isEmail(agentEmail) ? 'No e-mail on the overseas agent for this voyage' : undefined}
            onClick={handleSendToAgent}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-slate-950 disabled:opacity-40 shadow-md"
          >
            <Send className="w-3.5 h-3.5" /> Send to Agent
          </button>
        </div>
      </div>

      {/* Pre-Export Validation Box (Part D-3) */}
      {!validation.isValid ? (
        <div className="p-3.5 rounded-xl bg-rose-950/60 border border-rose-700 text-rose-200 space-y-1">
          <div className="font-bold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400" />
            <span>TDR Export Blocked — {validation.errors.length} Pre-Export Validation Offender(s):</span>
          </div>
          <ul className="list-disc pl-5 text-[11px] font-mono">
            {validation.errors.map((err, i) => <li key={i}>{err}</li>)}
          </ul>
        </div>
      ) : (
        <div className="p-2.5 rounded-xl bg-emerald-950/40 border border-emerald-800/70 text-emerald-300 flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            All {rows.length} Container Rows Validated (ISO 6346 OK, FPOD Present, Gross Weights &amp; Free Days Confirmed)
          </span>
          <div className="flex items-center gap-2 font-mono text-[11px]">
            <Mail className="w-3.5 h-3.5 text-[#A8A299]" />
            <input
              type="email"
              value={agentEmail}
              placeholder="Overseas agent e-mail"
              onChange={e => setAgentEmail(e.target.value)}
              className="bg-[#0F1D33] border border-[#26395A] rounded px-2 py-1 text-[#F4EFE6] w-60"
            />
          </div>
        </div>
      )}

      {/* Exact 3 Header Rows + ONBOARD LIST Preview */}
      {activeSailing && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden shadow-sm">
          {/* Rows 1..3 Merged Header Block */}
          <div className="p-3.5 bg-[#16263F] border-b border-[#26395A] font-mono text-xs space-y-1">
            <div className="grid grid-cols-12">
              <span className="col-span-2 font-bold text-[#A8A299]">A1 AGENT:</span>
              <span className="col-span-10 font-bold text-[#F4EFE6]">{firmDetails.legalName.toUpperCase()}</span>
            </div>
            <div className="grid grid-cols-12">
              <span className="col-span-2 font-bold text-[#A8A299]">A2 VSL/VOY :</span>
              <span className="col-span-10 font-bold text-[#E88B2A]">{activeSailing.vesselName} -{activeSailing.voyageNo}</span>
            </div>
            <div className="grid grid-cols-12">
              {(() => {
                // Round 11c fix 2 (Part 1.14): the header reads "SAILED" only when the voyage really did; before that it says SCHEDULED.
                const hasRealSail = Boolean(activeSailing.atd);
                const label = hasRealSail ? 'A3 SAILED' : 'A3 SCHEDULED';
                const value = tdrDateText(activeSailing.atd || activeSailing.etd) || 'Not set';
                return (
                  <>
                    <span className="col-span-2 font-bold text-[#A8A299]">{label}</span>
                    <span className={`col-span-10 font-bold ${hasRealSail ? 'text-emerald-400' : 'text-amber-300'}`}>{value}</span>
                  </>
                );
              })()}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11px] min-w-[1150px]">
              <thead className="bg-[#0B1526] text-[#A8A299] border-b border-[#26395A] font-mono uppercase text-[10px]">
                <tr>
                  <th className="p-2.5">SR NO</th>
                  <th className="p-2.5">B/L No</th>
                  <th className="p-2.5">CNTR NBR</th>
                  <th className="p-2.5">SIZE</th>
                  <th className="p-2.5">DC</th>
                  <th className="p-2.5 text-right">GR.WT</th>
                  <th className="p-2.5">COMM-GEN/HAZ</th>
                  <th className="p-2.5">POL</th>
                  <th className="p-2.5">POD</th>
                  <th className="p-2.5">FPOD</th>
                  <th className="p-2.5">SHIPPER/ CUSTOMER</th>
                  <th className="p-2.5">FREE DAYS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C2D4A] font-mono">
                {rows.map(r => (
                  <tr key={`${r.blNumber}-${r.containerNo}`} className="hover:bg-[#16263F]/50 align-top">
                    <td className="p-2.5 font-bold text-[#A8A299]">{r.srNo}</td>
                    <td className="p-2.5 font-bold text-[#E88B2A]">{r.blNumber}</td>
                    <td className="p-2.5 font-bold text-[#F4EFE6]">
                      {tdrContainerText(r.containerNo)}
                      {(() => {
                        const iso = validateContainerNo(r.containerNo);
                        if (iso.valid) return null;
                        return (
                          <span className="block mt-0.5 px-1.5 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-700 text-[9px] font-sans w-fit">
                            INVALID ISO: {iso.message}
                          </span>
                        );
                      })()}
                    </td>
                    <td className="p-2.5 text-sky-400 font-bold">{r.sizeShorthand}</td>
                    <td className="p-2.5 text-[#A8A299]">{r.dc}</td>
                    <td className="p-2.5 text-right font-bold text-[#F4EFE6]">{r.grossWeightKg}</td>
                    <td className="p-2.5">{r.commClass}</td>
                    <td className="p-2.5 font-sans text-[#A8A299]">{r.polName}</td>
                    <td className="p-2.5 font-sans text-[#F4EFE6]">{r.podName}</td>
                    <td className="p-2.5 font-sans text-emerald-400 font-semibold">{r.fpodName}</td>
                    <td className="p-2.5 font-sans text-[#F4EFE6] whitespace-pre-line max-w-[260px] leading-snug">
                      {r.shipperCustomerBlock}
                    </td>
                    <td className="p-2.5 font-sans text-amber-300 font-semibold">{r.freeDaysText}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-[#16263F] border-t-2 border-[#26395A] font-mono font-bold text-xs">
                <tr>
                  <td className="p-3 text-[#E88B2A]">TOTAL</td>
                  <td className="p-3 text-[#F4EFE6]">{rows.length} CONTAINERS</td>
                  <td className="p-3 text-sky-400">{totalTeu} TEU</td>
                  <td colSpan={2}></td>
                  <td className="p-3 text-right text-emerald-400">{totalGrossKg.toLocaleString()} KG</td>
                  <td colSpan={6} className={`p-3 text-right text-[10px] font-sans font-bold ${validation.isValid ? 'text-emerald-400' : 'text-rose-300'}`}>
                    {validation.isValid
                      ? 'Ready for destination agent'
                      : `Blocked: ${validation.errors.length} problem${validation.errors.length === 1 ? '' : 's'}`}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
