/**
 * Fix 15b S1: React glue for nextStep. The job page, Shipments list, Sailing Hub and Today read the same steps, computed
 * once per data change (and once a minute, so "due in" stays true), never inside a row.
 *
 * X6: if the calculation throws, the screens keep their old look and show "Couldn't load next step"; nothing else
 * waits on it. The logic loads the first time a screen needs it (useLib), so the app opens as fast as before.
 */
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useApp } from '../context/AppContext';
import type { NextStepState } from './nextStep';
import type { NextStep } from './nextStepView';
import { useCutoffState, useMinute } from './useCutoffBoard';
import { useDocMatch } from './useDocMatch';
import { useJobTracking } from './useJobTracking';
import { useLib } from './useLib';
import { requestJobTab } from './jobTab';
import { useAfterPaint } from './useAfterPaint';

const loadNextStep = () => import('./nextStep');
export type NextStepLib = typeof import('./nextStep');

/**
 * `onlyJob`: the job page needs the document check of one job only (fix 15b X3: not all 1,000). `enabled` false
 * leaves the document check out until the screen has been drawn.
 */
export function useNextStepState(opts: { onlyJob?: any; enabled?: boolean } = {}): NextStepState {
  const { onlyJob, enabled = true } = opts;
  const cut = useCutoffState();
  const { mbls, invoices, deliveryOrders, arrivalNotices, ddTariffs } = useApp();
  const { trackingOf } = useJobTracking();
  const { state: docState, match, lib: docLib } = useDocMatch();
  const now = useMinute();
  const docDifferences = useMemo(() => {
    if (!docLib || !enabled) return undefined;
    try {
      const out: Record<string, number> = {};
      // one job's entry does not depend on the others, so the job page reads its own job only
      const st = onlyJob ? { ...docState, shipments: [onlyJob] } : docState;
      for (const x of docLib.jobsWithDifferencesSailing(st, match, now)) out[x.jobId] = x.differs;
      return out;
    } catch (e) { console.warn('Document differences could not be read for the next step.', e); return undefined; }
  }, [docLib, docState, match, now, onlyJob, enabled]);
  return useMemo(() => ({
    ...cut, mbls: mbls as any[], invoices: invoices as any[], deliveryOrders: deliveryOrders as any[], arrivalNotices: arrivalNotices as any[],
    ddTariffs: ddTariffs as any[], docDifferences, statusOf: (job: any) => trackingOf(job).status,
  }), [cut, mbls, invoices, deliveryOrders, arrivalNotices, ddTariffs, docDifferences, trackingOf]);
}

/**
 * Every live job's next step, in one pass. `steps` is null until the logic has loaded, or when it failed (`failed`).
 */
export function useNextSteps(): { steps: Map<string, NextStep | null> | null; failed: boolean; now: Date; lib: NextStepLib | null } {
  const lib = useLib(loadNextStep);
  const painted = useAfterPaint(); // X3: the list is drawn first; the column fills in a moment later
  const st = useNextStepState({ enabled: painted });
  const now = useMinute();
  const result = useMemo(() => {
    if (!lib || !painted) return { steps: null, failed: false, error: '' };
    try {
      const read = lib.nextStepReader(st, now);
      const steps = new Map<string, NextStep | null>();
      for (const job of st.shipments || []) steps.set(job.id, read(job));
      return { steps, failed: false, error: '' };
    } catch (e: any) {
      console.warn('The next step could not be worked out.', e);
      return { steps: null, failed: true, error: String(e?.message || e) };
    }
  }, [lib, st, now, painted]);
  useFailureAudit(result.failed, result.error);
  return { steps: result.steps, failed: result.failed, now, lib };
}

/** The next step of one job (the job page): the same reader, one job read. */
export function useNextStepOf(job: any): { step: NextStep | null; loading: boolean; failed: boolean; now: Date } {
  const lib = useLib(loadNextStep);
  const painted = useAfterPaint(); // X3: the job page is drawn first; the line fills in a moment later
  const st = useNextStepState({ onlyJob: job, enabled: painted });
  const now = useMinute();
  const result = useMemo(() => {
    if (!lib || !job || !painted) return { step: null, failed: false, error: '' };
    try { return { step: lib.nextStepReader(st, now)(job), failed: false, error: '' }; }
    catch (e: any) { console.warn('The next step could not be worked out.', e); return { step: null, failed: true, error: String(e?.message || e) }; }
  }, [lib, st, now, job, painted]);
  useFailureAudit(result.failed, result.error);
  return { step: result.step, loading: !lib || !painted, failed: result.failed, now };
}

/** One audit line the first time a calculation fails on this screen (R13 / X6). */
function useFailureAudit(failed: boolean, error: string) {
  const { addAuditLog } = useApp();
  const said = useRef(false);
  useEffect(() => {
    if (!failed || said.current) return;
    said.current = true;
    try { addAuditLog('Next step not shown', 'System', 'next-step', `The next step could not be worked out on this screen; the screen was shown without it. ${error}`.trim()); } catch { /* the audit is best effort */ }
  }, [failed, error, addAuditLog]);
}

/** Opens the screen of a step. `actions` are the job page's own one-tap dialogs (Mark sailed / Mark arrived). */
export function useOpenStep(actions: Partial<Record<'mark_sailed' | 'mark_arrived', () => void>> = {}) {
  const { setActiveView, setViewParam, openJobInvoice } = useApp();
  const ref = useRef(actions); ref.current = actions;
  return useCallback((step: NextStep) => {
    if (step.action === 'invoice_draft') { openJobInvoice(step.recordId); return; }
    const own = step.action ? ref.current[step.action] : undefined;
    if (own) { own(); return; }
    if (step.openView === 'shipments' && step.openTab && step.openParam) requestJobTab(step.openParam, step.openTab);
    setActiveView(step.openView as any);
    setViewParam(step.openParam);
  }, [setActiveView, setViewParam, openJobInvoice]);
}
