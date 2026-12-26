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
import { fleetRowDnD } from './containerFleet';
import { statusRank, STATUS_RANK } from './jobStatusRank';

type Rec = Record<string, any>;

const CUTOFF_KEYS = ['cyCutoff', 'siCutoff', 'vgmCutoff', 'docCutoff'];

export function jobAttentionReasons(
  job: Rec,
  ctx: {
    hbls: Rec[]; invoices: Rec[]; containers: Rec[]; now: Date; today: Date;
    /** Fix 11 C1: the status the screens show (trackingOf / effectiveJobStatus); the stored one when not given */
    shownStatus?: string;
    /** Fix 11 C9: the facts the one D&D clock needs (sailings, company tariffs, all jobs) */
    sailings?: Rec[]; ddTariffs?: Rec[]; shipments?: Rec[];
  }
): string[] {
  const out: string[] = [];
  const shown = String(ctx.shownStatus || job.status || '');
  if (job.deleted_at || job.deletedAt || shown === 'cancelled' || shown === 'delivered') return out;

  if (job.creditCheckStatus === 'Credit Hold' || String(job.statusLabel || '').toLowerCase() === 'credit hold') out.push('Credit hold');

  const docs = docCompleteness(job, { hbls: ctx.hbls, invoices: ctx.invoices });
  if (docs.count < docs.total) out.push(`Documents ${docs.count}/${docs.total}`);

  const isImport = String(job.jobType || '').toLowerCase() === 'import' || String(job.direction || '').toLowerCase() === 'import';
  if (!isImport && statusRank(shown) < STATUS_RANK.sailed) {
    for (const key of CUTOFF_KEYS) {
      const dt = parseCutoffDateTime(job[key]);
      if (!dt) continue;
      const diff = dt.getTime() - ctx.now.getTime();
      if (diff > 0 && diff <= 48 * 3_600_000) { out.push('Cut-off within 48 h'); break; }
    }
  }

  // D&D free time ending within 3 days: only for a clock that has really started (computeDnD, the one D&D rule)
  const boxes = (ctx.containers || []).filter(c => c.shipmentId === job.id && !c.deletedAt);
  const ddSoon = boxes.some(c => {
    // Fix 11 C9: the same per-box clock as Container Control (box number, sailing, company tariffs, carrier of the box)
    const dd = fleetRowDnD(c as any, (ctx.shipments || [job]) as any, ctx.ddTariffs as any, { sailings: ctx.sailings, today: ctx.today });
    return dd.clockStarted && !dd.isClosed && dd.daysRemaining <= 3;
  });
  if (ddSoon) out.push('D&D free time ending');

  if ((ctx.invoices || []).some(i => i.shipmentId === job.id && isInvoiceOverdue(i as any, ctx.today))) out.push('Invoice past due');
  return out;
}
