/**
 * Fix 11 B6 — ONE way to give a document its number: from the server.
 *
 * `allocateNumber(docType, docDate, ctx)` works out the series (financial year and prefix from the document's OWN date
 * and the company's numbering settings), finds the highest number of that series already used by live records in the
 * workspace (`seedMax`, so the first server number continues after them), asks the server counter
 * (`allocate_doc_number`, fix11.sql A9) for the next number, and returns it formatted exactly as before.
 *
 * Two people issuing at the same moment always get different numbers, because the server hands them out. If the server
 * can't be reached the document is NOT numbered in the browser: the caller saves it as Draft and shows
 * NUMBER_OFFLINE_MESSAGE. There is no browser counter any more.
 *
 * This file is pure (no browser APIs), so the customer-portal Edge Function bundles it too (shipping instructions a
 * customer sends get their SI number the same way).
 */
import {
  buildSeriesNumber,
  buildTypedSeriesNumber,
  extraSeriesPrefix,
  parseSeriesNumber,
  parseTypedSeriesNumber,
  pickSavedCompanyPrefix,
  seriesPrefix,
  type TypedSeriesKind,
} from './invoiceNumbering';
import { buildDoNumber, resolveDoPrefix, resolveDoSeriesBase } from './doJobPicker';
import { generateIndustryHblNumber } from '../utils/equipmentMaster';
import { getCurrentFinancialYear } from '../utils/systemClock';
import { resolveJobPrefix } from './manifestDocs';

/** The document types the server numbers (the names fix11.sql's counter table stores). */
export type DocType =
  | 'INVOICE' | 'CREDIT_NOTE' | 'DEBIT_NOTE' | 'PROFORMA' | 'RECEIPT' | 'QUOTE' | 'JOB' | 'HBL' | 'DO'
  | 'SI' | 'LR' | 'TRIP' | 'VGM' | 'DGD' | 'EGM' | 'IGM'
  // Fix 16: rate request, container release order, empty letter
  | 'RR' | 'CRO' | 'EL';

export const DOC_TYPES: DocType[] = ['INVOICE', 'CREDIT_NOTE', 'DEBIT_NOTE', 'PROFORMA', 'RECEIPT', 'QUOTE', 'JOB', 'HBL', 'DO', 'SI', 'LR', 'TRIP', 'VGM', 'DGD', 'EGM', 'IGM', 'RR', 'CRO', 'EL'];

/**
 * The company prefix rule, the same in the app and in the database (fix11.sql B6 checks invoice numbers against
 * `^[A-Za-z0-9]+/`): letters and digits only. Settings saves only a prefix that passes this.
 */
export const SERIES_PREFIX_PATTERN = /^[A-Za-z0-9]+$/;

export const NUMBER_OFFLINE_MESSAGE = "Couldn't get a number from the server. The document is saved as Draft; issue it again when you're online.";
export const NUMBER_PREFIX_MISSING_MESSAGE = 'Set your company prefix first (Settings > Document Numbering Series, 2 to 4 letters, for example MT).';

export interface NumberingContext {
  /** the company's numbering settings (prefixes, format, old counters) */
  cfg: Record<string, any>;
  /** true for the original demo company (Mapstesting), which keeps its old number formats */
  legacy: boolean;
  /** numbers of the live records of this series already in the workspace (any FY: the plan picks its own) */
  used: string[];
  /** HBL industry format needs the ports */
  polCode?: string;
  fpodCode?: string;
}

export interface SeriesPlan {
  ok: true;
  docType: DocType;
  /** the period the counter runs in: the financial year (calendar year for HBL / job numbers, as printed) */
  fy: string;
  /** the prefix the counter is kept under ('' for the invoice-type series: one running number per year, any prefix) */
  counterPrefix: string;
  /** highest number of this series already used (live records and the old browser counter) */
  seedMax: number;
  format: (seq: number) => string;
}

export type PlanResult = SeriesPlan | { ok: false; error: string };

const clean = (v: unknown) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const asDate = (d: string | Date | undefined | null): Date | undefined => {
  if (!d) return undefined;
  if (d instanceof Date) return isNaN(d.getTime()) ? undefined : d;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d));
  if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  return undefined;
};

/** Financial year (Apr-Mar) of the document's own date, e.g. 31-Mar-2026 -> "25-26". */
export function fyOfDocDate(docDate: string | Date | undefined | null, today?: Date): string {
  const d = asDate(docDate);
  if (d) return getCurrentFinancialYear(d);
  if (typeof docDate === 'string' && docDate.trim()) return getCurrentFinancialYear(docDate);
  return getCurrentFinancialYear(today);
}

const yearTwoDigit = (docDate: string | Date | undefined | null, today?: Date) => {
  const d = asDate(docDate) || today || new Date();
  return String(d.getFullYear()).slice(-2);
};

/** Old browser counters stay a floor (they may already have been printed): the next number is never below them. */
const counterFloor = (cfg: Record<string, any>, nextKey: string, fyKey: string | null, fy: string) => {
  const next = Number(cfg?.[nextKey]);
  if (!Number.isFinite(next) || next <= 1) return 0;
  if (fyKey && cfg?.[fyKey] && cfg[fyKey] !== fy) return 0;
  return next - 1;
};

function typedMax(used: string[], kind: TypedSeriesKind | 'VGM' | 'EGM' | 'DGD' | 'RR' | 'CRO' | 'EL', prefix: string, fy: string): number {
  let max = 0;
  const want = clean(prefix);
  const re = new RegExp(`^(.*?)/?${kind}/(\\d{2}-\\d{2})/(\\d{3,})$`, 'i');
  for (const n of used || []) {
    const m = re.exec(String(n || '').trim());
    if (m && m[2] === fy && clean(m[1]) === want) max = Math.max(max, Number(m[3]));
  }
  return max;
}

const INVOICE_LIKE: Partial<Record<DocType, '' | 'CN' | 'DN' | 'PF'>> = { INVOICE: '', CREDIT_NOTE: 'CN', DEBIT_NOTE: 'DN', PROFORMA: 'PF' };

/** "MT/26-27/0001", "MT/26-27/CN/0001", "MT/26-27/DN/0001", "MT/26-27/PF/0001". */
export function buildInvoiceSeriesNumber(prefix: string, fy: string, seq: number, kind: '' | 'CN' | 'DN' | 'PF'): string {
  if (kind === '' || kind === 'CN') return buildSeriesNumber(prefix, fy, seq, kind === 'CN');
  return `${seriesPrefix(prefix)}/${fy}/${kind}/${String(seq).padStart(4, '0')}`;
}

/** Which invoice-type series a stored number belongs to ('' invoice, CN, DN, PF), or null when it isn't one. */
export function parseInvoiceSeriesNumber(num: string): { prefix: string; fy: string; kind: '' | 'CN' | 'DN' | 'PF'; seq: number } | null {
  const m = /^(.+?)\/(\d{2}-\d{2})\/((CN|DN|PF)\/)?(\d{4,})$/i.exec(String(num || '').trim());
  if (!m) return null;
  return { prefix: m[1], fy: m[2], kind: ((m[4] || '').toUpperCase() as '' | 'CN' | 'DN' | 'PF'), seq: Number(m[5]) };
}

/**
 * The series a new document of this type and date belongs to. Pure, so it is tested.
 * Refused (ok:false) only when a new company has no prefix yet.
 */
export function planSeries(docType: DocType, docDate: string | Date | undefined | null, ctx: NumberingContext, today?: Date): PlanResult {
  const cfg = ctx.cfg || {};
  const fy = fyOfDocDate(docDate, today);
  const used = (ctx.used || []).filter(Boolean);
  const companyPrefix = extraSeriesPrefix(cfg, ctx.legacy);
  const missing = (): PlanResult => ({ ok: false, error: NUMBER_PREFIX_MISSING_MESSAGE });

  const kind = INVOICE_LIKE[docType];
  if (kind !== undefined) {
    const raw = String(cfg.invoicePrefix || '').trim();
    if (!ctx.legacy && !clean(raw)) return missing();
    const prefix = seriesPrefix(raw);
    let max = 0;
    for (const n of used) {
      const p = parseInvoiceSeriesNumber(n);
      // one running number per financial year whatever prefix an older document carried (round 11c A3)
      if (p && p.fy === fy && p.kind === kind) max = Math.max(max, p.seq);
    }
    if (kind === '') max = Math.max(max, counterFloor(cfg, 'invoiceNextSeq', 'invoiceSeqFy', fy));
    if (kind === 'CN') max = Math.max(max, counterFloor(cfg, 'cnNextSeq', 'cnSeqFy', fy));
    return { ok: true, docType, fy, counterPrefix: '', seedMax: max, format: seq => buildInvoiceSeriesNumber(prefix, fy, seq, kind) };
  }

  switch (docType) {
    case 'QUOTE': {
      if (ctx.legacy) {
        const prefix = String(cfg.quotePrefix || '').replace(/\/+$/, '') || 'DOC';
        const max = Math.max(typedMax(used, 'QTN', prefix, fy), counterFloor(cfg, 'quoteNextSeq', null, fy));
        return { ok: true, docType, fy, counterPrefix: clean(prefix), seedMax: max, format: seq => `${prefix}/QTN/${fy}/${String(seq).padStart(3, '0')}` };
      }
      const prefix = String(cfg.quotePrefix || '').replace(/\/+$/, '').trim() || pickSavedCompanyPrefix(cfg);
      if (!clean(prefix)) return missing();
      const max = Math.max(typedMax(used, 'QTN', prefix, fy), counterFloor(cfg, 'quoteNextSeq', 'quoteSeqFy', fy));
      return { ok: true, docType, fy, counterPrefix: clean(prefix), seedMax: max, format: seq => buildTypedSeriesNumber('QTN', prefix, fy, seq) };
    }
    case 'DO': {
      if (ctx.legacy) {
        const base = resolveDoPrefix(cfg, false);
        const re = new RegExp(`^${esc(base)}MUN(\\d+)$`, 'i');
        let max = counterFloor(cfg, 'doNextSeq', null, fy);
        for (const n of used) { const m = re.exec(String(n).trim()); if (m) max = Math.max(max, Number(m[1])); }
        // the demo DO series runs on one counter for all years (as printed today)
        return { ok: true, docType, fy: '', counterPrefix: clean(base), seedMax: max, format: seq => buildDoNumber(cfg, false, seq) };
      }
      const base = resolveDoSeriesBase(cfg);
      if (!clean(base)) return missing();
      const max = Math.max(typedMax(used, 'DO', base, fy), counterFloor(cfg, 'doNextSeq', 'doSeqFy', fy));
      return { ok: true, docType, fy, counterPrefix: clean(base), seedMax: max, format: seq => buildDoNumber(cfg, true, seq, { fy }) };
    }
    case 'HBL': {
      const prefix = clean(cfg.hblPrefix) || (ctx.legacy ? 'DOC' : '');
      if (!prefix) return missing();
      const yy = yearTwoDigit(docDate, today);
      const width = Number(cfg.hblSerialWidth) || 4;
      const mode = cfg.hblFormatMode === 'SIMPLE' ? 'SIMPLE' : 'INDUSTRY';
      // R6: the industry format carries the real ports; never a made-up port code
      if (mode === 'INDUSTRY' && (!clean(ctx.polCode) || !clean(ctx.fpodCode))) {
        return { ok: false, error: "The HBL number needs the job's port of loading and final port of discharge. Fill them in first." };
      }
      const p4 = prefix.slice(0, 4);
      const reIndustry = new RegExp(`^${esc(p4)}[A-Z]{3}[A-Z]{3}${yy}(\\d{${width},})$`, 'i');
      const reSimple = new RegExp(`^${esc(p4)}-HBL-${yy}(\\d{${width},})-\\d+$`, 'i');
      let max = counterFloor(cfg, 'hblNextSeq', null, yy);
      for (const n of used) {
        const v = String(n || '').trim();
        const m = reIndustry.exec(v) || reSimple.exec(v);
        if (m) max = Math.max(max, Number(m[1]));
      }
      return {
        ok: true, docType, fy: yy, counterPrefix: p4, seedMax: max,
        format: seq => generateIndustryHblNumber({ prefix, polCode: ctx.polCode || '', fpodCode: ctx.fpodCode || '', yearTwoDigit: yy, serial: seq, serialWidth: width, mode }),
      };
    }
    case 'JOB': {
      const prefix = ctx.legacy ? resolveJobPrefix(cfg, true) : (pickSavedCompanyPrefix({ ...cfg, docPrefix: cfg.docPrefix || '' }) || '');
      if (!clean(prefix)) return missing();
      const yy = yearTwoDigit(docDate, today);
      const head = `${prefix}-${yy}`;
      let max = 0;
      for (const n of used) {
        const v = String(n || '').trim();
        if (v.toUpperCase().startsWith(head.toUpperCase())) {
          const s = Number(v.slice(head.length));
          if (Number.isFinite(s)) max = Math.max(max, s);
        }
      }
      return { ok: true, docType, fy: yy, counterPrefix: clean(prefix), seedMax: max, format: seq => `${head}${String(seq).padStart(4, '0')}` };
    }
    case 'SI': case 'LR': case 'TRIP': case 'RECEIPT': case 'IGM': {
      const kindName = (docType === 'RECEIPT' ? 'RCPT' : docType) as TypedSeriesKind;
      if (!clean(companyPrefix) && !ctx.legacy) return missing();
      const nextKey = { SI: 'siNextSeq', LR: 'lrNextSeq', TRIP: 'tripNextSeq', RCPT: 'receiptNextSeq', IGM: 'igmNextSeq' }[kindName as 'SI'];
      const fyKey = { SI: 'siSeqFy', LR: 'lrSeqFy', TRIP: 'tripSeqFy', RCPT: 'receiptSeqFy', IGM: 'igmSeqFy' }[kindName as 'SI'];
      const max = Math.max(typedMax(used, kindName, companyPrefix, fy), counterFloor(cfg, nextKey, fyKey, fy));
      return { ok: true, docType, fy, counterPrefix: clean(companyPrefix), seedMax: max, format: seq => buildTypedSeriesNumber(kindName, companyPrefix, fy, seq) };
    }
    // Fix 16: RR / CRO / EL run like VGM: "MT/CRO/26-27/0001"
    case 'VGM': case 'EGM': case 'DGD': case 'RR': case 'CRO': case 'EL': {
      const prefix = clean(companyPrefix) || (ctx.legacy ? 'DOC' : '');
      if (!prefix) return missing();
      const max = typedMax(used, docType, prefix, fy);
      return { ok: true, docType, fy, counterPrefix: prefix, seedMax: max, format: seq => `${prefix}/${docType}/${fy}/${String(seq).padStart(4, '0')}` };
    }
    default:
      return { ok: false, error: `Unknown document type ${docType}.` };
  }
}

/** The server counter call (supabase.rpc('allocate_doc_number', ...) in the app; the service variant in the portal function). */
export type AllocateRpc = (args: { p_tenant_id: string; p_doc_type: string; p_fy: string; p_prefix: string; p_seed_max: number }) => Promise<number>;

export type AllocateResult =
  | { ok: true; number: string; seq: number; docType: DocType; fy: string }
  | { ok: false; error: string; offline: boolean };

/**
 * Get the next number of a series from the server. Never numbers in the browser: when the server can't be reached the
 * result is { ok:false, offline:true, error: NUMBER_OFFLINE_MESSAGE } and the caller saves the document as Draft.
 * A number the workspace already holds is never returned (the server is seeded with the highest one used).
 */
export async function allocateNumber(
  docType: DocType,
  docDate: string | Date | undefined | null,
  ctx: NumberingContext & { tenantKey: string; rpc: AllocateRpc; today?: Date },
): Promise<AllocateResult> {
  const plan = planSeries(docType, docDate, ctx, ctx.today);
  if (!plan.ok) return { ok: false, error: plan.error, offline: false };
  if (!String(ctx.tenantKey || '').trim()) return { ok: false, error: NUMBER_OFFLINE_MESSAGE, offline: true };
  const usedSet = new Set((ctx.used || []).map(n => String(n || '').trim().toUpperCase()));
  let seed = plan.seedMax;
  // a number is never handed out twice: if the server counter is behind a number typed by hand, ask again past it
  for (let attempt = 0; attempt < 5; attempt++) {
    let seq: number;
    try {
      seq = Number(await ctx.rpc({ p_tenant_id: ctx.tenantKey, p_doc_type: docType, p_fy: plan.fy, p_prefix: plan.counterPrefix, p_seed_max: seed }));
    } catch (e: any) {
      const msg = String(e?.message || e || '');
      // a refusal from the server (not a network problem) is shown as it is
      if (/own company|customer login|sign in|document type/i.test(msg)) return { ok: false, error: msg.replace(/^allocate_doc_number:\s*/i, ''), offline: false };
      return { ok: false, error: NUMBER_OFFLINE_MESSAGE, offline: true };
    }
    if (!Number.isFinite(seq) || seq < 1) return { ok: false, error: NUMBER_OFFLINE_MESSAGE, offline: true };
    const number = plan.format(seq);
    if (!usedSet.has(number.toUpperCase())) return { ok: true, number, seq, docType, fy: plan.fy };
    seed = seq;
  }
  return { ok: false, error: NUMBER_OFFLINE_MESSAGE, offline: true };
}

/** Old helpers kept readable for records numbered before fix 11. */
export { parseSeriesNumber, parseTypedSeriesNumber };
