/**
 * Round 11 fix 1 (item 7): the Delivery Order form.
 *
 * - A DO is issued for an IMPORT job. The job picker lists import jobs only (never export or cross-trade jobs, and
 *   never deleted ones).
 * - The number hint is the company's OWN next DO number. The demo company keeps its LANDO sample; every other company
 *   sees its own prefix (or just "DO" until it sets one). LANDO is never shown to a non-demo company.
 */
import { isReservedDemoPrefix, resolveDocPrefix } from './manifestDocs';
import { buildTypedSeriesNumber, nextTypedSeq, pickSavedCompanyPrefix, stripDoSuffix } from './invoiceNumbering';
import { getCurrentFinancialYear } from '../utils/systemClock';

interface JobLike { id: string; jobType?: string; deleted_at?: string }

export function listImportJobs<T extends JobLike>(shipments: T[]): T[] {
  return (shipments || []).filter(s => s.jobType === 'Import' && !s.deleted_at);
}

/**
 * The prefix a company's DO numbers carry.
 * - Demo company: its own DO prefix, else LANDO.
 * - Any other company: its own DO prefix when it is really its own; if that is empty or an inherited demo
 *   prefix (LANDO, MAPS, MAPSDO ...) the company's document prefix (the one VGM / EGM / IGM use) + "DO";
 *   plain "DO" until the company has set a prefix. Round 11c (B6): a company with the document prefix DOC must
 *   not see "MAPSDO1" while its VGM / EGM / IGM say DOC.
 */
export function resolveDoPrefix(
  cfg: { doPrefix?: string; docPrefix?: string },
  isNewCompany: boolean
): string {
  const own = (cfg.doPrefix || '').trim();
  if (!isNewCompany) return own || 'LANDO';
  if (own && !isReservedDemoPrefix(own)) return own;
  const company = resolveDocPrefix({ docPrefix: cfg.docPrefix }, false);
  return company ? `${company}DO` : 'DO';
}

/**
 * R6: the company base of the DO series, e.g. "MT" for "MT/DO/26-27/0001". It is the DO prefix saved in Settings (a
 * trailing "DO" is dropped), else the company's saved invoice / quote / HBL / document prefix. Never made from the name.
 */
export function resolveDoSeriesBase(
  cfg: { doPrefix?: string; docPrefix?: string; invoicePrefix?: string; quotePrefix?: string; hblPrefix?: string }
): string {
  const fromDo = isReservedDemoPrefix(cfg.doPrefix) ? '' : stripDoSuffix(cfg.doPrefix);
  if (fromDo && !isReservedDemoPrefix(fromDo)) return fromDo;
  return pickSavedCompanyPrefix(cfg);
}

/** The DO number the app will allocate next. Same rule the data layer uses, so the hint is always honest. */
export function buildDoNumber(
  cfg: { doPrefix?: string; docPrefix?: string; invoicePrefix?: string; quotePrefix?: string; hblPrefix?: string; doNextSeq?: number; doSeqFy?: string },
  isNewCompany: boolean,
  seqOverride?: number,
  opts?: { fy?: string; usedNumbers?: string[] }
): string {
  if (!isNewCompany) {
    const seq = seqOverride ?? cfg.doNextSeq ?? 1;
    return `${resolveDoPrefix(cfg, false)}MUN${seq}`;
  }
  // One series per financial year: MT/DO/26-27/0001 (a new financial year starts again at 0001)
  const fy = opts?.fy || getCurrentFinancialYear();
  const base = resolveDoSeriesBase(cfg);
  const seq = seqOverride ?? nextTypedSeq(opts?.usedNumbers || [], 'DO', base, fy, cfg.doNextSeq, cfg.doSeqFy);
  return buildTypedSeriesNumber('DO', base, fy, seq);
}

export function doNumberHint(
  cfg: { doPrefix?: string; docPrefix?: string; invoicePrefix?: string; quotePrefix?: string; hblPrefix?: string; doNextSeq?: number; doSeqFy?: string },
  isNewCompany: boolean,
  usedNumbers?: string[]
): string {
  return buildDoNumber(cfg, isNewCompany, undefined, { usedNumbers });
}
