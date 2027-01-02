/**
 * Company isolation helpers (round 8c).
 *
 * A company other than the demo company (INMUN1) must never see the built-in demo records. Fresh workspaces start
 * empty (see `seed()` in AppContext). This helper also cleans a saved workspace snapshot that was polluted earlier
 * (demo records written into a new company's row by the old bug): any record whose id belongs to the built-in demo
 * data is dropped when that company's snapshot is loaded. Nothing is deleted in the database by this.
 */
import { MOCK_SHIPMENTS, MOCK_HBLS, MOCK_MBLS, MOCK_INVOICES, MOCK_PARTIES, MOCK_DOCUMENTS, MOCK_COMMUNICATIONS, MOCK_AUDIT_LOGS } from '../data/mockData';
import { MOCK_VGM_DECLARATIONS, MOCK_VENDOR_BILLS } from '../data/phase2MockData';
import { PHASE3_SAILING_HBLS, MOCK_SAILINGS, MOCK_ARRIVAL_NOTICES } from '../data/phase3MockData';
import {
  MOCK_IGM_RECORDS, MOCK_SHIPPING_INSTRUCTIONS, MOCK_SALES_QUOTATIONS, MOCK_CHA_JOBS, MOCK_DG_SHIPMENTS, MOCK_APPROVAL_REQUESTS,
} from '../data/v4DemoData';
import { MOCK_MANAGED_CONTAINERS } from '../data/container-control';
import { MOCK_DELIVERY_ORDERS, MOCK_SRRS } from '../data/ebmsData';
// Fix 11 B11: every other collection that has built-in samples
import { MOCK_CARRIER_RATES, MOCK_AGENT_TRANSACTIONS, MOCK_QUOTATIONS } from '../data/mockData';
import { EXTRA_PARTIES_B8 } from '../data/phase2MockData';
import { MOCK_EGM_FILINGS, MOCK_TRUCKING_TRIPS } from '../data/v4DemoData';
import { INITIAL_EGM_FILINGS } from '../egm-filing/data/mockEgmData';
import { MOCK_CONTAINER_CONTROL_INVOICES } from '../data/container-control/billingData';
import { seedLclBoxes } from './lclBoxes';

type Row = { id?: string; [k: string]: any };

/**
 * Fix 11 B11: a record is a demo record only when its id AND one identifying field (its number, box, name...) equal
 * the built-in sample's. Real records made by older versions of the app can share a demo id (e.g. a company's own
 * first VGM was "VGM-2026-001"), so the id alone would hide real data.
 */
const FINGERPRINT_FIELDS = [
  'hblNumber', 'invoiceNumber', 'mblNumber', 'vgmNumber', 'siNumber', 'igmNumber', 'doNumber', 'quoteNumber',
  'tripNumber', 'billNumber', 'srrNumber', 'containerNumber', 'vesselName', 'name', 'consigneeName', 'shipperName',
  'subject', 'action', 'description', 'title', 'fileName', 'unNumber', 'carrierName', 'reference',
];
export function demoFingerprint(r: Row | null | undefined): string {
  if (!r) return '';
  for (const f of FINGERPRINT_FIELDS) {
    const v = r[f];
    if (v !== undefined && v !== null && String(v).trim()) return `${f}=${String(v).trim().toUpperCase()}`;
  }
  return '';
}

type DemoIndex = Map<string, string>; // id -> fingerprint ('' = id alone identifies it)

function ids(list: Row[] | undefined): DemoIndex {
  const m: DemoIndex = new Map();
  for (const r of list || []) { const id = String(r?.id || ''); if (id) m.set(id, demoFingerprint(r)); }
  return m;
}
const join = (...maps: DemoIndex[]): DemoIndex => new Map(maps.flatMap(m => [...m.entries()]));

/** True when this record is a built-in demo record of that collection. */
export function isDemoRecord(index: DemoIndex | undefined, r: Row | null | undefined): boolean {
  if (!index || !r) return false;
  const id = String(r.id || '');
  if (!index.has(id)) return false;
  const fp = index.get(id) || '';
  const own = demoFingerprint(r);
  // a record that carries none of the identifying fields is matched by its id alone (it holds no real data)
  return !fp || !own || own === fp;
}

/**
 * Built-in demo record ids, by snapshot field. Fix 11 B11: ONE map for every collection that has built-in samples
 * (the test checks that every sample list AppContext seeds is in it).
 */
export function getDemoRecordIndex(): Record<string, DemoIndex> {
  return {
    shipments: ids(MOCK_SHIPMENTS as Row[]),
    hbls: join(ids(MOCK_HBLS as Row[]), ids(PHASE3_SAILING_HBLS as Row[])),
    mbls: ids(MOCK_MBLS as Row[]),
    invoices: ids(MOCK_INVOICES as Row[]),
    vendorBills: ids(MOCK_VENDOR_BILLS as Row[]),
    salesQuotations: ids(MOCK_SALES_QUOTATIONS as Row[]),
    parties: join(ids(MOCK_PARTIES as Row[]), ids(EXTRA_PARTIES_B8 as Row[])),
    managedContainers: ids(MOCK_MANAGED_CONTAINERS as Row[]),
    vgmDeclarations: ids(MOCK_VGM_DECLARATIONS as Row[]),
    dgShipments: ids(MOCK_DG_SHIPMENTS as Row[]),
    chaJobs: ids(MOCK_CHA_JOBS as Row[]),
    igmRecords: ids(MOCK_IGM_RECORDS as Row[]),
    shippingInstructions: ids(MOCK_SHIPPING_INSTRUCTIONS as Row[]),
    arrivalNotices: ids(MOCK_ARRIVAL_NOTICES as Row[]),
    approvalRequests: ids(MOCK_APPROVAL_REQUESTS as Row[]),
    deliveryOrders: ids(MOCK_DELIVERY_ORDERS as Row[]),
    sailings: ids(MOCK_SAILINGS as Row[]),
    auditLogs: ids(MOCK_AUDIT_LOGS as Row[]),
    documents: ids(MOCK_DOCUMENTS as Row[]),
    communications: ids(MOCK_COMMUNICATIONS as Row[]),
    truckingTrips: ids(MOCK_TRUCKING_TRIPS as Row[]),
    carrierRates: ids(MOCK_CARRIER_RATES as Row[]),
    oldQuotes: ids(MOCK_QUOTATIONS as Row[]),
    agentTransactions: ids(MOCK_AGENT_TRANSACTIONS as Row[]),
    egmFilings: join(ids(MOCK_EGM_FILINGS as Row[]), ids(INITIAL_EGM_FILINGS as Row[])),
    srrs: ids(MOCK_SRRS as Row[]),
    consolidationBoxes: ids(seedLclBoxes(false) as Row[]),
    containerControlInvoices: ids(MOCK_CONTAINER_CONTROL_INVOICES as Row[]),
  };
}

/**
 * Collections NOT stripped on purpose: chargeMaster (older companies were given the sample list and may have edited its
 * rates; their entries keep the sample ids, so they are theirs now), ddTariffs (sample rates shown as "Examples (not
 * used)"), numberingConfig / firmProfile / customerPartyLinks (objects). Fix 13: aiReads (there are no sample reads),
 * aiSettings / cutoffSettings / rateSheetMappings / quoteMarginRules (objects). Fix 15b: moduleSwitches (object).
 */
export const DEMO_STRIP_EXEMPT = ['chargeMaster', 'ddTariffs'];

/**
 * Fix 16: lists and settings that have NO sample records at all (the demo company starts without them too), so there is
 * nothing to strip: a real company only ever holds its own rows. A test checks every Fix 16 key is listed here.
 */
export const NO_DEMO_RECORD_KEYS = ['tariffRates', 'customerRates', 'cros', 'croClauses', 'emptyLetters', 'cfsTariffs', 'approvalRuleSettings', 'flowSettings'];

/** Built-in demo record ids, by snapshot field (ids only). */
export function getDemoRecordIds(): Record<string, Set<string>> {
  const out: Record<string, Set<string>> = {};
  for (const [k, m] of Object.entries(getDemoRecordIndex())) out[k] = new Set(m.keys());
  return out;
}

let cached: Record<string, DemoIndex> | null = null;

/** Returns a copy of the snapshot without any built-in demo record. */
export function stripDemoRecordsFromSnapshot<T extends Record<string, any>>(snapshot: T): T {
  if (!snapshot) return snapshot;
  if (!cached) cached = getDemoRecordIndex();
  const out: Record<string, any> = { ...snapshot };
  for (const [field, demoIds] of Object.entries(cached)) {
    const list = out[field];
    if (Array.isArray(list)) out[field] = list.filter((r: Row) => !isDemoRecord(demoIds, r));
  }
  return out as T;
}
