/**
 * Round 11 fix 1 (item 7): the Delivery Order form.
 *
 * - A DO is issued for an IMPORT job. The job picker lists import jobs only (never export or cross-trade jobs, and
 *   never deleted ones).
 * - The number hint is the company's OWN next DO number. The demo company keeps its LANDO sample; every other company
 *   sees its own prefix (or just "DO" until it sets one). LANDO is never shown to a non-demo company.
 */
import { isReservedDemoPrefix } from './manifestDocs';

interface JobLike { id: string; jobType?: string; deleted_at?: string }

export function listImportJobs<T extends JobLike>(shipments: T[]): T[] {
  return (shipments || []).filter(s => s.jobType === 'Import' && !s.deleted_at);
}

/** The DO number the app will allocate next. Same rule the data layer uses, so the hint is always honest. */
export function buildDoNumber(cfg: { doPrefix?: string; doNextSeq?: number }, isNewCompany: boolean, seqOverride?: number): string {
  const seq = seqOverride ?? cfg.doNextSeq ?? 1;
  const own = (cfg.doPrefix || '').trim();
  // LANDO / MAPS belong to the demo company; a new company never prints them
  const ownUsable = isNewCompany && isReservedDemoPrefix(own) ? '' : own;
  const prefix = ownUsable || (isNewCompany ? 'DO' : 'LANDO');
  return isNewCompany ? `${prefix}${seq}` : `${prefix}MUN${seq}`;
}

export function doNumberHint(cfg: { doPrefix?: string; doNextSeq?: number }, isNewCompany: boolean): string {
  return isNewCompany ? buildDoNumber(cfg, true) : 'LANDOMUN3632026';
}
