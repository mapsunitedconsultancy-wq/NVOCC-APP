/**
 * Round 11c (C2): the HBL form warns before a second HBL is made for the same job, or for the same shipper and goods.
 * It used to offer the next number on a job that already had an HBL, with no warning.
 */

interface HblLike {
  id?: string;
  hblNumber: string;
  shipmentId?: string;
  shipperName?: string;
  cargoDescription?: string;
  status?: string;
}

export interface ExistingHbl {
  hbl: HblLike;
  reason: 'same-job' | 'same-shipper-and-goods';
}

const norm = (v?: string) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();

/** Open HBLs (not cancelled) that already cover this job, or the same shipper and goods. */
export function findExistingHbls(
  hbls: HblLike[],
  probe: { shipmentId?: string; shipperName?: string; cargoDescription?: string }
): ExistingHbl[] {
  const out: ExistingHbl[] = [];
  const job = String(probe.shipmentId || '').trim();
  const shipper = norm(probe.shipperName);
  const goods = norm(probe.cargoDescription);
  for (const h of hbls || []) {
    if (h.status === 'Cancelled') continue;
    if (job && String(h.shipmentId || '').trim() === job) {
      out.push({ hbl: h, reason: 'same-job' });
    } else if (shipper && goods && norm(h.shipperName) === shipper && norm(h.cargoDescription) === goods) {
      out.push({ hbl: h, reason: 'same-shipper-and-goods' });
    }
  }
  return out;
}

export function duplicateHblWarning(existing: ExistingHbl[], jobId?: string): string {
  if (existing.length === 0) return '';
  const first = existing[0];
  const nums = existing.map(e => e.hbl.hblNumber).join(', ');
  return first.reason === 'same-job'
    ? `Job ${jobId || first.hbl.shipmentId} already has HBL ${nums}. A second HBL is only right for a split shipment or a second consignee.`
    : `HBL ${nums} already covers the same shipper and goods. Check this is not a double entry.`;
}
