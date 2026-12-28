/** Fix 14 T3: the import click-through's findings: adding parties. */
import { isIndianParty, newPartyCode, partiesNamed, partyTypeOf, sameNameQuestion, stateToSave } from './partyAdd';
import { creditDaysFor } from './invoiceDue';
import { fillIgmMbl, igmConsignmentsFromJob, igmRecordFromJob, igmWeightProblems, shareOverBoxes } from './igmLine';
import { missingNotices, noticeChargeLines } from './arrivalNoticeView';
import { chargeCategoryOf, chargePayer } from './chargePayer';
import { statusPillLabel } from './trackingMilestones';
import { readFileSync } from 'node:fs';
let passed = 0; let failed = 0;
const ok = (n: string, c: boolean, d?: unknown) => { if (c) { passed++; console.log(`ok - ${n}`); } else { failed++; console.log(`not ok - ${n}`, d ?? ''); } };

ok('Indian or overseas follows the country, not the party type', isIndianParty('India', 'Consignee') && isIndianParty(' INDIA ', 'Shipper') && !isIndianParty('Germany', 'Shipper') && !isIndianParty('', 'Consignee') && isIndianParty('', 'Shipper'));
const have = [{ code: 'SAMP-HAM', name: 'Sample Agent GmbH', type: 'Overseas Agent' }, { code: 'SAMP-HAM-2', name: 'Old', deleted_at: 'x' }];
ok('two companies never share a code', newPartyCode(have, 'Sample Consignee GmbH', 'Hamburg') === 'SAMP-HAM-3' && newPartyCode([], 'A & B Co.', '') === 'ABCO' && newPartyCode([], '***', 'Mundra') === 'PRTY-MUN', newPartyCode([], 'A & B Co.', ''));
ok('a saved name is found whatever the case or spaces; a removed one is not', partiesNamed(have, ' sample  AGENT gmbh').length === 1 && partiesNamed(have, 'Old').length === 0 && partiesNamed(have, 'Sample').length === 0);
ok('the question names the saved record and says what a second one does', /Overseas Agent \(SAMP-HAM\)/.test(sameNameQuestion('Sample Agent GmbH', partiesNamed(have, 'Sample Agent GmbH')).message) && /outstanding/.test(sameNameQuestion('x', []).message));
ok('state: kept for India, an Indian state is never put on an overseas party', stateToSave('Gujarat', true) === 'Gujarat' && stateToSave('Gujarat', false) === undefined && stateToSave('Hamburg', false) === 'Hamburg' && stateToSave(' ', true) === undefined);
ok('file import: a type in any case, blank = Shipper, an unknown word is refused', partyTypeOf('consignee') === 'Consignee' && partyTypeOf('') === 'Shipper' && partyTypeOf('Buyer') === null);
ok('no terms typed = the company default credit days', creditDaysFor({ creditTermsDays: 0 }, { defaultCreditDays: 21 }) === 21);
const quick = readFileSync(new URL('../pages/rates-quotes/QuickTradePartyModal.tsx', import.meta.url), 'utf8');
ok('the quick form invents no credit limit, rating or last transaction', !/1500000|rating: 5|creditTermsDays: 15/.test(quick));

const job: any = { id: 'J', jobType: 'Import', hblNo: 'H1', vesselName: 'V', eta: '12-Dec-2026', consigneeId: 'p1', consigneeName: 'Sample Importers', grossWeight: 18500, packagesCount: 401, packageType: 'Cartons', containers: [{ containerNumber: 'TEMU7000013' }, { containerNumber: 'TEMU7000029' }, { containerNumber: 'TEMU7000034' }] };
const sum = (l: any[]) => l.reduce((a, x) => a + x.grossWeightKg, 0); const packs = (l: any[]) => l.reduce((a, x) => a + Number(x.packageCount.replace(/\D/g, '')), 0);
const even = igmConsignmentsFromJob(job, [], 'x', false, [{ id: 'p1', name: 'Sample Importers', iec: 'AAACS1234K', gstin: 'G' }]);
ok('the boxes of one B/L add up to its weight and packages, never a multiple', sum(even) === 18500 && packs(even) === 401, even.map(l => [l.grossWeightKg, l.packageCount]));
const withHbl = igmConsignmentsFromJob(job, [{ hblNumber: 'H1', shipmentId: 'J', containers: [{ containerNumber: 'TEMU7000029', grossWeightKg: 9000, packageCount: '200' }] } as any], 'x', false);
ok("a box keeps its own HBL figures; the others share the rest", withHbl[1].grossWeightKg === 9000 && sum(withHbl) === 18500 && packs(withHbl) === 401, withHbl.map(l => [l.grossWeightKg, l.packageCount]));
ok('the importer\'s IEC and GSTIN come from the Party Master', even.every(l => l.consigneeIec === 'AAACS1234K' && l.consigneeGstin === 'G'));
const rec = igmRecordFromJob(job, [], { id: 'i', lineMatched: false });
ok('an older IGM with the whole weight on every box is flagged, a right one is not', igmWeightProblems(rec.consignments.map(c => ({ ...c, grossWeightKg: 18500 })), [{ hblNumber: 'H1', grossWeightKg: 18500 }])[0]?.includes('55,500 KG') && igmWeightProblems(rec.consignments, [{ hblNumber: 'H1', grossWeightKg: 18500 }]).length === 0);
const filled = fillIgmMbl([rec, { ...rec, consignments: [{ ...rec.consignments[0], mblNumber: 'OLD' }] } as any], ['h1'], 'M1');
ok('a recorded MBL reaches the IGM lines that wait for it, never over a typed one', filled[0].consignments.every(c => c.mblNumber === 'M1') && filled[1].consignments[0].mblNumber === 'OLD' && fillIgmMbl(filled, ['H1'], 'M2') === filled);
ok('packages counted on every box are flagged too', igmWeightProblems(rec.consignments.map(c => ({ ...c, packageCount: '401 CARTONS' })), [{ hblNumber: 'H1', packageCountAndType: '401 Cartons' }])[0]?.includes('1,203 packages'));
const nctx = { arrivalNotices: [], hbls: [{ hblNumber: 'H1', shipmentId: 'J' }], shipments: [job], parties: [], firm: {}, now: '28-Dec-2026', newId: () => 'an1' };
const made = missingNotices([rec], nctx);
ok('one arrival notice per import HBL (3 boxes = 1 notice), none when it exists, none for an export job', made.notices.length === 1 && missingNotices([rec], { ...nctx, arrivalNotices: made.notices }).notices.length === 0 && missingNotices([rec], { ...nctx, shipments: [{ ...job, jobType: 'Export' }] }).notices.length === 0);
const chg = (o: any) => ({ amount: 4500, amountInINR: 4500, currency: 'INR', rate: 1, billedTo: 'shipper', paymentTerm: 'Prepaid', ...o });
const lines = (jobType: string) => noticeChargeLines({ jobType, charges: [chg({ chargeCode: 'IDO', chargeName: 'Delivery order charges', category: 'Ocean Freight' }), chg({ chargeCode: 'BAS', chargeName: 'Ocean Freight', category: 'Ocean Freight' })] });
ok('an import DO charge is payable by the importer (also on a job saved before); prepaid freight is not', lines('Import').length === 1 && lines('Import')[0].totalINR === 5310 && lines('Export').length === 0, lines('Import'));
ok('a DO charge is Documentation, not Ocean Freight; a name that says nothing keeps its category', chargeCategoryOf('IDO', 'Delivery order charges', 'Ocean Freight') === 'Documentation' && chargeCategoryOf('X', 'Special', 'Customs') === 'Customs' && chargePayer('Import', { chargeName: 'THC-D' }) === 'consignee' && chargePayer('Export', { chargeName: 'THC' }) === 'shipper');
ok('one box keeps the whole weight; no weight stays 0', shareOverBoxes([even[0]], { grossWeightKg: 5, packageCount: '' })[0] === even[0] && sum(shareOverBoxes(even, { grossWeightKg: 0, packageCount: '' })) === 0);
ok('the pill of an import says Arrived / DO issued', statusPillLabel({ statusLabel: 'Arrived' }) === 'Arrived' && statusPillLabel({ statusLabel: 'DO issued' }) === 'DO issued' && statusPillLabel({ statusLabel: 'Booked' }) === undefined);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
