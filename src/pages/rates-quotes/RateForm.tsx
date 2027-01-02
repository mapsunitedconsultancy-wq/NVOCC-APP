import React, { useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { PickList, type PickOption } from '../../components/common/PickList';
import { PortSelect } from '../../components/common/PortSelect';
import { QuickTradePartyModal } from './QuickTradePartyModal';
import { CHARGE_BASES } from '../../lib/chargeBasis';
import { CURRENCIES } from '../../lib/exchangeRates';
import { CARGO_CATEGORIES, RATE_CONTAINER_TYPES, RATE_DIRECTIONS, RATE_SERVICES, rateRowProblems, cleanRateRow, type CustomerRate } from '../../lib/tariff';
import { carrierFilterOptions } from '../../lib/carrierOptions';
import { canViewFinancialMetrics } from '../../utils/rbac';
import { getSystemDateISO } from '../../utils/systemClock';

/**
 * Fix 16 1.2 / 1.3: add or edit one tariff row or customer rate. Every field with a known list is a dropdown (R2).
 * The rules (live head, overlap, dates) are the ones in src/lib/tariff.ts, checked here as you type and again on save.
 */
export interface RateFormProps {
  kind: 'tariff' | 'customer';
  initial?: Partial<CustomerRate>;
  /** the customer is fixed (party page) */
  fixedPartyId?: string;
  onDone: (savedId?: string) => void;
}

const field = 'w-full bg-[#0F1D33] border border-[#26395A] rounded px-2 py-1.5 text-xs text-[#F4EFE6]';
const label = 'block text-[10px] text-[#A8A299] mb-0.5';

export const customerOptions = (parties: any[]): PickOption[] => parties
  .filter(p => p && !p.deleted_at && !p.isSelf && !['Carrier', 'Transporter', 'CFS Operator', 'Slot Operator'].includes(p.type))
  .map(p => ({ value: p.id, label: p.name, hint: [p.type, p.city].filter(Boolean).join(' · ') }));

export const RateForm: React.FC<RateFormProps> = ({ kind, initial, fixedPartyId, onDone }) => {
  const { chargeMaster, parties, shipments, tariffRates, customerRates, saveRateRow, addParty, currentUser, setActiveView } = useApp();
  const showBuy = canViewFinancialMetrics(currentUser?.role);
  const [row, setRow] = useState<Partial<CustomerRate>>(() => ({
    direction: 'Export', serviceType: 'Any', containerType: 'Any', cargoCategory: 'Any', basis: 'Per container (any)', currency: 'USD',
    validFrom: getSystemDateISO(), ...(fixedPartyId ? { partyId: fixedPartyId } : {}), ...initial,
  }));
  const [addingParty, setAddingParty] = useState(false);
  const [tried, setTried] = useState(false);
  const set = (patch: Partial<CustomerRate>) => setRow(r => ({ ...r, ...patch }));
  const heads: PickOption[] = useMemo(() => chargeMaster.map(h => ({ value: h.code, label: `${h.code} — ${h.name}`, hint: [h.category, h.sacCode ? `SAC ${h.sacCode}` : 'SAC needed', `GST ${h.gstRate}%`].join(' · ') })), [chargeMaster]);
  const lines: PickOption[] = useMemo(() => carrierFilterOptions(parties as any[], shipments as any[]).map(c => ({ value: c, label: c })), [parties, shipments]);
  const customers = useMemo(() => customerOptions(parties as any[]), [parties]);
  const problems = useMemo(() => rateRowProblems(cleanRateRow(row), { heads: chargeMaster, rows: (kind === 'tariff' ? tariffRates : customerRates) as any[], customer: kind === 'customer' }), [row, chargeMaster, tariffRates, customerRates, kind]);

  const pickHead = (code: string) => {
    const h = chargeMaster.find(x => x.code === code);
    // the head's own basis and currency start the row (only while the person has not changed them)
    set({ chargeCode: code, ...(h?.defaultBasis && !initial?.basis ? { basis: h.defaultBasis } : {}), ...(h?.defaultCurrency && !initial?.currency ? { currency: h.defaultCurrency as any } : {}) });
  };
  const save = () => {
    setTried(true);
    if (problems.length) return;
    const res = saveRateRow(kind, row);
    if (res.ok) onDone(res.id);
  };

  return (
    <div className="rounded-xl border border-[#26395A] bg-[#16263F] p-3 space-y-2" data-rate-form={kind}>
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
        {kind === 'customer' && (
          <div className="col-span-2">
            <span className={label}>Customer</span>
            <PickList value={row.partyId || ''} options={customers} onChange={v => set({ partyId: v })} placeholder="Pick the customer" disabled={Boolean(fixedPartyId)} onAddNew={() => setAddingParty(true)} addLabel="+ Add new party" testId="rate-party" ariaLabel="Customer" />
          </div>
        )}
        <div className="col-span-2">
          <span className={label}>Charge head</span>
          <PickList value={row.chargeCode || ''} options={heads} onChange={pickHead} placeholder="Pick a charge head" onAddNew={() => setActiveView('settings')} addLabel="+ Add a head in Settings > Charge Master" testId="rate-head" ariaLabel="Charge head" />
        </div>
        <div>
          <span className={label}>Direction</span>
          <select className={field} value={row.direction} onChange={e => set({ direction: e.target.value as any })}>{RATE_DIRECTIONS.map(d => <option key={d}>{d}</option>)}</select>
        </div>
        <div>
          <span className={label}>Service</span>
          <select className={field} value={row.serviceType} onChange={e => set({ serviceType: e.target.value as any })}>{RATE_SERVICES.map(d => <option key={d}>{d}</option>)}</select>
        </div>
        <div>
          <span className={label}>POL (empty = any)</span>
          <PortSelect value={row.pol || ''} onChange={p => set({ pol: p.code || p.name })} onClear={() => set({ pol: undefined })} placeholder="Any" ariaLabel="POL" />
        </div>
        <div>
          <span className={label}>POD (empty = any)</span>
          <PortSelect value={row.pod || ''} onChange={p => set({ pod: p.code || p.name })} onClear={() => set({ pod: undefined })} placeholder="Any" ariaLabel="POD" />
        </div>
        <div>
          <span className={label}>FPOD (empty = any)</span>
          <PortSelect value={row.fpod || ''} onChange={p => set({ fpod: p.code || p.name })} onClear={() => set({ fpod: undefined })} placeholder="Any" ariaLabel="FPOD" />
        </div>
        <div>
          <span className={label}>Shipping line</span>
          <PickList value={row.shippingLine || ''} options={lines} onChange={v => set({ shippingLine: v || undefined })} emptyLabel="Any line" ariaLabel="Shipping line" />
        </div>
        <div>
          <span className={label}>Box type</span>
          <select className={field} value={row.containerType} onChange={e => set({ containerType: e.target.value })}>{RATE_CONTAINER_TYPES.map(d => <option key={d}>{d}</option>)}</select>
        </div>
        <div>
          <span className={label}>Cargo</span>
          <select className={field} value={row.cargoCategory} onChange={e => set({ cargoCategory: e.target.value as any })}>{CARGO_CATEGORIES.map(d => <option key={d}>{d}</option>)}</select>
        </div>
        <div>
          <span className={label}>Basis</span>
          <select className={field} value={row.basis} onChange={e => set({ basis: e.target.value as any })}>{CHARGE_BASES.map(d => <option key={d}>{d}</option>)}</select>
        </div>
        <div>
          <span className={label}>Currency</span>
          <select className={field} value={row.currency} onChange={e => set({ currency: e.target.value as any })}>{CURRENCIES.map(d => <option key={d}>{d}</option>)}</select>
        </div>
        <div>
          <span className={label}>Sell rate</span>
          <input data-rate-sell type="number" min={0} inputMode="decimal" className={`${field} text-right font-mono`} value={row.sellRate ?? ''} onChange={e => set({ sellRate: e.target.value === '' ? undefined : Number(e.target.value) as any })} />
        </div>
        {showBuy && (
          <div>
            <span className={label}>Buy rate (finance only)</span>
            <input type="number" min={0} inputMode="decimal" className={`${field} text-right font-mono`} value={row.buyRate ?? ''} onChange={e => set({ buyRate: e.target.value === '' ? undefined : Number(e.target.value) })} />
          </div>
        )}
        <div>
          <span className={label}>Minimum amount</span>
          <input type="number" min={0} inputMode="decimal" className={`${field} text-right font-mono`} value={row.minAmount ?? ''} onChange={e => set({ minAmount: e.target.value === '' ? undefined : Number(e.target.value) })} />
        </div>
        <div>
          <span className={label}>Valid from</span>
          <input type="date" className={field} value={row.validFrom || ''} onChange={e => set({ validFrom: e.target.value })} />
        </div>
        <div>
          <span className={label}>Valid to (empty = open)</span>
          <input type="date" className={field} value={row.validTo || ''} onChange={e => set({ validTo: e.target.value || undefined })} />
        </div>
        <div className="col-span-2">
          <span className={label}>Remarks</span>
          <input className={field} value={row.remarks || ''} onChange={e => set({ remarks: e.target.value })} />
        </div>
      </div>
      {tried && problems.length > 0 && <p className="text-[11px] text-rose-400" data-rate-problem>{problems[0]}</p>}
      {!tried && problems.length > 0 && row.chargeCode && <p className="text-[11px] text-amber-300">{problems[0]}</p>}
      <div className="flex gap-2 justify-end">
        <button type="button" onClick={() => onDone()} className="px-3 py-1.5 rounded border border-[#26395A] text-xs text-[#A8A299]">Cancel</button>
        <button type="button" data-rate-save onClick={save} className="px-3 py-1.5 rounded bg-[#E88B2A] text-[#0A1628] text-xs font-bold disabled:opacity-50" disabled={tried && problems.length > 0}>{row.id ? 'Save changes' : 'Add rate'}</button>
      </div>
      {addingParty && (
        <QuickTradePartyModal isOpen onClose={() => setAddingParty(false)} addParty={addParty as any} defaultType="Shipper"
          onPartyCreated={p => { set({ partyId: p.id }); setAddingParty(false); }} />
      )}
    </div>
  );
};
