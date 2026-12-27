/**
 * Canonical GST Compliance & GSTR-1 Engine (Group 4: I2, I5, I6, INV3, R2)
 * - Complete 2-digit Indian States & UT master + 96 (Other Country) / 97 (Other Territory)
 * - Consistent Place of Supply formatting ("24 — Gujarat")
 * - Strict invoice data classification for Tables 4A (B2B), 5A (B2CL), 6A (Exports), 7 (B2CS), 9B (CDNR)
 * - Table 12 (HSN/SAC Summary) & Table 13 (Document Summary)
 * - Pre-export validation checks blocking invalid JSON filing
 */
import { lineGstINR, lineTaxableINR } from './moneyFacts';
import { SAC_MISSING } from './sacCode';
import { Invoice, Party } from '../types';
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

const GSTIN_SHAPE = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/;
const isIndiaName = (c?: string) => /^(india|in|ind|bharat|republic of india)$/i.test(String(c || '').trim());
const normName = (v?: string) => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');

/** A 2-digit state code that is a real Indian state / UT (96 and 97 are not states). */
export function isIndianStateCode(code?: string): boolean {
  const c = String(code || '').trim();
  return INDIAN_STATES.some(s => s.code === c && s.code !== '96' && s.code !== '97');
}

export interface InvoiceBillTo {
  /** True when the billed party is outside India (country is not India and it has no Indian GSTIN). */
  foreign: boolean;
  country: string;
  hasGstin: boolean;
  /** 96 for a foreign party, else the Indian state code of the party (from its GSTIN, else its address state). '' when unknown. */
  posCode: string;
  stateCode: string;
  stateName: string;
}

/**
 * Round 11c fix 4 (A1): who is really billed on a saved invoice and where the supply is made.
 * A party whose country is not India gets place of supply 96 (Other Country), never an Indian state code.
 * An Indian party's state comes from its GSTIN (first two digits), else its address state; the invoice's own
 * stored state code is only the last resort (old invoices defaulted it to 24 for every party).
 */
export function resolveInvoiceBillTo(inv: Partial<Invoice>, parties?: Party[]): InvoiceBillTo {
  const gstin = String(inv.billToGstin || '').trim().toUpperCase();
  const hasGstin = GSTIN_SHAPE.test(gstin);
  const list = parties || [];
  const party =
    list.find(p => p.id && p.id === inv.billToPartyId) ||
    list.find(p => normName(p.name) && normName(p.name) === normName(inv.billToPartyName));
  const country = String((inv as any).billToCountry || party?.country || '').trim();

  let foreign = false;
  if (!hasGstin) {
    if (country) foreign = !isIndiaName(country);
    else if (inv.shipToCountry && !isIndiaName(inv.shipToCountry) && normName(inv.shipToPartyName) === normName(inv.billToPartyName)) foreign = true;
    else if (/^96\b/.test(String(inv.placeOfSupply || '').trim()) || String(inv.billToStateCode || '').trim() === '96') foreign = true;
  }
  if (foreign) {
    return { foreign: true, country: country || String(inv.shipToCountry || '').trim(), hasGstin: false, posCode: '96', stateCode: '', stateName: '' };
  }

  let code = hasGstin && isIndianStateCode(gstin.slice(0, 2)) ? gstin.slice(0, 2) : '';
  if (!code && party?.state) code = extractStateCode(party.state, '');
  if (!code && isIndianStateCode(String(inv.billToStateCode || '').trim())) code = String(inv.billToStateCode).trim();
  if (!code && inv.billToState) code = extractStateCode(inv.billToState, '');
  if (!code && inv.placeOfSupply) code = extractStateCode(inv.placeOfSupply, '');
  if (!isIndianStateCode(code)) code = '';
  const entry = INDIAN_STATES.find(s => s.code === code);
  return { foreign: false, country: country || 'India', hasGstin, posCode: code, stateCode: code, stateName: entry?.name || String(inv.billToState || '').trim() };
}

/** CGST+SGST or IGST for a place of supply: foreign and other-state supplies are IGST, the company's own state is CGST+SGST. */
export function taxSplitFor(args: { foreign: boolean; posCode: string; firmStateCode: string }): 'IGST' | 'CGST_SGST' {
  if (args.foreign) return 'IGST';
  if (!args.posCode || !args.firmStateCode) return 'CGST_SGST';
  return args.posCode === args.firmStateCode ? 'CGST_SGST' : 'IGST';
}

export type TaxRegime = 'INTRA' | 'INTER' | 'EXPORT_LUT';

/**
 * Fix 10 B1: the suggested GST treatment from the place of supply (DRAFT default a CA approves).
 *  - a party outside India -> EXPORT_LUT (zero-rated export under LUT; the user may switch to INTER to charge IGST with a reason);
 *  - an Indian party in the company's own state -> INTRA (CGST + SGST);
 *  - an Indian party in another state -> INTER (IGST).
 * Returns null when the company state or the bill-to state is unknown (nothing to suggest, no mismatch warning).
 */
export function suggestTaxRegime(args: { firmStateCode?: string; foreign?: boolean; billToStateCode?: string }): TaxRegime | null {
  if (args.foreign) return 'EXPORT_LUT';
  const firm = String(args.firmStateCode || '').trim();
  const bill = String(args.billToStateCode || '').trim();
  if (!isIndianStateCode(firm) || !isIndianStateCode(bill)) return null;
  return bill === firm ? 'INTRA' : 'INTER';
}

/**
 * Fix 10 B1: a warning the user must confirm when the chosen GST treatment does not match the place of supply:
 *  - INTRA chosen for a bill-to in another state;
 *  - INTER chosen for a bill-to in the company's own state;
 *  - any GST charged on an overseas bill-to without an override reason.
 * Returns null when the choice matches (or nothing can be judged). `chargesGst` = the invoice carries non-zero GST.
 */
export function gstRegimeWarning(args: {
  chosen: TaxRegime;
  firmStateCode?: string;
  foreign?: boolean;
  billToStateCode?: string;
  chargesGst: boolean;
  hasOverrideReason: boolean;
}): string | null {
  if (args.foreign) {
    if (args.chosen !== 'EXPORT_LUT' && args.chargesGst && !args.hasOverrideReason) {
      return 'This bill-to is outside India, so the supply is normally a zero-rated export. Charging GST needs an override reason.';
    }
    return null;
  }
  const suggestion = suggestTaxRegime(args);
  if (!suggestion) return null;
  if (args.chosen === 'EXPORT_LUT') return null; // an explicit export choice for a domestic party is left to the user
  if (args.chosen === suggestion) return null;
  if (suggestion === 'INTER' && args.chosen === 'INTRA') {
    return 'The bill-to is in another state, so this should be IGST (inter-state), not CGST + SGST. Confirm to save as typed.';
  }
  if (suggestion === 'INTRA' && args.chosen === 'INTER') {
    return 'The bill-to is in your own state, so this should be CGST + SGST (intra-state), not IGST. Confirm to save as typed.';
  }
  return null;
}

export function classifyGstr1Invoice(inv: Invoice, parties?: Party[]): {
  table: Gstr1TableCode;
  exportType?: 'WPAY' | 'WOPAY';
  posCode: string;
  formattedPos: string;
  reason: string;
} {
  const billTo = resolveInvoiceBillTo(inv, parties);
  const buyerGstin = (inv.billToGstin || '').trim().toUpperCase();
  const hasDomesticGstin = !billTo.foreign && billTo.hasGstin && Boolean(buyerGstin);
  const posCode = billTo.posCode;
  const formattedPos = posCode ? formatPlaceOfSupply(posCode) : (inv.placeOfSupply || '').trim();

  if (inv.invoiceType === 'Credit Note' || inv.invoiceType === 'Debit Note') {
    return { table: '9B', posCode, formattedPos, reason: 'Credit / Debit Note' };
  }

  // A foreign bill-to is always the export / overseas section with POS 96, never B2C local
  if (billTo.foreign) {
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

  if ((inv.igstAmount || 0) > 0 && (inv.grandTotal || 0) > B2CL_THRESHOLD_INR) {
    return { table: '5A', posCode, formattedPos, reason: 'B2CL Inter-State > ₹1L' };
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

/**
 * Round 11c fix 4 (A2): the pre-export checks. Every failure is listed by invoice number, and the screen may say
 * "verified" only when this returns no issue at all.
 *
 *  - supplier GSTIN valid; recipient GSTIN: 15 characters, real state code, checksum (Indian bill-to only)
 *  - place of supply present
 *  - B2B rows have a GSTIN
 *  - invoice numbers unique in the period
 *  - no CGST/SGST on an inter-state or foreign invoice, no IGST on an intra-state one
 *  - lines add up to the saved taxable value and tax, and total = taxable + tax (+ round-off)
 */
export function validateGstr1Invoices(
  periodInvoices: Invoice[],
  firmDetails?: { gstin?: string; legalName?: string; lutNumber?: string } | null,
  parties?: Party[]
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
  const live = periodInvoices.filter(inv => inv.status !== 'Cancelled');

  // Invoice numbers must be unique inside the period
  const seen = new Map<string, number>();
  for (const inv of live) {
    const key = String(inv.invoiceNumber || '').trim().toUpperCase();
    if (key) seen.set(key, (seen.get(key) || 0) + 1);
  }
  seen.forEach((count, key) => {
    if (count > 1) {
      issues.push({
        severity: 'error',
        invoiceNumber: key,
        code: 'DUPLICATE_INVOICE_NUMBER',
        message: `${key}: this invoice number is used ${count} times in the period. Cancel the duplicate.`,
      });
    }
  });

  for (const inv of live) {
    const cls = classifyGstr1Invoice(inv, parties);
    const billTo = resolveInvoiceBillTo(inv, parties);
    const cgst = Number(inv.cgstAmount || 0);
    const sgst = Number(inv.sgstAmount || 0);
    const igst = Number(inv.igstAmount || 0);

    if (!inv.invoiceNumber) {
      issues.push({ severity: 'error', invoiceNumber: '(blank)', code: 'NUMBER_MISSING', message: `Invoice billed to ${inv.billToPartyName || 'unknown party'} has no invoice number.` });
    }

    if (!cls.posCode) {
      issues.push({
        severity: 'error',
        invoiceNumber: inv.invoiceNumber,
        code: 'POS_MISSING',
        message: `${inv.invoiceNumber}: Place of Supply is missing or unrecognized.`,
      });
    }

    // GSTIN checks apply to an Indian bill-to only (a foreign party has a VAT / tax id, not a GSTIN)
    const gstinText = String(inv.billToGstin || '').trim();
    if (!billTo.foreign && gstinText) {
      const buyerCheck = validateGSTIN(gstinText);
      if (!buyerCheck.isValid) {
        issues.push({
          severity: 'error',
          invoiceNumber: inv.invoiceNumber,
          code: 'BUYER_GSTIN_INVALID',
          message: `${inv.invoiceNumber} (${inv.billToPartyName}): ${buyerCheck.message}`,
        });
      } else if (!isIndianStateCode(gstinText.slice(0, 2))) {
        issues.push({
          severity: 'error',
          invoiceNumber: inv.invoiceNumber,
          code: 'BUYER_GSTIN_STATE',
          message: `${inv.invoiceNumber} (${inv.billToPartyName}): GSTIN ${gstinText} starts with ${gstinText.slice(0, 2)}, which is not a valid state code.`,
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

    if (inv.isExport && inv.billToGstin && !billTo.foreign && cls.table !== '6A' && cls.table !== '9B' && (inv.totalTax || 0) === 0) {
      issues.push({
        severity: 'error',
        invoiceNumber: inv.invoiceNumber,
        code: 'ZERO_TAX_DOMESTIC',
        message: `${inv.invoiceNumber}: Billed to domestic GSTIN ${inv.billToGstin} (${cls.formattedPos}) with ₹0 GST.`,
      });
    }

    // Saved lines must add up to the saved header (taxable value and tax)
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

    const headerTax = cgst + sgst + igst;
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
        severity: 'error',
        invoiceNumber: inv.invoiceNumber,
        code: 'SUBTOTAL_MISMATCH',
        message: `${inv.invoiceNumber}: Taxable value ₹${(inv.subtotal || 0).toFixed(2)} differs from line sum ₹${lineSubSum.toFixed(2)}.`,
      });
    }
    // Total = taxable + tax (+ round-off, never more than ₹1 apart)
    if (inv.invoiceType !== 'Credit Note') {
      const expectedTotal = Number(inv.subtotal || 0) + headerTax;
      if (Math.abs(Number(inv.grandTotal || 0) - expectedTotal) > 1.01) {
        issues.push({
          severity: 'error',
          invoiceNumber: inv.invoiceNumber,
          code: 'TOTAL_MISMATCH',
          message: `${inv.invoiceNumber}: Invoice value ₹${Number(inv.grandTotal || 0).toFixed(2)} is not taxable ₹${Number(inv.subtotal || 0).toFixed(2)} + tax ₹${headerTax.toFixed(2)}.`,
        });
      }
    }

    // CGST/SGST only for a supply inside the company's own state; IGST for every other state and for a foreign party
    if (inv.invoiceType !== 'Credit Note') {
      if (billTo.foreign && (cgst > 0 || sgst > 0)) {
        issues.push({
          severity: 'error',
          invoiceNumber: inv.invoiceNumber,
          code: 'CGST_ON_FOREIGN',
          message: `${inv.invoiceNumber} (${inv.billToPartyName}, ${billTo.country || 'overseas'}): this export invoice carries CGST/SGST (an export carries IGST only, or 0% under LUT). It is left out of the GSTR-1 sections and totals until it is cancelled and raised again.`,
        });
      } else if (!billTo.foreign && firmState && cls.posCode) {
        const sameState = cls.posCode === firmState;
        if (sameState && igst > 0) {
          issues.push({
            severity: 'error',
            invoiceNumber: inv.invoiceNumber,
            code: 'IGST_ON_INTRASTATE',
            message: `${inv.invoiceNumber}: Intra-state POS ${cls.formattedPos} has IGST instead of CGST+SGST.`,
          });
        }
        if (!sameState && (cgst > 0 || sgst > 0)) {
          issues.push({
            severity: 'error',
            invoiceNumber: inv.invoiceNumber,
            code: 'CGST_ON_INTERSTATE',
            message: `${inv.invoiceNumber}: Inter-state POS ${cls.formattedPos} has CGST/SGST instead of IGST.`,
          });
        }
      }
    }
  }

  return issues;
}

/**
 * Fix 11 F3: an inter-state supply to an unregistered person above this invoice value goes to B2CL (Table 5).
 * ₹1,00,000 since 1-Aug-2024 (it was ₹2,50,000 before). DRAFT: check with your CA.
 */
export const B2CL_THRESHOLD_INR = 100000;

/** Fix 11 F2: the company's state code from its own GSTIN (blank when it has none; no '24' / Gujarat default). */
export function firmStateCodeOf(firm: { gstin?: string } | null | undefined): string {
  const g = String(firm?.gstin || '').trim().toUpperCase();
  return /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(g) ? g.slice(0, 2) : '';
}

export function computeGstr1HsnSummary(activeInvoices: Invoice[], firmStateCode = '', parties?: Party[]): Gstr1HsnSummaryRow[] {
  const map = new Map<string, Gstr1HsnSummaryRow>();

  for (const inv of activeInvoices) {
    const sign = inv.invoiceType === 'Credit Note' ? -1 : 1;
    const fx = Number(inv.exchangeRate) > 0 ? Number(inv.exchangeRate) : 0;
    const cls = classifyGstr1Invoice(inv, parties);
    const isInter = cls.posCode === '96' || (firmStateCode && cls.posCode && cls.posCode !== firmStateCode) || (inv.igstAmount || 0) > 0;

    for (const li of inv.lineItems || []) {
      // Fix 9 D11: no made-up SAC in the HSN summary; a line saved without one is listed as "SAC missing"
      const sacCode = String(li.hsnSacCode || '').trim() || SAC_MISSING;
      const gstRate = Number(li.gstRate || 0);
      const uqc = 'OTH';
      const key = `${sacCode}::${gstRate}`;
      // Fix 11 C8 / F3: the line's saved INR value and saved GST (what was printed); old lines without them fall back
      const baseAmt = lineTaxableINR(li as any, { exchangeRate: fx }) ?? 0;
      const taxAmt = lineGstINR(li as any, { exchangeRate: fx });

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
  // Fix 11 F3: numbered documents only (no Draft, no Proforma, nothing deleted); cancelled ones are counted as cancelled
  allPeriodInvoices = (allPeriodInvoices || []).filter(i =>
    String(i.invoiceNumber || '').trim() && i.status !== 'Draft' && i.invoiceType !== 'Proforma' && !(i as any).deletedAt && !(i as any).deleted_at);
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
  const debitNotes = allPeriodInvoices.filter(i => i.invoiceType === 'Debit Note');

  return [
    summarize('Invoices for outward supply', taxInvoices),
    summarize('Debit Note', debitNotes),
    summarize('Credit Note', creditNotes),
  ].filter(r => r.totalIssued > 0);
}


/** G9: the default payment mode of a receipt: SWIFT / wire when the invoice is to a foreign party, else RTGS / NEFT. */
export function defaultPaymentMode(inv: Partial<Invoice> | null | undefined, parties?: Party[]): 'SWIFT / Wire' | 'RTGS / NEFT' {
  return inv && resolveInvoiceBillTo(inv, parties).foreign ? 'SWIFT / Wire' : 'RTGS / NEFT';
}
