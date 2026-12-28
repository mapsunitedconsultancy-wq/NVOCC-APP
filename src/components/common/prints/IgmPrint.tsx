import React from 'react';
import type { IgmPrintModel } from '../../../lib/manifestPrintModels';
import { DocBanner, DocBoxHeader, DocCard, DocFooter, DocHeaderBand, DocStrip, DocWatermark, fmtKg } from './ManifestParts';
import { cleanPackagesText } from '../../../lib/packageKind';

/** Import General Manifest, laid out like MAPS-ICEGATE-IGM-FORMAT. */
export const IgmPrint: React.FC<{
  m: IgmPrintModel;
  arrivalNoticesSent: number;
  firm: { registeredAddress?: string; iec?: string; companyName: string; customsBrokerLicence?: string };
}> = ({ m, arrivalNoticesSent, firm }) => {
  const cell = 'p-1.5 align-top';
  const received = m.filing.state === 'line-igm-received';

  return (
    <div data-doc="igm" className="relative font-sans text-[9.5px] bg-white text-zinc-950">
      {m.showDraft && <DocWatermark text="DRAFT — CHECK BEFORE FILING" />}

      <DocHeaderBand
        header={m.header}
        kicker="NVOCC MANIFEST DATA PACK"
        title="IMPORT GENERAL MANIFEST"
        regLine="Reference copy · SCMTR: SAM filed on ICEGATE 2.0 · IMO FAL 2"
      />
      <DocStrip
        items={[
          { label: 'COMPLIANCE', value: 'PRIOR TO VESSEL ARRIVAL' },
          { label: 'IGM NO', value: m.igmNumber, mono: true },
          { label: received ? 'LINE IGM DATE' : 'STATUS', value: received ? (m.filedAt || '—') : m.filing.label.toUpperCase() },
        ]}
      />

      {/* Status banner: a typed Line IGM number says "Line IGM no. received", never "filed" */}
      <DocBanner
        tone={received ? 'green' : 'amber'}
        title={<span data-doc="igm-banner">{m.filing.banner}</span>}
        detail={<>Vessel ETA {m.podName || m.polName}: <strong>{m.eta || '—'}</strong></>}
        badge={received ? 'LINE IGM NO. RECEIVED' : 'NOT FILED'}
      />

      {/* BOX 1-4 */}
      <div className="relative z-20 mx-6 mt-3 grid grid-cols-4 gap-2 text-[9.5px]">
        <DocCard caption="BOX 1 · Carrier · Line Operator">
          <div className="font-bold">{m.carrierName || '—'}</div>
          {m.carrierAgent && <div className="text-[8.5px] text-zinc-700">Agent: {m.carrierAgent}</div>}
        </DocCard>
        <DocCard caption="BOX 2 · Vessel & IMO No.">
          <div className="font-bold">{m.vesselName || '—'}</div>
          <div className="text-[8.5px] font-mono">IMO {m.imoNumber || '—'}</div>
          <div className="text-[8.5px]">Flag: {m.flag || '—'}</div>
        </DocCard>
        <DocCard caption="BOX 3 · Voyage · Rotation">
          <div className="font-bold font-mono doc-amber-ink text-[13px]">{m.voyageNumber || '—'}</div>
          {m.rotationNo && <div className="text-[8.5px] font-mono text-zinc-700">Rotation: {m.rotationNo}</div>}
        </DocCard>
        <DocCard caption="BOX 4 · ETA">
          <div className="font-bold">{m.eta || '—'}</div>
          <div className="text-[8.5px] text-zinc-700">Berth: {m.berth || '—'}</div>
        </DocCard>
      </div>

      {/* BOX 5-7 */}
      <div className="relative z-20 mx-6 mt-2 grid grid-cols-3 gap-2 text-[9.5px]">
        <DocCard caption="BOX 5 · Port of Loading (last foreign)">
          {m.polMissing ? (
            <div data-doc="igm-pol-missing" className="font-bold text-red-600">Port of loading missing</div>
          ) : (
            <div className="font-bold">{m.polName || '—'}</div>
          )}
          {m.polCode && <div className="text-[8.5px] font-mono doc-amber-ink">{m.polCode}</div>}
        </DocCard>
        <DocCard caption="BOX 6 · Port of Discharge · this call">
          <div className="font-bold">{m.podName || '—'}</div>
          {m.podCode && <div className="text-[8.5px] font-mono doc-amber-ink">{m.podCode}</div>}
        </DocCard>
        <DocCard caption="BOX 7 · Overseas agent (pre-alert sender)">
          <div className="font-bold">{m.overseasAgent || '—'}</div>
          {m.overseasAgentAddress && <div className="text-[8.5px] text-zinc-700">{m.overseasAgentAddress}</div>}
          {m.overseasAgentContact && <div className="text-[8.5px] font-mono text-zinc-700">{m.overseasAgentContact}</div>}
        </DocCard>
      </div>

      {/* Summary tiles */}
      <div data-doc="igm-tiles" className="relative z-20 mx-6 mt-3 grid grid-cols-5 border border-zinc-300 rounded overflow-hidden text-center">
        {[
          { label: 'TOTAL HBLS', value: String(m.totals.hbls) },
          { label: 'CONTAINERS', value: String(m.totals.containers) },
          { label: 'TOTAL GROSS (KG)', value: fmtKg(m.totals.grossKg) },
          { label: 'LINE IGM MATCH', value: `${m.totals.matchedPct}%` },
        ].map(t => (
          <div key={t.label} className="p-2 border-r border-zinc-300">
            <div className="text-[7.5px] uppercase tracking-[0.14em] text-zinc-500">{t.label}</div>
            <div className="font-black text-[18px] font-serif leading-tight">{t.value}</div>
          </div>
        ))}
        <div className="p-2">
          <div className="text-[7.5px] uppercase tracking-[0.14em] text-zinc-500">ICEGATE STATUS</div>
          <div className={`inline-block mt-1 px-2 py-0.5 rounded text-[8.5px] font-bold ${received ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
            {m.filing.tile}
          </div>
        </div>
      </div>

      {/* BOX 8: IGM lines */}
      <div className="relative z-20 mx-6 mt-3 border border-zinc-300 rounded overflow-hidden">
        <DocBoxHeader label="BOX 8 · IMPORT MANIFEST — LINE-BY-LINE CONSIGNMENTS (ICEGATE IGM 1.6)" no={8} />
        <table className="w-full text-[8.5px]" data-doc="igm-table">
          <thead className="doc-navy-2 text-[7.5px] uppercase tracking-wider">
            <tr>
              <th className="p-1.5 text-left">SR</th>
              <th className="p-1.5 text-left">Line IGM</th>
              <th className="p-1.5 text-left">Item / Sub</th>
              <th className="p-1.5 text-left">MBL / HBL</th>
              <th className="p-1.5 text-left">Shipper · Consignee + IEC</th>
              <th className="p-1.5 text-left">Container · Seal</th>
              <th className="p-1.5 text-right">Gross (KG)</th>
              <th className="p-1.5 text-left">Cargo · HS</th>
              <th className="p-1.5 text-left">Pkg</th>
              <th className="p-1.5 text-left">Mvmt · Nature · Type</th>
              <th className="p-1.5 text-center">IEC</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200">
            {m.lines.length === 0 ? (
              <tr>
                <td colSpan={11} className="p-3 text-center text-zinc-500">
                  No import lines yet — add HBLs from the company's own real import jobs on this sailing.
                </td>
              </tr>
            ) : m.lines.map((l, i) => (
              <tr key={l.hblNumber || i}>
                <td className={`${cell} font-mono`}>{i + 1}</td>
                <td className={`${cell} font-mono`}>{l.lineIgmNumber || '—'}</td>
                <td className={`${cell} font-mono`} data-doc="igm-item">{l.item} / {l.subLine}</td>
                <td className={`${cell} font-mono`}>
                  <div className="text-[8.5px]">M: {l.mblNumber || '—'}</div>
                  <div className="text-[9px] font-bold">H: {l.hblNumber || '—'}</div>
                </td>
                <td className={cell}>
                  <div className="font-semibold text-[9px]">{l.shipperName || '—'}</div>
                  <div className="text-[8px] text-zinc-500">Cnee: {l.consigneeName || '—'}</div>
                  <div className="text-[8px] font-mono text-zinc-600">IEC: {l.consigneeIec || '—'}</div>
                </td>
                <td className={`${cell} font-mono`}>
                  <div>{l.containerNumber || '—'}</div>
                  <div className="text-[8px] text-zinc-500">Seal {l.sealNumber || '—'}</div>
                </td>
                <td className={`${cell} text-right font-mono`}>{fmtKg(l.grossWeightKg)}</td>
                <td className={cell}>
                  <div>{l.cargoDescription || '—'}</div>
                  <div className="text-[8px] font-mono text-zinc-500">{l.hsCode || '—'}</div>
                  {l.marks && <div className="text-[8px] text-zinc-500">Marks: {l.marks}</div>}
                  {(l.finalDestination || l.cfsCode) && <div className="text-[8px] text-zinc-500">Final dest: {l.finalDestination || '—'} · CFS/ICD: {l.cfsCode || '—'}</div>}
                </td>
                <td className={cell}>{l.packagesNumber ? `${l.packagesNumber} ${l.packageKind || ''}`.trim() : (cleanPackagesText(l.packageCount) || '—')}</td>
                <td className={cell} data-doc="igm-movement">
                  <div className="font-mono font-bold">{l.cargoMovement || '—'}</div>
                  <div className="text-[8px] text-zinc-500">{l.natureOfCargo || '—'}{l.itemType ? ` · ${l.itemType}` : ''}</div>
                </td>
                <td className={`${cell} text-center`} data-doc="iec-badge">
                  {!l.iec.flagged
                    ? <span className="px-1 py-0.5 rounded bg-emerald-100 text-emerald-700 text-[8px] font-bold">OK</span>
                    : <span title={l.iec.message} className="px-1 py-0.5 rounded bg-rose-100 text-rose-700 text-[8px] font-bold">{l.iec.state === 'missing' ? 'MISSING' : 'INVALID'}</span>}
                </td>
              </tr>
            ))}
          </tbody>
          {m.lines.length > 0 && (
            <tfoot className="doc-navy text-[9px]">
              <tr>
                <td colSpan={6} className="p-1.5 font-bold uppercase font-serif">TOTAL · {m.totals.hbls} {m.totals.hbls === 1 ? 'HBL' : 'HBLs'} · {m.totals.containers} {m.totals.containers === 1 ? 'container' : 'containers'}</td>
                <td className="p-1.5 text-right font-mono font-black doc-amber">{fmtKg(m.totals.grossKg)}</td>
                <td colSpan={4} className="p-1.5 text-right">
                  {m.totals.iecFlagged > 0 ? `${m.totals.iecFlagged} IEC FLAGGED` : 'ALL IEC OK'} · {m.totals.matchedPct}% LINE MATCH
                </td>
              </tr>
            </tfoot>
          )}
        </table>
        <p className="px-2 py-1 text-[7.5px] text-zinc-500 border-t border-zinc-200" data-doc="igm-codes-note">Cargo movement LC = Local cargo, TI = Transhipment, TC = Through cargo. Codes: check with your customs broker.</p>
      </div>

      {/* BOX 9 & 10 */}
      <div className="relative z-20 mx-6 mt-3 grid grid-cols-2 gap-3 text-[9px]">
        <DocCard caption="BOX 9 · ICEGATE IGM lodgment reference">
          <div className="font-mono mt-0.5" data-doc="igm-lodgment">{m.lodgmentRef || '— NOT FILED —'}</div>
          <div className="text-[8.5px] text-zinc-600 mt-0.5">
            {m.lodgmentRef ? 'Reference entered by the filing agent.' : 'No lodgment reference has been entered yet.'}
          </div>
        </DocCard>
        <DocCard caption="BOX 10 · Arrival notices sent">
          <div className="font-mono mt-0.5">{arrivalNoticesSent} / {m.totals.lines}</div>
        </DocCard>
      </div>

      {/* BOX 11 */}
      <div className="relative z-20 mx-6 mt-3 border border-zinc-300 rounded overflow-hidden text-[9px] leading-snug text-zinc-800">
        <DocBoxHeader label="BOX 11 · CARRIER AGENT DECLARATION (SEC 30 CUSTOMS ACT 1962)" no={11} />
        <p className="p-2">
          I/We hereby declare that the particulars given above are true, complete and correct to the best of our knowledge, based on
          the pre-alert manifest received from the overseas agent and the carrier's electronic Bay Plan. IEC numbers are checked for
          format; any flagged consignment is held pending customs verification. We undertake to inform Customs
          forthwith of any variance detected on arrival survey.
        </p>
      </div>

      {/* BOX 12 & 13 */}
      <div className="relative z-20 mx-6 mt-3 mb-4 grid grid-cols-2 gap-3 text-[9px]">
        <DocCard caption="BOX 12 · For the carrier">
          <div className="font-bold mt-0.5">{m.carrierAgent || m.carrierName || '—'}</div>
          <div className="h-6 border-b border-zinc-300 mt-3" />
          <div className="text-[8.5px] mt-1">Signature & Carrier Seal</div>
        </DocCard>
        <DocCard caption={`BOX 13 · For ${firm.companyName || 'filing agent'}`}>
          <div className="font-bold mt-0.5">{firm.companyName || '—'}</div>
          {firm.registeredAddress && <div className="text-[8.5px] text-zinc-700">{firm.registeredAddress}</div>}
          <div className="text-[8.5px] font-mono text-zinc-700 mt-0.5">
            IEC: {firm.iec || '—'} · CB Licence: {firm.customsBrokerLicence || '—'}
          </div>
          <div className="h-6 border-b border-zinc-300 mt-2" />
          <div className="text-[8.5px] mt-1">Date: ____ / ____ / ________</div>
        </DocCard>
      </div>

      <DocFooter docId={m.igmNumber} middle={`ETA: ${m.eta || '—'}`} draft={m.showDraft} />
    </div>
  );
};
