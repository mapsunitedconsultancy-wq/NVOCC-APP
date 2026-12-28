import { copyText, COPY_REFUSED } from '../../lib/copyText';
import React, { useState } from 'react';
import { Modal } from './Modal';
import { useApp } from '../../context/AppContext';
import { buildEmailDraft, mailtoLink, EmailDocKind, EmailDraftContext } from '../../lib/messagingAdapter';
import { getNow } from '../../lib/time';

interface EmailDraftModalProps {
  isOpen: boolean;
  onClose: () => void;
  kind: EmailDocKind;
  /** everything buildEmailDraft needs except fromName / signature (filled from the firm profile) */
  context: Omit<EmailDraftContext, 'fromName' | 'signature'>;
  shipmentId?: string;
  /** optional: trigger the PDF download the user attaches by hand (mailto cannot carry a file) */
  onDownloadPdf?: () => void;
}

/**
 * Fix 10 D11: an email draft the user sends themselves. Builds subject + body, opens a ready mailto (to/cc/subject/body)
 * or copies the text, and logs the draft in the Communication Hub. No email is ever sent by the app (R-f).
 */
export const EmailDraftModal: React.FC<EmailDraftModalProps> = ({ isOpen, onClose, kind, context, shipmentId, onDownloadPdf }) => {
  const { firmDetails, sendMessage, showToast } = useApp();
  const fromName = (firmDetails as any)?.emailFromName || firmDetails?.tradeName || firmDetails?.legalName || '';
  const signature = (firmDetails as any)?.emailSignature || '';
  const built = buildEmailDraft(kind, { ...context, fromName, signature } as EmailDraftContext);

  const [to, setTo] = useState(built.to);
  const [cc, setCc] = useState(built.cc || '');
  const [subject, setSubject] = useState(built.subject);
  const [body, setBody] = useState(built.body);

  const log = (status: 'Draft' | 'Opened') => {
    sendMessage({
      shipmentId,
      partyName: context.partyName,
      channel: 'Email',
      direction: 'Outbound',
      recipient: to,
      subject,
      body,
      status,
      templateKey: `email:${kind}`,
    } as any);
  };

  const openMail = () => {
    window.open(mailtoLink({ to, cc, subject, body }), '_blank');
    log('Opened');
    showToast('info', 'Mail app opened', 'Your email app opened with the draft. Attach the PDF and send it yourself.');
  };

  const copy = async () => {
    if (!(await copyText(`Subject: ${subject}\n\n${body}`))) { showToast('error', 'Not copied', COPY_REFUSED); return; }
    showToast('success', 'Copied', 'Subject and body copied.');
    log('Draft');
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Email draft" subtitle="Builds the message — you attach the PDF and send it yourself" maxWidth="lg">
      <div data-email-draft className="space-y-2.5 text-xs">
        <div className="rounded-lg border border-sky-800 bg-sky-950/30 text-sky-200 p-2 text-[11px]">Nothing is sent by the app. "Open in mail app" fills your email; attach the PDF, then send.</div>
        <label className="block text-[11px] text-[#A8A299]">To
          <input data-email-to value={to} onChange={e => setTo(e.target.value)} placeholder="name@company.com" className="mt-1 w-full bg-[#16263F] border border-[#26395A] rounded p-1.5 text-[#F4EFE6]" />
        </label>
        <label className="block text-[11px] text-[#A8A299]">Cc
          <input data-email-cc value={cc} onChange={e => setCc(e.target.value)} className="mt-1 w-full bg-[#16263F] border border-[#26395A] rounded p-1.5 text-[#F4EFE6]" />
        </label>
        <label className="block text-[11px] text-[#A8A299]">Subject
          <input data-email-subject value={subject} onChange={e => setSubject(e.target.value)} className="mt-1 w-full bg-[#16263F] border border-[#26395A] rounded p-1.5 text-[#F4EFE6]" />
        </label>
        <label className="block text-[11px] text-[#A8A299]">Body
          <textarea data-email-body rows={9} value={body} onChange={e => setBody(e.target.value)} className="mt-1 w-full bg-[#16263F] border border-[#26395A] rounded p-2 text-[#F4EFE6] leading-relaxed" />
        </label>
        <div className="flex flex-wrap gap-2 pt-1">
          <button data-email-open onClick={openMail} disabled={!to.trim()} title={to.trim() ? '' : 'Add a recipient email first'} className="px-3 py-1.5 rounded bg-[#E88B2A] text-[#0A1628] font-bold disabled:opacity-40 disabled:cursor-not-allowed">Open in mail app</button>
          <button data-email-copy onClick={copy} className="px-3 py-1.5 rounded bg-[#16263F] border border-[#26395A] text-[#F4EFE6] font-semibold">Copy text</button>
          {onDownloadPdf && <button data-email-pdf onClick={onDownloadPdf} className="px-3 py-1.5 rounded bg-[#16263F] border border-[#26395A] text-[#F4EFE6] font-semibold">Download PDF to attach</button>}
        </div>
        <p className="text-[10px] text-[#6E6A64]">Logged in Communication Hub at {getNow().toLocaleString()}.</p>
      </div>
    </Modal>
  );
};
