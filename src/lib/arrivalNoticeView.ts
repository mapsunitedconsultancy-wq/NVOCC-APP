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
import { formatDocDate, parseManifestDate, parseVesselLine, toIsoDay } from './manifestDocs';
import { cleanPackagesText } from './packageKind';
import { computeDnD, resolveDdTariff, resolveFreeDays, type CompanyDdTariff } from './ddTariffs';
import { resolveChargeGstRate } from '../utils/invoiceUtils';
import { chargePayer } from './chargePayer';
import { jobChargesPaid } from './moneyFacts';
import { realArrivalDate } from './trackingMilestones';
import { isImportJobForNotice } from './arrivalNoticeRules';

type Rec = Record<string, any>;

/** "MSC ALPHA / 650W": vessel once, voyage once (even if voyageNo carries vessel prefix like "MAERSK X V.650W"). */
export function noticeVesselVoyage(vesselName?: string | null, voyageNo?: string | null): string {
  const rawV = String(vesselName || '').trim();
  const parsed = parseVesselLine(rawV);
  const parsedVoy = parseVesselLine(String(voyageNo || '').trim());
  let vessel = (parsed.vessel || rawV).trim();
  // Strip repeated "X / X" vessel duplication inside raw vesselName (e.g. "MAERSK MC-KINNEY MOLLER / MAERSK MC-KINNEY MOLLER")
  if (vessel.includes(' / ')) {
    const parts = vessel.split('/').map(p => p.trim()).filter(Boolean);
    if (parts.length >= 2 && parts[0].toUpperCase() === parts[1].toUpperCase()) {
      vessel = parts[0];
    }
  }
  const cleanVoy = String(voyageNo || '').replace(/^V\.?\s*/i, '').trim();
  const voyage = (parsedVoy.voyage || (vessel && cleanVoy.toUpperCase().startsWith(vessel.toUpperCase()) ? '' : cleanVoy) || parsed.voyage).trim();
  if (!vessel) return voyage || '';
  return voyage ? `${vessel} / ${voyage}` : vessel;
}

/** ETA as DD-MMM-YYYY; unreadable text is shown as typed; blank stays blank. */
export function noticeDate(raw?: string | null): string {
  const d = parseManifestDate(raw);
  return d ? formatDocDate(d) : String(raw ?? '').trim();
}

/** "2400" -> "2,400 PKGS"; "2,400 bags" -> "2,400 BAGS"; blank stays blank. */
export function packagesWithUnit(raw?: string | number | null, fallbackUnit = 'PACKAGES'): string {
  const t = String(raw ?? '').trim();
  if (!t) return '';
  const m = /^(\d[\d,]*(?:\.\d+)?)\s*(.*)$/.exec(t);
  if (!m) return t.toUpperCase();
  const n = Number(m[1].replace(/,/g, ''));
  const num = Number.isFinite(n) ? n.toLocaleString('en-IN') : m[1];
  return `${num} ${(cleanPackagesText(m[2]) || fallbackUnit).trim().toUpperCase()}`;
}

/** "24,500 KG" or "24,500.5 KG" — avoids noisy ".000" decimals on whole weights (A3). */
export function weightWithKg(kg?: number | string | null): string {
  const n = Number(kg);
  if (!Number.isFinite(n) || n <= 0) return '';
  return `${n.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 3 })} KG`;
}

/** E6: text a stored notice may hold that is not a real value (REVIEW, TBD, VERIFIED ENTRY ...). Blank counts too. */
export function isNoticePlaceholder(raw?: unknown): boolean {
  const t = String(raw ?? '').trim();
  if (!t || t === '—' || t === '-') return true;
  return /\b(TBD|REVIEW(\s+REQUIRED)?|VERIFIED\s+ENTRY|OVERSEAS\s+EXPORTER|NOT\s+FOUND(\s+IN\s+(TEXT|SI))?)\b/i.test(t);
}

export interface NoticeMissingField {
  key: string;
  label: string;
  /** where the person fixes it: the import job or its HBL */
  fixAt: 'job' | 'hbl';
}

/** E6: the notice fields that are still blank or placeholders after enrichment. Empty list = fit to print. */
export function noticeMissingFields(notice: Rec): NoticeMissingField[] {
  const out: NoticeMissingField[] = [];
  const need = (key: string, label: string, value: unknown, fixAt: 'job' | 'hbl') => {
    if (isNoticePlaceholder(value)) out.push({ key, label, fixAt });
  };
  need('polName', 'Port of loading', notice.polName, 'job');
  need('podName', 'Port of discharge', notice.podName, 'job');
  need('shipperName', 'Shipper', notice.shipperName, 'hbl');
  need('goodsDescription', 'Description of goods', notice.goodsDescription, 'hbl');
  need('blDate', 'B/L date', notice.blDate, 'hbl');
  need('eta', 'ETA', notice.eta, 'job');
  need('vesselName', 'Vessel', notice.vesselName, 'job');
  const rows: Rec[] = Array.isArray(notice.containers) ? notice.containers : [];
  if (rows.length > 0 && rows.some(r => isNoticePlaceholder(r.packagesText))) out.push({ key: 'packages', label: 'Packages', fixAt: 'hbl' });
  // Fix 11 E3: a foreign-currency charge with no exchange rate cannot be printed as a rupee amount
  const charges: Rec[] = Array.isArray(notice.charges) ? notice.charges : [];
  const noRate = [...new Set(charges.filter(c => c && c.rateMissing).map(c => String(c.currency || '')))].filter(Boolean);
  if (noRate.length > 0) out.push({ key: 'roe', label: `Exchange rate (${noRate.join(', ')}): Rate not set`, fixAt: 'job' });
  return out;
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
  ddTariffs?: CompanyDdTariff[];
}

/**
 * Fix 9 D6: the notice's free days come from the ONE free-days rule (resolveFreeDays): typed on the notice > typed on the
 * container > booking (job, then HBL) > company rate > line / port default. 0 when none is set.
 */
export function noticeImportFreeDays(params: { explicit?: number; job?: Rec | null; hbl?: Rec | null; mbl?: Rec | null; sizeType?: string; ddTariffs?: CompanyDdTariff[]; managed?: Rec | null }): number {
  const line = params.job?.carrierScac || params.job?.carrierName || params.mbl?.carrierScac || params.mbl?.carrierName || '';
  const port = params.job?.podCode || params.job?.polCode || '';
  const eq = params.sizeType || params.job?.containers?.[0]?.equipmentType || params.hbl?.containers?.[0]?.containerType || "40'HC";
  const tariff = resolveDdTariff({ lineOrScac: line || 'DEFAULT', portCode: port || 'DEFAULT', equipmentType: eq, direction: 'Import Demurrage', companyTariffs: params.ddTariffs });
  const r = resolveFreeDays({ override: params.explicit, job: params.job || undefined, jobBox: params.job?.containers?.[0], managed: params.managed || undefined, tariff });
  if (r.source === 'typed' || r.source === 'container' || r.source === 'booking') return r.days;
  if (Number(params.hbl?.freeDaysQty) > 0) return Number(params.hbl!.freeDaysQty);
  if (!line || !port) return 0;
  return tariff.hasRate && r.days > 0 ? r.days : 0;
}

/** Fix 9 D6: shown in place of the expiry while the job has no real arrival / discharge date */
export const FREE_TIME_FROM_ARRIVAL = 'from arrival date';

/**
 * Fix 9 D6: free time ends on the REAL arrival / discharge date + free days (never ETA); '' while there is no such date.
 * Fix 11 C6: the arrival is found with the job's own boxes and sailing. Screens use noticeFreeTime (the D&D clock).
 */
export function noticeFreeTimeExpiry(job: Rec | null | undefined, freeDays: number, sailing?: Rec, boxes: Rec[] = []): string {
  if (!job || !(freeDays > 0)) return '';
  const arrival = realArrivalDate(job as any, boxes, { sailing, boxFirst: (job?.containers || []).length > 1 });
  // Fix 11 E6: the arrival day is day 1 (free until arrival + free days - 1), as the D&D clock
  return arrival ? formatDocDate(new Date(arrival.getFullYear(), arrival.getMonth(), arrival.getDate() + freeDays - 1)) : '';
}

export interface NoticeFreeTimeContext {
  shipments?: Rec[];
  managedContainers?: Rec[];
  sailings?: Rec[];
  ddTariffs?: CompanyDdTariff[];
}

/**
 * Fix 11 E3: the ONE free-time answer of a notice: the same D&D clock as Container Control (computeDnD, first box).
 * Free days typed on the notice count only when the person typed them (`freeDaysTyped`); otherwise the booking,
 * container and company-rate changes reach the notice. The expiry is never stored; an old saved expiry is shown only
 * while no arrival is known, marked "as printed".
 */
export function noticeFreeTime(notice: Rec | null | undefined, job: Rec | null | undefined, ctx: NoticeFreeTimeContext = {}): { freeDays: number; expiry: string; asPrinted: boolean } {
  const typed = notice?.freeDaysTyped === true && Number(notice?.grantedFreeDays) > 0 ? Number(notice!.grantedFreeDays) : undefined;
  const raw = String(notice?.freeDaysExpiryDate || '').trim();
  const old = raw && !/on\s+arrival/i.test(raw) && parseManifestDate(raw) ? formatDocDate(parseManifestDate(raw)!) : '';
  if (!job) return { freeDays: typed ?? (Number(notice?.grantedFreeDays) || 0), expiry: old, asPrinted: Boolean(old) };
  const firstBox = String(notice?.containers?.[0]?.containerNumber || job.containers?.[0]?.containerNumber || '').trim();
  const dd = computeDnD(String(job.id), {
    shipments: (ctx.shipments && ctx.shipments.some(j => j?.id === job.id) ? ctx.shipments : [job, ...(ctx.shipments || [])]) as any,
    managedContainers: (ctx.managedContainers || []) as any,
    containerNumber: firstBox || undefined,
    sailings: ctx.sailings || [],
    companyTariffs: ctx.ddTariffs,
    direction: 'Import Demurrage',
    freeDaysOverride: typed,
  });
  if (dd.clockStarted && dd.expiryDateFormatted && dd.freeDays > 0) return { freeDays: dd.freeDays, expiry: dd.expiryDateFormatted, asPrinted: false };
  return { freeDays: dd.freeDays, expiry: old, asPrinted: Boolean(old) };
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
  const freeDays = noticeImportFreeDays({ job, sizeType: line.sizeType, ddTariffs: input.ddTariffs });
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
    // Fix 11 E3: the free days are worked out when shown (not typed here, so freeDaysTyped stays off) and the expiry
    // is never stored
    grantedFreeDays: freeDays,
    freeDaysTyped: false,
    freeDaysExpiryDate: '',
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


// ───────────────────────────────────────────────────────────────────────────────────────────────
// R9 / P5: the notice is filled from the import job, the HBL, the MBL and the IGM at display time.
// Nothing is stored or invented: a field the notice already has is kept; a blank one is read from the records.
// ───────────────────────────────────────────────────────────────────────────────────────────────

export interface NoticeChargeLine {
  description: string;
  /** C1: the editable block has charge head, currency, rate, quantity, amount, GST %, GST amount and total */
  currency?: string;
  rate?: number;
  quantity?: number;
  /** exchange rate to INR for a foreign-currency line (1 for INR) */
  roe?: number;
  amountINR: number;
  gstRate: number;
  gstAmountINR: number;
  totalINR: number;
  /** Fix 11 E3 / F1: a foreign-currency line with no rate typed or saved: amounts are 0 and the print asks for the rate */
  rateMissing?: boolean;
  /** Fix 14 T3: the charge is not in the Charge Master, so 18% was used */
  gstAssumed?: boolean;
}

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

/** One line of the Charges block, worked out from what was typed: amount = rate x quantity (x ROE when not INR); GST on the INR amount. */
export function buildNoticeChargeLine(input: { description: string; currency?: string; rate: number | string; quantity?: number | string; roe?: number | string; gstRate?: number | string }): NoticeChargeLine {
  const currency = String(input.currency || 'INR').toUpperCase();
  const rate = Number(input.rate) || 0;
  const quantity = input.quantity === undefined || input.quantity === '' ? 1 : Number(input.quantity) || 0;
  // Fix 11 E3 / F1: the rate typed for the line (the company rate is filled in by the screen); never a built-in rate
  const roe = currency === 'INR' ? 1 : Number(input.roe) > 0 ? Number(input.roe) : 0;
  const gstRate = Number(input.gstRate) >= 0 && String(input.gstRate ?? '') !== '' ? Number(input.gstRate) : 18;
  const amountINR = r2(rate * quantity * roe);
  const gstAmountINR = r2((amountINR * gstRate) / 100);
  return { description: String(input.description || '').trim(), currency, rate, quantity, roe, amountINR, gstRate, gstAmountINR, totalINR: r2(amountINR + gstAmountINR), ...(currency !== 'INR' && !(roe > 0) ? { rateMissing: true } : {}) };
}

/** Lines with a charge head and an amount; a blank row is dropped. */
export function cleanNoticeCharges(rows: Array<Parameters<typeof buildNoticeChargeLine>[0]>): NoticeChargeLine[] {
  return (rows || []).filter(r => String(r.description || '').trim() && Number(r.rate) > 0).map(buildNoticeChargeLine);
}

/** The import job's charges the consignee pays at destination (THC-D, DO fee ...), each with its GST and total. */
export function noticeChargeLines(
  job: Rec | null | undefined,
  chargeMaster: Array<{ code?: string; name?: string; gstRate?: number }> = [],
  rateFor?: (currency: string) => number
): NoticeChargeLine[] {
  const charges: Rec[] = Array.isArray(job?.charges) ? job!.charges : [];
  const out: NoticeChargeLine[] = [];
  for (const c of charges) {
    if (c.isCost === true) continue;
    if (c.status === 'paid') continue;
    const toConsignee = c.billedTo === 'consignee' || chargePayer(job?.jobType, c as any) === 'consignee'; // Fix 14 T3: also on jobs saved before
    if (!toConsignee) continue;
    const currency = String(c.sellCurrency || c.currency || 'INR').toUpperCase();
    // Fix 11 E3 / F1: INR as typed; a foreign charge at its own saved rate, else the company rate; none = "Rate not set"
    const roe = currency === 'INR' ? 1 : Number(c.rate) > 0 && Number(c.rate) !== 1 ? Number(c.rate) : (rateFor ? rateFor(currency) : 0);
    const rawAmount = Number(c.amount) || 0;
    const amount = Number(c.amountInINR) > 0 ? r2(Number(c.amountInINR)) : r2(rawAmount * (roe > 0 ? roe : 0));
    const rateMissing = currency !== 'INR' && !(Number(c.amountInINR) > 0) && !(roe > 0);
    if (!(amount > 0) && !(rateMissing && rawAmount > 0)) continue;
    // Fix 14 T3: the same Charge Master lookup as the invoice, so the notice and the bill show the same GST. A charge
    // that is not in the Charge Master shows 18% and is marked, so the person adds it (the invoice cannot be issued without it).
    const byCode = resolveChargeGstRate(String(c.chargeCode || ''), chargeMaster as any);
    const gst = byCode.found ? byCode : resolveChargeGstRate(String(c.chargeName || ''), chargeMaster as any);
    const master = gst.found ? gst : chargeMaster.find(m => (m.code && m.code === c.chargeCode) || (m.name && m.name.toLowerCase() === String(c.chargeName || '').toLowerCase()));
    const gstRate = master && Number.isFinite(Number(master.gstRate)) ? Number(master.gstRate) : 18;
    const gstAmt = r2((amount * gstRate) / 100);
    const unitRate = Number(c.sellRate ?? c.amount) || 0;
    out.push({
      description: String(c.chargeName || c.chargeCode || '').trim(),
      currency,
      rate: unitRate,
      quantity: 1,
      roe: roe > 0 ? roe : 0,
      amountINR: amount, gstRate, gstAmountINR: gstAmt, totalINR: r2(amount + gstAmt),
      ...(master ? {} : { gstAssumed: true }),
      ...(rateMissing ? { rateMissing: true } : {}),
    });
  }
  return out;
}

export function sumNoticeCharges(lines: NoticeChargeLine[]): { amount: number; gst: number; total: number } {
  return lines.reduce(
    (a, l) => ({ amount: r2(a.amount + l.amountINR), gst: r2(a.gst + l.gstAmountINR), total: r2(a.total + l.totalINR) }),
    { amount: 0, gst: 0, total: 0 }
  );
}

/** The import job a notice belongs to: by HBL number, then MBL number, then the HBL record's own job. */
export function findNoticeJob(notice: Rec, shipments: Rec[], hbls: Rec[]): Rec | null {
  const hblNo = String(notice.hblNumber || '').trim().toUpperCase();
  const mblNo = String(notice.mblNumber || '').trim().toUpperCase();
  const live = (shipments || []).filter(j => j.jobType === 'Import' && !j.deleted_at && !j.deletedAt);
  // Fix 11 D9: the HBL record's own job first (a job can have several HBLs; job.hblNo holds only one of them)
  const hbl = hblNo ? (hbls || []).find(h => String(h.hblNumber || '').toUpperCase() === hblNo && !h.deletedAt) : undefined;
  const byHblRecord = hbl?.shipmentId ? live.find(j => j.id === hbl.shipmentId) : undefined;
  if (byHblRecord) return byHblRecord;
  const byHblNo = hblNo ? live.find(j => String(j.hblNo || '').toUpperCase() === hblNo) : undefined;
  if (byHblNo) return byHblNo;
  return mblNo ? live.find(j => String(j.mblNo || '').toUpperCase() === mblNo) || null : null;
}

/**
 * Fills the blanks of a stored notice from the records, so older notices print complete too.
 * Values already on the notice always win. Returns a new object; nothing is saved.
 */
export function enrichArrivalNotice(
  notice: Rec,
  ctx: { shipments: Rec[]; hbls: Rec[]; mbls: Rec[]; chargeMaster?: Array<{ code?: string; name?: string; gstRate?: number }>; ddTariffs?: CompanyDdTariff[]; managedContainers?: Rec[]; sailings?: Rec[]; rateFor?: (currency: string, onDateISO?: string) => number }
): Rec {
  const job = findNoticeJob(notice, ctx.shipments, ctx.hbls);
  const hbl = (ctx.hbls || []).find(h => String(h.hblNumber || '').toUpperCase() === String(notice.hblNumber || '').toUpperCase());
  const mbl = (ctx.mbls || []).find(m => String(m.mblNumber || '').toUpperCase() === String(notice.mblNumber || hbl?.mblNumber || job?.mblNo || '').toUpperCase());
  // a stored placeholder (REVIEW, TBD ...) is treated as blank so the real record fills it
  const pick = (...vals: unknown[]) => vals.map(v => String(v ?? '').trim()).find(v => v !== '' && !isNoticePlaceholder(v)) || '';

  // Fix 11 E3: the live job ETA first (a revised ETA reaches the notice), the notice's own only without a job
  const eta = pick(job?.eta, notice.eta, mbl?.eta);
  const firstBoxSize = notice.sizeType || notice.containers?.[0]?.sizeType || hbl?.containers?.[0]?.containerType || job?.containers?.[0]?.equipmentType;
  void firstBoxSize;
  // Fix 11 E3: free days and expiry from the same D&D clock as Container Control (typed-on-notice days only when typed)
  const ft = noticeFreeTime(notice, job, { shipments: ctx.shipments, managedContainers: ctx.managedContainers, sailings: ctx.sailings, ddTariffs: ctx.ddTariffs });
  const freeDays = ft.freeDays;
  const expiry = ft.expiry;

  // containers: the notice's own, else the HBL's, else the job's
  const hblBoxes: Rec[] = (hbl?.containers || []).map((c: Rec) => ({
    containerNumber: c.containerNumber, sizeType: c.containerType || c.isoSizeType || '', sealNumber: c.sealNumber || '',
    packagesText: c.packageCount != null ? String(c.packageCount) : '', grossWeightKg: Number(c.grossWeightKg) || 0,
  }));
  const jobBoxes: Rec[] = (job?.containers || []).map((c: Rec) => ({
    containerNumber: c.containerNumber, sizeType: c.equipmentType || '', sealNumber: c.sealNumber || '',
    packagesText: '', grossWeightKg: Number(c.grossWeight) || 0,
  }));
  const pkgFallback = packagesWithUnit(pick(hbl?.packageCountAndType, job?.packageCountAndType));
  const own = realContainerRows(notice.containers);
  const containers = own.length > 1 ? own : realContainerRows(hblBoxes).length > own.length ? realContainerRows(hblBoxes) : own.length > 0 ? own : realContainerRows(jobBoxes);

  // C1: once the person has edited the Charges block, their rows are used as they are (even an empty block)
  const lines = notice.chargesEdited === true || (Array.isArray(notice.charges) && notice.charges.length > 0) ? ((notice.charges || []) as NoticeChargeLine[]) : noticeChargeLines(job, ctx.chargeMaster, ctx.rateFor ? (c: string) => {
    // Fix 11 E3: the company rate for the notice's own date
    const d = parseManifestDate(String(notice.noticeDate || ''));
    return ctx.rateFor!(c, d ? toIsoDay(d) : undefined);
  } : undefined);
  const totals = sumNoticeCharges(lines);
  const hs = Array.isArray(notice.hsCodes) && notice.hsCodes.length > 0 ? notice.hsCodes : (Array.isArray(hbl?.hsCodes) && hbl.hsCodes.length > 0 ? hbl.hsCodes : (hbl?.hsCode ? [hbl.hsCode] : Array.isArray(job?.hsCodes) ? job.hsCodes : job?.hsCode ? [job.hsCode] : []));

  return {
    ...notice,
    blDate: pick(notice.blDate, hbl?.dateOfIssue, hbl?.onBoardDate),
    mblNumber: pick(notice.mblNumber, hbl?.mblNumber, job?.mblNo),
    eta,
    polName: (() => {
      const podNorm = pick(notice.podName, job?.podName, hbl?.portOfDischarge, mbl?.portOfDischarge).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 6);
      const candidates = [notice.polName, job?.originPortName, hbl?.portOfLoading, mbl?.portOfLoading, job?.polName];
      const validOrigin = candidates.map(v => String(v ?? '').trim()).find(v => {
        if (!v || isNoticePlaceholder(v)) return false;
        const cNorm = v.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 6);
        return !(podNorm && cNorm && (podNorm === cNorm || v.toUpperCase().includes('MUNDRA') && podNorm.includes('MUNDRA')));
      });
      return validOrigin || '';
    })(),
    podName: pick(notice.podName, job?.podName, hbl?.portOfDischarge, mbl?.portOfDischarge),
    placeOfDelivery: pick(notice.placeOfDelivery, job?.placeOfDelivery, hbl?.placeOfDelivery),
    ...(() => {
      // the vessel name once: "MAERSK X V.650W" + "650W" becomes vessel "MAERSK X", voyage "650W"
      const [vessel, voyage] = noticeVesselVoyage(
        pick(notice.vesselName, job?.vesselName, hbl?.vesselName, mbl?.vesselName),
        pick(notice.voyageNo, job?.voyageNumber, hbl?.voyageNumber, mbl?.voyageNumber)
      ).split(' / ');
      return { vesselName: vessel || '', voyageNo: voyage || '' };
    })(),
    shipperName: pick(notice.shipperName, job?.shipperName, hbl?.shipperName),
    goodsDescription: pick(notice.goodsDescription, hbl?.cargoDescription, job?.cargoDescription),
    hsCodes: hs,
    cfsName: pick(notice.cfsName, job?.cfsName),
    grantedFreeDays: freeDays,
    freeDaysExpiryDate: expiry,
    freeDaysExpiryAsPrinted: ft.asPrinted,
    containers: containers.map((r: Rec) => (isNoticePlaceholder(r.packagesText) && pkgFallback ? { ...r, packagesText: pkgFallback } : r)),
    charges: lines,
    totalPayableINR: lines.length > 0 || notice.chargesEdited === true ? totals.total : Number(notice.totalPayableINR) || 0,
  };
}

/**
 * Fix 9 D25: a notice counts as "Paid" when its import job has at least one issued tax / debit invoice and every such
 * invoice is fully paid (the same payment rule as Invoicing). "Acknowledged" is the notice status on its own.
 */
export function noticeIsPaid(notice: Rec, shipments: Rec[], hbls: Rec[], invoices: Rec[], money: (inv: Rec) => { status: string }): boolean {
  const job = findNoticeJob(notice, shipments, hbls);
  if (!job) return false;
  // Fix 11 C8: the one rule (jobChargesPaid): every billable invoice of the job settled (paid or fully credited)
  return jobChargesPaid(job, (invoices || []).map(i => ({ ...i, status: money(i).status })));
}

/**
 * Fix 14 T3: the arrival notices still missing for these IGMs, one per HBL of an import job. The Import Manifest's
 * "Draft notice" and the Arrival Notices screen both use it (the first said "send it from the Arrival Notices screen"
 * while that screen stayed empty). onlyHbl = just that HBL.
 */
export function missingNotices(igms: Rec[], ctx: {
  arrivalNotices: Rec[]; hbls: Rec[]; shipments: Rec[]; parties: Rec[]; firm: any; ddTariffs?: CompanyDdTariff[]; now: string; newId: () => string; upiId?: string;
}, onlyHbl?: string): { notices: Rec[]; exportLines: number } {
  const no = (v: unknown) => String(v || '').trim().toUpperCase();
  const have = new Set((ctx.arrivalNotices || []).filter(a => !a.deleted_at).map(a => no(a.hblNumber)));
  const notices: Rec[] = []; let exportLines = 0;
  for (const igm of igms || []) for (const c of (igm.consignments || []) as Rec[]) {
    const hbl = no(c.hblNumber);
    if (!hbl || have.has(hbl) || (onlyHbl && hbl !== no(onlyHbl))) continue;
    if (!isImportJobForNotice(c.hblNumber, ctx.hbls as any, ctx.shipments as any)) { exportLines++; continue; }
    have.add(hbl);
    const n = buildArrivalNoticeFromIgmLine({
      igm: igm as any, line: c as any, job: findNoticeJob({ hblNumber: c.hblNumber, mblNumber: c.mblNumber }, ctx.shipments, ctx.hbls),
      parties: ctx.parties, firm: ctx.firm, now: ctx.now, id: ctx.newId(), ddTariffs: ctx.ddTariffs,
    } as any);
    if (ctx.upiId && n.totalPayableINR > 0) n.upiPaymentLink = `upi://pay?pa=${encodeURIComponent(ctx.upiId)}&pn=${encodeURIComponent(ctx.firm?.tradeName || ctx.firm?.legalName || '')}&am=${n.totalPayableINR}&tn=${c.hblNumber}`;
    notices.push(n);
  }
  return { notices, exportLines };
}
