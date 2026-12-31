/**
 * Fix 15b O1: the owner's phone screen. Every figure comes from the function the desktop screen uses for it, so the
 * two can never disagree:
 *  - money received: the Payment Ledger rows (paymentLedgerRows), reversed receipts left out, as Invoicing sums them;
 *  - due this week: the open bills of summarizeReceivables (the receivables card) whose due date is in the next 7 days;
 *  - top overdue customers: partyOutstanding (the Party page / Outstanding report figure), overdue part only;
 *  - approvals: the requests this login may decide, by the same can('approval.decide') rule as the desktop queue;
 *  - boxes in their last 2 free days: the Free time rows (buildFreeTime → fleetRowDnD), 0 or 1 day left;
 *  - vessels sailing today with jobs not ready: the cut-off board's vessels, jobs by S1's dot (red / amber);
 *  - money not billed: F2's total; profit this month: the KPI report's month row (computeKpiRows).
 * Pure. Money only with finance.view, profit only with canViewFinancialMetrics (the screen passes both).
 */
import { paymentLedgerRows } from './invoicePayments';
import { summarizeReceivables } from './invoiceOverdue';
import { partyOutstanding, normPartyName } from './customerStatement';
import type { CutoffVessel } from './cutoffBoard';
import type { FreeTimeRow } from './freeTime';
import { jobStatusDot, type NextStep } from './nextStepView';
import { daysBetween, istDayOf } from './time';
import { getSystemDateISO, parseStandardDate } from '../utils/systemClock';
import type { OpeningEntry } from './openingBalances';
import { canAccessModule } from '../utils/rbac';

type Rec = Record<string, any>;
const s = (v: unknown) => String(v ?? '').trim();
const r2 = (n: number) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

export interface OwnerCustomer { name: string; partyId: string; overdueINR: number; days: number }
export interface OwnerVessel { key: string; sailingId: string; name: string; jobs: number; notReady: string[] }
export interface OwnerFigures {
  money: null | {
    receivedToday: number; receivedTodayCount: number; receivedMonth: number; receivedMonthCount: number;
    dueWeek: number; dueWeekCount: number; topOverdue: OwnerCustomer[];
  };
  approvals: Rec[];
  lastFreeDays: FreeTimeRow[];
  vesselsToday: OwnerVessel[];
}

export interface OwnerInput {
  invoices: Rec[]; openingBalances?: OpeningEntry[]; parties?: Rec[];
  approvalRequests: Rec[]; mayDecide: (req: Rec) => boolean;
  freeTime: FreeTimeRow[]; board: CutoffVessel[]; steps: Map<string, NextStep | null> | null;
  withMoney: boolean;
}

export function ownerFigures(x: OwnerInput, now: Date): OwnerFigures {
  const today = istDayOf(now);
  const iso = getSystemDateISO(now);
  let money: OwnerFigures['money'] = null;
  if (x.withMoney) {
    const live = (from: string) => paymentLedgerRows(x.invoices, { from, to: iso }).filter(r => !r.payment.reversed);
    const day = live(iso); const month = live(`${iso.slice(0, 7)}-01`);
    const sum = (rows: ReturnType<typeof live>) => r2(rows.reduce((n, r) => n + (Number(r.payment.amount) || 0), 0));
    const rec = summarizeReceivables(x.invoices as any[], today, x.openingBalances);
    const dueWeek = rec.openInvoices.filter(i => { if (!i.dueDate) return false; const d = daysBetween(today, parseStandardDate(i.dueDate)); return d >= 0 && d <= 6; });
    // one line per customer that has an overdue bill, the figure from partyOutstanding (the Party page's)
    const names = new Map<string, string>();
    for (const i of rec.overdueInvoices) { const k = normPartyName(i.billToPartyName); if (k && !names.has(k)) names.set(k, s(i.billToPartyName)); }
    const partyIdOf = (name: string) => s((x.parties || []).find(p => !p.deleted_at && !p.deletedAt && normPartyName(p.name) === normPartyName(name))?.id);
    const topOverdue: OwnerCustomer[] = [...names.values()].map(name => {
      const partyId = partyIdOf(name);
      const o = partyOutstanding(x.invoices, { id: partyId || undefined, name }, today, x.openingBalances);
      const late = Object.values(o.groups).flat().filter(r => r.daysPastDue > 0);
      return { name, partyId, overdueINR: r2(late.reduce((n, r) => n + r.balance, 0)), days: late.reduce((m, r) => Math.max(m, r.daysPastDue), 0) };
    }).filter(c => c.overdueINR > 0).sort((a, b) => b.overdueINR - a.overdueINR || b.days - a.days || a.name.localeCompare(b.name)).slice(0, 5);
    money = {
      receivedToday: sum(day), receivedTodayCount: day.length, receivedMonth: sum(month), receivedMonthCount: month.length,
      dueWeek: r2(dueWeek.reduce((n, i) => n + Math.max(0, Number(i.balanceDue) || 0), 0)), dueWeekCount: dueWeek.length, topOverdue,
    };
  }
  const approvals = (x.approvalRequests || []).filter(r => r && s(r.status) === 'Pending' && x.mayDecide(r));
  const lastFreeDays = (x.freeTime || []).filter(r => r.daysLeft !== null && r.daysLeft >= 0 && r.daysLeft <= 1)
    .sort((a, b) => (a.daysLeft as number) - (b.daysLeft as number) || a.box.localeCompare(b.box));
  const vesselsToday: OwnerVessel[] = (x.board || []).filter(v => v.etd && !isNaN(parseStandardDate(v.etd).getTime()) && daysBetween(today, parseStandardDate(v.etd)) === 0)
    .map(v => {
      const notReady = v.jobs.filter(j => {
        const step = x.steps?.get(j.jobId);
        return x.steps ? (step ? jobStatusDot(step, now) !== 'green' : false) : j.colour === 'red' || j.colour === 'amber';
      }).map(j => j.jobNo || j.jobId);
      return { key: v.key, sailingId: v.sailingId, name: `${v.vesselName || '—'} ${v.voyageNo || ''}`.trim(), jobs: v.total, notReady };
    }).filter(v => v.notReady.length > 0);
  return { money, approvals, lastFreeDays, vesselsToday };
}

/** Who gets the Owner screen: the one role rule (canAccessModule 'owner': whoever may see the company's money). */
export function ownerScreenFor(user: { role?: string } | null | undefined): boolean {
  return canAccessModule(user?.role, 'owner');
}
