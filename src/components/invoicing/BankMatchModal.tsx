import React, { useMemo, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { Modal } from '../common/Modal';
import { Upload, CheckCircle2, Link2 } from 'lucide-react';
import { formatINR } from '../../utils/formatters';
import { isOpenReceivable } from '../../lib/invoiceOverdue';
import {
  guessColumnMap, parseBankTxns, suggestMatches, BANK_FIELDS,
  type BankColumnMap, type BankMatch, type OpenInvoiceLite,
} from '../../lib/bankMatch';
import { csvToAoa } from '../../lib/excelImport';

/**
 * Fix 10 D13: match a bank statement to open invoices. Upload CSV/XLSX, map the columns once, confirm each suggested
 * match (records a receipt through the normal payment flow, with a TDS box). Unmatched rows stay listed.
 */
export const BankMatchModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { invoices, recordPayment, showToast } = useApp();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [header, setHeader] = useState<any[]>([]);
  const [aoa, setAoa] = useState<any[][]>([]);
  const [map, setMap] = useState<BankColumnMap | null>(null);
  const [fileName, setFileName] = useState('');
  const [done, setDone] = useState<Record<number, string>>({}); // rowNumber -> receiptNo
  const [tds, setTds] = useState<Record<number, string>>({});

  const openInvoices: OpenInvoiceLite[] = useMemo(() =>
    invoices.filter(i => isOpenReceivable(i as any)).map(i => ({
      id: i.id, invoiceNumber: i.invoiceNumber, billToPartyName: i.billToPartyName || '', balanceDue: Number(i.balanceDue) || 0, invoiceDate: i.invoiceDate,
    })), [invoices]);

  const matches: BankMatch[] = useMemo(() => {
    if (!map || aoa.length === 0) return [];
    return suggestMatches(parseBankTxns(aoa, map), openInvoices);
  }, [aoa, map, openInvoices]);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      let rows: any[][];
      if (/\.xlsx$/i.test(file.name)) {
        const { readSheet } = await import('read-excel-file/browser');
        rows = (await readSheet(file)) as unknown as any[][];
      } else {
        rows = csvToAoa(await file.text());
      }
      setFileName(file.name);
      setAoa(rows);
      setHeader(rows[0] || []);
      setMap(guessColumnMap(rows[0] || []));
      setDone({});
    } catch {
      showToast('error', 'Could not read the file', 'Choose a .csv or .xlsx bank statement.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const confirm = async (m: BankMatch) => {
    if (!m.invoiceId) return;
    const t = Number(tds[m.txn.rowNumber] || 0) || 0;
    const receiptNo = await recordPayment(m.invoiceId, m.txn.amount, 'Bank Transfer', m.txn.utr || m.txn.narration.slice(0, 24), {
      receiptUtr: m.txn.utr || undefined, tdsDeductedINR: t > 0 ? t : undefined, note: `Matched from bank statement: ${m.txn.narration}`.slice(0, 120),
    });
    if (receiptNo) {
      setDone(prev => ({ ...prev, [m.txn.rowNumber]: receiptNo }));
      showToast('success', 'Receipt recorded', `${m.invoiceNumber}: ${formatINR(m.txn.amount)} (receipt ${receiptNo}).`);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title="Match bank statement" maxWidth="4xl">
      <div className="space-y-4" data-bank-match>
        <p className="text-xs text-[#A8A299]">Upload the statement your bank gives you (CSV or XLSX). We read only money-in (credit) lines and suggest an open invoice for each. You confirm every match — nothing is recorded on its own.</p>

        <div className="flex items-center gap-2">
          <button onClick={() => fileRef.current?.click()} data-bank-upload className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#E88B2A] text-[#0A1628] font-semibold text-xs">
            <Upload className="w-3.5 h-3.5" /> Upload statement
          </button>
          <input ref={fileRef} type="file" accept=".csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" data-bank-file onChange={e => handleFile(e.target.files?.[0])} />
          {fileName && <span className="text-xs text-[#A8A299]">{fileName}</span>}
        </div>

        {/* Column map */}
        {map && header.length > 0 && (
          <div className="flex flex-wrap gap-3 p-3 rounded-lg bg-[#0F1D33] border border-[#26395A]" data-bank-colmap>
            {BANK_FIELDS.map(f => (
              <label key={f.key} className="text-[11px] text-[#A8A299]">
                {f.label}{f.optional ? ' (optional)' : ''}
                <select
                  data-bank-col={f.key}
                  value={map[f.key]}
                  onChange={e => setMap({ ...map, [f.key]: Number(e.target.value) })}
                  className="mt-1 block bg-[#16263F] border border-[#26395A] rounded px-2 py-1 text-[#F4EFE6]"
                >
                  <option value={-1}>— none —</option>
                  {header.map((h, i) => <option key={i} value={i}>{String(h || `Column ${i + 1}`)}</option>)}
                </select>
              </label>
            ))}
          </div>
        )}

        {/* Suggestions */}
        {matches.length > 0 && (
          <div className="overflow-x-auto border border-[#26395A] rounded-lg" data-bank-suggestions>
            <table className="w-full text-[11px]">
              <thead>
                <tr className="bg-[#0F1D33] text-[#A8A299]">
                  <th className="p-2 text-left">Date</th>
                  <th className="p-2 text-left">Narration</th>
                  <th className="p-2 text-right">Amount</th>
                  <th className="p-2 text-left">UTR</th>
                  <th className="p-2 text-left">Suggested match</th>
                  <th className="p-2 text-left">TDS (₹)</th>
                  <th className="p-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {matches.map(m => {
                  const receipt = done[m.txn.rowNumber];
                  return (
                    <tr key={m.txn.rowNumber} data-bank-row className="border-t border-[#1C2D4A]">
                      <td className="p-2 text-[#E6E1D6] whitespace-nowrap">{m.txn.date || '—'}</td>
                      <td className="p-2 text-[#A8A299] max-w-[220px] truncate" title={m.txn.narration}>{m.txn.narration || '—'}</td>
                      <td className="p-2 text-right font-mono text-[#F4EFE6]">{formatINR(m.txn.amount)}</td>
                      <td className="p-2 font-mono text-[#A8A299]">{m.txn.utr || '—'}</td>
                      <td className="p-2">
                        {m.invoiceNumber
                          ? <span className="text-[#F4EFE6]" data-bank-match-ref>{m.invoiceNumber} <span className={`ml-1 ${m.confidence === 'amount' ? 'text-amber-300' : 'text-emerald-300'}`}>({m.confidence === 'utr' ? 'by reference' : m.confidence === 'amount_party' ? 'amount + party' : 'amount only'})</span></span>
                          : <span className="text-[#6E6A64]" data-bank-unmatched>{m.reason}</span>}
                      </td>
                      <td className="p-2">
                        {m.invoiceId && !receipt && (
                          <input type="number" data-bank-tds value={tds[m.txn.rowNumber] || ''} onChange={e => setTds(prev => ({ ...prev, [m.txn.rowNumber]: e.target.value }))} className="w-20 bg-[#16263F] border border-[#26395A] rounded px-1.5 py-0.5 text-[#F4EFE6]" placeholder="0" />
                        )}
                      </td>
                      <td className="p-2 text-right">
                        {receipt
                          ? <span className="inline-flex items-center gap-1 text-emerald-300" data-bank-done><CheckCircle2 className="w-3.5 h-3.5" /> {receipt}</span>
                          : m.invoiceId
                            ? <button onClick={() => confirm(m)} data-bank-confirm className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#16263F] border border-[#26395A] text-[#F4EFE6] font-semibold"><Link2 className="w-3 h-3" /> Confirm</button>
                            : <span className="text-[#6E6A64]">—</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {map && matches.length === 0 && aoa.length > 0 && (
          <p className="text-xs text-[#A8A299]" data-bank-empty>No money-in (credit) line was found. Check that the "Credit" column is mapped to the deposits column.</p>
        )}
      </div>
    </Modal>
  );
};
