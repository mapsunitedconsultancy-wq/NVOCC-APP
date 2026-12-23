import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { checkHsCode, getLoadedHs, loadHsList, onHsLoaded, searchHs } from '../../lib/fullLists';

/**
 * Fix 9 C2: HS code box with the full HS 2022 list (loaded on first use, separate download).
 * Search by code or words; codes this company already used come first. Any 8-digit ITC-HS code may be typed:
 * it is accepted when its first 6 digits are in the list (the heading is shown), otherwise a warning is shown.
 */
export const HsCodeInput: React.FC<{
  value: string;
  onChange: (code: string) => void;
  className?: string;
  placeholder?: string;
}> = ({ value, onChange, className, placeholder = 'Type the 8-digit HS code or words' }) => {
  const { shipments } = useApp();
  const [tick, setTick] = useState(0);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => onHsLoaded(() => setTick(t => t + 1)), []);
  useEffect(() => { if (value && !getLoadedHs()) void loadHsList(); }, [value]);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const used = useMemo(() => {
    const out: string[] = [];
    for (const s of shipments || []) {
      const list = [(s as any).hsCode, ...(((s as any).hsCodes as string[]) || [])];
      for (const c of list) if (c && !out.includes(String(c))) out.push(String(c));
    }
    return out;
  }, [shipments]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const results = useMemo(() => (open ? searchHs(query || value, getLoadedHs(), used, 30) : []), [open, query, value, used, tick]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const check = useMemo(() => checkHsCode(value), [value, tick]);

  return (
    <div ref={wrapRef} className="relative" data-hs-input>
      <input
        type="text"
        autoComplete="off"
        value={open ? (query || value) : value}
        placeholder={placeholder}
        onFocus={() => { setOpen(true); setQuery(''); void loadHsList(); }}
        onChange={e => {
          const raw = e.target.value;
          if (/^[\d\s.]*$/.test(raw)) { onChange(raw.replace(/\D/g, '').slice(0, 8)); setQuery(''); }
          else setQuery(raw);
          setOpen(true);
        }}
        onKeyDown={e => { if (e.key === 'Escape') setOpen(false); }}
        className={className}
      />
      {open && results.length > 0 && (
        <ul role="listbox" className="absolute z-50 mt-1 max-h-56 w-full min-w-[280px] overflow-auto rounded-lg border border-[#26395A] bg-[#0F1D33] shadow-xl text-xs">
          {results.map(r => (
            <li
              key={r.code}
              role="option"
              aria-selected={false}
              onMouseDown={e => { e.preventDefault(); onChange(r.code); setQuery(''); setOpen(false); }}
              className="cursor-pointer px-3 py-1.5 text-[#D9D4C9] hover:bg-[#1e3252] flex gap-2"
            >
              <span className="font-mono text-[#E88B2A] shrink-0">{r.code}</span>
              <span className="truncate">{r.desc}</span>
            </li>
          ))}
        </ul>
      )}
      {open && !getLoadedHs() && (
        <p className="mt-0.5 text-[10px] text-[#A8A299]">Loading the HS list…</p>
      )}
      {check.state === 'ok' && (
        <p className="mt-0.5 text-[10px] text-emerald-300" data-hs-heading>
          HS {check.code6}: {check.description}{check.heading ? ` (heading ${check.code6!.slice(0, 4)}: ${check.heading})` : ''}
        </p>
      )}
      {(check.state === 'unknown' || check.state === 'short') && (
        <p className="mt-0.5 text-[10px] text-amber-300" data-hs-warning>{check.message}</p>
      )}
    </div>
  );
};

export default HsCodeInput;
