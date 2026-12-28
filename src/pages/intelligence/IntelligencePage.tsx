import React from 'react';
import { useApp } from '../../context/AppContext';
import { Activity, ArrowRight } from 'lucide-react';
import { computeJobPnl, getActiveTelemetry, getFleetShipments } from '../../lib/jobPnl';
import { isBehindVoyageJob, validateCutoffsBeforeEtd } from '../../lib/time';
import { buildActiveFleetContainers, fleetRowDnD } from '../../lib/containerFleet';
import { makeRateFor } from '../../lib/moneyFacts';
import { formatINR } from '../../utils/formatters';

import { getOverdueInvoices } from '../../lib/invoiceOverdue';
import { useJobTracking } from '../../lib/useJobTracking';

export const IntelligencePage: React.FC = () => {
  const { setActiveView, setViewParam, shipments, sailings, invoices, openingBalances, vendorBills, firmDetails, managedContainers, ddTariffs, mbls, hbls, vgmDeclarations, exchangeRates, agentTransactions } = useApp();
  // Fix 11 F1: the company rate function (no built-in rate)
  const rateFor = makeRateFor(invoices as any[], exchangeRates as any[]);

  const { trackingOf } = useJobTracking();
  const { activeShipments, activeShipmentsCount, activeContainersCount } = getActiveTelemetry(shipments);
  // B14: same predicate as the Dashboard so both show one count of "pre-sail on a departed voyage".
  const behindVoyage = activeShipments.filter(s => isBehindVoyageJob({ ...s, status: trackingOf(s).status } as any, sailings)); // Fix 11 C1
  const overdueInvoices = getOverdueInvoices(invoices, undefined, openingBalances);
  const overdueAmount = overdueInvoices.reduce((s, i) => s + i.balanceDue, 0);
  const cutoffConflicts = activeShipments.filter(
    s => validateCutoffsBeforeEtd(s.etd, { cyCutoff: s.cyCutoff, siCutoff: s.siCutoff, vgmCutoff: s.vgmCutoff, docCutoff: s.docCutoff }).length > 0
  );
  // Fix 11 C9: per box, with the box record, the sailing and the company's own D&D rates: the same clock as Container
  // Control (fleetRowDnD), one row per job (its box with the most accrued)
  const fleet = buildActiveFleetContainers(getFleetShipments(shipments, managedContainers as any[]), managedContainers, ddTariffs, mbls, hbls, sailings as any[], { vgms: vgmDeclarations as any[] }); // Fix 11 E6
  const dndByJob = new Map<string, { job: any; dd: any }>();
  for (const row of fleet) {
    const dd = fleetRowDnD(row as any, shipments as any[], ddTariffs as any, { sailings: sailings as any[] });
    if (!(dd.accruedChargesINR > 0 || dd.status === 'WATCH' || dd.status === 'CRITICAL')) continue;
    const job = shipments.find(s => s.id === row.shipmentId);
    if (!job) continue;
    const prev = dndByJob.get(job.id);
    if (!prev || dd.accruedChargesINR > prev.dd.accruedChargesINR) dndByJob.set(job.id, { job, dd });
  }
  const dndRisks = [...dndByJob.values()];

  const livePnlTotals = shipments.reduce(
    (acc, s) => {
      const p = computeJobPnl(s, invoices, vendorBills, rateFor, { agentTx: agentTransactions as any[] });
      // D7: a job whose invoices are all credited (not billed again) is left out of the margin totals
      if (p.awaitingRebill) return { ...acc, rebill: acc.rebill + 1 };
      return { rev: acc.rev + p.totalRevenueINR, margin: acc.margin + p.marginINR, rebill: acc.rebill };
    },
    { rev: 0, margin: 0, rebill: 0 }
  );

  const insights = [
    ...(behindVoyage.length > 0
      ? [{
          id: 'ins-voyage-sync',
          type: 'Voyage Schedule Sync',
          severity: 'critical' as const,
          title: `${behindVoyage.length} active ${behindVoyage.length === 1 ? 'job shows' : 'jobs show'} pre-sail status after linked voyage departure`,
          description: `Jobs ${behindVoyage.map(j => j.id).join(', ')} are still in pre-sail stage even though their assigned vessel/voyage has departed. Sync status to Sailed and record ATD.`,
          action: 'Open Affected Job',
          targetView: 'shipments',
          targetParam: behindVoyage[0].id
        }]
      : []),
    ...(dndRisks.length > 0
      ? [{
          id: 'ins-dnd-risk',
          type: 'Demurrage & Detention Watch',
          severity: 'critical' as const,
          title: `${dndRisks.length} active ${dndRisks.length === 1 ? 'shipment' : 'shipments'} approaching or accruing destination D&D`,
          description: `${dndRisks[0].job.id} (${dndRisks[0].job.podName || dndRisks[0].job.podCode}) currently computes ${formatINR(dndRisks[0].dd.accruedChargesINR)} in accrued exposure under tariff schedule.`,
          action: 'Inspect Container Control',
          targetView: 'container_control',
          targetParam: undefined
        }]
      : []),
    ...(overdueInvoices.length > 0
      ? [{
          id: 'ins-ar-overdue',
          type: 'Receivables Compliance',
          severity: 'warning' as const,
          title: `${overdueInvoices.length} Overdue Tax ${overdueInvoices.length === 1 ? 'Invoice' : 'Invoices'} — ${formatINR(overdueAmount)} Pending`,
          description: `Follow up with ${overdueInvoices.map(i => i.billToPartyName).slice(0, 3).join(', ')} for GST receivable realization.`,
          action: 'Open Invoicing Desk',
          targetView: 'invoicing',
          targetParam: undefined
        }]
      : []),
    ...(cutoffConflicts.length > 0
      ? [{
          id: 'ins-cutoff-guard',
          type: 'Schedule Integrity',
          severity: 'warning' as const,
          title: `${cutoffConflicts.length} ${cutoffConflicts.length === 1 ? 'Shipment' : 'Shipments'} with Cutoff Timestamp After ETD`,
          description: `Check CY/SI/VGM/Doc cutoff times vs ETD on ${cutoffConflicts.map(c => c.id).join(', ')}.`,
          action: 'Inspect Bookings',
          targetView: 'shipments',
          targetParam: cutoffConflicts[0].id
        }]
      : []),
    {
      id: 'ins-portfolio-live',
      type: 'Portfolio Summary',
      severity: 'success' as const,
      title: `${activeShipmentsCount} Active Jobs • ${activeContainersCount} Containers • ${sailings.filter(s => s.status !== 'CLOSED').length} Open Sailings`,
      description: `Cumulative portfolio revenue is ${formatINR(livePnlTotals.rev)} with a net margin of ${formatINR(livePnlTotals.margin)}.${livePnlTotals.rebill > 0 ? ` ${livePnlTotals.rebill} job${livePnlTotals.rebill === 1 ? '' : 's'} awaiting re-bill (left out).` : ''}`,
      action: 'Open Financial MIS',
      targetView: 'reports',
      targetParam: undefined
    }
  ];

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-[#F4EFE6] flex items-center gap-2">
            <Activity className="w-6 h-6 text-[#E88B2A]" />
            {firmDetails.brandName || firmDetails.legalName || 'Operational'} Logistics Intelligence
          </h1>
          <p className="text-xs text-[#A8A299] mt-0.5">
            Worked out from your own jobs, containers, sailings, D&D tariffs and invoices. Nothing here is sample data.
          </p>
        </div>

        <span className="px-3 py-1 rounded-full font-mono text-emerald-400 font-bold bg-emerald-950 border border-emerald-800">
          ● Computed from your records
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {insights.map(item => (
          <div
            key={item.id}
            className={`p-4 rounded-xl border flex flex-col justify-between space-y-3 shadow-sm ${
              item.severity === 'critical'
                ? 'bg-rose-950/20 border-rose-800/50'
                : item.severity === 'success'
                ? 'bg-emerald-950/20 border-emerald-800/50'
                : 'bg-amber-950/20 border-amber-800/50'
            }`}
          >
            <div>
              <div className="flex items-center justify-between">
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                    item.severity === 'critical'
                      ? 'bg-rose-900 text-rose-200'
                      : item.severity === 'success'
                      ? 'bg-emerald-900 text-emerald-200'
                      : 'bg-amber-900 text-amber-200'
                  }`}
                >
                  {item.type}
                </span>
                <span className="text-[10px] text-[#A8A299] font-mono">From your records</span>
              </div>

              <h3 className="font-bold text-sm text-[#F4EFE6] mt-2 leading-snug">{item.title}</h3>
              <p className="text-zinc-300 text-xs mt-1.5 leading-relaxed">{item.description}</p>
            </div>

            <div className="pt-3 border-t border-[#1C2D4A] flex justify-end">
              <button
                onClick={() => {
                  setActiveView(item.targetView);
                  if (item.targetParam) setViewParam(item.targetParam);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#E88B2A] font-bold text-xs border border-[#26395A] transition-all"
              >
                {item.action} <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
