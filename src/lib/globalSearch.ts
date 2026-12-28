/**
 * Fix 14 N1: search everything (Ctrl+K). One pure function finds any record by the number or name in hand; the search
 * window only shows what comes back.
 *  - a number matches with or without spaces, dashes and slashes, in any case ("msku 123456 7" = "MSKU1234567")
 *  - exact number first, then "starts with", then "contains"; names match when every typed word is found
 *  - deleted records never show; money only with finance.view; a Customer login gets nothing (the portal has its own list)
 * Each list is read once and remembered until it changes, so a keystroke only compares ready-made texts.
 */
import type { JobTab } from './jobTab';
import { can, canAccessModule, isCustomerLogin } from '../utils/rbac';
import { paymentsOf } from './invoicePayments';
import { openingInvoices } from './openingBalances';

type Rec = Record<string, any>;
export type SearchCategory = 'shipment' | 'container' | 'hbl' | 'mbl' | 'si' | 'vgm' | 'do' | 'invoice' | 'credit_note' | 'receipt' | 'vendor_bill' | 'quote' | 'party' | 'sailing' | 'document';
export interface SearchRoute { view: string; param?: string; /** the tab of the job page */ jobTab?: JobTab }
export interface SearchResult { id: string; category: SearchCategory; title: string; subtitle: string; route: SearchRoute; record: Rec; /** 0 exact number, 1 number starts with, 2 number contains, 3 words */ rank: number }
export interface SearchState { shipments?: Rec[]; managedContainers?: Rec[]; hbls?: Rec[]; mbls?: Rec[]; shippingInstructions?: Rec[]; vgmDeclarations?: Rec[]; deliveryOrders?: Rec[]; invoices?: Rec[]; openingBalances?: Rec[]; vendorBills?: Rec[]; salesQuotations?: Rec[]; parties?: Rec[]; sailings?: Rec[]; documents?: Rec[] }
type SearchUser = { role?: string | null } | null | undefined;

export const SEARCH_CATEGORIES: Array<{ id: SearchCategory; label: string; module: string; money?: boolean }> = [
  { id: 'shipment', label: 'Jobs', module: 'shipments' }, { id: 'container', label: 'Containers', module: 'container_control' }, { id: 'hbl', label: 'HBLs', module: 'hbl' }, { id: 'mbl', label: 'MBLs', module: 'mbl' },
  { id: 'invoice', label: 'Invoices', module: 'invoicing', money: true }, { id: 'credit_note', label: 'Credit notes', module: 'invoicing', money: true }, { id: 'receipt', label: 'Receipts', module: 'invoicing', money: true }, { id: 'vendor_bill', label: 'Vendor bills', module: 'payables', money: true },
  { id: 'party', label: 'Parties', module: 'crm' }, { id: 'quote', label: 'Quotes', module: 'quotation_pipeline' }, { id: 'si', label: 'SIs', module: 'shipping_instructions' }, { id: 'vgm', label: 'VGMs', module: 'vgm' }, { id: 'do', label: 'Delivery orders', module: 'delivery_orders' }, { id: 'sailing', label: 'Sailings', module: 'sailing_hub' }, { id: 'document', label: 'Documents', module: 'vault' },
];

/** May this login see this kind of result? A box also opens on its job, for a role without Container Control. */
export function maySearch(user: SearchUser, category: SearchCategory): boolean {
  const c = SEARCH_CATEGORIES.find(x => x.id === category);
  if (!c || !user?.role || isCustomerLogin(user as any)) return false;
  if (c.money && !can(user as any, 'finance.view')) return false;
  return canAccessModule(user.role, c.module) || (category === 'container' && canAccessModule(user.role, 'shipments'));
}

const s = (v: unknown) => String(v ?? '').trim();
/** A number as compared: capital letters and digits only. */
export const numberKey = (v: unknown) => s(v).toUpperCase().replace(/[^A-Z0-9]/g, '');
const isLive = (r: Rec) => Boolean(r) && !r.deleted_at && !r.deletedAt && !r.deleted && !r.isDeleted;
const join = (...p: unknown[]) => p.map(s).filter(Boolean).join(' • ');
const lane = (a: unknown, b: unknown) => (s(a) || s(b) ? `${s(a) || '—'} → ${s(b) || '—'}` : '');

interface Entry { hit: Omit<SearchResult, 'rank'>; nums: string[]; text: string }
const entry = (category: SearchCategory, record: Rec, id: string, title: string, subtitle: string, route: SearchRoute, numbers: unknown[], words: unknown[]): Entry => {
  const nums = [...new Set(numbers.map(numberKey).filter(Boolean))];
  return { hit: { id: `${category}-${id}`, category, title, subtitle, route, record }, nums, text: ` ${[...numbers, ...words].map(s).filter(Boolean).join(' ').toLowerCase()}` };
};

/** Remembered per list object: the app gives a new list when a record changes, so an old copy is never used. */
const cache = new Map<string, { keys: unknown[]; entries: Entry[] }>();
const remembered = (name: string, keys: unknown[], make: () => Entry[]): Entry[] => {
  const was = cache.get(name);
  if (was && was.keys.length === keys.length && was.keys.every((k, i) => k === keys[i])) return was.entries;
  const entries = make(); cache.set(name, { keys, entries }); return entries;
};
const listOf = (l?: Rec[]) => (l || []).filter(isLive);
/** Where a record opens. One table: the search results, the job history and Today all use it. */
export const recordRoute = (category: SearchCategory, id: string): SearchRoute => ({
  shipment: { view: 'shipments', param: id }, container: { view: 'container_control', param: `open:${id}` }, hbl: { view: 'hbl', param: id }, mbl: { view: 'mbl', param: id }, si: { view: 'shipping_instructions', param: `open:${id}` }, vgm: { view: 'vgm', param: `open:${id}` },
  do: { view: 'delivery_orders', param: id }, invoice: { view: 'invoicing', param: id }, credit_note: { view: 'invoicing', param: id }, receipt: { view: 'invoicing', param: id }, vendor_bill: { view: 'payables', param: `open:${id}` }, quote: { view: 'quotation_pipeline', param: id },
  party: { view: 'crm', param: id }, sailing: { view: 'sailing_hub', param: `open:${id}` }, document: { view: 'vault', param: `open:${id}` },
}[category]);
/** An imported opening bill has no invoice page of its own: it opens the customer in Outstanding. */
const invoiceRoute = (i: Rec): SearchRoute => (s(i.id).startsWith('opening:') ? { view: 'invoicing', param: `tab:outstanding|${s(i.billToPartyName)}` } : { view: 'invoicing', param: s(i.id) });

function containerEntries(st: SearchState): Entry[] {
  const out = new Map<string, Entry>(); const jobs = new Map<string, Rec>();
  for (const j of listOf(st.shipments)) {
    jobs.set(s(j.id), j);
    for (const c of j.containers || []) {
      const no = s(c.containerNumber); if (!numberKey(no) && !numberKey(c.sealNumber)) continue;
      out.set(`${j.id}|${numberKey(no) || c.id}`, entry('container', { ...c, shipmentId: j.id }, `${j.id}-${no || c.id}`, no || 'Box number not typed yet', join(c.equipmentType, `Job ${j.id}`, c.sealNumber && `Seal ${c.sealNumber}`, j.shipperName || j.consigneeName), { view: 'container_control', param: `open:${j.id}|${no}` }, [no, c.sealNumber, c.customsSealNo], [j.id, j.shipperName, j.consigneeName]));
    }
  }
  for (const c of listOf(st.managedContainers)) {
    const no = s(c.containerNumber); if (!numberKey(no)) continue; const job = jobs.get(s(c.shipmentId)); const key = `${c.shipmentId}|${numberKey(no)}`; const was = out.get(key);
    out.set(key, entry('container', { ...(was?.hit.record || {}), ...c }, `${c.shipmentId || c.id}-${no}`, no, join(c.equipmentType || was?.hit.record.equipmentType, c.currentStage, c.shipmentId && `Job ${c.shipmentId}`, c.sealNumber && `Seal ${c.sealNumber}`, c.shipperName || c.consigneeName || job?.shipperName), { view: 'container_control', param: `open:${s(c.shipmentId)}|${no}` }, [no, c.sealNumber, was?.hit.record.sealNumber], [c.shipmentId, c.shipperName, c.consigneeName, job?.shipperName, job?.consigneeName]));
  }
  return [...out.values()];
}

function entriesOf(category: SearchCategory, st: SearchState): Entry[] {
  switch (category) {
    case 'shipment': return remembered(category, [st.shipments], () => listOf(st.shipments).map(j => entry('shipment', j, s(j.id), join(j.id, j.shipperName || j.consigneeName), join(lane(j.polCode || j.polName, j.podCode || j.podName), [s(j.vesselName), s(j.voyageNumber)].filter(Boolean).join(' ') || 'Vessel not set', j.bookingNo && `Booking ${j.bookingNo}`), recordRoute('shipment', s(j.id)), [j.id, j.jobNumber, j.bookingNo, j.referenceNo, j.hblNo, j.mblNo], [j.shipperName, j.consigneeName, j.notifyPartyName, j.notifyParty, j.vesselName, j.voyageNumber, j.polName, j.polCode, j.podName, j.podCode])));
    case 'container': return remembered(category, [st.shipments, st.managedContainers], () => containerEntries(st));
    case 'hbl': return remembered(category, [st.hbls], () => listOf(st.hbls).map(h => entry('hbl', h, s(h.id), join(h.hblNumber || 'HBL without a number', h.shipperName), join(`Job ${h.shipmentId || '—'}`, h.placeOfDelivery && `To ${h.placeOfDelivery}`, h.mblNumber && `MBL ${h.mblNumber}`), recordRoute('hbl', s(h.id)), [h.hblNumber, h.mblNumber, h.shipmentId], [h.shipperName, h.consigneeText, h.notifyPartyText, h.oceanVessel, h.voyageNo])));
    case 'mbl': return remembered(category, [st.mbls], () => listOf(st.mbls).map(m => entry('mbl', m, s(m.id), join(m.mblNumber || 'MBL without a number', m.carrierName), join(lane(m.pol, m.pod), m.vesselVoyage, m.carrierBookingRef && `Booking ${m.carrierBookingRef}`), recordRoute('mbl', s(m.id)), [m.mblNumber, m.carrierBookingRef, ...(m.sealNumbers || [])], [m.carrierName, m.vesselVoyage, ...(m.linkedHbls || []), m.shipmentId])));
    case 'si': return remembered(category, [st.shippingInstructions], () => listOf(st.shippingInstructions).map(x => entry('si', x, s(x.id), join(x.siNumber || 'SI', x.senderName), join(x.channel, x.matchedShipmentId && `Job ${x.matchedShipmentId}`, x.parsedData?.shipper), recordRoute('si', s(x.id)), [x.siNumber, x.matchedShipmentId, x.matchedHblNumber, x.convertedHblNo], [x.senderName, x.parsedData?.shipper, x.parsedData?.consignee])));
    case 'vgm': return remembered(category, [st.vgmDeclarations], () => listOf(st.vgmDeclarations).map(v => entry('vgm', v, s(v.id), join(v.vgmNumber || 'VGM', v.containerNumber), join(`Job ${v.shipmentId || '—'}`, v.equipmentType, v.hblNumber), recordRoute('vgm', s(v.id)), [v.vgmNumber, v.containerNumber, v.weighbridgeSlipNo, v.shipmentId], [v.signatoryName])));
    case 'do': return remembered(category, [st.deliveryOrders], () => listOf(st.deliveryOrders).map(d => entry('do', d, s(d.id), join(d.doNumber || 'DO without a number', d.consigneeName), join(`Job ${d.shipmentId || '—'}`, d.blNumber && `BL ${d.blNumber}`, d.cfsName), recordRoute('do', s(d.id)), [d.doNumber, d.blNumber, d.mblNumber, d.shipmentId, ...(d.containers || []).map((c: Rec) => c.containerNumber)], [d.consigneeName, d.notifyParty, d.cfsName, d.vesselVoyage])));
    case 'invoice': return remembered(category, [st.invoices, st.openingBalances], () => [...listOf(st.invoices).filter(i => i.invoiceType !== 'Credit Note'), ...(openingInvoices(listOf(st.openingBalances) as any) as Rec[])].map(i => entry('invoice', i, s(i.id), join(i.invoiceNumber || 'Draft invoice', i.billToPartyName), join(i.invoiceType, i.invoiceDate, i.shipmentId && `Job ${i.shipmentId}`), invoiceRoute(i), [i.invoiceNumber, i.shipmentId, i.hblNumber, i.irnNumber], [i.billToPartyName])));
    case 'credit_note': return remembered(category, [st.invoices], () => { const numberOf = new Map(listOf(st.invoices).map(i => [s(i.id), s(i.invoiceNumber)])); return listOf(st.invoices).filter(i => i.invoiceType === 'Credit Note').map(i => { const against = numberOf.get(s(i.creditNoteForInvoiceId)) || ''; return entry('credit_note', i, s(i.id), join(i.invoiceNumber || 'Draft credit note', i.billToPartyName), join(i.invoiceDate, against && `Against ${against}`, i.shipmentId && `Job ${i.shipmentId}`), { view: 'invoicing', param: s(i.id) }, [i.invoiceNumber, against, i.shipmentId], [i.billToPartyName]); }); });
    case 'receipt': return remembered(category, [st.invoices, st.openingBalances], () => [...listOf(st.invoices), ...(openingInvoices(listOf(st.openingBalances) as any) as Rec[])].flatMap(i => paymentsOf(i as any).map((p: Rec) => entry('receipt', { ...p, invoice: i }, `${i.id}-${p.id}`, join(p.receiptNo || 'Old receipt', i.billToPartyName), join(p.date, p.mode, p.utr && `Ref ${p.utr}`, `Invoice ${i.invoiceNumber || '—'}`, p.reversed && 'Reversed'), invoiceRoute(i), [p.receiptNo, p.utr, i.invoiceNumber], [i.billToPartyName, p.mode]))));
    case 'vendor_bill': return remembered(category, [st.vendorBills], () => listOf(st.vendorBills).map(b => entry('vendor_bill', b, s(b.id), join(b.billNumber || 'Bill without a number', b.vendorName), join(b.costCategory, b.billDate, b.shipmentId && `Job ${b.shipmentId}`), recordRoute('vendor_bill', s(b.id)), [b.billNumber, b.shipmentId, b.containerNumber, b.hblNumber], [b.vendorName, b.vendorGstin])));
    case 'quote': return remembered(category, [st.salesQuotations], () => listOf(st.salesQuotations).map(q => entry('quote', q, s(q.id), join(q.quoteNumber || 'Quote', q.customerName), join(lane(q.polCode || q.pol, q.podCode || q.pod), q.containerType, q.validTill && `Valid till ${q.validTill}`), recordRoute('quote', s(q.id)), [q.quoteNumber, q.bookingCreatedId], [q.customerName, q.consigneeName, q.commodity, q.pol, q.pod])));
    case 'party': return remembered(category, [st.parties], () => listOf(st.parties).filter(p => !p.mergedIntoPartyId).map(p => entry('party', p, s(p.id), p.city ? `${p.name} (${p.city})` : s(p.name), join(p.type, p.gstin && `GSTIN ${p.gstin}`, p.primaryContactName), recordRoute('party', s(p.id)), [p.code, p.gstin, p.pan, p.iec, p.phone], [p.name, p.city, p.type, p.primaryContactName, p.email])));
    case 'sailing': return remembered(category, [st.sailings], () => listOf(st.sailings).map(v => entry('sailing', v, s(v.id), [s(v.vesselName) || 'Vessel not set', s(v.voyageNo)].filter(Boolean).join(' '), join(lane(v.polCode || v.polName, v.podCode || v.podName), v.carrierName, v.etd && `ETD ${v.etd}`), recordRoute('sailing', s(v.id)), [v.voyageNo, v.imoNumber], [v.vesselName, v.voyageNo, v.carrierName, v.slotOperatorName, v.polName, v.podName])));
    case 'document': return remembered(category, [st.documents], () => listOf(st.documents).map(d => entry('document', d, s(d.id), join(d.title || d.fileName, d.category), join(d.fileName, d.shipmentId ? `Job ${d.shipmentId}` : 'Not on a job'), recordRoute('document', s(d.id)), [d.shipmentId], [d.title, d.fileName, d.category])));
  }
}

function rankOf(e: Entry, key: string, words: string[]): number {
  if (key.length >= 2) {
    let best = 9;
    for (const n of e.nums) { if (n === key) return 0; if (best > 1 && n.startsWith(key)) best = 1; else if (best > 2 && key.length >= 3 && n.includes(key)) best = 2; }
    if (best < 9) return best;
  }
  for (const w of words) if (!e.text.includes(w)) return -1;
  return 3;
}

/** Every record that fits, best match first within its kind. An empty question finds nothing (the window shows shortcuts). */
export function searchAll(st: SearchState, query: string, user: SearchUser): SearchResult[] {
  const words = s(query).toLowerCase().split(/\s+/).filter(Boolean); const key = numberKey(query);
  if (!words.length) return [];
  const out: SearchResult[] = [];
  for (const { id } of SEARCH_CATEGORIES) {
    if (!maySearch(user, id)) continue;
    const byRank: SearchResult[][] = [[], [], [], []];
    const viaJob = id === 'container' && !canAccessModule(user!.role as string, 'container_control');
    for (const e of entriesOf(id, st)) {
      const rank = rankOf(e, key, words); if (rank < 0) continue;
      if (viaJob && !e.hit.record.shipmentId) continue;
      byRank[rank].push(viaJob ? { ...e.hit, rank, route: { view: 'shipments', param: s(e.hit.record.shipmentId), jobTab: 'containers' } } : { ...e.hit, rank });
    }
    for (const l of byRank) for (const r of l) out.push(r);
  }
  return out;
}

export interface SearchGroup { category: SearchCategory; label: string; total: number; items: SearchResult[] }
export const PER_CATEGORY = 8;
/** Grouped with a count, the kind holding the best match first; `open` = the kind opened with "See all". */
export function groupResults(results: SearchResult[], open?: SearchCategory | 'all', limit = PER_CATEGORY): SearchGroup[] {
  const by = new Map<SearchCategory, SearchResult[]>();
  for (const r of results) { const l = by.get(r.category); if (l) l.push(r); else by.set(r.category, [r]); }
  return SEARCH_CATEGORIES.filter(c => by.has(c.id) && (!open || open === 'all' || open === c.id))
    .map(c => { const l = by.get(c.id)!; return { category: c.id, label: c.label, total: l.length, items: l.slice(0, open === c.id ? 200 : limit) }; })
    .sort((a, b) => a.items[0].rank - b.items[0].rank);
}

/** The last records opened from the search window (kept in this browser only); one that was deleted since is left out. */
export interface RecentSearch { category: SearchCategory; id: string }
export const RECENT_LIMIT = 5;
export const addRecent = (list: RecentSearch[], hit: Pick<SearchResult, 'category' | 'id'>): RecentSearch[] => [{ category: hit.category, id: hit.id }, ...list.filter(r => r.id !== hit.id)].slice(0, RECENT_LIMIT);
export function recentResults(st: SearchState, list: RecentSearch[], user: SearchUser): SearchResult[] {
  return list.filter(r => maySearch(user, r.category)).flatMap(r => { const e = entriesOf(r.category, st).find(x => x.hit.id === r.id); return e ? [{ ...e.hit, rank: 0 }] : []; });
}

export interface SearchShortcut { id: 'today' | 'new_job' | 'cutoffs' | 'outstanding'; label: string; hint: string; route?: SearchRoute }
export function shortcutsFor(user: SearchUser): SearchShortcut[] {
  if (!user?.role || isCustomerLogin(user as any)) return [];
  const role = user.role; const out: SearchShortcut[] = [];
  if (canAccessModule(role, 'dashboard')) out.push({ id: 'today', label: 'Today', hint: 'What needs doing now', route: { view: 'dashboard' } });
  if (canAccessModule(role, 'shipments')) out.push({ id: 'new_job', label: 'New job', hint: 'Start a booking' });
  if (canAccessModule(role, 'sailing_hub')) out.push({ id: 'cutoffs', label: 'Cut-off board', hint: 'Vessels and what is still missing', route: { view: 'sailing_hub', param: 'tab:cutoffs' } });
  if (canAccessModule(role, 'invoicing') && can(user as any, 'finance.view')) out.push({ id: 'outstanding', label: 'Outstanding', hint: 'Who owes what, and since when', route: { view: 'invoicing', param: 'tab:outstanding' } });
  return out;
}
