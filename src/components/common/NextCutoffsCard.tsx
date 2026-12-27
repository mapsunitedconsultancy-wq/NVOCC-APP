import React from 'react';
import { Clock } from 'lucide-react';
import type { CutoffVessel } from '../../lib/cutoffBoard';

/** Fix 13 C2: the next three vessels on the dashboard, with how many jobs still miss something. */
export const NextCutoffsCard: React.FC<{ board: CutoffVessel[]; ready: boolean; onOpen: (vesselKey?: string) => void }> = ({ board, ready, onOpen }) => {
  const next = board.filter(v => v.total > 0).slice(0, 3);
  return (
    <div data-next-cutoffs className="bg-[#0D1B2E] border border-[#26395A] rounded-xl p-3 sm:px-4 shadow-sm space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-bold text-sm text-[#F4EFE6] flex items-center gap-1.5"><Clock className="w-4 h-4 text-[#E88B2A]" /> Next cut-offs</h2>
        <button type="button" onClick={() => onOpen()} className="text-[11px] font-semibold text-[#E88B2A] hover:underline">Open the board</button>
      </div>
      {next.length === 0 ? <p className="text-[11px] text-[#A8A299]">{ready ? 'No vessels with cut-offs in the next 14 days.' : 'Reading the cut-offs…'}</p> : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-1.5">
          {next.map(v => {
            const items = v.jobs.flatMap(j => j.missing).filter(i => i.cutoffAt !== null).sort((a, b) => a.cutoffAt! - b.cutoffAt!);
            const soon = items.find(i => i.state === 'missing') || items[0];
            return (
              <button type="button" key={v.key} onClick={() => onOpen(v.key)} className="px-2.5 py-2 rounded-lg bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] text-left text-[11px]">
                <span className="flex items-center justify-between gap-2"><span className="font-mono font-bold text-[#F4EFE6] truncate">{v.vesselName} {v.voyageNo}</span>
                  <span className="flex gap-1 shrink-0">{v.red > 0 && <span className="px-1.5 rounded bg-rose-950 text-rose-300 border border-rose-800 font-bold">{v.red} red</span>}{v.amber > 0 && <span className="px-1.5 rounded bg-amber-950 text-amber-300 border border-amber-800 font-bold">{v.amber} amber</span>}{v.atRisk === 0 && <span className="px-1.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-800 font-bold">Ready</span>}</span></span>
                <span className="block text-[#A8A299] mt-0.5">{soon ? `${soon.label}: ${soon.state === 'late' ? 'cut-off passed' : `${soon.leftText} left`}` : v.atRisk > 0 ? 'Cut-off not set' : `ETD ${v.etdText}`}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
