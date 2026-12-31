/** Fix 15b E4: setup checklist. Run: npx tsx src/lib/fix15b-e4.test.ts */
import { setupChecklist } from './setupChecklist';

let pass = 0, fail = 0; const ok = (n: string, c: boolean, d?: unknown) => { if (c) pass++; else { fail++; console.log('FAIL', n, d === undefined ? '' : JSON.stringify(d)); } };
const now = new Date('2027-01-10T06:00:00Z');
const empty = { firm: {}, chargeMaster: [], exchangeRates: [], parties: [], sailings: [], shipments: [] };

const e = setupChecklist(empty as any, now);
ok('an empty company is 0% ready', e.percent === 0 && e.steps.every(s => !s.done), e.percent);
ok('every step opens a screen', e.steps.every(s => s.openView));
ok('an empty company is asked for CIN (nothing known yet)', e.steps.some(s => s.id === 'cin'));
ok('firm, bank, charges and rates open their Settings tab', ['company', 'bank', 'charges', 'rate'].every(id => e.steps.find(s => s.id === id)?.openTab));

const full: any = {
  firm: {
    legalName: 'Made-up Freight Private Limited', registeredAddress: 'Plot 1, Made-up Road', gstin: '24AAKCK4521P1Z5', pan: 'AAKCK4521P', cin: 'U63090GJ2020PTC123456', iec: 'AAKCK4521P',
    mtoRegistrationNumber: 'MTO/DGS/1234/2026', mtoExpiryDate: '31-Dec-2028', bankAccounts: [{ accountNumber: '1', isPrimary: true }], logoPath: 'a/logo.png', sealPath: 'a/seal.png', signaturePath: 'a/sig.png',
  },
  chargeMaster: ['OFT', 'THC', 'BL', 'SEAL', 'DOC'].map(c => ({ code: c, sacCode: '996521' })),
  exchangeRates: [{ id: 'r', date: '2027-01-08', currency: 'USD', rate: 90, type: 'Company' }],
  parties: [{ id: 'P1', type: 'Shipper' }, { id: 'L1', type: 'Carrier' }],
  sailings: [{ id: 'S1' }],
  shipments: [{ id: 'MF-1' }],
};
const f = setupChecklist(full, now);
ok('a fully set-up company is 100%', f.percent === 100, f.steps.filter(s => !s.done).map(s => s.id));

const half: any = { ...full, firm: { ...full.firm, logoPath: '', sealPath: '', signaturePath: '', mtoRegistrationNumber: '' }, sailings: [], shipments: [], parties: [] };
const h = setupChecklist(half, now);
ok('half done gives the share of steps done', h.percent === Math.round(100 * h.steps.filter(s => s.done).length / h.steps.length) && h.percent > 0 && h.percent < 100, h.percent);
ok('a proprietor (GSTIN with P at the 6th place) is not asked for CIN', !setupChecklist({ ...full, firm: { ...full.firm, gstin: '24AAKPK4521P1Z5', cin: '' } }, now).steps.some(s => s.id === 'cin'));
ok('an invalid CIN is not done', setupChecklist({ ...full, firm: { ...full.firm, cin: 'ABC123' } }, now).steps.find(s => s.id === 'cin')?.done === false);
ok('only 4 charge heads with SAC is not done', setupChecklist({ ...full, chargeMaster: full.chargeMaster.slice(0, 4) }, now).steps.find(s => s.id === 'charges')?.done === false);
ok('an archived charge head does not count', setupChecklist({ ...full, chargeMaster: [...full.chargeMaster.slice(0, 4), { code: 'X', sacCode: '996521', deletedAt: 'x' }] }, now).steps.find(s => s.id === 'charges')?.done === false);
ok('a USD rate older than 7 days is not done', setupChecklist({ ...full, exchangeRates: [{ ...full.exchangeRates[0], date: '2027-01-01' }] }, now).steps.find(s => s.id === 'rate')?.done === false);
ok('a Customs USD rate does not count', setupChecklist({ ...full, exchangeRates: [{ ...full.exchangeRates[0], type: 'Customs' }] }, now).steps.find(s => s.id === 'rate')?.done === false);
const mto = setupChecklist({ ...full, firm: { ...full.firm, mtoExpiryDate: '20-Feb-2027' } }, now).steps.find(s => s.id === 'mto')!;
ok('MTO ending within 60 days: done, with a warning', mto.done && /ends 20-Feb-2027/.test(mto.warn || ''), mto);
const gone = setupChecklist({ ...full, firm: { ...full.firm, mtoExpiryDate: '01-Jan-2027' } }, now).steps.find(s => s.id === 'mto')!;
ok('an MTO that has ended is not done', !gone.done && /ended/.test(gone.warn || ''), gone);
ok('soft-deleted parties, sailings and jobs do not count', setupChecklist({ ...full, parties: [{ id: 'P1', type: 'Shipper', deleted_at: 'x' }, { id: 'L1', type: 'Carrier' }], sailings: [{ id: 'S1', deletedAt: 'x' }], shipments: [{ id: 'MF-1', deleted_at: 'x' }] }, now).steps.filter(s => ['customer', 'sailing', 'job'].includes(s.id) && s.done).length === 0);

console.log(`\nFix 15b E4: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
