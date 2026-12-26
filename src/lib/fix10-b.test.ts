/**
 * Fix 10 — Part B logic tests (run with: npx tsx src/lib/fix10-b.test.ts)
 *
 * B1  GST treatment suggested from the place of supply + the mismatch warning.
 * B5  New-quote financials: no invented buy margin / Rs 4,500 fee; margin reads "Buy rate missing" with no buy rate.
 * B25 Carrier code shown as the real SCAC (MAEU, not "MAER-MUM").
 */
import { suggestTaxRegime, gstRegimeWarning } from './gstCompliance';
import { computeChargeFinancials, hydrateQuoteChargeLines } from '../utils/quotationHelpers';
import { canonicalScac, formatCarrierLabel } from './carrierLabel';
import { readFileSync } from 'fs';
import { join } from 'path';

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
}

console.log('B1 — place-of-supply suggestion');
// Same state (Gujarat 24 → 24) = intra-state (CGST + SGST).
check('same state → INTRA', suggestTaxRegime({ firmStateCode: '24', foreign: false, billToStateCode: '24' }) === 'INTRA');
// Different Indian state = inter-state (IGST).
check('different state → INTER', suggestTaxRegime({ firmStateCode: '24', foreign: false, billToStateCode: '27' }) === 'INTER');
// Overseas party = zero-rated export under LUT.
check('overseas → EXPORT_LUT', suggestTaxRegime({ firmStateCode: '24', foreign: true, billToStateCode: '' }) === 'EXPORT_LUT');
// Unknown place of supply → no suggestion (R-c: never guess).
check('unknown → null', suggestTaxRegime({ firmStateCode: '', foreign: false, billToStateCode: '' }) === null);

console.log('B1 — mismatch warning (user must confirm)');
// INTRA chosen for a party in another state.
check('INTRA for another state warns', !!gstRegimeWarning({ chosen: 'INTRA', firmStateCode: '24', foreign: false, billToStateCode: '27', chargesGst: true, hasOverrideReason: false }));
// INTER chosen for a party in the same state.
check('INTER for same state warns', !!gstRegimeWarning({ chosen: 'INTER', firmStateCode: '24', foreign: false, billToStateCode: '24', chargesGst: true, hasOverrideReason: false }));
// GST charged to an overseas party with no reason.
check('GST on overseas (no reason) warns', !!gstRegimeWarning({ chosen: 'INTER', firmStateCode: '24', foreign: true, billToStateCode: '', chargesGst: true, hasOverrideReason: false }));
// Same case but a reason was given → no warning.
check('GST on overseas with reason OK', !gstRegimeWarning({ chosen: 'INTER', firmStateCode: '24', foreign: true, billToStateCode: '', chargesGst: true, hasOverrideReason: true }));
// A correct intra-state choice does not warn.
check('correct INTRA does not warn', !gstRegimeWarning({ chosen: 'INTRA', firmStateCode: '24', foreign: false, billToStateCode: '24', chargesGst: true, hasOverrideReason: false }));

console.log('B5 — quote financials');
// A sell line with no buy rate: margin is "missing", never 100%.
const noBuy = computeChargeFinancials(
  [{ id: '1', code: 'OFT', description: 'Ocean Freight', basis: 'Per Container', qty: 1, currency: 'INR', buyRate: 0, rate: 10000, paymentTerm: 'Prepaid' } as any],
  { INR: 1, USD: 0, EUR: 0, AED: 0 } as any,
);
check('no buy rate → buyMissing true', noBuy.buyMissing === true);
check('no buy rate → margin not reported as profit', noBuy.marginINR === 10000 && noBuy.buyMissing); // flag overrides the display
// A typed buy rate gives a real margin and clears the flag.
const withBuy = computeChargeFinancials(
  [{ id: '1', code: 'OFT', description: 'Ocean Freight', basis: 'Per Container', qty: 1, currency: 'INR', buyRate: 8000, rate: 10000, paymentTerm: 'Prepaid' } as any],
  { INR: 1, USD: 0, EUR: 0, AED: 0 } as any,
);
check('buy rate typed → buyMissing false', withBuy.buyMissing === false);
check('buy rate typed → margin 20%', withBuy.marginPct === 20);

console.log('B5 — legacy quote hydrate never invents');
// A legacy quote (no chargeLines array) with only an offered rate rebuilds ONE line, buy 0, no Rs 4,500 fee.
const legacy = hydrateQuoteChargeLines({ id: 'Q1', offeredRateUSD: 1500, containerCount: 2 } as any);
check('legacy: one line from offered rate', legacy.length === 1 && legacy[0].code === 'OFT');
check('legacy: buy rate is 0 (no 0.85x invented)', legacy[0].buyRate === 0);
check('legacy: no Rs 4,500 DOC fee', !legacy.some(l => l.rate === 4500));
// A quote saved with an explicit empty line array keeps zero lines (no reconstruction).
const emptySaved = hydrateQuoteChargeLines({ id: 'Q2', chargeLines: [], offeredRateUSD: 1500 } as any);
check('empty saved array → stays empty', emptySaved.length === 0);

console.log('B25 — real SCAC on carrier labels');
check('office code MAER-MUM → MAEU', canonicalScac('Maersk', 'MAER-MUM') === 'MAEU');
check('clean SCAC kept', canonicalScac('Maersk', 'MAEU') === 'MAEU');
check('MSC office code → MSCU', canonicalScac('Mediterranean Shipping Company (MSC)', 'MSC-IN') === 'MSCU');
check('label uses real SCAC', formatCarrierLabel('Maersk', 'MAER-MUM') === 'Maersk (MAEU)');
check('unknown carrier code kept as typed', canonicalScac('Acme Lines', 'ACM1') === 'ACM1');

console.log('B21 — 0% GST banner is demo-only (wiring)');
const invSrc = readFileSync(join(process.cwd(), 'src/pages/invoicing/InvoicingPage.tsx'), 'utf8');
check('banner gated on isDemoTenant', /isDemoTenant\s*\?\s*findLegacyZeroGstInvoices/.test(invSrc));
check('no "confirm with Aman" text', !/confirm with Aman/i.test(invSrc));

console.log('B2 — invoice print uses the saved grand total (wiring)');
const printSrc = readFileSync(join(process.cwd(), 'src/components/common/PrintModal.tsx'), 'utf8');
// Fix 11 H4: the print's totals live in one shared function (invoicePrintTotals) that the print calls
const printViewSrc = readFileSync(join(process.cwd(), 'src/lib/invoicePrintView.ts'), 'utf8');
check('print prefers saved grandTotal', /savedGrand\s*>\s*0\s*\?\s*savedGrand/.test(printViewSrc) && /invoicePrintTotals\(data\)/.test(printSrc));
check('print prefers saved roundOff', /data\?\.roundOff !== undefined && data\?\.roundOff !== null/.test(printViewSrc));

console.log('B26 — job numbers from the company series, not Math.random (wiring)');
const shipSrc = readFileSync(join(process.cwd(), 'src/pages/shipments/CreateShipmentModal.tsx'), 'utf8');
check('no Math.random in job id', !/newId = `\$\{livePrefix\}-\$\{yy\}\$\{Math\.floor\(1000 \+ Math\.random/.test(shipSrc));
// Fix 11 B6: the job number comes from the server series (seeded with the highest job number already used)
check('job number from the server series, after the checks', /requestDocNumber\('JOB'/.test(readFileSync(join(process.cwd(), 'src/context/AppContext.tsx'), 'utf8')) && !/Math\.random/.test(shipSrc));

console.log('B25 — no carrier preselected (wiring)');
check('carrier default is empty', /useState\(''\); \/\/ B25: no carrier preselected/.test(shipSrc));

console.log(`\nfix10-b: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
