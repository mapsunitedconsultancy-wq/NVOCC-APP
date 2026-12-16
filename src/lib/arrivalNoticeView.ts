/**
 * Round 11c (C10 / F9): the Import Arrival Notice shows only the company's own, real values.
 *
 *  - The vessel name appears once ("MSC ALPHA / 650W"), never "MSC ALPHA V.650W - ETA ... / 650W".
 *  - The ETA comes from the import job (or the IGM), as a real date in DD-MMM-YYYY.
 *  - The origin ("Port of loading") is the job's own overseas port; the shipper is the job's real shipper or overseas
 *    agent. Never "Overseas Agent (Verified Entry)", "OVERSEAS EXPORTER" or a fixed port.
 *  - Packages carry their unit, weights carry "KG", an empty container row is never printed.
 *  - The consignee address comes from the Party Master (the job's address is the fallback).
 *  - Free time comes from the job (S5: 14 days), never a fixed 14 or 7.
 *  - "Mark Acknowledged" is offered only after the notice was sent.
 */
import { formatDocDate, parseManifestDate, parseVesselLine } from './manifestDocs';

type Rec = Record<string, any>;

/** "MSC ALPHA / 650W": vessel once, voyage once. */
export function noticeVesselVoyage(vesselName?: string | null, voyageNo?: string | null): string {
  const parsed = parseVesselLine(vesselName || '');
  const vessel = (parsed.vessel || String(vesselName || '')).trim();
  const voyage = String(voyageNo || '').replace(/^V\.?\s*/i, '').trim() || parsed.voyage;
  if (!vessel) return voyage || '';
  return voyage ? `${vessel} / ${voyage}` : vessel;
}

/** ETA as DD-MMM-YYYY; unreadable text is shown as typed; blank stays blank. */
export function noticeDate(raw?: string | null): string {
  const d = parseManifestDate(raw);
  return d ? formatDocDate(d) : String(raw ?? '').trim();
}

/** "2400" -> "2,400 PKGS"; "2,400 bags" -> "2,400 BAGS"; blank stays blank. */
export function packagesWithUnit(raw?: string | number | null, fallbackUnit = 'PKGS'): string {
  const t = String(raw ?? '').trim();
  if (!t) return '';
  const m = /^(\d[\d,]*(?:\.\d+)?)\s*(.*)$/.exec(t);
  if (!m) return t.toUpperCase();
  const n = Number(m[1].replace(/,/g, ''));
  const num = Number.isFinite(n) ? n.toLocaleString('en-IN') : m[1];
  return `${num} ${(m[2] || fallbackUnit).trim().toUpperCase()}`;
}

/** "24,500.000 KG" */
export function weightWithKg(kg?: number | string | null): string {
  const n = Number(kg);
  if (!Number.isFinite(n) || n <= 0) return '';
  return `${n.toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} KG`;
}

/** Container rows that really have a container number (an empty row is never printed). */
export function realContainerRows<T extends { containerNumber?: string }>(rows: T[] | undefined | null): T[] {
  return (rows || []).filter(r => String(r?.containerNumber || '').trim() !== '');
}

/** The firm's letterhead address with city and PIN code present exactly once. */
export function firmAddressLine(firm: { registeredAddress?: string; city?: string; state?: string; pincode?: string } | undefined | null): string {
  if (!firm) return '';
  let line = String(firm.registeredAddress || '').trim().replace(/[,\s]+$/, '');
  const city = String(firm.city || '').trim();
  const pin = String(firm.pincode || '').trim();
  const has = (needle: string) => !!needle && line.toLowerCase().includes(needle.toLowerCase());
  const extra: string[] = [];
  if (city && !has(city)) extra.push(city);
  if (pin && !has(pin)) extra.push(extra.length || line ? `- ${pin}` : pin);
  if (extra.length === 0) return line;
  // "Plot 1, Sector 2" + "Mundra" + "- 370421" -> "Plot 1, Sector 2, Mundra - 370421"
  const joined = extra.map((e, i) => (i === 0 || e.startsWith('-') ? e : `, ${e}`)).join(' ').replace(/\s+-/, ' -');
  return line ? `${line}, ${joined}`.replace(/,\s*-\s*/, ' - ') : joined;
}

/** The consignee's address from the Party Master (by id, then by name); the job's own address is the fallback. */
export function consigneeAddressFor(
  notice: { consigneeName?: string; consigneeAddress?: string },
  parties: Array<{ id?: string; name?: string; address?: string; city?: string; country?: string; pincode?: string }>,
  job?: { consigneeId?: string; consigneeAddress?: string } | null
): string {
  const name = String(notice.consigneeName || '').trim().toUpperCase();
  const party =
    (job?.consigneeId && parties.find(p => p.id === job.consigneeId)) ||
    (name ? parties.find(p => String(p.name || '').trim().toUpperCase() === name) : undefined);
  if (party?.address) {
    const parts = [party.address, party.city, party.pincode, party.country].map(x => String(x || '').trim()).filter(Boolean);
    // do not repeat a city / country already inside the address
    const seen = party.address.toLowerCase();
    return [party.address, ...parts.slice(1).filter(x => !seen.includes(x.toLowerCase()))].join(', ');
  }
  return String(notice.consigneeAddress || job?.consigneeAddress || '').trim();
}

/** Only a notice that was sent can be acknowledged. */
export function canMarkAcknowledged(status: string): boolean {
  return status === 'SENT';
}

/** Where a notice would be sent: the consignee's own email / phone in the Party Master. Never a prefilled outside address. */
export function noticeRecipient(
  channel: 'Email' | 'WhatsApp',
  notice: { consigneeName?: string; consigneeEmail?: string; consigneePhone?: string },
  parties: Array<{ name?: string; email?: string; phone?: string }>
): string {
  const own = channel === 'Email' ? notice.consigneeEmail : notice.consigneePhone;
  if (String(own || '').trim()) return String(own).trim();
  const name = String(notice.consigneeName || '').trim().toUpperCase();
  const party = name ? parties.find(p => String(p.name || '').trim().toUpperCase() === name) : undefined;
  return String((channel === 'Email' ? party?.email : party?.phone) || '').trim();
}

export interface NoticeBuildInput {
  igm: { vesselName?: string; vesselVoyage?: string; voyageNumber?: string; eta?: string; etaDate?: string; agentOrigin?: string; originPortName?: string; lineIgmNumber?: string; lineIgmDate?: string; itemNumber?: string };
  line: { hblNumber: string; mblNumber: string; consignee: string; consigneeIec?: string; consigneeGstin?: string; cargoDescription?: string; cfsName?: string; containerNumber?: string; sizeType?: string; sealNumber?: string; packageCount?: string; grossWeightKg?: number; chargesEstimateINR?: number; shipper?: string };
  job?: Rec | null;
  parties: Array<Rec>;
  firm: Rec;
  now: string;
  id: string;
}

/**
 * The arrival notice for one IGM line. Every value is the company's own: the job, the Party Master, the IGM line.
 * What the records do not have stays blank (the print shows "—"); no fixed charges, port, HS code or free days.
 */
export function buildArrivalNoticeFromIgmLine(input: NoticeBuildInput): Rec {
  const { igm, line, job, parties } = input;
  const vv = noticeVesselVoyage(igm.vesselName || igm.vesselVoyage, igm.voyageNumber || job?.voyageNumber);
  const [vessel, voyage] = vv.split(' / ');
  const eta = noticeDate(job?.eta || igm.etaDate || igm.eta);
  const consigneeAddress = consigneeAddressFor({ consigneeName: line.consignee }, parties as any, job as any);
  const freeDays = Number(job?.freeDaysQty) > 0 ? Number(job?.freeDaysQty) : 0;
  const etaDate = parseManifestDate(job?.eta || igm.etaDate || igm.eta);
  const expiry = etaDate && freeDays > 0 ? formatDocDate(new Date(etaDate.getFullYear(), etaDate.getMonth(), etaDate.getDate() + freeDays)) : '';
  const overseasAgent = String(job?.overseasAgentName || igm.agentOrigin || '').trim();
  const shipper = String(job?.shipperName || line.shipper || overseasAgent || '').trim();
  const packagesText = packagesWithUnit(line.packageCount);
  const hs = Array.isArray(job?.hsCodes) && job!.hsCodes.length > 0 ? job!.hsCodes : (job?.hsCode ? [String(job.hsCode)] : []);
  return {
    id: input.id,
    noticeDate: input.now,
    hblNumber: line.hblNumber,
    blDate: '',
    mblNumber: line.mblNumber,
    lineIgmNumber: igm.lineIgmNumber || '',
    lineIgmDate: igm.lineIgmDate || '',
    itemNumber: igm.itemNumber || '',
    vesselName: vessel || '',
    voyageNo: voyage || '',
    eta,
    polName: String(job?.originPortName || job?.polName || igm.originPortName || '').trim(),
    podName: String(job?.podName || '').trim(),
    placeOfDelivery: String(job?.placeOfDelivery || job?.fpodName || job?.podName || '').trim(),
    shipperName: shipper,
    consigneeName: line.consignee,
    consigneeAddress,
    consigneeIec: line.consigneeIec || '',
    consigneeEmail: noticeRecipient('Email', { consigneeName: line.consignee }, parties as any),
    consigneePhone: noticeRecipient('WhatsApp', { consigneeName: line.consignee }, parties as any),
    notifyPartyName: String(job?.notifyPartyName || 'SAME AS CONSIGNEE'),
    goodsDescription: line.cargoDescription || String(job?.cargoDescription || ''),
    hsCodes: hs,
    cfsName: line.cfsName || String(job?.cfsName || ''),
    grantedFreeDays: freeDays,
    freeDaysExpiryDate: expiry,
    containers: realContainerRows([
      {
        containerNumber: line.containerNumber || '',
        sizeType: line.sizeType || '',
        sealNumber: line.sealNumber || '',
        packagesText,
        grossWeightKg: Number(line.grossWeightKg) || 0,
      },
    ]),
    charges: [],
    totalPayableINR: Number(line.chargesEstimateINR) || 0,
    upiPaymentLink: '',
    status: 'DRAFT',
    dispatchLogs: [],
  };
}
