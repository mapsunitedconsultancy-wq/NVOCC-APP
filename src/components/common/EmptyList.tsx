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
