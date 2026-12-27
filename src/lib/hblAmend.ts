/**
 * Fix 9 C14 (X4): HBL amendment and cancellation. Pure rules (tested); AppContext and the HBL screen call these.
 *
 *  - "Amend HBL" works on an HBL issued final. A reason is required; each amendment saves a revision (number, who, when,
 *    reason, field-by-field old -> new). The original issue is Rev 1, the first amendment Rev 2.
 *  - After the original is surrendered / telex released (or switched) amendment is blocked, unless a Super Admin gives
 *    a reason (written to the audit log).
 *  - "Cancel HBL" needs a reason and is blocked while a Delivery Order or an issued invoice is linked (named in the
 *    message). A cancelled HBL keeps its record, shows CANCELLED, and drops out of open counts, MBL reconciliation and
 *    the EGM line pickers.
 */
import type { HBL } from '../types';
import { can } from '../utils/rbac';

type Rec = Record<string, any>;

export interface HblRevision {
  rev: number;
  at: string;
  by: string;
  reason: string;
  changes: Array<{ field: string; from: string; to: string }>;
  /** amended after surrender / telex release by a Super Admin */
  afterRelease?: boolean;
}

/** The fields the Amend form edits, with their labels (the B/L's own text). */
export const HBL_AMEND_FIELDS: Array<{ key: keyof HBL; label: string; multiline?: boolean; numeric?: boolean }> = [
  { key: 'shipperName', label: 'Shipper' },
  { key: 'shipperAddress', label: 'Shipper address', multiline: true },
  { key: 'consigneeText', label: 'Consignee', multiline: true },
  { key: 'notifyPartyText', label: 'Notify party', multiline: true },
  { key: 'preCarriageBy', label: 'Pre-carriage by' },
  { key: 'placeOfReceipt', label: 'Place of receipt' },
  { key: 'oceanVessel', label: 'Ocean vessel' },
  { key: 'voyageNo', label: 'Voyage' },
  { key: 'portOfLoading', label: 'Port of loading' },
  { key: 'portOfDischarge', label: 'Port of discharge' },
  { key: 'placeOfDelivery', label: 'Place of delivery' },
  { key: 'marksAndNumbers', label: 'Marks and numbers', multiline: true },
  { key: 'containerAndSeals', label: 'Containers and seals', multiline: true },
  { key: 'packageCountAndType', label: 'Packages' },
  { key: 'cargoDescription', label: 'Description of goods', multiline: true },
  { key: 'grossWeightKg', label: 'Gross weight (kg)', numeric: true },
  { key: 'measurementCbm', label: 'Measurement (CBM)', numeric: true },
  { key: 'freightTerm', label: 'Freight term' },
  { key: 'freightPayableAt', label: 'Freight payable at' },
  { key: 'numberOfOriginals', label: 'Number of originals', numeric: true },
  { key: 'placeOfIssue', label: 'Place of issue' },
];

const RELEASED = ['Surrendered', 'Telex Released', 'Switched'];

export interface HblAmendRule {
  allowed: boolean;
  /** only a Super Admin with a reason may go on */
  needsSuperAdminOverride: boolean;
  blockReason: string;
}

/** Can this HBL be amended? Only after it is issued final; after surrender / telex only by a Super Admin with a reason. */
export function hblAmendRule(h: Pick<HBL, 'status'>, role?: string): HblAmendRule {
  const st = String(h.status || 'Draft');
  if (st === 'Draft') return { allowed: false, needsSuperAdminOverride: false, blockReason: 'This HBL is still a draft. Change the draft and issue it; amendment is for an issued HBL.' };
  if (st === 'Cancelled') return { allowed: false, needsSuperAdminOverride: false, blockReason: 'This HBL is cancelled.' };
  if (RELEASED.includes(st)) {
    // Fix 11 G2: through can() (Super Admin by default) instead of a role-name check
    return can(role, 'hbl.amendReleased')
      ? { allowed: true, needsSuperAdminOverride: true, blockReason: '' }
      : { allowed: false, needsSuperAdminOverride: true, blockReason: `The original is ${st.toLowerCase()}. Only a Super Admin can amend it now, with a reason.` };
  }
  return { allowed: true, needsSuperAdminOverride: false, blockReason: '' };
}

const show = (v: unknown) => (v === undefined || v === null ? '' : String(v).trim());

/** Field-by-field old -> new (only fields that really changed). */
export function hblChanges(before: Partial<HBL>, after: Partial<HBL>): HblRevision['changes'] {
  const out: HblRevision['changes'] = [];
  for (const f of HBL_AMEND_FIELDS) {
    if (!(f.key in after)) continue;
    const a = show((before as Rec)[f.key]);
    const b = show((after as Rec)[f.key]);
    if (a !== b) out.push({ field: f.label, from: a || '—', to: b || '—' });
  }
  // Fix 13 B2: corrections that come from the Document check and have no box of their own on the form
  const boxes = (h: Rec) => (Array.isArray(h.containers) ? h.containers as Rec[] : []).map(c => [show(c.containerNumber), show(c.containerType), c.sealNumber ? `seal ${show(c.sealNumber)}` : '', c.grossWeightKg ? `${show(c.grossWeightKg)} kg` : ''].filter(Boolean).join(' '));
  const lists: Array<[string, (h: Rec) => string[]]> = [['containers', boxes], ['hsCodes', h => (Array.isArray(h.hsCodes) ? h.hsCodes.map(show) : [])], ['netWeightKg', h => (show(h.netWeightKg) ? [show(h.netWeightKg)] : [])]];
  for (const [key, read] of lists) {
    if (!(key in after)) continue;
    const [a, b] = [read(before as Rec), read(after as Rec)];
    const from = a.filter(x => !b.includes(x)).join('; '); const to = b.filter(x => !a.includes(x)).join('; ');
    if (from || to) out.push({ field: key === 'containers' ? 'Container details' : key === 'hsCodes' ? 'HS code' : 'Net weight (kg)', from: from || '—', to: to || '—' });
  }
  return out;
}

/** The current revision number: 1 for an HBL never amended. */
export const currentRev = (h: Pick<HBL, 'revisions'> | Rec): number => {
  const list = Array.isArray((h as Rec).revisions) ? (h as Rec).revisions as HblRevision[] : [];
  return list.length > 0 ? Math.max(...list.map(r => Number(r.rev) || 1)) : 1;
};

/** The next revision to save. */
export function nextRevision(h: Rec, changes: HblRevision['changes'], reason: string, by: string, at: string, afterRelease = false): HblRevision {
  return { rev: currentRev(h) + 1, at, by, reason: reason.trim(), changes, ...(afterRelease ? { afterRelease: true } : {}) };
}

/** "Rev 2, amended 23-Dec-2026" (empty for an HBL never amended). */
export function revisionLabel(h: Rec, fmt: (iso: string) => string): string {
  const list = Array.isArray(h.revisions) ? (h.revisions as HblRevision[]) : [];
  if (list.length === 0) return '';
  const last = list[list.length - 1];
  return `Rev ${last.rev}, amended ${fmt(last.at)}`;
}

/** The print mark: "AMENDED - Rev 2 · 23-Dec-2026" (empty when never amended). */
export function amendedPrintMark(h: Rec, fmt: (iso: string) => string): string {
  const list = Array.isArray(h.revisions) ? (h.revisions as HblRevision[]) : [];
  if (list.length === 0) return '';
  const last = list[list.length - 1];
  return `AMENDED - Rev ${last.rev} · ${fmt(last.at)}`;
}

const up = (s: unknown) => String(s ?? '').trim().toUpperCase();

/** What blocks cancelling this HBL: a live Delivery Order on it, or an issued invoice on its job / HBL. */
export function hblCancelBlockers(h: Pick<HBL, 'id' | 'hblNumber' | 'shipmentId'>, ctx: { deliveryOrders?: Rec[]; invoices?: Rec[] }): string[] {
  const out: string[] = [];
  const no = up(h.hblNumber);
  const dos = (ctx.deliveryOrders || []).filter(d => d && d.status !== 'Cancelled' && (up(d.blNumber) === no || up(d.hblNumber) === no || (d.hblId && d.hblId === h.id)));
  if (dos.length > 0) out.push(`Delivery Order ${dos.map(d => d.doNumber).join(', ')} is issued on this HBL. Cancel the DO first.`);
  const invs = (ctx.invoices || []).filter(i => i && i.status !== 'Cancelled' && i.status !== 'Draft' && i.invoiceType !== 'Credit Note'
    && ((i.hblId && i.hblId === h.id) || (no && (up(i.hblNumber) === no || up(i.hblNo) === no)) || (h.shipmentId && i.shipmentId === h.shipmentId)));
  if (invs.length > 0) out.push(`Invoice ${invs.map(i => i.invoiceNumber).join(', ')} is issued for this HBL's job. Cancel it or issue a credit note first.`);
  return out;
}

/** Cancelled HBLs are out of open counts, MBL reconciliation and the EGM pickers. */
export const isLiveHbl = (h: Pick<HBL, 'status'> | null | undefined) => !!h && h.status !== 'Cancelled';
