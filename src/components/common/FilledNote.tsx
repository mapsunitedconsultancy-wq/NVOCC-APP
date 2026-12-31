/** Fix 15b E2 / E3: "Filled from Made-up Foods's usual details — Undo". Small, closable, never blocks. */
import React from 'react';

export const FilledNote: React.FC<{ text: string; onUndo: () => void; onClose: () => void }> = ({ text, onUndo, onClose }) => (
  <div data-filled-note role="status" className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-lg bg-[#16263F] border border-[#26395A] text-[11px] text-[#A8A299]">
    <span className="text-[#F4EFE6]">{text}</span>
    <button type="button" onClick={onUndo} className="font-semibold text-[#E88B2A] underline underline-offset-2 min-h-[28px]">Undo</button>
    <button type="button" aria-label="Close" onClick={onClose} className="ml-auto text-[#6E6A64] hover:text-[#F4EFE6] min-h-[28px] px-1">×</button>
  </div>
);

export default FilledNote;
