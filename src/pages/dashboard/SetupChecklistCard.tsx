/**
 * Fix 15b E4: "Your company is 60% ready" on Today for Super Admin and Finance, until every step is done; then one line
 * "Setup complete" that can be hidden (on this device). Each step has "Do it", opening the exact Settings tab or page.
 */
import React, { useMemo, useState } from 'react';
import { CheckCircle2, Circle, AlertTriangle } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { setupChecklist } from '../../lib/setupChecklist';
import { openSettingsTab, type SettingsTabId } from '../settings/settingsTab';
import { safeReadJson, safeWriteJson } from '../../lib/safeStorage';
import { getSystemDate } from '../../utils/systemClock';

const HIDDEN_KEY = 'maps_fix15b_setup_hidden';

export const SetupChecklistCard: React.FC = () => {
  const { firmDetails, chargeMaster, exchangeRates, parties, sailings, shipments, setActiveView } = useApp();
  const [hidden, setHidden] = useState<boolean>(() => safeReadJson<boolean>(HIDDEN_KEY, false) === true);
  const [open, setOpen] = useState(true);
  const list = useMemo(() => {
    try {
      return setupChecklist({ firm: firmDetails as any, chargeMaster: chargeMaster as any[], exchangeRates: exchangeRates as any[], parties: parties as any[], sailings: sailings as any[], shipments: shipments as any[] }, getSystemDate());
    } catch { return null; }
  }, [firmDetails, chargeMaster, exchangeRates, parties, sailings, shipments]);
  if (!list) return <p className="text-[11px] text-[#6E6A64] px-1">Couldn't load the setup checklist.</p>;
  const warnings = list.steps.filter(s => s.warn);

  if (list.percent === 100) {
    if (hidden && !warnings.length) return null;
    return (
      <div data-setup-complete className="flex flex-wrap items-center justify-between gap-2 bg-[#0D1B2E] border border-emerald-800/50 rounded-xl px-3 sm:px-4 py-2 text-xs text-emerald-300">
        <span className="flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" /> Setup complete{warnings.length ? ` · ${warnings.map(w => w.warn).join(' · ')}` : ''}</span>
        {!warnings.length && <button type="button" className="text-[11px] text-[#A8A299] hover:underline min-h-[32px]" onClick={() => { safeWriteJson(HIDDEN_KEY, true); setHidden(true); }}>Hide</button>}
      </div>
    );
  }

  const go = (s: { openView: string; openTab?: string }) => {
    if (s.openView === 'settings' && s.openTab) openSettingsTab(s.openTab as SettingsTabId, setActiveView);
    else setActiveView(s.openView);
  };
  return (
    <div data-setup-checklist className="bg-[#0D1B2E] border border-[#E88B2A]/50 rounded-xl p-3 sm:px-4 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-bold text-sm text-[#F4EFE6]">Your company is {list.percent}% ready</h2>
        <button type="button" onClick={() => setOpen(v => !v)} className="text-[11px] font-semibold text-[#E88B2A] hover:underline min-h-[32px]">{open ? 'Hide steps' : `Show steps (${list.steps.length - list.doneCount} left)`}</button>
      </div>
      <div className="h-1.5 rounded-full bg-[#16263F] overflow-hidden" aria-hidden><div className="h-full bg-[#E88B2A]" style={{ width: `${list.percent}%` }} /></div>
      {open && (
        <ul className="divide-y divide-[#1C2D4A]">
          {list.steps.map(s => (
            <li key={s.id} data-setup-step={s.id} className="flex items-center justify-between gap-2 py-1.5 text-xs">
              <span className={`flex items-center gap-1.5 min-w-0 ${s.done ? 'text-[#6E6A64]' : 'text-[#F4EFE6]'}`}>
                {s.done ? <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" /> : <Circle className="w-4 h-4 text-[#A8A299] shrink-0" />}
                <span className="break-words">{s.label}{s.warn && <span className="ml-1 text-amber-300"><AlertTriangle className="inline w-3 h-3 -mt-0.5" /> {s.warn}</span>}</span>
              </span>
              {(!s.done || s.warn) && <button type="button" onClick={() => go(s)} className="shrink-0 px-2.5 py-1 rounded-md bg-[#16263F] border border-[#26395A] text-[11px] font-semibold text-[#E88B2A] hover:bg-[#1D3251] min-h-[32px]">Do it</button>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default SetupChecklistCard;
