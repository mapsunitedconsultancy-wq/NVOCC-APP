import { isWaOptedOut } from '../../lib/waNumber';
import React, { useEffect, useMemo, useState } from 'react';
import { ExternalLink, MessageSquare, Copy, X, Check, Smartphone, Tag, Ban, Save, FileText } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { copyText, COPY_REFUSED } from '../../lib/copyText';
import { formatDateStandard } from '../../utils/systemClock';
import { isBillableInvoice } from '../../lib/moneyFacts';
import { isOpenReceivable } from '../../lib/invoiceOverdue';
import { applyTrackingLinks, companyTrackingBase } from '../../lib/trackingLinks';
import { isNewTenantWorkspace } from '../../lib/tenantWorkspace';
import { getPrimaryBankAccount } from '../../lib/tenantPrintGate';
import { trackingUrlOf, useJobTrackingToken } from '../../lib/useTrackingLink';
import { waMeLink, waDigits } from '../../lib/messagingAdapter';
import { effectiveTemplates, fillTemplate, placeholderValues, type TemplateLanguage } from '../../lib/waTemplates';

interface WhatsAppPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  recipientName: string;
  phoneNumber?: string;
  defaultMessage: string;
  shipmentId?: string;
  /** the paper this message is about; nothing is attached to a WhatsApp link, so the person adds the PDF */
  docTitle?: string;
}

/**
 * A WhatsApp message to look over, change and open in WhatsApp. Nothing is sent from here (no WhatsApp gateway is
 * connected). Fix 14 R1: the templates are the company's own (Communication Hub) filled from this job, the quick facts are
 * the job's real ones, and the buttons that only pretended to schedule or send are gone.
 */
export const WhatsAppPreviewModal: React.FC<WhatsAppPreviewModalProps> = ({ isOpen, onClose, recipientName, phoneNumber = '', defaultMessage, shipmentId, docTitle }) => {
  const { sendMessage, showToast, waOptOuts, setWaOptOuts, waTemplates, shipments, invoices, firmDetails } = useApp();
  const [messageText, setMessageText] = useState(defaultMessage);
  const [copied, setCopied] = useState(false);
  // Fix 10 A7: no invented number. The phone starts from the party's WhatsApp/phone (passed in) or blank.
  const [phone, setPhone] = useState(phoneNumber || '');
  const [templateId, setTemplateId] = useState('custom');
  const [language, setLanguage] = useState<TemplateLanguage | 'All'>('All');
  useEffect(() => { setMessageText(defaultMessage); setTemplateId('custom'); }, [defaultMessage]);
  useEffect(() => { setPhone(phoneNumber || ''); }, [phoneNumber]);

  const job = shipments.find(s => s.id === shipmentId);
  const token = useJobTrackingToken(isOpen && job ? job.id : undefined);
  const templates = useMemo(() => effectiveTemplates(waTemplates), [waTemplates]);
  if (!isOpen) return null;

  const listed = templates.filter(t => language === 'All' || t.language === language);
  const invoice = job ? invoices.find(i => i.shipmentId === job.id && isOpenReceivable(i)) || invoices.find(i => i.shipmentId === job.id && isBillableInvoice(i as any)) : undefined;
  const trackBase = companyTrackingBase(firmDetails, isNewTenantWorkspace());
  const pickTemplate = (id: string) => {
    setTemplateId(id);
    const t = templates.find(x => x.id === id);
    if (!t) { setMessageText(defaultMessage); return; }
    const bank = getPrimaryBankAccount(firmDetails);
    const firmText = applyTrackingLinks(t.text, trackBase, token)
      .replace(/\{\{firm\.legal_name\}\}/g, firmDetails?.legalName?.trim() || '[missing: company name]')
      .replace(/\{\{firm\.upi\}\}/g, bank?.upiId?.trim() || '[missing: UPI ID]')
      .replace(/\{\{firm\.address\}\}/g, firmDetails?.registeredAddress?.trim() || '[missing: office address]');
    setMessageText(fillTemplate(firmText, { ...placeholderValues(job, invoice), party: recipientName, contact: recipientName, company: firmDetails?.tradeName || firmDetails?.legalName || '' }).text);
  };
  // only what the job really holds
  const facts = [
    token ? { label: 'Tracking link', text: `Track: ${trackingUrlOf(token)}` } : null,
    job?.eta ? { label: `ETA ${formatDateStandard(job.eta)}`, text: `ETA: ${formatDateStandard(job.eta)}` } : null,
    job?.vesselName ? { label: [job.vesselName, job.voyageNumber].filter(Boolean).join(' '), text: `Vessel: ${[job.vesselName, job.voyageNumber].filter(Boolean).join(' ')}` } : null,
    ...(job?.containers || []).map(c => c.containerNumber).filter(Boolean).slice(0, 4).map(no => ({ label: no, text: `Container: ${no}` })),
  ].filter((x): x is { label: string; text: string } => Boolean(x));

  const canDial = waDigits(phone).length >= 8;
  const optedOut = isWaOptedOut(waOptOuts, phone);
  const missing = /\[missing: /.test(messageText);
  const why = !canDial ? 'Add the WhatsApp number first' : optedOut ? 'This number asked for no WhatsApp messages' : missing ? 'Fill in or remove the [missing: …] parts first' : 'Opens WhatsApp with this message. You press send.';
  const toggleOptOut = () => { const clean = phone.trim(); if (clean) setWaOptOuts(prev => (prev.includes(clean) ? prev.filter(p => p !== clean) : [...prev, clean])); };
  const log = () => sendMessage({ shipmentId, partyName: recipientName, channel: 'WhatsApp', direction: 'Outbound', recipient: phone.trim() ? `${recipientName} (${phone.trim()})` : recipientName, body: messageText, status: 'Draft' }); // Fix 11 I3: never logged as sent
  const copy = async () => {
    if (!(await copyText(messageText))) { showToast('error', 'Not copied', COPY_REFUSED); return; }
    setCopied(true); setTimeout(() => setCopied(false), 2000);
    showToast('success', 'Message Copied', 'Paste it into WhatsApp or an email. Nothing was sent.');
  };
  const openWhatsApp = () => { log(); window.open(waMeLink(phone, messageText), '_blank', 'noopener'); onClose(); };
  const saveDraft = () => { log(); showToast('info', 'Draft saved', 'The message is in the Communication Hub. It was not sent.'); onClose(); };
  const box = 'bg-[#16263F] border border-[#26395A] rounded px-2 py-1 min-h-8 text-[11px] text-[#F4EFE6]';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
      <div data-wa-preview className="bg-[#0A1628] border border-[#26395A] rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[90vh]" onClick={e => e.stopPropagation()}>
        <div className="bg-[#075E54] text-white p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-full bg-[#128C7E] flex items-center justify-center shrink-0"><MessageSquare className="w-5 h-5 text-white" /></div>
            <div className="min-w-0">
              <h3 className="font-semibold text-sm leading-tight truncate">{recipientName || 'WhatsApp message'}</h3>
              <label className="text-[11px] text-emerald-100 flex items-center gap-1 mt-0.5">
                <Smartphone className="w-3 h-3" />
                <input type="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="WhatsApp number" aria-label="WhatsApp number" className="bg-transparent border-b border-emerald-300/40 text-xs text-white placeholder-emerald-200/60 focus:outline-none w-40 font-mono" />
              </label>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1 rounded-lg hover:bg-white/10 text-emerald-100 hover:text-white transition-colors"><X className="w-5 h-5" /></button>
        </div>

        <div className="bg-[#10233F] border-b border-[#1C2D4A] px-4 py-2 space-y-2 text-xs text-[#A8A299]">
          <div className="flex items-center justify-between gap-2">
            <span>Check the message, then open it in WhatsApp. Nothing is sent from here.</span>
            <button type="button" onClick={toggleOptOut} disabled={!phone.trim()} title={!phone.trim() ? 'Add the number first' : 'A number that asked for no WhatsApp messages is kept on a list and blocked'} className={`px-2 py-1 rounded text-[10px] font-bold flex items-center gap-1 border shrink-0 disabled:opacity-40 ${optedOut ? 'bg-rose-950 text-rose-300 border-rose-700' : 'bg-[#16263F] text-[#A8A299] border-[#26395A] hover:text-[#F4EFE6]'}`}>
              <Ban className="w-3 h-3" /> {optedOut ? 'Opted out' : 'Mark as opted out'}
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <select value={templateId} onChange={e => pickTemplate(e.target.value)} aria-label="Message template" className={`col-span-2 ${box}`}>
              <option value="custom">Message for this record</option>
              {listed.map(t => <option key={t.id} value={t.id}>{t.title}{t.language === 'English' ? '' : ` (${t.language})`}</option>)}
            </select>
            <select value={language} onChange={e => setLanguage(e.target.value as TemplateLanguage | 'All')} aria-label="Template language" className={box}>
              {(['All', 'English', 'Hindi', 'Gujarati'] as const).map(l => <option key={l} value={l}>{l === 'All' ? 'All languages' : l}</option>)}
            </select>
          </div>
        </div>

        <div className="p-4 bg-[#0B141B] flex-1 overflow-y-auto space-y-3">
          <div className="bg-[#005C4B] text-white rounded-lg rounded-tr-none p-3.5 shadow-md border border-[#02735E]/40 font-sans">
            <div className="text-[11px] text-emerald-200 font-semibold mb-1">Message preview</div>
            <textarea value={messageText} onChange={e => setMessageText(e.target.value)} rows={8} aria-label="Message" className="w-full bg-black/20 rounded p-2 text-xs text-white font-sans leading-relaxed resize-y focus:outline-none border border-emerald-500/20 focus:border-emerald-400" placeholder="Type your message..." />
            {docTitle && <div className="mt-2 text-[11px] text-emerald-100 flex items-center gap-1.5"><FileText className="w-3.5 h-3.5 shrink-0" /><span className="truncate">{docTitle}: attach the PDF in WhatsApp yourself if you want to send it.</span></div>}
          </div>
          {facts.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <span className="text-[11px] font-bold text-[#A8A299] flex items-center gap-1"><Tag className="w-3 h-3 text-[#E88B2A]" /> Add from this job</span>
              <div className="flex flex-wrap gap-1 text-[11px]">
                {facts.map(f => <button key={f.text} type="button" title={f.text} onClick={() => setMessageText(prev => `${prev}${prev.endsWith('\n') || !prev ? '' : '\n'}${f.text}`)} className="px-2 py-1 rounded bg-[#16263F] hover:bg-[#1E3558] text-[#A8A299] hover:text-[#F4EFE6] border border-[#26395A] transition-colors">+ {f.label}</button>)}
              </div>
            </div>
          )}
        </div>

        <div className="bg-[#0F1D33] p-3.5 border-t border-[#1C2D4A] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => void copy()} className="flex items-center gap-1.5 px-3 py-1.5 min-h-9 rounded-lg bg-[#16263F] hover:bg-[#1E3558] text-xs font-semibold text-[#F4EFE6] border border-[#26395A] transition-colors">
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-[#A8A299]" />} {copied ? 'Copied!' : 'Copy Text'}
            </button>
            <button type="button" onClick={saveDraft} className="flex items-center gap-1.5 px-3 py-1.5 min-h-9 rounded-lg bg-[#16263F] hover:bg-[#1E3558] text-xs font-semibold text-[#F4EFE6] border border-[#26395A] transition-colors"><Save className="w-3.5 h-3.5 text-[#A8A299]" /> Save draft</button>
          </div>
          <button type="button" data-wa-open onClick={openWhatsApp} disabled={!canDial || optedOut || missing} title={why} className="flex items-center gap-1.5 px-4 py-1.5 min-h-9 rounded-lg bg-[#25D366] hover:bg-[#20ba59] text-xs font-bold text-slate-950 disabled:opacity-40 disabled:cursor-not-allowed transition-all">
            <ExternalLink className="w-3.5 h-3.5" /> Open in WhatsApp
          </button>
        </div>
      </div>
    </div>
  );
};
