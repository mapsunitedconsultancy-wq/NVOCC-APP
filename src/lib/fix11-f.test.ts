/**
 * Fix 11 Part F: money (exchange rates, invoices, GST outputs, receipts and bank matching, vendor bills, agent ledger).
 * Run: npx tsx src/lib/fix11-f.test.ts   (prints one line per case, exits non-zero on a failure)
 */
import { readFileSync } from 'node:fs';
import { resolveChargeGstRate, invoiceChargeMasterProblems, lineChargeGst, validateInvoiceGstOverrides } from '../utils/invoiceUtils';
import { amountInWordsINR, numberToWordsINR, formatINR } from '../utils/formatters';
import { invoiceDefaultTerms } from './invoiceDue';
import { invoiceDocHeading } from './invoicePrintView';
import { paymentProblems, tdsWarning } from './invoicePayments';
import { isGstReportable, lineGstINR } from './moneyFacts';
import { B2CL_THRESHOLD_INR, classifyGstr1Invoice, computeGstr1DocSummary, firmStateCodeOf } from './gstCompliance';
import { invoiceRateRows } from './gstr1Rows';
import { buildEInvoiceJson } from './eInvoice';
import { buildTallyVouchersXml, buildTallyLedgerMastersXml } from './tallyExport';
import { bankDateIso, paymentModeFromNarration, suggestMatches, tdsForMatch } from './bankMatch';
import { VENDOR_COST_HEADS, findDuplicateVendorBill, vendorApproveProblem, vendorBillMoney, vendorDeleteProblem, vendorPaymentProblems, withVendorPayments } from './vendorBills';
import { payablesTotals } from './payablesTotals';
import { ledgerTotalsByCurrency, runningBalances } from './agentLedger';
import { computeJobPnl } from './jobPnl';
import { ddInvoiceDraft } from './ddInvoice';
import { setTestNow } from './time';

setTestNow(new Date('2026-12-20T10:00:00+05:30'));

let passed = 0;
let failed = 0;
const ok = (name: string, cond: unknown, extra?: unknown) => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`not ok - ${name}${extra !== undefined ? ` :: ${JSON.stringify(extra)}` : ''}`); }
};
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

const CM: any[] = [
  { id: 'cm1', code: 'OFT', name: 'Ocean Freight', category: 'Ocean Freight', sacCode: '996511', gstRate: 0, defaultCurrency: 'USD', defaultRate: 0, exportZeroRatedUnderLut: true },
  { id: 'cm2', code: 'THC', name: 'Terminal Handling', category: 'THC', sacCode: '996719', gstRate: 18, defaultCurrency: 'INR', defaultRate: 0, exportZeroRatedUnderLut: false },
  { id: 'cm3', code: 'DET', name: 'Detention Charges', category: 'Detention', sacCode: '996713', gstRate: 12, defaultCurrency: 'INR', defaultRate: 0, exportZeroRatedUnderLut: false },
];

// ───────────────────────────── F1 ─────────────────────────────
{
  const files = ['../utils/invoiceUtils.ts', './jobPnl.ts', '../utils/automationChains.ts', /* Fix 11 I1: integrationsService.ts deleted */ '../utils/quotationHelpers.ts', '../pages/shipments/CreateShipmentModal.tsx'];
  const bad = files.filter(f => /DEFAULT_FX_RATES|USD_TO_INR_RATE|getDefaultFxRate|\b84\.25\b(?!.*(silent|no built-in|never))/.test(read(f).split('\n').filter(l => !/^\s*(\/\/|\*)/.test(l)).join('\n')));
  ok('F1: no fixed exchange-rate constant left in the rate code (DEFAULT_FX_RATES / USD_TO_INR_RATE / getDefaultFxRate / 84.25)', bad.length === 0, bad);
  const job: any = { id: 'J1', jobType: 'Export', status: 'booked', charges: [{ id: 'c1', chargeName: 'Ocean Freight', currency: 'USD', sellRate: 1000, amount: 1000, isCost: false }] };
  const pnl: any = computeJobPnl(job, [], [], () => 0);
  ok('F1: a USD job with an empty rate table is "Rate not set", never priced at a built-in rate', pnl.rateMissing && pnl.rateMissing.length > 0 || pnl.rateMissing === true, pnl.rateMissing);
}

// ───────────────────────────── F2 ─────────────────────────────
{
  const unknown = resolveChargeGstRate('Fumigation charges', CM, false);
  ok('F2: a charge not in the Charge Master has no SAC and no rate (no keyword guess of 18% / 5%)', !unknown.found && unknown.gstRate === 0 && unknown.sacCode === '', unknown);
  const known = resolveChargeGstRate('Terminal Handling — Origin', CM, false);
  ok('F2: a Charge Master charge gives its own SAC and rate', known.found && known.gstRate === 18 && known.sacCode === '996719', known);
  ok('F2: resolveChargeGstRate with no Charge Master guesses nothing', !resolveChargeGstRate('Ocean Freight').found && resolveChargeGstRate('Ocean Freight').gstRate === 0);
  const probs = invoiceChargeMasterProblems([
    { description: 'Terminal Handling', hsnSacCode: '996719', amount: 1000, gstRate: 18 } as any,
    { description: 'Fumigation charges', hsnSacCode: '', amount: 500, gstRate: 0 } as any,
  ], CM, false);
  ok('F2: a line whose charge has no SAC / GST rate in the Charge Master blocks issue with the plain message', probs.length === 1 && probs[0] === 'Set the SAC and GST rate for Fumigation charges in Charge Master', probs);
  ok('F2: a D&D line found by its Charge Master SAC passes', lineChargeGst({ description: 'Import detention MSCU1234565: 01-Dec to 05-Dec-2026', hsnSacCode: '996713' }, CM).found);
  const gst = validateInvoiceGstOverrides([{ description: 'Fumigation charges', gstRate: 18, amount: 100 } as any], CM, false, 'PER_LINE');
  ok('F2: the override check skips a charge that is not in the Charge Master (that one is blocked instead)', gst.missingReasons.length === 0);
  const terms = invoiceDefaultTerms({ creditDays: 30, usdRate: 90.5, rateDate: '01-Dec-2026' });
  ok('F2: default terms come from the credit days and the rate used (no 14 days, no 18% interest, no "RBI reference rate")',
    terms[0] === 'Payment due within 30 days of the invoice date.' && terms.some(t => t.includes('₹90.50 per USD')) && !terms.some(t => /interest|RBI|14 days/i.test(t)), terms);
  ok('F2: 0 credit days = due on receipt; no USD line = no rate line', invoiceDefaultTerms({ creditDays: 0 })[0] === 'Payment due on receipt.' && !invoiceDefaultTerms({ creditDays: 0 }).some(t => t.includes('USD')));
  ok('F2: amount in words keeps the paise', amountInWordsINR(102965.4) === 'Indian Rupees One Lakh Two Thousand Nine Hundred and Sixty Five and Forty Paise Only', amountInWordsINR(102965.4));
  ok('F2: whole rupees read as before', numberToWordsINR(118000) === 'One Lakh Eighteen Thousand Rupees Only' && amountInWordsINR(1000) === 'Indian Rupees One Thousand Only');
  ok('F2: a Proforma prints "Proforma Invoice", never "Tax Invoice"', invoiceDocHeading({ invoiceType: 'Proforma' }).title === 'Proforma Invoice' && invoiceDocHeading({ invoiceType: 'Tax Invoice' }).title === 'Tax Invoice');
  ok('F2: a Debit Note prints its own heading', invoiceDocHeading({ invoiceType: 'Debit Note' }).title === 'Debit Note');
  const base = { amount: 1000, tds: 0, open: 5000, date: '2026-12-19', mode: 'NEFT', todayIso: '2026-12-20' };
  ok('F2: no receipt on a Draft invoice', paymentProblems({ ...base, invoice: { status: 'Draft', invoiceType: 'Tax Invoice' } }).some(p => p.includes('a Draft')));
  ok('F2: no receipt on a Proforma', paymentProblems({ ...base, invoice: { status: 'Issued', invoiceType: 'Proforma' } }).some(p => p.includes('a Proforma')));
  ok('F2: an issued invoice takes a receipt', paymentProblems({ ...base, invoice: { status: 'Issued', invoiceType: 'Tax Invoice', subtotal: 5000 } }).length === 0);
  const inv = { status: 'Issued', invoiceType: 'Tax Invoice', subtotal: 10000 };
  ok('F2: TDS above 10% of the taxable value needs a confirm', tdsWarning(1500, inv) !== '' && paymentProblems({ ...base, tds: 1500, invoice: inv }).some(p => p.includes('TDS amount is correct')) && paymentProblems({ ...base, tds: 1500, invoice: inv, tdsConfirmed: true }).length === 0);
  ok('F2: TDS at 10% or less needs no confirm', tdsWarning(1000, inv) === '' && tdsWarning(200, inv) === '');
  const modal = read('../pages/invoicing/CreateInvoiceModal.tsx');
  ok('F2: the flat 18% basis is gone from the invoice form', !/UNIFORM_18/.test(modal) && !/@ 18%|@ 9%|\(9% \+ 9%\)|IGST \(18%\)/.test(modal));
  ok('F2: quick-add buttons carry no fixed GST % or SAC', !/gstRate: 18/.test(modal) && !/INR · 18%/.test(modal) && !/hsnSacCode: '99/.test(modal));
  ok('F2: the form blocks issue on a charge missing from the Charge Master', /invoiceChargeMasterProblems\(lineItems, chargeMaster/.test(modal));
  ok('F2: the saved amount in words keeps paise (no Math.round)', /amountInWords: amountInWordsINR\(totals\.grandTotal\)/.test(modal));
  const ctx = read('../context/AppContext.tsx');
  const ai = ctx.slice(ctx.indexOf('const addInvoice = '), ctx.indexOf('const recordPayment = '));
  ok('F2: addInvoice refuses a charge missing from the Charge Master (shared rule, every caller)', /invoiceChargeMasterProblems\(normalized\.lineItems/.test(ai));
  const rp = ctx.slice(ctx.indexOf('const recordPayment = '), ctx.indexOf('const reversePayment = '));
  ok('F2 / F4: recordPayment passes the invoice, the duplicate UTR and the TDS confirmation to paymentProblems', /invoice: target as any/.test(rp) && /duplicate: duplicateUtrOf\(/.test(rp) && /tdsConfirmed: meta\?\.tdsConfirmed/.test(rp));
  const print = read('../components/common/PrintModal.tsx');
  ok('F2: the invoice print uses the saved subtotal and the bank saved on the invoice', /savedNum\(data\?\.subtotal\)/.test(read('./invoicePrintView.ts')) && /invoicePrintTotals\(data\)/.test(print) && /const savedBank = String\(data\.bankAccountNumber/.test(print) && /amountInWordsINR\(grandTotalVal\)/.test(print));
  ok('F2: createInvoiceFromShipment (executeInvoiceCreationFromShipment) is deleted', !/export function executeInvoiceCreationFromShipment/.test(read('../utils/automationChains.ts')) && !/executeInvoiceCreationFromShipment/.test(ctx));
  const row: any = { containerNumber: 'MSCU1234565', shipmentId: 'J1', direction: 'Import' };
  const draft = ddInvoiceDraft(row, { id: 'J1', jobType: 'Import', consigneeId: 'P1', consigneeName: 'C' } as any, { containerNumber: 'MSCU1234565', shipmentId: 'J1', billedUpTo: '', invoiceNumbers: [], lines: [{ clock: 'Import free time', fromIso: '2026-12-01', toIso: '2026-12-05', days: 5, rate: 1000, amount: 5000, description: 'x', currency: 'INR' }], toBill: 5000, closed: false, billed: false, blockedReason: '' } as any, []);
  ok('F2: a D&D line with no Charge Master line gets no assumed 18% (it is blocked as SAC missing)', draft && draft.lines.every(l => l.gstRate === 0) && draft.sacMissing, draft?.lines);
  ok('F2: the HSN summary takes the company state from its GSTIN, no "24" default', firmStateCodeOf({ gstin: '27AAACM1234A1Z5' }) === '27' && firmStateCodeOf({ gstin: '' }) === '' && /firmStateCodeOf\(firmDetails\)/.test(read('../pages/reports/ReportsPage.tsx')));
}

// ───────────────────────────── F3 ─────────────────────────────
{
  ok('F3: GSTR-1 takes issued invoices, debit notes and live credit notes; never a Draft or a Proforma',
    isGstReportable({ status: 'Issued', invoiceType: 'Tax Invoice' }) && isGstReportable({ status: 'Issued', invoiceType: 'Debit Note' }) && isGstReportable({ status: 'Issued', invoiceType: 'Credit Note' })
    && !isGstReportable({ status: 'Draft', invoiceType: 'Tax Invoice' }) && !isGstReportable({ status: 'Issued', invoiceType: 'Proforma' }) && !isGstReportable({ status: 'Cancelled', invoiceType: 'Tax Invoice' }));
  ok('F3: the Reports GSTR-1 list uses isGstReportable', /periodFilteredInvoices\.filter\(inv => isGstReportable\(inv as any\)\)/.test(read('../pages/reports/ReportsPage.tsx')));
  const docs = computeGstr1DocSummary([
    { invoiceNumber: 'MT/26-27/0001', invoiceType: 'Tax Invoice', status: 'Issued' },
    { invoiceNumber: 'MT/26-27/0002', invoiceType: 'Tax Invoice', status: 'Cancelled' },
    { invoiceNumber: '', invoiceType: 'Tax Invoice', status: 'Draft' },
    { invoiceNumber: 'MT/PF/26-27/0001', invoiceType: 'Proforma', status: 'Issued' },
    { invoiceNumber: 'MT/DN/26-27/0001', invoiceType: 'Debit Note', status: 'Issued' },
    { invoiceNumber: 'MT/CN/26-27/0001', invoiceType: 'Credit Note', status: 'Issued' },
  ] as any);
  ok('F3: the document summary lists debit notes and leaves out Drafts and Proformas', docs.length === 3 && docs[0].totalIssued === 2 && docs[0].cancelled === 1 && docs.some(d => d.nature === 'Debit Note' && d.totalIssued === 1), docs);
  ok('F3: B2CL threshold is ₹1,00,000 (one named constant)', B2CL_THRESHOLD_INR === 100000);
  const b2cl = classifyGstr1Invoice({ invoiceType: 'Tax Invoice', billToGstin: '', billToCountry: 'India', billToStateCode: '27', igstAmount: 18000, grandTotal: 118000, placeOfSupply: '27' } as any);
  ok('F3: an inter-state unregistered invoice of ₹1,18,000 goes to B2CL (5A)', b2cl.table === '5A', b2cl);
  const usdInv: any = { invoiceType: 'Tax Invoice', exchangeRate: 90, cgstAmount: 0, sgstAmount: 0, igstAmount: 450, subtotal: 9000, lineItems: [{ description: 'Freight', currency: 'USD', amount: 100, gstRate: 5, gstAmount: 5 }] };
  ok('F3: a USD line\'s saved GST is read in INR at the invoice\'s own rate', lineGstINR(usdInv.lineItems[0], usdInv) === 450);
  const rr = invoiceRateRows(usdInv);
  ok('F3: GSTR-1 rate rows use the saved GST (USD line converted)', rr.length === 1 && rr[0].taxable === 9000 && rr[0].igst === 450, rr);
  const ej = buildEInvoiceJson({ ...usdInv, invoiceNumber: 'MT/26-27/0009', invoiceDate: '10-Dec-2026', isExport: true, grandTotal: 9450 } as any, { gstin: '24AAACM1234A1Z5', legalName: 'X', address: 'A', location: 'L', stateCode: '24' });
  ok('F3: an export with IGST is EXPWP, item values in INR from the saved figures', ej.TranDtls.SupTyp === 'EXPWP' && ej.ItemList[0].AssAmt === 9000 && ej.ItemList[0].IgstAmt === 450 && ej.ItemList[0].TotItemVal === 9450, { t: ej.TranDtls, i: ej.ItemList[0] });
  const lut = buildEInvoiceJson({ ...usdInv, igstAmount: 0, lineItems: [{ ...usdInv.lineItems[0], gstRate: 0, gstAmount: 0 }], isExport: true } as any, { gstin: '', legalName: '', address: '', location: '', stateCode: '' });
  ok('F3: an export without IGST is EXPWOP', lut.TranDtls.SupTyp === 'EXPWOP');
  const dn = buildEInvoiceJson({ ...usdInv, invoiceType: 'Debit Note', isExport: false } as any, { gstin: '', legalName: '', address: '', location: '', stateCode: '' });
  ok('F3: a debit note is sent as DBN', dn.DocDtls.Typ === 'DBN');
}

// ───────────────────────────── F4 ─────────────────────────────
{
  const inv: any = {
    id: 'i1', invoiceNumber: 'MT/26-27/0010', invoiceType: 'Tax Invoice', status: 'Partially Paid', invoiceDate: '01-Dec-2026', billToPartyName: 'Ravi Exports', subtotal: 100000, grandTotal: 118000,
    payments: [
      { id: 'p1', receiptNo: 'MT/RCPT/26-27/0001', date: '2026-12-05', amount: 50000, tds: 2000, mode: 'NEFT', utr: 'UTR111', bankLabel: 'HDFC ••1234', recordedBy: 'a', recordedAt: '' },
      { id: 'p2', receiptNo: 'MT/RCPT/26-27/0002', date: '2026-12-08', amount: 10000, tds: 0, mode: 'NEFT', utr: 'UTR222', recordedBy: 'a', recordedAt: '', reversed: { at: '2026-12-09T10:00:00Z', by: 'a', reason: 'bounced' } },
    ],
  };
  const bills: any[] = [
    { id: 'b1', billNumber: 'V-1', vendorName: 'Line A', status: 'Pending Approval', billDate: '02-Dec-2026', amountINR: 1000, gstAmountINR: 180, netPayableINR: 1180, paidAmountINR: 0 },
    { id: 'b2', billNumber: 'V-2', vendorName: 'Line B', status: 'Disputed', billDate: '02-Dec-2026', amountINR: 1000, gstAmountINR: 180, netPayableINR: 1180, paidAmountINR: 0 },
    { id: 'b3', billNumber: 'V-3', vendorName: 'Line C', status: 'Partially Paid', billDate: '02-Dec-2026', amountINR: 1000, gstAmountINR: 180, netPayableINR: 1180, paidAmountINR: 500,
      payments: [{ id: 'vp1', date: '2026-12-15', amount: 500, mode: 'RTGS', utr: 'RTGS9', recordedBy: 'a', recordedAt: '' }] },
  ];
  const xml = buildTallyVouchersXml([inv], bills, { fromIso: '2026-12-01', toIso: '2026-12-31' });
  const receipts = xml.split('VCHTYPE="Receipt"').length - 1;
  ok('F4: one Receipt voucher per receipt, numbered with its RCPT number and dated on its own date', receipts === 2 && xml.includes('<VOUCHERNUMBER>MT/RCPT/26-27/0001</VOUCHERNUMBER>') && xml.includes('<DATE>20261205</DATE>') && xml.includes('<DATE>20261208</DATE>'), receipts);
  ok('F4: the customer\'s TDS goes to TDS Receivable, never a TDS payable ledger', xml.includes('<LEDGERNAME>TDS Receivable</LEDGERNAME>') && !/Receipt[\s\S]*?TDS Payable 194C[\s\S]*?<\/VOUCHER>/.test(xml.slice(xml.indexOf('VCHTYPE="Receipt"'))));
  ok('F4: the bank side is the mapped bank ledger, not the bank label', xml.includes('<LEDGERNAME>Bank Account</LEDGERNAME>') && !xml.includes('<LEDGERNAME>HDFC ••1234</LEDGERNAME>'));
  ok('F4: a reversed receipt gets a reversal voucher on the day it was reversed', xml.includes('MT/RCPT/26-27/0002-REV') && xml.includes('<DATE>20261209</DATE>'));
  ok('F4: only approved bills are purchases (pending approval and disputed are left out)', !xml.includes('<VOUCHERNUMBER>V-1</VOUCHERNUMBER>') && !xml.includes('<VOUCHERNUMBER>V-2</VOUCHERNUMBER>') && xml.includes('<VOUCHERNUMBER>V-3</VOUCHERNUMBER>'));
  ok('F4 / F5: a vendor payment is posted on its payment date, not the bill date', /VCHTYPE="Payment"[\s\S]*?<DATE>20261215<\/DATE>[\s\S]*?RTGS9/.test(xml));
  ok('F4: purchase GST goes to the mapped Input GST ledger', xml.includes('<LEDGERNAME>Input GST</LEDGERNAME>'));
  const masters = buildTallyLedgerMastersXml([inv], bills, {});
  ok('F4: the ledger masters include Input GST and TDS Receivable', masters.includes('NAME="Input GST"') && masters.includes('NAME="TDS Receivable"'));
  ok('F4: the statement date is read (DD/MM/YYYY, DD-MM-YY, 10 Dec 2026, a date cell)', bankDateIso('10/12/2026') === '2026-12-10' && bankDateIso('05-12-26') === '2026-12-05' && bankDateIso('10 Dec 2026') === '2026-12-10' && bankDateIso(new Date(2026, 11, 3)) === '2026-12-03' && bankDateIso('31/02/2026') === '');
  ok('F4: the mode comes from the narration, from PAYMENT_MODES, NEFT by default', paymentModeFromNarration('RTGS/HDFC/RAVI') === 'RTGS' && paymentModeFromNarration('UPI/123') === 'UPI' && paymentModeFromNarration('CHQ DEP 0012') === 'Cheque' && paymentModeFromNarration('BY TRANSFER RAVI') === 'NEFT');
  const open = [{ id: 'i1', invoiceNumber: 'MT/26-27/0010', billToPartyName: 'Ravi Exports', balanceDue: 118000, taxable: 100000 }];
  ok('F4: a receipt net of 2% TDS still matches, with the TDS filled in', tdsForMatch(116000, open[0]) === 2000 && suggestMatches([{ rowNumber: 1, date: '10/12/2026', dateIso: '2026-12-10', narration: 'NEFT RAVI EXPORTS', amount: 116000, utr: '' }], open)[0].tdsINR === 2000);
  ok('F4: exact balance still matches with no TDS; an unrelated amount does not', tdsForMatch(118000, open[0]) === 0 && tdsForMatch(100000, open[0]) === null);
  const base = { amount: 1000, tds: 0, open: 5000, date: '2026-12-19', mode: 'NEFT', todayIso: '2026-12-20', invoice: { status: 'Issued', invoiceType: 'Tax Invoice', subtotal: 5000 } };
  ok('F4: the same UTR is never recorded twice (hard block)', paymentProblems({ ...base, duplicate: { invoiceNumber: 'MT/26-27/0010', receiptNo: 'MT/RCPT/26-27/0001' } }).some(p => p.includes('not recorded twice')));
  ok('F4: money on screens keeps the paise (₹0.40 is not ₹0)', formatINR(0.4) === '₹0.40' && formatINR(102965.4) === '₹1,02,965.40');
  const bm = read('../components/invoicing/BankMatchModal.tsx');
  ok('F4: bank match records the statement date, a real mode and the picked bank account', /paymentDateIso: m\.txn\.dateIso/.test(bm) && /paymentModeFromNarration\(m\.txn\.narration\)/.test(bm) && /bankAccountId: bankId/.test(bm) && !/'Bank Transfer'/.test(bm));
  ok('F4: UPI link carries the amount with paise', /am=\$\{Number\(upiPayInvoice\.balanceDue \|\| 0\)\.toFixed\(2\)\}/.test(read('../pages/customer-portal/CustomerPortalPage.tsx')));
}

// ───────────────────────────── F5 ─────────────────────────────
{
  ok('F5: VGM is a bill cost head (same list as the job\'s planned heads)', (VENDOR_COST_HEADS as readonly string[]).includes('VGM') && /VENDOR_COST_HEADS/.test(read('../pages/payables/PayablesPage.tsx')));
  const bill: any = { id: 'b1', billNumber: 'V-9', vendorName: 'Line A', status: 'Approved', netPayableINR: 10000, paidAmountINR: 0, createdById: 'u-ops' };
  const p1 = withVendorPayments(bill, [{ id: 'x1', date: '2026-12-10', amount: 4000, mode: 'NEFT', utr: 'U1', recordedBy: 'f', recordedAt: '' }]);
  const m1 = vendorBillMoney(p1);
  ok('F5: a partial payment keeps a balance and the status Partially Paid', m1.paid === 4000 && m1.balance === 6000 && p1.status === 'Partially Paid', m1);
  ok('F5: a payment above the balance is refused', vendorPaymentProblems({ bill: p1, amount: 7000, date: '2026-12-11', mode: 'NEFT', utr: 'U2', todayIso: '2026-12-20' }).some(p => p.includes('more than the balance')));
  ok('F5: a payment needs a date (not in the future), a mode and a UTR', vendorPaymentProblems({ bill: p1, amount: 100, date: '2026-12-25', mode: '', utr: '', todayIso: '2026-12-20' }).length === 3);
  const rev = withVendorPayments(p1, [{ id: 'x1', date: '2026-12-10', amount: 4000, mode: 'NEFT', utr: 'U1', recordedBy: 'f', recordedAt: '', reversed: { at: '', by: 'f', reason: 'wrong' } }]);
  ok('F5: a reversed payment no longer counts (back to Approved)', vendorBillMoney(rev).paid === 0 && rev.status === 'Approved');
  ok('F5: an old bill paid without a payment list still shows as paid', vendorBillMoney({ status: 'Paid', netPayableINR: 500, paidAmountINR: 500 }).status === 'Paid');
  const pending: any = { ...bill, status: 'Pending Approval' };
  const fin = { id: 'u-fin', role: 'finance', name: 'F' };
  const ops = { id: 'u-ops', role: 'operations', name: 'O' };
  const finCreator = { id: 'u-ops', role: 'finance', name: 'O' };
  ok('F5: Operations cannot approve a vendor bill', vendorApproveProblem(pending, ops, 2) !== '');
  ok('F5: Finance can approve a bill someone else booked', vendorApproveProblem(pending, fin, 2) === '');
  ok('F5: the person who booked it cannot approve it when another approver exists', vendorApproveProblem(pending, finCreator, 2).includes('another approver'));
  ok('F5: ...but can when the company has only one approver', vendorApproveProblem(pending, finCreator, 1) === '');
  ok('F5: an approved or paid bill is not deleted (cancel with a reason)', vendorDeleteProblem({ status: 'Approved' }) !== '' && vendorDeleteProblem(p1) !== '' && vendorDeleteProblem({ status: 'Pending Approval' }) === '');
  const list: any[] = [{ id: 'b1', vendorName: 'Line A', billNumber: 'INV/77', status: 'Approved' }, { id: 'b2', vendorName: 'Line B', billNumber: 'INV/78', status: 'Cancelled' }];
  ok('F5: the same vendor + bill number is found as a duplicate', Boolean(findDuplicateVendorBill(list, { vendorName: 'line a', billNumber: 'inv 77' })));
  ok('F5: a cancelled bill or another vendor does not count as a duplicate', !findDuplicateVendorBill(list, { vendorName: 'Line B', billNumber: 'INV/78' }) && !findDuplicateVendorBill(list, { vendorName: 'Line C', billNumber: 'INV/77' }));
  const t = payablesTotals([{ totalAmountINR: 1000, paidAmountINR: 0, status: 'Approved' }, { totalAmountINR: 5000, paidAmountINR: 0, status: 'Cancelled' }] as any);
  ok('F5: a cancelled bill is not counted as owed', t.netINR === 1000 && t.unpaidINR === 1000, t);
  const ctx = read('../context/AppContext.tsx');
  ok('F5: updateVendorBill no longer changes the status (approve / dispute / cancel / pay have their own checked actions)', /'status' in updates \|\| 'paidAmountINR' in updates/.test(ctx) && /const approveVendorBill = /.test(ctx) && /const disputeVendorBill = /.test(ctx) && /const cancelVendorBill = /.test(ctx));
  ok('F5: addVendorBill refuses a duplicate and records who booked it', /findDuplicateVendorBill\(vendorBills/.test(ctx) && /createdById: bill\.createdById \|\|/.test(ctx));
  ok('F5: the approval queue uses approveVendorBill / disputeVendorBill with can()', /approveVendorBill\(b\.id\)/.test(read('../components/common/ApprovalQueueModal.tsx')) && /can\(currentUser, 'vendorBill\.approve'\)/.test(read('../components/common/ApprovalQueueModal.tsx')));
}

// ───────────────────────────── F6 ─────────────────────────────
{
  const tx: any[] = [
    { type: 'Credit', amount: 1000, currency: 'USD', fxRate: 90 },
    { type: 'Credit', amount: 500, currency: 'EUR', fxRate: 100 },
    { type: 'Debit', amount: 200, currency: 'USD', fxRate: 91 },
  ];
  const tot = ledgerTotalsByCurrency(tx);
  const usd = tot.find(t => t.currency === 'USD')!;
  const eur = tot.find(t => t.currency === 'EUR')!;
  ok('F6: the agent ledger totals per currency (USD and EUR are never added)', tot.length === 2 && usd.net === 800 && eur.net === 500, tot);
  ok('F6: each currency in INR uses its own entries\' rates', usd.netINR === 1000 * 90 - 200 * 91 && eur.netINR === 50000 && usd.rates.length === 2, usd);
  ok('F6: running balance per currency', JSON.stringify(runningBalances(tx)) === JSON.stringify([1000, 500, 800]), runningBalances(tx));
  ok('F6: an entry with no booked rate makes the INR figure "not known", not 0', ledgerTotalsByCurrency([{ type: 'Credit', amount: 10, currency: 'AED' } as any])[0].netINR === null);
  ok('F6: the agent screen shows the per-currency totals (no single booked rate from the first entry)', /data-agent-ccy-totals/.test(read('../pages/accounting/AgentAccountingPage.tsx')) && !/agentTx\[0\]\.fxRate/.test(read('../pages/accounting/AgentAccountingPage.tsx')));
}

setTestNow(null);
console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
