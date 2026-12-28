/**
 * Single Source of Truth for Active Shipments (v_active_shipments mirror),
 * Exchange Rates (Job ROE & Vendor Bill ROE), Per-Head Job P&L, and Invoice vs Planned Revenue checks.
 */
import { Invoice, Shipment, VendorBill } from '../types';
import { normalizeCreditNotes } from './creditNotes';
import { slotPurchaseInrWith } from './slotPurchases';
import { isBillableInvoice, isLiveCreditNote, lineTaxableINR, type RateFor } from './moneyFacts';

// Fix 11 F1: no built-in exchange rates. Every conversion uses the company rate table (fix 10) through a RateFor
// function; a missing rate is reported as rateMissing ("Rate not set"), never replaced by a constant.
export type { RateFor };

/**
 * Client mirror of SQL view `v_active_shipments`:
 * - deleted_at is null
 * - is_seed / isSeed is false
 * - status / statusLabel NOT in ('DELIVERED', 'CLOSED', 'CANCELLED')
 */
export function isActiveShipment(s?: Shipment | null): boolean {
  if (!s) return false;
  if (s.deleted_at || (s as any).deletedAt || (s as any).isSeed || (s as any).is_seed) return false;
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
 * Fix 11 E6: the jobs whose boxes Container Control, the Dashboard and Intelligence list: every active job, plus an
 * import job marked delivered while one of its boxes is known to be out (its record on THIS job, or the single-box job's
 * own dates, show a gate-out and no empty return). Such a box keeps its D&D clock and stays listed until it is returned.
 * A delivered job with no gate-out on record is finished as before.
 */
export function isFleetShipment(s: Shipment | null | undefined, managedContainers: Array<Record<string, any>> = []): boolean {
  if (!s) return false;
  if (isActiveShipment(s)) return true;
  const rec = s as any;
  if (rec.deleted_at || rec.deletedAt || rec.isSeed || rec.is_seed) return false;
  if (String(s.status || '').trim().toLowerCase() !== 'delivered') return false;
  if (!(s.jobType === 'Import' || String(rec.direction || '').toUpperCase() === 'IMPORT')) return false;
  const up = (v: unknown) => String(v ?? '').replace(/\s+/g, '').toUpperCase();
  const boxes = (s.containers || []).filter(c => up(c?.containerNumber));
  const single = (s.containers || []).length <= 1;
  return boxes.some(b => {
    const own = (managedContainers || []).find(m => !m?.deletedAt && up(m?.shipmentId) === up(s.id) && up(m?.containerNumber) === up(b.containerNumber));
    if (own) {
      const stages = new Set([String(own.currentStage || '').toUpperCase(), ...((own.stageHistory || []) as any[]).map(h => String(h?.stage || '').toUpperCase())]);
      if (stages.has('EMPTY RETURNED')) return false;
      return stages.has('GATED OUT') || stages.has('DELIVERED');
    }
    return single && Boolean(rec.gateOutDate) && !rec.emptyReturnDate;
  });
}

export function getFleetShipments(shipments: Shipment[] = [], managedContainers: Array<Record<string, any>> = []): Shipment[] {
  return (shipments || []).filter(s => isFleetShipment(s, managedContainers));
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

export function getEffectiveJobRoe(job?: Shipment | null, tenantDefaultRoe: number = 0): number {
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
  fallbackJobRoe: number = 0,
  rateFor?: RateFor
): number {
  const ccy = String(lineCurrency || 'INR').toUpperCase();
  if (ccy === 'INR') return 1;
  const explicit = Number(lineFxRate || billFxRate || 0);
  if (explicit > 0) return explicit;
  // a saved bill keeps its own rate; otherwise the job's USD rate, or the company rate of that currency (0 = not set)
  return ccy === 'USD' ? (fallbackJobRoe > 0 ? fallbackJobRoe : (rateFor ? rateFor('USD') : 0)) : (rateFor ? rateFor(ccy) : 0);
}

export function getVendorBillBaseINR(bill: VendorBill, fallbackJobRoe: number = 0, rateFor?: RateFor): number {
  if (bill.lineItems && bill.lineItems.length > 0) {
    return bill.lineItems.reduce((sum, li) => {
      const ccy = String(li.currency || bill.currency || 'INR').toUpperCase();
      const lineRoe = getVendorBillLineRoe(ccy, li.fxRate, bill.fxRate, fallbackJobRoe, rateFor);
      const val = ccy === 'INR' ? Number(li.amount || li.amountINR || 0) : Number(li.amount || 0) * lineRoe;
      return sum + Math.round(val);
    }, 0);
  }
  const ccy = String(bill.currency || 'INR').toUpperCase();
  const billRoe = getVendorBillLineRoe(ccy, undefined, bill.fxRate, fallbackJobRoe, rateFor);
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
  /** Fix 11 C8: revenue from real invoices (billable, minus credit notes), the same figure as actualInvoicedRevenueINR */
  invoicedRevenueINR: number;
  /** Fix 11 C8 / F1: a figure needed a rate the company has not set; the screen shows "Rate not set" instead of a number */
  rateMissing: boolean;
  missingRateCurrencies: string[];
  /** Fix 11 F6: agent debit (cost) and credit (income) entries of the job, in INR at each entry's own rate */
  agentCostINR: number;
  agentIncomeINR: number;
}

export interface JobPnlOptions {
  /** agent ledger entries (Agent Accounting); entries of this job go in as the "Agent" head */
  agentTx?: Array<{ shipmentId?: string; type?: string; currency?: string; amount?: number; fxRate?: number; amountINR?: number; date?: string; deletedAt?: string }>;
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
  /** Fix 14 T3: D&D billed on the job (net of its credit notes): beside the plan, not in it */
  ddInvoicedINR: number;
}

const taxableOf = (inv: any) => Math.round(Number(inv?.subtotal || inv?.grandTotal || 0));
/** The D&D part of an invoice, INR before GST. */
const ddPartOf = (inv: any) => (inv?.ddContainerNumber ? Math.min(taxableOf(inv), Math.round(Number(inv.ddAmountINR ?? taxableOf(inv)))) : 0);

/**
 * Computes canonical Job P&L once for Charges tab, Overview, Payables, Reports, Dashboard & Quote Convert.
 * - Planned USD lines use Job ROE (`job.roe`).
 * - Actual Cost per head = sum of APPROVED vendor bill lines (`Approved`, `Partially Paid`, `Paid`) matching THAT head.
 * - Vendor bill INR is strictly `bill amount * bill ROE` (stored on the bill/line).
 * - Heads with no approved bill keep their `planned_cost` and show `"Estimate"`.
 */
export function computeJobPnl(
  job: Shipment,
  allInvoices: Invoice[],
  allVendorBills: VendorBill[],
  rateFor: RateFor,
  opts: JobPnlOptions = {}
): JobPnlResult {
  // D4: a credit note is read with the same taxable value as the invoice it reverses
  allInvoices = normalizeCreditNotes(allInvoices || []);
  // Fix 11 F1: the job's own saved rate first (a saved job keeps its rate), else the company USD rate (0 = not set)
  const roe = getEffectiveJobRoe(job, rateFor('USD'));
  const missing = new Set<string>();
  const rateOf = (ccy: string, own?: number): number => {
    const c = String(ccy || 'INR').toUpperCase();
    if (c === 'INR') return 1;
    if (Number(own) > 0) return Number(own);
    const r = c === 'USD' ? roe : rateFor(c);
    if (!(r > 0)) missing.add(c);
    return r > 0 ? r : 0;
  };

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
      ccy === 'INR'
        ? Math.round(Number(ch.amountInINR || ch.amount || 0))
        : Number(ch.amountInINR) > 0
        ? Math.round(Number(ch.amountInINR))
        : Math.round((Number(ch.amount) || 0) * rateOf(ccy, ccy === 'USD' ? undefined : Number((ch as any).fxRate) || undefined));
    if (ch.isCost) {
      explicitCostByHead[head] = (explicitCostByHead[head] || 0) + inrVal;
    } else {
      plannedSellByHead[head] += inrVal;
    }
  }

  const plannedRevFromLines = Object.values(plannedSellByHead).reduce((a, b) => a + b, 0);
  // Fix 11 C8: revenue is derived, never read back from a figure saved on the job (that copy went stale); a job with no
  // charge lines keeps the planned figure typed at booking only when nothing was ever written over it.
  const plannedRevenueINR = plannedRevFromLines > 0 ? plannedRevFromLines : Math.round(Number((job as any).plannedRevenueINR || job.totalRevenueINR || 0));
  if (plannedRevenueINR > 0 && headOrder.length === 0) {
    touchHead('Ocean Freight');
    plannedSellByHead['Ocean Freight'] = plannedRevenueINR;
  }

  // Snapshot planned heads BEFORE touching invoice/bill-only heads so planned cost never dilutes into unbilled heads
  const plannedHeadOrder = [...headOrder];

  // 2. Collect ALL Active Invoices minus Credit Notes for this job
  // R19: every invoice counts once, even if the same record is in the list twice
  const seenInvoiceKeys = new Set<string>();
  // Fix 11 C8: real bills only (isBillableInvoice: no Draft, Proforma, Cancelled, deleted or credit note); an invoice with a
  // job link counts for that job only, the HBL number only links an invoice that has no job.
  const activeInvoices = (allInvoices || []).filter(inv => {
    const linked = inv.shipmentId ? inv.shipmentId === job.id : Boolean(job.hblNo && (inv.houseBlNo === job.hblNo || inv.hblId === job.hblNo));
    if (!linked || !isBillableInvoice(inv as any)) return false;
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
      isLiveCreditNote(cn as any) &&
      (cn.shipmentId === job.id || activeInvoices.some(ai => ai.invoiceNumber === cn.creditNoteForInvoiceId))
  );

  const actualSellByHead: Record<string, number> = {};
  let totalInvoicedGross = 0;
  for (const inv of activeInvoices) {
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
        // Fix 11 C8: the one line rule (saved INR value, else amount x the rate of THAT line's currency; never a
        // foreign amount read as rupees)
        const conv = lineTaxableINR(li as any, inv as any, rateFor);
        if (conv === null) missing.add(String(li.currency || '').toUpperCase());
        const lineInr = Math.round(conv ?? 0);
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
  // Fix 11 F5: a deleted bill and a bill that pays a slot purchase recorded on the job (counted below) are not added again
  const slotIds = new Set(((job as any).slotPurchases || []).map((sp: any) => String(sp.id || '')).filter(Boolean));
  const jobBills = (allVendorBills || []).filter(b => b.shipmentId === job.id && !(b as any).deletedAt);
  const approvedBills = jobBills.filter(b => isApprovedVendorBill(b) && !((b as any).slotPurchaseId && slotIds.has(String((b as any).slotPurchaseId))));

  const actualCostByHead: Record<string, number> = {};
  let exchangeDifferenceINR = 0;
  for (const bill of approvedBills) {
    if (bill.lineItems && bill.lineItems.length > 0) {
      for (const li of bill.lineItems) {
        const head = li.costCategory || bill.costCategory || 'Misc';
        touchHead(head);
        const ccy = String(li.currency || bill.currency || 'INR').toUpperCase();
        const lineRoe = getVendorBillLineRoe(ccy, li.fxRate, bill.fxRate, roe, rateFor);
        if (ccy !== 'INR' && !(lineRoe > 0)) missing.add(ccy);
        const lineINR =
          ccy === 'INR'
            ? Math.round(Number(li.amount || li.amountINR || 0))
            : Math.round(Number(li.amount || 0) * lineRoe);
        actualCostByHead[head] = (actualCostByHead[head] || 0) + lineINR;
        if (ccy !== 'INR') {
          const baseJobCcyRoe = ccy === 'USD' ? roe : rateFor(ccy);
          if (baseJobCcyRoe > 0 && lineRoe > 0) exchangeDifferenceINR += Math.round((lineRoe - baseJobCcyRoe) * Number(li.amount || 0));
        }
      }
    } else {
      const head = bill.costCategory || 'Misc';
      touchHead(head);
      const billINR = getVendorBillBaseINR(bill, roe, rateFor);
      actualCostByHead[head] = (actualCostByHead[head] || 0) + billINR;
      const ccy = String(bill.currency || 'INR').toUpperCase();
      if (ccy !== 'INR') {
        const billRoe = getVendorBillLineRoe(ccy, undefined, bill.fxRate, roe, rateFor);
        if (!(billRoe > 0)) missing.add(ccy);
        const baseJobCcyRoe = ccy === 'USD' ? roe : rateFor(ccy);
        if (baseJobCcyRoe > 0 && billRoe > 0) exchangeDifferenceINR += Math.round((billRoe - baseJobCcyRoe) * Number(bill.amount || 0));
      }
    }
  }

  // Fix 11 F5: a slot purchase is the real ocean-freight cost of those slots: it replaces the Ocean Freight estimate
  // (it is an actual of that head, not an extra head on top of the estimate)
  let slotCostINR = 0;
  for (const sp of ((job as any).slotPurchases || []) as any[]) {
    const ccy = String(sp.currency || 'INR').toUpperCase();
    const v = slotPurchaseInrWith(sp, ccy === 'INR' ? 1 : rateOf(ccy, Number(sp.roe) || undefined));
    slotCostINR += v;
  }
  if (slotCostINR > 0) {
    touchHead('Ocean Freight');
    actualCostByHead['Ocean Freight'] = (actualCostByHead['Ocean Freight'] || 0) + slotCostINR;
  }

  // Fix 11 F6: agent entries of this job: a Debit is what the agent charges us (cost), a Credit what it pays us
  // (income), each at the entry's own saved rate (its INR amount), else the company rate of its currency.
  let agentCostINR = 0;
  let agentIncomeINR = 0;
  for (const tx of opts.agentTx || []) {
    if (!tx || tx.deletedAt || String(tx.shipmentId || '') !== String(job.id)) continue;
    const ccy = String(tx.currency || 'USD').toUpperCase();
    const inr = Number(tx.amountINR) > 0 ? Number(tx.amountINR) : Number(tx.amount || 0) * rateOf(ccy, Number(tx.fxRate) || undefined);
    if (String(tx.type) === 'Debit') agentCostINR += Math.round(inr);
    else if (String(tx.type) === 'Credit') agentIncomeINR += Math.round(inr);
  }
  if (agentCostINR > 0) {
    touchHead('Agent');
    actualCostByHead['Agent'] = (actualCostByHead['Agent'] || 0) + agentCostINR;
  }
  if (agentIncomeINR > 0) {
    touchHead('Agent');
    actualSellByHead['Agent'] = (actualSellByHead['Agent'] || 0) + agentIncomeINR;
    totalInvoicedGross += agentIncomeINR;
  }

  const billSummaries: JobBillRoeSummary[] = jobBills.map(bill => {
    const billRoe = getVendorBillLineRoe(bill.currency, undefined, bill.fxRate, roe, rateFor);
    return {
      billId: bill.id,
      billNumber: bill.billNumber,
      vendorName: bill.vendorName,
      status: bill.status,
      currency: bill.currency,
      amount: bill.amount,
      billRoe,
      baseINR: getVendorBillBaseINR(bill, roe, rateFor),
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

  const totalRevenueINR =
    activeInvoices.length > 0 || agentIncomeINR > 0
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
    invoicedRevenueINR: actualInvoicedRevenueINR,
    rateMissing: missing.size > 0,
    missingRateCurrencies: [...missing].filter(Boolean),
    agentCostINR,
    agentIncomeINR,
  };
}

/**
 * Single helper comparing Active Invoices (minus Credit Notes) against Planned Revenue (> 105% warning).
 */
export function computeInvoiceVsPlannedRevenue(
  job: Shipment,
  allInvoices: Invoice[] = [],
  candidate?: { invoiceType: Invoice['invoiceType']; taxableINR: number; ddINR?: number },
  rateFor: RateFor = () => 0
): InvoiceVsPlannedRevenueSummary {
  allInvoices = normalizeCreditNotes(allInvoices || []);
  const pnl = computeJobPnl(job, allInvoices, [], rateFor);
  const plannedRevenueINR = pnl.plannedRevenueINR;

  // Fix 11 C8: the same billable rule as the P&L (a Draft or Proforma is not billed revenue)
  const activeInvoices = (allInvoices || []).filter(
    inv =>
      (inv.shipmentId ? inv.shipmentId === job.id : Boolean(job.hblNo && (inv.houseBlNo === job.hblNo || inv.hblId === job.hblNo))) &&
      isBillableInvoice(inv as any)
  );
  const linkedCreditNotes = (allInvoices || []).filter(
    cn =>
      isLiveCreditNote(cn as any) &&
      (cn.shipmentId === job.id || activeInvoices.some(ai => ai.invoiceNumber === cn.creditNoteForInvoiceId))
  );

  // Fix 14 T3: detention and demurrage are never quoted, so they are not measured against the plan. The 105% cap refused
  // every D&D bill of a job whose normal charges were already invoiced.
  const ddCredit = (cn: any) => {
    const of = activeInvoices.find(ai => ai.invoiceNumber === cn.creditNoteForInvoiceId || ai.id === cn.creditNoteForInvoiceId);
    return Math.min(taxableOf(cn), ddPartOf(of));
  };
  let activeInvoicedGrossINR = activeInvoices.reduce((s, inv) => s + taxableOf(inv) - ddPartOf(inv), 0);
  let creditNotesINR = linkedCreditNotes.reduce((s, cn) => s + taxableOf(cn) - ddCredit(cn), 0);
  const ddInvoicedINR = Math.max(0, activeInvoices.reduce((s, inv) => s + ddPartOf(inv), 0) - linkedCreditNotes.reduce((s, cn) => s + ddCredit(cn), 0));

  if (candidate && candidate.taxableINR > 0) {
    if (candidate.invoiceType === 'Credit Note') {
      creditNotesINR += Math.round(candidate.taxableINR);
    } else {
      activeInvoicedGrossINR += Math.max(0, Math.round(candidate.taxableINR) - Math.round(candidate.ddINR || 0));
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
    ddInvoicedINR,
  };
}
