/**
 * Fix 11 Part H: prints (firm images on every login, company jurisdiction, print gates, saved figures, live linked
 * values, DD-MMM-YYYY and ₹ in Indian format).
 * Run: npx tsx src/lib/fix11-h.test.ts   (prints one line per case, exits non-zero on a failure)
 */
import { readFileSync } from 'node:fs';
import { missingFirmFieldsFor } from './tenantPrintGate';
import { invoiceJurisdictionText } from './blLawJurisdiction';
import { invoicePrintTotals, termsWithoutFxLine } from './invoicePrintView';
import { invoiceMoney, buildReceiptPrintModel } from './invoicePayments';
import { buildStatement } from './customerStatement';
import { resolveFirmImage } from './firmProfile';
import { dgdNumberFor } from './dgdNumber';
import { docNumber } from './manifestPrintModels';
import { setTestNow } from './time';

setTestNow(new Date('2026-12-20T10:00:00+05:30'));

let passed = 0;
let failed = 0;
const ok = (name: string, cond: unknown, extra?: unknown) => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`not ok - ${name}${extra !== undefined ? ` :: ${JSON.stringify(extra)}` : ''}`); }
};
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

const FULL = {
  legalName: 'Acme Freight Pvt Ltd', gstin: '27AABCU9603R1ZN', cin: 'U63000MH2020PTC000001', email: 'accounts@acmefreight.in',
  registeredAddress: '1 Dock Road, Mumbai', city: 'Mumbai', state: 'Maharashtra',
  bankAccounts: [{ id: 'b1', bankName: 'HDFC', accountName: 'Acme Freight Pvt Ltd', accountNumber: '50200012345678', ifsc: 'HDFC0000001', isPrimary: true }],
} as any;

// ───────────────────────────── H1 ─────────────────────────────
{
  const cache: Record<string, string> = { 'ws/branding/sig-2.png': 'data:image/png;base64,SIG2' };
  ok('H1: the image comes from the company profile path (another login\'s local copy is not used)', resolveFirmImage({ signaturePath: 'ws/branding/sig-2.png' }, 'signature', p => cache[p] || '', { signatureUrl: 'data:old' }) === 'data:image/png;base64,SIG2');
  const print = read('../components/common/PrintModal.tsx');
  ok('H1: the print reads the seal through firmImage (no copy of this browser\'s companySeal in a print)', !/src=\{companySeal\}/.test(print) && /const effectiveSealUrl = firmImage\(firmDetails as any, 'seal'\)/.test(print));
  const cc = read('../components/container-control/ContainerInvoiceModal.tsx');
  ok('H1: the container invoice prints the company logo and signature through firmImage (no "M" placeholder)', /firmImage\(firmDetails as any, 'logo'\)/.test(cc) && /firmImage\(firmDetails as any, 'signature'\)/.test(cc) && !/>\s*M\s*</.test(cc) && !/firmDetails\.signatureUrl/.test(cc));
  ok('H1: the public tracking page logo through firmImage', /firmImage\(firmDetails as any, 'logo'\)/.test(read('../pages/tracking/PublicTrackingPage.tsx')));
}

// ───────────────────────────── H2 ─────────────────────────────
{
  const cc = read('../components/container-control/ContainerInvoiceModal.tsx');
  ok('H2: no "Gandhidham (Kutch)" and no 18% interest clause on the container invoice', !/Gandhidham/.test(cc) && !/Interest @ 18%/.test(cc));
  ok('H2: the jurisdiction line is the company\'s own city / state', invoiceJurisdictionText(FULL) === 'Subject to the jurisdiction of the courts at Mumbai, Maharashtra.' && /invoiceJurisdictionText\(firmDetails as any\)/.test(cc));
  ok('H2: no city or state on file: the seller\'s registered office (nothing invented)', invoiceJurisdictionText({}) === "All disputes subject to the jurisdiction of the seller's registered office.");
  ok('H2: the container invoice is behind the same identity gate (Print / PDF disabled with the list)', /missingFirmFieldsFor\('INVOICE'/.test(cc) && /disabled=\{printBlocked\}/.test(cc));
  const ccCode = cc.split('\n').filter(l => !/^\s*(\/\/|\*|\{\/\*)/.test(l)).join('\n');
  ok('H2: no fixed SAC 996611, no "State Code: 24 (Gujarat)", no "@ 9%", no picture of a QR', !/996611/.test(ccCode) && !/24 \(Gujarat\)/.test(ccCode) && !/@ 9%/.test(ccCode) && !/<QrCode/.test(ccCode));
}

// ───────────────────────────── H3 ─────────────────────────────
{
  const noGst = { ...FULL, gstin: '' };
  const noBank = { ...FULL, bankAccounts: [] };
  ok('H3: a receipt needs legal name, GSTIN and address', missingFirmFieldsFor('RECEIPT', noGst).includes('Valid 15-character GSTIN') && missingFirmFieldsFor('RECEIPT', FULL).length === 0);
  ok('H3: an LR needs legal name, GSTIN and address', missingFirmFieldsFor('LR', { ...FULL, registeredAddress: '' }).includes('Registered Office Address') && missingFirmFieldsFor('LR', noBank).length === 0);
  ok('H3: a statement also needs the bank account', missingFirmFieldsFor('STATEMENT', noBank).some(f => /Bank/.test(f)) && missingFirmFieldsFor('STATEMENT', FULL).length === 0);
  ok('H3: customer documents keep the full check; other prints are not gated here', missingFirmFieldsFor('INVOICE', { ...FULL, cin: '' }).some(f => /CIN/.test(f)) && missingFirmFieldsFor('VGM', {}).length === 0);
  ok('H3: the print window uses missingFirmFieldsFor for every type', /missingFirmFieldsFor\(type \|\| '', firmDetails as any\)/.test(read('../components/common/PrintModal.tsx')));
}

// ───────────────────────────── H4 ─────────────────────────────
{
  const inv: any = {
    id: 'i1', invoiceNumber: 'AF/26-27/0007', invoiceType: 'Tax Invoice', status: 'Issued', invoiceDate: '2026-12-10', exchangeRate: 90,
    lineItems: [
      { description: 'Ocean Freight', currency: 'USD', quantity: 1, rate: 1000.333, amount: 1000.333, gstRate: 0, gstAmount: 0 },
      { description: 'THC', currency: 'INR', quantity: 1, rate: 12000, amount: 12000, gstRate: 18, gstAmount: 2160 },
    ],
    usdSubtotal: 1000.33, usdInInrSubtotal: 90029.70, inrSubtotal: 12000, subtotal: 102029.70, cgstAmount: 1080, sgstAmount: 1080, igstAmount: 0, roundOff: 0.30, grandTotal: 104190,
    payments: [], balanceDue: 104190,
  };
  const pt = invoicePrintTotals(inv);
  const m = invoiceMoney(inv, [inv]);
  ok('H4: the invoice print totals equal the saved figures the screen shows (balance on screen = printed total with nothing paid)', pt.taxableTotal === inv.subtotal && pt.grandTotal === inv.grandTotal && m.balance === pt.grandTotal && pt.roundOff === 0.3 && pt.usdInInrSubtotal === 90029.70, { pt, balance: m.balance });
  ok('H4: the print never re-adds the lines when saved figures exist (1000.333 × 90 would differ)', pt.usdInInrSubtotal !== Math.round(1000.333 * 90 * 100) / 100);
  const old: any = { lineItems: [{ currency: 'INR', amount: 1000 }], cgstAmount: 90, sgstAmount: 90 };
  ok('H4: an old invoice saved without totals falls back to its line sums', invoicePrintTotals(old).taxableTotal === 1000 && invoicePrintTotals(old).grandTotal === 1180);
  ok('H4: the invoice print uses invoicePrintTotals (one function)', /const pt = invoicePrintTotals\(data\)/.test(read('../components/common/PrintModal.tsx')));
  const paid = { ...inv, payments: [{ id: 'p1', receiptNo: 'AF/RCPT/26-27/0001', date: '2026-12-15', amount: 50000, tds: 2000, mode: 'NEFT', utr: 'U1', recordedBy: 'a', recordedAt: '' }] };
  const r = buildReceiptPrintModel(paid, paid.payments[0], [paid]);
  ok('H4: the receipt prints its saved amount, TDS and date, and the invoice balance the screen shows', r.amount === 50000 && r.tds === 2000 && r.date === '15-Dec-2026' && r.balanceAfter === invoiceMoney(paid, [paid]).balance);
  const draft = { ...inv, id: 'i2', invoiceNumber: '', status: 'Draft', billToPartyName: 'Ravi', billToPartyId: 'P1' };
  const pf = { ...inv, id: 'i3', invoiceNumber: 'AF/PF/26-27/0001', invoiceType: 'Proforma', billToPartyName: 'Ravi', billToPartyId: 'P1' };
  const del = { ...inv, id: 'i4', invoiceNumber: 'AF/26-27/0008', deletedAt: '2026-12-12T00:00:00Z', billToPartyName: 'Ravi', billToPartyId: 'P1' };
  const real = { ...inv, billToPartyName: 'Ravi', billToPartyId: 'P1' };
  const st = buildStatement([real, draft, pf, del] as any[], { id: 'P1', name: 'Ravi' }, { from: '2026-04-01', to: '2027-03-31' }, new Date(2026, 11, 20), []);
  ok('H4: the statement lists only billable documents (no Draft, Proforma or deleted invoice)', st.rows.filter((x: any) => x.kind !== 'Opening').length === 1 && st.totalDebit === 104190, st.rows);
}

// ───────────────────────────── H5 ─────────────────────────────
{
  ok('H5: a DGD prints the number saved on it, never a list position', dgdNumberFor({ declarationNumber: 'AF/DGD/26-27/0003' }) === 'AF/DGD/26-27/0003' && dgdNumberFor({}) === 'Not numbered');
  ok('H5: VGM / EGM / IGM print the saved number or their own serial; else "Not numbered"', docNumber('EGM', 'AF/EGM/26-27/0002', { docPrefix: 'AF', fy: '26-27' } as any, 1).number === 'AF/EGM/26-27/0002' && docNumber('EGM', '', { docPrefix: 'AF', fy: '26-27' } as any, undefined).number === 'Not numbered');
  const dg = read('./dgdModel.ts');
  ok('H5: the DGD print reads the job by shipmentId (vessel, voyage, box from the live job)', /item\.shipmentId && h\.shipmentId === item\.shipmentId/.test(dg));
}

// ───────────────────────────── H6 ─────────────────────────────
{
  const print = read('../components/common/PrintModal.tsx');
  ok('H6: the invoice print rate line says "company rate", not "RBI ref."', !/RBI ref\./.test(print) && /company rate of \{fxRefDateLabel\}/.test(print) && !/'3\. Freight in USD settled at RBI reference rate/.test(print));
  ok('H6: the round-off and rate print in Indian format', !/Math\.abs\(roundOffVal\)\.toFixed\(2\)/.test(print) && !/@ ₹\{fxRate\.toFixed\(2\)\}/.test(print));
  ok('H6: the agent statement print groups the amounts in Indian format', !/Number\(tx\.amount \|\| 0\)\.toFixed\(2\)/.test(print));
  ok('H6: an all-INR invoice drops the USD conversion line in any wording', termsWithoutFxLine(['USD amounts converted at ₹90.00 per USD (company exchange rate of 01-Dec-2026).', 'Cargo released only upon full payment and valid BL.'], false).length === 1);
  const cc = read('../components/container-control/ContainerInvoiceModal.tsx');
  ok('H6: the container invoice dates are DD-MMM-YYYY and the amounts ₹ with paise', /formatDateStandard\(invoice\.invoiceDate\)/.test(cc) && /formatDateStandard\(invoice\.dueDate\)/.test(cc) && /minimumFractionDigits: 2, maximumFractionDigits: 2/.test(cc) && /amountInWordsINR\(invoice\.totalINR\)/.test(cc));
  const printFiles = ['../components/common/PrintModal.tsx', '../components/common/prints/ReceiptPrint.tsx', '../components/common/prints/LrPrint.tsx', '../components/container-control/ContainerInvoiceModal.tsx', './ddInvoice.ts', './arrivalNoticeView.ts'];
  const rs = printFiles.filter(f => read(f).split('\n').some(l => !/^\s*(\/\/|\*)/.test(l) && /\bRs\.?\s?\d|'Rs |"Rs |`Rs /.test(l)));
  ok('H6: no "Rs" money text left in the print code', rs.length === 0, rs);
}

setTestNow(null);
console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
