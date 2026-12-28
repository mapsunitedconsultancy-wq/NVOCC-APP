import React, { Suspense, lazy, useState } from 'react';
import { createPortal } from 'react-dom';
import { differencesText } from '../../lib/docMatchText';
import type { DocumentMatch } from '../../lib/docMatch';
import { useTopEscape } from './useTopEscape';

const DocumentCheckPanel = lazy(() => import('./DocumentCheckPanel'));

/** Fix 13 B3: the document check of one or more jobs in a window (from the HBL, MBL and Sailing Hub screens). */
export const DocumentCheckModal: React.FC<{ jobIds: string[]; title: string; onClose: () => void }> = ({ jobIds, title, onClose }) => {
  useTopEscape(onClose);
  return createPortal(
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/75 backdrop-blur-sm flex items-start sm:items-center justify-center p-2 sm:p-6" onClick={e => e.stopPropagation()}>
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div role="dialog" aria-modal="true" aria-label={title} data-doc-check-modal className="relative w-full max-w-6xl bg-[#0F1D33] border border-[#26395A] rounded-xl shadow-2xl flex flex-col max-h-[94vh] z-10">
        <div className="px-4 py-3 border-b border-[#1C2D4A] flex items-center justify-between gap-3 bg-[#16263F]/70 rounded-t-xl">
          <h3 className="text-base font-semibold text-[#F4EFE6] font-display">{title}</h3>
          <button type="button" onClick={onClose} className="px-2.5 py-1 rounded-lg border border-[#26395A] text-[#A8A299] hover:text-[#F4EFE6] text-xs">Close</button>
        </div>
        <div className="p-3 sm:p-4 overflow-y-auto space-y-6">
          <Suspense fallback={<p className="text-xs text-[#A8A299]">Opening the document check…</p>}>
            {jobIds.map(id => <DocumentCheckPanel key={id} jobId={id} showJob={jobIds.length > 1} onLeave={onClose} />)}
          </Suspense>
        </div>
      </div>
    </div>,
    document.body,
  );
};

/** "2 differences" next to a record; opens the check of its job(s). Nothing is shown when the documents agree. */
export const DocDiffBadge: React.FC<{ jobIds: string[]; match: (id: string) => DocumentMatch | null; title: string; className?: string }> = ({ jobIds, match, title, className = '' }) => {
  const [open, setOpen] = useState(false);
  const count = jobIds.reduce((a, id) => a + (match(id)?.differs || 0), 0);
  if (count === 0 && !open) return null;
  return (
    <>
      <button type="button" data-doc-diff-badge onClick={e => { e.stopPropagation(); setOpen(true); }} title="Open the document check"
        className={`px-1.5 py-0.5 rounded text-[10px] font-bold border whitespace-nowrap ${count ? 'bg-rose-950 text-rose-300 border-rose-800 hover:bg-rose-900' : 'bg-emerald-950 text-emerald-300 border-emerald-800'} ${className}`}>
        {count ? differencesText(count) : 'Documents agree'}
      </button>
      {open && <DocumentCheckModal jobIds={jobIds} title={title} onClose={() => setOpen(false)} />}
    </>
  );
};
