/**
 * Fix 15b O1: the Owner screen (Super Admin, Finance, a custom role with finance.view). Phone first: one column of big
 * cards, two columns on a desktop. Every figure comes from lib/ownerView.ts, which reads the desktop's own functions;
 * every card opens its full screen. Approve / Reject use the desktop queue's rule and audit. Nothing is sent: a
 * reminder is copied for the person to paste.
 */
import React, { useMemo } from 'react';
import { ArrowRight, CheckCircle2, XCircle } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { ownerFigures } from '../../lib/ownerView';
import { buildFreeTime } from '../../lib/freeTime';
import { buildActiveFleetContainers } from '../../lib/containerFleet';
import { getFleetShipments } from '../../lib/jobPnl';
import { computeKpiRows } from '../../lib/kpiReport';
import { makeRateFor } from '../../lib/moneyFacts';
import { kpiQuoteRows } from '../../lib/quoteBooking';
import { buildStatement, fyIsoRange, reminderText } from '../../lib/customerStatement';
import { getPrimaryBankAccount } from '../../lib/tenantPrintGate';
import { useCutoffBoard } from '../../lib/useCutoffBoard';
import { useNextSteps } from '../../lib/useNextSteps';
import { useUnbilled } from '../../lib/useUnbilled';
import { copyText, COPY_REFUSED } from '../../lib/copyText';
import { askText } from '../../lib/questionDialog';
import { can, canViewFinancialMetrics, canDecideApproval } from '../../utils/rbac';
import { getSystemDateISO } from '../../utils/systemClock';

const rupees = (n: number) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const plural = (n: number, w: string, many = `${w}s`) => `${n} ${n === 1 ? w : many}`;

const Card: React.FC<{ title: string; open?: () => void; children: React.ReactNode; tag?: string }> = ({ title, open, children, tag }) => (
  <section data-owner-card={tag} className="bg-[#0D1B2E] border border-[#26395A] rounded-xl p-3 sm:p-4 space-y-2 min-w-0">
    <div className="flex items-center justify-between gap-2">
      <h2 className="font-bold text-sm text-[#F4EFE6]">{title}</h2>
      {open && <button type="button" onClick={open} aria-label={`Open ${title}`} className="min-h-[44px] min-w-[44px] -my-2 -mr-2 flex items-center justify-center text-[#E88B2A]"><ArrowRight className="w-4 h-4" /></button>}
    </div>
    {children}
  </section>
);
const Empty = () => <p className="text-xs text-[#A8A299]">Nothing to see yet</p>;

const OwnerPage: React.FC<{ onOpenApprovals?: () => void }> = ({ onOpenApprovals }) => {
  const {
    currentUser, users, invoices, openingBalances, parties, approvalRequests, decideApprovalRequest, firmDetails, shipments, salesQuotations,
    vendorBills, agentTransactions, exchangeRates, ddTariffs, sailings, managedContainers, mbls, hbls, setActiveView, setViewParam, showToast,
  } = useApp();
  const withMoney = can(currentUser, 'finance.view');
  const withMargins = canViewFinancialMetrics(currentUser.role);
  const hasActiveFinanceUser = (users || []).some(u => u.role === 'finance' && u.status === 'active');
  const { board, now } = useCutoffBoard();
  const { steps } = useNextSteps();
  const { data: unbilled } = useUnbilled(withMoney, { toBillOnly: true });
  const fleet = useMemo(() => buildActiveFleetContainers(getFleetShipments(shipments, managedContainers as any[]), managedContainers, ddTariffs, mbls, hbls, sailings as any[]), [shipments, managedContainers, ddTariffs, mbls, hbls, sailings]);
  const freeTime = useMemo(() => buildFreeTime(fleet, shipments, ddTariffs, { sailings: sailings as any[] }), [fleet, shipments, ddTariffs, sailings]);
  const fig = useMemo(() => {
    try {
      return ownerFigures({
        invoices: invoices as any[], openingBalances: openingBalances as any, parties: parties as any[], approvalRequests: (approvalRequests as any[]).filter(r => r.entityType !== 'USER_REQUEST'),
        // Fix 16 2.3: the same rule as the approval inbox (a rate request needs "Approve a rate request", never your own)
        mayDecide: r => canDecideApproval(currentUser, r, { hasActiveFinanceUser }),
        freeTime, board, steps, withMoney,
      }, now);
    } catch (e) { console.warn('The owner screen could not be worked out.', e); return null; }
  }, [invoices, openingBalances, parties, approvalRequests, currentUser, hasActiveFinanceUser, freeTime, board, steps, withMoney, now]);
  const profit = useMemo(() => {
    if (!withMargins) return null;
    try {
      const rows = computeKpiRows(shipments, invoices, kpiQuoteRows(salesQuotations as any[], shipments as any[]) as any, vendorBills, { groupBy: 'month', rateFor: makeRateFor(invoices as any[], exchangeRates as any[]), agentTx: agentTransactions as any[] });
      return rows.find(r => r.key === getSystemDateISO(now).slice(0, 7)) || null;
    } catch { return null; }
  }, [withMargins, shipments, invoices, salesQuotations, vendorBills, exchangeRates, agentTransactions, now]);
  const userRequests = (approvalRequests as any[]).filter(r => r.status === 'Pending' && r.entityType === 'USER_REQUEST' && can(currentUser, 'users.manage')).length;

  const open = (view: string, param?: string) => { setActiveView(view as any); setViewParam(param); };
  const copyReminder = async (name: string, partyId: string) => {
    const today = now;
    const st = buildStatement(invoices as any[], { id: partyId || undefined, name }, fyIsoRange(today), today, openingBalances as any);
    const text = reminderText(st, { name: firmDetails?.legalName || firmDetails?.tradeName || '', bank: getPrimaryBankAccount(firmDetails as any) as any }, today);
    if (!text) { showToast('info', 'Nothing open', `${name} has no open invoice.`); return; }
    if (await copyText(text)) showToast('success', 'Reminder copied', 'Paste it into WhatsApp or an email. Nothing was sent.');
    else showToast('error', 'Not copied', COPY_REFUSED);
  };
  const decide = async (r: any, status: 'Approved' | 'Rejected') => {
    if (status === 'Rejected') {
      const reason = await askText({ title: `Reject ${r.entityReference || 'this request'}?`, message: 'Say why. The person who asked sees it.', confirmLabel: 'Reject', input: { label: 'Reason', initial: '' } });
      if (reason === null) return;
      if (!reason.trim()) { showToast('error', 'Reason needed', 'Write why it is rejected.'); return; }
      decideApprovalRequest(r.id, 'Rejected', reason.trim());
      return;
    }
    decideApprovalRequest(r.id, 'Approved', 'Authorized per policy');
  };

  if (!fig) return <p className="text-sm text-[#A8A299] p-4">Couldn't load the owner screen. The rest of the app works as before.</p>;
  const m = fig.money;
  return (
    <div data-owner-page className="space-y-3 max-w-5xl mx-auto">
      <h1 className="text-xl font-bold text-[#F4EFE6]">Owner</h1>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {m && (
          <Card title="Money received" tag="received" open={() => open('invoicing', 'tab:ledger')}>
            <div className="grid grid-cols-2 gap-2">
              <div><p className="text-[11px] text-[#A8A299]">Today</p><p className="font-mono font-bold text-lg text-[#F4EFE6]">{m.receivedTodayCount ? rupees(m.receivedToday) : '—'}</p></div>
              <div><p className="text-[11px] text-[#A8A299]">This month</p><p className="font-mono font-bold text-lg text-[#F4EFE6]">{m.receivedMonthCount ? rupees(m.receivedMonth) : '—'}</p></div>
            </div>
          </Card>
        )}
        {m && (
          <Card title="Due this week" tag="due" open={() => open('invoicing', 'tab:outstanding')}>
            {m.dueWeekCount ? <p className="text-sm text-[#F4EFE6]"><span className="font-mono font-bold text-lg">{rupees(m.dueWeek)}</span> <span className="text-[#A8A299] text-xs">on {plural(m.dueWeekCount, 'invoice')}</span></p> : <Empty />}
          </Card>
        )}
        {m && (
          <Card title="Top overdue customers" tag="overdue" open={() => open('invoicing', 'tab:outstanding')}>
            {m.topOverdue.length ? (
              <ul className="divide-y divide-[#1C2D4A]">
                {m.topOverdue.map(c => (
                  <li key={c.name} className="flex items-center justify-between gap-2 py-1.5">
                    <button type="button" className="min-h-[44px] text-left min-w-0" onClick={() => open('invoicing', `tab:outstanding|${c.name}`)}>
                      <span className="block text-xs font-semibold text-[#F4EFE6] truncate">{c.name}</span>
                      <span className="block text-[11px] text-rose-300">{rupees(c.overdueINR)} · {plural(c.days, 'day')} late</span>
                    </button>
                    <button type="button" data-owner-reminder onClick={() => copyReminder(c.name, c.partyId)} className="shrink-0 min-h-[44px] px-3 rounded-lg bg-[#16263F] border border-[#26395A] text-[11px] font-semibold text-[#E88B2A]">Copy reminder</button>
                  </li>
                ))}
              </ul>
            ) : <Empty />}
          </Card>
        )}
        <Card title="Approvals waiting" tag="approvals" open={onOpenApprovals}>
          {fig.approvals.length ? (
            <ul className="divide-y divide-[#1C2D4A]">
              {fig.approvals.slice(0, 5).map(r => (
                <li key={r.id} className="py-1.5 space-y-1">
                  <p className="text-xs text-[#F4EFE6]"><strong>{r.ruleTitle || 'Request'}</strong> · {r.entityReference || '—'}</p>
                  <p className="text-[11px] text-[#A8A299]">{r.requestedBy ? `Asked by ${r.requestedBy}` : ''}{r.reason ? ` · ${r.reason}` : ''}</p>
                  <div className="flex gap-2">
                    <button type="button" data-owner-approve onClick={() => decide(r, 'Approved')} className="flex-1 min-h-[44px] rounded-lg bg-emerald-900/60 border border-emerald-700 text-emerald-200 text-xs font-semibold flex items-center justify-center gap-1"><CheckCircle2 className="w-4 h-4" /> Approve</button>
                    <button type="button" data-owner-reject onClick={() => decide(r, 'Rejected')} className="flex-1 min-h-[44px] rounded-lg bg-rose-950/60 border border-rose-800 text-rose-200 text-xs font-semibold flex items-center justify-center gap-1"><XCircle className="w-4 h-4" /> Reject</button>
                  </div>
                </li>
              ))}
            </ul>
          ) : !userRequests ? <Empty /> : null}
          {(fig.approvals.length > 5 || userRequests > 0) && onOpenApprovals && (
            <button type="button" onClick={onOpenApprovals} className="min-h-[44px] text-[11px] font-semibold text-[#E88B2A] hover:underline">
              {userRequests ? `${plural(userRequests, 'new login request')} — open Approvals` : `See all ${fig.approvals.length}`}
            </button>
          )}
        </Card>
        <Card title="Boxes in their last 2 free days" tag="free_time" open={() => open('container_control', 'tab:free_time')}>
          {fig.lastFreeDays.length ? (
            <ul className="space-y-1">
              {fig.lastFreeDays.slice(0, 5).map(r => (
                <li key={r.id}><button type="button" onClick={() => open('container_control', `open:${r.jobId}|${r.box}`)} className="w-full min-h-[44px] text-left px-2.5 py-1.5 rounded-lg bg-[#16263F] border border-[#26395A] text-[11px]">
                  <span className="flex justify-between gap-2"><span className="font-semibold text-[#F4EFE6]">{r.box}</span><span className="text-amber-300">{r.leftText}</span></span>
                  <span className="block text-[#A8A299] truncate">{r.customer || '—'} · {r.jobNo || '—'}</span>
                </button></li>
              ))}
              {fig.lastFreeDays.length > 5 && <li className="text-[11px] text-[#A8A299]">and {fig.lastFreeDays.length - 5} more</li>}
            </ul>
          ) : <Empty />}
        </Card>
        <Card title="Sailing today, jobs not ready" tag="vessels" open={() => open('sailing_hub', 'tab:cutoffs:today')}>
          {fig.vesselsToday.length ? (
            <ul className="space-y-1">
              {fig.vesselsToday.map(v => (
                <li key={v.key}><button type="button" onClick={() => open('sailing_hub', `tab:cutoffs:${v.key}`)} className="w-full min-h-[44px] text-left px-2.5 py-1.5 rounded-lg bg-[#16263F] border border-[#26395A] text-[11px]">
                  <span className="flex justify-between gap-2"><span className="font-semibold text-[#F4EFE6]">{v.name}</span><span className="text-rose-300">{v.notReady.length} of {v.jobs} not ready</span></span>
                  <span className="block text-[#A8A299] truncate">{v.notReady.slice(0, 4).join(', ')}{v.notReady.length > 4 ? ', …' : ''}</span>
                </button></li>
              ))}
            </ul>
          ) : <Empty />}
        </Card>
        {withMoney && (
          <Card title="Money not billed" tag="unbilled" open={() => open('invoicing', 'tab:unbilled')}>
            {unbilled && unbilled.lines.length ? <p className="text-sm text-[#F4EFE6]"><span className="font-mono font-bold text-lg">{rupees(unbilled.toBillINR)}</span> <span className="text-[#A8A299] text-xs">to bill · {plural(unbilled.lines.length, 'item')}</span></p> : <Empty />}
          </Card>
        )}
        {withMargins && (
          <Card title="Profit this month" tag="profit" open={() => open('reports')}>
            {profit && profit.jobs ? <p className="text-sm text-[#F4EFE6]"><span className={`font-mono font-bold text-lg ${profit.grossMarginINR < 0 ? 'text-rose-300' : ''}`}>{rupees(profit.grossMarginINR)}</span> <span className="text-[#A8A299] text-xs">on {plural(profit.jobs, 'job')}{profit.estimateJobs ? ` (${profit.estimateJobs} still estimated)` : ''}</span></p> : <Empty />}
          </Card>
        )}
      </div>
    </div>
  );
};

export default OwnerPage;
