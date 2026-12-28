import React from 'react';
import type { HeaderBandModel } from '../../../lib/manifestPrintModels';

/**
 * Round 11 fix 1: building blocks shared by the VGM / EGM / IGM prints.
 * Colours come from the dedicated `doc-*` classes in index.css, which the light theme never remaps.
 */

/** Full-width dark navy band: logo + company name left, title right. No logo -> company name only. */
export const DocHeaderBand: React.FC<{
  header: HeaderBandModel;
  kicker: string;
  title: string;
  regLine: string;
}> = ({ header, kicker, title, regLine }) => (
  <div data-doc="header-band" className="doc-navy relative z-20 px-6 py-4 flex items-start justify-between gap-4">
    <div className="flex items-center gap-3 min-w-0">
      {header.logoUrl ? (
        <img
          data-doc="company-logo"
          src={header.logoUrl}
          alt="Company logo"
          className="max-h-11 max-w-[84px] object-contain bg-white rounded p-0.5 shrink-0"
          crossOrigin="anonymous"
        />
      ) : null}
      <div className="min-w-0">
        <div data-doc="company-name" className="doc-cream text-[15px] font-bold font-serif tracking-wide leading-tight">
          {header.companyName || '—'}
        </div>
        <div className="doc-muted text-[7.5px] uppercase tracking-[0.18em] mt-0.5">{header.subLine}</div>
      </div>
    </div>
    <div className="text-right shrink-0">
      <div className="doc-amber text-[7.5px] uppercase tracking-[0.22em]">{kicker}</div>
      <div className="doc-cream text-[20px] font-black font-serif leading-tight">{title}</div>
      <div className="doc-muted text-[7.5px] mt-0.5">{regLine}</div>
    </div>
  </div>
);

/** Compliance strip under the band (still navy, thinner). */
export const DocStrip: React.FC<{ items: Array<{ label: string; value: React.ReactNode; mono?: boolean }> }> = ({ items }) => (
  <div className="doc-navy-2 relative z-20 px-6 py-1.5 flex justify-between items-center gap-3 text-[7.5px] uppercase tracking-[0.14em] doc-rule border-t">
    {items.map(it => (
      <span key={it.label} className="doc-muted">
        {it.label} · <strong className={`doc-amber ${it.mono ? 'font-mono' : ''}`}>{it.value}</strong>
      </span>
    ))}
  </div>
);

/** Status banner with an optional bold badge on the right (LOAD CLEAR / 34h REMAINING ...). */
export const DocBanner: React.FC<{
  tone: 'green' | 'amber' | 'red';
  title: React.ReactNode;
  detail?: React.ReactNode;
  badge?: string;
}> = ({ tone, title, detail, badge }) => {
  const toneCls =
    tone === 'green' ? 'bg-emerald-50 border-emerald-300'
      : tone === 'red' ? 'bg-rose-50 border-rose-300'
      : 'bg-amber-50 border-amber-300';
  const ink = tone === 'green' ? 'text-emerald-900' : tone === 'red' ? 'text-rose-900' : 'text-amber-900';
  const badgeCls = tone === 'green' ? 'doc-badge-green' : tone === 'red' ? 'doc-badge-red' : 'doc-badge-amber';
  return (
    <div data-doc-block className={`relative z-20 border mx-6 mt-3 px-3 py-2 rounded flex items-center justify-between gap-3 ${toneCls}`}>
      <div className="text-[9.5px] min-w-0">
        <div className={`font-bold uppercase ${ink}`}>{title}</div>
        {detail && <div className={`${ink} opacity-90`}>{detail}</div>}
      </div>
      {badge && (
        <span className={`${badgeCls} shrink-0 px-3 py-1.5 rounded text-[9px] font-black tracking-wider uppercase text-center leading-tight`}>
          {badge}
        </span>
      )}
    </div>
  );
};

/** Dark box header strip with the amber box number on the right. */
export const DocBoxHeader: React.FC<{ label: string; no: string | number }> = ({ label, no }) => (
  <div className="doc-navy flex items-center justify-between px-2.5 py-1">
    <span className="doc-muted text-[8px] font-bold uppercase tracking-[0.16em]">{label}</span>
    <span className="doc-amber-bg text-[8.5px] font-black px-1.5 py-0.5 rounded leading-none inline-block">{no}</span>
  </div>
);

/** Light card with an amber caption (small boxes 3, 4, 5 ...). */
export const DocCard: React.FC<{ caption: string; children: React.ReactNode; className?: string }> = ({ caption, children, className = '' }) => (
  <div data-doc-block className={`border border-zinc-300 rounded p-2 ${className}`}>
    <div className="doc-amber-ink text-[8px] font-bold uppercase tracking-[0.12em]">{caption}</div>
    <div className="mt-0.5">{children}</div>
  </div>
);

/** Closing navy strip: DOC ID, a middle note and the page. */
export const DocFooter: React.FC<{ docId: string; middle?: string; draft?: boolean }> = ({ docId, middle, draft }) => (
  // data-doc-footer: the PDF builder hides this in-sheet band and draws the same navy footer
  // on EVERY A4 page with the real "PAGE n / N" (the format PDFs carry a footer on each page).
  <div
    data-doc-footer
    data-doc-id={docId}
    data-doc-middle={middle || ''}
    className="doc-navy relative z-20 px-6 py-2 text-[8px] flex justify-between gap-3"
  >
    <span>DOC ID <strong className="font-mono doc-amber">{docId}</strong></span>
    {middle ? <span className="doc-muted">{middle}</span> : <span />}
    <span className="doc-muted">{draft ? 'A4 · DRAFT' : 'A4 · OFFICIAL COPY'}</span>
  </div>
);

/** Draft watermark, shown until the format is approved and the document is really filed. */
export const DocWatermark: React.FC<{ text: string }> = ({ text }) => (
  <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-[0.10] z-10">
    <span style={{ transform: 'rotate(-28deg)' }} className="text-5xl font-black tracking-widest text-rose-700 uppercase text-center">
      {text}
    </span>
  </div>
);

export const fmtKg = (n: number) => Number(n || 0).toLocaleString('en-IN');
export const kgToLb = (kg: number) => Math.round(Number(kg || 0) * 2.20462);
