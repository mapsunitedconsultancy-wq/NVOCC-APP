import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, Wand2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { PickList, type PickOption } from '../../components/common/PickList';
import { PortSelect } from '../../components/common/PortSelect';
import { HsCodeInput } from '../../components/common/HsCodeInput';
import { QuickTradePartyModal } from './QuickTradePartyModal';
import { customerOptions } from './RateForm';
import { CHARGE_BASES, isContainerBasis, normalizeBasis } from '../../lib/chargeBasis';
import { CURRENCIES } from '../../lib/exchangeRates';
import { CARGO_CATEGORIES, RATE_DIRECTIONS, RATE_SERVICES, dateText, isoDateOf, laneText } from '../../lib/tariff';
import { CONTAINER_TYPES } from '../../lib/iso6346';
import { carrierFilterOptions } from '../../lib/carrierOptions';
import {
  RATE_TYPES, rateRequestLinesFor, rateRequestProblems, lineDifference, lineMargin, mayDecideRateRequest, rateRequestView,
  askedLines, acceptCounter, canBookFrom, rrLabel, jobsOfRequest, buyRatesOf, buyKey,
} from '../../lib/rateRequest';
import { newRecordId } from '../../lib/recordIds';
import { rateApprovalNeeded } from '../../lib/flowSettings';
import { can, canViewFinancialMetrics } from '../../utils/rbac';
import { getSystemDateISO } from '../../utils/systemClock';
import type { SpecialRateRequest, RateRequestLine } from '../../types';

/**
 * Fix 16 2.2: one rate request. Every field with a known list is a dropdown (R2). The lines open filled from the
 * tariff and the customer's current rates for the lane, so sales only changes what they ask for. A sent request is
 * read-only; a person with "Approve a rate request" (not the one who asked) approves, counters or rejects it here.
 */
const field = 'w-full bg-[#0F1D33] border border-[#26395A] rounded px-2 py-1.5 text-xs text-[#F4EFE6]';
const label = 'block text-[10px] text-[#A8A299] mb-0.5';
const num = (v: unknown) => (v === undefined || v === null || v === '' ? '—' : Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 }));
const BOX_TYPES = CONTAINER_TYPES.map(t => t.code);

export interface RateRequestFormProps {
  initial: Partial<SpecialRateRequest>;
  onDone: () => void;
}

export const RateRequestForm: React.FC<RateRequestFormProps> = ({ initial, onDone }) => {
  const { chargeMaster, parties, shipments, hbls, tariffRates, customerRates, srrs, saveRateRequest, sendRateRequestToHq, decideRateRequest, openBookingFromRateRequest, addParty, currentUser, setActiveView, setViewParam, showToast, flowSettings } = useApp();
  const needsHq = rateApprovalNeeded(flowSettings);
  const showBuy = canViewFinancialMetrics(currentUser?.role);
  const [r, setR] = useState<Partial<SpecialRateRequest>>(() => ({
    direction: 'Export', serviceType: 'FCL', cargoCategory: 'General', containers: [{ type: "40'HC", count: 1 }], noOfBlsAgreed: 1,
    effectFrom: getSystemDateISO(), effectTo: '', rateType: 'Contract Rate', lines: [], ...initial,
  }));
  const [adding, setAdding] = useState<null | 'customer' | 'shipper' | 'forwarder' | 'rebate'>(null);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [decision, setDecision] = useState<Record<string, number | undefined>>({});
  const [note, setNote] = useState('');
  const set = (patch: Partial<SpecialRateRequest>) => setR(x => ({ ...x, ...patch }));
  const status = r.status || 'Open';
  const editable = status === 'Open' || status === 'Countered' || status === 'Line Counter';
  const today = getSystemDateISO();
  const blCount = (jid: string) => hbls.filter(h => h.shipmentId === jid && h.status !== 'Cancelled').length;
  const view = rateRequestView(r, today, blCount);
  const decideOk = r.id ? mayDecideRateRequest(currentUser, r, can(currentUser, 'rates.approve')) : { ok: false, why: '' };

  const heads: PickOption[] = useMemo(() => chargeMaster.map(h => ({ value: h.code, label: `${h.code} — ${h.name}` })), [chargeMaster]);
  const lines: PickOption[] = useMemo(() => carrierFilterOptions(parties as any[], shipments as any[]).map(c => ({ value: c, label: c })), [parties, shipments]);
  const people = useMemo(() => customerOptions(parties as any[]), [parties]);
  const priceState = useMemo(() => ({ tariffRates, customerRates, chargeMaster, srrs, today }), [tariffRates, customerRates, chargeMaster, srrs, today]);
  // finance only: buy rates worked out from the tariff for the lane (a request made by Sales has none stored)
  const buyMap = useMemo(() => (showBuy ? buyRatesOf(r, priceState, today) : new Map<string, number>()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [showBuy, priceState, today, r.pol, r.pod, r.fpod, r.direction, r.serviceType, r.shippingLine, r.customerId, r.cargoCategory, r.effectFrom, JSON.stringify(r.containers || [])]);
  const problems = useMemo(() => rateRequestProblems(r, { partyIds: new Set(parties.filter(p => !p.deleted_at).map(p => p.id)), heads: chargeMaster }), [r, parties, chargeMaster]);

  const fill = (quiet = false) => {
    const made = rateRequestLinesFor({
      direction: (r.direction || 'Export') as any, serviceType: r.serviceType as any, pol: r.pol, pod: r.pod, fpod: r.fpod, shippingLine: r.shippingLine,
      customerId: r.customerId, containers: r.containers || [], cargoCategory: r.cargoCategory as any, date: isoDateOf(r.effectFrom) || today,
    }, priceState, { withBuy: showBuy, newId: () => newRecordId('rrl') });
    // a line someone already typed stays; new heads are added
    const have = new Set((r.lines || []).map(l => `${l.chargeCode}|${l.containerType}`));
    const add = made.filter(l => !have.has(`${l.chargeCode}|${l.containerType}`));
    set({ lines: [...(r.lines || []), ...add] });
    if (!quiet) showToast(add.length ? 'success' : 'info', add.length ? `${add.length} line(s) from the tariff` : 'Nothing new to fill', add.length ? 'Change the rate you want to ask for on each line.' : 'The tariff has no other price for this lane and box.');
  };
  // the lines open filled from the tariff once the lane and boxes are known (never over typed lines)
  useEffect(() => {
    if (editable && !(r.lines || []).length && r.pol && r.pod && (r.containers || []).some(g => g.count > 0)) fill(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.pol, r.pod, r.direction, r.customerId, JSON.stringify(r.containers)]);

  const setLine = (id: string, patch: Partial<RateRequestLine>) => set({ lines: (r.lines || []).map(l => (l.id === id ? { ...l, ...patch } : l)) });
  const addLine = () => {
    const box = (r.containers || [])[0]?.type || '';
    set({ lines: [...(r.lines || []), { id: newRecordId('rrl'), kind: 'freight', chargeCode: '', containerType: box, basis: 'Per container (any)', currency: 'USD', requestedRate: 0, included: true }] });
  };
  const pickLineHead = (id: string, code: string) => {
    const h = chargeMaster.find(x => x.code === code);
    const freight = h?.appliesTo === 'Freight' || h?.category === 'Ocean Freight';
    setLine(id, { chargeCode: code, kind: freight ? 'freight' : 'service', ...(h?.defaultBasis ? { basis: normalizeBasis(h.defaultBasis) } : {}), ...(h?.defaultCurrency ? { currency: h.defaultCurrency } : {}) });
  };

  const save = () => { const saved = saveRateRequest(r); if (saved) { showToast('success', 'Draft saved', needsHq ? 'Send it to HQ when it is ready.' : 'Save it as approved when it is ready.'); onDone(); } };
  const send = async () => {
    setTried(true);
    if (problems.length) return;
    setBusy(true);
    try { if (await sendRateRequestToHq(r.id || '', r)) onDone(); } finally { setBusy(false); }
  };
  const decide = (action: 'approve' | 'counter' | 'reject') => {
    if (!r.id) return;
    const rates = action === 'approve' ? decision : Object.fromEntries(Object.entries(decision).filter(([, v]) => v !== undefined));
    if (decideRateRequest(r.id, action, rates, note.trim())) onDone();
  };

  const box = (i: number, patch: Partial<{ type: string; count: number }>) => set({ containers: (r.containers || []).map((g, j) => (j === i ? { ...g, ...patch } : g)) });
  const partyPick = (key: 'customerId' | 'shipperId' | 'forwarderId' | 'rebatePartyId', lab: string, who: typeof adding) => (
    <div>
      <span className={label}>{lab}</span>
      <PickList value={(r as any)[key] || ''} options={people} onChange={v => set({ [key]: v || undefined } as any)} placeholder={`Pick the ${lab.toLowerCase()}`} disabled={!editable} emptyLabel={key === 'customerId' ? undefined : 'None'} onAddNew={() => setAdding(who)} addLabel="+ Add new party" testId={`rr-${who}`} ariaLabel={lab} />
    </div>
  );

  return (
    <div className="rounded-xl border border-[#26395A] bg-[#16263F] p-3 space-y-3" data-rate-request-form>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-bold text-[#F4EFE6]">{r.id ? `Rate request ${rrLabel(r)}` : 'New rate request'}</h3>
        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#0A1628] border border-[#26395A] text-[#E88B2A]" data-rr-status>{view.tab}{view.badge ? ` · ${view.badge}` : ''}</span>
        {view.usedText && <span className="text-[11px] text-[#A8A299]" data-rr-used>{view.usedText}</span>}
        {/* 2.4: the jobs made from this request, by id (each opens its job) */}
        {jobsOfRequest(r).map(id => {
          const job = shipments.find(j => j.id === id && !(j as any).deletedAt);
          return job ? (
            <button key={id} type="button" data-rr-job={id} onClick={() => { setActiveView('shipments'); setViewParam(id); }}
              className="px-1.5 py-0.5 rounded border border-[#26395A] text-[10px] font-mono text-sky-300 hover:underline">
              Job {id}{job.bookingNo ? ` · ${job.bookingNo}` : ''}
            </button>
          ) : null;
        })}
        {r.quoteId && <span className="text-[11px] text-[#A8A299]">From quote</span>}
        {r.rejectReason && <span className="text-[11px] text-rose-300">Rejected: {r.rejectReason}</span>}
        {r.approvedBy && status !== 'Rejected' && <span className="text-[11px] text-emerald-300">Approved by {r.approvedBy} on {dateText(isoDateOf(r.approvedDate))}</span>}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
        <div className="col-span-2">{partyPick('customerId', 'Customer', 'customer')}</div>
        <div>
          <span className={label}>Direction</span>
          <select className={field} disabled={!editable} value={r.direction} onChange={e => set({ direction: e.target.value as any })}>{RATE_DIRECTIONS.map(d => <option key={d}>{d}</option>)}</select>
        </div>
        <div>
          <span className={label}>Service</span>
          <select className={field} disabled={!editable} value={r.serviceType} onChange={e => set({ serviceType: e.target.value as any })}>{RATE_SERVICES.map(d => <option key={d}>{d}</option>)}</select>
        </div>
        <div>
          <span className={label}>Rate type</span>
          <select className={field} disabled={!editable} value={r.rateType} onChange={e => set({ rateType: e.target.value as any })}>{RATE_TYPES.map(d => <option key={d}>{d}</option>)}</select>
        </div>
        <div>
          <span className={label}>Shipping line / principal</span>
          <PickList value={r.shippingLine || ''} options={lines} onChange={v => set({ shippingLine: v || undefined })} emptyLabel="Any line" disabled={!editable} ariaLabel="Shipping line" testId="rr-line" />
        </div>
        <div><span className={label}>POL</span><PortSelect value={r.pol || ''} onChange={p => set({ pol: p.code || p.name })} onClear={() => set({ pol: undefined })} disabled={!editable} ariaLabel="POL" /></div>
        <div><span className={label}>POD</span><PortSelect value={r.pod || ''} onChange={p => set({ pod: p.code || p.name })} onClear={() => set({ pod: undefined })} disabled={!editable} ariaLabel="POD" /></div>
        <div><span className={label}>FPOD (empty = POD)</span><PortSelect value={r.fpod || ''} onChange={p => set({ fpod: p.code || p.name })} onClear={() => set({ fpod: undefined })} disabled={!editable} ariaLabel="FPOD" /></div>
        {partyPick('shipperId', 'Shipper (if not the customer)', 'shipper')}
        {partyPick('forwarderId', 'Forwarder', 'forwarder')}
        <div>
          <span className={label}>Cargo</span>
          <select className={field} disabled={!editable} value={r.cargoCategory} onChange={e => set({ cargoCategory: e.target.value as any })}>{CARGO_CATEGORIES.filter(c => c !== 'Any').map(d => <option key={d}>{d}</option>)}</select>
        </div>
        <div className="col-span-2"><span className={label}>Commodity</span><input className={field} disabled={!editable} value={r.commodity || ''} onChange={e => set({ commodity: e.target.value })} /></div>
        <div><span className={label}>HS code</span><HsCodeInput value={r.hsCode || ''} onChange={code => set({ hsCode: code })} className={field} /></div>
        <div><span className={label}>Valid from</span><input type="date" className={field} disabled={!editable} value={isoDateOf(r.effectFrom)} onChange={e => set({ effectFrom: e.target.value })} /></div>
        <div><span className={label}>Valid to</span><input type="date" className={field} disabled={!editable} value={isoDateOf(r.effectTo)} onChange={e => set({ effectTo: e.target.value })} /></div>
        <div><span className={label}>BLs agreed</span><input type="number" min={1} className={`${field} text-right`} disabled={!editable} value={r.noOfBlsAgreed ?? ''} onChange={e => set({ noOfBlsAgreed: Number(e.target.value) })} data-rr-bls /></div>
      </div>

      <div>
        <span className={label}>Boxes</span>
        <div className="flex flex-wrap gap-2 items-center">
          {(r.containers || []).map((g, i) => (
            <div key={i} className="flex items-center gap-1">
              <select className={`${field} w-24`} disabled={!editable} value={g.type} onChange={e => box(i, { type: e.target.value })} aria-label="Box type">{BOX_TYPES.map(t => <option key={t}>{t}</option>)}</select>
              <input type="number" min={0} className={`${field} w-16 text-right`} disabled={!editable} value={g.count} onChange={e => box(i, { count: Number(e.target.value) })} aria-label="How many" />
              {editable && <button type="button" onClick={() => set({ containers: (r.containers || []).filter((_, j) => j !== i) })} className="p-1 text-[#A8A299]" aria-label="Remove box"><Trash2 className="w-3 h-3" /></button>}
            </div>
          ))}
          {editable && <button type="button" onClick={() => set({ containers: [...(r.containers || []), { type: "20'GP", count: 1 }] })} className="text-[11px] text-[#E88B2A]">+ Box type</button>}
        </div>
      </div>

      <div className="overflow-x-auto">
        <div className="flex items-center justify-between mb-1">
          <span className="text-[11px] font-bold text-[#F4EFE6]">Rates asked</span>
          {editable && (
            <div className="flex gap-2">
              <button type="button" data-rr-fill onClick={() => fill()} className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#26395A] text-[11px] text-[#F4EFE6]"><Wand2 className="w-3 h-3" />Fill from tariff</button>
              <button type="button" onClick={addLine} className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#26395A] text-[11px] text-[#F4EFE6]"><Plus className="w-3 h-3" />Line</button>
            </div>
          )}
        </div>
        <table className="w-full text-[11px]" data-rr-lines>
          <thead className="text-[#A8A299]">
            <tr className="text-left">
              <th className="p-1">In</th><th className="p-1">Charge</th><th className="p-1">Box</th><th className="p-1">Basis</th><th className="p-1">Cur</th>
              <th className="p-1 text-right">Tariff</th><th className="p-1 text-right">Customer now</th><th className="p-1 text-right">Asked</th><th className="p-1 text-right">Diff</th>
              <th className="p-1 text-right hidden sm:table-cell">Market</th>
              {showBuy && <><th className="p-1 text-right">Buy</th><th className="p-1 text-right">Margin</th></>}
              {(status === 'Countered' || status === 'Line Counter') && <th className="p-1 text-right">HQ counter</th>}
              {status === 'Approved' || status === 'Utilised' ? <th className="p-1 text-right">Approved</th> : null}
              {decideOk.ok && <th className="p-1 text-right">Approve at</th>}
              {editable && <th />}
            </tr>
          </thead>
          <tbody>
            {(r.lines || []).length === 0 && <tr><td colSpan={12} className="p-2 text-[#A8A299]" data-rr-lines-empty>No lines yet. Pick the lane and boxes (the tariff fills the lines), or add a line.</td></tr>}
            {(r.lines || []).map(l => {
              const diff = lineDifference(l);
              const buy = showBuy ? (l.buyRate ?? buyMap.get(buyKey(l))) : undefined;
              const margin = showBuy ? lineMargin({ ...l, buyRate: buy }) : null;
              return (
                <tr key={l.id} className="border-t border-[#26395A]" data-rr-line={l.chargeCode}>
                  <td className="p-1"><input type="checkbox" disabled={!editable || l.kind === 'freight'} checked={l.included !== false} onChange={e => setLine(l.id, { included: e.target.checked })} aria-label="Included" title={l.kind === 'freight' ? 'Freight is always asked' : 'Included in the rate'} /></td>
                  <td className="p-1 min-w-[120px]">{editable ? <PickList value={l.chargeCode} options={heads} onChange={v => pickLineHead(l.id, v)} placeholder="Head" ariaLabel="Charge head" /> : l.chargeCode}</td>
                  <td className="p-1">{editable && isContainerBasis(normalizeBasis(l.basis)) ? <select className={`${field} w-24 min-w-[88px]`} value={l.containerType} onChange={e => setLine(l.id, { containerType: e.target.value })}>{BOX_TYPES.map(t => <option key={t}>{t}</option>)}</select> : (l.containerType || '—')}</td>
                  <td className="p-1">{editable ? <select className={`${field} w-28`} value={l.basis} onChange={e => setLine(l.id, { basis: e.target.value })}>{CHARGE_BASES.map(b => <option key={b}>{b}</option>)}</select> : l.basis}</td>
                  <td className="p-1">{editable ? <select className={`${field} w-20 min-w-[76px]`} value={l.currency} onChange={e => setLine(l.id, { currency: e.target.value })}>{CURRENCIES.map(c => <option key={c}>{c}</option>)}</select> : l.currency}</td>
                  <td className="p-1 text-right font-mono">{num(l.tariffRate)}</td>
                  <td className="p-1 text-right font-mono">{num(l.customerRate)}</td>
                  <td className="p-1 text-right">{editable ? <input type="number" min={0} className={`${field} w-24 text-right font-mono`} value={l.requestedRate ?? ''} onChange={e => setLine(l.id, { requestedRate: e.target.value === '' ? ('' as any) : Number(e.target.value) })} data-rr-ask /> : <span className="font-mono">{num(l.requestedRate)}</span>}</td>
                  <td className={`p-1 text-right font-mono ${diff !== null && diff < 0 ? 'text-amber-300' : 'text-[#A8A299]'}`}>{diff === null ? '—' : (diff > 0 ? '+' : '') + num(diff)}</td>
                  <td className="p-1 text-right hidden sm:table-cell">{editable ? <input type="number" min={0} className={`${field} w-20 text-right font-mono`} value={l.marketRate ?? ''} onChange={e => setLine(l.id, { marketRate: e.target.value === '' ? undefined : Number(e.target.value) })} aria-label="Market rate" /> : num(l.marketRate)}</td>
                  {showBuy && <><td className="p-1 text-right font-mono" data-rr-buy>{num(buy)}</td><td className={`p-1 text-right font-mono ${margin !== null && margin < 0 ? 'text-rose-300' : ''}`}>{margin === null ? '—' : num(margin)}</td></>}
                  {(status === 'Countered' || status === 'Line Counter') && <td className="p-1 text-right font-mono text-amber-300">{num(l.counterRate)}</td>}
                  {status === 'Approved' || status === 'Utilised' ? <td className="p-1 text-right font-mono text-emerald-300">{l.included === false ? '—' : num(l.approvedRate)}</td> : null}
                  {decideOk.ok && <td className="p-1 text-right">{l.included === false ? '—' : <input type="number" min={0} className={`${field} w-24 text-right font-mono`} placeholder={String(l.requestedRate)} value={decision[l.id] ?? ''} onChange={e => setDecision(d => ({ ...d, [l.id]: e.target.value === '' ? undefined : Number(e.target.value) }))} data-rr-approve-at aria-label="Approve at" />}</td>}
                  {editable && <td className="p-1"><button type="button" onClick={() => set({ lines: (r.lines || []).filter(x => x.id !== l.id) })} className="p-1 text-[#A8A299]" aria-label="Remove line"><Trash2 className="w-3 h-3" /></button></td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div><span className={label}>Rebate amount (optional)</span><input type="number" min={0} className={`${field} text-right`} disabled={!editable} value={r.rebate?.amount ?? ''} onChange={e => set({ rebate: e.target.value === '' ? undefined : { currency: 'USD', basis: 'Per container (any)', ...(r.rebate || {}), amount: Number(e.target.value) } })} /></div>
        <div><span className={label}>Rebate currency</span><select className={field} disabled={!editable || !r.rebate} value={r.rebate?.currency || 'USD'} onChange={e => r.rebate && set({ rebate: { ...r.rebate, currency: e.target.value } })}>{CURRENCIES.map(c => <option key={c}>{c}</option>)}</select></div>
        <div><span className={label}>Rebate basis</span><select className={field} disabled={!editable || !r.rebate} value={r.rebate?.basis || 'Per container (any)'} onChange={e => r.rebate && set({ rebate: { ...r.rebate, basis: e.target.value } })}>{CHARGE_BASES.map(b => <option key={b}>{b}</option>)}</select></div>
        {partyPick('rebatePartyId', 'Rebate party', 'rebate')}
        <div className="col-span-2 sm:col-span-4"><span className={label}>Remarks</span><input className={field} disabled={!editable} value={r.remarks || ''} onChange={e => set({ remarks: e.target.value })} /></div>
      </div>

      {tried && problems.length > 0 && <p className="text-[11px] text-rose-400" data-rr-problem>{problems[0]}</p>}
      {editable && <p className="text-[10px] text-[#A8A299]" data-rr-mode={needsHq ? 'hq' : 'direct'}>{needsHq ? 'Rate approval is on: Send to HQ, and a person with "Approve a rate request" decides it.' : 'Rate approval is off for your company: a complete request is approved when you save it, and its customer rates are made at once. (Settings > Approval chains)'}</p>}
      {decideOk.ok && (
        <div className="rounded-lg border border-amber-800/60 bg-amber-950/20 p-2 space-y-2" data-rr-decide>
          <p className="text-[11px] text-amber-200">HQ decision. "Approve at" is empty = approve as asked. Approving makes customer rates for {(r as any).bookingParty || 'the customer'} from {dateText(isoDateOf(r.effectFrom))} to {dateText(isoDateOf(r.effectTo))}.</p>
          <input className={field} placeholder="Note or reason (a reason is needed to reject)" value={note} onChange={e => setNote(e.target.value)} data-rr-note />
          <div className="flex flex-wrap gap-2 justify-end">
            <button type="button" data-rr-reject onClick={() => decide('reject')} className="px-3 py-1.5 rounded bg-rose-950 border border-rose-800 text-rose-300 text-xs font-bold">Reject</button>
            <button type="button" data-rr-counter onClick={() => decide('counter')} className="px-3 py-1.5 rounded border border-amber-700 text-amber-300 text-xs font-bold">Counter with these rates</button>
            <button type="button" data-rr-approve onClick={() => decide('approve')} className="px-3 py-1.5 rounded bg-emerald-600 text-white text-xs font-bold">Approve</button>
          </div>
        </div>
      )}
      {!decideOk.ok && status === 'Submitted' && decideOk.why && <p className="text-[11px] text-[#A8A299]" data-rr-why>{decideOk.why}</p>}

      <div className="flex flex-wrap gap-2 justify-end">
        <button type="button" onClick={onDone} className="px-3 py-1.5 rounded border border-[#26395A] text-xs text-[#A8A299]">Close</button>
        {(status === 'Countered' || status === 'Line Counter') && (
          <button type="button" onClick={() => setR(x => acceptCounter(x as SpecialRateRequest))} className="px-3 py-1.5 rounded border border-amber-700 text-amber-300 text-xs font-bold" data-rr-accept-counter>Take HQ's rates</button>
        )}
        {editable && <button type="button" onClick={save} className="px-3 py-1.5 rounded border border-[#26395A] text-xs text-[#F4EFE6]" data-rr-save>Save draft</button>}
        {editable && <button type="button" onClick={send} disabled={busy || (tried && problems.length > 0)} className="px-3 py-1.5 rounded bg-[#E88B2A] text-[#0A1628] text-xs font-bold disabled:opacity-50" data-rr-send>{busy ? 'Saving…' : needsHq ? 'Send to HQ' : 'Save (approved)'}</button>}
        {(status === 'Approved') && (() => {
          const b = canBookFrom(r, today, blCount);
          return (
            <button type="button" data-rr-book disabled={!b.ok} title={b.why || undefined}
              onClick={() => { openBookingFromRateRequest(srrs.find(x => x.id === r.id) || (r as SpecialRateRequest)); setActiveView('shipments'); onDone(); }}
              className="px-3 py-1.5 rounded bg-emerald-600 text-white text-xs font-bold disabled:opacity-40">Make booking</button>
          );
        })()}
      </div>
      {!editable && askedLines(r).length > 0 && <p className="text-[10px] text-[#6E6A64]">{laneText(r)} · {askedLines(r).length} line(s) · valid {dateText(isoDateOf(r.effectFrom))} to {dateText(isoDateOf(r.effectTo))}</p>}

      {adding && (
        <QuickTradePartyModal isOpen onClose={() => setAdding(null)} addParty={addParty as any} defaultType="Shipper"
          onPartyCreated={p => { set({ [adding === 'customer' ? 'customerId' : adding === 'shipper' ? 'shipperId' : adding === 'forwarder' ? 'forwarderId' : 'rebatePartyId']: p.id } as any); setAdding(null); }} />
      )}
    </div>
  );
};
