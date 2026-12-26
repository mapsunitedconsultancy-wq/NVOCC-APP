/**
 * Single Source of Truth for Active Shipments (v_active_shipments mirror),
 * Exchange Rates (Job ROE & Vendor Bill ROE), Per-Head Job P&L, and Invoice vs Planned Revenue checks.
 */
import { Invoice, Shipment, VendorBill } from '../types';
import { normalizeCreditNotes } from './creditNotes';
import { jobSlotCostInr } from './slotPurchases';

export const DEFAULT_SYSTEM_ROE = 84.25;

export const DEFAULT_FX_RATES: Record<'INR' | 'USD' | 'EUR' | 'AED', number> = {
  INR: 1,
  USD: DEFAULT_SYSTEM_ROE,
  EUR: 91.4,
  AED: 22.95,
};

export function getDefaultFxRate(currency?: string): number {
  const ccy = String(currency || 'INR').toUpperCase() as keyof typeof DEFAULT_FX_RATES;
  return DEFAULT_FX_RATES[ccy] || 1;
}

/**
 * Client mirror of SQL view `v_active_shipments`:
 * - deleted_at is null
 * - is_seed / isSeed is false
 * - status / statusLabel NOT in ('DELIVERED', 'CLOSED', 'CANCELLED')
 */
export function isActiveShipment(s?: Shipment | null): boolean {
  if (!s) return false;
  if (s.deleted_at || (s as any).isSeed || (s as any).is_seed) return false;
  const st = String(s.status || '').trim().toUpperCase();
  const lbl = String(s.statusLabel || '').trim().toUpperCase();
  if (st === 'DELIVERED' || st === 'CLOSED' || st === 'CANCELLED') return false;
  if (lbl === 'CLOSED' || lbl === 'CANCELLED' || lbl === 'DELIVERED') return false;
  return true;
}

export function getActiveShipments(shipments: Shipment[] = []): Shipment[] {
  return (shipments || []).filter(isActiveShipment);
}

/**
 * Single source of truth for active job counts and active container counts
 * (mirrors `SELECT ... FROM shipment_containers JOIN v_active_shipments`).
 */
export function getActiveTelemetry(shipments: Shipment[] = []) {
  const activeShipments = getActiveShipments(shipments);
  const activeShipmentIds = new Set(activeShipments.map(s => s.id));
  const activeContainers = activeShipments.flatMap(s =>
    (s.containers || []).map(c => ({
      ...c,
      shipmentId: s.id,
      jobType: s.jobType,
    }))
  );
  return {
    activeShipments,
    activeShipmentIds,
    activeShipmentsCount: activeShipments.length,
    activeContainers,
    activeContainersCount: activeContainers.length,
    importActiveContainersCount: activeContainers.filter(c => c.jobType === 'Import').length,
    exportActiveContainersCount: activeContainers.filter(c => c.jobType !== 'Import').length,
  };
}

export function getEffectiveJobRoe(job?: Shipment | null, tenantDefaultRoe: number = DEFAULT_SYSTEM_ROE): number {
  const r = Number(job?.roe || (job as any)?.exchangeRate || 0);
  return r > 0 ? r : tenantDefaultRoe;
}

export function isApprovedVendorBill(bill?: VendorBill | null): boolean {
  if (!bill) return false;
  return bill.status === 'Approved' || bill.status === 'Partially Paid' || bill.status === 'Paid';
}

export function getVendorBillLineRoe(
  lineCurrency?: string,
  lineFxRate?: number,
  billFxRate?: number,
  fallbackJobRoe: number = DEFAULT_SYSTEM_ROE
): number {
  const ccy = String(lineCurrency || 'INR').toUpperCase();
  if (ccy === 'INR') return 1;
  const explicit = Number(lineFxRate || billFxRate || 0);
  if (explicit > 0) return explicit;
  return ccy === 'USD' ? fallbackJobRoe : getDefaultFxRate(ccy);
}

export function getVendorBillBaseINR(bill: VendorBill, fallbackJobRoe: number = DEFAULT_SYSTEM_ROE): number {
  if (bill.lineItems && bill.lineItems.length > 0) {
    return bill.lineItems.reduce((sum, li) => {
      const ccy = String(li.currency || bill.currency || 'INR').toUpperCase();
      const lineRoe = getVendorBillLineRoe(ccy, li.fxRate, bill.fxRate, fallbackJobRoe);
      const val = ccy === 'INR' ? Number(li.amount || li.amountINR || 0) : Number(li.amount || 0) * lineRoe;
      return sum + Math.round(val);
    }, 0);
  }
  const ccy = String(bill.currency || 'INR').toUpperCase();
  const billRoe = getVendorBillLineRoe(ccy, undefined, bill.fxRate, fallbackJobRoe);
  return ccy === 'INR'
    ? Math.round(Number(bill.amount || bill.amountINR || 0))
    : Math.round(Number(bill.amount || 0) * billRoe);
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

export interface JobBillRoeSummary {
  billId: string;
  billNumber: string;
  vendorName: string;
  status: VendorBill['status'];
  currency: VendorBill['currency'];
  amount: number;
  billRoe: number;
  baseINR: number;
  jobRoe: number;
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
  exchangeDifferenceINR: number;
  marginINR: number;
  marginPercent: number;
  /** D7: every invoice of the job is fully credited and nothing was billed again; the margin figure is not meaningful */
  awaitingRebill: boolean;
  costSourceSummary: 'Actual' | 'Mixed' | 'Estimate';
  heads: JobPnlHeadRow[];
  billSummaries: JobBillRoeSummary[];
}

export interface InvoiceVsPlannedRevenueSummary {
  jobId: string;
  plannedRevenueINR: number;
  activeInvoicedGrossINR: number;
  creditNotesINR: number;
  netInvoicedINR: number;
  limit105INR: number;
  variancePct: number;
  exceeds105Pct: boolean;
}

/**
 * Computes canonical Job P&L once for Charges tab, Overview, Payables, Reports, Dashboard & Quote Convert.
 * - Planned USD lines use Job ROE (`job.roe`).
 * - Actual Cost per head = sum of APPROVED vendor bill lines (`Approved`, `Partially Paid`, `Paid`) matching THAT head.
 * - Vendor bill INR is strictly `bill amount * bill ROE` (stored on the bill/line).
 * - Heads with no approved bill keep their `planned_cost` and show `"Estimate"`.
 */
export function computeJobPnl(
  job: Shipment,
  allInvoices: Invoice[] = [],
  allVendorBills: VendorBill[] = [],
  tenantDefaultRoe: number = DEFAULT_SYSTEM_ROE
): JobPnlResult {
  // D4: a credit note is read with the same taxable value as the invoice it reverses
  allInvoices = normalizeCreditNotes(allInvoices || []);
  const roe = getEffectiveJobRoe(job, tenantDefaultRoe);

  // 1. Collect Planned Sell & Explicit Planned Cost per head from job.charges using unified Job ROE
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
    const ccy = String(ch.currency || 'INR').toUpperCase();
    const inrVal =
      ccy === 'USD'
        ? Math.round((Number(ch.amount) || 0) * roe)
        : ccy === 'INR'
        ? Math.round(Number(ch.amountInINR || ch.amount || 0))
        : Math.round((Number(ch.amount) || 0) * (Number(ch.rate) || getDefaultFxRate(ccy)));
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

  // Snapshot planned heads BEFORE touching invoice/bill-only heads so planned cost never dilutes into unbilled heads
  const plannedHeadOrder = [...headOrder];

  // 2. Collect ALL Active Invoices minus Credit Notes for this job
  // R19: every invoice counts once, even if the same record is in the list twice
  const seenInvoiceKeys = new Set<string>();
  const activeInvoices = (allInvoices || []).filter(inv => {
    const linked = inv.shipmentId === job.id || (job.hblNo && (inv.houseBlNo === job.hblNo || inv.hblId === job.hblNo));
    if (!linked || inv.status === 'Cancelled' || inv.invoiceType === 'Credit Note') return false;
    const key = String(inv.invoiceNumber || inv.id || '').trim().toUpperCase();
    if (key) {
      if (seenInvoiceKeys.has(key)) return false;
      seenInvoiceKeys.add(key);
    }
    return true;
  });
  // R19: an invoice line lands on the planned head of the same charge (by name / code), so planned and invoiced
  // revenue of one charge are never added together under two different head names.
  const plannedHeadByName = new Map<string, string>();
  for (const ch of job.charges || []) {
    if (ch.isCost) continue;
    const head = ch.category || inferHeadCategory(ch.chargeName, ch.chargeCode);
    for (const key of [ch.chargeName, ch.chargeCode]) {
      const k = String(key || '').trim().toLowerCase();
      if (k) plannedHeadByName.set(k, head);
    }
  }
  const headForInvoiceLine = (desc: string, sac: string): string => {
    const d = String(desc || '').trim().toLowerCase();
    if (d) {
      const exact = plannedHeadByName.get(d);
      if (exact) return exact;
      for (const [name, head] of plannedHeadByName) {
        if (name.length >= 3 && (d.includes(name) || name.includes(d))) return head;
      }
    }
    return inferHeadCategory(desc, sac);
  };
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
      const amt = Math.round(Number(inv.subtotal || inv.grandTotal || 0));
      totalInvoicedGross += amt;
      touchHead('Ocean Freight');
      actualSellByHead['Ocean Freight'] = (actualSellByHead['Ocean Freight'] || 0) + amt;
    } else {
      let invSum = 0;
      for (const li of lines) {
        const head = headForInvoiceLine(li.description, li.hsnSacCode);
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

  // 3. Allocate Planned Cost strictly across planned heads (so one CFS bill never erases Ocean Freight, THC, etc.)
  const totalJobPlannedCostINR = Math.round(Number(job.totalCostINR || 0));
  const explicitCostSum = Object.values(explicitCostByHead).reduce((a, b) => a + b, 0);
  const plannedCostByHead: Record<string, number> = {};

  if (explicitCostSum > 0) {
    for (const h of plannedHeadOrder) {
      plannedCostByHead[h] = explicitCostByHead[h] || 0;
    }
  } else if (totalJobPlannedCostINR > 0 && plannedHeadOrder.length > 0) {
    const denom = plannedRevenueINR > 0 ? plannedRevenueINR : plannedHeadOrder.length;
    let allocated = 0;
    plannedHeadOrder.forEach((h, idx) => {
      if (idx === plannedHeadOrder.length - 1) {
        plannedCostByHead[h] = Math.max(0, totalJobPlannedCostINR - allocated);
      } else {
        const weight = plannedRevenueINR > 0 ? (plannedSellByHead[h] || 0) / denom : 1 / denom;
        const val = Math.round(totalJobPlannedCostINR * weight);
        plannedCostByHead[h] = val;
        allocated += val;
      }
    });
  }

  // 4. Collect APPROVED Vendor Bill lines strictly per head (`actual_cost` = sum of approved bill lines for THAT head)
  const jobBills = (allVendorBills || []).filter(b => b.shipmentId === job.id);
  const approvedBills = jobBills.filter(isApprovedVendorBill);

  const actualCostByHead: Record<string, number> = {};
  let exchangeDifferenceINR = 0;
  for (const bill of approvedBills) {
    if (bill.lineItems && bill.lineItems.length > 0) {
      for (const li of bill.lineItems) {
        const head = li.costCategory || bill.costCategory || 'Misc';
        touchHead(head);
        const ccy = String(li.currency || bill.currency || 'INR').toUpperCase();
        const lineRoe = getVendorBillLineRoe(ccy, li.fxRate, bill.fxRate, roe);
        const lineINR =
          ccy === 'INR'
            ? Math.round(Number(li.amount || li.amountINR || 0))
            : Math.round(Number(li.amount || 0) * lineRoe);
        actualCostByHead[head] = (actualCostByHead[head] || 0) + lineINR;
        if (ccy !== 'INR') {
          const baseJobCcyRoe = ccy === 'USD' ? roe : getDefaultFxRate(ccy);
          exchangeDifferenceINR += Math.round((lineRoe - baseJobCcyRoe) * Number(li.amount || 0));
        }
      }
    } else {
      const head = bill.costCategory || 'Misc';
      touchHead(head);
      const billINR = getVendorBillBaseINR(bill, roe);
      actualCostByHead[head] = (actualCostByHead[head] || 0) + billINR;
      const ccy = String(bill.currency || 'INR').toUpperCase();
      if (ccy !== 'INR') {
        const billRoe = getVendorBillLineRoe(ccy, undefined, bill.fxRate, roe);
        const baseJobCcyRoe = ccy === 'USD' ? roe : getDefaultFxRate(ccy);
        exchangeDifferenceINR += Math.round((billRoe - baseJobCcyRoe) * Number(bill.amount || 0));
      }
    }
  }

  const billSummaries: JobBillRoeSummary[] = jobBills.map(bill => {
    const billRoe = getVendorBillLineRoe(bill.currency, undefined, bill.fxRate, roe);
    return {
      billId: bill.id,
      billNumber: bill.billNumber,
      vendorName: bill.vendorName,
      status: bill.status,
      currency: bill.currency,
      amount: bill.amount,
      billRoe,
      baseINR: getVendorBillBaseINR(bill, roe),
      jobRoe: roe,
    };
  });

  // 5. Merge per head (Actual where approved bill exists, else Planned Estimate)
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

  // D19: slot / co-loading purchases recorded on the job are a real (actual) cost — add them as their own head.
  const slotCostINR = jobSlotCostInr(job as any, roe);
  if (slotCostINR > 0) {
    heads.push({
      head: 'Slot Purchase',
      plannedSellINR: 0,
      actualSellINR: 0,
      effectiveSellINR: 0,
      sellSource: 'Estimate',
      plannedCostINR: slotCostINR,
      actualCostINR: slotCostINR,
      effectiveCostINR: slotCostINR,
      costSource: 'Actual',
    });
    totalPlannedCost += slotCostINR;
    totalActualBilledCost += slotCostINR;
    totalEffectiveCost += slotCostINR;
    actualHeadsCount++;
  }

  const totalRevenueINR =
    activeInvoices.length > 0
      ? Math.max(0, heads.reduce((s, h) => s + h.effectiveSellINR, 0) - totalCreditNotesINR)
      : plannedRevenueINR;

  const plannedCostOut = explicitCostSum > 0 ? explicitCostSum : totalJobPlannedCostINR > 0 ? totalJobPlannedCostINR : totalPlannedCost;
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
    exchangeDifferenceINR,
    marginINR,
    marginPercent,
    awaitingRebill: activeInvoices.length > 0 && totalInvoicedGross > 0 && totalCreditNotesINR >= totalInvoicedGross - 1,
    costSourceSummary,
    heads,
    billSummaries,
  };
}

/**
 * Single helper comparing Active Invoices (minus Credit Notes) against Planned Revenue (> 105% warning).
 */
export function computeInvoiceVsPlannedRevenue(
  job: Shipment,
  allInvoices: Invoice[] = [],
  candidate?: { invoiceType: Invoice['invoiceType']; taxableINR: number }
): InvoiceVsPlannedRevenueSummary {
  allInvoices = normalizeCreditNotes(allInvoices || []);
  const pnl = computeJobPnl(job, allInvoices, []);
  const plannedRevenueINR = pnl.plannedRevenueINR;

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

  let activeInvoicedGrossINR = activeInvoices.reduce((s, inv) => s + Math.round(Number(inv.subtotal || inv.grandTotal || 0)), 0);
  let creditNotesINR = linkedCreditNotes.reduce((s, cn) => s + Math.round(Number(cn.subtotal || cn.grandTotal || 0)), 0);

  if (candidate && candidate.taxableINR > 0) {
    if (candidate.invoiceType === 'Credit Note') {
      creditNotesINR += Math.round(candidate.taxableINR);
    } else {
      activeInvoicedGrossINR += Math.round(candidate.taxableINR);
    }
  }

  const netInvoicedINR = Math.max(0, activeInvoicedGrossINR - creditNotesINR);
  const limit105INR = Math.round(plannedRevenueINR * 1.05);
  const variancePct =
    plannedRevenueINR > 0
      ? Math.round(((netInvoicedINR - plannedRevenueINR) / plannedRevenueINR) * 1000) / 10
      : 0;
  const exceeds105Pct = plannedRevenueINR > 0 && netInvoicedINR > plannedRevenueINR * 1.05;

  return {
    jobId: job.id,
    plannedRevenueINR,
    activeInvoicedGrossINR,
    creditNotesINR,
    netInvoicedINR,
    limit105INR,
    variancePct,
    exceeds105Pct,
  };
}
