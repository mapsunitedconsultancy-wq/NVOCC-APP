import { jobNumberOf } from '../../lib/jobNumber';
import { useJobTrackingToken } from '../../lib/useTrackingLink';
import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Mail, MessageSquare } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { bookingConfirmationView, bookingEmailContext, bookingWhatsAppNumber, bookingWhatsAppText } from '../../lib/bookingConfirmation';
import { mailtoLink, waMeLink } from '../../lib/messagingAdapter';
import { companyTrackingBase } from '../../lib/trackingLinks';
import { isNewTenantWorkspace } from '../../lib/tenantWorkspace';
import { EmailDraftModal } from './EmailDraftModal';
import { ShipperMessagesModal } from './ShipperMessagesModal';
import { useTopEscape } from './useTopEscape';

/** On top of the print window: Esc closes only this one. */
const OnTop: React.FC<{ onClose: () => void; children: React.ReactNode }> = ({ onClose, children }) => { useTopEscape(onClose); return createPortal(<div className="relative z-[60]">{children}</div>, document.body); };

/** Fix 13 D2: Email and WhatsApp next to Download / Print of a booking confirmation. Drafts only: the user presses send. */
export const BookingShareButtons: React.FC<{ jobId: string; onDownloadPdf: () => void }> = ({ jobId, onDownloadPdf }) => {
  const { shipments, sailings, managedContainers, ddTariffs, parties, firmDetails, currentUser, waTemplates } = useApp();
  const [open, setOpen] = useState<'' | 'email' | 'wa'>('');
  const job = shipments.find(x => x.id === jobId);
  const trackBase = companyTrackingBase(firmDetails as any, isNewTenantWorkspace());
  const trackToken = useJobTrackingToken(open === 'wa' && trackBase ? jobId : undefined);
  const m = useMemo(() => (job ? bookingConfirmationView(job, { sailings, managedContainers, ddTariffs, parties, firm: firmDetails as any, userName: currentUser.name }) : null), [job, sailings, managedContainers, ddTariffs, parties, firmDetails, currentUser.name]);
  if (!job || !m) return null;
  const email = bookingEmailContext(job, m, parties);
  const phone = bookingWhatsAppNumber(job, parties);
  const text = bookingWhatsAppText(job, m, waTemplates, trackBase, trackToken);
  const subject = `Booking confirmation ${m.docId}`;
  const btn = 'flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg border';
  return (
    <>
      <button type="button" data-bc-email onClick={() => setOpen('email')} className={`${btn} bg-sky-950/60 text-sky-300 border-sky-800`}><Mail className="w-3.5 h-3.5" /> Email</button>
      <button type="button" data-bc-whatsapp onClick={() => setOpen('wa')} className={`${btn} bg-emerald-950/60 text-emerald-300 border-emerald-800`}><MessageSquare className="w-3.5 h-3.5" /> WhatsApp</button>
      {open && (
        <OnTop onClose={() => setOpen('')}>
          {open === 'email'
            ? <EmailDraftModal isOpen onClose={() => setOpen('')} kind="booking_confirmation" context={email} shipmentId={job.id} onDownloadPdf={onDownloadPdf} />
            : <ShipperMessagesModal title={subject} onClose={() => setOpen('')} messages={[{
                key: job.id, partyName: job.shipperName || 'Shipper', partyId: job.shipperId || '', contact: '', phone, email: email.toEmail || '', jobIds: [job.id], jobNos: [jobNumberOf(job)],
                text, subject, templateKey: 't1', waLink: phone ? waMeLink(phone, text) : '', mailLink: email.toEmail ? mailtoLink({ to: email.toEmail, subject, body: text }) : '',
              }]} />}
        </OnTop>
      )}
    </>
  );
};
export default BookingShareButtons;
