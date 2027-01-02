import {
  QuotationChargeBasis,
  QuotationChargeLine,
  QuotationCurrency,
  QuotationEquipmentRow,
  SalesQuotation,
} from '../types/v4Types';
import { CURRENCIES } from '../lib/exchangeRates';
/**
 * Fix 11 F1: no built-in exchange rates. A quote converts with the rates saved on it (fxRates) or the company rate the
 * screen fills in; a currency with no rate is 0 ("Rate not set"), never a made-up figure.
 */
export const UNSET_FX_RATES: Record<QuotationCurrency, number> = Object.fromEntries(CURRENCIES.map(c => [c, c === 'INR' ? 1 : 0])) as Record<QuotationCurrency, number>;

export const QUOTATION_EQUIPMENT_TYPES = [
  "20'GP",
  "40'GP",
  "40'HC",
  "45'HC",
  "20'RF",
  "40'RF",
  "20'OT",
  "40'FR",
] as const;

export const ICC_2020_INCOTERMS = [
  'EXW',
  'FOB',
  'FCA',
  'CFR',
  'CIF',
  'CIP',
  'DAP',
  'DDP',
  'DPU',
] as const;

export const PLACE_OF_RECEIPT_SUGGESTIONS = [
  'Morbi, Gujarat',
  'Bhuj, Gujarat',
  'Mundra CFS',
  'Gandhidham, Gujarat',
  'Ahmedabad ICD (INSAU)',
  'Rajkot Industrial Estate',
  'Vapi GIDC, Gujarat',
  'Bhiwandi Logistics Park',
];

export const QUOTE_CARRIERS = [
  'Maersk',
  'MSC',
  'CMA CGM',
  'Hapag-Lloyd',
  'COSCO',
  'ONE',
  'Wan Hai',
  'ZIM',
] as const;

// Round 11c (C1): the port list is shared (src/lib/portList.ts); the quote form uses <PortSelect>.
export function calculateTransitDays(etd?: string, eta?: string): number {
  if (!etd || !eta) return 0;
  const start = new Date(`${etd}T00:00:00Z`).getTime();
  const end = new Date(`${eta}T00:00:00Z`).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return 0;
  return Math.round((end - start) / 86400000);
}

import { parseStandardDate, getSystemDateISO } from './systemClock';

export function isQuoteExpired(validTill?: string, todayIso?: string): boolean {
  if (!validTill) return false;
  const parsedValid = parseStandardDate(validTill);
  const parsedRef = todayIso ? parseStandardDate(todayIso) : new Date();
  if (isNaN(parsedValid.getTime()) || isNaN(parsedRef.getTime())) {
    const ref = todayIso || getSystemDateISO();
    return validTill < ref;
  }
  const uValid = Date.UTC(parsedValid.getFullYear(), parsedValid.getMonth(), parsedValid.getDate());
  const uRef = Date.UTC(parsedRef.getFullYear(), parsedRef.getMonth(), parsedRef.getDate());
  return uValid < uRef;
}

export function normalizeQuoteValidity(
  issueDate?: string,
  validTill?: string,
  validityDays: number = 14
): string {
  const base = issueDate ? parseStandardDate(issueDate) : new Date();
  const baseDate = isNaN(base.getTime()) ? new Date() : base;
  if (validTill) {
    const parsedValid = parseStandardDate(validTill);
    if (!isNaN(parsedValid.getTime())) {
      const uBase = Date.UTC(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate());
      const uValid = Date.UTC(parsedValid.getFullYear(), parsedValid.getMonth(), parsedValid.getDate());
      if (uValid >= uBase) return validTill;
    }
  }
  const computed = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + Math.max(1, validityDays));
  const y = computed.getFullYear();
  const m = String(computed.getMonth() + 1).padStart(2, '0');
  const d = String(computed.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function validateCbmAgainstContainers(
  equipmentRows: QuotationEquipmentRow[],
  volumeCbm: number
): string | null {
  const totalContainers = equipmentRows.reduce((sum, r) => sum + (Number(r.qty) || 0), 0);
  if (totalContainers > 0 && (!Number.isFinite(volumeCbm) || volumeCbm <= 0)) {
    return 'Volume (CBM) must be greater than 0 when containers are selected.';
  }
  return null;
}

// Fix 16 1.5: the quick-add chips are the company's Charge Master heads, priced by the one price finder (the old chip
// list carried made-up buy / sell prices and is gone).

export interface LaneChargeTemplate {
  id: string;
  name: string;
  /** Fix 15b E3: the lane it was saved for (older templates have none and are picked by hand only) */
  polCode?: string;
  podCode?: string;
  equipment?: string;
  lines: Array<Omit<QuotationChargeLine, 'id' | 'amount'>>;
}

// Fix 16 1.5: no built-in lane sets (they carried made-up prices). A company saves its own sets from a quote; prices
// come from Commercial > Tariff.

export const TERMS_TEMPLATES: Array<{ label: string; paymentTerms: string; body: string }> = [
  {
    // B5: the DEFAULT for a new quote is plain and carries no invented credit term or figure. The user edits the terms
    // on the quote, or picks one of the specific templates below.
    label: 'Plain · 14-day validity',
    paymentTerms: 'As agreed',
    body: '1. Quote valid for 14 days from the issue date, subject to space and equipment availability.\n2. Detention / demurrage beyond the free time stated on this quotation is charged at actuals.\n3. Rates are subject to carrier GRI / PSS and applicable statutory levies.\n4. This is a quotation, not a confirmed booking.',
  },
  {
    label: 'Standard · 14-day validity · 15 days credit',
    paymentTerms: '15 Days Credit from B/L Date',
    body: '1. Quote valid for 14 days from Issue Date; subject to equipment availability and carrier GRI.\n2. Standard Credit: 15 Days from Bill of Lading sailing date.\n3. Detention / demurrage beyond the free time stated on this quotation is charged at actuals.\n4. Marine Insurance excluded unless explicitly contracted in writing.\n5. Late payment beyond the credit term may attract interest as agreed in writing; cancellation after gate-in billed at actuals.',
  },
  {
    label: 'LC-backed Shipment · Bank Presentation',
    paymentTerms: '100% Against Confirmed Irrevocable L/C',
    body: '1. Freight & Origin Charges payable strictly prior to HBL release or against confirmed L/C negotiation.\n2. Switch / B/L amendment charges at actuals post SI cutoff.\n3. Free time at POD as stated on this quotation, subject to L/C issuing bank endorsement.\n4. Quote subject to space protection and seasonal PSS.',
  },
  {
    label: 'Advance 100% · Cash Against B/L Release',
    paymentTerms: '100% Advance Prior to B/L Release',
    body: '1. 100% freight and origin local charges payable in cleared INR/USD prior to HBL issuance.\n2. All destination charges (THC-D, DO fee, customs duty) on Consignee account.\n3. Rate valid strictly until Expiry Date shown above.',
  },
];

export function computeChargeFinancials(
  chargeLines: QuotationChargeLine[],
  fxRates: Partial<Record<QuotationCurrency, number>> = UNSET_FX_RATES
): {
  currencyTotals: Record<QuotationCurrency, number>;
  sellTotalINR: number;
  buyTotalINR: number;
  marginINR: number;
  marginPct: number;
  offeredRateUSD: number;
  buyMissing: boolean;
  /** Fix 11 F1: a line's currency has no rate; the INR totals leave it out and the screen shows "Rate not set" */
  rateMissing: boolean;
} {
  const currencyTotals: Record<QuotationCurrency, number> = Object.fromEntries(CURRENCIES.map(c => [c, 0])) as Record<QuotationCurrency, number>;
  let sellTotalINR = 0;
  let buyTotalINR = 0;
  let anyBuyTyped = false;
  let rateMissing = false;

  for (const line of chargeLines) {
    const qty = Number(line.qty) || 0;
    const sellAmt = qty * (Number(line.rate) || 0);
    const buyAmt = qty * (Number(line.buyRate) || 0);
    if (Number(line.buyRate) > 0) anyBuyTyped = true;
    const fx = line.currency === 'INR' ? 1 : Number(fxRates?.[line.currency]) || 0;
    if (line.currency !== 'INR' && !(fx > 0) && sellAmt + buyAmt > 0) rateMissing = true;
    currencyTotals[line.currency] = (currencyTotals[line.currency] || 0) + sellAmt;
    sellTotalINR += sellAmt * fx;
    buyTotalINR += buyAmt * fx;
  }

  const usdFx = Number(fxRates?.USD) || 0;
  const sellINR = Math.round(sellTotalINR);
  const buyINR = Math.round(buyTotalINR);
  const marginINR = sellINR - buyINR;
  const marginPct = sellINR > 0 ? Math.round((marginINR / sellINR) * 1000) / 10 : 0;
  const offeredRateUSD = usdFx > 0 ? Math.round(sellINR / usdFx) : 0;
  // B5: a margin with no buy rate typed is meaningless — flag it instead of showing a 100% margin.
  const buyMissing = sellINR > 0 && !anyBuyTyped;

  return { currencyTotals, sellTotalINR: sellINR, buyTotalINR: buyINR, marginINR, marginPct, offeredRateUSD, buyMissing, rateMissing };
}

export function hydrateQuoteChargeLines(quote: SalesQuotation): QuotationChargeLine[] {
  // B5: when the quote carries a charge-line array (even an empty one, a quote the user left with no lines) it is
  // honoured exactly — the reconstruction below runs only for legacy quotes that never stored a line array.
  if (Array.isArray(quote.chargeLines)) {
    return quote.chargeLines.map(l => ({
      ...l,
      amount: Math.round((Number(l.qty) || 0) * (Number(l.rate) || 0) * 100) / 100,
    }));
  }
  // B5 / R-c: a quote that was saved with no charge lines keeps none — we never invent a freight buy margin
  // (0.85×), a THC guess or a Rs 4,500 documentation fee. Only the rates the user actually typed are rebuilt,
  // with the buy rate left at 0 (so the margin reads "Buy rate missing" rather than a fabricated figure).
  const qty = Math.max(1, quote.containerCount || 1);
  const lines: QuotationChargeLine[] = [];
  const freightPerBox = Math.round(Number(quote.offeredRateUSD) || 0);
  if (freightPerBox > 0) {
    lines.push({
      id: `${quote.id}-oft`,
      code: 'OFT',
      description: `Ocean Freight (${quote.containerType || "40'HC"})`,
      basis: 'Per Container',
      qty,
      currency: 'USD',
      buyRate: 0,
      rate: freightPerBox,
      amount: qty * freightPerBox,
      paymentTerm: 'Prepaid',
    });
  }
  const originINR = Math.round(Number(quote.originChargesINR) || 0);
  if (originINR > 0) {
    lines.push({
      id: `${quote.id}-thco`,
      code: 'THC-O',
      description: 'Origin Terminal Handling & Port Charges',
      basis: 'Per Container',
      qty,
      currency: 'INR',
      buyRate: 0,
      rate: Math.round(originINR / qty),
      amount: originINR,
      paymentTerm: 'Prepaid',
    });
  }
  return lines;
}

/**
 * Single source of truth for Quotation Totals (Q1):
 * List/Kanban cards, Quote Detail, and Quote PDF all read from this helper.
 */
export function getCanonicalQuoteTotals(quote: SalesQuotation): {
  chargeLines: QuotationChargeLine[];
  financials: ReturnType<typeof computeChargeFinancials>;
  totalUsdDisplay: number;
  totalSellINR: number;
  perContainerUsd: number;
  marginINR: number;
  marginPct: number;
  buyMissing: boolean;
} {
  const chargeLines = hydrateQuoteChargeLines(quote);
  const financials = computeChargeFinancials(chargeLines, quote.fxRates || UNSET_FX_RATES);
  const qty = Math.max(1, quote.containerCount || 1);
  const oftUsd = chargeLines
    .filter(l => l.currency === 'USD')
    .reduce((sum, l) => sum + (Number(l.qty) || 0) * (Number(l.rate) || 0), 0);
  const totalUsdDisplay = Math.round(oftUsd > 0 ? oftUsd : financials.offeredRateUSD);
  return {
    chargeLines,
    financials,
    totalUsdDisplay,
    totalSellINR: financials.sellTotalINR,
    perContainerUsd: Math.round(totalUsdDisplay / qty),
    marginINR: financials.marginINR,
    marginPct: financials.marginPct,
    buyMissing: financials.buyMissing,
  };
}

export function formatEquipmentSummary(quote: SalesQuotation): string {
  if (quote.equipmentRows && quote.equipmentRows.length > 0) {
    return quote.equipmentRows.map(r => `${r.qty}x ${r.containerType}`).join(' + ');
  }
  return `${quote.containerCount || 1}x ${quote.containerType || "40'HC"}`;
}
