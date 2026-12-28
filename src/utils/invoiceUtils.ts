import { ChargeMasterItem, Invoice, InvoiceLineItem, Shipment, VendorBill } from '../types';
import { computeJobPnl, JobPnlResult, type RateFor } from '../lib/jobPnl';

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

export interface ResolvedChargeGst {
  sacCode: string;
  gstRate: number;
  /** Fix 11 F2: true only when the rate came from the company's Charge Master (no keyword guess) */
  found: boolean;
  // Fix 10 D4: GST treatment carried from the matched Charge Master line (undefined when matched by keyword only).
  rcm?: boolean;
  itc?: 'with' | 'without';
  taxTreatment?: 'taxable' | 'exempt' | 'zero_rated';
}

export function resolveChargeGstRate(
  descOrCode: string,
  chargeMaster: ChargeMasterItem[] = [],
  isExportLut: boolean = false
): ResolvedChargeGst {
  const q = (descOrCode || '').toLowerCase();
  // Fix 14 T3: the best match, not the first one that contains the letters (code "DO" was found inside "Documentation"
  // and gave that charge the SAC and GST of the delivery order fee): same code or name, the code as a whole word, the name, the category.
  const low = (v: unknown) => String(v || '').trim().toLowerCase();
  const asWord = (code: string) => Boolean(code) && ` ${q.replace(/[^a-z0-9-]+/g, ' ')} `.includes(` ${code} `);
  const inText = (t: string) => Boolean(t) && q.includes(t);
  const matched = !q.trim() ? undefined
    : chargeMaster.find(m => low(m.code) === q.trim() || low(m.name) === q.trim())
      || chargeMaster.find(m => asWord(low(m.code)))
      || chargeMaster.find(m => inText(low(m.name)))
      || chargeMaster.find(m => inText(low(m.category)));
  if (matched) {
    const treatment = matched.taxTreatment || 'taxable';
    // zero-rated / exempt charges carry 0% GST; LUT export zero-rating also forces 0.
    const rate = (treatment === 'zero_rated' || treatment === 'exempt' || (isExportLut && matched.exportZeroRatedUnderLut)) ? 0 : matched.gstRate;
    return { sacCode: matched.sacCode, gstRate: rate, rcm: matched.rcm, itc: matched.itc, taxTreatment: treatment, found: Boolean(String(matched.sacCode || '').trim()) };
  }
  // Fix 11 F2: no keyword guess (it gave every unknown charge a made-up SAC and 18% / 5%). A charge that is not in the
  // company's Charge Master has no SAC and no rate: the invoice cannot be issued until it is added there.
  return { sacCode: '', gstRate: 0, found: false };
}

/** Fix 11 F2: the message that blocks issuing an invoice line whose charge has no SAC / GST rate in the Charge Master. */
export const chargeMasterMissingText = (charge: string) => `Set the SAC and GST rate for ${String(charge || 'this charge').trim()} in Charge Master`;

/**
 * Fix 11 F2: the Charge Master answer for an invoice line: by its charge name / code (resolveChargeGstRate), else by the
 * SAC already on the line when it is one of the company's Charge Master SACs (e.g. a D&D line drafted from the clock).
 */
export function lineChargeGst(
  line: Pick<InvoiceLineItem, 'description' | 'hsnSacCode'>,
  chargeMaster: ChargeMasterItem[] = [],
  isExportLut: boolean = false
): ResolvedChargeGst {
  const byName = resolveChargeGstRate(line.description || '', chargeMaster, isExportLut);
  if (byName.found) return byName;
  const sac = String(line.hsnSacCode || '').trim();
  const bySac = sac ? (chargeMaster || []).find(m => String(m.sacCode || '').trim() === sac) : undefined;
  if (bySac) return resolveChargeGstRate(bySac.code || bySac.name, [bySac], isExportLut);
  return byName;
}

/** Fix 11 F2: the lines that block issue: a charge with no SAC / GST rate in the Charge Master. */
export function invoiceChargeMasterProblems(lines: InvoiceLineItem[] = [], chargeMaster: ChargeMasterItem[] = [], isExportLut = false): string[] {
  return (lines || [])
    .filter(li => String(li.description || '').trim() && (Number(li.amount) || 0) !== 0)
    .filter(li => !lineChargeGst(li, chargeMaster, isExportLut).found || !String(li.hsnSacCode || '').trim())
    .map(li => chargeMasterMissingText(li.description));
}

/**
 * Single Source of Truth for Shipment Job P&L (S4, S5, Q3):
 * - Aggregates sell revenue from shipment.charges
 * - Combines planned costs (when no vendor bill exists for a category) + approved vendor bills per category
 *   instead of replacing the entire planned cost when a single CFS/THC vendor bill arrives.
 */
export function computeUnifiedShipmentPnL(
  shipment: Shipment,
  vendorBills: VendorBill[] = [],
  invoices: Invoice[] = [],
  rateFor: RateFor = () => 0
): JobPnlResult {
  return computeJobPnl(shipment, invoices, vendorBills, rateFor);
}

/**
 * Ensures every invoice line item carries non-zero normalized taxable/total
 * figures in both generic (`amount`, `totalAmount`) and INR-specific keys,
 * backfilling historical rows where per-line amounts were missing.
 */
export function normalizeInvoiceRecord(inv: Invoice): Invoice {
  const items = Array.isArray(inv.lineItems) ? inv.lineItems : [];
  if (items.length === 0) return inv;

  // Fix 11 F1: the invoice's own saved rate; none = 0 (a USD line then has no INR value until a rate is set)
  const fxRate = Number((inv as any).exchangeRate) > 0 ? Number((inv as any).exchangeRate) : 0;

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
        ? (fxRate > 0 ? Math.round((fallbackShareINR / fxRate) * 100) / 100 : 0)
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
        : baseAmount + (ccy === 'INR' ? gstAmt : fxRate > 0 ? Math.round((gstAmt / fxRate) * 100) / 100 : 0);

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

/**
 * Dynamically builds route-aware charge descriptions from job POL/POD codes
 * instead of hard-coded corridor strings ("Ocean Freight INMUN -> DEHAM").
 */
export function buildRouteChargeDescription(
  baseLabel: string,
  polCode?: string,
  podCode?: string
): string {
  const cleanBase = (baseLabel || '').trim() || 'Freight Charge';
  const pol = (polCode || '').trim().toUpperCase();
  const pod = (podCode || '').trim().toUpperCase();
  if (!pol || !pod) return cleanBase;
  if (/jebel\s*ali\s*\/\s*sohar/i.test(cleanBase) || /ocean\s*freight/i.test(cleanBase)) {
    return `Ocean Freight ${pol} -> ${pod}`;
  }
  if (/->|→/.test(cleanBase)) return cleanBase;
  return `${cleanBase} (${pol} -> ${pod})`;
}

export interface GstOverrideValidationResult {
  missingReasons: Array<{ index: number; description: string; expectedRate: number; actualRate: number; sacCode: string }>;
  approvedOverrides: Array<{ index: number; description: string; expectedRate: number; actualRate: number; reason: string }>;
}

/**
 * Validates every invoice line against Charge Master GST rules:
 * blocks save if any line differs from charge_master without an entered override reason.
 */
export function validateInvoiceGstOverrides(
  lineItems: InvoiceLineItem[],
  chargeMaster: ChargeMasterItem[] = [],
  isExportLut: boolean = false,
  taxCalculationBasis: 'UNIFORM_18' | 'PER_LINE' = 'PER_LINE'
): GstOverrideValidationResult {
  const missingReasons: GstOverrideValidationResult['missingReasons'] = [];
  const approvedOverrides: GstOverrideValidationResult['approvedOverrides'] = [];

  (lineItems || []).forEach((li, index) => {
    if (!String(li.description || '').trim()) return;
    const expected = lineChargeGst(li, chargeMaster, isExportLut);
    // Fix 11 F2: a charge that is not in the Charge Master is reported by invoiceChargeMasterProblems (it blocks issue)
    if (!expected.found) return;
    const actualRate =
      taxCalculationBasis === 'UNIFORM_18'
        ? isExportLut
          ? 0
          : 18
        : Number(li.gstRate ?? expected.gstRate);

    if (actualRate !== expected.gstRate) {
      const reason = String(li.overrideReason || '').trim();
      if (!reason) {
        missingReasons.push({
          index,
          description: li.description,
          expectedRate: expected.gstRate,
          actualRate,
          sacCode: expected.sacCode,
        });
      } else {
        approvedOverrides.push({
          index,
          description: li.description,
          expectedRate: expected.gstRate,
          actualRate,
          reason,
        });
      }
    }
  });

  return { missingReasons, approvedOverrides };
}

/**
 * Identifies active non-export-LUT Tax Invoices still billed at 0% GST (Item 5 remediation).
 */
export function findLegacyZeroGstInvoices(invoices: Invoice[] = []): Invoice[] {
  return (invoices || []).filter(inv => {
    if (inv.status === 'Cancelled' || inv.invoiceType === 'Credit Note') return false;
    if (inv.isExport) return false;
    const hasNonZeroTax = Number(inv.totalTax || 0) > 0;
    if (hasNonZeroTax) return false;
    return Number(inv.subtotal || inv.grandTotal || 0) > 0;
  });
}

/**
 * P1: the route (POL -> POD) is printed once, in the voyage strip. Older lines carry it inside the description
 * ("Ocean Freight INMUN -> AEJEA", "(INMUN -> AEJEA)", "INMUN -> AEJEA · Job X"); this removes it from the line text.
 */
export function stripRouteText(text?: string): string {
  let t = String(text || '');
  t = t.replace(/\s*\(\s*[A-Z]{5}\s*(?:->|→|-|–)\s*[A-Z]{5}\s*\)/g, '');
  t = t.replace(/\s*[A-Z]{5}\s*(?:->|→)\s*[A-Z]{5}\s*·?\s*/g, ' ');
  return t.replace(/\s{2,}/g, ' ').replace(/^[\s·]+|[\s·]+$/g, '').trim();
}
