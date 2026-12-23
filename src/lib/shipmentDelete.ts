/**
 * A job that already has paper behind it cannot be deleted from the register:
 * invoices, bills, HBL, MBL, delivery orders, VGM or uploaded documents would be left
 * pointing at nothing. The register hides the delete button and shows the reason;
 * the context refuses the same delete, so the rule cannot be bypassed.
 */
export interface ShipmentDeleteContext {
  invoices: ReadonlyArray<{ shipmentId?: string; status?: string }>;
  vendorBills: ReadonlyArray<{ shipmentId?: string }>;
  hbls: ReadonlyArray<{ shipmentId?: string }>;
  mbls: ReadonlyArray<{ shipmentId?: string }>;
  documents: ReadonlyArray<{ shipmentId?: string }>;
  deliveryOrders: ReadonlyArray<{ shipmentId?: string }>;
  vgmDeclarations: ReadonlyArray<{ shipmentId?: string }>;
}

export interface ShipmentDeleteTarget {
  id: string;
}

export function shipmentDeleteLinks(target: ShipmentDeleteTarget, ctx: ShipmentDeleteContext): string[] {
  const id = target.id;
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const out: string[] = [];

  const inv = ctx.invoices.filter(i => i.shipmentId === id).length;
  if (inv > 0) out.push(plural(inv, 'invoice'));

  const bills = ctx.vendorBills.filter(b => b.shipmentId === id).length;
  if (bills > 0) out.push(plural(bills, 'vendor bill'));

  // Real HBL / MBL records only: a new job carries a pre-generated HBL number that is not a document yet
  const hbl = ctx.hbls.filter(h => h.shipmentId === id).length;
  if (hbl > 0) out.push(hbl > 1 ? `${hbl} HBLs` : 'an HBL');

  const mbl = ctx.mbls.filter(m => m.shipmentId === id).length;
  if (mbl > 0) out.push(mbl > 1 ? `${mbl} MBLs` : 'an MBL');

  const docs = ctx.documents.filter(d => d.shipmentId === id && !(d as any).deleted).length;
  if (docs > 0) out.push(plural(docs, 'document'));

  const dos = ctx.deliveryOrders.filter(d => d.shipmentId === id).length;
  if (dos > 0) out.push(plural(dos, 'delivery order'));

  const vgm = ctx.vgmDeclarations.filter(v => v.shipmentId === id).length;
  if (vgm > 0) out.push(plural(vgm, 'VGM declaration'));

  return out;
}

/** Reason the job cannot be deleted, or '' when it is safe to delete. */
export function shipmentDeleteBlockReason(target: ShipmentDeleteTarget, ctx: ShipmentDeleteContext): string {
  const links = shipmentDeleteLinks(target, ctx);
  return links.length ? `Cannot delete: this job has ${links.join(', ')}. Cancel the job instead.` : '';
}
