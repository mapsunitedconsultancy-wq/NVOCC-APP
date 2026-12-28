import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { can } from '../../utils/rbac';
import { getSystemDateISO } from '../../utils/systemClock';
import { newRecordId } from '../../lib/recordIds';
import { validateExchangeRate, type ExchangeRate } from '../../lib/exchangeRates';

/**
 * Fix 14 T2: a USD charge can't be saved without the company's USD rate. Say so where the charge is typed, not on
 * the last step, and let the logins that may set rates type it here. It saves the same Company rate as
 * Settings > Exchange Rates.
 */
export const UsdRateNeeded: React.FC = () => {
  const { currentUser, addExchangeRates, showToast } = useApp();
  const [rate, setRate] = useState('');
  const mayEdit = can(currentUser, 'exchangeRate.edit');

  const save = () => {
    const row = { id: newRecordId('fx-USD-Company'), date: getSystemDateISO(), currency: 'USD', rate: Number(rate), type: 'Company' as const };
    const errs = validateExchangeRate(row);
    if (errs.length) { showToast('error', 'Check the rate', errs.join(' ')); return; }
    if (addExchangeRates([row as ExchangeRate])) showToast('success', 'Rate saved', `USD rate for today set to ₹${Number(rate)}.`);
  };

  return (
    <div role="alert" data-usd-rate-needed className="p-3 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs text-amber-200 flex flex-wrap items-center gap-2">
      <span className="flex-1 min-w-[200px]">
        {mayEdit
          ? "There is no USD rate yet, so a USD charge can't be saved. Type today's rate:"
          : "There is no USD rate yet, so a USD charge can't be saved. Ask Finance or your Super Admin to add it in Settings > Exchange Rates."}
      </span>
      {mayEdit && (
        <>
          <label className="flex items-center gap-1.5">1 USD = ₹
            <input type="number" min="0" step="0.01" value={rate} onChange={e => setRate(e.target.value)} aria-label="USD rate in rupees" className="w-24 px-2 py-1.5 rounded bg-[#0E1B31] border border-[#26395A] text-[#F4EFE6]" />
          </label>
          <button type="button" onClick={save} className="px-3 py-1.5 rounded bg-[#E8892B] text-[#0A1424] font-semibold">Save rate</button>
        </>
      )}
    </div>
  );
};
