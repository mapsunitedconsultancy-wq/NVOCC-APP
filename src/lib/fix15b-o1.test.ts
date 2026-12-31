/** Fix 15b O1: owner phone screen figures. Run: npx tsx src/lib/fix15b-o1.test.ts */
import { ownerFigures, ownerScreenFor } from './ownerView';
import { paymentLedgerRows } from './invoicePayments';
import { summarizeReceivables } from './invoiceOverdue';
import { partyOutstanding } from './customerStatement';
import { computeKpiRows } from './kpiReport';
import { can } from '../utils/rbac';
import { setTestNow } from './time';
import { getPathForView, getViewForPath } from '../utils/router';

let pass = 0, fail = 0; const ok = (n: string, c: boolean, d?: unknown) => { if (c) pass++; else { fail++; console.log('FAIL', n, d === undefined ? '' : JSON.stringify(d)); } };
const now = new Date('2027-01-15T06:30:00Z'); // 12:00 IST, 15-Jan-2027
setTestNow(now);

const pay = (id: string, date: string, amount: number, reversed = false) => ({ id, receiptNo: id, date, amount, tds: 0, mode: 'NEFT', utr: id, recordedBy: 'x', recordedAt: date, ...(reversed ? { reversed: { at: date, by: 'x', reason: 'r' } } : {}) });
const inv = (id: string, party: string, over: Record<string, unknown>) => ({ id, invoiceNumber: id, invoiceType: 'Tax Invoice', status: 'Issued', billToPartyName: party, invoiceDate: '01-Dec-2026', currency: 'INR', grandTotal: 10000, balanceDue: 10000, ...over });
const invoices: any[] = [
  inv('I1', 'Alpha Foods', { dueDate: '01-Jan-2027', balanceDue: 50000, grandTotal: 60000, payments: [pay('P1', '2027-01-15', 10000)] }),          // 14 days late, paid 10k today
  inv('I2', 'Alpha Foods', { dueDate: '10-Jan-2027', balanceDue: 20000 }),                                                                    // 5 days late
  inv('I3', 'Beta Exports', { dueDate: '20-Jan-2027', balanceDue: 30000, payments: [pay('P2', '2027-01-03', 5000), pay('P3', '2027-01-15', 7000, true)] }), // due in 5 days
  inv('I4', 'Gamma Ltd', { dueDate: '25-Jan-2027', balanceDue: 8000 }),                                                                       // due in 10 days: not this week
  inv('I5', 'Delta Co', { dueDate: '02-Jan-2027', balanceDue: 4000, status: 'Draft' }),                                                     // a draft is not owed
  inv('I6', 'Eps Pvt', { dueDate: '14-Jan-2027', balanceDue: 1000, payments: [pay('P4', '2026-12-31', 500)] }),                             // 1 day late; last year's receipt
];
const board: any[] = [
  { key: 'v1', sailingId: 'S1', vesselName: 'MSC ANNA', voyageNo: '451W', etd: '15-Jan-2027', total: 3, jobs: [{ jobId: 'J1', jobNo: 'MF-1', colour: 'red' }, { jobId: 'J2', jobNo: 'MF-2', colour: 'green' }, { jobId: 'J3', jobNo: 'MF-3', colour: 'amber' }] },
  { key: 'v2', sailingId: 'S2', vesselName: 'EDO', voyageNo: '1E', etd: '16-Jan-2027', total: 1, jobs: [{ jobId: 'J4', jobNo: 'MF-4', colour: 'red' }] },
];
const H = 3600000;
const steps = new Map<string, any>([['J1', { late: true, dueAt: now.getTime() - H }], ['J2', { late: false, dueAt: now.getTime() + 100 * H }], ['J3', { late: false, dueAt: now.getTime() + 5 * H }]]);
const freeTime: any[] = [
  { id: 'f1', box: 'AAAU1', daysLeft: 1 }, { id: 'f2', box: 'BBBU2', daysLeft: 0 }, { id: 'f3', box: 'CCCU3', daysLeft: 2 }, { id: 'f4', box: 'DDDU4', daysLeft: -3 }, { id: 'f5', box: 'EEEU5', daysLeft: null },
];
const approvals: any[] = [
  { id: 'A1', status: 'Pending', requiredRole: 'finance' }, { id: 'A2', status: 'Pending', requiredRole: 'super_admin' }, { id: 'A3', status: 'Approved', requiredRole: 'finance' },
];
const fin = { role: 'finance' };
const f = ownerFigures({ invoices, approvalRequests: approvals, mayDecide: r => can(fin as any, 'approval.decide', { approverRole: r.requiredRole, hasActiveFinanceUser: true }), freeTime, board, steps, withMoney: true }, now);

// each figure = the desktop function's figure
const ledgerToday = paymentLedgerRows(invoices, { from: '2027-01-15', to: '2027-01-15' }).filter(r => !r.payment.reversed).reduce((n, r) => n + r.payment.amount, 0);
ok('received today = the Payment Ledger (reversed left out)', f.money!.receivedToday === ledgerToday && ledgerToday === 10000, f.money);
ok('received this month = the Payment Ledger from the 1st', f.money!.receivedMonth === 15000 && f.money!.receivedMonthCount === 2, f.money);
const rec = summarizeReceivables(invoices, new Date(2027, 0, 15));
ok('due this week: open bills due in the next 7 days (the receivables card\'s bills)', f.money!.dueWeek === 30000 && f.money!.dueWeekCount === 1 && rec.openInvoices.some(i => i.id === 'I3'), f.money);
ok('top overdue: by amount, with the oldest days', f.money!.topOverdue.map(c => `${c.name}:${c.overdueINR}:${c.days}`).join() === 'Alpha Foods:70000:14,Eps Pvt:1000:1', f.money!.topOverdue);
const alpha = partyOutstanding(invoices, { name: 'Alpha Foods' }, new Date(2027, 0, 15));
ok('a customer\'s overdue = the Party page figure (partyOutstanding), overdue part', f.money!.topOverdue[0].overdueINR === Object.values(alpha.groups).flat().filter(r => r.daysPastDue > 0).reduce((n, r) => n + r.balance, 0));
ok('a draft is never counted as owed', !f.money!.topOverdue.some(c => c.name === 'Delta Co'));
ok('approvals: pending ones this login may decide (same rule as the desktop queue)', f.approvals.map(a => a.id).join() === 'A1', f.approvals.map(a => a.id));
ok('boxes in their last 2 free days: 0 or 1 day left, the nearest first', f.lastFreeDays.map(r => r.box).join() === 'BBBU2,AAAU1', f.lastFreeDays.map(r => r.box));
ok('vessels sailing today with jobs not ready (S1 red / amber)', f.vesselsToday.length === 1 && f.vesselsToday[0].notReady.join() === 'MF-1,MF-3' && f.vesselsToday[0].name === 'MSC ANNA 451W', f.vesselsToday);
ok('before Next step has loaded: the board\'s own colours', ownerFigures({ invoices, approvalRequests: [], mayDecide: () => true, freeTime: [], board, steps: null, withMoney: false }, now).vesselsToday[0].notReady.join() === 'MF-1,MF-3');

// roles that can't see money see none of it
const ops = ownerFigures({ invoices, approvalRequests: approvals, mayDecide: () => false, freeTime, board, steps, withMoney: false }, now);
ok('without finance.view: no money at all', ops.money === null);
ok('Owner screen: Super Admin and Finance yes; Operations, Sales and Customer no', ownerScreenFor({ role: 'super_admin' }) && ownerScreenFor({ role: 'finance' }) && !ownerScreenFor({ role: 'operations' }) && !ownerScreenFor({ role: 'sales' }) && !ownerScreenFor({ role: 'customer' }) && !ownerScreenFor(null));

// profit this month = the KPI report's month row (the screen reads computeKpiRows; here only that it is the same call)
const rows = computeKpiRows([], [], [], [], { groupBy: 'month', rateFor: () => 0 } as any);
ok('an empty company: KPI month rows are empty, so the card says "Nothing to see yet"', rows.length === 0);

// empty company
const e = ownerFigures({ invoices: [], approvalRequests: [], mayDecide: () => true, freeTime: [], board: [], steps: new Map(), withMoney: true }, now);
ok('empty company: zeros and empty lists, never NaN', e.money!.receivedToday === 0 && e.money!.receivedMonth === 0 && e.money!.dueWeek === 0 && e.money!.topOverdue.length === 0 && !JSON.stringify(e).includes('NaN'));

setTestNow(null);
// the Owner screen has its own address, so a reload or a bookmark opens it again (found in the T2 click-through)
ok('the Owner screen lives at /owner and /owner opens it', getPathForView('owner') === '/owner' && getViewForPath('/owner').view === 'owner', { path: getPathForView('owner'), view: getViewForPath('/owner') });
console.log(`\nFix 15b O1: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
