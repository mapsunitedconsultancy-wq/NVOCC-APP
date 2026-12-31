/** Fix 15b F2: one line on Today for Finance: "Money not billed: 6 items · ₹1,23,456 to bill" opening the list. */
import React from 'react';
import { useApp } from '../../context/AppContext';
import { useUnbilled } from '../../lib/useUnbilled';
import { useAfterPaint } from '../../lib/useAfterPaint';
import { formatINR } from '../../utils/formatters';

export const UnbilledTodayLine: React.FC = () => {
  const { setActiveView, setViewParam } = useApp();
  const painted = useAfterPaint(); // X3: Today is drawn first; this line fills in a moment later
  const { data, failed } = useUnbilled(painted, { toBillOnly: true });
  if (failed) return <p className="text-[11px] text-[#6E6A64] px-1" data-unbilled-failed>Couldn't load money not billed.</p>;
  if (!data || !data.lines.length) return null;
  return (
    <button type="button" data-unbilled-today onClick={() => { setActiveView('invoicing'); setViewParam('tab:unbilled'); }}
      className="w-full text-left bg-[#0D1B2E] border border-amber-800/50 rounded-xl px-3 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 hover:bg-[#12233B] min-h-[44px]">
      <span className="text-xs text-[#F4EFE6]"><strong className="text-amber-300">Money not billed:</strong> {data.lines.length} item{data.lines.length === 1 ? '' : 's'} · {formatINR(data.toBillINR)} to bill</span>
      <span className="text-[11px] font-semibold text-[#E88B2A]">Open the list →</span>
    </button>
  );
};

export default UnbilledTodayLine;
