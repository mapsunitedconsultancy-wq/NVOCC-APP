import React from 'react';
import { egmDeclarationText, type EgmPrintModel } from '../../../lib/manifestPrintModels';
import { DocBanner, DocBoxHeader, DocCard, DocFooter, DocHeaderBand, DocStrip, DocWatermark, fmtKg } from './ManifestParts';
import { noticeDate } from '../../../lib/arrivalNoticeView';

/** Export General Manifest, laid out like MAPS-ICEGATE-EGM-FORMAT. */
export const EgmPrint: React.FC<{ m: EgmPrintModel; firm: { registeredAddress?: string; iec?: string; companyName: string } }> = ({ m, firm }) => {
  const lines = m.lines;
  const cell = 'p-1.5 align-top';
  const totalMt = (m.totals.grossKg / 1000).toFixed(1);

  return (
    <div data-doc="egm" className="relative font-sans text-[9.5px] bg-white text-zinc-950">
      {m.showDraft && <DocWatermark text="DRAFT — CHECK BEFORE FILING" />}
      {m.identityMissing.length > 0 && (
        <div className="no-print mx-6 mt-2 mb-1 rounded border border-amber-300 bg-amber-50 px-3 py-1.5 text-[10px] text-amber-900" data-html2canvas-ignore="true">
          The sailing / vessel record has no {m.identityMissing.join(', ')}. Add {m.identityMissing.length > 1 ? 'them' : 'it'} in the Sailing Hub so this EGM prints complete.
        </div>
      )}

      <DocHeaderBand
        header={m.header}
        kicker="NVOCC MANIFEST DATA PACK"
        title="EXPORT GENERAL MANIFEST"
        regLine="Reference copy · SCMTR: SDM filed on ICEGATE 2.0 · IMO FAL 1"
      />
      <DocStrip
        items={[
          { label: 'COMPLIANCE', value: 'SCMTR SDM (ICEGATE 2.0)' },
          { label: 'EGM NO', value: m.egmNumber, mono: true },
          { label: 'PAGE', value: '1 / 1' },
          { label: 'FILED', value: m.isFiled ? (m.filedAt || '—') : 'NOT FILED' },
        ]}
      />

      {/* Statutory deadline banner */}
      {m.sailedInFuture ? (
        <DocBanner tone="red" title="BLOCKED · sailed date in the future" detail="Correct the ATD before filing." badge="FUTURE DATE" />
      ) : (
        <DocBanner
          tone={m.hoursLabel.startsWith('OVERDUE') ? 'red' : 'amber'}
          title="⚠ STATUTORY DEADLINE"
          detail={<>Filing Due: <strong>{noticeDate(m.filingDeadline) || '—'}</strong> (ATD + 7 days)</>}
          badge={m.isFiled ? 'FILED' : (m.hoursLabel || '7-DAY WINDOW')}
        />
      )}

      {/* BOX 1-4 */}
      <div className="relative z-20 mx-6 mt-3 grid grid-cols-4 gap-2 text-[9.5px]">
        <DocCard caption="BOX 1 · Carrier / Line Operator">
          <div className="font-bold">{m.carrierName || '—'}</div>
        </DocCard>
        <DocCard caption="BOX 2 · Vessel & IMO No.">
          <div className="font-bold">{m.vesselName || '—'}</div>
          <div className="text-[8.5px] font-mono">IMO {m.imoNumber || '—'}</div>
          <div className="text-[8.5px]">Flag: {m.flag || '—'}</div>
        </DocCard>
        <DocCard caption="BOX 3 · Voyage No.">
          <div className="font-bold font-mono doc-amber-ink text-[13px]">{m.voyageNumber || '—'}</div>
          {m.rotationNo && <div className="text-[8.5px] font-mono text-zinc-700">Rotation: {m.rotationNo}</div>}
        </DocCard>
        <DocCard caption="BOX 4 · Sailed (ATD)">
          <div className="font-bold">{noticeDate(m.sailedDate) || '—'}</div>
          <div className="text-[8.5px] text-zinc-700">Berth: {m.berth || '—'}</div>
        </DocCard>
      </div>

      {/* BOX 5-7 */}
      <div className="relative z-20 mx-6 mt-2 grid grid-cols-3 gap-2 text-[9.5px]">
        <DocCard caption="BOX 5 · Port of Loading (POL)">
          <div className="font-bold">{m.polName || '—'}</div>
          {m.polCode && <div className="text-[8.5px] font-mono doc-amber-ink">{m.polCode}</div>}
        </DocCard>
        <DocCard caption="BOX 6 · Port of Discharge (POD)">
          <div className="font-bold">{m.podName || '—'}</div>
          {m.podCode && <div className="text-[8.5px] font-mono doc-amber-ink">{m.podCode}</div>}
        </DocCard>
        <DocCard caption="BOX 7 · Next Port / Final Destination">
          <div className="font-bold">{m.nextPort || m.podName || '—'}</div>
        </DocCard>
      </div>

      {/* Summary tiles */}
      <div data-doc="egm-tiles" className="relative z-20 mx-6 mt-3 grid grid-cols-5 border border-zinc-300 rounded overflow-hidden text-center">
        {[
          { label: 'TOTAL HBLS', value: String(m.totals.hbls) },
          { label: 'CONTAINERS', value: String(m.totals.containers) },
          { label: 'TEU', value: String(m.totals.teu) },
          { label: 'TOTAL GROSS (MT)', value: totalMt },
        ].map(t => (
          <div key={t.label} className="p-2 border-r border-zinc-300">
            <div className="text-[7.5px] uppercase tracking-[0.14em] text-zinc-500">{t.label}</div>
            <div className="font-black text-[18px] font-serif leading-tight">{t.value}</div>
          </div>
        ))}
        <div className="p-2">
          <div className="text-[7.5px] uppercase tracking-[0.14em] text-zinc-500">ICEGATE STATUS</div>
          <div className={`inline-block mt-1 px-2 py-0.5 rounded text-[8.5px] font-bold ${m.isFiled ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
            {m.isFiled ? 'FILED' : 'PENDING IEM'}
          </div>
        </div>
      </div>

      {/* BOX 8 · Line-by-line manifest */}
      <div className="relative z-20 mx-6 mt-3 border border-zinc-300 rounded overflow-hidden">
        <DocBoxHeader label="BOX 8 · EXPORT MANIFEST — LINE-BY-LINE CONSIGNMENTS (ICEGATE FORMAT FGM)" no={8} />
        <table className="w-full text-[8.5px]" data-doc="egm-table">
          <thead className="doc-navy-2 text-[7.5px] uppercase tracking-wider">
            <tr>
              <th className="p-1.5 text-left">SR</th>
              <th className="p-1.5 text-left">House B/L</th>
              <th className="p-1.5 text-left">Shipper / Consignee</th>
              <th className="p-1.5 text-left">Container · Seal</th>
              <th className="p-1.5 text-left">Size</th>
              <th className="p-1.5 text-right">Gross Wt (KG)</th>
              <th className="p-1.5 text-left">Cargo · HS Code</th>
              <th className="p-1.5 text-left">SB No · LEO Date</th>
              <th className="p-1.5 text-left">Scheme</th>
              <th className="p-1.5 text-center">DG</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200">
            {lines.length === 0 ? (
              <tr>
                <td colSpan={10} className="p-3 text-center text-zinc-500">
                  No manifest lines yet — add HBLs from the company's own real jobs on this sailing.
                </td>
              </tr>
            ) : lines.map((l, i) => {
              const ctrs: Array<any> = Array.isArray(l.containers) && l.containers.length > 0
                ? l.containers
                : [{ containerNumber: l.containerNumber, sealNumber: l.sealNumber, sizeType: l.sizeType }];
              return (
                <tr key={l.hblNumber || i}>
                  <td className={`${cell} font-mono`}>{i + 1}</td>
                  <td className={`${cell} font-mono font-bold doc-amber-ink`}>{l.hblNumber || '—'}</td>
                  <td className={cell}>
                    <div className="font-semibold">{l.shipperName || '—'}</div>
                    <div className="text-[8px] text-zinc-500">Cnee: {l.consigneeName || '—'}</div>
                  </td>
                  <td className={`${cell} font-mono`}>
                    {ctrs.map((c, ci) => (
                      <div key={ci}>
                        <div>{c.containerNumber || '—'}</div>
                        <div className="text-[8px] text-zinc-500">Seal {c.sealNumber || '—'}</div>
                      </div>
                    ))}
                  </td>
                  <td className={`${cell} font-mono`}>
                    {ctrs.map((c, ci) => <div key={ci}>{c.sizeType || '—'}</div>)}
                  </td>
                  <td className={`${cell} text-right font-mono`}>{fmtKg(Number(l.grossWeightKg) || 0)}</td>
                  <td className={cell}>
                    <div>{l.cargoDescription || '—'}</div>
                    <div className="text-[8px] font-mono text-zinc-500">{l.hsCode || '—'}</div>
                  </td>
                  <td className={cell}>
                    <div className="font-mono">{l.sbNumber || '—'}</div>
                    {l.leoDate
                      ? <div className="text-[8px] text-emerald-700 font-bold">LEO {noticeDate(l.leoDate)}</div>
                      : <div className="text-[8px] text-rose-700 font-bold">LEO pending</div>}
                  </td>
                  <td className={`${cell} font-mono`}>{l.scheme || '—'}</td>
                  <td className={`${cell} text-center`}>
                    {l.isDg
                      ? <span className="px-1 py-0.5 rounded bg-rose-100 text-rose-700 text-[8px] font-bold">DG</span>
                      : <span className="text-[8px] text-zinc-400">—</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
          {lines.length > 0 && (
            <tfoot className="doc-navy text-[9px]">
              <tr>
                <td colSpan={5} className="p-1.5 font-bold uppercase font-serif">TOTAL · {m.totals.hbls} consignments · {m.totals.containers} containers</td>
                <td className="p-1.5 text-right font-mono font-black doc-amber">{fmtKg(m.totals.grossKg)}</td>
                <td colSpan={4} className="p-1.5 text-right" data-doc="egm-total-note">
                  {m.missingLeo > 0 ? (
                    <span className="font-bold">{m.missingLeo} LEO pending</span>
                  ) : !m.fileReady ? (
                    <span className="font-bold">Not complete: check the EGM builder</span>
                  ) : (
                    <>
                      {m.allLeoCleared && 'All LEO Cleared · '}
                      {m.vgmAllAccepted && 'VGM accepted for all boxes · '}
                      Reference copy (SCMTR: SDM / SAM filed on ICEGATE 2.0)
                    </>
                  )}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* BOX 9 & 10 */}
      <div className="relative z-20 mx-6 mt-3 grid grid-cols-2 gap-3 text-[9px]">
        <DocCard caption="BOX 9 · ICEGATE IEM reference (upon successful lodgment)">
          <div className="font-mono mt-0.5">{m.iemNumber || '— PENDING LODGMENT —'}</div>
        </DocCard>
        <DocCard caption="BOX 10 · Carrier EDI transmission ID">
          <div className="font-mono mt-0.5">—</div>
        </DocCard>
      </div>

      {/* BOX 11: declaration — the SOLAS VGM clause only when every container has an accepted VGM */}
      <div data-doc="egm-box11" className="relative z-20 mx-6 mt-3 border border-zinc-300 rounded overflow-hidden text-[9px] leading-snug text-zinc-800">
        <DocBoxHeader label="BOX 11 · CARRIER / AGENT DECLARATION (SEC 41 CUSTOMS ACT 1962)" no={11} />
        <div className="p-2">
          <p>{egmDeclarationText(m.vgmAllAccepted)}</p>
          {!m.vgmAllAccepted && m.totals.containers > 0 && (
            <p data-doc="egm-vgm-missing" className="mt-1 font-semibold text-amber-800">
              VGM not yet accepted for: {m.vgmMissing.length > 0 ? m.vgmMissing.join(', ') : 'one or more containers'}.
            </p>
          )}
        </div>
      </div>

      {/* BOX 12 & 13 */}
      <div className="relative z-20 mx-6 mt-3 mb-4 grid grid-cols-2 gap-3 text-[9px]">
        <DocCard caption="BOX 12 · For the carrier">
          <div className="font-bold mt-0.5">{m.carrierName || '—'}</div>
          <div className="h-6 border-b border-zinc-300 mt-3" />
          <div className="text-[8.5px] mt-1">Signature & Carrier Seal</div>
        </DocCard>
        <DocCard caption={`BOX 13 · For ${firm.companyName || 'filing agent'}`}>
          <div className="font-bold mt-0.5">{firm.companyName || '—'}</div>
          {firm.registeredAddress && <div className="text-[8.5px] text-zinc-700">{firm.registeredAddress}</div>}
          <div className="text-[8.5px] font-mono text-zinc-700 mt-0.5">
            IEC: {firm.iec || '—'} · CB Licence: {m.chaLicense || '—'}
          </div>
          <div className="h-6 border-b border-zinc-300 mt-2" />
          <div className="text-[8.5px] mt-1">Date: {m.isFiled ? m.filedAt : '—'}</div>
        </DocCard>
      </div>

      <DocFooter docId={m.egmNumber} middle={`Filing deadline: ${noticeDate(m.filingDeadline) || '—'}`} draft={m.showDraft} />
    </div>
  );
};
