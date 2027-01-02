import React, { useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { Plus, Archive, Pencil, ExternalLink } from 'lucide-react';
import { RateForm } from '../../pages/rates-quotes/RateForm';
import { can, canViewFinancialMetrics } from '../../utils/rbac';
import { dateText, isRateLive, laneText, type CustomerRate } from '../../lib/tariff';
import { askYesNo } from '../../lib/questionDialog';
import { getSystemDateISO } from '../../utils/systemClock';
import { setOpenHint } from '../../lib/openHint';
import { rateRequestsOfParty, rateRequestView, rrLabel } from '../../lib/rateRequest';
import { isCustomerLogin } from '../../utils/rbac';

/**
 * Fix 16 1.3: the party page's "Special rates" panel. The customer rates of THIS party only (the same list as
 * Commercial > Tariff > Customer rates, never a copy). Read, add, edit, archive. Loaded only when the tab is opened.
 */
export const SpecialRatesPanel: React.FC<{ partyId: string; partyName: string; archived?: boolean }> = ({ partyId, partyName, archived }) => {
  const { customerRates, archiveRateRow, currentUser, setActiveView, srrs } = useApp();
  // Fix 16 2.2: this party's rate requests (the same list as Commercial > Rate requests)
  const requests = useMemo(() => rateRequestsOfParty(srrs, { id: partyId, name: partyName }), [srrs, partyId, partyName]);
  const mayAsk = !isCustomerLogin(currentUser) && !archived;
  const [editing, setEditing] = useState<Partial<CustomerRate> | null>(null);
  const canEdit = can(currentUser, 'tariff.edit') && !archived;
  const showBuy = canViewFinancialMetrics(currentUser?.role);
  const today = getSystemDateISO();
  const rows = useMemo(() => (customerRates as CustomerRate[]).filter(r => r.partyId === partyId)
    .sort((a, b) => a.chargeCode.localeCompare(b.chargeCode) || laneText(a).localeCompare(laneText(b))), [customerRates, partyId]);

  return (
    <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3" data-special-rates={partyId}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#E88B2A] block">Special rates for {partyName}</span>
          <span className="text-[11px] text-[#A8A299]">These win over the tariff for this customer only, on quotes, bookings, job charges, arrival notices and invoices.</span>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => { setOpenHint('tariff', 'customer'); setActiveView('tariff'); }} className="px-2.5 py-1.5 rounded border border-[#26395A] text-[11px] text-[#A8A299] flex items-center gap-1"><ExternalLink className="w-3 h-3" />Tariff</button>
          <button type="button" data-party-ask-hq disabled={!mayAsk} onClick={() => { setOpenHint('rate_requests', `new:${partyId}`); setActiveView('rate_requests'); }} className="px-2.5 py-1.5 rounded border border-[#26395A] text-[11px] text-[#F4EFE6] flex items-center gap-1 disabled:opacity-40">Ask HQ for a rate</button>
          <button type="button" data-special-rate-add disabled={!canEdit} title={canEdit ? '' : 'Your role cannot change rates'} onClick={() => setEditing({ partyId })} className="px-2.5 py-1.5 rounded bg-[#E88B2A] text-[#0A1628] text-[11px] font-bold flex items-center gap-1 disabled:opacity-40"><Plus className="w-3 h-3" />Add special rate</button>
        </div>
      </div>
      {requests.length > 0 && (
        <div className="flex flex-wrap gap-1.5" data-party-rate-requests>
          {requests.map(r => (
            <button key={r.id} type="button" onClick={() => { setOpenHint('rate_requests', String(r.id)); setActiveView('rate_requests'); }}
              className="px-2 py-1 rounded border border-[#26395A] text-[10px] text-[#A8A299] hover:text-[#F4EFE6]">
              {rrLabel(r)} · {rateRequestView(r, today).tab}{r.pol || r.pod ? ` · ${laneText(r)}` : ''}
            </button>
          ))}
        </div>
      )}
      {editing && <RateForm key={editing.id || 'new'} kind="customer" initial={editing} fixedPartyId={partyId} onDone={() => setEditing(null)} />}
      {rows.length === 0 ? (
        <p className="text-xs text-[#A8A299] py-3 text-center" data-special-rates-empty>No special rates. This customer is priced from the tariff.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="text-[10px] uppercase text-[#A8A299]"><tr>
              <th className="p-1.5">Charge</th><th className="p-1.5">Dir.</th><th className="p-1.5">Lane</th><th className="p-1.5">Box</th><th className="p-1.5 text-right">Rate</th>{showBuy && <th className="p-1.5 text-right">Buy</th>}<th className="p-1.5">Valid</th><th className="p-1.5">From</th><th className="p-1.5" />
            </tr></thead>
            <tbody className="divide-y divide-[#1C2D4A]">
              {rows.map(r => {
                const live = isRateLive(r, today);
                return (
                  <tr key={r.id} className={live ? 'text-[#F4EFE6]' : 'text-[#A8A299]'}>
                    <td className="p-1.5 font-mono font-bold text-[#E88B2A]">{r.chargeCode}</td>
                    <td className="p-1.5">{r.direction}</td>
                    <td className="p-1.5 font-mono whitespace-nowrap">{laneText(r)}</td>
                    <td className="p-1.5">{r.containerType}</td>
                    <td className="p-1.5 text-right font-mono whitespace-nowrap">{r.currency} {Number(r.sellRate).toLocaleString('en-IN')} <span className="text-[10px] text-[#A8A299]">{r.basis}</span></td>
                    {showBuy && <td className="p-1.5 text-right font-mono text-[#A8A299]">{r.buyRate !== undefined ? Number(r.buyRate).toLocaleString('en-IN') : '—'}</td>}
                    <td className="p-1.5 whitespace-nowrap">{dateText(r.validFrom)} – {r.validTo ? dateText(r.validTo) : 'open'}{!live && <span className="ml-1 px-1 rounded bg-amber-950 text-amber-300 text-[9px]">Not in force</span>}</td>
                    <td className="p-1.5 text-[10px] text-[#A8A299]">{r.source === 'Rate request' ? 'Rate request' : 'Typed'}</td>
                    <td className="p-1.5"><span className="flex gap-1">
                      <button type="button" disabled={!canEdit} aria-label="Edit" onClick={() => setEditing(r)} className="p-1 rounded border border-[#26395A] disabled:opacity-40"><Pencil className="w-3 h-3" /></button>
                      <button type="button" disabled={!canEdit} aria-label="Archive" onClick={async () => { if (await askYesNo({ title: `Archive ${r.chargeCode} for ${partyName}?`, message: 'New prices for this customer fall back to the tariff. Saved documents keep their lines. You can restore it from the Tariff screen.', confirmLabel: 'Archive', tone: 'danger' })) archiveRateRow('customer', r.id); }} className="p-1 rounded border border-[#26395A] disabled:opacity-40"><Archive className="w-3 h-3" /></button>
                    </span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default SpecialRatesPanel;
