/**
 * Fix 9 C15: D&D billing in Container Control and on the job's D&D card.
 *  - useDdBilling(): the billing state of a box ("To bill: Rs X" / "Billed") and the "Create D&D invoice" action, from the
 *    same computeDnD clocks the fleet rows use. The action opens the normal Create Invoice form prefilled; nothing is saved
 *    until the user saves it.
 *  - DdBoxesToBill: every box (live or finished job) with D&D not billed yet.
 *  - DdInvoicesList: the company's real D&D invoices (linked to the box by ddContainerNumber).
 */
import React, { useMemo } from 'react';
import { FileText } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { usePermission } from '../../utils/usePermission';
import { formatDateStandard } from '../../utils/systemClock';
import { buildActiveFleetContainers } from '../../lib/containerFleet';
import { ddBillingClocks, ddBillingText, ddBoxBilling, ddBoxesToBill, ddInvoiceDraft, ddInvoiceList, type DdBoxBilling } from '../../lib/ddInvoice';

type Rec = Record<string, any>;

export function useDdBilling() {
  const { shipments, ddTariffs, invoices, sailings, chargeMaster, openDdInvoice, showToast } = useApp();
  const perm = usePermission();
  const billingFor = (row: Rec): DdBoxBilling =>
    ddBoxBilling(row, ddBillingClocks(row, shipments as any[], ddTariffs, { sailings: sailings as any[] }), invoices as any[]);
  const create = (row: Rec, billing?: DdBoxBilling) => {
    const b = billing || billingFor(row);
    const job = (shipments as any[]).find(s => s.id === row.shipmentId);
    const draft = ddInvoiceDraft(row, job, b, chargeMaster as any[]);
    if (!draft && b.blockedReason) { showToast('error', 'D&D rate in USD', b.blockedReason); return; }
    if (!draft) {
      showToast('info', 'Nothing to bill', `${row.containerNumber}: no D&D days left to bill${b.billedUpTo ? ` (billed up to ${formatDateStandard(b.billedUpTo)})` : ''}.`);
      return;
    }
    openDdInvoice(draft);
  };
  const buttonState = (b: DdBoxBilling) => {
    const why = perm.why('dd.createInvoice');
    if (why) return { disabled: true, title: why };
    if (b.blockedReason) return { disabled: true, title: b.blockedReason };
    if (b.toBill <= 0) return { disabled: true, title: b.billed ? 'All D&D days on this box are billed' : 'No D&D charge to bill on this box' };
    return { disabled: false, title: `Create a D&D invoice for ${b.lines.reduce((s, l) => s + l.days, 0)} day(s)` };
  };
  return { billingFor, create, buttonState, text: ddBillingText };
}

/** The "Create D&D invoice" button (shown disabled with the reason when not allowed or nothing to bill). */
export const CreateDdInvoiceButton: React.FC<{ row: Rec; billing?: DdBoxBilling; compact?: boolean }> = ({ row, billing, compact }) => {
  const dd = useDdBilling();
  const b = billing || dd.billingFor(row);
  const st = dd.buttonState(b);
  return (
    <button
      type="button"
      data-dd-create-invoice={row.containerNumber}
      disabled={st.disabled}
      title={st.title}
      onClick={() => dd.create(row, b)}
      className={`${compact ? 'p-1.5' : 'px-2.5 py-1'} rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 border border-amber-600 text-xs font-bold whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1`}
    >
      <FileText className="w-3.5 h-3.5" />
      {!compact && 'Create D&D invoice'}
    </button>
  );
};

export const DdBoxesToBill: React.FC = () => {
  const { shipments, managedContainers, ddTariffs, mbls, hbls, sailings, invoices } = useApp();
  const rows = useMemo(() => {
    const jobs = (shipments as any[]).filter(s => !s.deleted_at && !s.deletedAt && String(s.status || '').toLowerCase() !== 'cancelled');
    const fleet = buildActiveFleetContainers(jobs as any, managedContainers, ddTariffs, mbls as any[], hbls as any[], sailings as any[]);
    return ddBoxesToBill(fleet as any[], shipments as any[], ddTariffs, invoices as any[], { sailings: sailings as any[] }).map(b => ({ b, row: fleet.find(f => f.containerNumber === b.containerNumber)! }));
  }, [shipments, managedContainers, ddTariffs, mbls, hbls, sailings, invoices]);
  const total = rows.reduce((s, r) => s + r.b.toBill, 0);
  return (
    <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden" data-dd-boxes-to-bill>
      <div className="p-4 border-b border-[#1C2D4A] bg-[#16263F] flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-bold text-xs text-[#F4EFE6] uppercase tracking-wider">Boxes to bill (D&amp;D)</h3>
          <p className="text-[10px] text-[#A8A299]">Every box with detention / demurrage days not invoiced yet, from the same D&amp;D clock as the fleet. Nothing is created automatically.</p>
        </div>
        <span className="font-mono font-bold text-amber-300">{rows.length} box{rows.length === 1 ? '' : 'es'} · ₹{total.toLocaleString('en-IN')}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs min-w-[820px]">
          <thead className="bg-[#16263F]/50 text-[#A8A299] text-[10px] font-bold border-b border-[#26395A]">
            <tr>
              <th className="p-3">Container</th>
              <th className="p-3">Job</th>
              <th className="p-3">Days to bill</th>
              <th className="p-3">Billed up to</th>
              <th className="p-3 text-right">To bill (INR)</th>
              <th className="p-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1C2D4A] font-mono">
            {rows.length === 0 && (
              <tr><td colSpan={6} className="p-4 text-center font-sans text-[11px] text-[#6E6A64]">No D&amp;D left to bill. Boxes appear here once a clock passes its free days and a D&amp;D rate is set.</td></tr>
            )}
            {rows.map(({ b, row }) => (
              <tr key={b.containerNumber} data-dd-bill-row={b.containerNumber}>
                <td className="p-3 font-bold text-[#E88B2A]">{b.containerNumber}</td>
                <td className="p-3 text-[#F4EFE6]">{b.shipmentId}</td>
                <td className="p-3 font-sans text-[#A8A299]">{b.lines.map(l => <span key={`${l.label}-${l.fromIso}`} className="block">{l.description}</span>)}</td>
                <td className="p-3 text-[#A8A299]">{b.billedUpTo ? formatDateStandard(b.billedUpTo) : '—'}</td>
                <td className="p-3 text-right font-bold text-amber-300">₹{b.toBill.toLocaleString('en-IN')}</td>
                <td className="p-3 text-right font-sans"><CreateDdInvoiceButton row={row} billing={b} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const DdInvoicesList: React.FC = () => {
  const { invoices, setActivePrintDoc } = useApp();
  const list = useMemo(() => ddInvoiceList(invoices as any[]), [invoices]);
  return (
    <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden" data-dd-invoices>
      <div className="p-4 border-b border-[#1C2D4A] bg-[#16263F]">
        <h3 className="font-bold text-xs text-[#F4EFE6] uppercase tracking-wider">D&amp;D invoices</h3>
        <p className="text-[10px] text-[#A8A299]">Invoices created from the D&amp;D clock (also in Invoicing &amp; GST). A cancelled invoice frees its days again.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs min-w-[820px]">
          <thead className="bg-[#16263F]/50 text-[#A8A299] text-[10px] font-bold border-b border-[#26395A]">
            <tr>
              <th className="p-3">Invoice #</th>
              <th className="p-3">Bill to</th>
              <th className="p-3">Container</th>
              <th className="p-3">Days billed</th>
              <th className="p-3 text-right">Total (INR)</th>
              <th className="p-3">Status</th>
              <th className="p-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1C2D4A] font-mono">
            {list.length === 0 && (
              <tr><td colSpan={7} className="p-4 text-center font-sans text-[11px] text-[#6E6A64]">No D&amp;D invoices yet.</td></tr>
            )}
            {list.map(inv => (
              <tr key={inv.id} data-dd-invoice-row={inv.invoiceNumber}>
                <td className="p-3 font-bold text-[#E88B2A]">{inv.invoiceNumber}</td>
                <td className="p-3 font-sans text-[#F4EFE6]">{inv.billToPartyName}</td>
                <td className="p-3 text-[#F4EFE6]">{inv.ddContainerNumber}</td>
                <td className="p-3 text-[#A8A299]">{formatDateStandard(inv.ddFrom)} to {formatDateStandard(inv.ddTo)}</td>
                <td className="p-3 text-right font-bold text-emerald-400">₹{Number(inv.grandTotal || 0).toLocaleString('en-IN')}</td>
                <td className="p-3 font-sans">
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${inv.status === 'Cancelled' ? 'bg-zinc-900 text-zinc-400 border-zinc-700' : inv.status === 'Paid' ? 'bg-emerald-950 text-emerald-300 border-emerald-800' : 'bg-amber-950 text-amber-300 border-amber-800'}`}>{inv.status}</span>
                </td>
                <td className="p-3 text-right font-sans">
                  <button type="button" onClick={() => setActivePrintDoc({ type: 'INVOICE', data: inv })} className="px-2.5 py-1 rounded bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] text-xs font-bold">View Invoice</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

/** The job's D&D card: per box, what is left to bill and the "Create D&D invoice" button. */
export const JobDdBilling: React.FC<{ jobId: string }> = ({ jobId }) => {
  const { shipments, managedContainers, ddTariffs, mbls, hbls, sailings } = useApp();
  const dd = useDdBilling();
  const rows = useMemo(() => {
    const job = (shipments as any[]).filter(s => s.id === jobId);
    return buildActiveFleetContainers(job as any, managedContainers, ddTariffs, mbls as any[], hbls as any[], sailings as any[]).filter(r => String(r.containerNumber || '').trim());
  }, [jobId, shipments, managedContainers, ddTariffs, mbls, hbls, sailings]);
  if (rows.length === 0) return null;
  return (
    <div className="mt-3 pt-2.5 border-t border-[#1C2D4A] space-y-1.5" data-job-dd-billing>
      <span className="text-[10px] font-bold uppercase tracking-wider text-[#A8A299] block">D&amp;D billing</span>
      {rows.map(r => {
        const b = dd.billingFor(r);
        const txt = dd.text(b);
        return (
          <div key={r.id} className="flex items-center justify-between gap-2 font-mono text-[11px]">
            <span className="text-[#F4EFE6]">{r.containerNumber}</span>
            <span className={b.toBill > 0 ? 'text-amber-300 font-bold' : 'text-[#A8A299]'}>{txt || 'Nothing to bill'}</span>
            <CreateDdInvoiceButton row={r} billing={b} compact />
          </div>
        );
      })}
    </div>
  );
};
