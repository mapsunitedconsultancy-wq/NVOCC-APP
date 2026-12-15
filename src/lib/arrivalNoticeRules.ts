import { checkIec } from './manifestDocs';
import { IgmRecord } from '../types/v4Types';

/**
 * One place that decides which IGM record an arrival notice reads its IGM number / date from:
 * the record that actually holds the HBL comes first; vessel + voyage is only a fallback.
 */
export function findIgmForNotice(
  igmRecords: IgmRecord[],
  notice: { hblNumber?: string; vesselName?: string; voyageNo?: string }
): IgmRecord | undefined {
  const hbl = (notice.hblNumber || '').trim().toUpperCase();
  if (hbl) {
    const byHbl = igmRecords.find(r => (r.consignments || []).some(c => (c.hblNumber || '').trim().toUpperCase() === hbl));
    if (byHbl) return byHbl;
  }
  const vessel = (notice.vesselName || '').trim().toUpperCase();
  const voyage = (notice.voyageNo || '').trim().toUpperCase();
  if (!vessel) return undefined;
  return igmRecords.find(
    r => (r.vesselName || '').toUpperCase() === vessel && (!voyage || (r.voyageNumber || '').toUpperCase() === voyage)
  );
}

/**
 * Arrival notices are for import cargo only. An HBL that belongs to a booking marked
 * Export (or Cross-trade) must not get one. HBLs with no linked booking are import lines
 * coming straight from the inward manifest (IGM), so they are allowed.
 */
export function isImportJobForNotice(
  hblNumber: string,
  hbls: Array<{ hblNumber: string; shipmentId?: string }>,
  shipments: Array<{ id: string; jobType?: string; direction?: string }>
): boolean {
  const hbl = hbls.find(h => h.hblNumber.trim().toUpperCase() === (hblNumber || '').trim().toUpperCase());
  if (!hbl || !hbl.shipmentId) return true;
  const job = shipments.find(s => s.id === hbl.shipmentId);
  if (!job) return true;
  if (job.direction) return job.direction === 'IMPORT';
  return job.jobType === 'Import';
}

/**
 * Why "Issue DO" must NOT be offered on an IGM line. Returns null when the line is fine.
 * A line is blocked when its MBL / HBL / container do not match the records, or when the importer's IEC is missing / not verified.
 */
export function getIssueDoBlockReason(
  line: { isIecVerified?: boolean; consigneeIec?: string },
  matchResult: { matched: boolean; reason: string }
): string | null {
  if (!matchResult.matched) return `Line does not match: ${matchResult.reason}`;
  // Round 11 fix 1 (B7): only an empty or wrongly formatted IEC blocks; a 10-character IEC shown on the line does not
  const iec = checkIec(line.consigneeIec);
  if (iec.flagged) return iec.state === 'missing' ? 'Importer IEC is missing' : 'Importer IEC is wrongly formatted (needs 10 letters/digits)';
  return null;
}

/**
 * ONE answer to "has the arrival notice for this HBL been sent?", used by the IGM page AND the Arrival Notices page.
 * The Arrival Notice record is the source of truth (its status). Only when no notice record exists yet for the HBL
 * do we fall back to the "sent" flag saved on the IGM line.
 */
export function isArrivalNoticeSentForHbl(
  hblNumber: string,
  notices: Array<{ hblNumber: string; status: string }>,
  igmLineSentFlag?: boolean
): boolean {
  const key = (hblNumber || '').trim().toUpperCase();
  const notice = notices.find(n => (n.hblNumber || '').trim().toUpperCase() === key);
  if (notice) return notice.status === 'SENT' || notice.status === 'ACKNOWLEDGED';
  return Boolean(igmLineSentFlag);
}
