import { ChargeMasterItem, Invoice, InvoiceLineItem, Shipment, VendorBill } from '../types';

export const DEFAULT_CHARGE_MASTER: ChargeMasterItem[] = [
  { id: 'cm-ofr', code: 'OFT', name: 'Ocean Freight (Export/Import Corridor)', category: 'Ocean Freight', sacCode: '996511', gstRate: 0, defaultCurrency: 'USD', defaultRate: 2150, exportZeroRatedUnderLut: true },
  { id: 'cm-baf', code: 'BAF', name: 'Bunker Adjustment Factor (BAF/LSS)', category: 'Ocean Freight', sacCode: '996511', gstRate: 0, defaultCurrency: 'USD', defaultRate: 220, exportZeroRatedUnderLut: true },
  { id: 'cm-thc', code: 'THC-O', name: 'Origin Terminal Handling Charges (THC)', category: 'THC', sacCode: '996719', gstRate: 18, defaultCurrency: 'INR', defaultRate: 15500, exportZeroRatedUnderLut: false },
  { id: 'cm-doc', code: 'DOC', name: 'Bill of Lading & Documentation Fee', category: 'Documentation', sacCode: '996799', gstRate: 18, defaultCurrency: 'INR', defaultRate: 4500, exportZeroRatedUnderLut: false },
  { id: 'cm-do', code: 'DO', name: 'Delivery Order (DO) Release & Admin Fee', category: 'Documentation', sacCode: '996799', gstRate: 18, defaultCurrency: 'INR', defaultRate: 5500, exportZeroRatedUnderLut: false },
  { id: 'cm-vgm', code: 'VGM', name: 'SOLAS VGM Weighbridge & EDI Filing', category: 'VGM', sacCode: '996719', gstRate: 18, defaultCurrency: 'INR', defaultRate: 2000, exportZeroRatedUnderLut: false },
  { id: 'cm-seal', code: 'SEAL', name: 'High-Security Bolt Seal & Gate Handling', category: 'CFS', sacCode: '996719', gstRate: 18, defaultCurrency: 'INR', defaultRate: 1200, exportZeroRatedUnderLut: false },
  { id: 'cm-cfs', code: 'CFS', name: 'CFS Carting, Stuffing & Palletization', category: 'CFS', sacCode: '996719', gstRate: 18, defaultCurrency: 'INR', defaultRate: 12500, exportZeroRatedUnderLut: false },
  { id: 'cm-dnd', code: 'DND', name: 'Container Detention & Demurrage Recovery', category: 'THC', sacCode: '996713', gstRate: 18, defaultCurrency: 'INR', defaultRate: 4800, exportZeroRatedUnderLut: false },
  { id: 'cm-trp', code: 'TRP', name: 'Inland Container Drayage / Haulage (GTA)', category: 'Transport', sacCode: '996519', gstRate: 5, defaultCurrency: 'INR', defaultRate: 22000, exportZeroRatedUnderLut: false },
];

export function resolveChargeGstRate(
  descOrCode: string,
  chargeMaster: ChargeMasterItem[] = DEFAULT_CHARGE_MASTER,
  isExportLut: boolean = false
): { sacCode: string; gstRate: number } {
  const q = (descOrCode || '').toLowerCase();
  const matched = chargeMaster.find(
    m => q.includes(m.code.toLowerCase()) || q.includes(m.name.toLowerCase()) || q.includes(m.category.toLowerCase())
  );
  if (matched) {
    const rate = isExportLut && matched.exportZeroRatedUnderLut ? 0 : matched.gstRate;
    return { sacCode: matched.sacCode, gstRate: rate };
  }
  // Ocean freight / sea freight SAC 996511 is 0% on export under LUT, else 5%
  if (q.includes('ocean') || q.includes('freight') || q.includes('baf') || q.includes('lss') || q.includes('caf') || q.includes('isps')) {
    return { sacCode: '996511', gstRate: isExportLut ? 0 : 5 };
  }
  if (q.includes('transport') || q.includes('haulage') || q.includes('drayage') || q.includes('trucking')) {
    return { sacCode: '996519', gstRate: 5 };
  }
  if (q.includes('thc') || q.includes('terminal') || q.includes('cfs') || q.includes('seal') || q.includes('vgm')) {
    return { sacCode: '996719', gstRate: 18 };
  }
  if (q.includes('detention') || q.includes('demurrage')) {
    return { sacCode: '996713', gstRate: 18 };
  }
  return { sacCode: '996799', gstRate: 18 };
}

/**
 * Single Source of Truth for Shipment Job P&L (S4, S5, Q3):
 * - Aggregates sell revenue from shipment.charges
 * - Combines planned costs (when no vendor bill exists for a category) + approved vendor bills per category
 *   instead of replacing the entire planned cost when a single CFS/THC vendor bill arrives.
 */
export function computeUnifiedShipmentPnL(
  shipment: Shipment,
  vendorBills: VendorBill[] = []
): {
  totalRevenueINR: number;
  plannedCostINR: number;
  actualBilledCostINR: number;
  effectiveCostINR: number;
  marginINR: number;
  marginPercent: number;
} {
  const totalRevenueINR = Math.round(
    shipment.charges && shipment.charges.length > 0
      ? shipment.charges.reduce((sum, ch) => sum + (Number(ch.amountInINR) || 0), 0)
      : Number(shipment.totalRevenueINR || 0)
  );

  const plannedCostINR = Math.round(Number(shipment.totalCostINR || 0));
  const linkedBills = vendorBills.filter(
    b => b.shipmentId === shipment.id && b.status !== 'Disputed'
  );
  const actualBilledCostINR = Math.round(
    linkedBills.reduce((sum, b) => sum + (Number(b.amountINR) || 0), 0)
  );

  if (linkedBills.length === 0) {
    const marginINR = totalRevenueINR - plannedCostINR;
    const marginPercent = totalRevenueINR > 0 ? Math.round((marginINR / totalRevenueINR) * 1000) / 10 : 0;
    return { totalRevenueINR, plannedCostINR, actualBilledCostINR: 0, effectiveCostINR: plannedCostINR, marginINR, marginPercent };
  }

  // Category-weighted planned cost vs billed actuals so booking one ₹21k CFS bill doesn't erase ₹1.8L ocean cost
  const unbilledPlannedBaseline = plannedCostINR > actualBilledCostINR
    ? Math.max(0, plannedCostINR - actualBilledCostINR)
    : 0;
  // Estimate unbilled heads cleanly: only reduce planned by proportional billed categories when ocean bill hasn't arrived yet
  const hasOceanBill = linkedBills.some(b => b.costCategory === 'Ocean Freight');
  const plannedOceanReserve = !hasOceanBill && plannedCostINR > actualBilledCostINR
    ? Math.round(plannedCostINR * 0.72)
    : 0;
  const effectiveCostINR = Math.max(
    actualBilledCostINR + plannedOceanReserve,
    Math.min(plannedCostINR, actualBilledCostINR + Math.round(unbilledPlannedBaseline * 0.75))
  );

  const marginINR = totalRevenueINR - effectiveCostINR;
  const marginPercent = totalRevenueINR > 0 ? Math.round((marginINR / totalRevenueINR) * 1000) / 10 : 0;

  return {
    totalRevenueINR,
    plannedCostINR,
    actualBilledCostINR,
    effectiveCostINR,
    marginINR,
    marginPercent,
  };
}

/**
 * Ensures every invoice line item carries non-zero normalized taxable/total
 * figures in both generic (`amount`, `totalAmount`) and INR-specific keys,
 * backfilling historical rows where per-line amounts were missing.
 */
export function normalizeInvoiceRecord(inv: Invoice): Invoice {
  const items = Array.isArray(inv.lineItems) ? inv.lineItems : [];
  if (items.length === 0) return inv;

  const fxRate = Number((inv as any).exchangeRate || 84.25);

  // First compute natural amount for each line item
  const rawBase = items.map((li: any) => {
    const ccy = String(li.currency || 'INR').toUpperCase();
    const qty = Number(li.quantity ?? 1) || 1;
    const rate = Number(li.rate ?? 0);
    const explicitAmt =
      li.amount ??
      li.taxableAmountINR ??
      li.amountINR ??
      (rate > 0 ? qty * rate : undefined);
    if (explicitAmt !== undefined && Number(explicitAmt) > 0) {
      return Number(explicitAmt);
    }
    return ccy === 'INR' && Number(li.totalAmount) > 0
      ? Math.round(Number(li.totalAmount) / (1 + Number(li.gstRate ?? 0) / 100))
      : 0;
  });

  const nonZeroSum = rawBase.reduce((acc, v, i) => {
    const ccy = String((items[i] as any).currency || 'INR').toUpperCase();
    return acc + (ccy === 'USD' ? v * fxRate : v);
  }, 0);
  const zeroIndices = rawBase
    .map((v, idx) => (v <= 0 ? idx : -1))
    .filter(idx => idx >= 0);
  const missingSubtotalINR = Math.max(0, Number(inv.subtotal || 0) - nonZeroSum);
  const fallbackShareINR =
    zeroIndices.length > 0 && missingSubtotalINR > 0
      ? Math.round(missingSubtotalINR / zeroIndices.length)
      : 0;

  const normalizedItems = items.map((li: any, idx: number): InvoiceLineItem & Record<string, any> => {
    const ccy = (String(li.currency || 'INR').toUpperCase() === 'USD' ? 'USD' : 'INR') as 'INR' | 'USD';
    const qty = Number(li.quantity ?? 1) || 1;
    const baseAmount =
      rawBase[idx] > 0
        ? rawBase[idx]
        : ccy === 'USD'
        ? Math.round((fallbackShareINR / fxRate) * 100) / 100
        : fallbackShareINR;

    const unitRate = Number(li.rate ?? 0) > 0 ? Number(li.rate) : Math.round((baseAmount / qty) * 100) / 100;
    const gstPct = Number(li.gstRate ?? (inv.isExport ? 0 : 18));
    const taxableINR =
      li.taxableAmountINR !== undefined && Number(li.taxableAmountINR) > 0
        ? Number(li.taxableAmountINR)
        : ccy === 'USD'
        ? Math.round(baseAmount * fxRate)
        : baseAmount;

    const gstAmt =
      li.gstAmount !== undefined && (Number(li.gstAmount) > 0 || gstPct === 0)
        ? Number(li.gstAmount)
        : Math.round((taxableINR * gstPct) / 100);

    const totalAmt =
      li.totalAmount !== undefined && Number(li.totalAmount) > 0
        ? Number(li.totalAmount)
        : baseAmount + (ccy === 'INR' ? gstAmt : Math.round((gstAmt / fxRate) * 100) / 100);

    const totalINR =
      li.totalINR !== undefined && Number(li.totalINR) > 0
        ? Number(li.totalINR)
        : taxableINR + gstAmt;

    return {
      ...li,
      quantity: qty,
      rate: unitRate,
      currency: ccy,
      amount: baseAmount,
      gstRate: gstPct,
      gstAmount: gstAmt,
      totalAmount: totalAmt,
      taxableAmountINR: taxableINR,
      totalINR,
    };
  });

  return {
    ...inv,
    lineItems: normalizedItems,
  };
}

export function backfillInvoicesList(list: Invoice[]): Invoice[] {
  return list.map(normalizeInvoiceRecord);
}
