/**
 * Round 11c fix 5 (D1 / D2 / D3 / D6): GSTR-1 rows are built per invoice PER GST RATE, so a mixed-rate invoice never has its
 * 0% lines counted at 18%. Also: place of supply as "NN-State Name", the EXP section, and the export-section check.
 */
import type { Invoice, Party, Shipment } from '../types';
import { INDIAN_STATES, classifyGstr1Invoice, extractStateCode, resolveInvoiceBillTo } from './gstCompliance';
import { shippingBillOf } from './shippingBill';

type Rec = Record<string, any>;
const r2 = (n: number) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

export interface Gstr1RateRow {
  rate: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
}

/** Place of supply exactly as the GST offline tool wants it: "24-Gujarat", "96-Other Countries". */
export function posPortalText(codeOrName?: string): string {
  const code = extractStateCode(codeOrName, '');
  if (!code) return String(codeOrName || '').trim();
  if (code === '96') return '96-Other Countries';
  if (code === '97') return '97-Other Territory';
  const e = INDIAN_STATES.find(s => s.code === code);
  return e ? `${e.code}-${e.name}` : code;
}

function lineTaxableINR(li: Rec, fx: number): number {
  if (li.taxableAmountINR !== undefined && Number(li.taxableAmountINR) > 0) return Number(li.taxableAmountINR);
  return String(li.currency || 'INR').toUpperCase() === 'USD' ? Number(li.amount || 0) * fx : Number(li.amount || 0);
}

/** One row per GST rate: taxable value and the tax heads for that rate only. */
export function invoiceRateRows(inv: Invoice): Gstr1RateRow[] {
  const fx = Number(inv.exchangeRate || 1) || 1;
  const cgstH = Number(inv.cgstAmount || 0), sgstH = Number(inv.sgstAmount || 0), igstH = Number(inv.igstAmount || 0);
  const headerTax = cgstH + sgstH + igstH;
  const useIgst = igstH > 0 && cgstH + sgstH === 0;
  const useSplit = cgstH + sgstH > 0;
  const heads = (tax: number) => (useIgst ? { cgst: 0, sgst: 0, igst: r2(tax) } : useSplit ? { cgst: r2(tax / 2), sgst: r2(tax - r2(tax / 2)), igst: 0 } : { cgst: 0, sgst: 0, igst: 0 });
  const lines = inv.lineItems || [];

  if (lines.length === 0) {
    const taxable = Number(inv.subtotal || 0);
    const rate = taxable > 0 && headerTax > 0 ? Math.round((headerTax / taxable) * 100) : 0;
    return [{ rate, taxable: r2(taxable), cgst: r2(cgstH), sgst: r2(sgstH), igst: r2(igstH) }];
  }
  const byRate = new Map<number, number>();
  for (const li of lines) {
    const rate = Number(li.gstRate || 0);
    byRate.set(rate, (byRate.get(rate) || 0) + lineTaxableINR(li, fx));
  }
  return Array.from(byRate.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([rate, taxable]) => ({ rate, taxable: r2(taxable), ...heads((taxable * rate) / 100) }));
}

/** Fix 10 D4: GSTR-1 B2B reverse-charge flag — 'Y' when any line is marked RCM (from the Charge Master), else 'N'. */
export function invoiceReverseCharge(inv: Invoice): 'Y' | 'N' {
  return (inv.lineItems || []).some(li => (li as any).rcm === true) ? 'Y' : 'N';
}

export interface ExportInfo {
  portCode: string;
  sbNo: string;
  sbDate: string;
}

/**
 * Port code, shipping bill number and date for an export invoice. B27: the shipping bill is resolved with the shared
 * shippingBillOf() (CHA record > job > HBL), so GSTR-1 shows the same SB number/date as the Cargo Manifest and prints.
 */
export function exportInfoFor(inv: Invoice, shipments: Shipment[], chaJobs: Rec[] = [], hbls: Rec[] = []): ExportInfo {
  const job: Rec | undefined = (shipments || []).find(s => s.id === inv.shipmentId);
  const hbl = (hbls || []).find(h => job && (h.shipmentId === job.id || (job.hblNo && String(h.hblNumber) === String(job.hblNo))));
  const sbFacts = job ? shippingBillOf(job, chaJobs, hbl) : { sbNo: '', sbDate: '' };
  const fromName = String(inv.polName || '').match(/\(([A-Z]{5})\)/)?.[1] || '';
  return {
    portCode: String(job?.polCode || fromName || '').toUpperCase(),
    sbNo: String(sbFacts.sbNo || ''),
    sbDate: String(sbFacts.sbDate || ''),
  };
}

/** D6: an export-section invoice carries IGST only (or 0% under LUT). Anything with CGST / SGST is listed and kept out of the totals. */
export function exportSectionViolations(invoices: Invoice[], parties?: Party[]): Invoice[] {
  return (invoices || []).filter(inv => {
    if (inv.status === 'Cancelled' || inv.invoiceType === 'Credit Note' || inv.invoiceType === 'Debit Note') return false;
    const cls = classifyGstr1Invoice(inv, parties);
    return cls.table === '6A' && (Number(inv.cgstAmount || 0) > 0 || Number(inv.sgstAmount || 0) > 0);
  });
}

export { resolveInvoiceBillTo };
