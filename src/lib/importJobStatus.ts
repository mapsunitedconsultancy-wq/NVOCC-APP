/**
 * Round 11c fix 4 (C5): an import job moves to "DO Issued" when its Delivery Order is issued and to "Delivered" when the DO is
 * marked delivered. The DO is matched to the job by job id, then by the HBL / MBL number, so a DO saved without a job link
 * (or issued before this rule existed) still moves the job. Nothing is deleted; a job only moves forward.
 */
type Rec = Record<string, any>;

const up = (v: unknown) => String(v ?? '').trim().toUpperCase();

/** The live Delivery Orders that belong to a job. */
export function deliveryOrdersForJob(job: Rec, deliveryOrders: Rec[]): Rec[] {
  const hbl = up(job.hblNo);
  const mbl = up(job.mblNo);
  return (deliveryOrders || []).filter(d =>
    d.status !== 'Cancelled' &&
    ((d.shipmentId && d.shipmentId === job.id) ||
      (hbl && up(d.blNumber) === hbl) ||
      (mbl && up(d.mblNumber) === mbl && !d.shipmentId))
  );
}

/** What to change on an import job, or null when it already agrees with its Delivery Orders. */
export function reconcileImportJobStatus(job: Rec, deliveryOrders: Rec[]): Rec | null {
  const isImport = job.jobType === 'Import' || up(job.direction) === 'IMPORT';
  if (!isImport || job.deleted_at || job.status === 'cancelled') return null;
  const mine = deliveryOrdersForJob(job, deliveryOrders);
  if (mine.length === 0) return null;
  const delivered = mine.find(d => d.status === 'Delivered');
  if (delivered) {
    return job.status === 'delivered' ? null : { status: 'delivered', statusLabel: 'Delivered', doNumber: job.doNumber || delivered.doNumber, doStatus: 'Issued' };
  }
  const issued = mine.find(d => d.status === 'Issued' || d.status === 'Expired');
  if (issued && job.status !== 'delivered' && job.status !== 'destination_cfs') {
    return { status: 'destination_cfs', statusLabel: 'DO Issued', doNumber: job.doNumber || issued.doNumber, doStatus: 'Issued', doIssuedAt: job.doIssuedAt || new Date().toISOString() };
  }
  return null;
}
