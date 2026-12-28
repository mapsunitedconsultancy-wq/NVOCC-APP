import React from 'react';

interface Props {
  /** records there are before search and filters */
  total: number;
  /** what to say when there are none at all, e.g. "No jobs yet. Create your first job." */
  none: string;
  /** one button for the first record (left out when the login may not add one) */
  action?: { label: string; onClick: () => void } | null;
}

/** Fix 14 S10: what a list says when it has no row: nothing yet (with the first step), or nothing matches the search. */
export const EmptyList: React.FC<Props> = ({ total, none, action }) => (
  <div className="p-8 text-center font-sans text-xs text-[#A8A299] space-y-3" data-empty-list>
    <p>{total > 0 ? 'Nothing matches this search or filter.' : none}</p>
    {total === 0 && action && (
      <button type="button" onClick={action.onClick} className="px-4 py-2 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs">{action.label}</button>
    )}
  </div>
);

export const EmptyRow: React.FC<Props & { show: boolean; colSpan: number }> = ({ show, colSpan, ...p }) =>
  show ? <tr><td colSpan={colSpan}><EmptyList {...p} /></td></tr> : null;

/**
 * Fix 14 T6: a long list draws its first 100 rows at once; the rest come with "Show 100 more" or "Show all". Counts,
 * totals, search, filters and downloads always work on the whole list. In a table give colSpan (the bar is then a row).
 */
export function Shown<T>({ list, children, colSpan, step = 100 }: { list: T[]; children: (item: T, index: number) => React.ReactNode; colSpan?: number; step?: number }): React.ReactElement {
  const [count, setCount] = React.useState(step);
  const btn = 'px-3 py-1.5 rounded-lg border border-[#26395A] bg-[#16263F] hover:bg-[#1E3558] text-[#F4EFE6] font-semibold';
  const bar = list.length > count && (
    <div className="p-3 flex flex-wrap items-center justify-center gap-2 font-sans text-xs text-[#A8A299]" data-more-rows>
      <span>Showing {count.toLocaleString('en-IN')} of {list.length.toLocaleString('en-IN')}</span>
      <button type="button" className={btn} onClick={() => setCount(n => n + step)}>Show {Math.min(step, list.length - count)} more</button>
      <button type="button" className={btn} onClick={() => setCount(list.length)}>Show all</button>
    </div>
  );
  return <>{list.slice(0, count).map(children)}{bar && (colSpan ? <tr><td colSpan={colSpan}>{bar}</td></tr> : <div className="col-span-full w-full">{bar}</div>)}</>;
}
