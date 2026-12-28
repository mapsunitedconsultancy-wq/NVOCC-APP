/** Fix 14 T5: what a brand-new company meets: no charges yet, a customer with no state, its first invoice. Run: npx tsx src/lib/fix14-t5.test.ts */
import { partyBillingProfile } from './importBilling';
import { invoiceChargeMasterProblems, jobChargeGst, lineAfterRegimeChange, USUAL_CHARGES, usualChargesMissing, validateInvoiceGstOverrides } from '../utils/invoiceUtils';
import { firmPlaceOfIssue, fullFirmAddress } from './siToHbl';
let pass = 0, fail = 0; const ok = (n: string, c: boolean, d?: unknown) => { if (c) pass++; else { fail++; console.log('FAIL', n, d ?? ''); } };

const P = (o: object) => partyBillingProfile({ name: 'X', country: 'India', ...o }, '24', 'Gujarat');
ok('no GSTIN and no state: nothing is guessed', P({ city: 'Mumbai' }).stateCode === '' && P({ city: 'Mumbai' }).placeOfSupply === '', P({ city: 'Mumbai' }));
ok('the state comes from the GSTIN first', P({ gstin: '27AAAAA0000A1Z5', state: 'Gujarat' }).stateCode === '27');
ok('then from the state', P({ state: 'Delhi' }).regime === 'INTER' && P({ state: 'Gujarat' }).regime === 'INTRA');
ok('then from the address', P({ address: 'Plot 4, MIDC, Pune, Maharashtra 411001' }).placeOfSupply === '27 — Maharashtra');
ok('a foreign customer has no Indian state', partyBillingProfile({ name: 'G', country: 'Oman' }, '24').placeOfSupply === '96 — Other Country');

const cm = USUAL_CHARGES.map((u, i) => ({ ...u, id: `c${i}` }));
ok('usual charges carry no price, and all have a SAC', USUAL_CHARGES.every(u => u.defaultRate === 0 && /^99\d{4}$/.test(u.sacCode)));
ok('usual charges are offered once', usualChargesMissing([]).length === USUAL_CHARGES.length && usualChargesMissing(cm).length === 0 && usualChargesMissing([{ code: 'thc' }]).every(u => u.code !== 'THC'));

const charges = [{ chargeCode: 'BAS', chargeName: 'Ocean Freight (INNSA -> AEJEA)' }, { chargeCode: 'THC', chargeName: 'Origin Terminal Handling (INNSA)' }, { chargeCode: 'DOC', chargeName: 'B/L Documentation & Telex Release' }];
const lines = (lut: boolean) => charges.map((c, i) => { const g = jobChargeGst(c, cm, lut); return { id: `l${i}`, description: c.chargeName, hsnSacCode: g.sacCode, gstRate: g.gstRate, quantity: 1, unit: 'Job', rate: 1000, currency: 'INR' as const, amount: 1000, gstAmount: g.gstRate * 10, totalAmount: 1000 + g.gstRate * 10 }; });
ok('every charge of the three presets finds its rate', JSON.stringify(lines(false).map(l => l.gstRate)) === '[5,18,18]', lines(false).map(l => l.gstRate));
for (const lut of [false, true]) {
  const l = lines(lut) as any[];
  ok(`lines pulled from a job pass the form's own check (LUT ${lut})`, validateInvoiceGstOverrides(l, cm, lut, 'PER_LINE').missingReasons.length === 0 && invoiceChargeMasterProblems(l, cm, lut).length === 0, validateInvoiceGstOverrides(l, cm, lut, 'PER_LINE').missingReasons);
  const moved = l.map(x => lineAfterRegimeChange(x, cm, lut, !lut));
  ok(`and still pass after the treatment changes (LUT ${lut} to ${!lut})`, validateInvoiceGstOverrides(moved, cm, !lut, 'PER_LINE').missingReasons.length === 0 && moved.every(m => m.totalAmount === m.amount + m.gstAmount));
}
const byHand = { ...lines(false)[0], gstRate: 18 } as any;
ok('a rate changed by hand is not touched', lineAfterRegimeChange(byHand, cm, false, true).gstRate === 18);

const place = (registeredAddress: string, city = '') => firmPlaceOfIssue({ registeredAddress, city });
ok('place of issue: the saved city wins', place('Plot 1, Port Road', 'Pune') === 'Pune');
ok('place of issue: a street is never printed as the place', place('Plot 1, Port Road') === '' && place('Office 9') === '' && place('') === '');
ok('place of issue: read from a full address', ['Plot 1, Port Road, Gandhidham, Gujarat 370201', 'Plot 1, Gandhidham, Gujarat - 370201, India', 'Plot 1, Port Road, Gandhidham - 370201'].every(a => place(a) === 'Gandhidham'), place('Plot 1, Port Road, Gandhidham - 370201'));
const full = fullFirmAddress({ address: 'Plot 1, Port Road', city: 'Gandhidham', state: 'Gujarat', pincode: '370201' });
ok('sign-up keeps city, state and PIN in the address', full === 'Plot 1, Port Road, Gandhidham, Gujarat - 370201' && place(full) === 'Gandhidham', full);
ok('and never twice', fullFirmAddress({ address: full, city: 'Gandhidham', state: 'Gujarat', pincode: '370201' }) === full);
console.log(`${pass} passed, ${fail} failed`); if (fail) process.exit(1);
