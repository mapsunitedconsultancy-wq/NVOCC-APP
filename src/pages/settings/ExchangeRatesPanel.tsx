import React, { useState } from 'react';
import { newRecordId } from '../../lib/recordIds';
import { useApp } from '../../context/AppContext';
import {
  FX_CURRENCIES, FX_RATE_TYPES, validateExchangeRate, copyRatesForward, latestRateDate,
  type ExchangeRate, type FxRateType,
} from '../../lib/exchangeRates';
import { can, permissionButtonProps } from '../../utils/rbac';
import { formatDateStandard, getSystemDateISO } from '../../utils/systemClock';
import { formatINR } from '../../utils/formatters';

/**
 * Fix 10 D1: Settings > Exchange Rates. Finance / Super Admin type the company's rates by date, currency and type.
 * No API fetch (R-f). Invoices and new documents use the Company rate of their date (see src/lib/exchangeRates.ts).
 */
export const ExchangeRatesPanel: React.FC = () => {
  const { exchangeRates, addExchangeRates, currentUser, showToast } = useApp();
  const canEdit = can(currentUser, 'exchangeRate.edit');
  const today = getSystemDateISO();

  const [date, setDate] = useState(today);
  const [currency, setCurrency] = useState<string>('USD');
  const [rate, setRate] = useState('');
  const [type, setType] = useState<FxRateType>('Company');

  // Fix 11 B6 / R6: record ids are UUIDs
  const rowId = (c: string, t: string) => newRecordId(`fx-${c}-${t}`);

  const handleAdd = () => {
    const row = { id: rowId(currency, type), date, currency, rate: Number(rate), type };
    const errs = validateExchangeRate(row);
    if (errs.length) { showToast('error', 'Check the rate', errs.join(' ')); return; }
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
              </tr>
            </thead>
            <tbody>
              {sorted.map(r => (
                <tr key={r.id} className="border-b border-[#1C2D4A]">
                  <td className="p-2 text-[#F4EFE6]">{formatDateStandard(r.date)}{String(r.date).slice(0, 10) === latest ? <span className="ml-1 text-[9px] text-emerald-400">latest</span> : null}</td>
                  <td className="p-2 text-[#F4EFE6] font-mono">{r.currency}</td>
                  <td className="p-2 text-right text-[#F4EFE6] font-mono">{formatINR(Number(r.rate))}</td>
                  <td className="p-2"><span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${r.type === 'Company' ? 'bg-emerald-950 text-emerald-300 border border-emerald-800' : 'bg-[#16263F] text-[#A8A299] border border-[#26395A]'}`}>{r.type}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
