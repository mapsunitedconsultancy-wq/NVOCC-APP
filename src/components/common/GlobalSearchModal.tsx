import { requestJobTab } from '../../lib/jobTab';
import { creditedLabel } from '../../lib/creditNotes';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import {
  Search, Ship, FileText, DollarSign, Users, FileBox, ArrowRight, Clock, CornerDownLeft, X, Container, Layers, Receipt, Anchor, Scale, Truck, TrendingUp, FileCheck, FileMinus, Wallet, LayoutDashboard, Plus, CalendarClock, LucideIcon
} from 'lucide-react';
import { formatINR, formatINRFull, getShipmentStatusBadge } from '../../utils/formatters';
import { partyOutstandingINR } from '../../lib/creditHold';
import { isInvoiceOverdue } from '../../lib/invoiceOverdue';
import { invoiceMoney } from '../../lib/invoicePayments';
import { can } from '../../utils/rbac';
import { moduleShown } from '../../lib/moduleSwitches';
import { useJobTracking } from '../../lib/useJobTracking';
import { statusPillLabel } from '../../lib/trackingMilestones';
import { addRecent, groupResults, maySearch, recentResults, searchAll, shortcutsFor, SEARCH_CATEGORIES, type RecentSearch, type SearchCategory, type SearchResult, type SearchShortcut, type SearchState } from '../../lib/globalSearch';

interface GlobalSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** the "New job" shortcut */
  onNewJob?: () => void;
}

const ICON: Record<SearchCategory, LucideIcon> = { shipment: Ship, container: Container, hbl: FileText, mbl: Layers, invoice: DollarSign, credit_note: FileMinus, receipt: Receipt, vendor_bill: Wallet, party: Users, quote: TrendingUp, si: FileCheck, vgm: Scale, do: Truck, sailing: Anchor, document: FileBox };
const TONE: Partial<Record<SearchCategory, string>> = { shipment: 'bg-[#E88B2A]/20 text-[#E88B2A]', container: 'bg-[#E88B2A]/20 text-[#E88B2A]', hbl: 'bg-emerald-950 text-emerald-400', mbl: 'bg-emerald-950 text-emerald-400', invoice: 'bg-amber-950 text-amber-400', credit_note: 'bg-amber-950 text-amber-400', receipt: 'bg-amber-950 text-amber-400', vendor_bill: 'bg-amber-950 text-amber-400', party: 'bg-sky-950 text-sky-400' };
const SHORTCUT_ICON: Record<SearchShortcut['id'], LucideIcon> = { today: LayoutDashboard, new_job: Plus, cutoffs: CalendarClock, outstanding: Wallet };
/** This browser only: the last five records opened from here (an id each, nothing else). */
const RECENT_KEY = 'maps_recent_searches_v1';
const readRecent = (): RecentSearch[] => { try { const l = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); return Array.isArray(l) ? l.filter(r => r && typeof r.id === 'string') : []; } catch { return []; /* an unreadable list is an empty list */ } };
const saveRecent = (l: RecentSearch[]) => { try { localStorage.setItem(RECENT_KEY, JSON.stringify(l)); } catch { /* storage full: the list is only a convenience */ } };

type Line = { kind: 'result'; result: SearchResult } | { kind: 'shortcut'; shortcut: SearchShortcut };

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({ isOpen, onClose, onNewJob }) => {
  const {
    shipments, hbls, mbls, invoices, openingBalances, parties, documents, managedContainers, shippingInstructions, vgmDeclarations,
    deliveryOrders, vendorBills, salesQuotations, sailings, currentUser, setActiveView, setViewParam, moduleSwitches
  } = useApp();

  const { trackingOf } = useJobTracking();
  const [query, setQuery] = useState('');
  const [asked, setAsked] = useState(''); // the question actually searched: a moment after the last key
  const [selectedCategory, setSelectedCategory] = useState<'all' | SearchCategory>('all');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [recent, setRecent] = useState<RecentSearch[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const state: SearchState = useMemo(
    () => ({ shipments, hbls, mbls, invoices, openingBalances, parties, documents, managedContainers, shippingInstructions, vgmDeclarations, deliveryOrders, vendorBills, salesQuotations, sailings }) as unknown as SearchState,
    [shipments, hbls, mbls, invoices, openingBalances, parties, documents, managedContainers, shippingInstructions, vgmDeclarations, deliveryOrders, vendorBills, salesQuotations, sailings],
  );

  // Focus input when opened; the lists are read once in the background so the first key is as quick as the rest
  useEffect(() => {
    if (isOpen) {
      const t = setTimeout(() => { inputRef.current?.focus(); searchAll(state, ' warm ', currentUser); }, 50);
      setSelectedIndex(0);
      setRecent(readRecent());
      return () => clearTimeout(t);
    }
    setQuery(''); setAsked(''); setSelectedCategory('all');
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);
  useEffect(() => { const t = setTimeout(() => { setAsked(query); setSelectedIndex(0); }, 90); return () => clearTimeout(t); }, [query]);

  // Fix 15b S2: a result or shortcut that opens a module the company switched off is left out
  const shown = (view?: string) => !view || moduleShown(currentUser, view, moduleSwitches);
  const results = useMemo(() => (isOpen && asked.trim() ? searchAll(state, asked, currentUser).filter(r => shown(r.route?.view)) : []), [isOpen, state, asked, currentUser, moduleSwitches]); // eslint-disable-line react-hooks/exhaustive-deps
  const groups = useMemo(() => groupResults(results, selectedCategory), [results, selectedCategory]);
  const allGroups = useMemo(() => groupResults(results), [results]);
  const shortcuts = useMemo(() => shortcutsFor(currentUser).filter(x => (x.id !== 'new_job' || onNewJob) && shown(x.route?.view)), [currentUser, onNewJob, moduleSwitches]); // eslint-disable-line react-hooks/exhaustive-deps
  const recents = useMemo(() => (isOpen ? recentResults(state, recent, currentUser) : []), [isOpen, state, recent, currentUser]);
  const searching = Boolean(query.trim());
  const lines: Line[] = searching
    ? groups.flatMap(g => g.items.map(result => ({ kind: 'result' as const, result })))
    : [...recents.map(result => ({ kind: 'result' as const, result })), ...shortcuts.map(shortcut => ({ kind: 'shortcut' as const, shortcut }))];
  const mayMoney = can(currentUser, 'finance.view');

  /** The pill and the live figures are worked out only for the rows on screen. */
  const badgeOf = (r: SearchResult): { text: string; tone: string } => {
    const x = r.record as any; const plain = 'bg-[#16263F] text-[#C9C2B4] border-[#26395A]';
    if (r.category === 'shipment') { const v = trackingOf(x); return { text: statusPillLabel(v) || getShipmentStatusBadge(v.status as any).label, tone: 'bg-[#E88B2A]/20 text-[#E88B2A] border-[#E88B2A]/40' }; }
    if (r.category === 'hbl' || r.category === 'mbl') return { text: String(x.status || 'Draft').toUpperCase(), tone: 'bg-emerald-950/60 text-emerald-400 border-emerald-800/40' };
    if (r.category === 'invoice') { const credited = creditedLabel(x, invoices); const late = isInvoiceOverdue(x); return { text: credited || (late ? 'Overdue' : x.status), tone: credited ? 'bg-purple-950 text-purple-300 border-purple-800' : x.status === 'Paid' ? 'bg-emerald-950 text-emerald-400 border-emerald-800' : late || x.status === 'Overdue' ? 'bg-rose-950 text-rose-300 border-rose-800' : 'bg-amber-950 text-amber-300 border-amber-800' }; }
    if (r.category === 'party') return { text: x.type || 'Party', tone: 'bg-sky-950 text-sky-300 border-sky-800' };
    if (r.category === 'container') return { text: x.currentStage || x.status || 'On job', tone: plain };
    if (r.category === 'quote') return { text: x.stage || 'Quote', tone: plain };
    return { text: String(x.status || x.category || SEARCH_CATEGORIES.find(c => c.id === r.category)?.label || ''), tone: plain };
  };
  const subtitleOf = (r: SearchResult): string => {
    if (r.category === 'invoice') { const m = invoiceMoney(r.record as any, invoices as any); return `${r.subtitle} • Total ${formatINR(Number((r.record as any).grandTotal) || 0)} • Balance ${formatINR(m.balance)}`; }
    if (r.category === 'party' && mayMoney) return `${r.subtitle} • Outstanding ${formatINRFull(partyOutstandingINR(r.record as any, invoices, openingBalances))}`;
    return r.subtitle;
  };

  const openLine = (line: Line) => {
    if (line.kind === 'shortcut') {
      if (line.shortcut.id === 'new_job') { onClose(); onNewJob?.(); return; }
      setActiveView(line.shortcut.route!.view); setViewParam(line.shortcut.route!.param);
    } else {
      saveRecent(addRecent(readRecent(), line.result));
      if (line.result.route.jobTab && line.result.route.param) requestJobTab(line.result.route.param, line.result.route.jobTab);
      setActiveView(line.result.route.view); setViewParam(line.result.route.param);
    }
    onClose();
  };

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isOpen) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex(prev => (prev < lines.length - 1 ? prev + 1 : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex(prev => (prev > 0 ? prev - 1 : lines.length - 1));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (lines[selectedIndex]) openLine(lines[selectedIndex]);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, lines, selectedIndex]);

  // Scroll selected item into view
  useEffect(() => {
    if (listRef.current) {
      const activeEl = listRef.current.querySelector<HTMLElement>(`[data-line="${selectedIndex}"]`);
      if (activeEl) {
        activeEl.scrollIntoView({ block: 'nearest' });
      }
    }
  }, [selectedIndex]);

  if (!isOpen) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-start justify-center sm:pt-20 sm:px-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-150"
    >
      <div 
        data-search-window role="dialog" aria-label="Search everything"
        className="relative w-full h-[100dvh] sm:h-auto max-w-2xl bg-[#0F1D33] border border-[#26395A] sm:rounded-2xl shadow-2xl overflow-hidden flex flex-col sm:max-h-[80vh]"
        onClick={e => e.stopPropagation()}
      >
        {/* Search Input Bar */}
        <div className="flex items-center px-4 py-3.5 border-b border-[#1C2D4A] gap-2.5 bg-[#0A1628]">
          <Search className="w-5 h-5 text-[#E88B2A] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={e => {
              setQuery(e.target.value);
            }}
            placeholder="Type a job, BL, booking, container, invoice or customer"
            className="w-full bg-transparent text-sm sm:text-base text-[#F4EFE6] placeholder-[#6E6A64] focus:outline-none min-w-0"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="px-2 py-1 rounded-md text-[11px] font-semibold text-[#A8A299] hover:text-[#F4EFE6] hover:bg-[#16263F] shrink-0"
              title="Clear search text"
            >
              Clear
            </button>
          )}
          <kbd className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono font-semibold text-[#A8A299] bg-[#16263F] border border-[#26395A] rounded shrink-0">
            ESC
          </kbd>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Search"
            title="Close Search (ESC)"
            className="p-1.5 rounded-lg bg-[#16263F] hover:bg-rose-950/70 text-[#F4EFE6] hover:text-rose-300 border border-[#26395A] hover:border-rose-700/70 transition-colors shrink-0"
          >
            <X className="w-4 h-4 stroke-[2.5]" />
          </button>
        </div>

        {/* Entity Category Filter Tabs */}
        <div className="flex items-center gap-1.5 px-4 py-2 border-b border-[#1C2D4A] bg-[#0A1628]/60 overflow-x-auto text-xs">
          {[{ id: 'all' as const, label: 'All Results', icon: undefined as LucideIcon | undefined, count: results.length }, ...SEARCH_CATEGORIES.filter(c => maySearch(currentUser, c.id)).map(c => ({ id: c.id, label: c.label, icon: ICON[c.id], count: allGroups.find(g => g.category === c.id)?.total || 0 }))].map(cat => {
            const Icon = cat.icon;
            const isActive = selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                data-search-tab={cat.id}
                onClick={() => {
                  setSelectedCategory(cat.id);
                  setSelectedIndex(0);
                }}
                className={`flex items-center gap-1.5 px-2.5 py-1 min-h-8 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                  isActive
                    ? 'bg-[#E88B2A] text-[#0A1628] font-bold'
                    : 'text-[#A8A299] hover:text-[#F4EFE6] hover:bg-[#16263F]'
                }`}
              >
                {Icon && <Icon className="w-3.5 h-3.5" />}
                <span>{cat.label}{searching && cat.count > 0 ? ` ${cat.count}` : ''}</span>
              </button>
            );
          })}
        </div>

        {/* Results List */}
        <div ref={listRef} className="overflow-y-auto p-2 flex-1" data-search-results>
          {(() => {
            let i = -1;
            const row = (line: Line) => {
              i += 1; const index = i; const isSelected = index === selectedIndex;
              const Icon = line.kind === 'shortcut' ? SHORTCUT_ICON[line.shortcut.id] : ICON[line.result.category];
              const badge = line.kind === 'result' ? badgeOf(line.result) : null;
              return (
                <button
                  type="button"
                  key={line.kind === 'shortcut' ? `go-${line.shortcut.id}` : line.result.id}
                  data-line={index}
                  data-result={line.kind === 'result' ? line.result.category : 'shortcut'}
                  onClick={() => openLine(line)}
                  onMouseEnter={() => setSelectedIndex(index)}
                  className={`w-full text-left p-3 rounded-xl cursor-pointer flex items-center justify-between transition-colors ${
                    isSelected
                      ? 'bg-[#16263F] border border-[#E88B2A]/40'
                      : 'hover:bg-[#16263F]/50 border border-transparent'
                  }`}
                >
                  <span className="flex items-start gap-3 min-w-0 pr-3">
                    <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${line.kind === 'result' ? TONE[line.result.category] || 'bg-purple-950 text-purple-400' : 'bg-[#16263F] text-[#E88B2A]'}`}>
                      <Icon className="w-4 h-4" />
                    </span>
                    <span className="min-w-0 block">
                      <span className="flex items-center gap-2">
                        <span className="font-semibold text-xs sm:text-sm text-[#F4EFE6] truncate">{line.kind === 'shortcut' ? line.shortcut.label : line.result.title}</span>
                        {badge?.text && <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${badge.tone}`}>{badge.text}</span>}
                      </span>
                      <span className="block text-[11px] text-[#A8A299] truncate mt-0.5">{line.kind === 'shortcut' ? line.shortcut.hint : subtitleOf(line.result)}</span>
                    </span>
                  </span>
                  <span className="flex items-center gap-2 shrink-0">
                    {isSelected && (
                      <span className="hidden sm:inline-flex items-center gap-1 text-[10px] text-[#E88B2A] font-mono">
                        Open <CornerDownLeft className="w-3 h-3" />
                      </span>
                    )}
                    <ArrowRight className="w-4 h-4 text-[#6E6A64]" />
                  </span>
                </button>
              );
            };
            const heading = (text: string, right?: React.ReactNode) => <div className="flex items-center justify-between px-2 pt-2 pb-1 text-[11px] font-bold text-[#A8A299]"><span>{text}</span>{right}</div>;
            if (!searching) return (<>
              {recents.length > 0 && <>{heading('Recently opened', <Clock className="w-3.5 h-3.5" />)}{recents.map(result => row({ kind: 'result', result }))}</>}
              {shortcuts.length > 0 && <>{heading('Go to')}{shortcuts.map(shortcut => row({ kind: 'shortcut', shortcut }))}</>}
            </>);
            if (groups.length > 0) return groups.map(g => (
              <div key={g.category} data-search-group={g.category}>
                {heading(`${g.label} (${g.total})`, g.total > g.items.length && selectedCategory !== g.category
                  ? <button type="button" data-see-all={g.category} onClick={() => { setSelectedCategory(g.category); setSelectedIndex(0); }} className="px-1.5 py-0.5 text-[#E88B2A] hover:underline">See all {g.total}</button>
                  : g.total > g.items.length ? <span className="font-normal">First {g.items.length} shown. Type more to narrow it down.</span> : undefined)}
                {g.items.map(result => row({ kind: 'result', result }))}
              </div>
            ));
            if (asked !== query) return null; // the answer is a moment away
            return (
              <div className="p-8 text-center text-xs text-[#A8A299]">
                <Search className="w-8 h-8 mx-auto text-[#6E6A64] mb-2 opacity-60" />
                <p className="text-sm font-semibold text-[#F4EFE6]">Nothing found for "{query.trim()}"</p>
                <p className="text-xs text-[#A8A299] mt-1">Check the number, or type only a part of it. Deleted records are not shown.</p>
              </div>
            );
          })()}
        </div>

        {/* Footer Navigation Hints */}
        <div className="px-4 py-2.5 bg-[#0A1628] border-t border-[#1C2D4A] hidden sm:flex items-center justify-between text-[11px] text-[#A8A299]">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 bg-[#16263F] border border-[#26395A] rounded text-[10px]">↑</kbd>
              <kbd className="px-1.5 py-0.5 bg-[#16263F] border border-[#26395A] rounded text-[10px]">↓</kbd>
              Navigate
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 bg-[#16263F] border border-[#26395A] rounded text-[10px]">↵</kbd>
              Open
            </span>
          </div>
          <span className="text-[#6E6A64]">
            Ctrl+K opens this anywhere
          </span>
        </div>
      </div>
    </div>
  );
};
