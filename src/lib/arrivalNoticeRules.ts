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
