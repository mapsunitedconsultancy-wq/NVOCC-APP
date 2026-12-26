/**
 * Fix 10 D9: e-invoice (IRP INV-01) and e-way bill JSON — "ready to switch on" (R-f).
 * We never call the IRP / GSP / e-way APIs and never store an API key. These builders produce the government-schema
 * JSON the company uploads on the IRP offline tool / e-way portal itself, and the IRN / Ack / QR are typed back by hand.
 * DRAFT (R-m) until a CA confirms the field mapping.
 */
import { Invoice } from '../types';
import { parseStandardDate } from '../utils/systemClock';
import { lineGstINR, lineTaxableINR } from './moneyFacts';

export const EINVOICE_DRAFT_NOTE = 'DRAFT — confirm this JSON against the current IRP (INV-01) / e-way bill schema with your CA before upload. The app never files it; upload it on the government portal yourself.';

/** Adapter a real GSP would implement later. The stub never connects. */
export interface EInvoiceProvider {
  name: string;
  connected: boolean;
  generateIrn(inv: Invoice): Promise<{ ok: false; status: 'Not connected'; detail: string }>;
}
export const notConnectedIrp: EInvoiceProvider = {
  name: 'Not connected',
  connected: false,
  async generateIrn() {
    return { ok: false, status: 'Not connected', detail: 'Connect a GSP in Settings. Until then, upload the e-invoice JSON on the IRP portal and paste the IRN / Ack / QR back here.' };
  },
};

function govDate(display?: string): string {
  const d = parseStandardDate(String(display || '').trim());
  if (!d || isNaN(d.getTime())) return '';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${d.getFullYear()}`; // IRP wants DD/MM/YYYY
}

const n2 = (v: any) => Math.round((Number(v) || 0) * 100) / 100;

export interface EInvoiceSeller {
  gstin: string;
  legalName: string;
  address: string;
  location: string;
  stateCode: string;
  pin?: string;
}

/** Build the IRP INV-01 e-invoice JSON object for one invoice. Figures come from the saved invoice (R-c). */
export function buildEInvoiceJson(inv: Invoice, seller: EInvoiceSeller): any {
  const cgst = n2(inv.cgstAmount), sgst = n2(inv.sgstAmount), igst = n2(inv.igstAmount);
  // Fix 11 F3: every figure is the SAVED one in INR (the line's INR value and its saved GST), never worked out again
  const isIgst = igst > 0 && cgst + sgst === 0;
  const items = (inv.lineItems || []).map((li, i) => {
    const taxable = n2(lineTaxableINR(li as any, inv as any) ?? 0);
    const rate = Number(li.gstRate || 0);
    const tax = lineGstINR(li as any, inv as any);
    return {
      SlNo: String(i + 1),
      PrdDesc: String(li.description || '').slice(0, 300),
      IsServc: 'Y',
      HsnCd: String(li.hsnSacCode || (li as any).sacCode || ''),
      Qty: Number(li.quantity || 0),
      Unit: String(li.unit || 'OTH').slice(0, 8).toUpperCase(),
      UnitPrice: n2(li.rate),
      TotAmt: taxable,
      AssAmt: taxable,
      GstRt: rate,
      IgstAmt: isIgst ? n2(tax) : 0,
      CgstAmt: isIgst ? 0 : n2(tax / 2),
      SgstAmt: isIgst ? 0 : n2(tax - n2(tax / 2)),
      TotItemVal: n2(taxable + tax),
    };
  });
  return {
    Version: '1.1',
    // Fix 11 F3: an export with IGST is EXPWP (with payment), without IGST EXPWOP (under LUT); a debit note is DBN
    TranDtls: { TaxSch: 'GST', SupTyp: inv.isExport ? (igst > 0 ? 'EXPWP' : 'EXPWOP') : 'B2B', RegRev: inv.isReverseCharge ? 'Y' : 'N' },
    DocDtls: { Typ: inv.invoiceType === 'Credit Note' ? 'CRN' : inv.invoiceType === 'Debit Note' ? 'DBN' : 'INV', No: inv.invoiceNumber, Dt: govDate(inv.invoiceDate) },
    SellerDtls: {
      Gstin: seller.gstin, LglNm: seller.legalName, Addr1: String(seller.address || '').slice(0, 100),
      Loc: seller.location || '', Pin: Number(String(seller.pin || '').replace(/\D/g, '')) || undefined, Stcd: seller.stateCode,
    },
    BuyerDtls: {
      Gstin: inv.billToGstin || 'URP', LglNm: inv.billToPartyName, Pos: inv.billToStateCode || inv.placeOfSupply || '96',
      Addr1: String(inv.billToAddress || '').slice(0, 100), Loc: inv.billToState || '', Stcd: inv.billToStateCode || '96',
    },
    ItemList: items,
    ValDtls: {
      AssVal: n2(inv.subtotal), CgstVal: cgst, SgstVal: sgst, IgstVal: igst,
      RndOffAmt: n2(inv.roundOff), TotInvVal: n2(inv.grandTotal),
    },
  };
}

export interface EwayGoods {
  fromGstin: string;
  fromPlace: string;
  fromStateCode: string;
  toGstin?: string;
  toPlace: string;
  toStateCode: string;
  docNo: string;
  docDate: string;
  value: number;
  hsnCode?: string;
  vehicleNo?: string;
  transMode?: '1' | '2' | '3' | '4'; // road/rail/air/ship
  distanceKm?: number;
}

/** Build an e-way bill JSON object. The company uploads it on the e-way portal itself (R-f). */
export function buildEwayBillJson(g: EwayGoods): any {
  return {
    version: '1.0.0523',
    billLists: [{
      userGstin: g.fromGstin,
      supplyType: 'O',
      subSupplyType: '1',
      docType: 'INV',
      docNo: g.docNo,
      docDate: govDate(g.docDate),
      fromGstin: g.fromGstin,
      fromPincode: 0,
      fromStateCode: Number(g.fromStateCode) || 0,
      fromPlace: g.fromPlace,
      actualFromStateCode: Number(g.fromStateCode) || 0,
      toGstin: g.toGstin || 'URP',
      toPincode: 0,
      toStateCode: Number(g.toStateCode) || 0,
      toPlace: g.toPlace,
      actualToStateCode: Number(g.toStateCode) || 0,
      totalValue: n2(g.value),
      totInvValue: n2(g.value),
      transMode: g.transMode || '1',
      transDistance: String(g.distanceKm || 0),
      vehicleNo: g.vehicleNo || '',
      vehicleType: 'R',
      itemList: [{ productName: 'Freight', hsnCode: Number(String(g.hsnCode || '9965').replace(/\D/g, '')) || 9965, quantity: 1, qtyUnit: 'OTH', taxableAmount: n2(g.value) }],
    }],
  };
}

/** Download helper string (pretty JSON). */
export function eInvoiceFileName(inv: Invoice): string {
  return `e-invoice_${String(inv.invoiceNumber || 'INV').replace(/[^\w-]/g, '_')}.json`;
}
