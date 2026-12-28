/**
 * Fix 13 F: the customer's daily status report (pure). One row per live job of the party, from the app's own rules: the
 * party match of the portal, the one tracking status, the cut-off board's pending items, the box clocks and the statement's
 * invoice match. Staff and the customer portal build it with this same code. Unknown values show "—".
 */
import { jobNumberOf } from './jobNumber';
import { dsrEmailList } from './dsrSettings';
import { invoiceBelongsToParty, jobBelongsToParty } from './customerPortalScope';
import { looseNameKey, partyInvoices } from './customerStatement';
import { dsrFactsReader, istDayOf, jobDos, jobHbls, trackingContext, type DsrFacts, type DsrPending, type DsrState } from './dsrFacts';
import { isImportJob, resolveJobRoute } from './importRoute';
import { buildEmailDraft, mailtoLink, waMeLink } from './messagingAdapter';
import { billableInvoicesOfJob } from './moneyFacts';
import { isInternalTimelineEvent, buildJobTracking } from './trackingMilestones';
import { buildXlsxBytes, type XlsxCell } from '../utils/xlsxExporter';
import { formatDateStandard, getSystemDateISO, parseStandardDate } from '../utils/systemClock';

export * from './dsrSettings';

type Rec = Record<string, any>;
const s = (v: unknown) => String(v ?? '').trim();
const DASH = '—';
const dmy = (v: unknown): string => { const t = s(v); if (!t) return ''; const d = parseStandardDate(t); return isNaN(d.getTime()) ? '' : formatDateStandard(d); };
const at = (v: unknown): number => { const t = s(v); if (!t) return NaN; return parseStandardDate(t).getTime(); };

export interface DsrRow {
  jobId: string; jobNo: string; customerRef: string; bookingNo: string; hblNo: string; mblNo: string; pol: string; pod: string; fpod: string; vesselVoyage: string;
  /** "Sailed 12-Dec-2026" when it really sailed, else the planned date */
  etd: string; eta: string; boxCount: number; containers: string; status: string; statusLabel: string;
  sailed: boolean; arrived: boolean; isImport: boolean;
  pending: DsrPending[]; pendingText: string; freeDaysLeft: number | null; freeText: string; doStatus: string;
  /** staff only (never in the portal's file) */
  accruedINR: number | null;
  openInvoiceINR: number | null; lastUpdate: string; urgent: 0 | 1 | 2;
}
export interface DsrInput extends DsrState {
  /** the customer portal: facts made on the server; the lists here do not hold everything, so nothing is worked out from them */
  facts?: Record<string, DsrFacts>;
  /** true = leave the staff-only amounts out */
  forCustomer?: boolean;
}

/** The rows of every live job of one party: action needed first, then by sailing / arrival date. */
export function buildDsrRows(party: { id: string; name?: string }, st: DsrInput, now: Date): DsrRow[] {
  const jobs = (st.shipments || []).filter(j => j && !j.deleted_at && jobBelongsToParty(j, party.id) && !['cancelled', 'draft'].includes(s(j.status).toLowerCase()));
  if (!jobs.length) return [];
  const factsOf = st.facts ? null : dsrFactsReader(st, now);
  const invoices = partyInvoices((st.invoices || []) as Rec[], { id: party.id, name: party.name || '' }).filter(i => !i.billToPartyId || invoiceBelongsToParty(i, party.id));
  const partyKey = looseNameKey(party.name || '');
  const ctx = trackingContext(st, now);
  const rows: DsrRow[] = [];
  for (const j of jobs) {
    const t = buildJobTracking(j, ctx);
    if (t.status === 'delivered' || t.status === 'cancelled') continue;
    const f = factsOf ? factsOf(j, t) : st.facts![s(j.id)] ? { ...st.facts![s(j.id)], accruedINR: 0, hasRate: false } : null;
    const route = resolveJobRoute(j);
    const all = jobHbls(j, st.hbls);
    // a shared (LCL) job holds other customers' HBLs: with several, only those that name this party
    const mine = all.filter(h => [h.shipperName, h.consigneeText, h.notifyPartyText].some(n => partyKey && ` ${looseNameKey(n)} `.includes(` ${partyKey} `)));
    const hbls = all.length <= 1 ? all : mine.length ? mine : all.filter(h => s(h.hblNumber).toUpperCase() === s(j.hblNo).toUpperCase());
    const mbl = s(j.mblNo) || s(hbls.find(h => s(h.mblNumber))?.mblNumber) || s((st.mbls || []).find((m: Rec) => !m.deleted_at && s(m.shipmentId) === s(j.id))?.mblNumber);
    const sailedOn = t.milestones.find(m => m.key === 'sailed');
    const isImport = isImportJob(j);
    const dos = jobDos(j, st);
    const open = invoices.length ? billableInvoicesOfJob(j, invoices).reduce((n, i) => n + Math.max(0, Number(i.balanceDue) || 0), 0) : 0;
    const boxes = ((j.containers || []) as Rec[]).map(c => s(c.containerNumber)).filter(Boolean);
    const updates = [...((j.events || []) as Rec[]).filter(e => !isInternalTimelineEvent(e)).map(e => at(e.timestamp || e.date)), ...t.milestones.filter(m => m.state === 'done').map(m => at(m.date))].filter(n => !isNaN(n) && n <= now.getTime());
    const pending = f?.pending || [];
    const left = f ? f.freeDaysLeft : null;
    rows.push({
      jobId: s(j.id), jobNo: jobNumberOf(j), customerRef: s(j.shipperInvoiceNo) || s(j.customerRef) || s(j.referenceNo) || DASH, bookingNo: s(j.bookingNo) || DASH, hblNo: hbls.map(h => s(h.hblNumber)).filter(Boolean).join(', ') || s(j.hblNo) || DASH, mblNo: mbl || DASH,
      pol: s(route.polName) || s(j.polName) || DASH, pod: s(route.podName) || s(j.podName) || DASH, fpod: s((route as Rec).fpodName) || s(j.fpodName) || DASH,
      vesselVoyage: [s(j.vesselName), s(j.voyageNumber)].filter(Boolean).join(' ') || DASH,
      etd: t.sailed && sailedOn?.date ? `Sailed ${sailedOn.date}` : dmy(j.etd) || DASH, eta: t.arrived && t.arrivalDate ? `Arrived ${t.arrivalDate}` : dmy(j.eta) || DASH,
      boxCount: (j.containers || []).length, containers: boxes.join(', ') || DASH, status: t.status, statusLabel: t.statusLabel, sailed: t.sailed, arrived: t.arrived, isImport,
      pending, pendingText: f ? pending.map(p => p.text).join('; ') || 'Nothing' : DASH, freeDaysLeft: left, freeText: f ? f.freeText || DASH : DASH,
      doStatus: isImport ? (dos.length ? s(dos[0].status) || 'Issued' : t.arrived ? 'Not issued' : DASH) : DASH,
      accruedINR: !st.forCustomer && f && f.hasRate && left !== null ? f.accruedINR : null, openInvoiceINR: open > 0 ? Math.round(open * 100) / 100 : 0,
      lastUpdate: updates.length ? formatDateStandard(new Date(Math.max(...updates))) : DASH,
      urgent: pending.some(p => p.late || (p.cutoffAt !== null && p.cutoffAt - now.getTime() <= 24 * 3_600_000)) || (left !== null && left <= 0) ? 0 : pending.length || (left !== null && left <= 3) ? 1 : 2,
    });
  }
  const key = (r: DsrRow) => { const j = jobs.find(x => s(x.id) === r.jobId)!; const d = at(r.sailed ? j.eta : j.etd); return isNaN(d) ? Infinity : d; };
  const dates = new Map(rows.map(r => [r.jobId, key(r)]));
  return rows.sort((a, b) => a.urgent - b.urgent || dates.get(a.jobId)! - dates.get(b.jobId)! || a.jobNo.localeCompare(b.jobNo));
}

/** Every party with at least one live job, with its rows. */
export function dsrCustomers(parties: Rec[], st: DsrInput, now: Date): Array<{ party: Rec; jobs: number }> {
  const count = new Map<string, number>(); const ctx = trackingContext(st, now);
  for (const j of st.shipments || []) {
    if (!j || j.deleted_at || ['cancelled', 'draft'].includes(s(j.status).toLowerCase())) continue;
    const status = buildJobTracking(j, ctx).status; if (status === 'delivered' || status === 'cancelled') continue;
    for (const p of new Set([j.shipperId, j.consigneeId, j.notifyPartyId, j.billToPartyId].map(s).filter(Boolean))) count.set(p, (count.get(p) || 0) + 1);
  }
  return parties.filter(p => !p.deleted_at && !p.isSelf && count.has(s(p.id))).map(p => ({ party: p, jobs: count.get(s(p.id))! })).sort((a, b) => s(a.party.name).localeCompare(s(b.party.name)));
}

// ─── the Excel file ──────────────────────────────────────────────────────────────────────────────

const COLUMNS: Array<{ head: string; width: number; staff?: boolean; get: (r: DsrRow) => string | number }> = [
  { head: 'Job no', width: 18, get: r => r.jobNo }, { head: 'Your ref', width: 18, get: r => r.customerRef }, { head: 'Booking no', width: 18, get: r => r.bookingNo }, { head: 'HBL no', width: 20, get: r => r.hblNo }, { head: 'MBL no', width: 20, get: r => r.mblNo },
  { head: 'POL', width: 18, get: r => r.pol }, { head: 'POD', width: 18, get: r => r.pod }, { head: 'Final destination', width: 18, get: r => r.fpod }, { head: 'Vessel / voyage', width: 24, get: r => r.vesselVoyage }, { head: 'ETD / sailed', width: 20, get: r => r.etd }, { head: 'ETA / arrived', width: 20, get: r => r.eta },
  { head: 'Containers', width: 11, get: r => r.boxCount }, { head: 'Container numbers', width: 28, get: r => r.containers }, { head: 'Status', width: 18, get: r => r.statusLabel }, { head: 'Pending', width: 46, get: r => r.pendingText }, { head: 'Free time', width: 26, get: r => r.freeText },
  { head: 'D&D so far (INR)', width: 16, staff: true, get: r => (r.accruedINR === null ? DASH : r.accruedINR) }, { head: 'Delivery order', width: 16, get: r => r.doStatus }, { head: 'Open invoices (INR)', width: 18, get: r => (r.openInvoiceINR === null ? DASH : r.openInvoiceINR) }, { head: 'Last update', width: 14, get: r => r.lastUpdate },
];
export const DSR_HEADER_ROW = 4;
export function buildDsrWorkbook(rows: DsrRow[], firm: { name: string }, party: { name: string }, now: Date, opts: { forCustomer?: boolean } = {}): Uint8Array {
  const cols = COLUMNS.filter(c => !(opts.forCustomer && c.staff));
  const cells: XlsxCell[] = [{ row: 1, col: 1, value: firm.name || DASH, style: 'title' }, { row: 2, col: 1, value: `DSR ${party.name} ${formatDateStandard(istDayOf(now))}`, style: 'bold' }, { row: 3, col: 1, value: `${rows.length} live shipment${rows.length === 1 ? '' : 's'}. Dates are DD-MMM-YYYY, times are India time.` }];
  cols.forEach((c, i) => cells.push({ row: DSR_HEADER_ROW, col: i + 1, value: c.head, style: 'header' }));
  rows.forEach((r, n) => cols.forEach((c, i) => cells.push({ row: DSR_HEADER_ROW + 1 + n, col: i + 1, value: c.get(r), style: 'wrap' })));
  const chars = (r: DsrRow) => Math.max(r.pendingText.length / 44, r.containers.length / 26, r.hblNo.length / 18, 1);
  return buildXlsxBytes({ sheetName: 'DSR', cells, merges: ['A1:H1', 'A2:H2', 'A3:H3'], colWidths: Object.fromEntries(cols.map((c, i) => [i + 1, c.width])), freezeRow: DSR_HEADER_ROW,
    rowHeights: Object.fromEntries(rows.map((r, n) => [DSR_HEADER_ROW + 1 + n, Math.min(120, Math.ceil(chars(r)) * 14.5 + 6)])) });
}
export const dsrFileName = (partyName: string, now: Date): string => `DSR_${s(partyName).replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'Customer'}_${getSystemDateISO(now)}.xlsx`;

// ─── the messages ────────────────────────────────────────────────────────────────────────────────

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** "3 jobs: 1 sailed, 1 SI pending (cut-off today 17:00), 1 arrived" */
export function dsrShortText(rows: DsrRow[], now: Date): string {
  const today = getSystemDateISO(now); const parts: string[] = [];
  const sailed = rows.filter(r => r.sailed && !r.arrived).length; if (sailed) parts.push(`${sailed} sailed`);
  const byKey = new Map<string, { label: string; n: number; at: number | null; late: boolean }>();
  for (const r of rows) for (const p of r.pending) { const e = byKey.get(p.key) || { label: p.label, n: 0, at: null, late: false }; e.n++; e.late ||= p.late; if (p.cutoffAt !== null && (e.at === null || p.cutoffAt < e.at)) e.at = p.cutoffAt; byKey.set(p.key, e); }
  for (const e of byKey.values()) parts.push(`${e.n} ${e.label} pending${e.at === null ? '' : e.late ? ' (cut-off passed)' : ` (cut-off ${when(e.at, today)})`}`);
  const arrived = rows.filter(r => r.arrived).length; if (arrived) parts.push(`${arrived} arrived`);
  const free = rows.filter(r => r.freeDaysLeft !== null && r.freeDaysLeft <= 3).length; if (free) parts.push(`${free} with free time ending or over`);
  const rest = rows.filter(r => !r.sailed && !r.arrived && !r.pending.length).length; if (rest) parts.push(`${rest} on schedule`);
  return `${plural(rows.length, 'job')}: ${parts.join(', ') || 'all on schedule'}`;
}
function when(ms: number, today: string): string {
  const ist = new Date(ms + 330 * 60_000).toISOString(); const day = ist.slice(0, 10); const time = ist.slice(11, 16);
  const next = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  return `${day === today ? 'today' : day === next ? 'tomorrow' : formatDateStandard(day)} ${time}`;
}
/** The email's key points: what needs the customer, what sailed, what arrived. */
export function dsrEmailPoints(rows: DsrRow[]): string[] {
  const line = (r: DsrRow) => `${r.jobNo}${r.customerRef !== DASH && r.customerRef !== r.jobNo ? ` (your ref ${r.customerRef})` : ''}`;
  const block = (title: string, list: string[]) => (list.length ? [title, ...list.slice(0, 12).map(x => `- ${x}`), ...(list.length > 12 ? [`- and ${list.length - 12} more in the Excel`] : []), ''] : []);
  const out = [
    ...block('Pending:', rows.filter(r => r.pending.length).map(r => `${line(r)}: ${r.pendingText}`)),
    ...block('Free time:', rows.filter(r => r.freeDaysLeft !== null && r.freeDaysLeft <= 3).map(r => `${line(r)}: ${r.freeText}`)),
    ...block('Sailed:', rows.filter(r => r.sailed && !r.arrived).map(r => `${line(r)}: ${r.vesselVoyage}, ${r.etd.toLowerCase().replace('sailed', 'sailed on')}, ETA ${r.eta}`)),
    ...block('Arrived:', rows.filter(r => r.arrived).map(r => `${line(r)}: ${r.pod}, ${r.eta.toLowerCase().replace('arrived', 'arrived on')}`)),
  ];
  while (out[out.length - 1] === '') out.pop();
  return out.length ? out.map(x => x.replace(/on (\d{2})-([a-z])([a-z]{2})-/, (_m, d, a, b) => `on ${d}-${a.toUpperCase()}${b}-`)) : [`${plural(rows.length, 'shipment')}, all on schedule.`];
}

export interface DsrPack {
  party: Rec; rows: DsrRow[]; fileName: string; to: string; phone: string; subject: string; emailBody: string; mailLink: string; waText: string; waLink: string;
}
/** One customer's report, ready: rows, file name, e-mail and WhatsApp text. The app sends nothing. */
export function buildDsrPack(party: Rec, st: DsrInput, now: Date, firm: { name: string; signature?: string }): DsrPack {
  const rows = buildDsrRows({ id: s(party.id), name: s(party.name) }, st, now);
  const to = dsrEmailList(party.dsrEmails).join(',') || s(party.email);
  const mail = buildEmailDraft('dsr', { partyName: s(party.name), toEmail: to, contactName: s(party.primaryContactName), docNumber: formatDateStandard(istDayOf(now)), details: dsrEmailPoints(rows), fromName: firm.name, signature: firm.signature || '' } as any);
  const phone = s(party.whatsapp || party.whatsappNumber || party.phone);
  const waText = `Daily status ${formatDateStandard(istDayOf(now))} for ${s(party.name)}. ${dsrShortText(rows, now)}.${to ? ' Excel sent by email.' : ''}\n${firm.name}`;
  return { party, rows, fileName: dsrFileName(s(party.name), now), to, phone, subject: mail.subject, emailBody: mail.body, mailLink: to ? mailtoLink({ to, subject: mail.subject, body: mail.body }) : '', waText, waLink: waMeLink(phone, waText) };
}
