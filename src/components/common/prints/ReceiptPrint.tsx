import React from 'react';
import type { ReceiptPrintModel } from '../../../lib/invoicePayments';
import type { HeaderBandModel } from '../../../lib/manifestPrintModels';
import { DocCard, DocFooter, DocHeaderBand, DocStrip } from './ManifestParts';

const inr = (n: number) => `₹${(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Fix 9 C13: payment receipt for one receipt entry on an invoice. Only what was recorded; "—" for the rest. */
export const ReceiptPrint: React.FC<{ m: ReceiptPrintModel; header: HeaderBandModel; firm: { registeredAddress?: string; gstin?: string } }> = ({ m, header, firm }) => (
  <div data-doc="receipt" className="relative font-sans text-[10px] bg-white text-zinc-950">
    <DocHeaderBand header={header} kicker="ACCOUNTS" title="PAYMENT RECEIPT" regLine={[firm.registeredAddress, firm.gstin ? `GSTIN ${firm.gstin}` : ''].filter(Boolean).join(' · ')} />
    <DocStrip
      items={[
        { label: 'RECEIPT NO', value: m.receiptNo, mono: true },
        { label: 'DATE', value: m.date },
        { label: 'MODE', value: m.mode },
        { label: 'UTR / CHEQUE', value: m.utr, mono: true },
      ]}
    />
    {m.reversed && (
      <div className="mx-6 mt-3 p-2 border-2 border-rose-700 text-rose-800 font-bold text-center" data-receipt-reversed>{m.reversed}</div>
    )}
    <div className="px-6 py-3 space-y-2">
      <DocCard caption="Received from"><p className="font-bold" data-receipt-party>{m.partyName}</p>{m.partyGstin && <p className="font-mono">GSTIN {m.partyGstin}</p>}</DocCard>
      <table className="w-full border border-zinc-300 text-[10px]" data-receipt-lines>
        <thead className="bg-zinc-100 text-zinc-700">
          <tr>
            <th className="p-1.5 text-left border-r border-zinc-300">Against invoice</th>
            <th className="p-1.5 text-left border-r border-zinc-300">Invoice date</th>
            <th className="p-1.5 text-right border-r border-zinc-300">Invoice total</th>
            <th className="p-1.5 text-right border-r border-zinc-300">Amount received</th>
            <th className="p-1.5 text-right">TDS deducted</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="p-1.5 font-mono font-bold border-r border-zinc-300">{m.invoiceNumber}</td>
            <td className="p-1.5 border-r border-zinc-300">{m.invoiceDate}</td>
            <td className="p-1.5 text-right font-mono border-r border-zinc-300">{inr(m.invoiceTotal)}</td>
            <td className="p-1.5 text-right font-mono font-bold border-r border-zinc-300" data-receipt-amount>{inr(m.amount)}</td>
            <td className="p-1.5 text-right font-mono">{m.tds > 0 ? inr(m.tds) : '—'}</td>
          </tr>
        </tbody>
      </table>
      <div className="grid grid-cols-3 gap-2">
        <DocCard caption="Received in (bank)"><p>{m.bank}</p></DocCard>
        <DocCard caption="Balance on invoice now"><p className="font-mono font-bold">{inr(m.balanceAfter)}</p></DocCard>
        <DocCard caption="Recorded by"><p>{m.recordedBy || '—'}</p></DocCard>
      </div>
      {m.note && <DocCard caption="Note"><p>{m.note}</p></DocCard>}
      <div className="grid grid-cols-2 gap-2 pt-4">
        <div />
        <div className="border border-zinc-300 rounded h-16 p-1.5 flex items-end">
          <span className="text-[8.5px] text-zinc-500 uppercase tracking-wider">For the company (authorised signatory)</span>
        </div>
      </div>
    </div>
    <DocFooter docId={m.receiptNo} middle="Payment Receipt" />
  </div>
);

export default ReceiptPrint;
