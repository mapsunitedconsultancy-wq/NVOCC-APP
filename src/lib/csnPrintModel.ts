/** Fix 13 D3: the CSN reference print. Every value comes from csnRecordFor (the same record the CSN pack exports). */
import type { HBL, MBL } from '../types';
import { csnChecks, csnRecordFor, type CsnRecord } from './csnPack';
import { formatDateStandard, parseStandardDate } from '../utils/systemClock';

export const CSN_PRINT_MARK = 'DRAFT reference copy: not a filing. Confirm the field list with your customs broker.';

export interface CsnPrintPage { hblNumber: string; rows: Array<{ label: string; value: string }>; toFix: string[]; record: CsnRecord }
export interface CsnPrintModel { voyage: string; pages: CsnPrintPage[]; totalKg: number; docId: string }

const FIELDS: Array<[string, (r: CsnRecord) => unknown]> = [
  ['House B/L no', r => r.hblNumber], ['Master B/L no', r => r.mblNumber], ['Master B/L date', r => r.mblDate], ['Line code', r => r.lineCode],
  ['Consignee', r => r.consignee], ['Consignee IEC', r => r.consigneeIec], ['Consignee PAN', r => r.consigneePan], ['Notify party', r => r.notify],
  ['Port of loading', r => r.pol], ['Port of discharge', r => r.pod], ['Final destination', r => r.finalDestination], ['Containers and seals', r => r.containersAndSeals],
  ['Packages', r => r.packages], ['Gross weight (kg)', r => (r.grossWeightKg > 0 ? r.grossWeightKg.toLocaleString('en-IN') : '')], ['HS codes', r => r.hsCodes],
  ['Marks and numbers', r => r.marks], ['Cargo description', r => r.cargoDescription], ['PCIN / Ack no', r => r.pcin], ['Filed date', r => r.filedDate],
];
const show = (label: string, v: unknown) => { const t = String(v ?? '').trim(); return !t ? '—' : /date/i.test(label) && !isNaN(parseStandardDate(t).getTime()) ? formatDateStandard(t) : t; };

export function csnPrintModel(hbls: HBL[], mbls: MBL[] = [], opts: { voyage?: string; isImport?: boolean } = {}): CsnPrintModel {
  const live = (hbls || []).filter(h => h && !(h as any).deletedAt && !(h as any).deleted_at);
  const pages = live.map(h => {
    const record = csnRecordFor(h);
    const mbl = mbls.find(m => record.mblNumber && String(m.mblNumber || '').toUpperCase() === record.mblNumber.toUpperCase());
    return { hblNumber: record.hblNumber || '—', record, rows: FIELDS.map(([label, get]) => ({ label, value: show(label, get(record)) })), toFix: csnChecks(h, mbl, opts.isImport !== false).filter(c => !c.ok).map(c => c.message) };
  });
  return { voyage: String(opts.voyage || '').trim() || '—', pages, totalKg: pages.reduce((n, p) => n + p.record.grossWeightKg, 0), docId: String(opts.voyage || pages[0]?.hblNumber || 'CSN').trim() };
}
