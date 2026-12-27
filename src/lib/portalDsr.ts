/**
 * Fix 13 F4: the customer-portal function's slice plus, per live job, what is pending and how much free time is left, worked
 * out on the server. Only the finished words and days go out: never the VGM, shipping bill, DG or tariff records behind them,
 * and never an amount.
 */
import { buildCustomerPortalSlice as baseSlice, type CustomerPortalSlice } from './customerPortalScope';
import { dsrFactsReader, type DsrFacts } from './dsrFacts';
import { setImportFreeTimeMode } from './ddTariffs';

export function buildCustomerPortalSlice(snapshot: Record<string, any> | null | undefined, partyId: string, opts: { today?: Date } = {}): CustomerPortalSlice & { dsr: Record<string, DsrFacts> } {
  const snap = snapshot || {};
  const slice = baseSlice(snap, partyId, opts);
  const dsr: Record<string, DsrFacts> = {};
  try {
    setImportFreeTimeMode(snap.firmProfile?.importFreeTimeMode);
    const own = new Set(slice.shipmentIds);
    const jobs = (Array.isArray(snap.shipments) ? snap.shipments : []).filter((j: any) => own.has(String(j?.id ?? '').trim()));
    const read = dsrFactsReader({ ...snap, shipments: jobs }, opts.today || new Date());
    for (const j of jobs) { const { pending, freeDaysLeft, freeText } = read(j); dsr[String(j.id).trim()] = { pending, freeDaysLeft, freeText }; }
  } catch (e) { console.warn('portal: status report facts left out', (e as Error)?.message); }
  return { ...slice, dsr };
}
