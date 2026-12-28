/**
 * @license
 * MAPS NVOCC Pro v5.0 — Zero-Dependency Genuine OOXML (.xlsx) & ZIP Archive Generator
 * Supports sheet naming, merged cell ranges, wrap-text formatting for multi-line party/cargo blocks,
 * numeric vs text cells, custom row heights, and Pre-Alert Sailing Pack (.zip) bundling.
 */

export interface XlsxCell {
  row: number; // 1-based
  col: number; // 1-based (A=1, B=2, ...)
  value: string | number;
  /** Fix 14 N2: 'inr' / 'inrTotal' keep the number a number and show it as 12,34,567 (Indian grouping) */
  style?: 'default' | 'bold' | 'header' | 'title' | 'wrap' | 'total' | 'inr' | 'inrTotal';
  isNumber?: boolean;
}

export interface XlsxSheetSpec {
  sheetName: string;
  cells: XlsxCell[];
  merges?: string[]; // e.g. ['C1:L1', 'C2:L2', 'C3:L3']
  colWidths?: Record<number, number>; // 1-based col index -> character width
  rowHeights?: Record<number, number>; // 1-based row index -> points
  /** Fix 13 F2: keep the rows down to this one on screen while scrolling (the header) */
  freezeRow?: number;
  /** Fix 14: print landscape, all columns on one page width */
  fitWidth?: boolean;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function encodeUtf8(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

/**
 * Builds a valid standard STORE (method 0) ZIP archive in browser memory
 */
export function buildZipBlob(entries: ZipEntry[], mimeType = 'application/zip'): Blob {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encodeUtf8(entry.name);
    const data = entry.data;
    const crc = crc32(data);

    // Local file header (30 bytes + name)
    const localHdr = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHdr.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 flag
    lv.setUint16(8, 0, true); // compression: STORE
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x5421, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHdr.set(nameBytes, 30);

    localParts.push(localHdr, data);

    // Central directory header (46 bytes + name)
    const cdHdr = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdHdr.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cdHdr.set(nameBytes, 46);

    centralParts.push(cdHdr);
    offset += localHdr.length + data.length;
  }

  let cdSize = 0;
  for (const p of centralParts) cdSize += p.length;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalBytes = offset + cdSize + eocd.length;
  const archive = new Uint8Array(totalBytes);
  let writePos = 0;
  for (const part of localParts) {
    archive.set(part, writePos);
    writePos += part.length;
  }
  for (const part of centralParts) {
    archive.set(part, writePos);
    writePos += part.length;
  }
  archive.set(eocd, writePos);

  return new Blob([archive.buffer], { type: mimeType });
}

function escapeXml(val: string | number): string {
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function colToLetter(col: number): string {
  let s = '';
  let n = col;
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - m) / 26);
  }
  return s;
}

/** Indian grouping (12,34,567.00). A negative amount gets a plain format by its size: a conditional format drops the minus sign in some spreadsheet programs. */
const INR_FORMAT = '[>=10000000]##\\,##\\,##\\,##0.00;[>=100000]##\\,##\\,##0.00;##,##0.00';
const INR_LAKH = '##\\,##\\,##0.00';
const INR_CRORE = '##\\,##\\,##\\,##0.00';
const inrShift = (v: number): number => (v >= 0 ? 0 : v > -100000 ? 2 : v > -10000000 ? 4 : 6);

const STYLE_INDEX: Record<NonNullable<XlsxCell['style']>, number> = {
  default: 0, // regular left/top wrap off
  bold: 1,    // bold label
  header: 2,  // table column header (shaded + bold + thin border + wrap)
  title: 3,   // large centered title
  wrap: 4,    // wrapped text with top alignment + thin border (for multi-line blocks!)
  total: 5,   // totals footer row (bold + top/bottom border + fill)
  inr: 6,
  inrTotal: 7,
};

export function buildXlsxBytes(spec: XlsxSheetSpec): Uint8Array {
  const safeSheetName = spec.sheetName.replace(/[\\/*?:[\]]/g, '').slice(0, 31) || 'Sheet1';

  // Group cells by row
  const rowsMap = new Map<number, XlsxCell[]>();
  let maxCol = 1;
  for (const c of spec.cells) {
    if (c.col > maxCol) maxCol = c.col;
    const arr = rowsMap.get(c.row) || [];
    arr.push(c);
    rowsMap.set(c.row, arr);
  }

  const rowNums = [...rowsMap.keys()].sort((a, b) => a - b);

  // Build <cols>
  let colsXml = '<cols>';
  for (let col = 1; col <= maxCol; col++) {
    const width = spec.colWidths?.[col] || 18;
    colsXml += `<col min="${col}" max="${col}" width="${width}" customWidth="1"/>`;
  }
  colsXml += '</cols>';

  // Build <sheetData>
  let sheetDataXml = '<sheetData>';
  for (const r of rowNums) {
    const rowCells = (rowsMap.get(r) || []).sort((a, b) => a.col - b.col);
    // Compute auto row height from max newline count if wrap cell present
    let maxLines = 1;
    for (const c of rowCells) {
      const str = String(c.value ?? '');
      const lineCnt = str.split('\n').length;
      if (lineCnt > maxLines) maxLines = lineCnt;
    }
    const explicitHt = spec.rowHeights?.[r];
    const autoHt = explicitHt || (maxLines > 1 ? Math.max(22, maxLines * 14.5 + 6) : 20);

    sheetDataXml += `<row r="${r}" ht="${autoHt}" customHeight="1">`;
    for (const c of rowCells) {
      const ref = `${colToLetter(c.col)}${c.row}`;
      const sIdx = (STYLE_INDEX[c.style || 'default'] ?? 0) + (c.style === 'inr' || c.style === 'inrTotal' ? inrShift(Number(c.value)) : 0);
      const isNum = c.isNumber || (typeof c.value === 'number' && !Number.isNaN(c.value));
      if (isNum) {
        sheetDataXml += `<c r="${ref}" s="${sIdx}"><v>${Number(c.value)}</v></c>`;
      } else {
        const text = escapeXml(String(c.value ?? ''));
        sheetDataXml += `<c r="${ref}" t="inlineStr" s="${sIdx}"><is><t xml:space="preserve">${text}</t></is></c>`;
      }
    }
    sheetDataXml += '</row>';
  }
  sheetDataXml += '</sheetData>';

  // Build <mergeCells>
  let mergeXml = '';
  if (spec.merges && spec.merges.length > 0) {
    mergeXml = `<mergeCells count="${spec.merges.length}">${spec.merges
      .map(m => `<mergeCell ref="${m}"/>`)
      .join('')}</mergeCells>`;
  }

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  ${spec.fitWidth ? '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' : ''}
  <sheetViews>${spec.freezeRow ? `<sheetView workbookViewId="0"><pane ySplit="${spec.freezeRow}" topLeftCell="A${spec.freezeRow + 1}" activePane="bottomLeft" state="frozen"/></sheetView>` : '<sheetView workbookViewId="0"/>'}</sheetViews>
  <sheetFormatPr defaultRowHeight="20"/>
  ${colsXml}
  ${sheetDataXml}
  ${mergeXml}
  ${spec.fitWidth ? '<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>' : ''}
</worksheet>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="3"><numFmt numFmtId="164" formatCode="${escapeXml(INR_FORMAT)}"/><numFmt numFmtId="165" formatCode="${escapeXml(INR_LAKH)}"/><numFmt numFmtId="166" formatCode="${escapeXml(INR_CRORE)}"/></numFmts>
  <fonts count="4">
    <font><sz val="10"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="14"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
  </fonts>
  <fills count="4">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1B3A5C"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF4EFE6"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border/>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="14">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" applyBorder="1" applyAlignment="1"><alignment vertical="top"/></xf>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="3" fillId="3" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="1" fillId="3" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>
    <xf numFmtId="164" fontId="1" fillId="3" borderId="1" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="4" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>
    <xf numFmtId="4" fontId="1" fillId="3" borderId="1" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>
    <xf numFmtId="165" fontId="1" fillId="3" borderId="1" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="166" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>
    <xf numFmtId="166" fontId="1" fillId="3" borderId="1" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
  </cellXfs>
</styleSheet>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="${escapeXml(safeSheetName)}" sheetId="1" r:id="rId1"/></sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const entries: ZipEntry[] = [
    { name: '[Content_Types].xml', data: encodeUtf8(contentTypesXml) },
    { name: '_rels/.rels', data: encodeUtf8(rootRelsXml) },
    { name: 'xl/workbook.xml', data: encodeUtf8(workbookXml) },
    { name: 'xl/_rels/workbook.xml.rels', data: encodeUtf8(workbookRelsXml) },
    { name: 'xl/styles.xml', data: encodeUtf8(stylesXml) },
    { name: 'xl/worksheets/sheet1.xml', data: encodeUtf8(sheetXml) },
  ];

  // Return Uint8Array directly from Blob bytes or concatenate synchronously
  const blob = buildZipBlob(entries, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  // Actually let's also expose buildXlsxBlob directly for sync download
  void blob;
  return buildZipBytesSync(entries);
}

function buildZipBytesSync(entries: ZipEntry[]): Uint8Array {
  const chunks: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encodeUtf8(entry.name);
    const data = entry.data;
    const crc = crc32(data);

    const localHdr = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHdr.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x5421, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHdr.set(nameBytes, 30);

    chunks.push(localHdr, data);

    const cdHdr = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdHdr.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cdHdr.set(nameBytes, 46);

    centralParts.push(cdHdr);
    offset += localHdr.length + data.length;
  }

  let cdSize = 0;
  for (const p of centralParts) cdSize += p.length;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const allParts = [...chunks, ...centralParts, eocd];
  const totalLen = allParts.reduce((s, a) => s + a.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const part of allParts) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

export function triggerFileDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadXlsx(spec: XlsxSheetSpec, filename: string) {
  downloadXlsxBytes(buildXlsxBytes(spec), filename);
}

export function downloadXlsxBytes(bytes: Uint8Array, filename: string) {
  const blob = new Blob([bytes.buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  triggerFileDownload(blob, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}
