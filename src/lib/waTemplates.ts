/**
 * Fix 9 C10: message templates (company copy), placeholder filling, rule list and contact masking for the
 * Communication Hub. Nothing here sends anything: messages stay "Not sent (simulation)" until a gateway exists.
 */
import { jobNumberOf } from './jobNumber';
import { formatDateStandard } from '../utils/systemClock';
import { can } from '../utils/rbac';

export type TemplateLanguage = 'English' | 'Gujarati' | 'Hindi';

export interface WaTemplate {
  id: string;
  title: string;
  cat: string;
  language: TemplateLanguage;
  text: string;
  /** The provider's approved template name, for when a WhatsApp provider is connected. */
  approvedName?: string;
  updatedAt?: string;
  updatedBy?: string;
}

/** The placeholders a template can use. Anything else in braces shows as [missing: name] in the preview. */
export const TEMPLATE_PLACEHOLDERS = ['party', 'job', 'container', 'vessel', 'eta', 'amount', 'due_date', 'invoice_no', 'carrier', 'pol', 'pod', 'cfs', 'contact', 'items', 'company', 'cutoffs'] as const;

/** The 20 built-in templates (the company copy starts from these). */
export const DEFAULT_WA_TEMPLATES: WaTemplate[] = [
  { id: 't1', title: 'Booking Confirmation', cat: 'Status', language: 'English', text: 'Dear {party}, your shipment {job} has been booked with {carrier} on vessel {vessel}. Track: {{firm.tracking_url}}/{job}' },
  { id: 't2', title: 'Factory Container Pickup', cat: 'Status', language: 'English', text: 'Container {container} picked up from the factory. In transit to CFS.' },
  { id: 't3', title: 'CFS Gate-In & Customs', cat: 'Status', language: 'English', text: 'Container {container} arrived at {cfs}. Shipping Bill filed, customs examination in progress.' },
  { id: 't4', title: 'Customs LEO Clearance', cat: 'Status', language: 'English', text: 'Let Export Order (LEO) granted for {job}. Moving to port gate.' },
  { id: 't5', title: 'Port Gate-In', cat: 'Status', language: 'English', text: 'Container {container} entered the port gate for vessel {vessel}.' },
  { id: 't6', title: 'Vessel Sailing Alert', cat: 'Status', language: 'English', text: 'Vessel {vessel} with container {container} has sailed from {pol}. ETA {pod}: {eta}.' },
  { id: 't7', title: 'Destination Port Discharge', cat: 'Status', language: 'English', text: 'Container {container} discharged at {pod}. Free time has started.' },
  { id: 't8', title: 'Cargo Delivered Proof', cat: 'Status', language: 'English', text: 'Container {container} delivered to {party}.' },
  { id: 't9', title: 'Demurrage Warning Alert', cat: 'Risk', language: 'English', text: 'Container {container}: free time is ending soon. Please plan the return to avoid charges.' },
  { id: 't10', title: 'Vessel Schedule Delay', cat: 'Risk', language: 'English', text: 'Notice: vessel {vessel} is delayed. New ETA: {eta}.' },
  { id: 't11', title: 'Missing VGM Alert', cat: 'Risk', language: 'English', text: 'VGM is missing for container {container} on job {job}. Please send it before the cut-off.' },
  { id: 't12', title: 'Invoice Due Reminder', cat: 'Billing', language: 'English', text: 'Invoice {invoice_no} of {amount} is due on {due_date}. Pay via UPI: {{firm.upi}} | Office: {{firm.address}}' },
  { id: 't13', title: 'Payment Receipt Thanks', cat: 'Billing', language: 'English', text: 'Payment received for invoice {invoice_no}. Thank you.' },
  { id: 't14', title: 'Overdue Notice', cat: 'Billing', language: 'English', text: 'Invoice {invoice_no} of {amount} was due on {due_date} and is overdue. Pay via UPI: {{firm.upi}}' },
  { id: 't15', title: 'HBL Original Ready', cat: 'Docs', language: 'English', text: 'Original House B/L for {job} is ready. Office: {{firm.address}}.' },
  { id: 't16', title: 'Quotation Shared', cat: 'Sales', language: 'English', text: 'Dear {party}, your freight quotation for {pol} to {pod} is ready.' },
  { id: 't17', title: 'DO Ready & Empty Return', cat: 'Docs', language: 'English', text: 'Delivery Order ready for {job}. Office: {{firm.address}}. Empty return depot instructions attached.' },
  { id: 't18', title: 'ETA Pre-Arrival Alert', cat: 'Status', language: 'English', text: 'Pre-arrival advisory: {vessel} is due at {pod} on {eta}. Settle DO charges via UPI ({{firm.upi}}) to avoid delays.' },
  { id: 't19', title: 'Hindi Sailing Status', cat: 'Status', language: 'Hindi', text: 'Namaste {party}, aapka container {container} {vessel} par load hokar sail ho gaya hai. Track: {{firm.tracking_url}}/{job}' },
  { id: 't20', title: 'Gujarati Delivery Update', cat: 'Status', language: 'Gujarati', text: 'નમસ્તે {party}, આપનું કન્ટેનર {container} ડિલિવર થઈ ગયું છે.' },
];

/** Fix 13 C3 / C5: the cut-off board's two messages ({items} is the list the board makes). */
export const CUTOFF_WA_TEMPLATES: WaTemplate[] = [
  { id: 'cutoff_chase', title: 'Pending before cut-off', cat: 'Docs', language: 'English', text: 'Dear {contact},\n\nFor vessel {vessel}, these are still pending from your side:\n\n{items}\n\nPlease send them before the cut-off so your containers are not rolled over.\n\nRegards,\n{company}' },
  { id: 'cutoff_changed', title: 'Cut-off changed', cat: 'Docs', language: 'English', text: 'Dear {contact},\n\nThe line changed the cut-off for vessel {vessel}:\n\n{items}\n\nPlease plan with the new time.\n\nRegards,\n{company}' },
];
/** Fix 14 N4: the free-time warning ({items} is one line per box, made by src/lib/freeTime.ts). */
export const FREE_TIME_WA_TEMPLATES: WaTemplate[] = [
  { id: 'free_time_warning', title: 'Free time ending', cat: 'Risk', language: 'English', text: 'Dear {contact},\n\nThis is the free time on your containers:\n\n{items}\n\nPlease plan their return or gate-in soon, so that you do not have to pay more.\n\nRegards,\n{company}' },
];
/** Built-ins that came after companies had saved their own copy of the list. */
const LATER_TEMPLATES: WaTemplate[] = [...CUTOFF_WA_TEMPLATES, ...FREE_TIME_WA_TEMPLATES];
const BUILT_IN: WaTemplate[] = [...DEFAULT_WA_TEMPLATES, ...LATER_TEMPLATES];

/** The company's templates: the saved copy when there is one, else the built-ins. Built-ins added later join a saved copy. */
export function effectiveTemplates(saved: WaTemplate[] | undefined | null): WaTemplate[] {
  if (!Array.isArray(saved) || saved.length === 0) return BUILT_IN;
  const later = LATER_TEMPLATES.filter(t => !saved.some(x => x.id === t.id));
  return later.length ? [...saved, ...later] : saved;
}

/** Save one template into the company copy (the whole list is kept, so the list never shrinks). */
export function withTemplate(saved: WaTemplate[] | undefined | null, t: WaTemplate): WaTemplate[] {
  const base = Array.isArray(saved) && saved.length > 0 ? saved : DEFAULT_WA_TEMPLATES;
  return base.some(x => x.id === t.id) ? base.map(x => (x.id === t.id ? t : x)) : [...base, t];
}

/** "Reset to default" for one template. */
export function resetTemplate(saved: WaTemplate[] | undefined | null, id: string): WaTemplate[] {
  const def = BUILT_IN.find(d => d.id === id);
  return def ? withTemplate(saved, { ...def }) : effectiveTemplates(saved);
}

export function differsFromDefault(t: WaTemplate): boolean {
  const def = BUILT_IN.find(d => d.id === t.id);
  return !def || def.title !== t.title || def.text !== t.text || def.language !== t.language || Boolean(t.approvedName);
}

const fmtDate = (v?: string) => {
  if (!v) return '';
  const out = formatDateStandard(v);
  return out && !/invalid/i.test(out) ? out : '';
};

/** The values a picked job gives the placeholders (only what the job holds). */
export function placeholderValues(job: any, invoice?: any): Record<string, string> {
  if (!job) return {};
  const boxes = (job.containers || []).map((c: any) => c.containerNumber).filter(Boolean);
  const isImport = job.jobType === 'Import';
  const balance = Number(invoice?.balanceDue ?? invoice?.totalAmountINR ?? 0);
  return {
    party: String((isImport ? job.consigneeName : job.shipperName) || job.shipperName || job.consigneeName || ''),
    job: jobNumberOf(job),
    container: boxes.join(', '),
    vessel: [job.vesselName, job.voyageNumber].filter(Boolean).join(' '),
    eta: fmtDate(job.eta),
    amount: invoice && balance > 0 ? `₹${balance.toLocaleString('en-IN')}` : '',
    due_date: fmtDate(invoice?.dueDate),
    invoice_no: String(invoice?.invoiceNumber || ''),
    carrier: String(job.carrierName || ''),
    pol: String(job.polName || job.polCode || ''),
    pod: String(job.podName || job.podCode || ''),
    cfs: String(job.cfsName || ''),
  };
}

/** Fill {placeholders}; a value not known shows as [missing: name] (never invented). {{firm.*}} is left for the firm step. */
export function fillTemplate(text: string, values: Record<string, string>): { text: string; missing: string[] } {
  const missing: string[] = [];
  const out = String(text || '').replace(/(?<!\{)\{([a-z_]+)\}(?!\})/g, (_m, key: string) => {
    const v = String(values[key] ?? '').trim();
    if (v) return v;
    if (!missing.includes(key)) missing.push(key);
    return `[missing: ${key}]`;
  });
  return { text: out, missing };
}

/** CH5: automatic rules, in the real order (LEO comes from customs, then the port gate-in). They send nothing yet. */
export const WA_RULES: Array<{ id: string; rule: string }> = [
  { id: 'r-sailed', rule: 'IF a job is marked Sailed THEN send the sailing update to the shipper' },
  { id: 'r-leo', rule: 'IF Customs LEO is recorded THEN send the LEO confirmation to the shipper' },
  { id: 'r-gatein', rule: 'IF the port gate-in is recorded (after LEO) THEN send the gate-in update' },
  { id: 'r-freetime', rule: 'IF free time ends in less than 48 hours THEN alert the shipper / consignee and the operations desk' },
  { id: 'r-unpaid', rule: 'IF an invoice is unpaid more than 15 days after its due date THEN send a payment reminder' },
  { id: 'r-delay', rule: 'IF a vessel is delayed by more than 48 hours THEN send a schedule advisory' },
];

/** CH6: roles that see full phone numbers and emails in the message stream. */
// Fix 11 G2: through can() (Super Admin and Operations by default, as before; a custom role with the action ticked too)
export const canSeeFullContacts = (role?: string) => can(role, 'contacts.viewFull');

/** A phone number shows its last 4 digits; an email shows its first letter and the domain. */
export function maskContact(value?: string): string {
  const v = String(value || '');
  return v
    .replace(/[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g, (m, domain) => `${m[0]}•••@${domain}`)
    .replace(/(?<![A-Za-z0-9])\+?\d[\d\s-]{8,}\d(?![A-Za-z0-9])/g, m => {
      // a phone number has 10+ digits; shorter numbers (HS codes, SB numbers, amounts) stay as they are
      const digits = m.replace(/\D/g, '');
      return digits.length >= 10 ? `•••• ${digits.slice(-4)}` : m;
    });
}

/** Mask contacts in a text for roles that may not see them. */
export const contactFor = (role: string | undefined, value?: string) => (canSeeFullContacts(role) ? String(value || '') : maskContact(value));
