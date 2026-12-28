/**
 * Round 11c (C4, C5): the Delivery Order form and print.
 *
 * Pure rules, so they are tested without a browser:
 *   - no demo value (LANDOMUN3632026, EUPHORIA, SOHAR, 12-12-2026, UNIQUE SPEDITORER, MUNDRA CFS, ALUMINIUM SCRAP,
 *     HS 76020010 ...) ever reaches a company other than the demo company
 *   - container type, weights, ports, vessel and consignee come from the job
 *   - an empty DO cannot be issued, and a DO is issued only when the release gates pass (or a waiver is logged)
 *   - CFS and empty-return depots come from the company's own list (Party Master, type CFS Operator)
 */

import { parseManifestDate, toIsoDay } from './manifestDocs';
import { realArrivalDate } from './trackingMilestones';

export interface DoContainerRow {
  containerNumber: string;
  sealNumber: string;
  sizeType: string;
  doValidTill: string;
  selectedForDO?: boolean;
}

/** Container types offered in the form. */
export const DO_SIZE_TYPES = ['20GP', '40GP', '40HC', '45HC', '20RF', '40RF', '20OT', '40OT', '20FR', '40FR'] as const;

/** "40'HC" / "40 HC" / "40hc" -> "40HC". Unknown types are kept (upper case, quotes and spaces removed). */
export function normaliseSizeType(raw?: string | null): string {
  const t = String(raw ?? '').toUpperCase().replace(/['’`\s]/g, '').replace(/^(\d\d)(DC|DV|ST|STD)$/, '$1GP');
  if (!t) return '';
  if (/^(20|40|45)(GP|HC|RF|OT|FR|HQ)$/.test(t)) return t.replace(/HQ$/, 'HC');
  if (/^(20|40|45)$/.test(t)) return `${t}GP`;
  return t;
}

const sizeText = (t: string): string => {
  const m = /^(20|40|45)([A-Z]{2})$/.exec(t);
  if (!m) return t;
  return m[2] === 'GP' ? `${m[1]}'` : `${m[1]}'${m[2]}`;
};

/** "01X40'HC" / "01X20', 02X40'HC" from the rows in the table, '' when there are none. */
export function containerSummary(rows: Array<{ sizeType?: string; containerNumber?: string }>): string {
  const counts = new Map<string, number>();
  for (const r of rows || []) {
    const t = normaliseSizeType(r.sizeType);
    if (!t && !String(r.containerNumber || '').trim()) continue;
    const key = t || 'CONTAINER';
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return Array.from(counts.entries()).map(([t, n]) => `${String(n).padStart(2, '0')}X${sizeText(t)}`).join(', ');
}

/** 25730 -> "25.730 MT". Empty when there is no weight (never a sample figure). */
export function formatWeightMt(kg: unknown): string {
  const n = Number(kg);
  if (!Number.isFinite(n) || n <= 0) return '';
  return `${(n / 1000).toFixed(3)} MT`;
}

/**
 * B3: the net weight a DO prints. "21.560 MT" typed or copied from the job is printed only when it is not exactly 98% / 92% of the
 * gross (a figure an older booking form worked out itself). Blank when nothing real was entered.
 */
export function printableNetWt(grossText: unknown, netText: unknown): string {
  const kg = (t: unknown): number => {
    const raw = String(t ?? '').trim();
    const n = parseFloat(raw.replace(/,/g, '').replace(/[^0-9.]/g, ''));
    if (!Number.isFinite(n) || n <= 0) return 0;
    return /kg/i.test(raw) ? n : n * 1000;
  };
  const g = kg(grossText);
  const n = kg(netText);
  if (n <= 0) return '';
  if (g > 0 && (Math.abs(n - Math.round(g * 0.98)) < 1 || Math.abs(n - Math.round(g * 0.92)) < 1)) return '';
  return String(netText).trim();
}

/** "Deliver to" line: the party typed, always followed by "or bearer <consignee>". Never a made-up forwarder. */
export function deliverToLine(raw: string | null | undefined, consignee: string | null | undefined): string {
  const party = String(raw || '').trim();
  const cons = String(consignee || '').trim();
  if (!party) return cons;
  if (!cons || /or bearer/i.test(party) || party.toUpperCase() === cons.toUpperCase()) return party;
  return `${party} or bearer ${cons}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Issue readiness (C5)
// ─────────────────────────────────────────────────────────────────────────────

export interface DoIssueInput {
  jobSelected: boolean;
  blNumber: string;
  vesselVoyage: string;
  consigneeName: string;
  dischargePort: string;
  containers: DoContainerRow[];
  /** today in India (YYYY-MM-DD): a DO cannot be issued with a valid-till that has passed */
  todayIso?: string;
  hblGateCleared: boolean;
  paymentGateCleared: boolean;
}

export interface DoIssueReadiness {
  canIssue: boolean;
  /** What is still missing, in the order a person would fill it. */
  missing: string[];
  /** The part that is only about the form (not the gates). */
  formComplete: boolean;
}

/** Fix 14 T3: '' when the date is readable and not over. A DO went out on 28-Dec with "valid till 25-Dec". */
export function doValidTillProblem(row: { containerNumber?: string; doValidTill?: string }, todayIso: string): string {
  const typed = String(row.doValidTill || '').trim();
  if (!typed) return '';
  const day = parseManifestDate(typed);
  const iso = day ? toIsoDay(day) : '';
  if (!iso) return `a valid-till date like 31-12-2026 for ${row.containerNumber || 'the container'}`;
  return iso < todayIso ? `a valid-till date from today on for ${row.containerNumber || 'the container'} (${typed} has passed)` : '';
}

export function doIssueReadiness(i: DoIssueInput): DoIssueReadiness {
  const missing: string[] = [];
  if (!i.jobSelected) missing.push('Select the import job');
  if (!String(i.blNumber || '').trim()) missing.push('B/L number');
  if (!String(i.vesselVoyage || '').replace(/[\s/']/g, '')) missing.push('Vessel / voyage');
  if (!String(i.dischargePort || '').trim()) missing.push('Discharge port');
  if (!String(i.consigneeName || '').trim()) missing.push('Consignee');
  const rows = (i.containers || []).filter(c => String(c.containerNumber || '').trim());
  if (rows.length === 0) missing.push('At least one container number');
  else if (rows.some(c => !String(c.doValidTill || '').trim())) missing.push('DO valid-till date for every container');
  else if (i.todayIso) {
    const problem = rows.map(c => doValidTillProblem(c, i.todayIso!)).find(Boolean);
    if (problem) missing.push(problem);
  }
  const formComplete = missing.length === 0;
  if (!i.hblGateCleared) missing.push('Gate 1: HBL surrendered or telex released (or a Finance / Super Admin waiver)');
  if (!i.paymentGateCleared) missing.push('Gate 2: job invoices paid (or a Finance / Super Admin waiver)');
  return { canIssue: missing.length === 0, missing, formComplete };
}

// ─────────────────────────────────────────────────────────────────────────────
// CFS and depots from the company's own list (C4)
// ─────────────────────────────────────────────────────────────────────────────

export interface DepotOption {
  name: string;
  address: string;
  contact: string;
  email: string;
}

interface PartyLike {
  name?: string;
  type?: string;
  address?: string;
  city?: string;
  pincode?: string;
  phone?: string;
  email?: string;
  deleted_at?: string | null;
  mergedIntoPartyId?: string;
}

/** The company's own CFS operators (Party Master). The demo company also keeps its sample Mundra list. */
export function companyDepots(parties: PartyLike[], sample: DepotOption[] = []): DepotOption[] {
  const own: DepotOption[] = (parties || [])
    .filter(p => p.type === 'CFS Operator' && !p.deleted_at && !p.mergedIntoPartyId && String(p.name || '').trim())
    .map(p => ({
      name: String(p.name).trim().toUpperCase(),
      address: [p.address, p.city, p.pincode].map(x => String(x || '').trim()).filter(Boolean).join(', '),
      contact: String(p.phone || '').trim(),
      email: String(p.email || '').trim(),
    }));
  const names = new Set(own.map(o => o.name));
  return [...own, ...sample.filter(s => !names.has(s.name.toUpperCase()))];
}

// ─────────────────────────────────────────────────────────────────────────────
// Print view (C5): what the PDF shows. Blank when a value is not known - there is no sample text in a print.
// ─────────────────────────────────────────────────────────────────────────────

export interface DoPrintView {
  deliverTo: string;
  cfsLine1: string;
  cfsLine2: string;
  containers: DoContainerRow[];
  validTill: string;
  hsCode: string;
  packages: string;
  grossWt: string;
  netWt: string;
  consigneeName: string;
  consigneeAddress: string;
  notifyParty: string;
  destuffing: string;
  depot: { name: string; address: string; contact: string; email: string };
  depositText: string;
}

const inr = (n: number) => `₹ ${Math.round(n).toLocaleString('en-IN')}`;

export function buildDoPrintView(data: any): DoPrintView {
  const d = data || {};
  const consigneeName = String(d.consigneeName || '').trim();
  // R10: the typed CFS name and address print as entered; a blank part is simply left out (never "THE MANAGER, , MUNDRA")
  const cfsParts = String(d.cfsName || '').split(',').map((s: string) => s.trim()).filter(Boolean);
  const cfsAddress = String(d.cfsAddress || '').trim();
  const containers: DoContainerRow[] = (Array.isArray(d.containers) ? d.containers : []).filter((c: any) => String(c?.containerNumber || '').trim() || String(c?.sealNumber || '').trim());
  const validTill = String(d.validTillDate || '').trim() || String(containers[0]?.doValidTill || '').trim();
  const deposit = Number(d.securityDepositINR) || 0;
  return {
    deliverTo: deliverToLine(d.deliverToParty, consigneeName),
    cfsLine1: cfsParts[0] || '',
    cfsLine2: [cfsParts.slice(1).join(', '), cfsAddress].filter(Boolean).join(', ') || (cfsParts.length > 0 ? String(d.dischargePort || '').trim() : ''),
    containers,
    validTill,
    hsCode: String(d.hsCode || '').trim(),
    packages: String(d.packageCount || '').trim(),
    grossWt: String(d.totalGrossWt || '').trim(),
    netWt: printableNetWt(d.totalGrossWt, d.totalNetWt),
    consigneeName,
    consigneeAddress: String(d.consigneeAddress || '').trim(),
    notifyParty: String(d.notifyParty || '').trim() || 'SAME AS CONSIGNEE',
    destuffing: String(d.destuffingType || '').trim(),
    depot: {
      name: String(d.emptyReturnDepot || '').trim(),
      address: String(d.emptyReturnAddress || '').trim(),
      contact: String(d.emptyReturnContact || '').trim(),
      email: String(d.emptyReturnEmail || '').trim(),
    },
    depositText: deposit > 0 ? inr(deposit) : '',
  };
}

/**
 * Fix 9 E5: the MBL number printed on the DO: the DO's own MBL, else the MBL that carries its HBL, else the job's MBL;
 * '—' when none was entered.
 */
export function doMblNumber(
  data: { mblNumber?: string; blNumber?: string; shipmentId?: string },
  shipments: Array<{ id: string; mblNo?: string }> = [],
  mbls: Array<{ mblNumber?: string; linkedHbls?: string[]; status?: string }> = []
): string {
  const own = String(data?.mblNumber || '').trim();
  if (own) return own;
  const hbl = String(data?.blNumber || '').trim().toUpperCase();
  const viaMbl = hbl ? mbls.find(m => m.status !== 'Cancelled' && (m.linkedHbls || []).some(h => String(h || '').trim().toUpperCase() === hbl)) : undefined;
  if (viaMbl?.mblNumber) return String(viaMbl.mblNumber).trim();
  const job = shipments.find(s => s.id === data?.shipmentId);
  return String(job?.mblNo || '').trim() || '—';
}

/** Fix 9 E7: true when a DO is marked Delivered while its job has no real arrival / discharge date (warning only). */
export function doDeliveredBeforeArrival(
  doRec: { shipmentId?: string } | undefined,
  shipments: Array<Record<string, any>>,
  managedContainers: Array<Record<string, any>> = []
): boolean {
  if (!doRec?.shipmentId) return false;
  const job = shipments.find(s => s.id === doRec.shipmentId);
  if (!job) return false;
  const boxes = managedContainers.filter(c => c.shipmentId === job.id);
  return !realArrivalDate(job, boxes, { boxFirst: (job.containers || []).length > 1 });
}
