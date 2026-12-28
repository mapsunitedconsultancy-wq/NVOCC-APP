import React from 'react';
import type { ProfitStrip } from '../../lib/jobProfit';

/** Fix 14 N2: Sell, Buy, Profit and Margin % on top of the job. One press opens the "Charges & P&L" tab they come from. */
export const JobProfitStrip: React.FC<{ strip: ProfitStrip; onOpen: () => void }> = ({ strip, onOpen }) => {
  const tone = strip.tone === 'loss' ? 'text-rose-400' : strip.tone === 'wait' ? 'text-amber-300' : 'text-emerald-400';
  const cell = (label: string, value: string, cls: string, id: string) => (
    <span className="min-w-0">
      <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#A8A299]">{label}</span>
      <strong className={`block font-mono text-sm sm:text-base font-bold ${cls}`} data-profit={id}>{value}</strong>
    </span>
  );
  return (
    <button type="button" onClick={onOpen} data-profit-strip title="Open Charges & P&L"
      className="w-full text-left bg-[#0F1D33] border border-[#26395A] hover:border-[#E88B2A]/60 rounded-xl px-4 py-3 shadow-sm transition-colors">
      <span className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-[1fr_1fr_1fr_1fr_auto] items-center gap-x-4 gap-y-2">
        {cell('Sell', strip.sell, 'text-[#F4EFE6]', 'sell')}
        {cell('Buy', strip.buy, 'text-[#F4EFE6]', 'buy')}
        {cell('Profit', strip.profit, tone, 'profit')}
        {cell('Margin %', strip.pct, tone, 'pct')}
        <span className="col-span-2 sm:col-span-4 lg:col-span-1 flex flex-wrap items-center gap-2 lg:justify-end">
          <span data-profit="tag" title={strip.tagHint} className={`px-2 py-0.5 rounded text-[11px] font-bold border ${strip.tag === 'Actual' ? 'bg-emerald-950 text-emerald-300 border-emerald-800' : 'bg-[#16263F] text-[#A8A299] border-[#26395A]'}`}>{strip.tag}</span>
          <span className="text-[11px] font-semibold text-[#E88B2A]">Charges &amp; P&amp;L →</span>
        </span>
      </span>
      {strip.note && <span data-profit="note" className={`block mt-2 text-[11px] font-semibold ${strip.tone === 'loss' ? 'text-rose-300' : strip.tone === 'wait' ? 'text-amber-300' : 'text-[#A8A299]'}`}>{strip.note}</span>}
    </button>
  );
};
