import React, { useState } from 'react';
import { buildTrackingUrl } from '../../lib/tenantPrintGate';
import { formatDateStandard, formatSystemTime, getSystemDate } from '../../utils/systemClock';
import { getNow } from '../../lib/time';
import {
  MessageSquare,
  Send,
  Copy,
  ExternalLink,
  X,
  Check,
  Smartphone,
  ShieldCheck,
  Tag,
  Globe,
  Clock,
  Ban,
  Users
} from 'lucide-react';
import { useApp } from '../../context/AppContext';

type WaLang = 'en' | 'hinglish' | 'gujarati';

const WA_TEMPLATE_LIBRARY: Array<{
  id: string;
  label: string;
  en: string;
  hinglish: string;
  gujarati: string;
}> = [
  { id: 'booked', label: 'Booked — Confirmation', en: 'Dear {{party}}, booking {{ref}} confirmed. Container & gate-in schedule shortly.', hinglish: 'Namaste {{party}}, aapki booking {{ref}} confirm ho gayi hai. Jaldi gate-in details share karenge.', gujarati: 'નમસ્તે {{party}}, આપની બુકિંગ {{ref}} કન્ફર્મ થઈ ગઈ છે.' },
  { id: 'stuffed', label: 'Factory Stuffed', en: 'Dear {{party}}, container stuffed at factory for {{ref}}. Moving towards CFS.', hinglish: 'Namaste {{party}}, {{ref}} ka container factory se stuff hokar CFS ke liye nikal gaya hai.', gujarati: 'નમસ્તે {{party}}, {{ref}} માટે કન્ટેનર સ્ટફિંગ પૂર્ણ થયું છે.' },
  { id: 'gate_in', label: 'CFS / Port Gate-In', en: 'Dear {{party}}, {{ref}} gated-in at Mundra terminal within CY cutoff.', hinglish: 'Namaste {{party}}, {{ref}} Mundra port gate ke andar time pe gate-in ho gaya hai.', gujarati: 'નમસ્તે {{party}}, {{ref}} મુન્દ્રા પોર્ટ ગેટ-ઈન થઈ ગયું છે.' },
  { id: 'vgm_ok', label: 'SOLAS VGM Verified', en: 'VGM SR1 filed & VERMAS accepted by carrier for {{ref}}.', hinglish: '{{ref}} ka VGM SR1 weighment verified hokar line ko submit ho gaya hai.', gujarati: '{{ref}} માટે VGM SR1 સફળતાપૂર્વક સબમિટ થયું છે.' },
  { id: 'sb_filed', label: 'Shipping Bill Filed', en: 'ICEGATE Shipping Bill filed for {{ref}}. Queued for customs examination.', hinglish: '{{ref}} ka Shipping Bill ICEGATE pe file ho gaya hai.', gujarati: '{{ref}} માટે ICEGATE શિપિંગ બિલ ફાઈલ થયું છે.' },
  { id: 'leo', label: 'LEO Granted', en: 'Customs Let Export Order (LEO) granted for {{ref}}. Cleared for vessel loading.', hinglish: '{{ref}} ko Customs LEO mil gaya hai! Vessel loading ke liye clear hai.', gujarati: '{{ref}} માટે કસ્ટમ્સ LEO મંજૂર થયું છે.' },
  { id: 'sailed', label: 'Vessel Sailed', en: 'Dear {{party}}, shipment {{ref}} has sailed onboard vessel. Tracking link attached.', hinglish: 'Namaste {{party}}, {{ref}} ka vessel sail ho gaya hai. Live link attach kiya hai.', gujarati: 'નમસ્તે {{party}}, {{ref}} નું જહાજ રવાના થયું છે.' },
  { id: 'eta_reminder', label: 'ETA 72h Arrival Advisory', en: 'Arrival advisory for {{ref}}: vessel ETA in 72 hours. Keep DO docs ready.', hinglish: '{{ref}} ka vessel 72 ghante me pahunchega. DO documents ready rakhein.', gujarati: '{{ref}} નું જહાજ 72 કલાકમાં આવશે. કૃપા કરી DO દસ્તાવેજો તૈયાર રાખો.' },
  { id: 'do_ready', label: 'Delivery Order Ready', en: 'Delivery Order issued & ready for {{ref}}. Check empty return yard instructions.', hinglish: '{{ref}} ka DO release ho gaya hai. PDF check karein.', gujarati: '{{ref}} માટે ડિલિવરી ઓર્ડર (DO) તૈયાર છે.' },
  { id: 'invoice_due', label: 'Invoice Payment Due', en: 'Reminder: Tax Invoice for {{ref}} is due. Please settle via company bank/UPI listed on invoice.', hinglish: 'Gentle reminder {{party}}: {{ref}} ka invoice due hai. UPI se pay karein.', gujarati: 'નમસ્તે {{party}}, {{ref}} નું ઇન્વોઇસ પેમેન્ટ બાકી છે.' },
  { id: 'overdue', label: 'Overdue D&D / Balance Alert', en: 'URGENT for {{party}}: {{ref}} requires immediate attention to avoid demurrage.', hinglish: 'URGENT {{party}}: {{ref}} par demurrage lag sakta hai, turant action lein.', gujarati: 'તાકીદનું: {{ref}} પર ડેમરેજ ટાળવા માટે તુરંત પગલાં લો.' },
  { id: 'delivered', label: 'Cargo Delivered (POD)', en: 'Shipment {{ref}} safely delivered & empty returned. Signed POD uploaded to Portal.', hinglish: '{{ref}} safely deliver ho gaya hai aur empty container return ho gaya.', gujarati: '{{ref}} માલ સફળતાપૂર્વક ડિલિવર થયો છે.' },
];

interface WhatsAppPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  recipientName: string;
  phoneNumber?: string;
  defaultMessage: string;
  shipmentId?: string;
  docTitle?: string;
}

export const WhatsAppPreviewModal: React.FC<WhatsAppPreviewModalProps> = ({
  isOpen,
  onClose,
  recipientName,
  phoneNumber = '',
  defaultMessage,
  shipmentId,
  docTitle
}) => {
  const { sendMessage, showToast, waOptOuts, setWaOptOuts } = useApp();
  const [messageText, setMessageText] = useState(defaultMessage);
  const [copied, setCopied] = useState(false);
  // Fix 10 A7: no invented number. The phone starts from the party's WhatsApp/phone (passed in) or blank; the user
  // can type one, and "Open in WhatsApp" stays disabled until a usable number is present.
  const [phone, setPhone] = useState(phoneNumber || '');
  const [language, setLanguage] = useState<WaLang>('en');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('custom');
  const [dispatchMode, setDispatchMode] = useState<'now' | 'schedule' | 'bulk'>('now');
  const [scheduleAt, setScheduleAt] = useState<string>('Tomorrow 09:00 AM');
  // Fix 10 A3: opt-out list comes from AppContext (company-level, synced)
  const optOutList = waOptOuts;
  const setOptOutList = setWaOptOuts;

  const hasDialableNumber = phone.replace(/[^0-9]/g, '').length >= 8;
  const isRecipientOptedOut = optOutList.includes(phone.trim());

  const toggleRecipientOptOut = () => {
    const clean = phone.trim();
    if (!clean) return;
    setOptOutList(prev => {
      const next = prev.includes(clean) ? prev.filter(p => p !== clean) : [...prev, clean];
      return next;
    });
  };

  const applyLocalizedTemplate = (tplId: string, lang: WaLang) => {
    setSelectedTemplateId(tplId);
    setLanguage(lang);
    const found = WA_TEMPLATE_LIBRARY.find(t => t.id === tplId);
    if (!found) return;
    const raw = found[lang]
      .replace(/\{\{party\}\}/g, recipientName)
      .replace(/\{\{ref\}\}/g, shipmentId || '');
    setMessageText(raw);
  };

  // Sync if defaultMessage changes
  React.useEffect(() => {
    setMessageText(defaultMessage);
  }, [defaultMessage]);

  if (!isOpen) return null;

  const handleCopy = () => {
    navigator.clipboard.writeText(messageText);
    setCopied(true);
    showToast('info', 'Message Copied', 'WhatsApp message copied to clipboard');
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSendApi = () => {
    if (isRecipientOptedOut) {
      showToast('error', 'Dispatch Blocked (STOP Opt-Out)', `${phone} has opted out of WhatsApp alerts.`);
      return;
    }
    const modeLabel =
      dispatchMode === 'schedule'
        ? `[SCHEDULED ${scheduleAt}] `
        : dispatchMode === 'bulk'
        ? '[BULK CAMPAIGN] '
        : '';
    sendMessage({
      shipmentId,
      partyName: recipientName,
      channel: 'WhatsApp',
      direction: 'Outbound',
      recipient: `${recipientName} (${phone})`,
      body: `${modeLabel}${messageText}`,
      // No WhatsApp gateway is connected (Settings > Integrations), so nothing is sent from here
      status: 'Draft'
    });
    showToast(
      'info',
      'Saved to the message log, not sent',
      `WhatsApp is not connected, so nothing was sent to ${phone}. Use "Open in WhatsApp" to send this message yourself.`
    );
    onClose();
  };

  const handleOpenWhatsAppWeb = () => {
    const encoded = encodeURIComponent(messageText);
    const cleanPhone = phone.replace(/[^0-9]/g, '');
    window.open(`https://wa.me/${cleanPhone}?text=${encoded}`, '_blank');
    sendMessage({
      shipmentId,
      partyName: recipientName,
      channel: 'WhatsApp',
      direction: 'Outbound',
      recipient: `${recipientName} (${phone})`,
      body: messageText,
      status: 'Draft' // Fix 11 I3: opened in WhatsApp for the person to send; never logged as sent by the app
    });
    onClose();
  };

  const insertVariable = (variable: string) => {
    setMessageText(prev => prev + ' ' + variable);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
      <div 
        className="bg-[#0A1628] border border-[#26395A] rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={e => e.stopPropagation()}
      >
        {/* WhatsApp Top Header Bar */}
        <div className="bg-[#075E54] text-white p-3.5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-[#128C7E] flex items-center justify-center font-bold text-sm shadow">
              <MessageSquare className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <h3 className="font-semibold text-sm leading-tight">{recipientName}</h3>
                <span className="text-[10px] bg-[#128C7E] px-1.5 py-0.2 rounded font-mono">
                  Verified Business
                </span>
              </div>
              <p className="text-[11px] text-emerald-100 flex items-center gap-1 mt-0.5">
                <Smartphone className="w-3 h-3" />
                <input
                  type="text"
                  value={phone}
                  onChange={e => setPhone(e.target.value)}
                  className="bg-transparent border-b border-emerald-300/40 text-xs text-white focus:outline-none w-32 font-mono"
                />
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-white/10 text-emerald-100 hover:text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Info Banner & Template / Language / Schedule Controls (L31) */}
        <div className="bg-[#10233F] border-b border-[#1C2D4A] px-4 py-2 space-y-2 text-xs text-[#A8A299]">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              WhatsApp message preview
            </span>
            <button
              type="button"
              onClick={toggleRecipientOptOut}
              className={`px-2 py-0.5 rounded text-[10px] font-bold flex items-center gap-1 border ${
                isRecipientOptedOut
                  ? 'bg-rose-950 text-rose-300 border-rose-700'
                  : 'bg-[#16263F] text-[#A8A299] border-[#26395A] hover:text-[#F4EFE6]'
              }`}
              title="Toggle WhatsApp STOP Opt-Out status"
            >
              <Ban className="w-3 h-3" />
              {isRecipientOptedOut ? 'Opted Out (STOP)' : 'Active (Opted In)'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
            <select
              value={selectedTemplateId}
              onChange={e => applyLocalizedTemplate(e.target.value, language)}
              className="sm:col-span-2 bg-[#16263F] border border-[#26395A] rounded px-2 py-1 text-[11px] text-[#F4EFE6]"
            >
              <option value="custom">Custom / Pre-Filled Context Message</option>
              {WA_TEMPLATE_LIBRARY.map(t => (
                <option key={t.id} value={t.id}>{t.label}</option>
              ))}
            </select>

            <div className="flex items-center gap-1 bg-[#16263F] border border-[#26395A] rounded px-2 py-1 text-[11px]">
              <Globe className="w-3 h-3 text-[#E88B2A] shrink-0" />
              <select
                value={language}
                onChange={e => applyLocalizedTemplate(selectedTemplateId === 'custom' ? 'sailed' : selectedTemplateId, e.target.value as WaLang)}
                className="bg-transparent text-[#F4EFE6] w-full focus:outline-none"
              >
                <option value="en" className="bg-[#0F1D33]">English</option>
                <option value="hinglish" className="bg-[#0F1D33]">Hinglish</option>
                <option value="gujarati" className="bg-[#0F1D33]">ગુજરાતી (Gujarati)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setDispatchMode('now')}
                className={`px-2 py-0.5 rounded font-semibold ${dispatchMode === 'now' ? 'bg-emerald-600 text-slate-950' : 'bg-[#16263F] text-[#A8A299]'}`}
              >
                Send Now
              </button>
              <button
                type="button"
                onClick={() => setDispatchMode('schedule')}
                className={`px-2 py-0.5 rounded font-semibold flex items-center gap-1 ${dispatchMode === 'schedule' ? 'bg-amber-500 text-slate-950' : 'bg-[#16263F] text-[#A8A299]'}`}
              >
                <Clock className="w-2.5 h-2.5" /> Schedule
              </button>
              <button
                type="button"
                onClick={() => setDispatchMode('bulk')}
                className={`px-2 py-0.5 rounded font-semibold flex items-center gap-1 ${dispatchMode === 'bulk' ? 'bg-sky-500 text-slate-950' : 'bg-[#16263F] text-[#A8A299]'}`}
              >
                <Users className="w-2.5 h-2.5" /> Bulk Sailing
              </button>
            </div>
            {dispatchMode === 'schedule' && (
              <input
                type="text"
                value={scheduleAt}
                onChange={e => setScheduleAt(e.target.value)}
                className="bg-[#16263F] border border-[#26395A] rounded px-2 py-0.5 text-[10px] text-[#F4EFE6] font-mono w-36"
              />
            )}
          </div>
        </div>

        {/* WhatsApp Chat Simulated Screen */}
        <div className="p-4 bg-[#0B141B] flex-1 overflow-y-auto space-y-3">
          {/* WhatsApp message bubble */}
          <div className="bg-[#005C4B] text-white rounded-lg rounded-tr-none p-3.5 max-w-[92%] ml-auto shadow-md border border-[#02735E]/40 font-sans">
            <div className="text-[11px] text-emerald-200 font-semibold mb-1 flex items-center justify-between">
              <span>Message preview</span>
              <span className="font-mono text-[9px] text-emerald-300">{formatDateStandard(getNow())} {formatSystemTime(getNow(), false)}</span>
            </div>

            <textarea
              value={messageText}
              onChange={e => setMessageText(e.target.value)}
              rows={8}
              className="w-full bg-black/20 rounded p-2 text-xs text-white font-sans leading-relaxed resize-none focus:outline-none border border-emerald-500/20 focus:border-emerald-400"
              placeholder="Type or edit your WhatsApp template..."
            />

            {docTitle && (
              <div className="mt-2.5 p-2 bg-[#024B3D] rounded border border-emerald-600/30 flex items-center justify-between text-xs">
                <span className="truncate text-emerald-100 font-medium">📎 {docTitle}</span>
                <span className="text-[10px] text-emerald-300 font-mono">PDF Stamped</span>
              </div>
            )}

            <div className="mt-2 flex items-center justify-end gap-1 text-[10px] text-emerald-300 font-mono">
              <span>Read</span>
              <span className="text-sky-300 font-bold">✓✓</span>
            </div>
          </div>

          {/* Quick Insert Variables */}
          <div className="space-y-1.5 pt-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#A8A299] flex items-center gap-1">
              <Tag className="w-3 h-3 text-[#E88B2A]" />
              Quick Variables:
            </span>
            <div className="flex flex-wrap gap-1 text-[10px]">
              {[
                buildTrackingUrl(null, shipmentId || ''),
                `ETA: ${formatDateStandard(getSystemDate())}`,
                'Mundra APSEZ Berth 2',
                'Container: MSKU2345671',
                'LUT Reference Ready'
              ].map((v, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => insertVariable(v)}
                  className="px-2 py-0.5 rounded bg-[#16263F] hover:bg-[#1E3558] text-[#A8A299] hover:text-[#F4EFE6] border border-[#26395A] transition-colors"
                >
                  +{v}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="bg-[#0F1D33] p-3.5 border-t border-[#1C2D4A] flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1E3558] text-xs font-semibold text-[#F4EFE6] border border-[#26395A] transition-colors"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-[#A8A299]" />}
            {copied ? 'Copied!' : 'Copy Text'}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleOpenWhatsAppWeb}
              disabled={!hasDialableNumber}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1D3557] hover:bg-[#254572] text-xs font-semibold text-[#F4EFE6] border border-[#26395A] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              title={hasDialableNumber ? 'Open chat in WhatsApp Web' : 'Add the recipient\u2019s WhatsApp number first'}
            >
              <ExternalLink className="w-3.5 h-3.5 text-emerald-400" />
              Open WhatsApp Web
            </button>

            <button
              type="button"
              onClick={handleSendApi}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#25D366] hover:bg-[#20ba59] text-xs font-bold text-slate-950 shadow-md shadow-emerald-900/40 transition-all"
            >
              <Send className="w-3.5 h-3.5" />
              Send via Business API
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
