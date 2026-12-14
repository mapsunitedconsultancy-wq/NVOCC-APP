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
import { MOCK_DELIVERY_ORDERS } from '../data/ebmsData';

type Row = { id?: string };

function ids(list: Row[] | undefined): Set<string> {
  return new Set((list || []).map(r => String(r?.id || '')).filter(Boolean));
}

/** Built-in demo record ids, by snapshot field. */
export function getDemoRecordIds(): Record<string, Set<string>> {
  return {
    shipments: ids(MOCK_SHIPMENTS as Row[]),
    hbls: new Set([...ids(MOCK_HBLS as Row[]), ...ids(PHASE3_SAILING_HBLS as Row[])]),
    mbls: ids(MOCK_MBLS as Row[]),
    invoices: ids(MOCK_INVOICES as Row[]),
    vendorBills: ids(MOCK_VENDOR_BILLS as Row[]),
    salesQuotations: ids(MOCK_SALES_QUOTATIONS as Row[]),
    parties: ids(MOCK_PARTIES as Row[]),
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
  };
}

let cached: Record<string, Set<string>> | null = null;

/** Returns a copy of the snapshot without any built-in demo record. */
export function stripDemoRecordsFromSnapshot<T extends Record<string, any>>(snapshot: T): T {
  if (!snapshot) return snapshot;
  if (!cached) cached = getDemoRecordIds();
  const out: Record<string, any> = { ...snapshot };
  for (const [field, demoIds] of Object.entries(cached)) {
    const list = out[field];
    if (Array.isArray(list)) out[field] = list.filter((r: Row) => !demoIds.has(String(r?.id || '')));
  }
  return out as T;
}
