/**
 * Canonical GST Compliance & GSTR-1 Engine (Group 4: I2, I5, I6, INV3, R2)
 * - Complete 2-digit Indian States & UT master + 96 (Other Country) / 97 (Other Territory)
 * - Consistent Place of Supply formatting ("24 — Gujarat")
 * - Strict invoice data classification for Tables 4A (B2B), 5A (B2CL), 6A (Exports), 7 (B2CS), 9B (CDNR)
 * - Table 12 (HSN/SAC Summary) & Table 13 (Document Summary)
 * - Pre-export validation checks blocking invalid JSON filing
 */
import { Invoice } from '../types';
import { validateGSTIN } from '../utils/validators';

export interface GstStateEntry {
  code: string;
  name: string;
}

export const INDIAN_STATES: GstStateEntry[] = [
  { code: '01', name: 'Jammu and Kashmir' },
  { code: '02', name: 'Himachal Pradesh' },
  { code: '03', name: 'Punjab' },
  { code: '04', name: 'Chandigarh' },
  { code: '05', name: 'Uttarakhand' },
  { code: '06', name: 'Haryana' },
  { code: '07', name: 'Delhi' },
  { code: '08', name: 'Rajasthan' },
  { code: '09', name: 'Uttar Pradesh' },
  { code: '10', name: 'Bihar' },
  { code: '11', name: 'Sikkim' },
  { code: '12', name: 'Arunachal Pradesh' },
  { code: '13', name: 'Nagaland' },
  { code: '14', name: 'Manipur' },
  { code: '15', name: 'Mizoram' },
  { code: '16', name: 'Tripura' },
  { code: '17', name: 'Meghalaya' },
  { code: '18', name: 'Assam' },
  { code: '19', name: 'West Bengal' },
  { code: '20', name: 'Jharkhand' },
  { code: '21', name: 'Odisha' },
  { code: '22', name: 'Chhattisgarh' },
  { code: '23', name: 'Madhya Pradesh' },
  { code: '24', name: 'Gujarat' },
  { code: '25', name: 'Daman and Diu' },
  { code: '26', name: 'Dadra and Nagar Haveli' },
  { code: '27', name: 'Maharashtra' },
  { code: '28', name: 'Andhra Pradesh (Pre-division)' },
  { code: '29', name: 'Karnataka' },
  { code: '30', name: 'Goa' },
  { code: '31', name: 'Lakshadweep' },
  { code: '32', name: 'Kerala' },
  { code: '33', name: 'Tamil Nadu' },
  { code: '34', name: 'Puducherry' },
  { code: '35', name: 'Andaman and Nicobar Islands' },
  { code: '36', name: 'Telangana' },
  { code: '37', name: 'Andhra Pradesh' },
  { code: '38', name: 'Ladakh' },
  { code: '96', name: 'Other Country' },
  { code: '97', name: 'Other Territory' },
];

export function extractStateCode(posOrGstin?: string, fallbackStateName?: string): string {
  const raw = (posOrGstin || '').trim();
  const numMatch = raw.match(/\b(0[1-9]|[1-2]\d|3[0-8]|96|97)\b/);
  if (numMatch) return numMatch[1];

  const byText = `${raw} ${fallbackStateName || ''}`.toLowerCase();
  if (/other country|outside india|export|germany|uae|dubai|usa|united states|uk|netherlands|japan|china|italy|spain/.test(byText)) {
    return '96';
  }
  const matched = INDIAN_STATES.find(s => byText.includes(s.name.toLowerCase()));
  return matched ? matched.code : '';
}

export function formatPlaceOfSupply(codeOrName?: string, fallbackStateName?: string): string {
  const code = extractStateCode(codeOrName, fallbackStateName);
  if (!code) return (codeOrName || '').trim();
  const entry = INDIAN_STATES.find(s => s.code === code);
  return entry ? `${entry.code} — ${entry.name}` : code;
}

export type Gstr1TableCode = '4A' | '5A' | '6A' | '7' | '9B';

export function classifyGstr1Invoice(inv: Invoice): {
  table: Gstr1TableCode;
  exportType?: 'WPAY' | 'WOPAY';
  posCode: string;
  formattedPos: string;
  reason: string;
} {
  const buyerGstin = (inv.billToGstin || '').trim().toUpperCase();
  const hasDomesticGstin = Boolean(buyerGstin && /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(buyerGstin));
  const rawPosCode = extractStateCode(
    inv.placeOfSupply || inv.billToStateCode || (hasDomesticGstin ? buyerGstin.slice(0, 2) : ''),
    inv.shipToCountry ? `${inv.billToState || ''} ${inv.shipToCountry}` : inv.billToState
  );
  const posCode = rawPosCode || (hasDomesticGstin ? buyerGstin.slice(0, 2) : inv.isExport ? '96' : '');
  const formattedPos = formatPlaceOfSupply(posCode || inv.placeOfSupply, inv.billToState);

  if (inv.invoiceType === 'Credit Note' || inv.invoiceType === 'Debit Note') {
    return { table: '9B', posCode, formattedPos, reason: 'Credit / Debit Note' };
  }

  // Strictly 6A ONLY when place of supply is Other Country (96) and recipient has no Indian GSTIN
  const isOverseasSupply = posCode === '96' || (inv.isExport && !hasDomesticGstin && Boolean(inv.shipToCountry && !/^india$/i.test(inv.shipToCountry)));
  if (isOverseasSupply) {
    const hasTax = (inv.totalTax || 0) > 0;
    return {
      table: '6A',
      exportType: hasTax ? 'WPAY' : 'WOPAY',
      posCode: '96',
      formattedPos: '96 — Other Country',
      reason: hasTax ? 'EXPWP (Export With Payment of IGST)' : 'EXPWOP (Zero-Rated under LUT)',
    };
  }

  if (hasDomesticGstin) {
    return { table: '4A', posCode, formattedPos, reason: 'B2B Domestic Registered' };
  }

  if ((inv.igstAmount || 0) > 0 && (inv.grandTotal || 0) > 250000) {
    return { table: '5A', posCode, formattedPos, reason: 'B2CL Inter-State > ₹2.5L' };
  }

  return { table: '7', posCode, formattedPos, reason: 'B2CS Unregistered Domestic' };
}

export interface Gstr1HsnSummaryRow {
  sacCode: string;
  description: string;
  gstRate: number;
  uqc: string;
  totalQty: number;
  taxableValueINR: number;
  igstAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  totalTaxINR: number;
  totalValueINR: number;
}

export interface Gstr1DocSummaryRow {
  nature: string;
  srNoFrom: string;
  srNoTo: string;
  totalIssued: number;
  cancelled: number;
  netIssued: number;
}

export interface Gstr1ValidationIssue {
  severity: 'error' | 'warning';
  invoiceNumber: string;
  code: string;
  message: string;
}

export function validateGstr1Invoices(
  periodInvoices: Invoice[],
  firmDetails?: { gstin?: string; legalName?: string; lutNumber?: string } | null
): Gstr1ValidationIssue[] {
  const issues: Gstr1ValidationIssue[] = [];

  const firmGstinCheck = validateGSTIN(firmDetails?.gstin || '');
  if (!firmGstinCheck.isValid) {
    issues.push({
      severity: 'error',
      invoiceNumber: 'TENANT',
      code: 'FIRM_GSTIN_INVALID',
      message: `Supplier GSTIN in Settings is invalid or missing (${firmGstinCheck.message}).`,
    });
  }

  const firmState = firmDetails?.gstin?.slice(0, 2) || '';

  for (const inv of periodInvoices) {
    if (inv.status === 'Cancelled') continue;
    const cls = classifyGstr1Invoice(inv);

    if (!cls.posCode) {
      issues.push({
        severity: 'error',
        invoiceNumber: inv.invoiceNumber,
        code: 'POS_MISSING',
        message: `${inv.invoiceNumber}: Place of Supply is missing or unrecognized.`,
      });
    }

    if (inv.billToGstin) {
      const buyerCheck = validateGSTIN(inv.billToGstin);
      if (!buyerCheck.isValid) {
        issues.push({
          severity: 'error',
          invoiceNumber: inv.invoiceNumber,
          code: 'BUYER_GSTIN_INVALID',
          message: `${inv.invoiceNumber} (${inv.billToPartyName}): ${buyerCheck.message}`,
        });
      }
    } else if (cls.table === '4A') {
      issues.push({
        severity: 'error',
        invoiceNumber: inv.invoiceNumber,
        code: 'B2B_MISSING_GSTIN',
        message: `${inv.invoiceNumber}: Classified B2B but recipient GSTIN is missing.`,
      });
    }

    if (cls.table === '6A' && cls.exportType === 'WOPAY' && !(inv.lutArn || firmDetails?.lutNumber)) {
      issues.push({
        severity: 'error',
        invoiceNumber: inv.invoiceNumber,
        code: 'EXPORT_NO_LUT',
        message: `${inv.invoiceNumber}: Table 6A zero-rated export missing LUT / ARN reference.`,
      });
    }

    if (inv.isExport && inv.billToGstin && cls.table !== '6A' && cls.table !== '9B' && (inv.totalTax || 0) === 0) {
      issues.push({
        severity: 'error',
        invoiceNumber: inv.invoiceNumber,
        code: 'ZERO_TAX_DOMESTIC',
        message: `${inv.invoiceNumber}: Billed to domestic GSTIN ${inv.billToGstin} (${cls.formattedPos}) with ₹0 GST.`,
      });
    }

    // Verify saved line totals match header tax & subtotal
    const fx = Number(inv.exchangeRate || 1);
    let lineTaxSum = 0;
    let lineSubSum = 0;
    for (const li of inv.lineItems || []) {
      const inrAmt = String(li.currency || 'INR').toUpperCase() === 'USD' ? (li.amount || 0) * fx : (li.amount || 0);
      lineSubSum += inrAmt;
      lineTaxSum += String(li.currency || 'INR').toUpperCase() === 'USD'
        ? ((li.amount || 0) * (li.gstRate || 0) * fx) / 100
        : (li.gstAmount || ((li.amount || 0) * (li.gstRate || 0)) / 100);
    }

    const headerTax = (inv.cgstAmount || 0) + (inv.sgstAmount || 0) + (inv.igstAmount || 0);
    if ((inv.lineItems?.length || 0) > 0 && Math.abs(headerTax - lineTaxSum) > 5) {
      issues.push({
        severity: 'error',
        invoiceNumber: inv.invoiceNumber,
        code: 'TAX_MISMATCH',
        message: `${inv.invoiceNumber}: Header GST ₹${headerTax.toFixed(2)} differs from sum of saved lines ₹${lineTaxSum.toFixed(2)}.`,
      });
    }
    if ((inv.lineItems?.length || 0) > 0 && Math.abs((inv.subtotal || 0) - lineSubSum) > 5) {
      issues.push({
        severity: 'warning',
        invoiceNumber: inv.invoiceNumber,
        code: 'SUBTOTAL_MISMATCH',
        message: `${inv.invoiceNumber}: Taxable value ₹${(inv.subtotal || 0).toFixed(2)} differs from line sum ₹${lineSubSum.toFixed(2)}.`,
      });
    }

    if (firmState && cls.posCode && cls.posCode !== '96' && inv.invoiceType !== 'Credit Note') {
      const sameState = cls.posCode === firmState;
      if (sameState && (inv.igstAmount || 0) > 0) {
        issues.push({
          severity: 'error',
          invoiceNumber: inv.invoiceNumber,
          code: 'IGST_ON_INTRASTATE',
          message: `${inv.invoiceNumber}: Intra-state POS ${cls.formattedPos} has IGST instead of CGST+SGST.`,
        });
      }
      if (!sameState && ((inv.cgstAmount || 0) > 0 || (inv.sgstAmount || 0) > 0)) {
        issues.push({
          severity: 'error',
          invoiceNumber: inv.invoiceNumber,
          code: 'CGST_ON_INTERSTATE',
          message: `${inv.invoiceNumber}: Inter-state POS ${cls.formattedPos} has CGST/SGST instead of IGST.`,
        });
      }
    }
  }

  return issues;
}

export function computeGstr1HsnSummary(activeInvoices: Invoice[], firmStateCode = '24'): Gstr1HsnSummaryRow[] {
  const map = new Map<string, Gstr1HsnSummaryRow>();

  for (const inv of activeInvoices) {
    const sign = inv.invoiceType === 'Credit Note' ? -1 : 1;
    const fx = Number(inv.exchangeRate || 1);
    const cls = classifyGstr1Invoice(inv);
    const isInter = cls.posCode === '96' || (firmStateCode && cls.posCode && cls.posCode !== firmStateCode) || (inv.igstAmount || 0) > 0;

    for (const li of inv.lineItems || []) {
      const sacCode = (li.hsnSacCode || '996511').trim();
      const gstRate = Number(li.gstRate || 0);
      const uqc = 'OTH';
      const key = `${sacCode}::${gstRate}`;
      const baseAmt = String(li.currency || 'INR').toUpperCase() === 'USD' ? (li.amount || 0) * fx : (li.amount || 0);
      const taxAmt = (baseAmt * gstRate) / 100;

      const igst = isInter ? taxAmt : 0;
      const cgst = !isInter ? taxAmt / 2 : 0;
      const sgst = !isInter ? taxAmt - cgst : 0;

      const cur = map.get(key) || {
        sacCode,
        description: li.description || 'Logistics Services',
        gstRate,
        uqc,
        totalQty: 0,
        taxableValueINR: 0,
        igstAmount: 0,
        cgstAmount: 0,
        sgstAmount: 0,
        totalTaxINR: 0,
        totalValueINR: 0,
      };

      cur.totalQty += sign * Number(li.quantity || 1);
      cur.taxableValueINR = Number((cur.taxableValueINR + sign * baseAmt).toFixed(2));
      cur.igstAmount = Number((cur.igstAmount + sign * igst).toFixed(2));
      cur.cgstAmount = Number((cur.cgstAmount + sign * cgst).toFixed(2));
      cur.sgstAmount = Number((cur.sgstAmount + sign * sgst).toFixed(2));
      cur.totalTaxINR = Number((cur.totalTaxINR + sign * taxAmt).toFixed(2));
      cur.totalValueINR = Number((cur.totalValueINR + sign * (baseAmt + taxAmt)).toFixed(2));
      map.set(key, cur);
    }
  }

  return Array.from(map.values()).sort((a, b) => a.sacCode.localeCompare(b.sacCode) || a.gstRate - b.gstRate);
}

export function computeGstr1DocSummary(allPeriodInvoices: Invoice[]): Gstr1DocSummaryRow[] {
  const summarize = (nature: string, list: Invoice[]): Gstr1DocSummaryRow => {
    const nums = list.map(i => i.invoiceNumber).filter(Boolean).sort();
    const cancelled = list.filter(i => i.status === 'Cancelled').length;
    return {
      nature,
      srNoFrom: nums[0] || '—',
      srNoTo: nums[nums.length - 1] || '—',
      totalIssued: list.length,
      cancelled,
      netIssued: list.length - cancelled,
    };
  };

  const taxInvoices = allPeriodInvoices.filter(i => i.invoiceType !== 'Credit Note' && i.invoiceType !== 'Debit Note');
  const creditNotes = allPeriodInvoices.filter(i => i.invoiceType === 'Credit Note');

  return [
    summarize('Invoices for outward supply', taxInvoices),
    summarize('Credit Note', creditNotes),
  ].filter(r => r.totalIssued > 0);
}
