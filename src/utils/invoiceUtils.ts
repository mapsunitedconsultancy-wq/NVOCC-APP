import { Invoice, InvoiceLineItem } from '../types';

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
