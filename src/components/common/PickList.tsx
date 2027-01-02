import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Plus, Search } from 'lucide-react';

/**
 * Fix 16 R2: the "float window" picker. Click, type a few letters, pick. Used for charge heads, parties, lines,
 * depots and every other field that has a known list. "+ Add new" opens the existing add form (the caller decides
 * which) and the caller then picks the new value. A value that is not in the list (old free text) is shown as saved.
 */
export interface PickOption { value: string; label: string; hint?: string }
export interface PickListProps {
  value: string;
  options: readonly PickOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  /** shown at the bottom of the list; opens the existing add form */
  onAddNew?: () => void;
  addLabel?: string;
  /** an "Any" / "None" choice at the top */
  emptyLabel?: string;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
  /** data-* attribute for tests and click-throughs */
  testId?: string;
}

const norm = (v: unknown) => String(v ?? '').toLowerCase();

export const PickList: React.FC<PickListProps> = ({ value, options, onChange, placeholder = 'Pick…', onAddNew, addLabel = '+ Add new', emptyLabel, disabled, ariaLabel, className, testId }) => {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const selected = options.find(o => o.value === value);
  const shown = selected ? selected.label : value ? String(value) : '';
  const list = useMemo(() => {
    const t = norm(q).trim();
    const hits = t ? options.filter(o => norm(o.label).includes(t) || norm(o.value).includes(t) || norm(o.hint).includes(t)) : options;
    // a typed code finds its own entry first ("DOC" before "CFS-DOC"), then entries that start with it
    const rank = (o: PickOption) => (norm(o.value) === t ? 0 : norm(o.value).startsWith(t) || norm(o.label).startsWith(t) ? 1 : 2);
    return (t ? [...hits].sort((a, b) => rank(a) - rank(b)) : hits).slice(0, 60);
  }, [q, options]);
  const all: Array<PickOption | null> = emptyLabel !== undefined ? [null, ...list] : list;

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', away);
    window.setTimeout(() => input.current?.focus(), 0);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);

  const pick = (o: PickOption | null) => { onChange(o ? o.value : ''); setOpen(false); setQ(''); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(a + 1, all.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (all[active] !== undefined) pick(all[active]); }
    else if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); }
  };

  return (
    <div ref={wrap} className={`relative ${className || ''}`} {...(testId ? { [`data-${testId}`]: '' } : {})}>
      <button type="button" disabled={disabled} aria-label={ariaLabel} aria-haspopup="listbox" aria-expanded={open}
        onClick={() => { setOpen(o => !o); setActive(0); }}
        className="w-full min-h-[34px] flex items-center justify-between gap-1 bg-[#0F1D33] border border-[#26395A] rounded px-2 py-1.5 text-left text-xs text-[#F4EFE6] disabled:opacity-50 disabled:cursor-not-allowed hover:border-[#E88B2A]">
        <span className={`truncate ${shown ? '' : 'text-[#6E6A64]'}`}>{shown || (emptyLabel !== undefined && !value ? emptyLabel : placeholder)}</span>
        <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[#A8A299]" />
      </button>
      {open && (
        <div role="listbox" className="absolute z-50 mt-1 w-full min-w-[14rem] max-w-[90vw] rounded-lg border border-[#26395A] bg-[#0D1B2E] shadow-xl">
          <div className="flex items-center gap-1.5 px-2 py-1.5 border-b border-[#1C2D4A]">
            <Search className="w-3.5 h-3.5 text-[#A8A299]" />
            <input ref={input} value={q} onChange={e => { setQ(e.target.value); setActive(0); }} onKeyDown={onKey} placeholder="Type to search" className="flex-1 bg-transparent text-xs text-[#F4EFE6] outline-none" />
          </div>
          <div className="max-h-64 overflow-y-auto py-1">
            {all.map((o, i) => (
              <button type="button" key={o ? o.value : '__empty'} role="option" aria-selected={o ? o.value === value : !value}
                onMouseEnter={() => setActive(i)} onClick={() => pick(o)}
                className={`w-full text-left px-2.5 py-1.5 text-xs flex flex-col ${i === active ? 'bg-[#16263F]' : ''} ${o && o.value === value ? 'text-[#E88B2A]' : 'text-[#F4EFE6]'}`}>
                <span className="truncate">{o ? o.label : emptyLabel}</span>
                {o?.hint && <span className="text-[10px] text-[#A8A299] truncate">{o.hint}</span>}
              </button>
            ))}
            {list.length === 0 && <div className="px-2.5 py-2 text-[11px] text-[#A8A299]">Nothing matches "{q}".</div>}
          </div>
          {onAddNew && (
            <button type="button" onClick={() => { setOpen(false); onAddNew(); }} className="w-full flex items-center gap-1 px-2.5 py-2 border-t border-[#1C2D4A] text-[11px] font-bold text-[#E88B2A] hover:bg-[#16263F]">
              <Plus className="w-3.5 h-3.5" />{addLabel.replace(/^\+\s*/, '')}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
