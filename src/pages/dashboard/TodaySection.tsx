/** Fix 14 N6: "Today" at the top of the dashboard. The numbers come from src/lib/todayView.ts; every line opens its record. */
import React, { useMemo, useState } from 'react';
import { CalendarClock } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type { CutoffVessel } from '../../lib/cutoffBoard';
import type { ManagedContainer } from '../../data/container-control/types';
import { buildFreeTime } from '../../lib/freeTime';
import { buildToday } from '../../lib/todayView';
import { formatDateStandard } from '../../utils/systemClock';
import { istDayOf } from '../../lib/time';
import { can } from '../../utils/rbac';
import { UnbilledTodayLine } from './UnbilledTodayLine';

const MorningSummaryDraft = React.lazy(() => import('./MorningSummaryDraft')); // Fix 15b F4: loaded on the tap

const TONE = { red: 'text-rose-300', amber: 'text-amber-300', plain: 'text-[#A8A299]' } as const;

const TodaySection: React.FC<{ board: CutoffVessel[]; now: Date; fleet: ManagedContainer[] }> = ({ board, now, fleet }) => {
  const { currentUser, shipments, hbls, invoices, openingBalances, salesQuotations, sailings, ddTariffs, setActiveView, setViewParam } = useApp();
  const freeTime = useMemo(() => buildFreeTime(fleet, shipments, ddTariffs, { sailings: sailings as any[] }), [fleet, shipments, ddTariffs, sailings]);
  const cards = useMemo(() => buildToday({ shipments, hbls, invoices, openingBalances: openingBalances as any[], salesQuotations: salesQuotations as any[], board, freeTime }, currentUser, now), [shipments, hbls, invoices, openingBalances, salesQuotations, board, freeTime, currentUser, now]);
  const open = (view: string, param?: string) => { setActiveView(view as any); setViewParam(param); };
  const [summary, setSummary] = useState(false);
  if (!cards.length) return null;
  const day = istDayOf(now);
  return (
    <section data-today aria-label="Today" className="space-y-2">
      <h2 className="font-bold text-base text-[#F4EFE6] flex flex-wrap items-center gap-2"><CalendarClock className="w-4 h-4 text-[#E88B2A]" /> Today <span className="text-xs font-normal text-[#A8A299]">{day.toLocaleDateString('en-IN', { weekday: 'long' })}, {formatDateStandard(day)}</span>
        <button type="button" data-morning-summary onClick={() => setSummary(true)} className="ml-auto min-h-8 px-2.5 py-1 rounded-lg bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] text-[11px] font-semibold text-[#E88B2A]">Copy morning summary</button>
      </h2>
      {summary && <React.Suspense fallback={null}><MorningSummaryDraft cards={cards} now={now} onClose={() => setSummary(false)} /></React.Suspense>}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {cards.map(c => (
          <div key={c.key} data-today-card={c.key} data-count={c.count} className="bg-[#0D1B2E] border border-[#26395A] rounded-xl p-3 shadow-sm flex flex-col min-w-0">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0"><h3 className="font-bold text-sm text-[#F4EFE6]">{c.title}</h3><p className="text-[11px] text-[#A8A299]">{c.count ? c.note : c.empty}</p></div>
              <span className={`font-mono font-bold text-xl leading-none ${c.count ? 'text-[#E88B2A]' : 'text-[#A8A299]'}`}>{c.count}</span>
            </div>
            {c.lines.length > 0 && (
              <ul className="mt-2 space-y-1 flex-1">
                {c.lines.map(l => (
                  <li key={l.key}>
                    <button type="button" data-today-line={l.param} disabled={!l.view} title={l.view ? undefined : 'No job on this vessel yet'} onClick={() => open(l.view, l.param)} className="w-full min-h-9 px-2.5 py-1.5 rounded-lg bg-[#16263F] enabled:hover:bg-[#1D3251] border border-[#26395A] text-left text-[11px]">
                      <span className="flex items-baseline justify-between gap-2"><span className="font-semibold text-[#F4EFE6] truncate">{l.main}</span><span className={`shrink-0 font-semibold ${TONE[l.tone]}`}>{l.tag}</span></span>
                      <span className="block text-[#A8A299] truncate" title={l.detail}>{l.detail}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {c.count > 0 && c.all.view && <button type="button" data-today-all={c.key} onClick={() => open(c.all.view, c.all.param)} className="mt-2 self-start min-h-8 text-[11px] font-semibold text-[#E88B2A] hover:underline">{c.count > c.lines.length ? `See all ${c.count}` : 'Open the list'}</button>}
          </div>
        ))}
      </div>
      {/* Fix 15b F2: Finance only; inside Today so it starts only once Today is on screen */}
      {can(currentUser, 'finance.view') && <UnbilledTodayLine />}
    </section>
  );
};
export default TodaySection;
