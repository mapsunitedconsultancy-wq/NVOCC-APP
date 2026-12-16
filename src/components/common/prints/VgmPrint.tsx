import React from 'react';
import type { VgmPrintModel } from '../../../lib/manifestPrintModels';
import { validateISO6346 } from '../../../utils/validators';
import { DocBanner, DocBoxHeader, DocCard, DocFooter, DocHeaderBand, DocStrip, DocWatermark, fmtKg, kgToLb } from './ManifestParts';

/** SOLAS Verified Gross Mass certificate, laid out like MAPS-SOLAS-VGM-FORMAT. */
export const VgmPrint: React.FC<{ m: VgmPrintModel; firm: { registeredAddress?: string; iec?: string; gstin?: string; companyName: string } }> = ({ m, firm }) => {
  const iso = m.containerNumber ? validateISO6346(m.containerNumber) : undefined;
  const isM2 = m.method === 'METHOD_2';
  const dunnageNote = m.dunnageKg > 0 ? 'Wooden planks, airbags, straps, corner blocks' : 'None declared';

  return (
    <div data-doc="vgm" className="relative font-sans text-[9.5px] bg-white text-zinc-950 pb-0">
      {m.showDraft && <DocWatermark text="DRAFT — CHECK BEFORE FILING" />}
      {(!m.officerName || !m.cbLicence) && (
        <div className="no-print mx-6 mt-2 mb-1 rounded border border-amber-300 bg-amber-50 px-3 py-1.5 text-[10px] text-amber-900" data-html2canvas-ignore="true">
          Settings is missing {[!m.officerName && 'the authorised officer name', !m.cbLicence && 'the CB licence number'].filter(Boolean).join(' and ')}.
          Add {(!m.officerName && !m.cbLicence) ? 'them' : 'it'} under Settings → Firm Identity so this VGM prints complete.
        </div>
      )}

      {!m.shipperSignatoryName && (
        <div className="no-print mx-6 mt-2 mb-1 rounded border border-amber-300 bg-amber-50 px-3 py-1.5 text-[10px] text-amber-900" data-html2canvas-ignore="true" data-shipper-signatory-warning>
          The shipper's authorised signatory is not entered. Boxes 6 and 9 print blank for the shipper to fill in. Add the name and designation on the VGM (Signatory button) before printing.
        </div>
      )}

      <DocHeaderBand
        header={m.header}
        kicker="SOLAS COMPLIANCE CERTIFICATE"
        title="VERIFIED GROSS MASS"
        regLine="SOLAS Ch.VI Reg. 2 · 2016 Amendment · DGS Order 02/2016 · IMO FAL.1/Circ.117"
      />
      <DocStrip
        items={[
          { label: 'COMPLIANCE', value: 'SOLAS MANDATORY' },
          { label: 'VGM NO', value: m.vgmNumber, mono: true },
          { label: 'PAGE', value: '1 / 1' },
          { label: 'ISSUED', value: m.weighbridgeDate || '—' },
        ]}
      />

      {/* Status banner */}
      {m.exceedsMax ? (
        <DocBanner
          tone="red"
          title="BLOCKED · VGM exceeds container max gross"
          detail={`VGM ${fmtKg(m.totalVgmKg)} KG > Max Gross ${fmtKg(m.maxGrossKg)} KG — container cannot be loaded.`}
          badge="OVERWEIGHT"
        />
      ) : m.stage === 'terminal' ? (
        <DocBanner
          tone="green"
          title="✓ VGM ACCEPTED BY TERMINAL"
          detail={<>{m.lineAckRef && <>Carrier ref: <strong className="font-mono">{m.lineAckRef}</strong> · </>}{m.vgmCutoff && <>Cut-off: {m.vgmCutoff}</>}</>}
          badge="ACCEPTED"
        />
      ) : m.stage === 'carrier' ? (
        <DocBanner
          tone="green"
          title="✓ VGM ACKNOWLEDGED BY CARRIER"
          detail={<>{m.lineAckRef && <>Carrier ref: <strong className="font-mono">{m.lineAckRef}</strong> · </>}{m.vgmCutoff && <>Cut-off: {m.vgmCutoff}</>}</>}
          badge="ACKNOWLEDGED"
        />
      ) : m.stage === 'sent' ? (
        <DocBanner
          tone="green"
          title="✓ VGM TRANSMITTED"
          detail={<>{m.lineAckRef && <>Ref: <strong className="font-mono">{m.lineAckRef}</strong> · </>}{m.vgmCutoff && <>Cut-off: {m.vgmCutoff}</>}</>}
          badge="SENT"
        />
      ) : m.stage === 'verified' ? (
        <DocBanner
          tone="green"
          title="✓ VGM VERIFIED"
          detail={m.vgmCutoff ? `Carrier VGM cut-off: ${m.vgmCutoff}` : 'Verified by the shipper. Not yet sent to the carrier.'}
          badge="VERIFIED"
        />
      ) : (
        <DocBanner
          tone="amber"
          title="VGM DRAFT · NOT YET VERIFIED"
          detail={m.vgmCutoff ? `Carrier VGM cut-off: ${m.vgmCutoff}` : 'Mark this VGM verified before it is used.'}
          badge="DRAFT"
        />
      )}

      {/* Large dark container panel */}
      <div data-doc="container-panel" className="doc-navy relative z-20 mx-6 mt-3 rounded px-4 py-3 grid grid-cols-[1.6fr_1fr_1fr] gap-4 items-center">
        <div>
          <div className="doc-amber text-[7.5px] uppercase tracking-[0.2em]">CONTAINER NUMBER (ISO 6346)</div>
          <div className="doc-cream font-mono text-[26px] font-black tracking-[0.12em] leading-tight mt-1">
            {m.container.serial
              ? <>{m.container.owner} {m.container.serial} {m.container.check}</>
              : (m.containerNumber || '—')}
          </div>
          {iso && (
            <div className="doc-muted text-[8px] mt-1">
              {iso.isValid ? 'Check Digit verified ✓' : 'Check digit NOT verified'}
              {m.container.ownerCode && <> · ISO Owner Code {m.container.ownerCode}</>}
            </div>
          )}
        </div>
        <div className="text-center border-l doc-rule pl-4">
          <div className="doc-amber text-[7.5px] uppercase tracking-[0.2em]">SIZE · TYPE</div>
          <div className="doc-cream text-[18px] font-bold mt-1">{m.sizeType || '—'}</div>
          <div className="doc-muted text-[8.5px] font-mono">{m.isoCode ? `ISO ${m.isoCode}` : ''}</div>
        </div>
        <div className="text-right border-l doc-rule pl-4">
          <div className="doc-amber text-[7.5px] uppercase tracking-[0.2em]">SEAL NO.</div>
          <div className="doc-cream font-mono text-[18px] font-black mt-1">{m.sealNumber || '—'}</div>
        </div>
      </div>

      {/* BOX 1 – Method of weighing */}
      <div className="relative z-20 mx-6 mt-3 border border-zinc-300 rounded overflow-hidden">
        <DocBoxHeader label="BOX 1 · METHOD OF WEIGHING (SOLAS CH VI REG 2.4)" no={1} />
        <div className="p-3 grid grid-cols-2 gap-3 text-[9.5px]">
          <div className={`rounded border p-2 ${!isM2 ? 'bg-emerald-50 border-emerald-300' : 'bg-white border-zinc-200 opacity-60'}`}>
            <div className="text-[9px] font-bold uppercase text-emerald-800">{!isM2 ? '✓ ' : '○ '}METHOD 1 — WEIGHBRIDGE</div>
            <div className="font-semibold text-zinc-900 mt-0.5">Weighing packed container on a calibrated road weighbridge</div>
            {!isM2 && (
              <>
                <div className="text-[9px] text-zinc-700 mt-1">Weighbridge: <strong>{m.weighbridgeName || '—'}</strong></div>
                <div className="text-[9px] text-zinc-700">Ticket No: <strong className="font-mono">{m.weighbridgeSlipNo || '—'}</strong></div>
              </>
            )}
          </div>
          <div className={`rounded border p-2 ${isM2 ? 'bg-emerald-50 border-emerald-300' : 'bg-white border-zinc-200 opacity-60'}`}>
            <div className="text-[9px] font-bold uppercase text-emerald-800">{isM2 ? '✓ ' : '○ '}METHOD 2 — CALCULATED</div>
            <div className="font-semibold text-zinc-900 mt-0.5">Sum of individual cargo items + dunnage + tare</div>
            <div className="text-[9px] text-zinc-600 mt-1">Requires SOLAS Method 2 certification by Directorate General of Shipping (DGS). Permissible only for shippers with M2 certification.</div>
          </div>
        </div>
      </div>

      {/* BOX 2 — Weight calculation: cargo gross + dunnage + tare = VGM */}
      <div className="relative z-20 mx-6 mt-3 border border-zinc-300 rounded overflow-hidden">
        <DocBoxHeader label="BOX 2 · VERIFIED GROSS MASS CALCULATION" no={2} />
        <table className="w-full text-[9.5px]" data-doc="vgm-table">
          <thead className="bg-zinc-100 text-[8px] uppercase tracking-wider text-zinc-600">
            <tr>
              <th className="p-2 text-left">Weight Component</th>
              <th className="p-2 text-right">Weight (KG)</th>
              <th className="p-2 text-right">Weight (LB)</th>
              <th className="p-2 text-left">Source · Verification</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200">
            {m.rows.map(r => (
              <tr key={r.label}>
                <td className="p-2"><strong>{r.label}</strong><div className="text-[8.5px] text-zinc-500">{r.label.startsWith('Dunnage') ? dunnageNote : r.note}</div></td>
                <td className="p-2 text-right font-mono">{fmtKg(r.kg)}</td>
                <td className="p-2 text-right font-mono">{fmtKg(kgToLb(r.kg))}</td>
                <td className="p-2 text-[8.5px]">
                  {r.label.startsWith('Cargo') ? 'Packing list / stuffing report'
                    : r.label.startsWith('Dunnage') ? 'Stuffing report'
                    : 'ISO plate · Container master'}
                </td>
              </tr>
            ))}
            <tr className="doc-navy">
              <td className="p-2 font-bold uppercase font-serif text-[11px]">VERIFIED GROSS MASS (VGM)</td>
              <td className="p-2 text-right font-mono font-black text-[13px] doc-amber">{fmtKg(m.totalVgmKg)}</td>
              <td className="p-2 text-right font-mono font-black text-[13px] doc-amber">{fmtKg(kgToLb(m.totalVgmKg))}</td>
              <td className="p-2 text-[8.5px] doc-muted">{isM2 ? 'Method 2 · Calculated' : 'Method 1 · Weighbridge'}</td>
            </tr>
            {m.weighedDiffers && (
              <tr data-doc="vgm-weighed-note">
                <td colSpan={4} className="p-2 text-[9px] font-semibold text-amber-800 bg-amber-50">
                  Note: {m.differenceNote}
                </td>
              </tr>
            )}
            <tr>
              <td className="p-2">Container Max Gross Mass — reference</td>
              <td className="p-2 text-right font-mono">{fmtKg(m.maxGrossKg)}</td>
              <td className="p-2 text-right font-mono">{fmtKg(kgToLb(m.maxGrossKg))}</td>
              <td className={`p-2 text-[9px] font-bold ${m.exceedsMax ? 'text-rose-700' : 'text-emerald-700'}`}>
                {m.exceedsMax ? 'EXCEEDED' : `Not exceeded ✓ · Headroom ${fmtKg(m.headroomKg)} KG`}
              </td>
            </tr>
            <tr>
              <td className="p-2 text-zinc-600">Container Max Payload — reference</td>
              <td className="p-2 text-right font-mono text-zinc-600">{fmtKg(m.maxPayloadKg)}</td>
              <td className="p-2 text-right font-mono text-zinc-600">{fmtKg(kgToLb(m.maxPayloadKg))}</td>
              <td className="p-2 text-[8.5px] text-zinc-500">ISO type table / container record</td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* BOX 3,4,5 row */}
      <div className="relative z-20 mx-6 mt-3 grid grid-cols-3 gap-3 text-[9.5px]">
        <DocCard caption="BOX 3 · Weighing timestamp">
          <div className="font-mono font-bold">{m.weighbridgeDate || '—'}</div>
          {m.weighbridgeSlipNo && !isM2 && <div className="text-[8.5px] text-zinc-600">Ticket No: <strong>{m.weighbridgeSlipNo}</strong></div>}
        </DocCard>
        <DocCard caption="BOX 4 · Vessel · voyage · booking · HBL">
          <div className="font-bold">{m.vesselName || '—'}</div>
          <div className="text-[9px]">Voy {m.voyageNumber || '—'}{m.imoNumber ? <> · IMO {m.imoNumber}</> : <> · IMO —</>}</div>
          <div className="text-[8.5px] font-mono text-zinc-700">Booking: {m.bookingRef || '—'}{m.hblNumber && <> · HBL: {m.hblNumber}</>}</div>
        </DocCard>
        <DocCard caption="BOX 5 · VGM cut-off vs transmit">
          <div className="font-semibold">{({ terminal: 'Accepted by terminal', carrier: 'Carrier acknowledged', sent: 'Sent to carrier', verified: 'Verified (not sent)', draft: 'Draft' } as const)[m.stage]}</div>
          <div className="text-[8.5px] text-zinc-700">Cut-off: <strong>{m.vgmCutoff || '—'}</strong></div>
        </DocCard>
      </div>

      {/* BOX 6,7 row */}
      <div className="relative z-20 mx-6 mt-3 grid grid-cols-2 gap-3 text-[9.5px]">
        <DocCard caption="BOX 6 · SOLAS Shipper (party responsible for VGM)">
          <div className="font-bold">{m.shipper.name || '—'}</div>
          {m.shipper.address && <div className="text-[9px] whitespace-pre-line text-zinc-700">{m.shipper.address}</div>}
          <div className="text-[8.5px] font-mono text-zinc-700 mt-1">
            IEC: <strong>{m.shipper.iec || '—'}</strong> · GSTIN: <strong>{m.shipper.gstin || '—'}</strong>
          </div>
          <div className="text-[8.5px] mt-1" data-shipper-signatory>
            Shipper's authorised signatory: <strong>{m.shipperSignatoryName || '—'}</strong>
            {m.shipperSignatoryDesignation && <> · {m.shipperSignatoryDesignation}</>}
          </div>
        </DocCard>
        <DocCard caption="BOX 7 · Carrier acknowledgement (VERMAS)">
          <div className="font-mono text-[9.5px]">{m.lineAckRef || (m.isAcknowledged ? 'ACKNOWLEDGED' : '— PENDING TRANSMISSION —')}</div>
          {!m.isAcknowledged && <div className="text-[8.5px] text-zinc-700 mt-0.5">No ICEGATE/VERMAS transmission has been recorded for this certificate.</div>}
        </DocCard>
      </div>

      {/* BOX 8: Fixed SOLAS declaration */}
      <div className="relative z-20 mx-6 mt-3 border border-zinc-300 rounded overflow-hidden text-[9px] leading-snug text-zinc-800">
        <DocBoxHeader label="BOX 8 · SHIPPER'S SOLAS DECLARATION" no={8} />
        <p className="p-2">
          I hereby certify that the above Verified Gross Mass (VGM) of the packed container has been obtained by the method indicated,
          that the weighing equipment used meets the accuracy requirements of SOLAS Chapter VI, Regulation 2 as amended in 2016 and
          the Directorate General of Shipping Order No. 02 of 2016, and that this VGM has been determined prior to the carrier's VGM
          cut-off time. I accept liability under the SOLAS Convention for any error in this declaration, and I understand that the
          container will not be loaded onto any seagoing vessel without a verified VGM certificate.
        </p>
      </div>

      {/* BOX 9 & 10: Signatures */}
      <div className="relative z-20 mx-6 mt-3 mb-4 grid grid-cols-2 gap-3 text-[9px]">
        <DocCard caption="BOX 9 · Shipper / authorised representative">
          <div className="font-bold">{m.shipperSignatoryName || '—'}</div>
          {m.shipperSignatoryDesignation && <div className="text-[8.5px]">{m.shipperSignatoryDesignation}</div>}
          <div>For: {m.shipper.name || '—'}</div>
          <div className="text-[8.5px] font-mono">
            DG Approval: {m.dgApprovalNo || '—'} · Valid till: {m.dgApprovalValidTill || '—'}
          </div>
          <div className="h-6 border-b border-zinc-300 mt-3" />
          <div className="text-[8.5px] mt-1">Signature & Firm Stamp</div>
        </DocCard>
        <DocCard caption="BOX 10 · Issued by">
          <div className="font-bold">{firm.companyName || '—'}</div>
          {firm.registeredAddress && <div className="text-[8.5px] text-zinc-700">{firm.registeredAddress}</div>}
          <div className="text-[8.5px] font-mono text-zinc-700 mt-0.5">
            {firm.iec && <>IEC: {firm.iec}</>}
            {firm.gstin && <> · GSTIN: {firm.gstin}</>}
          </div>
          <div className="text-[8.5px] mt-1" data-submitted-on-behalf>
            Submitted on behalf of the shipper by: <strong>{m.officerName || '—'}</strong>
            {m.officerDesignation && <> · {m.officerDesignation}</>}
            {m.cbLicence && <> · CB Licence: {m.cbLicence}</>}
          </div>
          <div className="text-[8.5px] mt-1">Date: {m.weighbridgeDate || '—'}</div>
        </DocCard>
      </div>

      <DocFooter docId={m.vgmNumber} middle={`Max Payload (reference): ${fmtKg(m.maxPayloadKg)} KG`} draft={m.showDraft} />
    </div>
  );
};
