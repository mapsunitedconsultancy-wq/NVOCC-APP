/** Fix 16 1.1: charge heads (direction, appliesTo, isCost) and "Add usual NVOCC charge heads". Run: npx tsx src/lib/fix16-1.1.test.ts */
import { NVOCC_USUAL_HEADS, usualHeadsToAdd, headDirection, headAppliesTo, HEAD_DIRECTIONS, HEAD_APPLIES_TO } from './usualHeads';
import { USUAL_CHARGES } from '../utils/invoiceUtils';
import { chargeHeadProblems } from './chargeHeadRules';

let pass = 0, fail = 0; const ok = (n: string, c: unknown, d?: unknown) => { if (c) pass++; else { fail++; console.log('FAIL', n, d === undefined ? '' : JSON.stringify(d)); } };

const codes = NVOCC_USUAL_HEADS.map(h => h.code);
ok('codes are unique', new Set(codes).size === codes.length, codes.filter((c, i) => codes.indexOf(c) !== i));
ok('every code is upper case with no spaces', codes.every(c => c === c.toUpperCase() && !/\s/.test(c)));
ok('no head carries a price', NVOCC_USUAL_HEADS.every(h => h.defaultRate === 0));
ok('the old ten usual heads are all still in the list, unchanged', USUAL_CHARGES.every(u => { const h = NVOCC_USUAL_HEADS.find(x => x.code === u.code); return h && h.sacCode === u.sacCode && h.gstRate === u.gstRate && h.name === u.name; }));
ok('every SAC is empty or a 6-digit service SAC (never a guess outside the 99 list)', NVOCC_USUAL_HEADS.every(h => !h.sacCode || /^99\d{4}$/.test(h.sacCode)));
ok('every head passes the Charge Master rules on its own', NVOCC_USUAL_HEADS.every(h => Object.keys(chargeHeadProblems(h, [])).length === 0));
const wanted = ['Ocean Freight', 'BAF', 'Currency Adjustment', 'Origin local', 'THC (import)', 'LTHC', 'Documentation', 'Seaway BL fee', 'Seaway BL outstation', 'Telex release', 'Switch BL', 'Change of destination', 'BL amendment', 'Seal', 'Marine handling', 'Additional survey', 'Washing', 'Repair recovery', 'Container condition verification', 'Toll', 'Haz', 'Reefer', 'ODC', 'Late BL fee', 'Late document fee', 'Booking cancellation', 'VGM discrepancy', 'AMS', 'Delivery order fee', 'Late DO fee', 'DO revalidation', 'Examination DO', 'High sea sale', 'Console IGM', 'Detention', 'Demurrage', 'Outstation', 'Rebate'];
const names = NVOCC_USUAL_HEADS.map(h => h.name.toLowerCase());
const missing = wanted.filter(w => !names.some(n => n.includes(w.toLowerCase())));
ok('every head of the list Aman gave is there', missing.length === 0, missing);
ok('CFS calculator heads are there (ground rent, handling, documentation, forklift, weighment, fumigation, reefer power, examination)', ['ground rent', 'cfs handling', 'cfs documentation', 'forklift', 'weighment', 'fumigation', 'reefer power', 'examination'].every(w => names.some(n => n.includes(w))));
ok('Rebate is a cost head', NVOCC_USUAL_HEADS.find(h => /rebate/i.test(h.name))?.isCost === true);
ok('THC (import) is an import head; THC (export) is the old THC head, marked Export', headDirection(NVOCC_USUAL_HEADS.find(h => h.code === 'THC-I')) === 'Import' && headDirection(NVOCC_USUAL_HEADS.find(h => h.code === 'THC')) === 'Export');
ok('every direction and appliesTo is from the lists', NVOCC_USUAL_HEADS.every(h => (HEAD_DIRECTIONS as readonly string[]).includes(headDirection(h)) && (HEAD_APPLIES_TO as readonly string[]).includes(headAppliesTo(h))));
ok('an old head without the new fields reads as Both / Other / not a cost', headDirection({}) === 'Both' && headAppliesTo({}) === 'Other');

// usualHeadsToAdd: never a duplicate, archived skipped
const all = usualHeadsToAdd([], []);
ok('empty company: every head is offered once', all.length === NVOCC_USUAL_HEADS.length);
const have = [{ code: 'thc' }, { code: 'OFR' }];
const some = usualHeadsToAdd(have, []);
ok('codes that already exist (any case) are skipped', !some.some(h => h.code === 'THC' || h.code === 'OFR') && some.length === NVOCC_USUAL_HEADS.length - 2);
const archived = [{ code: 'SEAL', deletedAt: '2027-01-01T00:00:00Z' }];
ok('a head the company archived is not brought back', !usualHeadsToAdd([], archived).some(h => h.code === 'SEAL'));
const once = usualHeadsToAdd([...all], []);
ok('running it twice adds nothing the second time', once.length === 0);
ok('the result is new objects (the list is never changed)', all[0] !== NVOCC_USUAL_HEADS[0] && JSON.stringify(all[0]) === JSON.stringify(NVOCC_USUAL_HEADS[0]));

console.log(`\nFix 16 1.1: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
