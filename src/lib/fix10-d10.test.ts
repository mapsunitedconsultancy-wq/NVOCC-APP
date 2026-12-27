/**
 * Fix 10 — D10 spreadsheet import. Run: npx tsx src/lib/fix10-d10.test.ts
 * Covers: header matching, required-field errors, number parsing, duplicate detection (by key and within the file),
 * importable-rows filter, template header, and the opening-balance → statement wiring.
 */
import { parseImportRows, importableRows, buildTemplateCsv, csvToAoa } from './excelImport';
import { buildStatement } from './customerStatement';
import { readFileSync } from 'fs';
import { join } from 'path';

let passed = 0, failed = 0;
function ok(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
}
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

console.log('D10 — parties (dedup by GSTIN)');
const partiesCsv = [
  'Name,Type,GSTIN,Country,State',
  'Tapi Chem,Shipper,24ABCDE1234F1Z5,India,Gujarat',
  ',Shipper,27XYZAB5678K1Z0,India,Maharashtra',      // missing name -> error
  'Acme Exports,Consignee,24ABCDE1234F1Z5,India,Gujarat', // duplicate GSTIN within file
  'Nimbus Lines,Carrier,29LLLLL0000L1Z0,India,Karnataka',
].join('\n');
const pr = parseImportRows('parties', csvToAoa(partiesCsv), ['29LLLLL0000L1Z0']); // Nimbus GSTIN already exists
ok('4 data rows parsed', pr.rows.length === 4);
ok('row 2 flagged: Name required', pr.rows[1].errors.some(e => /Name/.test(e)));
ok('row 3 duplicate (same GSTIN in file)', pr.rows[2].duplicate === true);
ok('row 4 duplicate (GSTIN already in workspace)', pr.rows[3].duplicate === true);
ok('only Tapi Chem is importable', importableRows(pr).length === 1 && importableRows(pr)[0].name === 'Tapi Chem');
ok('counts add up', pr.validCount === 1 && pr.errorCount === 1 && pr.duplicateCount === 2);

console.log('D10 — header order & casing tolerant');
const scrambled = parseImportRows('parties', csvToAoa('gstin,NAME\n24AAA,Hello Co'), []);
ok('matches by label regardless of order/case', scrambled.rows[0].data.name === 'Hello Co' && scrambled.rows[0].data.gstin === '24AAA');

console.log('D10 — charges (number parsing + currency clean)');
const ch = parseImportRows('charges', csvToAoa('Code,Charge Name,SAC,GST %,Default Rate\nOFR,Ocean Freight,996521,5,"₹1,000"\nBAD,No Rate,996521,abc,x'), []);
ok('GST % parsed as number', ch.rows[0].data.gstRate === 5);
ok('rate strips ₹ and commas', ch.rows[0].data.defaultRate === 1000);
ok('non-numeric GST flagged', ch.rows[1].errors.some(e => /GST/.test(e)));

console.log('D10 — D&D tariffs (composite key dedup)');
const dd = parseImportRows('ddTariffs', csvToAoa('Line,Port,Size,Direction,Free Days,Rate / day\nMAEU,INMUN,40,Import,14,3500\nMAEU,INMUN,40,Import,7,4000'), []);
ok('second identical line+port+size+direction is duplicate', dd.rows[1].duplicate === true);
ok('only one D&D row importable', importableRows(dd).length === 1);

console.log('D10 — opening balances required fields');
const ob = parseImportRows('openingBalances', csvToAoa('Party,Invoice No,Date,Amount,Due Date\nTapi Chem,OLD-001,2026-03-01,50000,2026-03-31\nTapi Chem,,2026-03-01,10000,'), []);
ok('row with no invoice no is an error', ob.rows[1].errors.some(e => /Invoice No/.test(e)));
ok('one opening balance importable', importableRows(ob).length === 1);

console.log('D10 — template header has required marks');
const tpl = buildTemplateCsv('openingBalances');
ok('template names the columns', /Party/.test(tpl) && /Invoice No \*/.test(tpl) && /Amount \*/.test(tpl));

console.log('D10 — opening balance flows into the statement');
const entries = [{ partyName: 'Tapi Chem', invoiceNo: 'OLD-001', date: '2026-03-01', amount: 50000, dueDate: '2026-03-31' }];
// FY range starts 2026-04-01, so the 01-Mar entry becomes the opening balance
const st = buildStatement([], { name: 'Tapi Chem' }, { from: '2026-04-01', to: '2027-03-31' }, new Date(2026, 11, 23), entries);
ok('opening balance before the range sets the opening figure', st.opening === 50000);
ok('it is an open receivable in ageing', st.ageing.total === 50000);
const stIn = buildStatement([], { name: 'Tapi Chem' }, { from: '2026-01-01', to: '2027-03-31' }, new Date(2026, 11, 23), entries);
ok('inside the range it shows as an invoice row', stIn.rows.some(r => r.ref === 'OLD-001' && r.debit === 50000));
ok('a different party gets nothing', buildStatement([], { name: 'Someone Else' }, { from: '2026-04-01', to: '2027-03-31' }, new Date(2026, 11, 23), entries).opening === 0);

console.log('D10 — wiring');
ok('importRecords exposed in AppContext', /importRecords:/.test(read('src/context/AppContext.tsx')) && /const importRecords =/.test(read('src/context/AppContext.tsx')));
ok('openingBalances synced (collection + drop guard)', /\'openingBalances\'/.test(read('src/lib/workspaceSync.ts')));
ok('Settings has an Import tab + panel', /ImportPanel/.test(read('src/pages/settings/SettingsPage.tsx')) && /data-import-panel/.test(read('src/pages/settings/ImportPanel.tsx')));
ok('container bulk import now accepts .xlsx', /read-excel-file\/browser/.test(read('src/components/container-control/BulkImportContainersModal.tsx')));

console.log(`\nfix10-d10: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
