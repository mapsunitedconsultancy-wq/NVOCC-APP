/**
 * Round 11c fix 5 (A4): why a live job "Needs Attention". The dashboard chip filters the list with this, using the rules the
 * app already shows elsewhere:
 *   credit hold, missing documents, an export cut-off within 48 hours, D&D free time ending within 3 days,
 *   and an unpaid invoice past its due date.
 * Only jobs with at least one reason are listed; the reasons are returned so the card can say why.
 */
import { docCompleteness } from './dashboardView';
import { parseCutoffDateTime } from './time';
import { isInvoiceOverdue } from './invoiceOverdue';
import { computeDnD } from './ddTariffs';

type Rec = Record<string, any>;

const CUTOFF_KEYS = ['cyCutoff', 'siCutoff', 'vgmCutoff', 'docCutoff'];

export function jobAttentionReasons(
  job: Rec,
  ctx: { hbls: Rec[]; invoices: Rec[]; containers: Rec[]; now: Date; today: Date }
): string[] {
  const out: string[] = [];
  if (job.deleted_at || job.status === 'cancelled' || job.status === 'delivered') return out;

  if (job.creditCheckStatus === 'Credit Hold' || String(job.statusLabel || '').toLowerCase() === 'credit hold') out.push('Credit hold');

  const docs = docCompleteness(job, { hbls: ctx.hbls, invoices: ctx.invoices });
  if (docs.count < docs.total) out.push(`Documents ${docs.count}/${docs.total}`);

  const isImport = String(job.jobType || '').toLowerCase() === 'import' || String(job.direction || '').toLowerCase() === 'import';
  if (!isImport && job.status !== 'sailed' && job.status !== 'discharged') {
    for (const key of CUTOFF_KEYS) {
      const dt = parseCutoffDateTime(job[key]);
      if (!dt) continue;
      const diff = dt.getTime() - ctx.now.getTime();
      if (diff > 0 && diff <= 48 * 3_600_000) { out.push('Cut-off within 48 h'); break; }
    }
  }

  // D&D free time ending within 3 days: only for a clock that has really started (computeDnD, the one D&D rule)
  const boxes = (ctx.containers || []).filter(c => c.shipmentId === job.id);
  const ddSoon = boxes.some(c => {
    const dd = computeDnD(job.id, { shipments: [job as any], managedContainers: [c as any], today: ctx.today });
    return dd.clockStarted && !dd.isClosed && dd.daysRemaining <= 3;
  });
  if (ddSoon) out.push('D&D free time ending');

  if ((ctx.invoices || []).some(i => i.shipmentId === job.id && isInvoiceOverdue(i as any, ctx.today))) out.push('Invoice past due');
  return out;
}
