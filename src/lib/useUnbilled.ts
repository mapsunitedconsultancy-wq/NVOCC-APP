/**
 * Fix 15b F2: React glue for unbilled.ts. Invoicing > Money not billed, the Today line and the Owner screen read the
 * same list, worked out once per data change. The logic loads the first time a screen needs it. Only for a login with
 * finance.view (the screens check it); cost-above-sell lines only with canViewFinancialMetrics.
 * X6: if the calculation throws, the screen shows "Couldn't load money not billed" and everything else works.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useApp } from '../context/AppContext';
import { buildActiveFleetContainers } from './containerFleet';
import { makeRateFor } from './moneyFacts';
import { useJobTracking } from './useJobTracking';
import { useLib } from './useLib';
import { canViewFinancialMetrics } from '../utils/rbac';
import { getSystemDate } from '../utils/systemClock';
import type { UnbilledSummary } from './unbilled';

const loadUnbilled = () => import('./unbilled');

/** `toBillOnly`: only what is still to bill (Today, the morning summary, the Owner screen); the Invoicing tab reads all. */
export function useUnbilled(enabled: boolean, opts: { toBillOnly?: boolean } = {}): { data: UnbilledSummary | null; failed: boolean; fleet: any[] } {
  const toBillOnly = Boolean(opts.toBillOnly);
  const lib = useLib(loadUnbilled);
  const { shipments, invoices, vendorBills, deliveryOrders, managedContainers, ddTariffs, mbls, hbls, sailings, exchangeRates, agentTransactions, currentUser, addAuditLog } = useApp();
  const { trackingOf } = useJobTracking();
  const fleet = useMemo(() => {
    if (!enabled) return [];
    const jobs = (shipments as any[]).filter(s => !s.deleted_at && !s.deletedAt && String(s.status || '').toLowerCase() !== 'cancelled');
    return buildActiveFleetContainers(jobs as any, managedContainers, ddTariffs as any, mbls as any[], hbls as any[], sailings as any[]) as any[];
  }, [enabled, shipments, managedContainers, ddTariffs, mbls, hbls, sailings]);
  const withMargins = canViewFinancialMetrics(currentUser?.role);
  const result = useMemo(() => {
    if (!enabled || !lib) return { data: null, failed: false, error: '' };
    try {
      const data = lib.unbilledLines({
        shipments: shipments as any[], invoices: invoices as any[], vendorBills: vendorBills as any[], deliveryOrders: deliveryOrders as any[],
        fleet, ddTariffs, sailings: sailings as any[], rateFor: makeRateFor(invoices as any[], exchangeRates as any[]), withMargins,
        statusOf: (j: any) => trackingOf(j).status, agentTx: agentTransactions as any[], toBillOnly,
      }, getSystemDate());
      return { data, failed: false, error: '' };
    } catch (e: any) {
      console.warn('Money not billed could not be worked out.', e);
      return { data: null, failed: true, error: String(e?.message || e) };
    }
  }, [enabled, lib, shipments, invoices, vendorBills, deliveryOrders, fleet, ddTariffs, sailings, exchangeRates, withMargins, trackingOf, agentTransactions, toBillOnly]);
  const said = useRef(false);
  useEffect(() => {
    if (!result.failed || said.current) return;
    said.current = true;
    try { addAuditLog('Money not billed not shown', 'System', 'unbilled', `Money not billed could not be worked out; the screen was shown without it. ${result.error}`.trim()); } catch { /* best effort */ }
  }, [result.failed, result.error, addAuditLog]);
  return { data: result.data, failed: result.failed, fleet };
}
