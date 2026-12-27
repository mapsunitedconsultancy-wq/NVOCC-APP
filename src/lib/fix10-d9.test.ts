/**
 * Fix 10 — D9 e-invoice (INV-01) + e-way bill JSON. Run: npx tsx src/lib/fix10-d9.test.ts
 */
import { buildEInvoiceJson, buildEwayBillJson, eInvoiceFileName, notConnectedIrp, EINVOICE_DRAFT_NOTE } from './eInvoice';
import { Invoice } from '../types';
import { readFileSync } from 'fs';
import { join } from 'path';

let passed = 0, failed = 0;
function ok(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
}
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const inv = (o: Partial<Invoice>): Invoice => ({
  id: 'I1', invoiceNumber: 'MT/26-27/0001', invoiceType: 'Tax Invoice', invoiceDate: '10-Dec-2026', dueDate: '25-Dec-2026',
  billToPartyId: 'p1', billToPartyName: 'Tapi Chem', billToAddress: 'Plot 1', billToGstin: '24ABCDE1234F1Z5', billToState: 'Gujarat', billToStateCode: '24',
  placeOfSupply: '24', isExport: false, isReverseCharge: false,
  lineItems: [{ id: 'l1', hsnSacCode: '996521', description: 'Ocean Freight', quantity: 1, unit: 'CNTR', rate: 100000, currency: 'INR', amount: 100000, gstRate: 18, gstAmount: 18000, totalAmount: 118000 }],
  subtotal: 100000, cgstAmount: 9000, sgstAmount: 9000, igstAmount: 0, totalTax: 18000, roundOff: 0, grandTotal: 118000,
  amountInWords: '', amountPaid: 0, balanceDue: 118000, status: 'Issued', paymentTerms: '', ...o,
} as Invoice);

const seller = { gstin: '24AAAAA0000A1Z5', legalName: 'Mapstesting Pvt Ltd', address: 'Mundra', location: 'Mundra', stateCode: '24', pin: '370421' };

console.log('D9 — e-invoice JSON (INV-01)');
const j = buildEInvoiceJson(inv({}), seller);
ok('version 1.1', j.Version === '1.1');
ok('doc number + DD/MM/YYYY date', j.DocDtls.No === 'MT/26-27/0001' && j.DocDtls.Dt === '10/12/2026');
ok('seller GSTIN', j.SellerDtls.Gstin === '24AAAAA0000A1Z5');
ok('buyer GSTIN', j.BuyerDtls.Gstin === '24ABCDE1234F1Z5');
ok('one item with HSN', j.ItemList.length === 1 && j.ItemList[0].HsnCd === '996521');
ok('intra-state splits CGST+SGST', j.ItemList[0].CgstAmt === 9000 && j.ItemList[0].SgstAmt === 9000 && j.ItemList[0].IgstAmt === 0);
ok('values total matches invoice', j.ValDtls.TotInvVal === 118000 && j.ValDtls.AssVal === 100000);

const jIgst = buildEInvoiceJson(inv({ cgstAmount: 0, sgstAmount: 0, igstAmount: 18000, billToStateCode: '27', billToState: 'Maharashtra' }), seller);
ok('inter-state uses IGST', jIgst.ItemList[0].IgstAmt === 18000 && jIgst.ItemList[0].CgstAmt === 0);
ok('export supply type EXPWOP', buildEInvoiceJson(inv({ isExport: true }), seller).TranDtls.SupTyp === 'EXPWOP');
ok('file name is per-invoice', eInvoiceFileName(inv({})) === 'e-invoice_MT_26-27_0001.json');

console.log('D9 — e-way bill JSON');
const e = buildEwayBillJson({ fromGstin: '24AAAAA0000A1Z5', fromPlace: 'Mundra', fromStateCode: '24', toPlace: 'Ahmedabad', toStateCode: '24', docNo: 'LR-1', docDate: '10-Dec-2026', value: 25000, vehicleNo: 'GJ01AB1234' });
ok('one bill in list', Array.isArray(e.billLists) && e.billLists.length === 1);
ok('doc no + date DD/MM/YYYY', e.billLists[0].docNo === 'LR-1' && e.billLists[0].docDate === '10/12/2026');
ok('vehicle + value carried', e.billLists[0].vehicleNo === 'GJ01AB1234' && e.billLists[0].totalValue === 25000);
ok('state codes are numeric', e.billLists[0].fromStateCode === 24 && e.billLists[0].toStateCode === 24);

console.log('D9 — adapter stub never connects (R-f)');
ok('IRP stub not connected', notConnectedIrp.connected === false);
ok('draft note mentions CA / IRP', /CA/.test(EINVOICE_DRAFT_NOTE) && /IRP/.test(EINVOICE_DRAFT_NOTE));

console.log('D9 — wiring');
ok('invoice type has ackDate + signedInvoiceQr', /ackDate\?: string;[\s\S]*signedInvoiceQr\?: string;/.test(read('src/types/index.ts')));
ok('Settings has e-invoice enable + GSP', /data-einvoice-enabled/.test(read('src/pages/settings/SettingsPage.tsx')) && /data-einvoice-gsp/.test(read('src/pages/settings/SettingsPage.tsx')));
ok('Invoicing shows IRN/Ack/QR + JSON download', /data-einvoice-irn/.test(read('src/pages/invoicing/InvoicingPage.tsx')) && /data-einvoice-json/.test(read('src/pages/invoicing/InvoicingPage.tsx')));
ok('print shows the signed QR when present', /data-einvoice-qr/.test(read('src/components/common/PrintModal.tsx')));
ok('trucking trip has e-way bill JSON', /data-trip-eway-json/.test(read('src/pages/transport/TruckingJobsPage.tsx')));

(async () => {
  const r = await notConnectedIrp.generateIrn(inv({}));
  ok('IRP stub returns Not connected', r.ok === false && r.status === 'Not connected');
  console.log(`\nfix10-d9: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
})();
