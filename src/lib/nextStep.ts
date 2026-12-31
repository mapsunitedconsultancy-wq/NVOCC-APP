/**
 * Fix 15b S1: the ONE next thing to do on a job, by when, and the screen that does it. Pure: the job page, the
 * Shipments list, the Sailing Hub, Today, the morning summary and the Owner screen all call this.
 *
 * It decides nothing new. Every fact comes from the rule that already owns it:
 *  - cut-off items (SI, VGM, DG, SB + LEO, gate-in) and their cut-offs: cutoffBoard.pendingItemsReader (the sailing's
 *    cut-off first, the job's own copy only when the sailing has none)
 *  - document differences: fix 13 B (docMatch.jobsWithDifferencesSailing, passed in as docDifferences)
 *  - "ETD / ETA passed": myTasks.canMarkSailed / canMarkArrived
 *  - "invoice raised": myTasks.isActiveJobInvoice; "payment open / overdue": invoiceOverdue
 *  - arrival notice sent: arrivalNoticeRules.isArrivalNoticeSentForHbl; CSN due: csnPack.csnDueDate
 *  - DO to release: myTasks.dosToRelease; box stages: containerStageSync; free time: containerFleet.fleetRowDnD
 *
 * Export order: booking no > sailing link > SI > VGM > DG > SB + LEO > gate-in > document differences > HBL draft >
 * HBL issued > mark sailed > MBL > sales invoice > payment. Import order: HBL > arrival notice > CSN > mark arrived >
 * invoice > payment > DO > gate-out > empty return. A finished, cancelled or deleted job has no next step (null).
 */
import type { Shipment } from '../types';
import { formatDateStandard, parseStandardDate } from '../utils/systemClock';
import { pendingItemsReader, cutoffText, type CutoffItem, type CutoffState } from './cutoffBoard';
import { canMarkArrived, canMarkSailed, dosToRelease, isActiveJobInvoice } from './myTasks';
import { isOpenReceivable, isInvoiceOverdue } from './invoiceOverdue';
import { isBillableInvoice } from './moneyFacts';
import { isArrivalNoticeSentForHbl } from './arrivalNoticeRules';
import { csnDueDate } from './csnPack';
import { stageIndex } from './containerStageSync';
import { fleetRowDnD } from './containerFleet';
import { findJobSailing } from './sailingKey';
import { isLiveHbl } from './hblAmend';
import { isImportJob } from './importRoute';
import { isArrivedStatus, isPreSailStatus, statusRank, STATUS_RANK } from './jobStatusRank';
import type { JobTab } from './jobTab';

type Rec = Record<string, any>;
const s = (v: unknown) => String(v ?? '').trim();
const live = (r: Rec | null | undefined) => Boolean(r) && !r!.deletedAt && !r!.deleted_at && !r!.deleted;
const HOUR = 3600000;

export type { NextStepKey, NextStep, StatusDot } from './nextStepView';
export { jobStatusDot, nextStepLine, lateCount } from './nextStepView';
import type { NextStep, NextStepKey } from './nextStepView';

export interface NextStepState extends CutoffState {
  mbls?: Rec[];
  invoices?: Rec[];
  deliveryOrders?: Rec[];
  arrivalNotices?: Rec[];
  ddTariffs?: any[];
  /** fix 13 B3: jobId -> number of document differences (docMatch.jobsWithDifferencesSailing) */
  docDifferences?: Record<string, number>;
  /** the status the screens show (useJobTracking().trackingOf(job).status); the stored status when left out */
  statusOf?: (job: Rec) => string;
}

const at = (iso: unknown): number | null => { const v = s(iso); if (!v) return null; const t = parseStandardDate(v).getTime(); return Number.isFinite(t) ? t : null; };
const jobPage = (job: Rec, tab: JobTab = 'overview') => ({ openView: 'shipments', openParam: s(job.id), openTab: tab, recordId: s(job.id) });
const mk = (key: NextStepKey, label: string, due: { at: number | null; text: string }, late: boolean, route: Omit<NextStep, 'key' | 'label' | 'dueAt' | 'dueText' | 'late'>): NextStep =>
  ({ key, label, dueAt: due.at, dueText: due.at === null ? '' : due.text, late, ...route });
const NO_DUE = { at: null, text: '' };
const dateDue = (iso: unknown) => { const t = at(iso); return { at: t, text: t === null ? '' : formatDateStandard(s(iso)) }; };

const ITEM_ORDER: CutoffItem['key'][] = ['si', 'vgm', 'dg', 'sb', 'gate'];
const itemLabel = (i: CutoffItem): string => {
  switch (i.key) {
    case 'si': return /not checked/.test(i.detail) ? 'Check the SI' : 'Get the SI';
    case 'vgm': return /Waiting for the line/.test(i.detail) ? 'Get the VGM accepted by the line' : 'Get the VGM';
    case 'dg': return 'Get the DG approval from the line';
    case 'sb': return i.ask ? `Get the ${i.ask.replace('Shipping bill', 'shipping bill')}` : 'Get the shipping bill and LEO';
    default: return 'Gate in the containers';
  }
};

/** Reads many jobs over one state: every list is indexed once. */
export function nextStepReader(st: NextStepState, now: Date): (job: Shipment | Rec | null | undefined) => NextStep | null {
  const pending = pendingItemsReader(st as CutoffState, now);
  const group = (list: Rec[] | undefined, key: (x: Rec) => string) => {
    const m = new Map<string, Rec[]>();
    for (const x of list || []) { if (!live(x)) continue; const k = key(x); if (!k) continue; const a = m.get(k); if (a) a.push(x); else m.set(k, [x]); }
    return m;
  };
  const hblsByJob = group(st.hbls as Rec[], h => s(h.shipmentId));
  const mblsByJob = group(st.mbls, m => s(m.shipmentId));
  const invByJob = group(st.invoices, i => s(i.shipmentId));
  const dosByJob = group(st.deliveryOrders, d => s(d.shipmentId));
  const boxesByJob = group(st.managedContainers, c => s(c.shipmentId));
  const notices = (st.arrivalNotices || []).filter(live) as Array<{ hblNumber: string; status: string }>;
  const nowMs = now.getTime();
  const sailings = (st.sailings || []) as Rec[];

  return (raw) => {
    if (!raw || !live(raw as Rec)) return null;
    const job = raw as Rec;
    const shown = s(st.statusOf ? st.statusOf(job) : job.status) || s(job.status);
    if (shown === 'cancelled' || s(job.status) === 'cancelled') return null;
    const asShown = { ...job, status: shown } as Shipment;
    const jobId = s(job.id);
    const hbls = (hblsByJob.get(jobId) || []).filter(h => isLiveHbl(h as any));
    const invoices = (invByJob.get(jobId) || []).filter(i => isActiveJobInvoice(i as any, jobId));

    // the money steps, the same for both directions
    const money = (): NextStep | null => {
      if (!invoices.length) return mk('invoice', 'Raise the sales invoice', NO_DUE, false, { ...jobPage(job, 'charges'), action: 'invoice_draft' });
      const drafts = invoices.filter(i => !isBillableInvoice(i));
      if (drafts.length === invoices.length) {
        const d = drafts[0];
        return mk('invoice', `Issue the invoice draft${s(d.invoiceNumber) ? ` ${s(d.invoiceNumber)}` : ''}`, NO_DUE, false, { openView: 'invoicing', openParam: s(d.id), recordId: s(d.id) });
      }
      const open = invoices.filter(i => isOpenReceivable(i as any)).sort((a, b) => s(a.dueDate).localeCompare(s(b.dueDate)));
      if (open.length) {
        const i = open[0];
        return mk('payment', `Collect the payment for ${s(i.invoiceNumber) || 'the invoice'}`, dateDue(i.dueDate), isInvoiceOverdue(i as any, now), { openView: 'invoicing', openParam: s(i.id), recordId: s(i.id) });
      }
      return null;
    };

    if (isImportJob(job as any)) {
      const arrived = isArrivedStatus(shown);
      if (!hbls.length && !s(job.hblNo)) return mk('hbl_draft', 'Add the HBL (the arrival notice needs it)', dateDue(job.eta), false, { openView: 'hbl', recordId: jobId });
      if (!arrived) {
        const numbers = hbls.length ? hbls.map(h => s(h.hblNumber)).filter(Boolean) : [s(job.hblNo)];
        if (numbers.some(n => !isArrivalNoticeSentForHbl(n, notices))) {
          const eta = dateDue(job.eta);
          return mk('arrival_notice', 'Send the arrival notice', eta, eta.at !== null && eta.at < nowMs, { openView: 'arrival_notices', recordId: jobId });
        }
        const noCsn = hbls.find(h => !s(h.csn?.pcin) && !s(h.csn?.filedDate));
        if (noCsn) {
          const due = csnDueDate(s(job.eta));
          const t = due ? due.getTime() : null;
          return mk('csn', `File the CSN for HBL ${s(noCsn.hblNumber)}`, { at: t, text: due ? formatDateStandard(due) : '' }, t !== null && t < nowMs, { openView: 'hbl', openParam: s(noCsn.id), recordId: s(noCsn.id) });
        }
        const can = canMarkArrived(asShown, now);
        return mk('mark_arrived', can ? 'Mark arrived' : 'Mark arrived when it berths', dateDue(job.eta), false, { ...jobPage(job), ...(can ? { action: 'mark_arrived' as const } : {}) });
      }
      const m = money(); if (m) return m;
      const dos = (dosByJob.get(jobId) || []).filter(d => s(d.status) !== 'Cancelled');
      if (!dos.length) return mk('do', 'Issue the DO', NO_DUE, false, { openView: 'delivery_orders', recordId: jobId });
      const toRelease = dosToRelease(dos as any[]);
      if (toRelease.length) return mk('do', `Release the DO ${s(toRelease[0].doNumber)}`.trim(), NO_DUE, false, { openView: 'delivery_orders', openParam: s(toRelease[0].id), recordId: s(toRelease[0].id) });
      if (shown === 'delivered') return null;
      const boxes = (boxesByJob.get(jobId) || []).filter(c => s(c.direction || 'Import').toLowerCase() !== 'export');
      if (!boxes.length) {
        if (!s(job.gateOutDate)) return mk('gate_out', 'Gate out the containers', NO_DUE, false, jobPage(job, 'containers'));
        if (!s(job.emptyReturnDate)) return mk('empty_return', 'Return the empty containers', NO_DUE, false, jobPage(job, 'containers'));
        return null;
      }
      const gateOut = stageIndex('Import', 'GATED OUT'); const returned = stageIndex('Import', 'EMPTY RETURNED');
      const notOut = boxes.find(c => stageIndex('Import', s(c.currentStage)) < gateOut);
      if (notOut) return mk('gate_out', `Gate out ${s(notOut.containerNumber)}`, NO_DUE, false, { openView: 'container_control', openParam: `open:${jobId}|${s(notOut.containerNumber)}`, recordId: s(notOut.id) });
      const notBack = boxes.find(c => stageIndex('Import', s(c.currentStage)) < returned);
      if (notBack) {
        let due: { at: number | null; text: string } = NO_DUE; let late = false;
        try {
          const dd = fleetRowDnD(notBack as any, (st.shipments || []) as any[], st.ddTariffs as any, { sailings, today: now });
          if (dd.clockStarted) { const t = nowMs + Number(dd.hoursRemaining || 0) * HOUR; due = { at: t, text: dd.endDateFormatted || formatDateStandard(new Date(t)) }; late = Number(dd.chargeableDays) > 0; }
        } catch { /* the free-time clock could not be read: the step still shows, without a time */ }
        return mk('empty_return', `Return the empty ${s(notBack.containerNumber)}`, due, late, { openView: 'container_control', openParam: `open:${jobId}|${s(notBack.containerNumber)}`, recordId: s(notBack.id) });
      }
      return null;
    }

    // ── export (and cross-trade) ──
    const preSail = isPreSailStatus(shown) || statusRank(shown) < 0;
    if (preSail) {
      if (!s(job.bookingNo)) return mk('booking', 'Add the booking number', NO_DUE, false, jobPage(job));
      if (!findJobSailing(job, sailings)) return mk('sailing', 'Link the job to its sailing', NO_DUE, false, jobPage(job));
      if (statusRank(shown) < STATUS_RANK.on_vessel) {
        const items = pending(job as Shipment);
        for (const key of ITEM_ORDER) {
          const i = items.find(x => x.key === key);
          if (!i) continue;
          const due = { at: i.cutoffAt, text: cutoffText(i.cutoffRaw) };
          const late = i.state === 'late';
          if (key === 'si') {
            const si = ((st.shippingInstructions || []) as Rec[]).find(x => live(x) && s(x.matchedShipmentId) === jobId);
            return mk('si', itemLabel(i), due, late, si ? { openView: 'shipping_instructions', openParam: `open:${s(si.id)}`, recordId: s(si.id) } : { openView: 'shipping_instructions', recordId: jobId });
          }
          if (key === 'vgm') return mk('vgm', itemLabel(i), due, late, { openView: 'vgm', openParam: jobId, recordId: jobId });
          if (key === 'dg') return mk('dg', itemLabel(i), due, late, { openView: 'dangerous_goods', recordId: jobId });
          if (key === 'sb') return mk('sb', itemLabel(i), due, late, jobPage(job));
          const first = s((job.containers || []).find((c: Rec) => s(c.containerNumber))?.containerNumber);
          return mk('gate', itemLabel(i), due, late, first ? { openView: 'container_control', openParam: `open:${jobId}|${first}`, recordId: jobId } : jobPage(job, 'containers'));
        }
      }
      const differs = Number(st.docDifferences?.[jobId] || 0);
      if (differs > 0) return mk('doc_check', `Fix ${differs} difference${differs === 1 ? '' : 's'} before the draft goes to the line`, NO_DUE, false, jobPage(job, 'doccheck'));
    }
    if (!hbls.length) return mk('hbl_draft', 'Make the HBL draft', NO_DUE, false, { openView: 'hbl', recordId: jobId });
    const draft = hbls.find(h => s(h.status) === 'Draft');
    if (draft) return mk('hbl_issue', `Issue the HBL ${s(draft.hblNumber)}`.trim(), NO_DUE, false, { openView: 'hbl', openParam: s(draft.id), recordId: s(draft.id) });
    if (preSail) {
      const can = canMarkSailed(asShown, now);
      return mk('mark_sailed', can ? 'Mark sailed' : 'Mark sailed when it leaves', dateDue(job.atd || job.etd), false, { ...jobPage(job), ...(can ? { action: 'mark_sailed' as const } : {}) });
    }
    const hasMbl = Boolean(s(job.mblNo)) || (mblsByJob.get(jobId) || []).some(m => s(m.status) !== 'Cancelled' && s(m.mblNumber)) || hbls.some(h => s(h.mblNumber));
    if (!hasMbl) return mk('mbl', 'Record the MBL', NO_DUE, false, { openView: 'mbl', recordId: jobId });
    return money();
  };
}

/** The next step of one job. For many jobs use nextStepReader (one index for all of them). */
export const nextStepFor = (job: Shipment | Rec | null | undefined, st: NextStepState, now: Date): NextStep | null => nextStepReader(st, now)(job);

