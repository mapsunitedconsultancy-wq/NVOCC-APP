/**
 * Fix 10 — D8 real document reading. Run: npx tsx src/lib/fix10-d8.test.ts
 * The field reader uses the same deterministic SI parser; it fills only what the text actually contains (R-c),
 * and a file with no shipping text leaves fields "not found".
 */
import { documentFieldsFromText, docFieldsFoundCount } from './docRead';
import { rowsToText } from './fileText';
import { readFileSync } from 'fs';
import { join } from 'path';

let passed = 0, failed = 0;
function ok(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
}
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const field = (fs: ReturnType<typeof documentFieldsFromText>, key: string) => fs.find(f => f.key === key)!;

console.log('D8 — read a text B/L');
const bl = 'Shipper: Maps Exports\nConsignee: Gulf Trading LLC\nVessel MAERSK KUTCH 652W, POL Mundra, POD Jebel Ali, Commodity: Acrylic Resin, HS 39021000\n1 x 20GP MSKU1234565 / MH123456, 80 Drums, Gross Wt 18,500 KG';
const fields = documentFieldsFromText(bl);
ok('shipper found', field(fields, 'shipperName').found && /Maps Exports/i.test(field(fields, 'shipperName').value));
ok('consignee found', field(fields, 'consigneeName').found && /Gulf Trading/i.test(field(fields, 'consigneeName').value));
ok('vessel/voyage found', field(fields, 'vesselVoyage').found && /MAERSK KUTCH/i.test(field(fields, 'vesselVoyage').value));
ok('POL found', field(fields, 'pol').found && /Mundra/i.test(field(fields, 'pol').value));
ok('POD found', field(fields, 'pod').found && /Jebel Ali/i.test(field(fields, 'pod').value));
ok('HS code found', field(fields, 'hsCode').found && field(fields, 'hsCode').value.includes('39021000'));
ok('container found', field(fields, 'containers').found && /MSKU1234565/i.test(field(fields, 'containers').value));
ok('gross weight found', field(fields, 'grossWeightKg').found && field(fields, 'grossWeightKg').value.includes('18500'));
ok('several fields found', docFieldsFoundCount(fields) >= 6);

console.log('D8 — a non-shipping file leaves fields not found (nothing invented)');
const junk = documentFieldsFromText('please ship the goods asap');
ok('no shipper invented', !field(junk, 'shipperName').found);
ok('no vessel invented', !field(junk, 'vesselVoyage').found);
ok('empty text → zero found', docFieldsFoundCount(documentFieldsFromText('')) === 0);

console.log('D8 — Excel rows feed the same reader');
const xlText = rowsToText([
  ['Shipper', 'Maps Exports'],
  ['Consignee', 'Gulf Trading LLC'],
  ['HS Code', '39021000'],
]);
const xl = documentFieldsFromText(xlText);
ok('spreadsheet shipper read', field(xl, 'shipperName').found);

console.log('D8 — wiring (Vault reads files, scan asks to type, no AI claims)');
const page = read('src/pages/documents/DocumentVaultPage.tsx');
ok('Vault has a Read fields button', /data-vault-read-btn/.test(page));
ok('scanned path tells user to type', /data-vault-read-scanned/.test(page) && /scan/i.test(page));
ok('accept writes found fields', /data-vault-read-accept/.test(page) && /handleAcceptReadFields/.test(page));
ok('no "AI OCR" wording remains', !/AI OCR|Retry OCR|OCR Processing|AI OCR Parsing/i.test(page));
ok('uses the browser reader + storage fetch (nothing sent to AI)', /readFileText/.test(page) && /getFileUrl/.test(page));

console.log(`\nfix10-d8: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
