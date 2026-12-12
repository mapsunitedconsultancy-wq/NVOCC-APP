/**
 * Single Source of Truth for Active Shipments, Job Exchange Rate (ROE), and Per-Head Job P&L.
 * Group 2 (G2, S4, S5, S7, Q3, R1, I4).
 */
import { Invoice, Shipment, VendorBill } from '../types';

export const DEFAULT_SYSTEM_ROE = 84.25;

/**
 * Unified active-shipment predicate (G2):
 * Active means status NOT in ('delivered', 'cancelled') and not closed.
 */
export function isActiveShipment(s?: Shipment | null): boolean {
  if (!s) return false;
  const st = String(s.status || '').toLowerCase();
  const lbl = String(s.statusLabel || '').toLowerCase();
  if (st === 'delivered' || st === 'cancelled') return false;
  if (lbl === 'closed' || lbl === 'cancelled') return false;
  return true;
}

export function getEffectiveJobRoe(job?: Shipment | null, tenantDefaultRoe: number = DEFAULT_SYSTEM_ROE): number {
  const r = Number(job?.roe || (job as any)?.exchangeRate || 0);
  return r > 0 ? r : tenantDefaultRoe;
}

export function inferHeadCategory(descOrCat?: string, sacCode?: string): string {
  const s = `${descOrCat || ''} ${sacCode || ''}`.toLowerCase();
  if (s.includes('ocean') || s.includes('freight') || s.includes('baf') || s.includes('lss') || s.includes('bas') || s.includes('oft') || s.includes('996511')) {
    return 'Ocean Freight';
  }
  if (s.includes('thc') || s.includes('terminal')) return 'THC';
  if (s.includes('doc') || s.includes('hbl') || s.includes('b/l') || s.includes('telex') || s.includes('996799')) return 'Documentation';
  if (s.includes('vgm')) return 'VGM';
  if (s.includes('cfs') || s.includes('seal') || s.includes('stuffing')) return 'CFS';
  if (s.includes('transport') || s.includes('haulage') || s.includes('drayage') || s.includes('truck') || s.includes('996519')) return 'Transport';
  if (s.includes('cha') || s.includes('custom')) return 'CHA';
  if (s.includes('detention') || s.includes('demurrage') || s.includes('996713')) return 'Detention';
  if (s.includes('co-load') || s.includes('coload')) return 'Co-Load';
  if (s.includes('agent')) return 'Agent FX';
  return 'Misc';
}

export interface JobPnlHeadRow {
  head: string;
  plannedSellINR: number;
  actualSellINR: number;
  effectiveSellINR: number;
  sellSource: 'Actual' | 'Estimate';
  plannedCostINR: number;
  actualCostINR: number;
  effectiveCostINR: number;
  costSource: 'Actual' | 'Estimate';
}

export interface JobPnlResult {
  jobId: string;
  roe: number;
  plannedRevenueINR: number;
  actualInvoicedRevenueINR: number;
  totalRevenueINR: number;
  plannedCostINR: number;
  actualBilledCostINR: number;
  effectiveCostINR: number;
  marginINR: number;
  marginPercent: number;
  costSourceSummary: 'Actual' | 'Mixed' | 'Estimate';
  heads: JobPnlHeadRow[];
}

/**
 * Computes canonical Job P&L once for Charges tab, Overview, Payables, Reports, Dashboard & Quote Convert.
 */
export function computeJobPnl(
  job: Shipment,
  allInvoices: Invoice[] = [],
  allVendorBills: VendorBill[] = [],
  tenantDefaultRoe: number = DEFAULT_SYSTEM_ROE
): JobPnlResult {
  const roe = getEffectiveJobRoe(job, tenantDefaultRoe);

  // 1. Collect Planned Sell per head from job.charges using unified job.roe
  const headOrder: string[] = [];
  const plannedSellByHead: Record<string, number> = {};
  const explicitCostByHead: Record<string, number> = {};

  const touchHead = (h: string) => {
    if (!headOrder.includes(h)) headOrder.push(h);
    if (plannedSellByHead[h] === undefined) plannedSellByHead[h] = 0;
  };

  for (const ch of job.charges || []) {
    const head = ch.category || inferHeadCategory(ch.chargeName, ch.chargeCode);
    touchHead(head);
    const inrVal =
      String(ch.currency || 'INR').toUpperCase() === 'USD'
        ? Math.round((Number(ch.amount) || 0) * roe)
        : Math.round(Number(ch.amountInINR || ch.amount || 0));
    if (ch.isCost) {
      explicitCostByHead[head] = (explicitCostByHead[head] || 0) + inrVal;
    } else {
      plannedSellByHead[head] += inrVal;
    }
  }

  const plannedRevFromLines = Object.values(plannedSellByHead).reduce((a, b) => a + b, 0);
  const plannedRevenueINR = plannedRevFromLines > 0 ? plannedRevFromLines : Math.round(Number(job.totalRevenueINR || 0));
  if (plannedRevenueINR > 0 && headOrder.length === 0) {
    touchHead('Ocean Freight');
    plannedSellByHead['Ocean Freight'] = plannedRevenueINR;
  }

  // 2. Collect ALL Active Invoices minus Credit Notes for this job
  const activeInvoices = (allInvoices || []).filter(
    inv =>
      (inv.shipmentId === job.id || (job.hblNo && (inv.houseBlNo === job.hblNo || inv.hblId === job.hblNo))) &&
      inv.status !== 'Cancelled' &&
      inv.invoiceType !== 'Credit Note'
  );
  const linkedCreditNotes = (allInvoices || []).filter(
    cn =>
      cn.invoiceType === 'Credit Note' &&
      cn.status !== 'Cancelled' &&
      (cn.shipmentId === job.id || activeInvoices.some(ai => ai.invoiceNumber === cn.creditNoteForInvoiceId))
  );

  const actualSellByHead: Record<string, number> = {};
  let totalInvoicedGross = 0;
  for (const inv of activeInvoices) {
    const invFx = Number(inv.exchangeRate || roe || DEFAULT_SYSTEM_ROE);
    const lines = inv.lineItems || [];
    if (lines.length === 0) {
      totalInvoicedGross += Math.round(Number(inv.subtotal || inv.grandTotal || 0));
      touchHead('Ocean Freight');
      actualSellByHead['Ocean Freight'] = (actualSellByHead['Ocean Freight'] || 0) + Math.round(Number(inv.subtotal || inv.grandTotal || 0));
    } else {
      let invSum = 0;
      for (const li of lines) {
        const head = inferHeadCategory(li.description, li.hsnSacCode);
        touchHead(head);
        const lineInr =
          (li as any).taxableAmountINR !== undefined && Number((li as any).taxableAmountINR) > 0
            ? Math.round(Number((li as any).taxableAmountINR))
            : String(li.currency || 'INR').toUpperCase() === 'USD'
            ? Math.round(Number(li.amount || 0) * invFx)
            : Math.round(Number(li.amount || 0));
        actualSellByHead[head] = (actualSellByHead[head] || 0) + lineInr;
        invSum += lineInr;
      }
      totalInvoicedGross += invSum;
    }
  }
  const totalCreditNotesINR = linkedCreditNotes.reduce((s, cn) => s + Math.round(Number(cn.subtotal || cn.grandTotal || 0)), 0);
  const actualInvoicedRevenueINR = Math.max(0, totalInvoicedGross - totalCreditNotesINR);

  // 3. Allocate Planned Cost cleanly across heads (so a single CFS bill does not erase Ocean Freight planned cost)
  const totalJobPlannedCostINR = Math.round(Number(job.totalCostINR || 0));
  const explicitCostSum = Object.values(explicitCostByHead).reduce((a, b) => a + b, 0);
  const plannedCostByHead: Record<string, number> = {};

  if (explicitCostSum > 0) {
    for (const h of headOrder) {
      plannedCostByHead[h] = explicitCostByHead[h] || 0;
    }
  } else if (totalJobPlannedCostINR > 0 && headOrder.length > 0) {
    const denom = plannedRevenueINR > 0 ? plannedRevenueINR : headOrder.length;
    let allocated = 0;
    headOrder.forEach((h, idx) => {
      if (idx === headOrder.length - 1) {
        plannedCostByHead[h] = Math.max(0, totalJobPlannedCostINR - allocated);
      } else {
        const weight = plannedRevenueINR > 0 ? (plannedSellByHead[h] || 0) / denom : 1 / denom;
        const val = Math.round(totalJobPlannedCostINR * weight);
        plannedCostByHead[h] = val;
        allocated += val;
      }
    });
  }

  // 4. Collect Approved / Valid Vendor Bills per head
  const validBills = (allVendorBills || []).filter(
    b =>
      b.shipmentId === job.id &&
      b.status !== 'Disputed' &&
      b.status !== 'Draft'
  );
  const actualCostByHead: Record<string, number> = {};
  for (const bill of validBills) {
    const head = bill.costCategory || 'Misc';
    touchHead(head);
    const billCost = Math.round(
      Number(bill.amountINR || (bill.currency === 'USD' ? bill.amount * (bill.fxRate || roe) : bill.amount) || 0)
    );
    actualCostByHead[head] = (actualCostByHead[head] || 0) + billCost;
  }

  // 5. Merge per head (Actual where bill/invoice exists, else Planned Estimate)
  let totalPlannedCost = 0;
  let totalActualBilledCost = 0;
  let totalEffectiveCost = 0;
  let actualHeadsCount = 0;
  let estimateHeadsCount = 0;

  const heads: JobPnlHeadRow[] = headOrder.map(head => {
    const plannedSell = plannedSellByHead[head] || 0;
    const actualSell = actualSellByHead[head] || 0;
    const hasInvoiceForHead = actualSell > 0;
    const effectiveSell = hasInvoiceForHead ? actualSell : plannedSell;

    const plannedCost = plannedCostByHead[head] || 0;
    const actualCost = actualCostByHead[head] || 0;
    const hasBillForHead = actualCost > 0;
    const effectiveCost = hasBillForHead ? actualCost : plannedCost;

    totalPlannedCost += plannedCost;
    totalActualBilledCost += actualCost;
    totalEffectiveCost += effectiveCost;
    if (hasBillForHead) actualHeadsCount++;
    else if (plannedCost > 0) estimateHeadsCount++;

    return {
      head,
      plannedSellINR: plannedSell,
      actualSellINR: actualSell,
      effectiveSellINR: effectiveSell,
      sellSource: hasInvoiceForHead ? 'Actual' : 'Estimate',
      plannedCostINR: plannedCost,
      actualCostINR: actualCost,
      effectiveCostINR: effectiveCost,
      costSource: hasBillForHead ? 'Actual' : 'Estimate',
    };
  });

  // Apply credit notes adjustment if multiple invoices exist
  const totalRevenueINR =
    activeInvoices.length > 0
      ? Math.max(0, heads.reduce((s, h) => s + h.effectiveSellINR, 0) - totalCreditNotesINR)
      : plannedRevenueINR;

  const plannedCostOut = totalJobPlannedCostINR > 0 ? totalJobPlannedCostINR : totalPlannedCost;
  const marginINR = totalRevenueINR - totalEffectiveCost;
  const marginPercent = totalRevenueINR > 0 ? Math.round((marginINR / totalRevenueINR) * 1000) / 10 : 0;
  const costSourceSummary: 'Actual' | 'Mixed' | 'Estimate' =
    actualHeadsCount === 0 ? 'Estimate' : estimateHeadsCount === 0 ? 'Actual' : 'Mixed';

  return {
    jobId: job.id,
    roe,
    plannedRevenueINR,
    actualInvoicedRevenueINR,
    totalRevenueINR,
    plannedCostINR: plannedCostOut,
    actualBilledCostINR: totalActualBilledCost,
    effectiveCostINR: totalEffectiveCost,
    marginINR,
    marginPercent,
    costSourceSummary,
    heads,
  };
}
