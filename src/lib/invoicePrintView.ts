/**
 * Round 11c (C9): what the invoice print shows in three places that used to be wrong.
 *
 *  - "Weight (VGM)" is the verified gross mass (VGM) of the job: the VGM declarations (the weighed figure when a
 *    weighbridge reading was entered), else the VGM saved on the job's containers. It is never the cargo weight.
 *    No VGM yet -> "VGM not declared yet".
 *  - The "LUT / 0% IGST" chip shows only when the invoice really charges no GST.
 *  - No fixed LUT number: the invoice's own, else the company's own from Settings, else nothing.
 */
type Rec = Record<string, any>;

export function declaredVgmKg(job: Rec | undefined | null, declarations: Rec[]): number {
  if (!job) return 0;
  const mine = (declarations || []).filter(d => d.shipmentId === job.id && d.status !== 'Rejected');
  if (mine.length > 0) {
    // one declaration per container (the latest wins when a container was declared twice)
    const byBox = new Map<string, Rec>();
    for (const d of mine) byBox.set(String(d.containerNumber || d.id), d);
    let total = 0;
    byBox.forEach(d => {
      const weighed = d.method === 'METHOD_1' ? Number(d.weighbridgeReadingKg) : 0;
      total += weighed > 0 ? weighed : Number(d.vgmWeightKg) || 0;
    });
    if (total > 0) return Math.round(total);
  }
  const fromBoxes = (job.containers || []).reduce((s: number, c: Rec) => s + (Number(c.vgmWeight) || 0), 0);
  return fromBoxes > 0 ? Math.round(fromBoxes) : 0;
}

export function invoiceVgmWeightText(job: Rec | undefined | null, declarations: Rec[]): string {
  const kg = declaredVgmKg(job, declarations);
  return kg > 0 ? `${kg.toLocaleString('en-IN')} KG` : 'VGM not declared yet';
}

export function showLutChip(inv: { isExportZeroRated?: boolean; cgstAmount?: number; sgstAmount?: number; igstAmount?: number; cgstTotal?: number; sgstTotal?: number; igstTotal?: number }): boolean {
  if (!inv?.isExportZeroRated) return false;
  const tax = Number(inv.cgstAmount ?? inv.cgstTotal ?? 0) + Number(inv.sgstAmount ?? inv.sgstTotal ?? 0) + Number(inv.igstAmount ?? inv.igstTotal ?? 0);
  return tax === 0;
}

export function lutReference(inv: { lutArn?: string }, firm: { lutNumber?: string } | undefined | null): string {
  return String(inv?.lutArn || firm?.lutNumber || '').trim();
}
