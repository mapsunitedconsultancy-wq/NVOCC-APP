/**
 * Fix 15b F1: the "MSC ANNA 451W sailed? 6 jobs [Mark all sailed] [Not yet]" lines (Sailing Hub and Today), the
 * "Not yet" memory (this person, this device, until tomorrow) and the 10-second "Done … Undo" notice.
 * Nothing here changes a job: the buttons hand over to the existing Mark sailed / arrived dialogs.
 */
import React from 'react';
import { useApp } from '../../context/AppContext';
import { useJobTracking } from '../../lib/useJobTracking';
import { useMinute } from '../../lib/useCutoffBoard';
import { safeReadJson, safeWriteJson } from '../../lib/safeStorage';
import { getSystemDateISO } from '../../utils/systemClock';
import { NOT_YET_KEY, isNotYet, notYetId, statusPrompts, withNotYet, type VesselPrompt } from '../../lib/autoStatus';

/** "Not yet" answers of this device: hidden until the next day. */
export function useNotYet() {
  const [map, setMap] = React.useState<Record<string, string>>(() => safeReadJson<Record<string, string>>(NOT_YET_KEY, {}) || {});
  const now = useMinute();
  const today = getSystemDateISO(now);
  const say = React.useCallback((kind: 'job' | 'vessel', id: string) => {
    setMap(prev => { const next = withNotYet(prev, notYetId(kind, id), getSystemDateISO(new Date())); safeWriteJson(NOT_YET_KEY, next); return next; });
  }, []);
  const snoozed = React.useCallback((kind: 'job' | 'vessel', id: string) => isNotYet(map, notYetId(kind, id), today), [map, today]);
  return { map, say, snoozed, today };
}

/** The vessel prompts of now (computed once per data change, on the status the screens show). */
export function useVesselPrompts(notYet: Record<string, string>): { vessels: VesselPrompt[]; failed: boolean } {
  const { shipments, sailings, vgmDeclarations } = useApp();
  const { trackingOf } = useJobTracking();
  const now = useMinute();
  return React.useMemo(() => {
    try {
      return { vessels: statusPrompts({ shipments: shipments as any[], sailings: sailings as any[], vgms: vgmDeclarations as any[], statusOf: j => trackingOf(j).status, notYet }, now).vessels, failed: false };
    } catch (e) { console.warn('The sailed / arrived prompts could not be worked out.', e); return { vessels: [], failed: true }; }
  }, [shipments, sailings, vgmDeclarations, trackingOf, notYet, now]);
}

export const VesselPromptList: React.FC<{
  vessels: VesselPrompt[];
  onMark: (v: VesselPrompt) => void;
  onNotYet: (v: VesselPrompt) => void;
  canMark?: boolean;
}> = ({ vessels, onMark, onNotYet, canMark = true }) => {
  if (!vessels.length) return null;
  return (
    <div data-vessel-prompts className="space-y-1.5">
      {vessels.map(v => (
        <div key={`${v.sailingId}-${v.kind}`} data-vessel-prompt={v.sailingId} className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-800/60 bg-amber-950/40 px-3 py-2 text-xs">
          <span className="min-w-0 flex-1 text-amber-200">
            <strong>{v.text}</strong>
            <span className="text-amber-300/80"> — {v.kind === 'sailed' ? 'ETD' : 'ETA'} has passed.</span>
            {v.notReadyJobIds.length > 0 && (
              <span className="block text-[10px] text-amber-300">{v.notReadyJobIds.length} job{v.notReadyJobIds.length === 1 ? ' has' : 's have'} no LEO / accepted VGM ({v.notReadyJobIds.join(', ')}): the next screen lists them before anything moves.</span>
            )}
          </span>
          {canMark && (
            <button type="button" data-vessel-prompt-mark onClick={() => onMark(v)} className="min-h-[32px] px-3 py-1 rounded-md bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold">
              {v.kind === 'sailed' ? 'Mark all sailed' : 'Mark all arrived'}
            </button>
          )}
          <button type="button" data-vessel-prompt-not-yet onClick={() => onNotYet(v)} className="min-h-[32px] px-3 py-1 rounded-md border border-[#26395A] bg-[#16263F] text-[#A8A299] hover:text-[#F4EFE6]">Not yet</button>
        </div>
      ))}
    </div>
  );
};

/** "Done: 6 jobs marked sailed. Undo" for 10 seconds. */
export const UndoNotice: React.FC<{ text: string; onUndo: () => void; onClose: () => void; seconds?: number }> = ({ text, onUndo, onClose, seconds = 10 }) => {
  React.useEffect(() => { const t = setTimeout(onClose, seconds * 1000); return () => clearTimeout(t); }, [onClose, seconds]);
  return (
    <div role="status" data-undo-notice className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-800/60 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-200">
      <span className="flex-1">{text}</span>
      <button type="button" data-undo onClick={() => { onUndo(); onClose(); }} className="min-h-[32px] px-3 py-1 rounded-md border border-emerald-700 font-bold text-emerald-200 hover:bg-emerald-900/50">Undo</button>
    </div>
  );
};
