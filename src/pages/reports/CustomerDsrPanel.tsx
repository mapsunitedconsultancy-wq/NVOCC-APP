import { copyText, COPY_REFUSED } from '../../lib/copyText';
import React, { useCallback, useMemo, useState } from 'react';
import { Copy, Download, FileSpreadsheet, Loader2, Mail, MessageSquare } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { ShipperMessagesModal } from '../../components/common/ShipperMessagesModal';
import type { ChaseMessage } from '../../lib/cutoffBoard';
import { buildDsrPack, buildDsrWorkbook, dsrCustomers, dsrDueToday, DSR_FREQUENCY_LABEL, dsrFrequencyOf, type DsrFrequency, type DsrInput, type DsrPack } from '../../lib/customerDsr';
import { getNow } from '../../lib/time';
import { hasDialableWhatsApp } from '../../lib/waNumber';
import { canEditModule, isCustomerLogin } from '../../utils/rbac';
import { formatDateStandard, getSystemDateISO } from '../../utils/systemClock';
import { buildZipBlob, triggerFileDownload } from '../../utils/xlsxExporter';
import type { Party } from '../../types';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const btn = 'flex items-center gap-1.5 px-2.5 py-1.5 min-h-9 rounded-lg text-xs font-semibold border border-[#26395A] bg-[#16263F] text-[#F4EFE6] hover:bg-[#1D3251] disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap';
const messageOf = (p: DsrPack): ChaseMessage => ({
  key: `dsr:${p.party.id}`, partyName: p.party.name, partyId: p.party.id, contact: p.party.primaryContactName || '', phone: p.phone, email: p.to, jobIds: p.rows.map(r => r.jobId), jobNos: p.rows.map(r => r.jobNo),
  text: p.waText, emailBody: p.emailBody, subject: p.subject, templateKey: 'dsr', waLink: p.waLink, mailLink: p.mailLink,
});

/** Fix 13 F3: every customer's daily status report: the Excel, the e-mail and the WhatsApp text, ready together. */
const CustomerDsrPanel: React.FC = () => {
  const app = useApp();
  const { parties, communications, logDrafts, updateParty, firmDetails, currentUser, addAuditLog, showToast } = app;
  const { shipments, hbls, mbls, sailings, managedContainers, deliveryOrders, vgmDeclarations, chaJobs, dgShipments, shippingInstructions, arrivalNotices, ddTariffs, invoices } = app;
  const [onlyDue, setOnlyDue] = useState(false);
  const [search, setSearch] = useState('');
  const [progress, setProgress] = useState('');
  const [drafts, setDrafts] = useState<ChaseMessage[] | null>(null);
  const today = getSystemDateISO();
  const canEditParty = canEditModule(currentUser?.role, 'crm');
  const state = useMemo<DsrInput>(() => ({ shipments, hbls, mbls, sailings, managedContainers, deliveryOrders, vgmDeclarations, chaJobs, dgShipments, shippingInstructions, arrivalNotices, ddTariffs, invoices }),
    [shipments, hbls, mbls, sailings, managedContainers, deliveryOrders, vgmDeclarations, chaJobs, dgShipments, shippingInstructions, arrivalNotices, ddTariffs, invoices]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const customers = useMemo(() => dsrCustomers(parties as any[], state, getNow()), [parties, state, today]);
  const lastOpened = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of communications) if (c.templateKey === 'dsr' && c.status === 'Opened' && !m.has(c.partyName)) m.set(c.partyName, c.timestamp);
    return m;
  }, [communications]);
  const firmName = firmDetails?.tradeName || firmDetails?.legalName || '';
  const packOf = useCallback((party: any) => buildDsrPack(party, state, getNow(), { name: firmName, signature: (firmDetails as any)?.emailSignature }), [state, firmName, firmDetails]);
  if (isCustomerLogin(currentUser)) return null;

  const due = customers.filter(c => dsrDueToday(c.party, getNow()));
  const shown = customers.filter(c => (!onlyDue || due.includes(c)) && c.party.name.toLowerCase().includes(search.trim().toLowerCase()));
  const bytesOf = (p: DsrPack) => buildDsrWorkbook(p.rows, { name: firmName }, { name: p.party.name }, getNow());
  const download = (p: DsrPack) => triggerFileDownload(new Blob([bytesOf(p) as BlobPart], { type: XLSX }), p.fileName);
  const log = (p: DsrPack, channel: 'Email' | 'WhatsApp', status: 'Draft' | 'Opened') => logDrafts([{ shipmentId: p.rows[0]?.jobId, shipmentIds: p.rows.map(r => r.jobId), partyName: p.party.name, channel, direction: 'Outbound', recipient: (channel === 'Email' ? p.to : p.phone) || p.party.name, ...(channel === 'Email' ? { subject: p.subject } : {}), body: channel === 'Email' ? p.emailBody : p.waText, status, templateKey: 'dsr' } as any]);

  const excel = (party: any) => { const p = packOf(party); download(p); showToast('success', 'Excel ready', `${p.fileName}, ${p.rows.length} live job${p.rows.length === 1 ? '' : 's'}.`); };
  const email = (party: any) => { const p = packOf(party); download(p); window.open(p.mailLink, '_blank'); log(p, 'Email', 'Opened'); showToast('success', 'Mail app opened', `Attach ${p.fileName} (just downloaded) and press send.`); };
  const whatsapp = (party: any) => { const p = packOf(party); window.open(p.waLink, '_blank'); log(p, 'WhatsApp', 'Opened'); showToast('success', 'WhatsApp opened', 'Check the text and press send.'); };
  const copy = async (party: any) => { const p = packOf(party); if (!(await copyText(p.waText))) { showToast('error', 'Not copied', COPY_REFUSED); return; } log(p, 'WhatsApp', 'Draft'); showToast('success', 'Copied', `The text for ${p.party.name} is copied.`); };
  const setHowOften = (party: Party, f: DsrFrequency) => { updateParty(party.id, { dsrFrequency: f }); };

  const prepareAll = async () => {
    if (!due.length) { showToast('info', 'No customer is due today', 'Set "How often" to Daily (or Weekly, for Mondays) for the customers who should get a report.'); return; }
    try {
      const packs: DsrPack[] = []; const files: Array<{ name: string; data: Uint8Array }> = []; const names = new Set<string>();
      for (const [i, c] of due.entries()) {
        setProgress(`Preparing ${i + 1} of ${due.length}…`);
        await new Promise(r => setTimeout(r, 0));
        const p = packOf(c.party); let name = p.fileName; for (let n = 2; names.has(name); n++) name = p.fileName.replace('.xlsx', `_${n}.xlsx`);
        names.add(name); packs.push(p); files.push({ name, data: bytesOf(p) });
      }
      triggerFileDownload(buildZipBlob(files), `DSR_all_${today}.zip`);
      addAuditLog('Prepared customer DSRs', 'Reports', today, `${packs.length} daily status report(s) prepared`);
      setDrafts(packs.map(messageOf));
    } catch { showToast('error', 'Not finished', 'The reports could not be made. Refresh the page and try again.'); } finally { setProgress(''); }
  };

  return (
    <div className="space-y-4 text-xs" data-customer-dsr>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[#A8A299]">Each customer's shipments today, {formatDateStandard(today)}, as an Excel with the email and WhatsApp text ready. You press send.</p>
        <button type="button" data-dsr-all disabled={Boolean(progress) || !customers.length} onClick={() => void prepareAll()} className="flex items-center gap-1.5 px-4 py-2 min-h-9 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold disabled:opacity-40">{progress ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSpreadsheet className="w-4 h-4" />}{progress || `Prepare all (${due.length})`}</button>
      </div>
      {customers.length === 0 ? (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-6 text-center space-y-1"><p className="text-sm font-bold text-[#F4EFE6]">No customer has a live job</p><p className="text-[#A8A299]">Customers appear here as soon as they are the shipper, consignee, notify party or bill-to of a live job.</p></div>
      ) : (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <input aria-label="Find a customer" placeholder="Find a customer" value={search} onChange={e => setSearch(e.target.value)} className="bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] min-h-9 w-full sm:w-64" />
            <label className="flex items-center gap-2 text-[#A8A299] min-h-9"><input type="checkbox" checked={onlyDue} onChange={e => setOnlyDue(e.target.checked)} />Only those due today ({due.length})</label>
          </div>
          <div className="overflow-x-auto"><table className="w-full text-left min-w-[52rem]">
            <thead className="text-[#A8A299]"><tr>{['Customer', 'Live jobs', 'How often', 'Email', 'Last opened', ''].map((h, i) => <th key={i} className="p-2 font-semibold">{h}</th>)}</tr></thead>
            <tbody>{shown.map(({ party, jobs }) => {
              const to = party.dsrEmails || party.email; const phone = party.whatsapp || party.whatsappNumber || party.phone; const canWa = hasDialableWhatsApp(phone);
              return (
                <tr key={party.id} data-dsr-row={party.name} className="border-t border-[#1C2D4A]">
                  <td className="p-2 font-bold text-[#F4EFE6]">{party.name}</td><td className="p-2 font-mono text-[#F4EFE6]">{jobs}</td>
                  <td className="p-2"><select aria-label={`How often ${party.name}`} disabled={!canEditParty} value={dsrFrequencyOf(party)} onChange={e => setHowOften(party as Party, e.target.value as DsrFrequency)} className="bg-[#16263F] border border-[#26395A] rounded-lg p-1.5 min-h-9 text-[#F4EFE6] disabled:opacity-60">{(['daily', 'weekly', 'off'] as const).map(f => <option key={f} value={f}>{DSR_FREQUENCY_LABEL[f]}</option>)}</select></td>
                  <td className="p-2 text-[#A8A299] max-w-48 break-words">{to || 'No email: add it in Party Master'}</td>
                  <td className="p-2 text-[#A8A299] whitespace-nowrap">{lastOpened.get(party.name) || '—'}</td>
                  <td className="p-2"><div className="flex justify-end gap-1.5">
                    <button type="button" data-dsr-excel onClick={() => excel(party)} className={btn}><Download className="w-3.5 h-3.5" />Excel</button>
                    <button type="button" data-dsr-email disabled={!to} title={to ? '' : `Add an email to ${party.name} in Party Master`} onClick={() => email(party)} className={btn}><Mail className="w-3.5 h-3.5" />Email</button>
                    <button type="button" data-dsr-wa disabled={!canWa} title={canWa ? '' : `Add a WhatsApp number to ${party.name}`} onClick={() => whatsapp(party)} className={btn}><MessageSquare className="w-3.5 h-3.5" />WhatsApp</button>
                    <button type="button" data-dsr-copy onClick={() => void copy(party)} aria-label={`Copy the text for ${party.name}`} className={btn}><Copy className="w-3.5 h-3.5" />Copy</button>
                  </div></td>
                </tr>);
            })}</tbody></table>
            {shown.length === 0 && <p className="p-4 text-center text-[#A8A299]">{onlyDue ? 'No customer is due today. Set "How often" to Daily or Weekly.' : 'No customer has that name.'}</p>}</div>
        </div>
      )}
      {drafts && <ShipperMessagesModal title="Daily status reports" who="customer" messages={drafts} onClose={() => setDrafts(null)} />}
    </div>
  );
};
export default CustomerDsrPanel;
