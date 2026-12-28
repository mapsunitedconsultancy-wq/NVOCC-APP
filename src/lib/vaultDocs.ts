/**
 * Fix 9 C9: Document Vault helpers. The vault page and the job's Documents tab use the same functions, so they
 * list the same files, the same "app documents" and the same key facts.
 */
import { jobNumberOf } from './jobNumber';
import type { DocumentItem } from '../types';
import { legacyFileRef, type FileRef } from './fileStore';
import { parseManifestDate } from './manifestDocs';
import { vgmKgForContainer } from './printFacts';

export const VAULT_CATEGORIES: DocumentItem['category'][] = [
  'Commercial Invoice', 'Packing List', 'HBL', 'MBL', 'Shipping Bill', 'Bill of Entry', 'VGM Certificate',
  'Certificate of Origin', 'Phytosanitary', 'Insurance Certificate', 'Customs LEO', 'Delivery Order',
  'DG Compliance', 'Agreement', 'Other',
];

export const PORTAL_SOURCE = 'customer_portal';
export const PORTAL_TAG = 'From customer portal';

/** Documents that are not removed (a removed document keeps its record, hidden, with who / when). */
export const liveDocs = (docs: DocumentItem[]) => (docs || []).filter(d => !d.deleted);

/** The file to show: the Storage file, else an old base64 attachment (display only), else none. */
export function vaultFileOf(doc: DocumentItem): FileRef | null {
  if (doc.file) return doc.file;
  return legacyFileRef(doc.fileDataUrl, doc.fileName, doc.fileSize);
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The day a document was uploaded (YYYY-MM-DD), '' when it cannot be read. */
export function docUploadedDay(doc: DocumentItem): string {
  const raw = doc.file?.uploadedAt || doc.uploadedAt;
  if (!raw) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  const d = parseManifestDate(String(raw).replace(/\s+\d{1,2}:\d{2}.*$/, ''));
  return d ? iso(d) : '';
}

export interface VaultFilter { jobId?: string; category?: string; from?: string; to?: string; search?: string }

export function filterVaultDocs(docs: DocumentItem[], f: VaultFilter): DocumentItem[] {
  const q = String(f.search || '').trim().toLowerCase();
  return liveDocs(docs).filter(d => {
    if (f.jobId && d.shipmentId !== f.jobId) return false;
    if (f.category && f.category !== 'all' && d.category.toLowerCase() !== f.category.toLowerCase()) return false;
    if (f.from || f.to) {
      const day = docUploadedDay(d);
      if (!day) return false;
      if (f.from && day < f.from) return false;
      if (f.to && day > f.to) return false;
    }
    if (q && !(`${d.title} ${d.fileName} ${d.shipmentId || ''}`.toLowerCase().includes(q))) return false;
    return true;
  });
}

export interface AppDocEntry {
  kind: 'HBL' | 'MBL' | 'DO' | 'INVOICE' | 'CREDIT_NOTE' | 'DEBIT_NOTE' | 'ARRIVAL_NOTICE' | 'VGM' | 'DGD' | 'LR';
  label: string;
  number: string;
  /** what setActivePrintDoc opens (the print is rendered on demand; nothing extra is stored) */
  print: { type: string; data: any };
}

const up = (v?: string) => String(v || '').trim().toUpperCase();

/** The documents the app itself can print for a job. */
export function appDocumentsForJob(job: any, d: {
  hbls?: any[]; mbls?: any[]; deliveryOrders?: any[]; invoices?: any[]; arrivalNotices?: any[]; vgmDeclarations?: any[]; dgShipments?: any[]; truckingTrips?: any[];
}): AppDocEntry[] {
  if (!job) return [];
  const out: AppDocEntry[] = [];
  const jobHbls = (d.hbls || []).filter(h => h.shipmentId === job.id || (job.hblNo && up(h.hblNumber) === up(job.hblNo)));
  const hblNos = new Set(jobHbls.map(h => up(h.hblNumber)).concat(job.hblNo ? [up(job.hblNo)] : []));
  jobHbls.forEach(h => out.push({ kind: 'HBL', label: 'House B/L', number: h.hblNumber, print: { type: 'HBL', data: h } }));
  (d.mbls || [])
    .filter(m => (job.mblNo && up(m.mblNumber) === up(job.mblNo)) || (m.linkedHbls || []).some((x: string) => hblNos.has(up(x))))
    .forEach(m => out.push({ kind: 'MBL', label: `Master B/L${m.status === 'Cancelled' ? ' (cancelled)' : ''}`, number: m.mblNumber, print: { type: 'MBL', data: m } }));
  (d.deliveryOrders || [])
    .filter(o => o.shipmentId === job.id || hblNos.has(up(o.blNumber)))
    .forEach(o => out.push({ kind: 'DO', label: `Delivery Order${o.status === 'Cancelled' ? ' (cancelled)' : ''}`, number: o.doNumber, print: { type: 'DO', data: o } }));
  (d.invoices || [])
    .filter(i => i.shipmentId === job.id)
    .forEach(i => {
      const t = i.invoiceType === 'Credit Note' ? 'CREDIT_NOTE' : i.invoiceType === 'Debit Note' ? 'DEBIT_NOTE' : 'INVOICE';
      const label = t === 'CREDIT_NOTE' ? 'Credit Note' : t === 'DEBIT_NOTE' ? 'Debit Note' : 'Invoice';
      out.push({ kind: t as AppDocEntry['kind'], label: `${label}${i.status === 'Cancelled' ? ' (cancelled)' : ''}`, number: i.invoiceNumber, print: { type: 'INVOICE', data: i } });
    });
  (d.arrivalNotices || [])
    .filter(a => a.shipmentId === job.id || hblNos.has(up(a.hblNumber)))
    .forEach(a => out.push({ kind: 'ARRIVAL_NOTICE', label: 'Arrival Notice', number: a.hblNumber || a.id, print: { type: 'ARRIVAL_NOTICE', data: a } }));
  (d.vgmDeclarations || [])
    .filter(v => v.shipmentId === job.id)
    .forEach(v => out.push({ kind: 'VGM', label: 'VGM', number: v.vgmNumber || v.containerNumber, print: { type: 'VGM', data: v } }));
  (d.dgShipments || [])
    .filter(g => g.shipmentId === job.id || hblNos.has(up(g.hblNumber)))
    .forEach(g => out.push({ kind: 'DGD', label: 'Dangerous Goods Declaration', number: g.declarationNumber || g.unNumber, print: { type: 'DGD', data: g } }));
  (d.truckingTrips || [])
    .filter(t => t.shipmentId === job.id)
    .forEach(t => out.push({ kind: 'LR', label: 'Lorry Receipt', number: t.lrNumber || t.tripNumber, print: { type: 'LR', data: { ...t, job } } }));
  return out;
}

export interface JobKeyFacts {
  jobRef: string;
  hblNumbers: string[];
  mblNumber: string;
  containers: Array<{ containerNumber: string; sealNumber: string; vgmKg: number | null }>;
  grossWeightKg: number | null;
}

/** DV5: the job's key facts, shown beside a preview so a person can compare (no automatic "match"). */
export function jobKeyFacts(job: any, d: { hbls?: any[]; vgmDeclarations?: any[] }): JobKeyFacts | null {
  if (!job) return null;
  const hblNumbers = Array.from(new Set([
    ...(d.hbls || []).filter(h => h.shipmentId === job.id).map(h => String(h.hblNumber)),
    ...(job.hblNo ? [String(job.hblNo)] : []),
  ].filter(Boolean)));
  return {
    jobRef: String(jobNumberOf(job)),
    hblNumbers,
    mblNumber: String(job.mblNo || ''),
    containers: (job.containers || []).map((c: any) => ({
      containerNumber: String(c.containerNumber || ''),
      sealNumber: String(c.sealNumber || ''),
      vgmKg: vgmKgForContainer(d.vgmDeclarations || [], c.containerNumber, job.id),
    })),
    grossWeightKg: Number(job.grossWeight) > 0 ? Number(job.grossWeight) : null,
  };
}
