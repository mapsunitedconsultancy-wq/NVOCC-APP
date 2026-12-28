/**
 * Fix 9 C3 / C5: read the text out of an uploaded file, in the browser (nothing is sent anywhere).
 *   PDF  -> pdfjs-dist (text PDFs only; a scanned PDF has no text and says so)
 *   XLSX -> read-excel-file
 *   CSV / TXT / EML -> read directly
 * Spreadsheet rows become "Label: value" lines (or "A / B / C" table lines) so the same text parser reads them.
 */

export type FileTextResult = { ok: true; text: string; rows?: string[][]; pages?: number } | { ok: false; error: string; pages?: number; /** a PDF with pictures only */ scanned?: boolean };
/** Fix 13 Q2: told which page is being read ("Reading page 1 of 2…"). */
export type PageProgress = (page: number, pages: number) => void;

export const SCANNED_PDF_MESSAGE = 'This PDF has no text (scanned). Type the details or paste the text.';

const extOf = (name: string) => (String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] || '');

/** Simple CSV reader (quotes, commas, new lines). */
export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = String(text || '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.map(r => r.map(c => c.trim())).filter(r => r.some(c => c !== ''));
}

const CONTAINER_RE = /\b[A-Z]{4}\d{7}\b/i;
const isNumeric = (s: string) => /^[\d,.\s]+$/.test(s);

/**
 * Rows -> text the SI / IGM parser understands.
 *  - a "label | value" row becomes "Label: value";
 *  - a table (a header row, then rows holding container numbers) becomes one line per container,
 *    "MSCU1234567 / SEAL / 40HC / 1,200 BAGS / 21,500 KG", with units taken from the header.
 */
export function rowsToText(rows: Array<Array<unknown>>): string {
  const clean = (rows || []).map(r => (r || []).map(c => (c === null || c === undefined ? '' : String(c).trim())));
  const out: string[] = [];
  let header: string[] | null = null;
  for (let i = 0; i < clean.length; i++) {
    const r = clean[i].filter((c, idx, arr) => c !== '' || idx < arr.length - 1);
    const filled = r.filter(Boolean);
    if (filled.length === 0) continue;
    const next = clean[i + 1] || [];
    const looksHeader = filled.length >= 3 && filled.every(c => !isNumeric(c) && !CONTAINER_RE.test(c)) && next.some(c => CONTAINER_RE.test(c));
    if (looksHeader) { header = r; continue; }
    if (header && r.some(c => CONTAINER_RE.test(c))) {
      const parts = r.map((c, idx) => {
        if (!c) return '';
        const h = (header![idx] || '').toLowerCase();
        if (isNumeric(c)) {
          if (/gross|weight|wt|kg/.test(h)) return `${c} KG`;
          if (/cbm|volume|measure/.test(h)) return `${c} CBM`;
          if (/pack|pkg|qty|quantity|no\.? of/.test(h)) {
            const kindIdx = header!.findIndex(x => /kind|type of pack|package type|unit/i.test(x));
            return `${c} ${kindIdx >= 0 && r[kindIdx] ? r[kindIdx] : 'PACKAGES'}`;
          }
        }
        if (/kind|type of pack|package type|unit/.test(h)) return '';
        return c;
      }).filter(Boolean);
      out.push(parts.join(' / '));
      continue;
    }
    header = null;
    if (filled.length >= 2 && !isNumeric(filled[0]) && filled[0].length <= 40 && !CONTAINER_RE.test(filled[0])) {
      out.push(`${filled[0].replace(/[:\s]+$/, '')}: ${filled.slice(1).join(' ')}`);
    } else {
      out.push(filled.join(' / '));
    }
  }
  return out.join('\n');
}

/** E-mail (.eml): the body after the headers; quoted-printable soft breaks undone. */
export function emlBody(raw: string): string {
  const text = String(raw || '').replace(/\r\n/g, '\n');
  const split = text.indexOf('\n\n');
  const headers = split >= 0 ? text.slice(0, split) : '';
  let body = split >= 0 ? text.slice(split + 2) : text;
  const subject = /^subject:\s*(.+)$/im.exec(headers)?.[1] || '';
  if (/quoted-printable/i.test(text)) {
    body = body.replace(/=\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
  }
  // Drop simple HTML tags if the mail had only an HTML part.
  if (/<html|<body|<div|<p>/i.test(body)) body = body.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr)>/gi, '\n').replace(/<[^>]+>/g, ' ');
  return [subject ? `Subject: ${subject}` : '', body.trim()].filter(Boolean).join('\n');
}

async function readPdfText(file: Blob, onPage?: PageProgress): Promise<FileTextResult> {
  const pdfjs: any = await import('pdfjs-dist');
  const worker: any = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjs.getDocument({ data }).promise;
  const lines: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    onPage?.(p, doc.numPages);
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    let line = '';
    for (const item of content.items as any[]) {
      line += item.str || '';
      if (item.hasEOL) { lines.push(line.trim()); line = ''; } else if (item.str) line += ' ';
    }
    if (line.trim()) lines.push(line.trim());
  }
  const text = lines.map(l => l.replace(/\s{2,}/g, ' ')).filter(Boolean).join('\n');
  if (text.replace(/\s/g, '').length < 20) return { ok: false, error: SCANNED_PDF_MESSAGE, pages: doc.numPages, scanned: true };
  return { ok: true, text, pages: doc.numPages };
}

/** Reads the text of a picked file. Errors are plain sentences for the page. */
export async function readFileText(file: File, onPage?: PageProgress): Promise<FileTextResult> {
  const ext = extOf(file.name);
  try {
    if (ext === 'pdf') return await readPdfText(file, onPage);
    if (ext === 'xlsx') {
      const { readSheet } = await import('read-excel-file/browser');
      const rows = (await readSheet(file)) as unknown as unknown[][];
      const text = rowsToText(rows);
      return text ? { ok: true, text, rows: rows.map(r => r.map(c => (c === null || c === undefined ? '' : String(c)))) } : { ok: false, error: 'The spreadsheet is empty.' };
    }
    if (ext === 'xls') return { ok: false, error: 'Old Excel (.xls) files cannot be read here. Save it as .xlsx, or type / paste the details. The file is still attached.' };
    if (ext === 'csv') {
      const rows = parseCsvRows(await file.text());
      return { ok: true, text: rowsToText(rows), rows };
    }
    if (ext === 'eml') return { ok: true, text: emlBody(await file.text()) };
    if (ext === 'txt') return { ok: true, text: await file.text() };
    return { ok: false, error: `A .${ext || '?'} file is attached but its text cannot be read here. Type or paste the details.` };
  } catch (e: any) {
    return { ok: false, error: `Could not read the file (${e?.message || 'unknown error'}). Type or paste the details.` };
  }
}
