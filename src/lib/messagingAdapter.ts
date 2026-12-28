/**
 * Fix 10 D5 / D11: messaging is "ready to switch on" (R-f). Nothing here sends anything by itself.
 * A provider adapter interface is defined with a stub that returns "Not connected"; every "send" in the UI
 * instead builds a wa.me or mailto link the USER clicks, or copyable text. No API key is ever stored.
 */

export interface SendResult {
  ok: boolean;
  status: 'Not connected' | 'Queued' | 'Sent' | 'Failed';
  detail?: string;
}

/** WhatsApp BSP adapter. A real provider (Meta Cloud API / BSP) would implement this later. */
export interface WhatsAppProvider {
  name: string;
  connected: boolean;
  sendWhatsApp(templateKey: string, to: string, vars: Record<string, string>): Promise<SendResult>;
}

/** Email relay adapter. A real SMTP / provider would implement this later. */
export interface EmailProvider {
  name: string;
  connected: boolean;
  sendEmail(draft: EmailDraft): Promise<SendResult>;
}

/** The built-in stub: never connected, never calls out. */
export const notConnectedWhatsApp: WhatsAppProvider = {
  name: 'Not connected',
  connected: false,
  async sendWhatsApp() {
    return { ok: false, status: 'Not connected', detail: 'Connect a WhatsApp provider in Settings. Until then, open the draft in WhatsApp yourself.' };
  },
};

export const notConnectedEmail: EmailProvider = {
  name: 'Not connected',
  connected: false,
  async sendEmail() {
    return { ok: false, status: 'Not connected', detail: 'Connect an email relay in Settings. Until then, open the draft in your mail app yourself.' };
  },
};

/** Digits-only phone, with India country code added for a bare 10-digit number. '' when there is nothing dialable. */
export function waDigits(phone?: string): string {
  const d = String(phone || '').replace(/[^\d]/g, '');
  if (!d) return '';
  if (d.length === 10) return `91${d}`;
  return d;
}

/** wa.me link the user clicks to open WhatsApp with the text ready. '' when there is no number. */
export function waMeLink(phone: string | undefined, text: string): string {
  const d = waDigits(phone);
  if (!d) return '';
  return `https://wa.me/${d}?text=${encodeURIComponent(text || '')}`;
}

export interface EmailDraft {
  to: string;
  cc?: string;
  subject: string;
  body: string;
}

/** mailto: link with to, cc, subject and body ready. The user's mail app opens; nothing is sent by us. */
export function mailtoLink(d: EmailDraft): string {
  const params: string[] = [];
  if (d.cc) params.push(`cc=${encodeURIComponent(d.cc)}`);
  if (d.subject) params.push(`subject=${encodeURIComponent(d.subject)}`);
  if (d.body) params.push(`body=${encodeURIComponent(d.body)}`);
  const q = params.length ? `?${params.join('&')}` : '';
  return `mailto:${encodeURIComponent(d.to || '').replace(/%40/g, '@')}${q}`;
}

export type EmailDocKind = 'quote' | 'arrival_notice' | 'invoice' | 'do' | 'statement' | 'dd_reminder' | 'booking_confirmation' | 'dsr';

export interface EmailDraftContext {
  docNumber: string;
  partyName: string;
  toEmail?: string;
  ccEmail?: string;
  amountText?: string;      // e.g. "₹1,02,965.00"
  dueDateText?: string;
  vesselVoyage?: string;
  etaText?: string;
  containerText?: string;
  fromName: string;         // company "From" name (Settings)
  signature: string;        // company email signature (Settings)
  extraLine?: string;
  /** Fix 13 D2 / F3: the body's facts, one per line (booking confirmation, daily status report) */
  details?: string[];
}

/** Build the subject + body for an email draft from the saved facts. No invented figures (R-c). */
export function buildEmailDraft(kind: EmailDocKind, c: EmailDraftContext): EmailDraft {
  const dash = (s?: string) => (s && s.trim() ? s.trim() : '—');
  const sign = `\n\nRegards,\n${c.fromName || ''}${c.signature ? `\n${c.signature}` : ''}`;
  let subject = '';
  let lines: string[] = [`Dear ${c.partyName || 'Sir/Madam'},`, ''];
  switch (kind) {
    case 'quote':
      subject = `Freight Quotation ${c.docNumber}`;
      lines.push(`Please find our freight quotation ${c.docNumber}${c.amountText ? ` for ${c.amountText}` : ''}.`, 'The rate card is attached. We look forward to your confirmation.');
      break;
    case 'arrival_notice':
      subject = `Arrival Notice — ${c.docNumber}`;
      lines.push(`This is the arrival notice for ${c.docNumber}.`, `Vessel / Voyage: ${dash(c.vesselVoyage)}`, `ETA: ${dash(c.etaText)}`, `Container(s): ${dash(c.containerText)}`, 'The arrival notice is attached. Please arrange clearance and collection.');
      break;
    case 'invoice':
      subject = `Tax Invoice ${c.docNumber}`;
      lines.push(`Please find our tax invoice ${c.docNumber}${c.amountText ? ` for ${c.amountText}` : ''}${c.dueDateText ? `, due ${c.dueDateText}` : ''}.`, 'The invoice is attached.');
      break;
    case 'do':
      subject = `Delivery Order ${c.docNumber}`;
      lines.push(`Please find delivery order ${c.docNumber}.`, `Container(s): ${dash(c.containerText)}`, 'The delivery order is attached.');
      break;
    case 'statement':
      subject = `Account Statement — ${c.partyName}`;
      lines.push(`Please find your account statement${c.amountText ? ` with an outstanding balance of ${c.amountText}` : ''}.`, 'The statement is attached.');
      break;
    case 'dd_reminder':
      subject = `Detention / Demurrage reminder — ${c.docNumber}`;
      lines.push(`This is a reminder regarding detention / demurrage on ${c.docNumber}.`, `Container(s): ${dash(c.containerText)}`, c.amountText ? `Charges accruing: ${c.amountText}.` : 'Please return the empty container to avoid further charges.');
      break;
    case 'booking_confirmation':
      subject = `Booking confirmation ${[c.docNumber, c.vesselVoyage].filter(Boolean).join(' / ')}`;
      lines.push('Your booking is confirmed.', '', ...(c.details || []), '', 'Our booking confirmation is attached. Please send the SI and VGM before the cut-offs above.');
      break;
    case 'dsr':
      subject = `Daily status report ${c.docNumber}${c.fromName ? ` – ${c.fromName}` : ''}`;
      lines.push(`Please find the status of your shipments on ${c.docNumber}.`, '', ...(c.details || []), '', 'The full report is attached (Excel).');
      break;
  }
  if (c.extraLine) lines.push('', c.extraLine);
  return { to: c.toEmail || '', cc: c.ccEmail, subject, body: lines.join('\n') + sign };
}
