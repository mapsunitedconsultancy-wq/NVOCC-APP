/**
 * Round 11c: Container Control "Bulk import" reads a CSV the user picks. It used to
 * inject ten made-up containers (with made-up shippers and a MAPS job id) whenever the
 * drop zone was clicked. Now every row comes from the user's own file and must point at
 * one of the company's own jobs, so no foreign or invented data can enter the fleet.
 */
import { validateISO6346 } from '../utils/formatters';

export interface ImportJobRef {
  id: string;
  bookingNo?: string;
  mblNo?: string;
  hblNo?: string;
  referenceNo?: string;
  jobType?: string;
}

export interface ContainerImportRow {
  line: number;
  containerNumber: string;
  shipmentId: string;
  equipmentType: string;
  cfsName: string;
  freeTimeDays: number;
  sealNumber: string;
  direction: 'Import' | 'Export';
}

export interface ContainerImportReject {
  line: number;
  containerNumber: string;
  reason: string;
}

export interface ContainerImportResult {
  rows: ContainerImportRow[];
  rejected: ContainerImportReject[];
}

/** Minimal CSV reader: quoted fields, doubled quotes, commas/semicolons/tabs, CRLF. */
export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^﻿/, '');
  const firstLine = clean.split(/\r?\n/, 1)[0] || '';
  const delim = (firstLine.match(/\t/g) || []).length > (firstLine.match(/[,;]/g) || []).length
    ? '\t'
    : (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"') {
        if (clean[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) { row.push(cell.trim()); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(cell.trim());
      if (row.some(c => c !== '')) rows.push(row);
      row = []; cell = '';
    } else cell += ch;
  }
  row.push(cell.trim());
  if (row.some(c => c !== '')) rows.push(row);
  return rows;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

const COLUMN_ALIASES: Record<string, string[]> = {
  container: ['container', 'containerno', 'containernumber', 'cntr', 'cntrno'],
  job: ['job', 'jobno', 'jobid', 'shipment', 'shipmentid', 'shipmentno', 'booking', 'bookingno', 'bookingref', 'reference', 'ref'],
  type: ['type', 'equipment', 'equipmenttype', 'size', 'sizetype'],
  cfs: ['cfs', 'cfsdepot', 'depot', 'cfsname'],
  freeDays: ['freedays', 'freetime', 'freetimedays', 'free'],
  seal: ['seal', 'sealno', 'sealnumber'],
};

function columnIndex(header: string[], key: keyof typeof COLUMN_ALIASES): number {
  const wanted = COLUMN_ALIASES[key];
  return header.findIndex(h => wanted.includes(norm(h)));
}

export function normalizeEquipment(raw: string): string {
  const t = (raw || '').toUpperCase().replace(/\s+/g, '');
  const m = t.match(/(20|40|45)(?:'|FT|FEET)?(HC|HQ|GP|DC|DV|RF|RH|OT|FR|TK)?/);
  if (!m) return '';
  const size = m[1];
  const kind = m[2] === 'HQ' ? 'HC' : (m[2] === 'DC' || m[2] === 'DV') ? 'GP' : (m[2] || 'GP');
  return `${size}'${kind}`;
}

export function resolveImportJob(ref: string, jobs: ImportJobRef[]): ImportJobRef | undefined {
  const key = (ref || '').trim().toUpperCase();
  if (!key) return undefined;
  return jobs.find(j =>
    [j.id, j.referenceNo, j.bookingNo, j.mblNo, j.hblNo].some(v => (v || '').trim().toUpperCase() === key)
  );
}

export function parseContainerImport(
  csvText: string,
  jobs: ImportJobRef[],
  existingContainerNumbers: string[] = []
): ContainerImportResult {
  const table = parseCsv(csvText);
  const result: ContainerImportResult = { rows: [], rejected: [] };
  if (table.length < 2) return result;
  const header = table[0];
  const ci = columnIndex(header, 'container');
  const ji = columnIndex(header, 'job');
  if (ci < 0 || ji < 0) {
    result.rejected.push({ line: 1, containerNumber: '', reason: 'The file needs a "Container #" column and a "Job" column (job no. / booking no. of one of your own jobs).' });
    return result;
  }
  const ti = columnIndex(header, 'type');
  const fi = columnIndex(header, 'cfs');
  const di = columnIndex(header, 'freeDays');
  const si = columnIndex(header, 'seal');
  const seen = new Set(existingContainerNumbers.map(c => c.toUpperCase()));
  for (let r = 1; r < table.length; r++) {
    const cells = table[r];
    const line = r + 1;
    const containerNumber = (cells[ci] || '').replace(/[\s-]/g, '').toUpperCase();
    if (!containerNumber) continue;
    if (!validateISO6346(containerNumber).isValid) {
      result.rejected.push({ line, containerNumber, reason: 'Not a valid ISO 6346 container number (check digit does not match).' });
      continue;
    }
    if (seen.has(containerNumber)) {
      result.rejected.push({ line, containerNumber, reason: 'Already in your fleet or repeated in this file.' });
      continue;
    }
    const job = resolveImportJob(cells[ji] || '', jobs);
    if (!job) {
      result.rejected.push({ line, containerNumber, reason: `No job of yours matches "${cells[ji] || ''}".` });
      continue;
    }
    const equipmentType = normalizeEquipment(ti >= 0 ? cells[ti] || '' : '');
    if (!equipmentType) {
      result.rejected.push({ line, containerNumber, reason: 'Equipment type is missing (for example 20GP or 40HC).' });
      continue;
    }
    seen.add(containerNumber);
    const free = di >= 0 ? Number((cells[di] || '').replace(/[^\d]/g, '')) : 0;
    result.rows.push({
      line,
      containerNumber,
      shipmentId: job.id,
      equipmentType,
      cfsName: fi >= 0 ? cells[fi] || '' : '',
      freeTimeDays: free > 0 ? free : 0,
      sealNumber: si >= 0 ? cells[si] || '' : '',
      direction: job.jobType === 'Export' ? 'Export' : 'Import',
    });
  }
  return result;
}
