/**
 * Fix 13 D: what the company's own Booking Confirmation says (pure: no React, no network). Nothing new is worked out here:
 * the vessel's cut-offs come from the cut-off board's rule (jobCutoff), the free days from the D&D rule Container Control
 * uses (computeDnD), and anything the job does not hold prints "—". No new number series: job no + the line's booking no.
 */
import type { Party, Sailing, Shipment } from '../types';
import type { ManagedContainer } from '../data/container-control/types';
import { formatDateStandard, formatSystemTimestamp, parseStandardDate } from '../utils/systemClock';
import { CUTOFF_NOT_SET, cutoffText, jobCutoff } from './cutoffBoard';
import { CUTOFF_LABELS, type CutoffField } from './cutoffHistory';
import { computeDnD, type CompanyDdTariff } from './ddTariffs';
import { findJobSailing } from './sailingKey';
import { applyTrackingLinks } from './trackingLinks';
import { partyWhatsAppNumber } from './waNumber';
import { effectiveTemplates, fillTemplate, type WaTemplate } from './waTemplates';
import type { EmailDraftContext } from './messagingAdapter';

export const DEFAULT_BOOKING_NOTES = 'Subject to space and equipment at the time of loading. Please send the SI and VGM before the cut-offs above.';
/** The company's own words (Settings > Templates), else the standard note. */
export const bookingNotesOf = (firm: Record<string, any> | null | undefined): string => String(firm?.bookingConfirmationNotes || '').trim() || DEFAULT_BOOKING_NOTES;

export interface BookingConfirmationState {
  sailings?: Sailing[]; managedContainers?: ManagedContainer[]; ddTariffs?: CompanyDdTariff[]; parties?: Party[];
  firm?: Record<string, any>; userName?: string; now?: Date;
}
export interface BookingConfirmationModel {
  jobNo: string; bookingNo: string; bookingDate: string; carrier: string; service: string;
  shipperName: string; shipperAddress: string;
  placeOfReceipt: string; pol: string; pod: string; fpod: string;
  vesselVoyage: string; etd: string; eta: string; transit: string;
  equipment: Array<{ type: string; count: number; boxes: string }>; equipmentTotal: number;
  commodity: string; hsCode: string; hazardous: string;
  emptyDepot: string; emptyValidTill: string; gateInTerminal: string;
  cutoffs: Array<{ field: CutoffField; label: string; text: string }>;
  freeDaysPol: string; freeDaysPod: string;
  remarks: string; notes: string; generatedLine: string; docId: string;
}

const s = (v: unknown) => String(v ?? '').trim();
const isDate = (t: string) => Boolean(t) && !isNaN(parseStandardDate(t).getTime());
const dash = (v: unknown) => s(v) || '—';
const day = (v: unknown) => { const t = s(v); return isDate(t) ? formatDateStandard(t) : t || '—'; };
const place = (name: unknown, code: unknown) => { const n = s(name); const c = s(code); return n && c && !n.toUpperCase().includes(c.toUpperCase()) ? `${n} (${c})` : n || c || '—'; };
/** A cut-off as the board writes it; the print shows "—" when none is set. */
const cutoffPrint = (raw: string) => { const t = cutoffText(raw); return t === CUTOFF_NOT_SET ? '—' : t; };
export const BOOKING_CUTOFF_FIELDS: CutoffField[] = ['docCutoff', 'vgmCutoff', 'cyCutoff', 'customsCutoff'];

/**
 * Free days at each end, from the one D&D rule. Import: the job's clock runs at the discharge port. Export: the clock
 * runs at the loading port; days written on the booking / HBL (freeDaysQty) are the destination's.
 */
export function bookingFreeDays(job: Shipment, st: BookingConfirmationState): { pol: string; pod: string } {
  const ask = (j: Shipment) => {
    const r = computeDnD(j.id, { shipments: [j], managedContainers: st.managedContainers, companyTariffs: st.ddTariffs, sailings: st.sailings as any[], importFreeTimeMode: st.firm?.importFreeTimeMode, today: st.now });
    return r.freeDaysSource === 'none' ? '' : `${r.freeDays} day${r.freeDays === 1 ? '' : 's'}`;
  };
  const typed = (n: unknown) => (Number(n) > 0 ? `${Number(n)} day${Number(n) === 1 ? '' : 's'}` : '');
  if (job.jobType === 'Import') return { pol: typed(job.freeDaysPol) || '—', pod: ask(job) || '—' };
  return { pol: ask({ ...job, freeDaysQty: undefined }) || '—', pod: typed(job.freeDaysQty) || '—' };
}

export function bookingConfirmationView(job: Shipment, st: BookingConfirmationState): BookingConfirmationModel {
  const j = job as Shipment & Record<string, any>;
  const sailing = findJobSailing(j as any, (st.sailings || []) as any[]) as Sailing | undefined;
  const shipper = (st.parties || []).find(p => p.id === j.shipperId) as any;
  const equipment = new Map<string, { type: string; count: number; boxes: string[] }>();
  for (const c of j.containers || []) {
    const type = s(c.equipmentType) || '—';
    const row = equipment.get(type) || { type, count: 0, boxes: [] };
    row.count++;
    if (s(c.containerNumber)) row.boxes.push(s(c.containerNumber));
    equipment.set(type, row);
  }
  const etd = s(j.etd) || s(sailing?.etd); const eta = s(j.eta) || s(sailing?.eta);
  // the job's transitDays is a fixed 30 on every new job, so the days are counted from the two dates
  const days = isDate(etd) && isDate(eta) ? Math.round((parseStandardDate(eta).getTime() - parseStandardDate(etd).getTime()) / 86_400_000) : 0;
  const free = bookingFreeDays(job, st);
  const bookingNo = s(j.bookingNo);
  return {
    jobNo: dash(j.id), bookingNo: dash(bookingNo), bookingDate: day(j.bookingDate || j.createdDate), carrier: dash(j.carrierName), service: dash(j.serviceName),
    shipperName: dash(j.shipperName), shipperAddress: s(j.shipperAddress) || s(shipper?.address),
    placeOfReceipt: dash(j.placeOfReceipt), pol: place(j.polName, j.polCode), pod: place(j.podName, j.podCode), fpod: place(j.fpodName, j.fpodCode),
    vesselVoyage: [s(j.vesselName), s(j.voyageNumber)].filter(Boolean).join(' / ') || '—', etd: day(etd), eta: day(eta), transit: days > 0 ? `${days} day${days === 1 ? '' : 's'}` : '—',
    equipment: [...equipment.values()].map(e => ({ type: e.type, count: e.count, boxes: e.boxes.join(', ') })), equipmentTotal: (j.containers || []).length,
    commodity: dash(j.cargoDescription), hsCode: dash([...new Set([j.hsCode, ...(j.hsCodes || [])].map(s).filter(Boolean))].join(', ')),
    hazardous: j.isHazardous ? ['Hazardous', s(j.unNumber) && `UN ${s(j.unNumber).replace(/^UN\s*/i, '')}`, s(j.dgClass) && `Class ${s(j.dgClass).replace(/^class\s*/i, '')}`].filter(Boolean).join(' · ') : '',
    emptyDepot: dash(j.emptyPickupDepot), emptyValidTill: day(j.emptyPickupValidTill), gateInTerminal: dash(j.gateInTerminal || j.terminalBerth || sailing?.berth),
    cutoffs: BOOKING_CUTOFF_FIELDS.map(field => ({ field, label: CUTOFF_LABELS[field], text: cutoffPrint(jobCutoff(j as any, sailing as any, field)) })),
    freeDaysPol: free.pol, freeDaysPod: free.pod,
    remarks: dash(j.bookingRemarks), notes: bookingNotesOf(st.firm),
    generatedLine: `Generated on ${formatSystemTimestamp(st.now)}${s(st.userName) ? ` by ${s(st.userName)}` : ''}`,
    docId: bookingNo || dash(j.id),
  };
}

/** "SI 20-Jan-2027 18:00 IST; VGM ..." with only the cut-offs that are known. */
export const cutoffsLine = (m: BookingConfirmationModel): string => m.cutoffs.filter(c => c.text !== '—').map(c => `${c.label} ${c.text}`).join('; ');

/** What the email draft needs (buildEmailDraft kind 'booking_confirmation'). */
export function bookingEmailContext(job: Shipment, m: BookingConfirmationModel, parties: Party[] | undefined): Omit<EmailDraftContext, 'fromName' | 'signature'> {
  const p = (parties || []).find(x => x.id === job.shipperId || (s(x.name) && s(x.name).toLowerCase() === s(job.shipperName).toLowerCase()));
  return {
    docNumber: m.bookingNo === '—' ? m.jobNo : m.bookingNo, partyName: job.shipperName, toEmail: s(p?.email), vesselVoyage: m.vesselVoyage === '—' ? '' : m.vesselVoyage.replace(' / ', ' '), etaText: m.eta,
    details: [
      `Our job no: ${m.jobNo}`, `Line booking no: ${m.bookingNo}`, `Vessel / voyage: ${m.vesselVoyage}`, `From ${m.pol} to ${m.fpod === '—' ? m.pod : m.fpod}`, `ETD ${m.etd}, ETA ${m.eta}`,
      `Containers: ${m.equipment.map(e => `${e.count} x ${e.type}`).join(', ') || '—'}`, `Empty pick-up: ${m.emptyDepot}${m.emptyValidTill !== '—' ? ` (valid till ${m.emptyValidTill})` : ''}`,
      '', 'Cut-offs:', ...m.cutoffs.map(c => `- ${c.label}: ${c.text}`),
    ],
  };
}

/** The WhatsApp text: the company's own "Booking Confirmation" template, with the cut-offs added under it. */
export function bookingWhatsAppText(job: Shipment, m: BookingConfirmationModel, templates: WaTemplate[] | undefined, trackBase = '', trackToken = ''): string {
  const t = effectiveTemplates(templates).find(x => x.id === 't1');
  const cutoffs = cutoffsLine(m);
  const body = `${t?.text || 'Dear {party}, your shipment {job} has been booked with {carrier} on vessel {vessel}.'}`;
  const withCut = !cutoffs || /\{cutoffs\}/.test(body) ? body : `${body}\nCut-offs: {cutoffs}`;
  return fillTemplate(applyTrackingLinks(withCut, trackBase, trackToken), {
    party: job.shipperName, job: job.id, carrier: m.carrier, vessel: m.vesselVoyage.replace(' / ', ' '), pol: m.pol, pod: m.pod, eta: m.eta, cutoffs: cutoffs || '—',
    container: (job.containers || []).map(c => c.containerNumber).filter(Boolean).join(', '),
  }).text;
}
export const bookingWhatsAppNumber = (job: Shipment, parties: Party[] | undefined): string => {
  const byId = (parties || []).find(p => p.id === job.shipperId);
  return partyWhatsAppNumber((parties || []) as any[], byId?.name || job.shipperName);
};
