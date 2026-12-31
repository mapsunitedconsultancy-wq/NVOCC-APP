import React, { useState } from 'react';
import { newRecordId } from '../../lib/recordIds';
import { useApp } from '../../context/AppContext';
import {
  FX_CURRENCIES, FX_RATE_TYPES, validateExchangeRate, copyRatesForward, latestRateDate, replaceRateQuestion,
  type ExchangeRate, type FxRateType,
} from '../../lib/exchangeRates';
import { askYesNo } from '../../lib/questionDialog';
import { can, permissionButtonProps } from '../../utils/rbac';
import { formatDateStandard, getSystemDateISO } from '../../utils/systemClock';
import { formatINR } from '../../utils/formatters';

/**
 * Fix 10 D1: Settings > Exchange Rates. Finance / Super Admin type the company's rates by date, currency and type.
 * No API fetch (R-f). Invoices and new documents use the Company rate of their date (see src/lib/exchangeRates.ts).
 */
export const ExchangeRatesPanel: React.FC = () => {
  const { exchangeRates, addExchangeRates, currentUser, showToast, updateExchangeRate, archiveExchangeRate, restoreExchangeRate, archivedExchangeRates } = useApp();
  // Fix 15b A6: the row being edited (its new rate) and the archived list
  const [editing, setEditing] = useState<{ id: string; rate: string } | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const canEdit = can(currentUser, 'exchangeRate.edit');
  const today = getSystemDateISO();

  const [date, setDate] = useState(today);
  const [currency, setCurrency] = useState<string>('USD');
  const [rate, setRate] = useState('');
  const [type, setType] = useState<FxRateType>('Company');

  // Fix 11 B6 / R6: record ids are UUIDs
  const rowId = (c: string, t: string) => newRecordId(`fx-${c}-${t}`);

  const handleAdd = async () => {
    const row = { id: rowId(currency, type), date, currency, rate: Number(rate), type };
    const errs = validateExchangeRate(row);
    if (errs.length) { showToast('error', 'Check the rate', errs.join(' ')); return; }
    // Fix 15b A8: a different rate for the same date, currency and type replaces the old one: ask first
    const question = replaceRateQuestion(exchangeRates, row, today);
    if (question && !(await askYesNo({ title: 'Replace the rate?', message: `${question} Documents already saved keep their own rate.`, confirmLabel: 'Replace' }))) return;
    if (addExchangeRates([row as ExchangeRate])) {
      showToast('success', 'Rate saved', `${currency} ${type} rate for ${formatDateStandard(date)} set to ₹${Number(rate)}.`);
      setRate('');
    }
  };

  const handleCopyYesterday = () => {
    const rows = copyRatesForward(exchangeRates, today, rowId);
    if (rows.length === 0) {
      showToast('info', 'Nothing to copy', 'There are no earlier rates to copy, or today already has every rate.');
      return;
    }
    if (addExchangeRates(rows)) showToast('success', 'Rates copied', `${rows.length} rate(s) copied to ${formatDateStandard(today)}.`);
  };

  const sorted = [...exchangeRates].sort((a, b) => String(b.date).localeCompare(String(a.date)) || a.currency.localeCompare(b.currency));
  const latest = latestRateDate(exchangeRates);

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h3 className="text-sm font-bold text-[#F4EFE6]">Exchange Rates</h3>
          <p className="text-xs text-[#A8A299] mt-1 max-w-xl">
            Type the company's INR rates by date. New quotes, invoices, job charges, vendor bills and the D&amp;D
            calculator use the <span className="text-[#E88B2A] font-semibold">Company</span> rate of the document's
            date (or the latest earlier one). Rates are never fetched from any service — you type them.
          </p>
        </div>
        {/* Fix 11 G3 / R13: shown disabled with the reason, never hidden */}
        <button
          type="button"
          {...permissionButtonProps(currentUser, 'exchangeRate.edit')}
          onClick={() => { if (canEdit) handleCopyYesterday(); }}
          className="px-3 py-1.5 rounded-lg bg-[#16263F] border border-[#26395A] text-xs font-semibold text-[#F4EFE6] hover:bg-[#1E3558] whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
        >
          Copy latest rates to today
        </button>
      </div>

      {canEdit ? (
        <div className="flex items-end gap-2 flex-wrap bg-[#16263F] border border-[#26395A] rounded-lg p-3">
          <label className="flex flex-col gap-1 text-[10px] text-[#A8A299]">Date
            <input type="date" value={date} onChange={e => setDate(e.target.value)} className="bg-[#0F1D33] border border-[#26395A] rounded px-2 py-1 text-xs text-[#F4EFE6]" />
          </label>
          <label className="flex flex-col gap-1 text-[10px] text-[#A8A299]">Currency
            <select value={currency} onChange={e => setCurrency(e.target.value)} className="bg-[#0F1D33] border border-[#26395A] rounded px-2 py-1 text-xs text-[#F4EFE6]">
              {FX_CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[10px] text-[#A8A299]">Rate to INR
            <input type="number" step="0.0001" min="0" value={rate} onChange={e => setRate(e.target.value)} placeholder="e.g. 91.00" className="bg-[#0F1D33] border border-[#26395A] rounded px-2 py-1 text-xs text-[#F4EFE6] font-mono w-28" />
          </label>
          <label className="flex flex-col gap-1 text-[10px] text-[#A8A299]">Type
            <select value={type} onChange={e => setType(e.target.value as FxRateType)} className="bg-[#0F1D33] border border-[#26395A] rounded px-2 py-1 text-xs text-[#F4EFE6]">
              {FX_RATE_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          <button type="button" onClick={handleAdd} className="px-3 py-1.5 rounded-lg bg-[#E88B2A] text-xs font-bold text-slate-950 hover:brightness-110">
            Save rate
          </button>
        </div>
      ) : (
        <div className="text-xs text-amber-300 bg-amber-950/40 border border-amber-800 rounded-lg px-3 py-2">
          Only Finance or a Super Admin can set exchange rates.
        </div>
      )}

      {sorted.length === 0 ? (
        <div className="text-xs text-[#A8A299] bg-[#0F1D33] border border-dashed border-[#26395A] rounded-lg px-4 py-8 text-center">
          No exchange rates yet. Add today's USD company rate so invoices and quotes can convert amounts.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="text-[10px] uppercase tracking-wider text-[#A8A299] border-b border-[#26395A]">
                <th className="text-left p-2">Date</th>
                <th className="text-left p-2">Currency</th>
                <th className="text-right p-2">Rate (₹)</th>
                <th className="text-left p-2">Type</th>
                {canEdit && <th className="p-2"><span className="sr-only">Actions</span></th>}
              </tr>
            </thead>
            <tbody>
              {sorted.map(r => (
                <tr key={r.id} className="border-b border-[#1C2D4A]">
                  <td className="p-2 text-[#F4EFE6]">{formatDateStandard(r.date)}{String(r.date).slice(0, 10) === latest ? <span className="ml-1 text-[9px] text-emerald-400">latest</span> : null}</td>
                  <td className="p-2 text-[#F4EFE6] font-mono">{r.currency}</td>
                  <td className="p-2 text-right text-[#F4EFE6] font-mono">{editing?.id === r.id
                    ? <input data-fx-edit-rate type="number" step="0.0001" min="0" value={editing.rate} onChange={e => setEditing({ id: r.id, rate: e.target.value })} className="w-24 bg-[#0F1D33] border border-[#26395A] rounded px-2 py-0.5 text-xs text-right" />
                    : formatINR(Number(r.rate))}</td>
                  <td className="p-2"><span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${r.type === 'Company' ? 'bg-emerald-950 text-emerald-300 border border-emerald-800' : 'bg-[#16263F] text-[#A8A299] border border-[#26395A]'}`}>{r.type}</span></td>
                  {canEdit && (
                    <td className="p-2 text-right whitespace-nowrap">
                      {editing?.id === r.id ? (
                        <span className="inline-flex gap-1">
                          <button type="button" data-fx-save onClick={async () => {
                            const next = Number(editing.rate);
                            if (!(next > 0)) { showToast('error', 'Check the rate', 'The rate must be more than 0.'); return; }
                            const q = replaceRateQuestion(exchangeRates, { date: r.date, currency: r.currency, rate: next, type: r.type }, today);
                            if (q && !(await askYesNo({ title: 'Change the rate?', message: `${q.replace(/^Replace/, 'Change')} Documents already saved keep their own rate.`, confirmLabel: 'Change' }))) return;
                            if (updateExchangeRate(r.id, next)) { setEditing(null); showToast('success', 'Rate changed', `${r.currency} ${r.type} rate for ${formatDateStandard(r.date)} is now ₹${next}.`); }
                          }} className="px-2 py-0.5 rounded bg-[#E88B2A] text-slate-950 font-bold text-[10px]">Save</button>
                          <button type="button" onClick={() => setEditing(null)} className="px-2 py-0.5 rounded border border-[#26395A] text-[#A8A299] text-[10px]">Cancel</button>
                        </span>
                      ) : (
                        <span className="inline-flex gap-1">
                          <button type="button" data-fx-edit onClick={() => setEditing({ id: r.id, rate: String(r.rate) })} className="px-2 py-0.5 rounded border border-[#26395A] text-[#F4EFE6] text-[10px] hover:border-[#E88B2A]">Edit</button>
                          <button type="button" data-fx-archive onClick={async () => { if (await askYesNo({ title: `Archive the ${r.currency} ${r.type} rate of ${formatDateStandard(r.date)}?`, message: 'New documents stop using it. Documents already saved keep their own rate. You can restore it from "Show archived".', confirmLabel: 'Archive', tone: 'danger' })) { if (archiveExchangeRate(r.id)) showToast('info', 'Rate archived', `${r.currency} ${r.type} rate of ${formatDateStandard(r.date)} archived.`); } }} className="px-2 py-0.5 rounded border border-[#26395A] text-[#A8A299] text-[10px] hover:text-rose-300 hover:border-rose-700">Archive</button>
                        </span>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {archivedExchangeRates.length > 0 && (
        <div className="space-y-2" data-fx-archived>
          <button type="button" onClick={() => setShowArchived(v => !v)} className="text-[11px] text-[#A8A299] underline hover:text-[#F4EFE6]">
            {showArchived ? 'Hide archived' : `Show archived (${archivedExchangeRates.length})`}
          </button>
          {showArchived && (
            <table className="w-full text-xs border-collapse">
              <tbody>
                {archivedExchangeRates.map(r => (
                  <tr key={r.id} className="border-b border-[#1C2D4A] text-[#A8A299]">
                    <td className="p-2">{formatDateStandard(r.date)}</td>
                    <td className="p-2 font-mono">{r.currency}</td>
                    <td className="p-2 text-right font-mono">{formatINR(Number(r.rate))}</td>
                    <td className="p-2">{r.type}</td>
                    <td className="p-2 text-right">{canEdit && <button type="button" data-fx-restore onClick={() => { if (restoreExchangeRate(r.id)) showToast('success', 'Rate restored', `${r.currency} ${r.type} rate of ${formatDateStandard(r.date)} is back.`); }} className="px-2 py-0.5 rounded border border-emerald-800 text-emerald-300 text-[10px]">Restore</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
};
