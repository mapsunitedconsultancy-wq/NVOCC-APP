import React, { useMemo } from 'react';
import type { HBL, MBL } from '../../../types';
import { CSN_PRINT_MARK, csnPrintModel } from '../../../lib/csnPrintModel';
import type { HeaderBandModel } from '../../../lib/manifestPrintModels';
import { DocFooter, DocHeaderBand, DocStrip, DocWatermark } from './ManifestParts';

/** one A4 page (a hair under 289 mm), so the PDF always cuts between two sheets */
const A4: React.CSSProperties = { aspectRatio: '210 / 286' };
const Mark: React.FC = () => <div data-csn-mark className="mx-6 mt-3 border border-amber-400 bg-amber-50 text-amber-900 rounded px-3 py-1.5 text-[9.5px] font-bold">{CSN_PRINT_MARK}</div>;

/** Fix 13 D3: a voyage list, then one page per House B/L. A reference copy for the customs broker, never a filing. */
export const CsnPrint: React.FC<{ hbls: HBL[]; mbls: MBL[]; voyage?: string; isImport?: boolean; header: HeaderBandModel }> = ({ hbls, mbls, voyage, isImport, header }) => {
  const m = useMemo(() => csnPrintModel(hbls, mbls, { voyage, isImport }), [hbls, mbls, voyage, isImport]);
  return (
    <div data-doc="csn" className="relative font-sans text-[10px] bg-white text-zinc-950">
      <section className="relative" style={m.pages.length ? A4 : undefined} data-csn-page="list" data-doc-block>
        <DocWatermark text="Draft reference copy" />
        <DocHeaderBand header={header} kicker="Cargo Summary Notification" title="CSN VOYAGE LIST" regLine="" />
        <DocStrip items={[{ label: 'VESSEL / VOYAGE', value: m.voyage }, { label: 'HOUSE B/LS', value: m.pages.length }, { label: 'GROSS WEIGHT', value: `${m.totalKg.toLocaleString('en-IN')} kg` }]} />
        <Mark />
        <div className="px-6 py-3">
          <table className="w-full border border-zinc-300 text-[9px]">
            <thead className="bg-zinc-100"><tr>{['#', 'House B/L', 'Master B/L', 'Consignee', 'Packages', 'Gross kg', 'HS codes', 'Still to fix'].map(h => <th key={h} className="p-1 text-left border-r border-zinc-300">{h}</th>)}</tr></thead>
            <tbody>{m.pages.map((p, i) => (
              <tr key={p.hblNumber + i} className="border-t border-zinc-300 align-top">
                <td className="p-1 border-r border-zinc-300">{i + 1}</td><td className="p-1 border-r border-zinc-300 font-mono font-bold">{p.hblNumber}</td><td className="p-1 border-r border-zinc-300 font-mono">{p.record.mblNumber || '—'}</td>
                <td className="p-1 border-r border-zinc-300">{p.record.consignee.split('\n')[0] || '—'}</td><td className="p-1 border-r border-zinc-300">{p.record.packages || '—'}</td>
                <td className="p-1 border-r border-zinc-300 text-right">{p.record.grossWeightKg ? p.record.grossWeightKg.toLocaleString('en-IN') : '—'}</td><td className="p-1 border-r border-zinc-300">{p.record.hsCodes || '—'}</td><td className="p-1 text-rose-700">{p.toFix.length || '—'}</td>
              </tr>))}
            </tbody>
          </table>
        </div>
      </section>
      {m.pages.map((p, i) => (
        <section key={p.hblNumber + i} className="relative break-before-page" style={i < m.pages.length - 1 ? A4 : undefined} data-csn-page={p.hblNumber} data-doc-block>
          <DocWatermark text="Draft reference copy" />
          <DocHeaderBand header={header} kicker={`Cargo Summary Notification · ${i + 1} of ${m.pages.length}`} title={p.hblNumber} regLine={m.voyage} />
          <Mark />
          <div className="px-6 pt-3 space-y-2">
            <table className="w-full border border-zinc-300 text-[10px]"><tbody>
              {p.rows.map(r => <tr key={r.label} className="border-t border-zinc-300 align-top"><td className="px-1.5 py-1 w-40 font-bold bg-zinc-50 border-r border-zinc-300">{r.label}</td><td className="px-1.5 py-1 whitespace-pre-line break-words">{r.value}</td></tr>)}
            </tbody></table>
            {p.toFix.length > 0 && <div data-doc-block className="border border-rose-300 bg-rose-50 text-rose-900 rounded p-2"><p className="font-bold">Still to fix before filing</p>{p.toFix.map(t => <p key={t}>• {t}</p>)}</div>}
          </div>
        </section>
      ))}
      <DocFooter docId={m.docId} middle="CSN draft reference copy · not a filing" draft />
    </div>
  );
};
export default CsnPrint;
