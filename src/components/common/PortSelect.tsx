import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { findPort, getAllPorts, portLabel, searchPorts, type PortEntry, type PortKind } from '../../lib/portList';
import { getLoadedFullPorts, loadFullPortList, onFullPortsLoaded } from '../../lib/fullLists';

/**
 * Round 11c, C1: the ONE port picker used by booking, quote, MBL, LCL, EGM, IGM and DO.
 * Type a name or a UN/LOCODE (Colombo, LKCMB, khodiyar, felix ...) and pick from the list.
 * It reads the shared list plus the ports this company added in Settings > Ports.
 */
export interface PortSelectProps {
  /** A code, label, name or id. Anything that is not in the list (old free text) is shown as typed. */
  value: string;
  onChange: (port: PortEntry) => void;
  /** Called when the person empties the box. */
  onClear?: () => void;
  placeholder?: string;
  kinds?: PortKind[];
  /** 2-letter country codes to limit the list to, e.g. ['IN']. */
  countries?: string[];
  /** 2-letter country codes to leave out, e.g. ['IN'] for overseas ports only. */
  excludeCountries?: string[];
  className?: string;
  disabled?: boolean;
  id?: string;
  ariaLabel?: string;
}

export const PortSelect: React.FC<PortSelectProps> = ({
  value, onChange, onClear, placeholder = 'Type a port name or code…', kinds, countries, excludeCountries, className, disabled, id, ariaLabel,
}) => {
  const { customPorts } = useApp();
  // Fix 9 C2: the full UN/LOCODE list is loaded on the first search (separate download), not at app start.
  const [fullTick, setFullTick] = useState(0);
  useEffect(() => onFullPortsLoaded(() => setFullTick(t => t + 1)), []);
  useEffect(() => {
    // A saved code that is not in the short list (e.g. CATOR) needs the full list to show its name.
    if (value && !getLoadedFullPorts() && !findPort(value, getAllPorts(customPorts))) void loadFullPortList();
  }, [value, customPorts]);
  const ports = useMemo(() => {
    const full = getLoadedFullPorts();
    if (!full) return getAllPorts(customPorts);
    const own = (customPorts || []) as PortEntry[];
    const ownIds = new Set(own.map(p => p.id));
    const ownCodes = new Set(own.map(p => p.code).filter(Boolean));
    return [...own, ...full.filter(p => !ownIds.has(p.id) && !(p.code && ownCodes.has(p.code)))];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customPorts, fullTick]);
  const selected = useMemo(() => findPort(value, ports), [value, ports]);
  const shown = selected ? portLabel(selected) : String(value || '');

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);

  const results = useMemo(() => searchPorts(query, ports, { kinds, countries, excludeCountries, limit: 50 }), [query, ports, kinds, countries, excludeCountries]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) { setOpen(false); setQuery(''); }
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const pick = (p: PortEntry) => {
    onChange(p);
    setOpen(false);
    setQuery('');
  };

  const base = 'w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A]';

  return (
    <div ref={wrapRef} className="relative" data-port-select>
      <input
        id={id}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-label={ariaLabel}
        autoComplete="off"
        disabled={disabled}
        value={open ? query : shown}
        placeholder={shown ? shown : placeholder}
        onFocus={() => { setOpen(true); setQuery(''); setActive(0); void loadFullPortList(); }}
        onChange={e => {
          setQuery(e.target.value);
          setOpen(true);
          setActive(0);
          if (e.target.value === '' && onClear) onClear();
        }}
        onKeyDown={e => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(a + 1, results.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
          else if (e.key === 'Enter') { if (open && results[active]) { e.preventDefault(); pick(results[active]); } }
          else if (e.key === 'Escape') { setOpen(false); setQuery(''); }
        }}
        className={className || base}
      />
      {open && (
        <ul
          role="listbox"
          className="absolute z-50 mt-1 max-h-64 w-full min-w-[240px] overflow-auto rounded-lg border border-[#26395A] bg-[#0F1D33] shadow-xl text-xs"
        >
          {results.length === 0 ? (
            <li className="px-3 py-2 text-[#A8A299]">
              No port matches "{query}". A Super Admin can add it in Settings &gt; Ports.
            </li>
          ) : results.map((p, i) => (
            <li
              key={p.id}
              role="option"
              aria-selected={i === active}
              onMouseDown={e => { e.preventDefault(); pick(p); }}
              onMouseEnter={() => setActive(i)}
              className={`cursor-pointer px-3 py-1.5 flex items-center justify-between gap-2 ${i === active ? 'bg-[#1e3252] text-[#F4EFE6]' : 'text-[#D9D4C9]'}`}
            >
              <span className="truncate">{p.name}</span>
              <span className="shrink-0 flex items-center gap-1.5 text-[10px] text-[#A8A299]">
                {p.kind !== 'Seaport' && <span className="rounded bg-[#26395A] px-1 py-0.5 text-[9px] uppercase">{p.kind}</span>}
                <span className="font-mono">{p.code || '—'}</span>
                <span>{p.country}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default PortSelect;
