import { jobNumberOf } from '../../lib/jobNumber';
import { useJobTrackingToken } from '../../lib/useTrackingLink';
import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { isBillableInvoice } from '../../lib/moneyFacts';
import { isOpenReceivable } from '../../lib/invoiceOverdue';
import { CommunicationMessage } from '../../types';
import { MessageSquare, ExternalLink, Mail, Save, Search, Smartphone, Bot, Globe, Users } from 'lucide-react';
import { mailtoLink, waDigits, waMeLink } from '../../lib/messagingAdapter';
import { partyWhatsAppNumber } from '../../lib/waNumber';
import type { ChaseMessage } from '../../lib/cutoffBoard';
import { getPrimaryBankAccount } from '../../lib/tenantPrintGate';
import { applyTrackingLinks, companyTrackingBase } from '../../lib/trackingLinks';
import { auditTimeText, formatDateStandard } from '../../utils/systemClock';
import { isNewTenantWorkspace } from '../../lib/tenantWorkspace';
import { cleanCommBody, commStatusLabel } from '../../lib/commHonesty';
import { usePermission } from '../../utils/usePermission';
import { WA_RULES, contactFor, differsFromDefault, effectiveTemplates, fillTemplate, placeholderValues, type TemplateLanguage, type WaTemplate } from '../../lib/waTemplates';

const ShipperMessagesModal = React.lazy(() => import('../../components/common/ShipperMessagesModal').then(m => ({ default: m.ShipperMessagesModal })));

export const CommunicationHubPage: React.FC = () => {
  const { communications, sendMessage, shipments, invoices, parties, firmDetails, showToast, currentUser, waTemplates, waRules, saveWaTemplate, resetWaTemplate, setWaRule, waOptOuts, setWaOptOuts } = useApp();
  const perm = usePermission();
  const canEditTemplates = perm.can('templates.edit');
  // CH6: phone numbers and emails show only the last 4 digits for roles other than Super Admin and Operations
  const shownContact = (v?: string) => contactFor(currentUser?.role, v);
  const primaryBank = getPrimaryBankAccount(firmDetails);
  const rawUpi = (primaryBank?.upiId || '').trim();
  const firmUpi = rawUpi && !/^(mapsfreight@hdfcbank|mapsfreight@icici)$/i.test(rawUpi) ? rawUpi : '{{firm.upi}}';
  const firmAddress = firmDetails?.registeredAddress?.trim() || '{{firm.address}}';
  // Tracking links use the company's own Tracking Base URL (Settings > Firm Identity)
  const firmTrackBase = companyTrackingBase(firmDetails, isNewTenantWorkspace());
  const isWhatsappProviderConnected = Boolean((firmDetails as any)?.whatsappProviderConnected);

  const [activeTab, setActiveTab] = useState<'inbox' | 'templates' | 'triggers' | 'gateway'>('inbox');
  const [searchTerm, setSearchTerm] = useState('');
  const [templateLang, setTemplateLang] = useState<TemplateLanguage>('English');
  const [previewJobId, setPreviewJobId] = useState('');
  const [editingTemplate, setEditingTemplate] = useState<WaTemplate | null>(null);
  const [toAll, setToAll] = useState<ChaseMessage[] | null>(null);
  // Fix 10 A3: the opt-out list is a company list in AppContext (synced); this screen just reads/writes it.
  const optOutNumbers = waOptOuts;
  const setOptOutNumbers = setWaOptOuts;
  const [newOptOutInput, setNewOptOutInput] = useState('');
  
  // Quick compose state
  const [recipient, setRecipient] = useState('');
  const [channel, setChannel] = useState<'WhatsApp' | 'Email'>('WhatsApp');
  const [messageText, setMessageText] = useState('');

  // Fix 9 C10: the company's own copy of the templates (the built-ins until someone edits one), saved and synced
  const alertTemplates = effectiveTemplates(waTemplates);
  const previewJob = shipments.find(sh => sh.id === previewJobId);
  const previewInvoice = previewJob
    // Fix 11 C8 (found in self-review): the shared rules (a Draft or Proforma is never shown as the bill)
    ? invoices.find(i => i.shipmentId === previewJob.id && isOpenReceivable(i))
      || invoices.find(i => i.shipmentId === previewJob.id && isBillableInvoice(i as any))
    : undefined;
  const previewValues = placeholderValues(previewJob, previewInvoice);

  const trackToken = useJobTrackingToken(firmTrackBase ? previewJobId || undefined : undefined);
  const resolveFirmVars = (raw: string) =>
    applyTrackingLinks(raw, firmTrackBase, trackToken)
      .replace(/\{\{firm\.legal_name\}\}/g, firmDetails?.legalName?.trim() || '{{firm.legal_name}}')
      .replace(/\{\{firm\.upi\}\}/g, firmUpi)
      .replace(/\{\{firm\.address\}\}/g, firmAddress);

  /** The template text: filled from the picked job when there is one (a value not known shows as [missing: name]). */
  const templatePreview = (tmpl: WaTemplate) => {
    const firm = resolveFirmVars(tmpl.text);
    return previewJob ? fillTemplate(firm, previewValues) : { text: firm, missing: [] as string[] };
  };

  const handleApplyTemplate = (tmpl: WaTemplate) => {
    setMessageText(templatePreview(tmpl).text);
    showToast('info', 'Template Applied', `${tmpl.title} (${tmpl.language})${previewJob ? '' : ', pick a job to fill the placeholders'}`);
  };

  // Fix 14 R1: the message opens in WhatsApp or the mail app and the person presses send; it is kept in the log as a draft.
  const missingParts = /\[missing: |\{\{firm\./.test(messageText);
  const cannotOpen = !messageText.trim() ? 'Type a message first' : missingParts ? 'Fill in or remove the missing parts first'
    : channel === 'WhatsApp' ? (waDigits(recipient).length < 8 ? 'Add the WhatsApp number first' : '') : !/\S+@\S+\.\S+/.test(recipient) ? 'Add the email address first' : '';
  const keepMessage = (open: boolean) => {
    if (!messageText.trim()) return;
    const digits = waDigits(recipient);
    if (channel === 'WhatsApp' && digits && optOutNumbers.some(num => waDigits(num) === digits)) {
      showToast('error', 'On the opt-out list', 'This number asked for no WhatsApp messages.');
      return;
    }
    if (open) window.open(channel === 'WhatsApp' ? waMeLink(recipient, messageText) : mailtoLink({ to: recipient.trim(), subject: firmDetails?.tradeName || firmDetails?.legalName || 'Message', body: messageText }), '_blank', 'noopener');
    sendMessage({ partyName: recipient.match(/\(([^)]+)\)\s*$/)?.[1] || recipient || 'Recipient', channel, direction: 'Outbound', recipient, body: messageText, status: 'Draft' });
    setMessageText('');
  };
  /** One message per shipper with an open job; each one is opened and sent by the person. */
  const prepareForAll = () => {
    const names = Array.from(new Set(shipments.filter(sh => !(sh as any).deleted_at && sh.status !== 'delivered' && sh.status !== 'cancelled').map(sh => sh.shipperName).filter(Boolean)));
    if (names.length === 0) { showToast('info', 'No active shippers', 'There are no active jobs yet.'); return; }
    const subject = `Update from ${firmDetails?.tradeName || firmDetails?.legalName || 'us'}`;
    setToAll(names.map(name => {
      const jobs = shipments.filter(sh => sh.shipperName === name && sh.status !== 'delivered' && sh.status !== 'cancelled'); const party = parties.find(x => x.name === name);
      const number = partyWhatsAppNumber(parties as any[], name); const phone = optOutNumbers.some(n => waDigits(n) === waDigits(number)) ? '' : number; const email = party?.email || '';
      return { key: name, partyName: name, partyId: party?.id || '', contact: party?.primaryContactName || '', phone, email, jobIds: jobs.map(j => j.id), jobNos: jobs.map(j => jobNumberOf(j)), text: messageText, subject, templateKey: 'to_all_shippers', waLink: phone ? waMeLink(phone, messageText) : '', mailLink: email ? mailtoLink({ to: email, subject, body: messageText }) : '' };
    }));
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-[#F4EFE6] flex items-center gap-2">
            <MessageSquare className="w-6 h-6 text-[#E88B2A]" />
            Communication Hub
          </h1>
          <p className="text-xs text-[#A8A299] mt-0.5">
            Messages to your customers. Each one opens in WhatsApp or your mail app and you press send. Every message is kept here.
          </p>
        </div>

      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-[#1C2D4A] pb-1">
        {[
          { id: 'inbox', label: 'Messages' },
          { id: 'templates', label: 'Templates' },
          { id: 'triggers', label: 'Rules' },
          { id: 'gateway', label: 'Opt-out list' }
        ].map(t => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id as any)}
            className={`px-3 py-1.5 rounded-t-lg font-semibold transition-colors ${
              activeTab === t.id
                ? 'bg-[#16263F] text-[#E88B2A] border-b-2 border-[#E88B2A]'
                : 'text-[#A8A299] hover:text-[#F4EFE6]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: INBOX & QUICK DISPATCH */}
      {activeTab === 'inbox' && (() => {
        const term = searchTerm.trim().toLowerCase();
        const liveStreamMessages = communications.filter(msg => !/\[SIMULAT(?:ION|ED)/i.test(msg.body || '') && (!term || [msg.partyName, msg.body, msg.shipmentId, msg.recipient].some(v => String(v || '').toLowerCase().includes(term))));
        return (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Messages list (2 Cols) */}
          <div className="lg:col-span-2 bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
              <span className="font-bold text-sm text-[#F4EFE6]">Messages</span>
              <span className="text-[#A8A299]">{liveStreamMessages.length} {liveStreamMessages.length === 1 ? 'message' : 'messages'}</span>
            </div>
            {communications.length > 0 && (
              <label className="relative block">
                <Search className="w-3.5 h-3.5 text-[#A8A299] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input type="search" value={searchTerm} onChange={e => setSearchTerm(e.target.value)} placeholder="Search by party, job or text" aria-label="Search messages" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg pl-8 pr-2 py-2 text-[#F4EFE6]" />
              </label>
            )}

            <div className="space-y-2.5 max-h-[500px] overflow-y-auto pr-1">
              {liveStreamMessages.length === 0 && <p className="p-6 text-center text-[#A8A299]">{term ? 'No message matches that search.' : 'No messages yet. Write one on the right, or prepare one from a job, an invoice or a container.'}</p>}
              {liveStreamMessages.map(msg => (
                <div
                  key={msg.id}
                  className="p-3 rounded-lg bg-[#16263F] border border-[#26395A] space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className={`font-bold flex items-center gap-1.5 ${
                      msg.channel === 'WhatsApp' ? 'text-emerald-400' : 'text-sky-400'
                    }`}>
                      {msg.channel === 'WhatsApp' ? <Smartphone className="w-3.5 h-3.5" /> : <Mail className="w-3.5 h-3.5" />}
                      {msg.direction} • {msg.partyName}
                    </span>
                    <span className="text-[10px] font-mono text-[#6E6A64]">{auditTimeText(msg.timestamp)}</span>
                  </div>
                  <p className="text-zinc-200 leading-relaxed whitespace-pre-line">{shownContact(cleanCommBody(resolveFirmVars(msg.body)))}</p>
                  <div className="flex items-center justify-between text-[10px] text-[#6E6A64] pt-1 border-t border-[#1C2D4A]">
                    <span data-comm-recipient>To: {shownContact(msg.recipient)}</span>
                    <span className={`font-bold uppercase ${msg.status === 'Failed' ? 'text-rose-400' : 'text-amber-300'}`}>{commStatusLabel(msg.status)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Quick Dispatch Composer (1 Col) */}
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
            <span className="font-bold text-sm text-[#F4EFE6] block pb-2 border-b border-[#1C2D4A]">
              Write a message
            </span>

            <div className="space-y-3">
              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">Channel</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => setChannel('WhatsApp')}
                    className={`py-1.5 rounded-lg font-bold border transition-colors ${
                      channel === 'WhatsApp' ? 'bg-emerald-950 text-emerald-300 border-emerald-700' : 'bg-[#16263F] text-[#A8A299] border-[#26395A]'
                    }`}
                  >
                    WhatsApp
                  </button>
                  <button
                    onClick={() => setChannel('Email')}
                    className={`py-1.5 rounded-lg font-bold border transition-colors ${
                      channel === 'Email' ? 'bg-sky-950 text-sky-300 border-sky-700' : 'bg-[#16263F] text-[#A8A299] border-[#26395A]'
                    }`}
                  >
                    Email
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">{channel === 'WhatsApp' ? 'WhatsApp number' : 'Email address'}</label>
                <input
                  type="text"
                  value={recipient}
                  onChange={e => setRecipient(e.target.value)}
                  aria-label={channel === 'WhatsApp' ? 'WhatsApp number' : 'Email address'}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                />
              </div>

              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">Message Text</label>
                <textarea
                  value={messageText}
                  onChange={e => setMessageText(e.target.value)}
                  rows={6}
                  placeholder="Type message or pick an alert template from the Templates tab..."
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] leading-relaxed text-xs focus:border-[#E88B2A]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button type="button" data-open-message onClick={() => keepMessage(true)} disabled={Boolean(cannotOpen)} title={cannotOpen || 'You press send there'} className="py-2 min-h-9 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed">
                  <ExternalLink className="w-3.5 h-3.5" /> {channel === 'WhatsApp' ? 'Open in WhatsApp' : 'Open in mail'}
                </button>
                <button type="button" data-save-message onClick={() => keepMessage(false)} disabled={!messageText.trim()} title={messageText.trim() ? 'Keep it in the list, not sent' : 'Type a message first'} className="py-2 min-h-9 rounded-lg bg-[#16263F] border border-[#26395A] text-[#F4EFE6] font-bold flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed">
                  <Save className="w-3.5 h-3.5" /> Save draft
                </button>
              </div>
              {cannotOpen && messageText.trim() && <p className="text-[11px] text-amber-300">{cannotOpen}.</p>}
              <button type="button" data-message-all onClick={prepareForAll} disabled={!messageText.trim() || missingParts} title={!messageText.trim() ? 'Type a message first' : missingParts ? 'Fill in or remove the missing parts first' : 'One message per shipper, each opened and sent by you'} className="w-full py-2 min-h-9 rounded-lg bg-emerald-950 border border-emerald-700 text-emerald-300 font-bold flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed">
                <Users className="w-3.5 h-3.5" /> Prepare for all active shippers
              </button>
            </div>
          </div>
          {toAll && <React.Suspense fallback={null}><ShipperMessagesModal title="Message for all active shippers" messages={toAll} onClose={() => { setToAll(null); setMessageText(''); }} /></React.Suspense>}
        </div>
        );
      })()}

      {/* TAB 2: TEMPLATES (20+ Multilingual) */}
      {activeTab === 'templates' && (
        <div className="space-y-3">
          {!firmTrackBase && (
            <div className="p-2.5 rounded-lg bg-amber-950/40 border border-amber-700/60 text-amber-200 text-[11px]">
              No Tracking Base URL is set, so tracking links are left out of the templates. Add it in Settings &gt; Firm Identity.
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0F1D33] border border-[#26395A] rounded-xl p-3">
            <span className="font-bold text-[#F4EFE6] flex items-center gap-1.5">
              <Globe className="w-4 h-4 text-[#E88B2A]" /> Template Language ({alertTemplates.filter(t => t.language === templateLang).length} of {alertTemplates.length} Templates)
            </span>
            <div className="flex items-center gap-1.5">
              {([
                { id: 'English', label: 'English' },
                { id: 'Hindi', label: 'Hindi / Hinglish' },
                { id: 'Gujarati', label: 'ગુજરાતી (Gujarati)' },
              ] as Array<{ id: TemplateLanguage; label: string }>).map(l => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => setTemplateLang(l.id)}
                  data-template-lang={l.id}
                  className={`px-3 py-1 rounded-lg text-xs font-bold ${
                    templateLang === l.id ? 'bg-[#E88B2A] text-[#0A1628]' : 'bg-[#16263F] text-[#A8A299]'
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 text-[11px]">
            <label className="text-[#A8A299] font-semibold" htmlFor="tmpl-preview-job">Preview with job</label>
            <select id="tmpl-preview-job" data-template-preview-job value={previewJobId} onChange={e => setPreviewJobId(e.target.value)} className="bg-[#16263F] border border-[#26395A] rounded-lg px-2 py-1 text-[#F4EFE6]">
              <option value="">No job (show placeholders)</option>
              {shipments.map(sh => <option key={sh.id} value={sh.id}>{jobNumberOf(sh)} · {sh.jobType === 'Import' ? sh.consigneeName : sh.shipperName}</option>)}
            </select>
            <span className="text-[#6E6A64]">Placeholders: {'{party} {job} {container} {vessel} {eta} {amount} {due_date}'}. A value the job does not hold shows as [missing: name].</span>
          </div>
          {alertTemplates.filter(t => t.language === templateLang).length === 0 && (
            <div className="p-4 rounded-xl bg-[#0F1D33] border border-[#26395A] text-[#A8A299]" data-template-empty>
              No {templateLang} template yet. Edit a template and set its language to {templateLang} to add one.
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {alertTemplates.filter(t => t.language === templateLang).map(tmpl => {
              const preview = templatePreview(tmpl);
              const editing = editingTemplate?.id === tmpl.id ? editingTemplate : null;
              return (
              <div
                key={tmpl.id}
                data-template-card={tmpl.id}
                className="p-3.5 rounded-xl bg-[#0F1D33] border border-[#26395A] hover:border-[#E88B2A]/50 transition-all flex flex-col justify-between space-y-2 group"
              >
                {editing ? (
                  <div className="space-y-2" data-template-editor>
                    <input aria-label="Template name" data-template-name value={editing.title} onChange={e => setEditingTemplate({ ...editing, title: e.target.value })} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-2 py-1 text-[#F4EFE6] font-bold" />
                    <select aria-label="Language" data-template-language value={editing.language} onChange={e => setEditingTemplate({ ...editing, language: e.target.value as TemplateLanguage })} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-2 py-1 text-[#F4EFE6]">
                      <option value="English">English</option>
                      <option value="Gujarati">Gujarati</option>
                      <option value="Hindi">Hindi</option>
                    </select>
                    <textarea aria-label="Template text" data-template-text rows={5} value={editing.text} onChange={e => setEditingTemplate({ ...editing, text: e.target.value })} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] leading-relaxed" />
                    <input aria-label="Approved template name" data-template-approved value={editing.approvedName || ''} onChange={e => setEditingTemplate({ ...editing, approvedName: e.target.value })} placeholder="Approved template name (when a WhatsApp provider is connected)" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-2 py-1 text-[#F4EFE6]" />
                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => setEditingTemplate(null)} className="px-2.5 py-1 rounded-lg bg-[#16263F] text-[#A8A299] font-bold">Cancel</button>
                      <button
                        type="button"
                        data-template-save
                        onClick={() => {
                          if (!editing.title.trim() || !editing.text.trim()) { showToast('error', 'Template not saved', 'A template needs a name and a text.'); return; }
                          if (saveWaTemplate({ ...editing, title: editing.title.trim(), approvedName: editing.approvedName?.trim() || undefined })) {
                            setEditingTemplate(null);
                            showToast('success', 'Template saved', `${editing.title.trim()} (${editing.language})`);
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[#E88B2A] text-[#0A1628] font-bold"
                      >
                        Save template
                      </button>
                    </div>
                  </div>
                ) : (
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] text-[#E88B2A] uppercase tracking-wider">{tmpl.cat}</span>
                    <span className={`text-[10px] font-semibold ${isWhatsappProviderConnected && tmpl.approvedName ? 'text-emerald-400' : 'text-amber-300'}`}>
                      {isWhatsappProviderConnected && tmpl.approvedName ? `Approved: ${tmpl.approvedName}` : tmpl.language}
                    </span>
                  </div>
                  <h4 className="font-bold text-sm text-[#F4EFE6] mt-1">{tmpl.title}</h4>
                  <p className="text-zinc-300 text-xs mt-1.5 leading-relaxed bg-[#16263F] p-2 rounded border border-[#1C2D4A] font-sans" data-template-preview>
                    {preview.text}
                  </p>
                  {preview.missing.length > 0 && (
                    <p className="text-[10px] text-amber-300 mt-1" data-template-missing>Not on this job: {preview.missing.join(', ')}</p>
                  )}
                  {differsFromDefault(tmpl) && (
                    <p className="text-[10px] text-[#6E6A64] mt-1">Edited{tmpl.updatedBy ? ` by ${tmpl.updatedBy}` : ''}{tmpl.updatedAt ? ` on ${formatDateStandard(tmpl.updatedAt)}` : ''}</p>
                  )}
                </div>
                )}

                {!editing && (
                <div className="pt-2 border-t border-[#1C2D4A] flex flex-wrap justify-between gap-2">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      data-template-edit
                      disabled={!canEditTemplates}
                      title={canEditTemplates ? 'Edit this template' : perm.why('templates.edit')}
                      onClick={() => setEditingTemplate({ ...tmpl })}
                      className="text-xs font-bold text-sky-300 hover:underline disabled:opacity-40 disabled:no-underline"
                    >
                      Edit
                    </button>
                    {differsFromDefault(tmpl) && (
                      <button
                        type="button"
                        data-template-reset
                        disabled={!canEditTemplates}
                        title={canEditTemplates ? 'Put back the built-in text' : perm.why('templates.edit')}
                        onClick={() => { if (resetWaTemplate(tmpl.id)) showToast('info', 'Template reset', `${tmpl.title} is back to the built-in text.`); }}
                        className="text-xs font-bold text-[#A8A299] hover:underline disabled:opacity-40"
                      >
                        Reset to default
                      </button>
                    )}
                  </div>
                  <button
                    onClick={() => {
                      handleApplyTemplate(tmpl);
                      setActiveTab('inbox');
                    }}
                    className="text-xs font-bold text-[#E88B2A] hover:underline"
                  >
                    Use Template in Compose →
                  </button>
                </div>
                )}
              </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 3: TRIGGERS */}
      {activeTab === 'triggers' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
          <span className="font-bold text-sm text-[#F4EFE6] block pb-2 border-b border-[#1C2D4A]">
            Rules for automatic messages
          </span>

          {!isWhatsappProviderConnected && (
            <p className="text-[11px] text-amber-300" data-rules-inactive>Not active until WhatsApp is connected. A rule that is on sends nothing today.</p>
          )}
          <div className="space-y-2">
            {WA_RULES.map(r => {
              const on = Boolean(waRules[r.id]);
              return (
              <div key={r.id} data-rule={r.id} className="p-3 bg-[#16263F] border border-[#26395A] rounded-lg flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Bot className="w-4 h-4 text-[#E88B2A]" />
                  <span className="font-mono text-zinc-200">{r.rule}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <label className="flex items-center gap-1 text-[10px] text-[#A8A299]" title={canEditTemplates ? 'Turn this rule on or off' : perm.why('templates.edit')}>
                    <input type="checkbox" data-rule-toggle checked={on} disabled={!canEditTemplates} onChange={e => setWaRule(r.id, e.target.checked)} />
                    {on ? 'On' : 'Off'}
                  </label>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${isWhatsappProviderConnected && on ? 'bg-emerald-950 text-emerald-300 border-emerald-800' : 'bg-amber-950 text-amber-300 border-amber-800'}`}>
                    {isWhatsappProviderConnected ? (on ? 'Active' : 'Off') : 'Not active until WhatsApp is connected'}
                  </span>
                </div>
              </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 4: OPT-OUT LIST */}
      {activeTab === 'gateway' && (
        <div className="space-y-4">
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 text-[#A8A299]">
            <span className="font-bold text-sm text-[#F4EFE6] block pb-1">WhatsApp sending: <span className="text-amber-300">Not Configured</span></span>
            Messages open in WhatsApp or your mail app and you press send. Automatic sending needs a WhatsApp Business provider, which is a paid service and is not connected.
          </div>

          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2.5">
            <span className="font-bold text-sm text-[#F4EFE6] block">Numbers that asked for no WhatsApp messages ({optOutNumbers.length})</span>
            <div className="flex gap-2">
              <input
                type="text"
                value={newOptOutInput}
                onChange={e => setNewOptOutInput(e.target.value)}
                placeholder="Add a mobile number to the opt-out list"
                className="flex-1 bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-1.5 text-xs text-[#F4EFE6] font-mono"
              />
              <button
                type="button"
                onClick={() => {
                  const val = newOptOutInput.trim();
                  if (!val) return;
                  setOptOutNumbers(prev => {
                    const next = prev.includes(val) ? prev : [...prev, val];
                    return next;
                  });
                  setNewOptOutInput('');
                  showToast('info', 'Added to the opt-out list', `${val} is blocked for WhatsApp messages from here.`);
                }}
                className="px-3 py-1.5 rounded-lg bg-rose-950 border border-rose-700 text-rose-200 font-bold text-xs"
              >
                Add Opt-Out
              </button>
            </div>
            {optOutNumbers.length === 0 && <p className="text-[#A8A299]">Nobody has opted out.</p>}
            {optOutNumbers.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {optOutNumbers.map(num => (
                  <button
                    key={num}
                    type="button"
                    onClick={() => {
                      setOptOutNumbers(prev => {
                        const next = prev.filter(n => n !== num);
                        return next;
                      });
                    }}
                    className="px-2 py-0.5 rounded bg-rose-950/60 border border-rose-800 text-rose-300 font-mono text-[11px]"
                    title="Click to re-enable (opt back in)"
                  >
                    {shownContact(num)} ✕
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
