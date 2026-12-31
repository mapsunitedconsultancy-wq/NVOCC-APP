/** Fix 15b E2: party defaults (learned from the last jobs, saved on the party wins). Run: npx tsx src/lib/fix15b-e2.test.ts */
import { defaultsFor, fillEmpty, filledNote, undoFill, defaultsAsText } from './partyDefaults';

let pass = 0, fail = 0; const ok = (n: string, c: boolean, d?: unknown) => { if (c) pass++; else { fail++; console.log('FAIL', n, d === undefined ? '' : JSON.stringify(d)); } };

const job = (i: number, over: Record<string, unknown> = {}) => ({
  id: `MF-${String(i).padStart(4, '0')}`, createdDate: `${String(i).padStart(2, '0')}-Dec-2026`, shipperId: 'P1', consigneeId: 'C1',
  polCode: 'INMUN', podCode: 'AEJEA', fpodCode: 'AEJEA', cargoDescription: 'Ceramic tiles', hsCode: '690721', notifyPartyName: 'SAME AS CONSIGNEE',
  containers: [{ equipmentType: "40'HC" }], charges: [{ paymentTerm: 'Prepaid' }], ...over,
});
const parties: any[] = [
  { id: 'P1', name: 'Made-up Foods', type: 'Shipper', creditTermsDays: 30 },
  { id: 'C1', name: 'Made-up Buyer', type: 'Consignee', creditTermsDays: 0 },
  { id: 'C2', name: 'Other Buyer', type: 'Consignee' },
  { id: 'P2', name: 'Saved Co', type: 'Shipper', creditTermsDays: 15, usualDetails: { podCode: 'DEHAM', freeDays: 14 } },
];
const shipments: any[] = [
  job(1, { podCode: 'NLRTM', fpodCode: 'NLRTM' }), job(2, { podCode: 'NLRTM', fpodCode: 'NLRTM' }), job(3, { podCode: 'NLRTM', fpodCode: 'NLRTM' }),
  job(4), job(5), job(6), job(7), job(8, { consigneeId: 'C2' }), job(9, { freeDaysQty: 21 }), job(10, { freeDaysQty: 21 }),
  job(11, { hsCode: '690722' }), job(12, { charges: [{ paymentTerm: 'Collect' }] }),
  job(13, { deleted_at: '2026-12-30', podCode: 'USNYC' }), job(14, { status: 'cancelled', podCode: 'USNYC' }),
  job(15, { shipperId: 'P2', podCode: 'CNSHA' }), job(16, { shipperId: 'P2', podCode: 'CNSHA' }),
];
const d = defaultsFor('P1', { shipments, parties })!;
ok('a party with jobs gets defaults', d && d.jobCount === 10, d?.jobCount);
ok('most common POD of the last 10 live jobs (old NLRTM jobs fall out)', d.values.podCode?.value === 'AEJEA', d.values.podCode);
ok('counter-party is the most common consignee', d.values.counterPartyId?.value === 'C1');
ok('HS: the most common, not the newest', d.values.hsCode?.value === '690721');
ok('free days learned from the jobs that carry it', d.values.freeDays?.value === '21', d.values.freeDays);
ok('freight terms: the most common', d.values.freightTerms?.value === 'Prepaid');
ok('equipment: the most common box type', d.values.equipmentType?.value === "40'HC");
ok('"same as consignee" is not a notify party', !d.values.notifyPartyName);
ok('each learned value says where it came from', d.values.podCode?.from === 'last 10 jobs');
ok('credit days come from the party settings', d.values.creditDays?.value === '30' && d.values.creditDays?.from === 'party settings');
ok('soft-deleted and cancelled jobs are never learned from', d.values.podCode?.value !== 'USNYC');
// tie: newest wins
const tie = defaultsFor('P1', { shipments: [job(1, { podCode: 'AAAAA' }), job(2, { podCode: 'BBBBB' })], parties })!;
ok('a tie goes to the newest job', tie.values.podCode?.value === 'BBBBB', tie.values.podCode);
// saved beats learned
const s = defaultsFor('P2', { shipments, parties })!;
ok('a value saved on the party beats the learned one', s.values.podCode?.value === 'DEHAM' && s.values.podCode?.from === 'party settings', s.values.podCode);
ok('saved free days kept', s.values.freeDays?.value === '14');
ok('learned values still fill the rest', s.values.polCode?.value === 'INMUN' && s.values.polCode?.from === 'last 2 jobs');
ok('a party with no jobs and nothing saved gets nothing', defaultsFor('C2x', { shipments, parties }) === null);
ok('an import consignee learns its shipper as counter-party', defaultsFor('C1', { shipments, parties })?.values.counterPartyId?.value === 'P1');

// fill only empty fields; Undo puts back exactly
const current = { polCode: 'INNSA', podCode: '', hsCode: '', commodity: 'Typed by me' };
const f = fillEmpty(current, { polCode: 'INMUN', podCode: 'AEJEA', hsCode: '690721', commodity: 'Ceramic tiles' });
ok('only empty fields are filled', JSON.stringify(f.patch) === JSON.stringify({ podCode: 'AEJEA', hsCode: '690721' }), f.patch);
ok('a typed value is never overwritten', !('polCode' in f.patch) && !('commodity' in f.patch));
ok('nothing to fill gives an empty patch', Object.keys(fillEmpty({ a: 'x' }, { a: 'y' }).patch).length === 0);
const after = { ...current, ...f.patch };
const undone = undoFill(after, f);
ok('Undo restores the old values', JSON.stringify(undone) === JSON.stringify(current), undone);
const edited = undoFill({ ...after, podCode: 'CHANGED' }, f);
ok('Undo leaves a field the person changed after the fill', edited.podCode === 'CHANGED' && edited.hsCode === '');
ok('the note names the party', filledNote('Made-up Foods') === "Filled from Made-up Foods's usual details");
ok('the panel text shows "—" for a missing value', defaultsAsText(null, parties).every(r => r.value === '—'));
ok('the panel names the counter-party, never its id', defaultsAsText(d, parties).find(r => r.key === 'counterPartyId')?.value === 'Made-up Buyer');

console.log(`\nFix 15b E2: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
