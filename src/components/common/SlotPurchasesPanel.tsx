import { useState } from 'react';
import { Shipment, SlotPurchase, Party, User } from '../../types';
import { can, cannotReason } from '../../utils/rbac';
import { slotPurchaseInr, jobSlotTeu, jobTeuUsed } from '../../lib/slotPurchases';
import { getEffectiveJobRoe } from '../../lib/jobPnl';
import { formatINR } from '../../utils/formatters';
import { formatDateStandard, getSystemDate } from '../../utils/systemClock';
import { Plus, Trash2, Boxes } from 'lucide-react';

interface Props {
  shipment: Shipment;
  parties: Party[];
  currentUser: User;
  tenantDefaultRoe: number;
  onChange: (slotPurchases: SlotPurchase[]) => void;
}

/**
 * D19: slot / co-loading purchases on a job. Records each slot bought from a line or NVOCC with TEU, cost/TEU,
 * currency and reference; the cost flows into the job P&L (jobPnl reads shipment.slotPurchases). Role-gated on slot.edit.
 */
export function SlotPurchasesPanel({ shipment, parties, currentUser, tenantDefaultRoe, onChange }: Props) {
  const roe = getEffectiveJobRoe(shipment, tenantDefaultRoe);
  const list = shipment.slotPurchases || [];
  const allowed = can(currentUser, 'slot.edit');
  const why = allowed ? '' : cannotReason(currentUser, 'slot.edit');

  const [open, setOpen] = useState(false);
  const [soldByPartyId, setSoldByPartyId] = useState('');
  const [soldByName, setSoldByName] = useState('');
  const [teu, setTeu] = useState('');
  const [costPerTeu, setCostPerTeu] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [reference, setReference] = useState('');

  const teuBought = jobSlotTeu(shipment);
  const teuUsed = jobTeuUsed(shipment as any);
  const totalCost = list.reduce((s, sp) => s + slotPurchaseInr(sp, roe), 0);

  const reset = () => { setSoldByPartyId(''); setSoldByName(''); setTeu(''); setCostPerTeu(''); setCurrency('USD'); setReference(''); setOpen(false); };

  const add = () => {
    const name = soldByPartyId ? (parties.find(p => p.id === soldByPartyId)?.name || soldByName) : soldByName.trim();
    const teuN = Number(teu), costN = Number(costPerTeu);
    if (!name || !(teuN > 0) || !(costN > 0)) return;
    const sp: SlotPurchase = {
      id: `slot-${Date.now()}`,
      soldByName: name,
      soldByPartyId: soldByPartyId || undefined,
      teu: teuN,
      costPerTeu: costN,
      currency: currency || 'INR',
      reference: reference.trim() || undefined,
      date: formatDateStandard(getSystemDate()),
      roe: String(currency).toUpperCase() !== 'INR' ? roe : undefined,
    };
    onChange([...(shipment.slotPurchases || []), sp]);
    reset();
  };

  const remove = (id: string) => onChange((shipment.slotPurchases || []).filter(s => s.id !== id));

  return (
    <div className="p-3 rounded-lg border border-[#26395A] bg-[#0D1B2E]" data-slot-panel>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="font-bold text-xs text-[#F4EFE6] flex items-center gap-1.5">
          <Boxes className="w-4 h-4 text-[#E88B2A]" />
          Slot / Co-loading Purchases
        </span>
        <div className="flex items-center gap-3 text-[11px] text-[#A8A299]">
          <span data-slot-bought>Bought: <strong className="text-[#F4EFE6]">{teuBought} TEU</strong></span>
          <span data-slot-used>Used: <strong className="text-[#F4EFE6]">{teuUsed} TEU</strong></span>
          <span>Cost: <strong className="text-[#F4EFE6]">{formatINR(totalCost)}</strong></span>
        </div>
      </div>

      {list.length === 0 ? (
        <p className="text-[11px] text-[#6E6A64] mt-2" data-slot-empty>No slots bought for this job yet.</p>
      ) : (
        <div className="mt-2 space-y-1">
          {list.map(sp => (
            <div key={sp.id} className="flex items-center justify-between gap-2 text-[11px] bg-[#16263F] border border-[#26395A] rounded px-2 py-1">
              <span className="text-[#F4EFE6]">
                {sp.soldByName} · {sp.teu} TEU @ {sp.currency} {sp.costPerTeu.toLocaleString('en-IN')}/TEU
                {sp.reference ? ` · ${sp.reference}` : ''} · <span className="text-[#A8A299]">{formatINR(slotPurchaseInr(sp, roe))}</span>
              </span>
              <button
                type="button"
                disabled={!allowed}
                title={why || 'Remove this slot purchase'}
                onClick={() => remove(sp.id)}
                className="text-rose-300 hover:text-rose-200 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {!open ? (
        <button
          type="button"
          disabled={!allowed}
          title={why || 'Record a slot bought from a line or NVOCC'}
          onClick={() => setOpen(true)}
          data-slot-add
          className="mt-2 flex items-center gap-1 px-2.5 py-1 rounded bg-[#16263F] hover:bg-[#1D3251] text-[#E88B2A] border border-[#26395A] font-semibold text-[11px] disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Plus className="w-3.5 h-3.5" /> Add slot purchase
        </button>
      ) : (
        <div className="mt-2 grid grid-cols-2 sm:grid-cols-6 gap-1.5" data-slot-form>
          <select value={soldByPartyId} onChange={e => setSoldByPartyId(e.target.value)} className="col-span-2 bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[11px] text-[#F4EFE6]">
            <option value="">Line / NVOCC (pick party)…</option>
            {parties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <input value={soldByName} onChange={e => setSoldByName(e.target.value)} placeholder="or type name" className="col-span-2 bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[11px] text-[#F4EFE6]" disabled={Boolean(soldByPartyId)} />
          <input value={teu} onChange={e => setTeu(e.target.value)} type="number" min="0" placeholder="TEU" className="bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[11px] text-[#F4EFE6]" />
          <input value={costPerTeu} onChange={e => setCostPerTeu(e.target.value)} type="number" min="0" placeholder="Cost/TEU" className="bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[11px] text-[#F4EFE6]" />
          <select value={currency} onChange={e => setCurrency(e.target.value)} className="bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[11px] text-[#F4EFE6]">
            {['USD', 'INR', 'EUR', 'AED', 'GBP', 'SGD', 'CNY'].map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <input value={reference} onChange={e => setReference(e.target.value)} placeholder="Reference" className="col-span-2 bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[11px] text-[#F4EFE6]" />
          <div className="col-span-2 sm:col-span-6 flex gap-1.5">
            <button type="button" onClick={add} className="px-3 py-1 rounded bg-emerald-600 text-white font-bold text-[11px]">Save</button>
            <button type="button" onClick={reset} className="px-3 py-1 rounded bg-[#16263F] text-[#A8A299] border border-[#26395A] font-semibold text-[11px]">Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
