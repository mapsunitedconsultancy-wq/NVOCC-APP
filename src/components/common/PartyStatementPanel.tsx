import { askText } from '../../lib/questionDialog';
import { copyText } from '../../lib/copyText';
import React, { useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { formatINR } from '../../utils/formatters';
import { getPrimaryBankAccount } from '../../lib/tenantPrintGate';
import { getNow } from '../../lib/time';
import { customerStatementDoc } from '../../lib/statementDoc';
import { buildStatement, fyIsoRange, reminderText, type StatementParty } from '../../lib/customerStatement';
import { formatDateStandard } from '../../utils/systemClock';

/**
 * Fix 9 C12: a customer's statement of account (Party Master > Statement tab, Invoicing > Outstanding > Statement).
 * Read-only: nothing here changes an invoice or a receipt.
 */
export const PartyStatementPanel: React.FC<{ party: StatementParty }> = ({ party }) => {
  const { invoices, firmDetails, setActivePrintDoc, showToast, openingBalances } = useApp();
  const today = getNow();
  const fy = fyIsoRange(today);
  const [from, setFrom] = useState(fy.from);
  const [to, setTo] = useState(fy.to);
  const st = useMemo(() => buildStatement(invoices as any[], party, { from: from || '0000-01-01', to: to || '9999-12-31' }, today, openingBalances),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [invoices, party.id, party.name, from, to, openingBalances]);
  const bank = getPrimaryBankAccount(firmDetails as any) as any;
  const firmName = firmDetails?.legalName || firmDetails?.tradeName || '';

  const openPdf = () => setActivePrintDoc(customerStatementDoc(invoices as any[], party, bank, today, openingBalances, { from, to }) as any);

  const copyReminder = async () => {
    const text = reminderText(st, { name: firmName, bank }, today);
    if (!text) { showToast('info', 'Nothing open', `${party.name} has no open invoice.`); return; }
    if (await copyText(text)) showToast('success', 'Reminder copied', 'Paste it into your email or WhatsApp. Nothing was sent.');
    else await askText({ title: 'Copy the reminder text', message: 'This browser did not allow copying. Select the text and copy it yourself. Nothing was sent.', confirmLabel: 'Done', cancelLabel: 'Close', input: { label: 'Reminder', initial: text, multiline: true, readOnly: true } });
  };

  const money = (n: number) => (n ? formatINR(n) : '—');

  return (
    <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3 text-xs" data-party-statement>
      <div className="flex flex-wrap items-end justify-between gap-2 pb-2 border-b border-[#1C2D4A]">
        <div>
          <span className="font-bold text-sm text-[#F4EFE6]">Statement of account: {party.name}</span>
          <p className="text-[11px] text-[#A8A299]">Invoices and debit notes are debits; credit notes and receipts are credits. Read-only.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-[#A8A299]">From <input type="date" data-statement-from value={from} onChange={e => setFrom(e.target.value)} className="ml-1 bg-[#16263F] border border-[#26395A] rounded px-1.5 py-0.5 text-[#F4EFE6]" /></label>
          <label className="text-[#A8A299]">To <input type="date" data-statement-to value={to} onChange={e => setTo(e.target.value)} className="ml-1 bg-[#16263F] border border-[#26395A] rounded px-1.5 py-0.5 text-[#F4EFE6]" /></label>
          <button type="button" data-statement-pdf onClick={openPdf} className="px-2.5 py-1 rounded-lg bg-[#E88B2A] text-[#0A1628] font-bold">Statement PDF</button>
          <button type="button" data-statement-reminder onClick={copyReminder} className="px-2.5 py-1 rounded-lg bg-[#16263F] border border-[#26395A] text-emerald-300 font-bold">Copy reminder text</button>
        </div>
      </div>

      {st.alsoBilledAs.length > 0 && (
        <p className="text-[11px] text-amber-300" data-statement-also>Also billed as: {st.alsoBilledAs.join(', ')}. These invoices are not in this statement; check if they are the same customer.</p>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead className="bg-[#16263F] text-[#A8A299] text-[10px] uppercase">
            <tr>
              <th className="p-2">Date</th><th className="p-2">Type</th><th className="p-2">Ref</th><th className="p-2">Details</th>
              <th className="p-2 text-right">Debit (₹)</th><th className="p-2 text-right">Credit (₹)</th><th className="p-2 text-right">Balance (₹)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1C2D4A] font-mono">
            <tr data-statement-opening>
              <td className="p-2 font-sans text-[#A8A299]">{from ? formatDateStandard(from) : '—'}</td>
              <td className="p-2 font-sans text-[#A8A299]" colSpan={5}>Opening balance</td>
              <td className="p-2 text-right font-bold text-[#F4EFE6]">{formatINR(st.opening)}</td>
            </tr>
            {st.rows.length === 0 && (
              <tr><td colSpan={7} className="p-3 text-center font-sans text-[#A8A299]">No invoice, credit note or receipt in this period.</td></tr>
            )}
            {st.rows.map((r, i) => (
              <tr key={`${r.ref}-${r.kind}-${i}`} data-statement-row={r.kind}>
                <td className="p-2 font-sans">{r.date}</td>
                <td className="p-2 font-sans">{r.kind}</td>
                <td className="p-2 text-[#E88B2A]">{r.ref}</td>
                <td className="p-2 font-sans text-[#A8A299]">{r.detail || '—'}</td>
                <td className="p-2 text-right text-rose-300">{money(r.debit)}</td>
                <td className="p-2 text-right text-emerald-300">{money(r.credit)}</td>
                <td className="p-2 text-right text-[#F4EFE6]">{formatINR(r.balance)}</td>
              </tr>
            ))}
            <tr className="bg-[#16263F]/60 font-bold" data-statement-closing>
              <td className="p-2 font-sans" colSpan={4}>Closing balance{to ? ` on ${formatDateStandard(to)}` : ''}</td>
              <td className="p-2 text-right text-rose-300">{formatINR(st.totalDebit)}</td>
              <td className="p-2 text-right text-emerald-300">{formatINR(st.totalCredit)}</td>
              <td className="p-2 text-right text-[#E88B2A]">{formatINR(st.closing)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2" data-statement-ageing>
        {[
          ['0-30 days (incl. not due)', st.ageing.b0_30],
          ['31-60 days', st.ageing.b31_60],
          ['61-90 days', st.ageing.b61_90],
          ['90+ days', st.ageing.b90],
          ['Open today', st.ageing.total],
        ].map(([label, v]) => (
          <div key={String(label)} className="p-2 rounded-lg bg-[#16263F] border border-[#26395A]">
            <span className="block text-[10px] text-[#A8A299] uppercase">{label}</span>
            <span className="font-mono font-bold text-[#F4EFE6]">{formatINR(Number(v))}</span>
          </div>
        ))}
      </div>
      <p className="text-[10px] text-[#6E6A64]">Ageing is of what is open today, by days past the due date (same rule as Invoicing).</p>
    </div>
  );
};

export default PartyStatementPanel;
