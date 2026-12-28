/**
 * A4 pagination for the VGM / EGM / IGM PDF (Round 11 fix 1, item B13).
 *
 * The old PDF builder stretched the whole captured sheet onto ONE A4 page, so a short
 * EGM was stretched tall, a long one was crushed, and the preview pane could be blank.
 * The new builder keeps the sheet's aspect ratio, cuts it into A4 pages (preferring row
 * boundaries so a table row is never sliced through) and draws the navy footer on each page.
 */

export interface PdfPageSlice {
  /** First canvas pixel row of this page (inclusive). */
  startPx: number;
  /** Last canvas pixel row of this page (exclusive). */
  endPx: number;
}

export interface PlanPdfPagesInput {
  /** Height of the captured sheet, in canvas pixels. */
  canvasHeightPx: number;
  /** Width of the captured sheet, in canvas pixels. */
  canvasWidthPx: number;
  /** Printable page width in mm (A4 = 210). */
  pageWidthMm: number;
  /** Height of the area available for content on one page, in mm (page height minus footer band). */
  contentHeightMm: number;
  /** Row / block bottoms in canvas pixels where a page may be cut cleanly. */
  breakCandidatesPx?: number[];
}

/** Share of a page that must be filled before we prefer an earlier clean break over a hard cut. */
export const MIN_PAGE_FILL = 0.55;

export function planPdfPages(input: PlanPdfPagesInput): PdfPageSlice[] {
  const { canvasHeightPx, canvasWidthPx, pageWidthMm, contentHeightMm } = input;
  if (!(canvasHeightPx > 0) || !(canvasWidthPx > 0) || !(pageWidthMm > 0) || !(contentHeightMm > 0)) {
    return [{ startPx: 0, endPx: Math.max(0, canvasHeightPx) }];
  }
  const pageHeightPx = (contentHeightMm * canvasWidthPx) / pageWidthMm;
  const candidates = (input.breakCandidatesPx || [])
    .filter((c) => Number.isFinite(c) && c > 0 && c < canvasHeightPx)
    .sort((a, b) => a - b);

  const pages: PdfPageSlice[] = [];
  let start = 0;
  // Tolerate sub-pixel overshoot so a sheet that is a hair taller than a page does not spawn a blank page.
  while (start < canvasHeightPx - 2) {
    const limit = start + pageHeightPx;
    let end: number;
    if (limit >= canvasHeightPx - 2) {
      end = canvasHeightPx;
    } else {
      let best = -1;
      for (const c of candidates) {
        if (c > limit) break;
        if (c > start + pageHeightPx * MIN_PAGE_FILL) best = c;
      }
      end = best > start ? best : limit;
    }
    if (end <= start) end = Math.min(canvasHeightPx, start + pageHeightPx);
    pages.push({ startPx: Math.floor(start), endPx: Math.ceil(end) });
    start = end;
  }
  if (pages.length === 0) pages.push({ startPx: 0, endPx: canvasHeightPx });
  return pages;
}

/** Height in mm that a slice occupies on the page when the sheet is scaled to the page width. */
export function sliceHeightMm(slice: PdfPageSlice, canvasWidthPx: number, pageWidthMm: number): number {
  return ((slice.endPx - slice.startPx) * pageWidthMm) / canvasWidthPx;
}

/** Fix 14 R1: where the rows and the table headings of a sheet are, as shares (0 to 1) of its height. */
export interface SheetMeasure { rows: number[]; tables: Array<{ headTop: number; headBottom: number; bottom: number }> }
type Box = { top: number; bottom: number; height: number };
interface Measurable { getBoundingClientRect(): Box; querySelectorAll(q: string): ArrayLike<Measurable>; querySelector(q: string): Measurable | null }
export function measureSheet(root: unknown): SheetMeasure {
  const el = root as Measurable | null; const box = el?.getBoundingClientRect(); if (!el || !box || !(box.height > 0)) return { rows: [], tables: [] };
  const at = (y: number) => (y - box.top) / box.height;
  const rows = Array.from(el.querySelectorAll('tr, [data-doc-block]')).map(x => x.getBoundingClientRect()).filter(r => r.height > 0).map(r => at(r.bottom));
  const tables = Array.from(el.querySelectorAll('table')).flatMap(t => { const head = t.querySelector('thead')?.getBoundingClientRect(); return head && head.height > 0 ? [{ headTop: at(head.top), headBottom: at(head.bottom), bottom: at(t.getBoundingClientRect().bottom) }] : []; });
  return { rows, tables };
}
