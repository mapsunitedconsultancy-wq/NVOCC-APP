/**
 * Fix 10 D10: spreadsheet import (parties, containers, charge master, D&D tariffs, opening balances).
 * Reads .xlsx via read-excel-file (loaded lazily in the UI) or a pasted CSV. Validates each row, shows per-row
 * errors, imports only valid rows, and never imports a duplicate by key (GSTIN / container no / code / invoice no).
 * No invented values (R-c): a blank required cell is an error, not a guess.
 */

export type ImportType = 'parties' | 'containers' | 'charges' | 'ddTariffs' | 'openingBalances';

export interface ImportColumn {
  key: string;
  label: string;
  required?: boolean;
  kind?: 'text' | 'number' | 'date';
}

export interface ImportSchema {
  type: ImportType;
  label: string;
  keyField: string;        // the field that must be unique
  keyLabel: string;
  columns: ImportColumn[];
}

export const IMPORT_SCHEMAS: Record<ImportType, ImportSchema> = {
  parties: {
    type: 'parties', label: 'Parties (customers / vendors)', keyField: 'gstin', keyLabel: 'GSTIN',
    columns: [
      { key: 'name', label: 'Name', required: true },
      { key: 'type', label: 'Type' },
      { key: 'gstin', label: 'GSTIN' },
      { key: 'country', label: 'Country' },
      { key: 'state', label: 'State' },
      { key: 'city', label: 'City' },
      { key: 'address', label: 'Address' },
      { key: 'email', label: 'Email' },
      { key: 'phone', label: 'Phone' },
    ],
  },
  containers: {
    type: 'containers', label: 'Containers', keyField: 'containerNumber', keyLabel: 'Container No',
    columns: [
      { key: 'containerNumber', label: 'Container No', required: true },
      { key: 'equipmentType', label: 'Type' },
      { key: 'direction', label: 'Direction' },
      { key: 'shipmentId', label: 'Job No' },
      { key: 'cfsName', label: 'CFS' },
    ],
  },
  charges: {
    type: 'charges', label: 'Charge Master', keyField: 'code', keyLabel: 'Code',
    columns: [
      { key: 'code', label: 'Code', required: true },
      { key: 'name', label: 'Charge Name', required: true },
      { key: 'sacCode', label: 'SAC' },
      { key: 'gstRate', label: 'GST %', kind: 'number' },
      { key: 'defaultCurrency', label: 'Currency' },
      { key: 'defaultRate', label: 'Default Rate', kind: 'number' },
      { key: 'category', label: 'Category' },
    ],
  },
  ddTariffs: {
    type: 'ddTariffs', label: 'D&D Tariffs', keyField: '_ddkey', keyLabel: 'Line+Port+Size+Direction',
    columns: [
      { key: 'line', label: 'Line', required: true },
      { key: 'port', label: 'Port', required: true },
      { key: 'size', label: 'Size', required: true, kind: 'number' },
      { key: 'direction', label: 'Direction', required: true },
      { key: 'freeDays', label: 'Free Days', required: true, kind: 'number' },
      { key: 'currency', label: 'Currency' },
      { key: 'ratePerDay', label: 'Rate / day', required: true, kind: 'number' },
    ],
  },
  openingBalances: {
    type: 'openingBalances', label: 'Opening Balances', keyField: 'invoiceNo', keyLabel: 'Invoice No',
    columns: [
      { key: 'partyName', label: 'Party', required: true },
      { key: 'invoiceNo', label: 'Invoice No', required: true },
      { key: 'date', label: 'Date', required: true, kind: 'date' },
      { key: 'amount', label: 'Amount', required: true, kind: 'number' },
      { key: 'dueDate', label: 'Due Date', kind: 'date' },
    ],
  },
};

export interface ImportRow {
  rowNumber: number;        // 1-based, excluding the header
  data: Record<string, any>;
  errors: string[];
  duplicate: boolean;       // against existing keys or an earlier row in the file
}

export interface ImportParseResult {
  rows: ImportRow[];
  validCount: number;
  errorCount: number;
  duplicateCount: number;
}

const norm = (s: any) => String(s ?? '').trim();
const normHeader = (s: any) => norm(s).toLowerCase().replace(/[^a-z0-9]/g, '');

/** Match the file's header cells to the schema columns, returning a map columnKey -> file column index. */
function headerMap(schema: ImportSchema, header: any[]): Record<string, number> {
  const map: Record<string, number> = {};
  header.forEach((cell, idx) => {
    const h = normHeader(cell);
    const col = schema.columns.find(c => normHeader(c.label) === h || normHeader(c.key) === h);
    if (col) map[col.key] = idx;
  });
  return map;
}

/**
 * Parse an array-of-arrays (first row = header) against a schema.
 * existingKeys = keys already in the workspace (lower-cased) so we never import a duplicate.
 */
export function parseImportRows(type: ImportType, aoa: any[][], existingKeys: string[] = []): ImportParseResult {
  const schema = IMPORT_SCHEMAS[type];
  const existing = new Set(existingKeys.map(k => norm(k).toLowerCase()).filter(Boolean));
  const seen = new Set<string>();
  const rows: ImportRow[] = [];
  if (!aoa || aoa.length < 1) return { rows: [], validCount: 0, errorCount: 0, duplicateCount: 0 };
  const hmap = headerMap(schema, aoa[0] || []);
  for (let r = 1; r < aoa.length; r++) {
    const raw = aoa[r] || [];
    if (raw.every(c => norm(c) === '')) continue; // skip blank lines
    const data: Record<string, any> = {};
    const errors: string[] = [];
    for (const col of schema.columns) {
      const idx = hmap[col.key];
      let val: any = idx === undefined ? '' : raw[idx];
      val = norm(val);
      if (col.required && val === '') errors.push(`${col.label} is required`);
      if (val !== '' && col.kind === 'number' && isNaN(Number(String(val).replace(/[,₹\s]/g, '')))) errors.push(`${col.label} must be a number`);
      data[col.key] = col.kind === 'number' && val !== '' ? Number(String(val).replace(/[,₹\s]/g, '')) : val;
    }
    // duplicate by key (GSTIN / container / code / invoice no). D&D uses a composite key.
    let keyVal = '';
    if (type === 'ddTariffs') keyVal = `${norm(data.line)}|${norm(data.port)}|${norm(data.size)}|${norm(data.direction)}`.toLowerCase();
    else keyVal = norm(data[schema.keyField]).toLowerCase();
    let duplicate = false;
    if (keyVal && keyVal !== '|||') {
      if (existing.has(keyVal) || seen.has(keyVal)) duplicate = true;
      seen.add(keyVal);
    }
    rows.push({ rowNumber: r, data, errors, duplicate });
  }
  const validCount = rows.filter(x => x.errors.length === 0 && !x.duplicate).length;
  const errorCount = rows.filter(x => x.errors.length > 0).length;
  const duplicateCount = rows.filter(x => x.duplicate && x.errors.length === 0).length;
  return { rows, validCount, errorCount, duplicateCount };
}

/** The rows the user can actually import (valid and not a duplicate). */
export function importableRows(result: ImportParseResult): Record<string, any>[] {
  return result.rows.filter(r => r.errors.length === 0 && !r.duplicate).map(r => r.data);
}

/** A blank template (header row) as CSV, ready to fill in Excel. */
export function buildTemplateCsv(type: ImportType): string {
  const schema = IMPORT_SCHEMAS[type];
  return schema.columns.map(c => c.label + (c.required ? ' *' : '')).join(',') + '\n';
}

/** Parse a CSV string into an array-of-arrays (simple, quote-aware). For the pasted-CSV fallback. */
export function csvToAoa(text: string): any[][] {
  const out: any[][] = [];
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  for (const line of lines) {
    if (line === '') { out.push([]); continue; }
    const cells: string[] = [];
    let cur = '', inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQ) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') inQ = false;
        else cur += ch;
      } else {
        if (ch === '"') inQ = true;
        else if (ch === ',') { cells.push(cur); cur = ''; }
        else cur += ch;
      }
    }
    cells.push(cur);
    out.push(cells);
  }
  return out;
}
