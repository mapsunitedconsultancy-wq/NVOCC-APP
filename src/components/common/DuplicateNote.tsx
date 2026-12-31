/**
 * Fix 15b S3: an amber note under a number field: "MSCU7712343 is already on live job MF-0007 — open it". Checked 300 ms
 * after typing stops; never blocks anything. The index is built once per data change and shared by every note.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { useAfterPaint } from '../../lib/useAfterPaint';
import { buildDuplicateIndex, duplicatesFor, duplicateText, jobDuplicates, type DupField, type DuplicateIndex } from '../../lib/duplicateGuard';

let cache: { keys: unknown[]; idx: DuplicateIndex } | null = null;
export function useDuplicateIndex(): DuplicateIndex {
  const { shipments, hbls, mbls, chaJobs, managedContainers } = useApp();
  return useMemo(() => {
    const keys = [shipments, hbls, mbls, chaJobs, managedContainers];
    if (cache && cache.keys.every((k, i) => k === keys[i])) return cache.idx;
    const idx = buildDuplicateIndex({ shipments: shipments as any[], hbls: hbls as any[], mbls: mbls as any[], chaJobs: chaJobs as any[], managedContainers: managedContainers as any[] });
    cache = { keys, idx };
    return idx;
  }, [shipments, hbls, mbls, chaJobs, managedContainers]);
}

export const DuplicateNote: React.FC<{ field: DupField; value: string; excludeId?: string }> = ({ field, value, excludeId = '' }) => {
  const { setActiveView, setViewParam } = useApp();
  const idx = useDuplicateIndex();
  const [settled, setSettled] = useState(value);
  useEffect(() => { const t = setTimeout(() => setSettled(value), 300); return () => clearTimeout(t); }, [value]);
  const hits = useMemo(() => duplicatesFor(field, settled, idx, excludeId), [field, settled, idx, excludeId]);
  if (!hits.length) return null;
  const h = hits[0];
  return (
    <p data-duplicate-note className="mt-1 text-[11px] text-amber-300">
      {duplicateText(h)}{hits.length > 1 ? ` (and ${hits.length - 1} more)` : ''} —{' '}
      <button type="button" className="underline underline-offset-2 font-semibold"
        onClick={() => { setActiveView(field === 'mbl' ? 'mbl' : 'shipments'); setViewParam(field === 'mbl' ? h.recordId : h.jobId); }}>open it</button>
    </p>
  );
};

/** Fix 15b S3: the job page line, under Next step: every number of this job that is also on another live job. */
export const JobDuplicatesLine: React.FC<{ job: any }> = ({ job }) => {
  const painted = useAfterPaint(); // X3: read after the job page is drawn
  return painted ? <JobDuplicatesShown job={job} /> : null;
};
const JobDuplicatesShown: React.FC<{ job: any }> = ({ job }) => {
  const { setActiveView, setViewParam } = useApp();
  const idx = useDuplicateIndex();
  const hits = useMemo(() => { try { return jobDuplicates(job, idx); } catch { return []; } }, [job, idx]);
  if (!hits.length) return null;
  return (
    <div data-job-duplicates className="px-3 py-2 rounded-lg bg-amber-950/40 border border-amber-800/50 text-[11px] text-amber-200 space-y-0.5">
      {hits.slice(0, 3).map(h => (
        <p key={`${h.field}:${h.jobId}:${h.value}`}>
          {duplicateText(h)} —{' '}
          <button type="button" className="underline underline-offset-2 font-semibold" onClick={() => { setActiveView('shipments'); setViewParam(h.jobId); }}>open it</button>
        </p>
      ))}
      {hits.length > 3 && <p>and {hits.length - 3} more</p>}
    </div>
  );
};

export default DuplicateNote;
