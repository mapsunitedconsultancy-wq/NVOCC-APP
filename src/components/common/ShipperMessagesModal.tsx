import { copyText, COPY_REFUSED } from '../../lib/copyText';
import React, { useEffect, useRef, useState } from 'react';
import { Copy, Mail, MessageSquare } from 'lucide-react';
import { Modal } from './Modal';
import { useApp } from '../../context/AppContext';
import { chaseLogRow, type ChaseMessage } from '../../lib/cutoffBoard';
import { hasDialableWhatsApp } from '../../lib/waNumber';

interface Props {
  title: string;
  messages: ChaseMessage[];
  onClose: () => void;
  /** who the messages are for (default: shipper) */
  who?: string;
}

/**
 * Fix 13 C3 / C5: one ready message per shipper. The app sends nothing: each row opens WhatsApp or the mail app, or copies
 * the text, and is logged in Communication Hub (Draft, then Opened).
 */
export const ShipperMessagesModal: React.FC<Props> = ({ title, messages, onClose, who = 'shipper' }) => {
  const { communications, logDrafts, markDraftOpened, showToast } = useApp();
  const ids = useRef<Record<string, string>>({});
  const logged = useRef(false);
  const [opened, setOpened] = useState<Record<string, string>>({});

  useEffect(() => {
    if (logged.current || !messages.length) return;
    logged.current = true;
    // the same draft is not logged twice when the list is opened again
    const fresh = messages.filter(m => {
      const had = communications.find(c => c.status === 'Draft' && c.templateKey === m.templateKey && (c.body === m.text || c.body === m.emailBody) && c.partyName === m.partyName);
      if (had) ids.current[m.key] = had.id;
      return !had;
    });
    const made = logDrafts(fresh.map(m => chaseLogRow(m, hasDialableWhatsApp(m.phone) || !m.email ? 'WhatsApp' : 'Email')));
    fresh.forEach((m, i) => { ids.current[m.key] = made[i]; });
    showToast('success', `${messages.length} message${messages.length === 1 ? '' : 's'} ready for ${messages.length} ${who}${messages.length === 1 ? '' : 's'}`, 'Open each one and press send yourself. They are listed in Communication Hub.');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const used = (m: ChaseMessage, how: 'WhatsApp' | 'Email' | 'Copy') => {
    const id = ids.current[m.key];
    if (id) markDraftOpened(id);
    setOpened(p => ({ ...p, [m.key]: how === 'Copy' ? 'Copied' : `Opened in ${how === 'Email' ? 'mail' : 'WhatsApp'}` }));
  };
  const copy = async (m: ChaseMessage) => {
    if (!(await copyText(m.text))) { showToast('error', 'Not copied', COPY_REFUSED); return; }
    used(m, 'Copy'); showToast('success', 'Copied', `The message for ${m.partyName} is copied.`);
  };
  const btn = 'flex items-center gap-1.5 px-3 py-1.5 min-h-9 rounded-lg text-xs font-semibold border disabled:opacity-40 disabled:cursor-not-allowed';

  return (
    <Modal isOpen onClose={onClose} title={title} subtitle={`One message per ${who}. Nothing is sent by the app: you press send.`} maxWidth="4xl">
      <div className="space-y-3 text-xs" data-shipper-messages={messages.length}>
        {messages.length === 0 && <p className="p-4 text-center text-[#A8A299]">Nothing to ask: no {who} has anything missing.</p>}
        {messages.map(m => {
          const canWa = hasDialableWhatsApp(m.phone) && Boolean(m.waLink);
          return (
            <div key={m.key} data-shipper-message={m.partyName} className="border border-[#26395A] rounded-xl bg-[#16263F]/60 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-bold text-[#F4EFE6] text-sm break-words">{m.partyName}</p>
                  <p className="text-[11px] text-[#A8A299] break-words">{[m.contact, m.phone, m.email].filter(Boolean).join(' · ') || 'No contact saved'} · {m.jobNos.join(', ')}</p>
                </div>
                {opened[m.key] && <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">{opened[m.key]}</span>}
              </div>
              <pre className="whitespace-pre-wrap break-words font-sans text-[#F4EFE6] bg-[#0A1628] border border-[#26395A] rounded-lg p-2.5 max-h-56 overflow-y-auto">{m.text}</pre>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={!canWa} title={canWa ? '' : `Add a WhatsApp number to ${m.partyName}`} onClick={() => { window.open(m.waLink, '_blank', 'noopener'); used(m, 'WhatsApp'); }}
                  className={`${btn} bg-emerald-950/60 text-emerald-300 border-emerald-800`}><MessageSquare className="w-3.5 h-3.5" /> Open in WhatsApp</button>
                <button type="button" disabled={!m.mailLink} title={m.mailLink ? '' : `Add an email to ${m.partyName}`} onClick={() => { window.open(m.mailLink, '_blank'); used(m, 'Email'); }}
                  className={`${btn} bg-sky-950/60 text-sky-300 border-sky-800`}><Mail className="w-3.5 h-3.5" /> Email</button>
                <button type="button" onClick={() => { void copy(m); }} className={`${btn} bg-[#16263F] text-[#F4EFE6] border-[#26395A]`}><Copy className="w-3.5 h-3.5" /> Copy</button>
                {!canWa && <span className="self-center text-[11px] text-amber-300">Add a WhatsApp number to {m.partyName}</span>}
              </div>
            </div>
          );
        })}
      </div>
    </Modal>
  );
};
export default ShipperMessagesModal;
