/**
 * Fix 11 E4: the DO validity rules, with the same D&D clock as Container Control.
 *  - "Extend validity" needs can(user, 'do.extend') (Finance and Super Admin by default; a custom role can be ticked).
 *  - It is blocked while a box of the DO has D&D days that are due and not billed yet (the D&D invoice comes first),
 *    or while a USD D&D rate has no company USD rate to bill with.
 *  - A new DO's "valid till" starts at the box's free-time end (computeDnD), blank while the clock has not started.
 */
import { can, cannotReason } from '../utils/rbac';
import { computeDnD, type CompanyDdTariff } from './ddTariffs';
import { ddBillingClocks, ddBoxBilling } from './ddInvoice';

type Rec = Record<string, any>;
const up = (v: unknown) => String(v ?? '').replace(/\s+/g, '').toUpperCase();
const inr = (n: number) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export interface DoExtendContext {
  user: Rec | null | undefined;
  shipments: Rec[];
  managedContainers: Rec[];
  ddTariffs?: CompanyDdTariff[];
  invoices: Rec[];
  sailings?: Rec[];
  today?: Date;
}

/** The box record of the DO's job (never another job's record of the same number), else a plain import row. */
function boxRow(doItem: Rec, containerNumber: string, managedContainers: Rec[]): Rec {
  const own = (managedContainers || []).find(m => !m?.deletedAt && up(m?.shipmentId) === up(doItem.shipmentId) && up(m?.containerNumber) === up(containerNumber));
  return own || { id: `${doItem.shipmentId}-${containerNumber}`, shipmentId: doItem.shipmentId, containerNumber, direction: 'Import' };
}

/** Why the DO's validity cannot be extended now; '' when it can. */
export function doExtendProblem(doItem: Rec | null | undefined, ctx: DoExtendContext): string {
  if (!doItem) return 'Delivery order not found.';
  if (!can(ctx.user as any, 'do.extend')) return cannotReason(ctx.user as any, 'do.extend');
  if (doItem.status === 'Delivered' || doItem.status === 'Cancelled') return `This delivery order is ${String(doItem.status).toLowerCase()}.`;
  if (!doItem.shipmentId) return '';
  for (const c of (doItem.containers || []) as Rec[]) {
    const no = String(c?.containerNumber || '').trim();
    if (!no) continue;
    const row = boxRow(doItem, no, ctx.managedContainers);
    const billing = ddBoxBilling(row, ddBillingClocks(row, ctx.shipments, ctx.ddTariffs, { sailings: ctx.sailings, today: ctx.today }), ctx.invoices);
    if (billing.blockedReason) return `${up(no)}: ${billing.blockedReason}`;
    if (billing.toBill > 0) return `${up(no)} has ${inr(billing.toBill)} of D&D not billed yet. Raise the D&D invoice first (Container Control > D&D), then extend.`;
  }
  return '';
}

/** The free-time end (ISO) of one box of an import job: the default "valid till" of a new DO. '' while not known. */
export function doValidTillDefaultIso(job: Rec | null | undefined, containerNumber: string, ctx: { shipments: Rec[]; managedContainers: Rec[]; ddTariffs?: CompanyDdTariff[]; sailings?: Rec[]; today?: Date }): string {
  if (!job || !String(containerNumber || '').trim()) return '';
  const dd = computeDnD(String(job.id), {
    shipments: [job, ...(ctx.shipments || []).filter(s => s?.id !== job.id)] as any,
    managedContainers: (ctx.managedContainers || []) as any,
    containerNumber,
    companyTariffs: ctx.ddTariffs,
    sailings: ctx.sailings || [],
    direction: 'Import Demurrage',
    today: ctx.today,
  });
  return dd.clockStarted && dd.freeDays > 0 && dd.expiryDateISO ? dd.expiryDateISO : '';
}
