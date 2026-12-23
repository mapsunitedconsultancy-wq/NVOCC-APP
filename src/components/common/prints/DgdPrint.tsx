import React from 'react';
import type { DgdCargoRow, DgdPrintModel } from '../../../lib/dgdModel';

const BoxHeader: React.FC<{ no: number; label: string; dark?: boolean }> = ({ no, label, dark }) => (
  <div className="flex items-center gap-1.5 mb-1">
    <span
      className="inline-flex items-center justify-center rounded text-[9px] font-black leading-none shrink-0"
      style={{ backgroundColor: '#E88B2A', color: '#FFFFFF', width: 15, height: 15 }}
    >
      {no}
    </span>
    <span
      className="text-[9px] font-bold uppercase tracking-wider leading-tight"
      style={{ color: dark ? '#FFFFFF' : '#0B1F3A' }}
    >
      {label}
    </span>
  </div>
);

function fmtNum(n: number | null): string {
  if (n === null || !Number.isFinite(n) || n <= 0) return '';
  return Number.isInteger(n) ? n.toLocaleString('en-IN') : n.toFixed(1);
}

/**
 * IMO Multimodal Dangerous Goods Declaration (IMDG Code 5.4).
 * Layout mirrors MAPS-IMDG-DG-DECLARATION-FORMAT.pdf (Boxes 1–15).
 */
export const DgdPrint: React.FC<{ m: DgdPrintModel }> = ({ m }) => {
  const pages = m.pages.length > 0 ? m.pages : [[]];
  const totalPages = pages.length;

  return (
    <div id="dgd-format-doc" className="bg-white text-slate-900 font-sans text-[10px] space-y-6">
      {pages.map((rows: DgdCargoRow[], pageIdx: number) => {
        const paddedRows: Array<DgdCargoRow | null> = Array.from({ length: 5 }, (_, i) => rows[i] || null);
        return (
          <div
            key={pageIdx}
            className="bg-white border border-slate-300 shadow-sm overflow-hidden"
            style={{ pageBreakAfter: pageIdx < totalPages - 1 ? 'always' : 'auto' }}
          >
            {/* Dark Navy Header Banner */}
            <div
              className="px-5 py-3.5 flex items-center justify-between gap-4"
              style={{ backgroundColor: '#0B1F3A', color: '#FFFFFF' }}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="rounded flex items-center justify-center shrink-0 overflow-hidden"
                  style={{
                    width: 60,
                    height: 52,
                    border: '1px solid #647D9E',
                    backgroundColor: m.logoUrl ? '#FFFFFF' : 'transparent',
                  }}
                >
                  {m.logoUrl ? (
                    <img
                      src={m.logoUrl}
                      alt="Company logo"
                      className="max-h-11 max-w-[52px] object-contain p-0.5"
                      crossOrigin="anonymous"
                    />
                  ) : m.isBlankTemplate ? (
                    <span className="text-[10px] font-semibold tracking-wider text-slate-300">LOGO</span>
                  ) : (
                    <span className="text-xs font-black tracking-wider text-white">
                      {m.companyName
                        ? m.companyName.split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase()
                        : 'DG'}
                    </span>
                  )}
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="text-[10.5px] font-bold text-white leading-snug">
                    Company name:{' '}
                    <span className="font-semibold">
                      {m.companyName || '________________________________'}
                    </span>
                  </div>
                  <div className="text-[9.5px] text-slate-300 leading-snug">
                    Address / GSTIN:{' '}
                    <span>{m.companyAddressGstin || '______________________________________'}</span>
                  </div>
                </div>
              </div>

              <div className="text-right shrink-0">
                <div className="text-[9.5px] font-extrabold uppercase tracking-wider" style={{ color: '#E88B2A' }}>
                  IMDG CODE 5.4
                </div>
                <div className="text-[18px] font-black tracking-tight text-white leading-tight">
                  DANGEROUS GOODS DECLARATION
                </div>
                <div className="text-[9.5px] text-slate-300 mt-0.5">
                  Shipper's declaration and container packing certificate (sea)
                </div>
              </div>
            </div>

            {/* Sheet Body */}
            <div className="px-5 py-3 space-y-2.5">
              {/* Document Metadata Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-bold text-slate-800">
                <div>
                  Document no:{' '}
                  <span className="font-mono font-bold text-slate-950">
                    {m.documentNo || '____________________'}
                  </span>
                </div>
                <div>
                  Date:{' '}
                  <span className="font-mono font-semibold text-slate-900">
                    {m.dateStr || '______________'}
                  </span>
                </div>
                <div>
                  {m.isBlankTemplate ? 'Page ___ of ___' : `Page ${pageIdx + 1} of ${totalPages}`}
                </div>
              </div>

              {/* VGM Mismatch Block Notice (on screen / non-blank DGD) */}
              {m.vgmMismatch && !m.isBlankTemplate && (
                <div
                  className="p-2 rounded border text-[10px] font-semibold"
                  style={{ backgroundColor: '#FEF2F2', borderColor: '#B91C1C', color: '#991B1B' }}
                >
                  VGM Check Blocked: {m.vgmMismatchMessage}
                </div>
              )}

              {/* Row 1: Boxes 1 & 2 */}
              <div className="grid grid-cols-2 border border-slate-400">
                <div className="p-2.5 border-r border-slate-400 min-h-[84px] flex flex-col justify-between">
                  <div>
                    <BoxHeader no={1} label="SHIPPER / CONSIGNOR *" />
                    {m.shipperText && (
                      <div className="text-[10px] text-slate-950 whitespace-pre-line font-semibold leading-snug mt-1">
                        {m.shipperText}
                      </div>
                    )}
                  </div>
                  {!m.shipperText && (
                    <div className="text-[8.5px] italic text-slate-400">Name, address, phone</div>
                  )}
                </div>
                <div className="p-2.5 min-h-[84px] flex flex-col justify-between">
                  <div>
                    <BoxHeader no={2} label="CONSIGNEE *" />
                    {m.consigneeText && (
                      <div className="text-[10px] text-slate-950 whitespace-pre-line font-semibold leading-snug mt-1">
                        {m.consigneeText}
                      </div>
                    )}
                  </div>
                  {!m.consigneeText && (
                    <div className="text-[8.5px] italic text-slate-400">Name, address</div>
                  )}
                </div>
              </div>

              {/* Row 2: Boxes 3, 4, 5, 6 */}
              <div className="grid grid-cols-4 border-x border-b border-slate-400 -mt-2.5">
                <div className="p-2 border-r border-slate-400 min-h-[44px]">
                  <BoxHeader no={3} label="BOOKING / B/L NO. *" />
                  <div className="font-mono font-bold text-[10px] text-slate-950 mt-1">{m.bookingOrBlNo}</div>
                </div>
                <div className="p-2 border-r border-slate-400 min-h-[44px]">
                  <BoxHeader no={4} label="VESSEL AND VOYAGE *" />
                  <div className="font-semibold text-[10px] text-slate-950 mt-1">{m.vesselAndVoyage}</div>
                </div>
                <div className="p-2 border-r border-slate-400 min-h-[44px]">
                  <BoxHeader no={5} label="PORT OF LOADING *" />
                  <div className="font-semibold text-[10px] text-slate-950 mt-1">{m.portOfLoading}</div>
                </div>
                <div className="p-2 min-h-[44px]">
                  <BoxHeader no={6} label="PORT OF DISCHARGE *" />
                  <div className="font-semibold text-[10px] text-slate-950 mt-1">{m.portOfDischarge}</div>
                </div>
              </div>

              {/* Box 7: Dangerous Goods Table */}
              <div className="border border-slate-400">
                <div className="px-2.5 py-1.5" style={{ backgroundColor: '#0B1F3A' }}>
                  <BoxHeader
                    no={7}
                    dark
                    label="DANGEROUS GOODS - in this order: UN no., proper shipping name, class (subsidiary risk), packing group"
                  />
                </div>
                <table className="w-full border-collapse text-[9px] text-left">
                  <thead style={{ backgroundColor: '#EDF2F7', color: '#0F172A' }}>
                    <tr className="border-b border-slate-400 font-bold">
                      <th className="p-1.5 border-r border-slate-300 w-[7%]">UN No.</th>
                      <th className="p-1.5 border-r border-slate-300 w-[27%]">Proper shipping name (technical name for N.O.S.)</th>
                      <th className="p-1.5 border-r border-slate-300 w-[6%]">Class (sub)</th>
                      <th className="p-1.5 border-r border-slate-300 w-[4%] text-center">PG</th>
                      <th className="p-1.5 border-r border-slate-300 w-[7%] text-center">Flash pt °C c.c.</th>
                      <th className="p-1.5 border-r border-slate-300 w-[7%] text-center">Marine pollutant</th>
                      <th className="p-1.5 border-r border-slate-300 w-[5%] text-center">LQ / EQ</th>
                      <th className="p-1.5 border-r border-slate-300 w-[16%]">No. and kind of packages</th>
                      <th className="p-1.5 border-r border-slate-300 w-[7%] text-right">Gross kg</th>
                      <th className="p-1.5 border-r border-slate-300 w-[7%] text-right">Net kg</th>
                      <th className="p-1.5 w-[7%]">EmS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paddedRows.map((row, idx) => (
                      <tr key={idx} className="border-b border-slate-300 h-[34px] align-top">
                        <td className="p-1.5 border-r border-slate-300 font-mono font-bold text-slate-950">
                          {row ? row.unNumber : ''}
                        </td>
                        <td className="p-1.5 border-r border-slate-300 font-bold text-slate-950">
                          {row ? row.properShippingName : ''}
                        </td>
                        <td className="p-1.5 border-r border-slate-300 font-mono">
                          {row ? row.classSub : ''}
                        </td>
                        <td className="p-1.5 border-r border-slate-300 text-center font-mono font-bold">
                          {row ? row.packingGroup : ''}
                        </td>
                        <td className="p-1.5 border-r border-slate-300 text-center font-mono">
                          {row ? row.flashPoint : ''}
                        </td>
                        <td className="p-1.5 border-r border-slate-300 text-center font-semibold">
                          {row ? row.marinePollutant : ''}
                        </td>
                        <td className="p-1.5 border-r border-slate-300 text-center font-mono">
                          {row ? row.lqEq : ''}
                        </td>
                        <td className="p-1.5 border-r border-slate-300">
                          {row ? row.packagesText : ''}
                        </td>
                        <td className="p-1.5 border-r border-slate-300 text-right font-mono">
                          {row ? fmtNum(row.grossKg) : ''}
                        </td>
                        <td className="p-1.5 border-r border-slate-300 text-right font-mono">
                          {row ? fmtNum(row.netKg) : ''}
                        </td>
                        <td className="p-1.5 font-mono font-semibold text-slate-900">
                          {row ? row.emsNumber : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="px-2 py-1 text-[8.5px] italic text-slate-500 border-b border-slate-300 bg-white">
                  Flash point needed for class 3 (or subsidiary risk 3). EmS codes only (e.g. F-E, S-E). Write MARINE POLLUTANT after the name when yes. More lines: use a second sheet.
                </div>
                {pageIdx === 0 && (m.lineDetails || []).length > 0 && (
                  <div className="px-2 py-1 text-[9px] text-slate-800 border-b border-slate-300 bg-white" data-doc="dgd-line-details">
                    {m.lineDetails.map(t => <div key={t}>{t}</div>)}
                  </div>
                )}
                <div className="grid grid-cols-3 text-[9px] font-bold" style={{ color: '#0B1F3A' }}>
                  <div className="p-2 border-r border-slate-300">
                    <div>TOTAL PACKAGES</div>
                    <div className="text-[11px] font-mono text-slate-950 mt-0.5">
                      {m.isBlankTemplate ? '' : fmtNum(m.totalPackages)}
                    </div>
                  </div>
                  <div className="p-2 border-r border-slate-300">
                    <div>TOTAL GROSS KG</div>
                    <div className="text-[11px] font-mono text-slate-950 mt-0.5">
                      {m.isBlankTemplate ? '' : fmtNum(m.totalGrossKg)}
                    </div>
                  </div>
                  <div className="p-2">
                    <div>TOTAL NET KG</div>
                    <div className="text-[11px] font-mono text-slate-950 mt-0.5">
                      {m.isBlankTemplate ? '' : fmtNum(m.totalNetKg)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Row 4: Boxes 8–12 & Row 5: Box 13 */}
              <div>
                <div className="grid grid-cols-5 border border-slate-400">
                  <div className="p-2 border-r border-slate-400 min-h-[48px] flex flex-col justify-between">
                    <div>
                      <BoxHeader no={8} label="CONTAINER NO. *" />
                      {m.containerNo && <div className="font-mono font-bold text-[10px] text-slate-950 mt-0.5">{m.containerNo}</div>}
                    </div>
                    {!m.containerNo && <div className="text-[8px] italic text-slate-400">4 letters + 7 digits</div>}
                  </div>
                  <div className="p-2 border-r border-slate-400 min-h-[48px]">
                    <BoxHeader no={9} label="SEAL NO. *" />
                    <div className="font-mono font-bold text-[10px] text-slate-950 mt-0.5">{m.sealNo}</div>
                  </div>
                  <div className="p-2 border-r border-slate-400 min-h-[48px] flex flex-col justify-between">
                    <div>
                      <BoxHeader no={10} label="SIZE / TYPE *" />
                      {m.sizeType && <div className="font-bold text-[10px] text-slate-950 mt-0.5">{m.sizeType}</div>}
                    </div>
                    {!m.sizeType && <div className="text-[8px] italic text-slate-400">e.g. 22G1</div>}
                  </div>
                  <div className="p-2 border-r border-slate-400 min-h-[48px]">
                    <BoxHeader no={11} label="TARE KG *" />
                    <div className="font-mono font-bold text-[10px] text-slate-950 mt-0.5">{fmtNum(m.tareKg)}</div>
                  </div>
                  <div className="p-2 min-h-[48px] flex flex-col justify-between">
                    <div>
                      <BoxHeader no={12} label="GROSS KG INCL. TARE *" />
                      {m.grossInclTareKg && (
                        <div className="font-mono font-bold text-[10px] text-slate-950 mt-0.5">
                          {fmtNum(m.grossInclTareKg)}
                        </div>
                      )}
                    </div>
                    {!m.grossInclTareKg && (
                      <div className="text-[8px] italic text-slate-400">Tare + ALL cargo = container VGM</div>
                    )}
                  </div>
                </div>
                <div className="p-2 border-x border-b border-slate-400 min-h-[40px]">
                  <BoxHeader no={13} label="24-HOUR EMERGENCY CONTACT (NAME AND PHONE) *" />
                  <div className="font-semibold text-[10px] text-slate-950 mt-0.5">{m.emergencyContact}</div>
                </div>
              </div>

              {/* Box 14: Shipper's Declaration */}
              <div className="border border-slate-400">
                <div className="p-2.5 border-b border-slate-400">
                  <BoxHeader no={14} label="SHIPPER'S DECLARATION (IMDG 5.4.1.6) *" />
                  <p className="text-[9.5px] leading-relaxed text-slate-800 mt-1">{m.shipperDeclarationText}</p>
                </div>
                <div className="grid grid-cols-3 min-h-[48px]">
                  <div className="p-2 border-r border-slate-400">
                    <div className="text-[8px] font-bold uppercase text-slate-500">NAME, COMPANY AND STATUS OF DECLARANT</div>
                    {m.declarantBlock && <div className="text-[9.5px] font-semibold text-slate-900 mt-1.5">{m.declarantBlock}</div>}
                  </div>
                  <div className="p-2 border-r border-slate-400">
                    <div className="text-[8px] font-bold uppercase text-slate-500">PLACE AND DATE</div>
                    {m.declarantPlaceDate && <div className="text-[9.5px] font-semibold text-slate-900 mt-1.5">{m.declarantPlaceDate}</div>}
                  </div>
                  <div className="p-2">
                    <div className="text-[8px] font-bold uppercase text-slate-500">SIGNATURE</div>
                  </div>
                </div>
              </div>

              {/* Box 15: Container Packing Certificate */}
              <div className="border border-slate-400">
                <div className="p-2.5 border-b border-slate-400">
                  <BoxHeader no={15} label="CONTAINER PACKING CERTIFICATE (IMDG 5.4.2) *" />
                  <p className="text-[9.5px] leading-relaxed text-slate-800 mt-1">{m.packingCertificateText}</p>
                </div>
                <div className="grid grid-cols-3 min-h-[48px]">
                  <div className="p-2 border-r border-slate-400">
                    <div className="text-[8px] font-bold uppercase text-slate-500">NAME, COMPANY AND STATUS OF PACKER</div>
                    {m.packerBlock && <div className="text-[9.5px] font-semibold text-slate-900 mt-1.5">{m.packerBlock}</div>}
                  </div>
                  <div className="p-2 border-r border-slate-400">
                    <div className="text-[8px] font-bold uppercase text-slate-500">PLACE AND DATE</div>
                    {m.packerPlaceDate && <div className="text-[9.5px] font-semibold text-slate-900 mt-1.5">{m.packerPlaceDate}</div>}
                  </div>
                  <div className="p-2">
                    <div className="text-[8px] font-bold uppercase text-slate-500">SIGNATURE</div>
                  </div>
                </div>
              </div>

              {/* Footer (Field Guide Corrections #5 & #6) */}
              <div className="pt-2 border-t border-slate-300 space-y-0.5">
                {m.isDraft ? (
                  <div className="text-[9px] font-bold text-red-700">
                    DRAFT - check this format with a customs broker / DG expert before using it for real shipments.
                  </div>
                ) : m.companyName ? (
                  <div className="text-[9px] font-bold text-slate-900">
                    {m.companyName} — Multimodal Dangerous Goods Declaration
                  </div>
                ) : null}
                <div className="text-[8.5px] text-slate-500">
                  * = required. Layout based on the IMO Multimodal Dangerous Goods Form (IMDG Code 5.4.5). Signatures by hand only.
                  {m.companyName ? ` · Issued via ${m.companyName}` : ''}
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};
