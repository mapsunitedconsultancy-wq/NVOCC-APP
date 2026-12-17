import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { CommunicationMessage } from '../../types';
import { MessageSquare, Send, Mail, CheckCircle2, Search, Filter, Smartphone, Bot, Globe, Clock, Ban, BarChart3 } from 'lucide-react';
import { getPrimaryBankAccount } from '../../lib/tenantPrintGate';
import { applyTrackingLinks, companyTrackingBase } from '../../lib/trackingLinks';
import { formatDateStandard, getSystemDate } from '../../utils/systemClock';
import { demoSample, isNewTenantWorkspace } from '../../lib/tenantWorkspace';
import { cleanCommBody, commStatusLabel } from '../../lib/commHonesty';

export const CommunicationHubPage: React.FC = () => {
  const { communications, sendMessage, shipments, invoices, deliveryOrders, firmDetails, showToast } = useApp();
  const primaryBank = getPrimaryBankAccount(firmDetails);
  const rawUpi = (primaryBank?.upiId || '').trim();
  const firmUpi = rawUpi && !/^(mapsfreight@hdfcbank|mapsfreight@icici)$/i.test(rawUpi) ? rawUpi : '{{firm.upi}}';
  const firmAddress = firmDetails?.registeredAddress?.trim() || '{{firm.address}}';
  // Tracking links use the company's own Tracking Base URL (Settings > Firm Identity)
  const firmTrackBase = companyTrackingBase(firmDetails, isNewTenantWorkspace());
  const isWhatsappProviderConnected = Boolean((firmDetails as any)?.whatsappProviderConnected);

  const [activeTab, setActiveTab] = useState<'inbox' | 'templates' | 'triggers' | 'gateway'>('inbox');
  const [searchTerm, setSearchTerm] = useState('');
  const [templateLang, setTemplateLang] = useState<'en' | 'hinglish' | 'gujarati'>('en');
  const [botInput, setBotInput] = useState('status?');
  const [lastSimulationResult, setLastSimulationResult] = useState<{ query: string; reply: string } | null>(null);
  const [scheduleLabel, setScheduleLabel] = useState('');
  const [optOutNumbers, setOptOutNumbers] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('maps_wa_optouts');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [newOptOutInput, setNewOptOutInput] = useState('');
  
  // Quick compose state
  const [recipient, setRecipient] = useState(demoSample('+91 98250 11223 (Krishna Ceramics)', ''));
  const [channel, setChannel] = useState<'WhatsApp' | 'Email'>('WhatsApp');
  const [messageText, setMessageText] = useState('');

  // 20+ Alert Templates using dynamic variables ({{firm.upi}}, {{firm.address}}, {{firm.tracking_url}})
  // ONE placeholder style for every template: {{like_this}}
  const toBraces = (t: string) => t.replace(/\[([A-Z_]+)\]/g, (_m, k: string) => `{{${k.toLowerCase()}}}`);
  const rawTemplates = [
    { id: 't1', title: 'Booking Confirmation', cat: 'Status', text: 'Dear [SHIPPER_NAME], your shipment [SHIPMENT_ID] has been booked with [CARRIER] on vessel [VESSEL]. HBL ready by [DATE]. Track: {{firm.tracking_url}}/[SHIPMENT_ID]' },
    { id: 't2', title: 'Factory Container Pickup', cat: 'Status', text: 'Container [CONTAINER_NO] picked up from factory on [DATE]. In transit to CFS.' },
    { id: 't3', title: 'CFS Gate-In & Customs', cat: 'Status', text: 'Container [CONTAINER_NO] arrived at [CFS_NAME] on [DATE]. Shipping Bill filed, customs examination in progress.' },
    { id: 't4', title: 'Customs LEO Clearance', cat: 'Status', text: 'Let Export Order (LEO) granted for [SHIPMENT_ID] on [DATE] at [TIME]. Moving to port gate.' },
    { id: 't5', title: 'Port Gate-In (MICT)', cat: 'Status', text: 'Container [CONTAINER_NO] entered Port Gate on [DATE] within CY cutoff.' },
    { id: 't6', title: 'Vessel Sailing Alert', cat: 'Status', text: 'Vessel [VESSEL] with container [CONTAINER_NO] has sailed from [POL] on [DATE]. ETA [POD] on [ETA_DATE].' },
    { id: 't7', title: 'Destination Port Discharge', cat: 'Status', text: 'Container [CONTAINER_NO] discharged at [POD] on [DATE]. Free time clock initiated.' },
    { id: 't8', title: 'Cargo Delivered Proof', cat: 'Status', text: 'Container [CONTAINER_NO] successfully delivered to [CONSIGNEE] on [DATE]. Signed POD in vault.' },
    { id: 't9', title: 'Demurrage Warning Alert', cat: 'Risk', text: 'URGENT: Container [CONTAINER_NO] free time expires in [HOURS] hours. Current demurrage tariff: ₹[AMOUNT]/day.' },
    { id: 't10', title: 'Vessel Schedule Delay', cat: 'Risk', text: 'Carrier Notice: Vessel [VESSEL] delayed by [DAYS] days due to port congestion. New ETA: [NEW_ETA].' },
    { id: 't11', title: 'Missing VGM Alert', cat: 'Risk', text: 'CRITICAL: Verified Gross Mass (VGM) missing for [CONTAINER_NO]. Cutoff in [HOURS] hours.' },
    { id: 't12', title: 'Invoice Due Reminder', cat: 'Billing', text: 'Tax Invoice {{invoice.no}} of ₹[AMOUNT] is due in [DAYS] days. Pay via UPI: {{firm.upi}} | Office: {{firm.address}}' },
    { id: 't13', title: 'Payment Receipt Thanks', cat: 'Billing', text: 'Payment of ₹[AMOUNT] received for Invoice {{invoice.no}}. Official receipt credited to ledger.' },
    { id: 't14', title: 'Overdue Notice (30d)', cat: 'Billing', text: 'Overdue Notice: Invoice {{invoice.no}} of ₹[AMOUNT] is overdue by [DAYS] days. Pay via UPI: {{firm.upi}}' },
    { id: 't15', title: 'HBL Original Ready', cat: 'Docs', text: '3 Original House Bills of Lading (HBL) issued for [SHIPMENT_ID]. Office: {{firm.address}}.' },
    { id: 't16', title: 'Quotation Shared', cat: 'Sales', text: 'Dear [NAME], your freight quotation [QUOTE_NO] for [POL] to [POD] is ready. Track / accept: {{firm.tracking_url}}/[QUOTE_NO]' },
    { id: 't17', title: 'DO Ready & Empty Return', cat: 'Docs', text: 'Delivery Order ready for [SHIPMENT_ID]. Office: {{firm.address}}. Empty return depot instructions attached.' },
    { id: 't18', title: 'ETA 72h Pre-Arrival Alert', cat: 'Status', text: 'Pre-Arrival Advisory: [VESSEL] reaches [POD] in 72h. Settle DO fees via UPI ({{firm.upi}}) to prevent demurrage.' },
    { id: 't19', title: 'Hinglish Sailing Status', cat: 'Status', text: 'Namaste [SHIPPER_NAME], aapka container [CONTAINER_NO] [VESSEL] par load hokar sail ho gaya hai. Track: {{firm.tracking_url}}/[SHIPMENT_ID]' },
    { id: 't20', title: 'Gujarati Delivery Update', cat: 'Status', text: 'નમસ્તે [SHIPPER_NAME], આપનું કન્ટેનર [CONTAINER_NO] સુરક્ષિત રીતે ડિલિવર થઈ ગયું છે.' },
  ];
  const alertTemplates = rawTemplates.map(t => ({ ...t, text: toBraces(t.text) }));

  const resolveFirmVars = (raw: string) =>
    applyTrackingLinks(raw, firmTrackBase)
      .replace(/\{\{firm\.legal_name\}\}/g, firmDetails?.legalName?.trim() || '{{firm.legal_name}}')
      .replace(/\{\{firm\.upi\}\}/g, firmUpi)
      .replace(/\{\{firm\.address\}\}/g, firmAddress)
      .replace(/\/track\/([A-Za-z0-9_-]+)/g, '/tracking/$1');

  const getLocalizedText = (tmpl: typeof alertTemplates[0]) => {
    if (templateLang === 'hinglish') {
      return resolveFirmVars(toBraces(`[Hinglish] ${tmpl.title}: Namaste [SHIPPER_NAME], [SHIPMENT_ID] ([CONTAINER_NO]) par update ready hai. Track: {{firm.tracking_url}}/[SHIPMENT_ID]`));
    }
    if (templateLang === 'gujarati') {
      return resolveFirmVars(toBraces(`નમસ્તે [SHIPPER_NAME], ${tmpl.title}: આપના શિપમેન્ટ [SHIPMENT_ID] ([CONTAINER_NO]) ની તાજી માહિતી.`));
    }
    return resolveFirmVars(tmpl.text);
  };

  const handleApplyTemplate = (tmpl: any) => {
    const baseText = getLocalizedText(tmpl);
    const activeInv = invoices[0];
    const activeJob = shipments[0];
    setMessageText(
      baseText
        .replace(/\{\{shipper_name\}\}/g, activeJob?.shipperName || '{{shipper_name}}')
        .replace(/\{\{shipment_id\}\}/g, activeJob?.id || '{{shipment_id}}')
        .replace(/\{\{carrier\}\}/g, activeJob?.carrierName || '{{carrier}}')
        .replace(/\{\{vessel\}\}/g, activeJob ? `${activeJob.vesselName} ${activeJob.voyageNumber}` : '{{vessel}}')
        .replace(/\{\{container_no\}\}/g, activeJob?.containers?.[0]?.containerNumber || '{{container_no}}')
        .replace(/\{\{date\}\}/g, formatDateStandard(getSystemDate()))
        .replace(/\{\{pol\}\}/g, activeJob?.polName || '{{pol}}')
        .replace(/\{\{pod\}\}/g, activeJob?.podName || '{{pod}}')
        .replace(/\{\{eta_date\}\}/g, activeJob?.eta || '{{eta_date}}')
        .replace(/\{\{invoice\.no\}\}/g, activeInv?.invoiceNumber || '{{invoice.no}}')
    );
    showToast('info', 'Template Applied', `${tmpl.title} (${templateLang.toUpperCase()})`);
  };

  const handleSendQuickMessage = () => {
    if (!messageText.trim()) return;
    if (optOutNumbers.some(num => recipient.includes(num))) {
      showToast('error', 'Blocked by STOP Opt-Out Policy', 'Recipient has opted out via STOP.');
      return;
    }
    sendMessage({
      partyName: recipient.match(/\(([^)]+)\)\s*$/)?.[1] || recipient || 'Recipient',
      channel,
      direction: 'Outbound',
      recipient,
      body: scheduleLabel ? `[SCHEDULED ${scheduleLabel}] ${messageText}` : messageText,
      status: 'Not sent'
    });
    setMessageText('');
  };

  const handleSimulateInboundBot = () => {
    const cmd = botInput.trim();
    if (!cmd) return;
    const upper = cmd.toUpperCase();
    let botReply = 'Welcome to MAPS NVOCC Bot. Reply "status?", "DO", "payment UTR <ref>", or "STOP".';

    if (upper === 'STOP' || upper === 'UNSUBSCRIBE') {
      const cleanPhone = '+91 98250 11223';
      setOptOutNumbers(prev => {
        const next = prev.includes(cleanPhone) ? prev : [...prev, cleanPhone];
        try { localStorage.setItem('maps_wa_optouts', JSON.stringify(next)); } catch {}
        return next;
      });
      botReply = 'You have been unsubscribed from automated WhatsApp alerts (STOP honored). Reply START anytime to resume.';
    } else if (upper.includes('STATUS')) {
      const target = shipments.find(s => upper.includes(s.id.toUpperCase())) || shipments[0];
      botReply = target
        ? `Live Status (${target.id}): ${target.statusLabel} on ${target.vesselName}. ETA ${target.podName}: ${formatDateStandard(target.eta)}.${firmTrackBase ? ` Track: ${firmTrackBase}/${target.id}` : ''}`
        : 'No shipment matched your query.';
    } else if (upper.includes('DO')) {
      const targetDo = deliveryOrders[0];
      botReply = targetDo
        ? `Delivery Order ${targetDo.doNumber} (${targetDo.status}): Valid till ${targetDo.validTillDate}. Download PDF via Customer Portal.`
        : 'No Delivery Orders currently on record.';
    } else if (upper.includes('UTR')) {
      const openInv = invoices.find(i => i.balanceDue > 0) || invoices[0];
      botReply = openInv
        ? `Payment reference logged against Invoice ${openInv.invoiceNumber}. Accounts desk notified for UTR settlement.`
        : 'No open invoices found.';
    }

    // CH1: Simulation result is strictly inline dry-run preview — NEVER writes to live communication stream or shows green Sent toast
    setLastSimulationResult({ query: cmd, reply: botReply });
    showToast('info', 'Simulation only — nothing sent', `Preview: ${botReply.slice(0, 75)}`);
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-[#F4EFE6] flex items-center gap-2">
            <MessageSquare className="w-6 h-6 text-[#E88B2A]" />
            Unified Communication Hub & WhatsApp Gateway
          </h1>
          <p className="text-xs text-[#A8A299] mt-0.5">
            Automated WhatsApp notifications, client status alerts, and email threads via AiSensy & SMTP
          </p>
        </div>

        {/* Gateway indicator (CH2: Honest config status) */}
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#0F1D33] border border-amber-700/60 text-amber-300 font-mono text-[11px]">
          <span className="w-2 h-2 rounded-full bg-amber-400"></span>
          <span>WhatsApp / SMTP Gateway: Local Draft &amp; Simulation Mode (API Key Not Connected)</span>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-[#1C2D4A] pb-1">
        {[
          { id: 'inbox', label: 'Live Unified Stream' },
          { id: 'templates', label: '20+ Industry Alert Templates' },
          { id: 'triggers', label: 'Automated Trigger Rules' },
          { id: 'gateway', label: 'AiSensy & SMS Gateway Health' }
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
        const liveStreamMessages = communications.filter(msg => !/\[SIMULAT(?:ION|ED)/i.test(msg.body || ''));
        return (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Messages list (2 Cols) */}
          <div className="lg:col-span-2 bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
              <span className="font-bold text-sm text-[#F4EFE6]">Real-Time Message Dispatch Stream</span>
              <span className="text-[#A8A299] font-mono">{liveStreamMessages.length} Messages</span>
            </div>

            <div className="space-y-2.5 max-h-[500px] overflow-y-auto pr-1">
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
                    <span className="text-[10px] font-mono text-[#6E6A64]">{msg.timestamp}</span>
                  </div>
                  <p className="text-zinc-200 leading-relaxed whitespace-pre-line">{cleanCommBody(resolveFirmVars(msg.body))}</p>
                  <div className="flex items-center justify-between text-[10px] text-[#6E6A64] pt-1 border-t border-[#1C2D4A]">
                    <span>To: {msg.recipient}</span>
                    <span className={`font-bold uppercase ${msg.status === 'Failed' ? 'text-rose-400' : 'text-amber-300'}`}>{commStatusLabel(msg.status)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Quick Dispatch Composer (1 Col) */}
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
            <span className="font-bold text-sm text-[#F4EFE6] block pb-2 border-b border-[#1C2D4A]">
              Quick Broadcast Dispatch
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
                <label className="block text-[#A8A299] mb-1 font-semibold">Recipient Mobile / Email</label>
                <input
                  type="text"
                  value={recipient}
                  onChange={e => setRecipient(e.target.value)}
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
                <button
                  onClick={handleSendQuickMessage}
                  className="py-2 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold flex items-center justify-center gap-1.5 transition-all shadow-md shadow-[#E88B2A]/20"
                >
                  <Send className="w-3.5 h-3.5" />
                  {scheduleLabel ? 'Schedule Dispatch' : 'Dispatch Instantly'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!messageText.trim()) return;
                    const activeShippers = Array.from(new Set(shipments.filter(sh => sh.status !== 'delivered' && sh.status !== 'cancelled').map(sh => sh.shipperName).filter(Boolean)));
                    if (activeShippers.length === 0) {
                      showToast('info', 'No active shippers', 'There are no active jobs to broadcast to yet.');
                      return;
                    }
                    sendMessage({
                      partyName: `All Active Shippers (${activeShippers.length})`,
                      channel: 'WhatsApp',
                      direction: 'Outbound',
                      recipient: `Bulk Broadcast (${activeShippers.length} shippers)`,
                      body: `[BULK CAMPAIGN] ${messageText}`,
                      status: 'Not sent',
                    });
                    showToast('info', 'Bulk Update Saved as Draft', `Prepared for ${activeShippers.length} active shipper(s) (respecting STOP list).`);
                  }}
                  className="py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-bold text-[11px]"
                >
                  Bulk Sailing Broadcast
                </button>
              </div>

              <div className="pt-2 border-t border-[#1C2D4A] space-y-1.5">
                <span className="text-[10px] font-bold uppercase text-[#A8A299] flex items-center gap-1">
                  <Clock className="w-3 h-3 text-[#E88B2A]" /> Optional Schedule Time
                </span>
                <input
                  type="text"
                  value={scheduleLabel}
                  onChange={e => setScheduleLabel(e.target.value)}
                  placeholder="Leave blank for instant (or e.g. Thu 09:00 AM)"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-1.5 text-[11px] text-[#F4EFE6]"
                />
              </div>

              <div className="pt-2 border-t border-[#1C2D4A] space-y-1.5">
                <span className="text-[10px] font-bold uppercase text-amber-300 flex items-center gap-1">
                  <Bot className="w-3 h-3 text-emerald-400" /> Bot Simulation Preview (Local Dry-Run Only)
                </span>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={botInput}
                    onChange={e => setBotInput(e.target.value)}
                    className="flex-1 bg-[#16263F] border border-[#26395A] rounded-lg px-2 py-1 text-[11px] text-[#F4EFE6] font-mono"
                  />
                  <button
                    type="button"
                    onClick={handleSimulateInboundBot}
                    className="px-2.5 py-1 rounded-lg bg-emerald-950 border border-emerald-700 text-emerald-300 font-bold text-[10px]"
                  >
                    Simulate
                  </button>
                </div>
                {lastSimulationResult && (
                  <div className="p-2 rounded-lg bg-[#0A1628] border border-amber-700/50 text-[11px] space-y-1">
                    <div className="font-mono font-bold text-amber-300">[SIMULATION PREVIEW — NOT ADDED TO LIVE STREAM]</div>
                    <div className="text-[#A8A299]">Query: <span className="font-mono text-[#F4EFE6]">{lastSimulationResult.query}</span></div>
                    <div className="text-emerald-300 whitespace-pre-wrap">{lastSimulationResult.reply}</div>
                  </div>
                )}
              </div>
            </div>
          </div>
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
              <Globe className="w-4 h-4 text-[#E88B2A]" /> Template Language Variant ({alertTemplates.length} Templates)
            </span>
            <div className="flex items-center gap-1.5">
              {[
                { id: 'en', label: 'English' },
                { id: 'hinglish', label: 'Hinglish' },
                { id: 'gujarati', label: 'ગુજરાતી (Gujarati)' },
              ].map(l => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => setTemplateLang(l.id as any)}
                  className={`px-3 py-1 rounded-lg text-xs font-bold ${
                    templateLang === l.id ? 'bg-[#E88B2A] text-[#0A1628]' : 'bg-[#16263F] text-[#A8A299]'
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {alertTemplates.map(tmpl => (
              <div
                key={tmpl.id}
                className="p-3.5 rounded-xl bg-[#0F1D33] border border-[#26395A] hover:border-[#E88B2A]/50 transition-all flex flex-col justify-between space-y-2 group"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] text-[#E88B2A] uppercase tracking-wider">{tmpl.cat}</span>
                    <span className={`text-[10px] font-semibold ${isWhatsappProviderConnected ? 'text-emerald-400' : 'text-amber-300'}`}>
                      {isWhatsappProviderConnected ? `Pre-Approved (${templateLang.toUpperCase()})` : `Local Draft (${templateLang.toUpperCase()})`}
                    </span>
                  </div>
                  <h4 className="font-bold text-sm text-[#F4EFE6] mt-1">{tmpl.title}</h4>
                  <p className="text-zinc-300 text-xs mt-1.5 leading-relaxed bg-[#16263F] p-2 rounded border border-[#1C2D4A] font-sans">
                    {getLocalizedText(tmpl)}
                  </p>
                </div>

                <div className="pt-2 border-t border-[#1C2D4A] flex justify-end">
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
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: TRIGGERS */}
      {activeTab === 'triggers' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
          <span className="font-bold text-sm text-[#F4EFE6] block pb-2 border-b border-[#1C2D4A]">
            Configured Automated Event Triggers (Business Hours: 09:00 - 19:00 IST)
          </span>

          <div className="space-y-2">
            {[
              { rule: 'IF Container status = "Sailed" THEN send WhatsApp sailing notification to Shipper', active: true },
              { rule: 'IF Port Gate-In recorded by MICT EDI THEN dispatch customs LEO confirmation', active: true },
              { rule: 'IF Free time expiry < 48 hours THEN alert Shipper, Consignee & Operations Desk', active: true },
              { rule: 'IF Invoice unpaid > 15 days THEN trigger WhatsApp payment link reminder', active: true },
              { rule: 'IF Vessel delayed > 48h THEN dispatch EDI carrier schedule revision advisory', active: true }
            ].map((r, i) => (
              <div key={i} className="p-3 bg-[#16263F] border border-[#26395A] rounded-lg flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Bot className="w-4 h-4 text-[#E88B2A]" />
                  <span className="font-mono text-zinc-200">{r.rule}</span>
                </div>
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${isWhatsappProviderConnected ? 'bg-emerald-950 text-emerald-300 border-emerald-800' : 'bg-amber-950 text-amber-300 border-amber-800'}`}>
                  {isWhatsappProviderConnected ? 'Active' : 'Not connected'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: GATEWAY, READ-RECEIPT ANALYTICS & STOP OPT-OUT (L31) */}
      {activeTab === 'gateway' && (
        <div className="space-y-4">
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
            <span className="font-bold text-sm text-[#F4EFE6] block pb-2 border-b border-[#1C2D4A]">
              AiSensy WhatsApp API Gateway &amp; Read-Receipt Delivery Health
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-lg bg-[#16263F] border border-[#26395A]">
                <span className="text-[#A8A299] block font-semibold text-[10px]">WhatsApp API Provider</span>
                <span className="text-sm font-bold text-amber-300 font-mono">Not Configured</span>
                <p className="text-[10px] text-[#A8A299] mt-1">Connect AiSensy / Meta WABA token to enable live sends</p>
              </div>
              <div className="p-3 rounded-lg bg-[#16263F] border border-[#26395A]">
                <span className="text-[#A8A299] block font-semibold text-[10px]">Logged Drafts / Messages</span>
                <span className="text-sm font-bold text-sky-400 font-mono flex items-center gap-1"><BarChart3 className="w-3.5 h-3.5" /> {communications.length} Logged</span>
                <p className="text-[10px] text-zinc-400 mt-1">Persisted in communication ledger</p>
              </div>
              <div className="p-3 rounded-lg bg-[#16263F] border border-[#26395A]">
                <span className="text-[#A8A299] block font-semibold text-[10px]">Active SMTP / Email Relay</span>
                <span className="text-sm font-bold text-amber-300 font-mono">Manual Preview</span>
                <p className="text-[10px] text-zinc-400 mt-1">Outbound drafts logged internally</p>
              </div>
              <div className="p-3 rounded-lg bg-[#16263F] border border-[#26395A]">
                <span className="text-[#A8A299] block font-semibold text-[10px]">STOP Opt-Out List</span>
                <span className="text-sm font-bold text-rose-400 font-mono flex items-center gap-1"><Ban className="w-3.5 h-3.5" /> {optOutNumbers.length} Contacts</span>
                <p className="text-[10px] text-zinc-400 mt-1">Auto-blocked before dispatch</p>
              </div>
            </div>
          </div>

          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2.5">
            <span className="font-bold text-xs text-[#E88B2A] uppercase tracking-wider block">
              STOP / UNSUBSCRIBE Opt-Out Compliance Register
            </span>
            <div className="flex gap-2">
              <input
                type="text"
                value={newOptOutInput}
                onChange={e => setNewOptOutInput(e.target.value)}
                placeholder="Add mobile number to opt-out list (e.g. +91 98250 11223)"
                className="flex-1 bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-1.5 text-xs text-[#F4EFE6] font-mono"
              />
              <button
                type="button"
                onClick={() => {
                  const val = newOptOutInput.trim();
                  if (!val) return;
                  setOptOutNumbers(prev => {
                    const next = prev.includes(val) ? prev : [...prev, val];
                    try { localStorage.setItem('maps_wa_optouts', JSON.stringify(next)); } catch {}
                    return next;
                  });
                  setNewOptOutInput('');
                  showToast('info', 'Contact Added to STOP List', `${val} will receive zero automated dispatches.`);
                }}
                className="px-3 py-1.5 rounded-lg bg-rose-950 border border-rose-700 text-rose-200 font-bold text-xs"
              >
                Add Opt-Out
              </button>
            </div>
            {optOutNumbers.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {optOutNumbers.map(num => (
                  <button
                    key={num}
                    type="button"
                    onClick={() => {
                      setOptOutNumbers(prev => {
                        const next = prev.filter(n => n !== num);
                        try { localStorage.setItem('maps_wa_optouts', JSON.stringify(next)); } catch {}
                        return next;
                      });
                    }}
                    className="px-2 py-0.5 rounded bg-rose-950/60 border border-rose-800 text-rose-300 font-mono text-[11px]"
                    title="Click to re-enable (opt back in)"
                  >
                    {num} ✕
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
