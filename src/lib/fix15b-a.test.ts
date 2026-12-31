/** Fix 15b A1-A9: the nine Settings fixes found in a brand-new company. Run: npx tsx src/lib/fix15b-a.test.ts */
import { validateCIN, iecWarning, gstinPanWarning, iecProblem, oddCapitalWords, hasOddCapitals, cleanEmail } from './firmChecks';
import { chargeHeadProblems, chargeHeadSacNote, restoreChargeProblem } from './chargeHeadRules';
import { CURRENCIES, FX_CURRENCIES, INVOICE_LINE_CURRENCIES, replaceRateQuestion } from './exchangeRates';
import { getMissingFirmIdentityFields, settingsTabForMissing } from './tenantPrintGate';
import { quickAddRate } from './invoiceQuickAdd';
let pass = 0, fail = 0; const ok = (n: string, c: boolean, d?: unknown) => { if (c) pass++; else { fail++; console.log('FAIL', n, d ?? ''); } };

// ── A1: CIN ──
ok('A1 a made-up private company CIN is valid', validateCIN('U63000MH2020PTC000001').isValid);
ok('A1 a public listed company CIN is valid', validateCIN('L17110GJ1999PLC012345').isValid);
ok('A1 lower case is read as upper case', validateCIN(' u63000mh2020ptc000001 ').isValid);
ok('A1 empty is allowed (proprietor, partnership, LLP)', validateCIN('').isValid && validateCIN('   ').isValid);
ok('A1 "ABC123" is refused with a plain reason', !validateCIN('ABC123').isValid && /21 characters/.test(validateCIN('ABC123').message), validateCIN('ABC123'));
ok('A1 must start with L or U', !validateCIN('X63000MH2020PTC000001').isValid);
ok('A1 state code must be letters', !validateCIN('U6300012202PTC0000012').isValid);
ok('A1 year must be 4 digits', !validateCIN('U63000MHAB20PTC000001').isValid);
ok('A1 three letters before the last 6 digits', !validateCIN('U63000MH2020P1C000001').isValid);
ok('A1 22 characters refused', !validateCIN('U63000MH2020PTC0000012').isValid);
// the print gate uses the same rule
const firm = { legalName: 'Sample Freight Pvt Ltd', gstin: '27AAACT1234K1ZG', email: 'ops@example.test', registeredAddress: '1 Road', bankAccounts: [{ accountNumber: '1', ifsc: 'TEST0000001', isPrimary: true }] } as any;
ok('A1 print gate: a company with no CIN is asked for it', getMissingFirmIdentityFields(firm).some(m => /CIN/.test(m)));
ok('A1 print gate: a wrong CIN is asked for again', getMissingFirmIdentityFields({ ...firm, cin: 'ABC123' }).some(m => /CIN/.test(m)), getMissingFirmIdentityFields({ ...firm, cin: 'ABC123' }));
ok('A1 print gate: a good CIN passes', !getMissingFirmIdentityFields({ ...firm, cin: 'U63000MH2020PTC000001' }).some(m => /CIN/.test(m)));
ok('A1 print gate: a proprietor with no CIN is not asked', !getMissingFirmIdentityFields({ ...firm, gstin: '27AAAPT1234K1Z0' }).some(m => /CIN/.test(m)));

// ── A2: IEC vs PAN, GSTIN vs PAN ──
ok('A2 IEC equal to PAN: no warning', iecWarning('AAKCK4521P', 'AAKCK4521P') === '');
ok('A2 IEC different from PAN: amber warning', iecWarning('AARCCMRETK', 'AAKCK4521P') === 'IEC is usually the same as your PAN. Check it.');
ok('A2 no PAN yet: no warning', iecWarning('AARCCMRETK', '') === '' && iecWarning('', 'AAKCK4521P') === '');
ok('A2 IEC must be 10 letters or digits', iecProblem('AARCCMRET') !== '' && iecProblem('AARC-MRETK') !== '' && iecProblem('AARCCMRETK') === '' && iecProblem('') === '');
ok('A2 GSTIN carries the PAN: no warning', gstinPanWarning('24AAKCK4521P1Z7', 'AAKCK4521P') === '');
ok('A2 GSTIN with another PAN: amber warning', /GSTIN/.test(gstinPanWarning('24AAKCX4521P1Z7', 'AAKCK4521P')));
ok('A2 short GSTIN or no PAN: no warning (the GSTIN check says what is wrong)', gstinPanWarning('24AAK', 'AAKCK4521P') === '' && gstinPanWarning('24AAKCK4521P1Z7', '') === '');

// ── A3: odd capitals ──
ok('A3 "KachchH" and "GujaraT" are found', JSON.stringify(oddCapitalWords('KachchH, GujaraT - 370201')) === '["KachchH","GujaraT"]', oddCapitalWords('KachchH, GujaraT - 370201'));
ok('A3 normal words are left alone', oddCapitalWords('Plot 4, Sector 9, Gandhidham, Kutch, Gujarat - 370201').length === 0);
ok('A3 all capitals, codes and short words are left alone', oddCapitalWords('MUNDRA SEZ, APSEZ, ICD, GJ').length === 0);
ok('A3 the city / state / address check', hasOddCapitals({ city: 'KachchH', state: 'Gujarat', registeredAddress: '' }) && !hasOddCapitals({ city: 'Kachchh', state: 'Gujarat', registeredAddress: 'Plot 1, Kachchh' }));

// ── A4: emails ──
ok('A4 email trimmed and lower case', cleanEmail('  AMANDANA3094@GMAIL.COM ') === 'amandana3094@gmail.com' && cleanEmail(undefined) === '');

// ── A5: charge heads ──
const cm = [{ id: 'c1', code: 'THC', name: 'Terminal Handling', sacCode: '996719' }, { id: 'c2', code: 'OLD', name: 'Old', sacCode: '996799', deletedAt: '2027-01-01T00:00:00Z' }] as any[];
ok('A5 a duplicate code is refused, any case', /already/.test(chargeHeadProblems({ code: 'thc', name: 'Duplicate THC test', sacCode: '' }, cm).code || ''));
ok('A5 a code used only by an archived head is free', !chargeHeadProblems({ code: 'OLD', name: 'New old', sacCode: '' }, cm).code);
ok('A5 SAC "12" is refused', /6 digits/.test(chargeHeadProblems({ code: 'DOC', name: 'Docs', sacCode: '12' }, cm).sacCode || ''));
ok('A5 SAC must start with 99', /99/.test(chargeHeadProblems({ code: 'DOC', name: 'Docs', sacCode: '123456' }, cm).sacCode || ''));
ok('A5 a good SAC passes', Object.keys(chargeHeadProblems({ code: 'DOC', name: 'Docs', sacCode: '996799' }, cm)).length === 0);
ok('A5 an empty SAC is allowed with an amber note', Object.keys(chargeHeadProblems({ code: 'DOC', name: 'Docs', sacCode: '' }, cm)).length === 0 && chargeHeadSacNote('') === 'SAC needed before invoicing' && chargeHeadSacNote('996799') === '');
ok('A5 code and name are needed', !!chargeHeadProblems({ code: '', name: '', sacCode: '' }, cm).code && !!chargeHeadProblems({ code: 'X', name: ' ', sacCode: '' }, cm).name);
ok('A5 editing a head never clashes with itself', Object.keys(chargeHeadProblems({ code: 'THC', name: 'Terminal Handling', sacCode: '996719' }, cm, 'c1')).length === 0);
// ── A6: restore never makes a duplicate ──
ok('A6 restore refused when a live head has the code', /THC/.test(restoreChargeProblem({ id: 'c9', code: 'thc' } as any, cm)) && restoreChargeProblem({ id: 'c2', code: 'OLD' } as any, cm) === '');

// ── A7: one currency list ──
ok('A7 one list: INR plus every exchange-rate currency', JSON.stringify(CURRENCIES) === JSON.stringify(['INR', ...FX_CURRENCIES]) && CURRENCIES.includes('GBP' as any));
ok('A7 invoice lines stay INR / USD (other currencies are converted when pulled)', JSON.stringify(INVOICE_LINE_CURRENCIES) === '["INR","USD"]');
ok('A7 a EUR default rate is never put on an invoice line as rupees', quickAddRate('Terminal handling', undefined, [{ code: 'THC', name: 'Terminal Handling', defaultRate: 100, defaultCurrency: 'EUR' }]).rate === 0);
ok('A7 an INR default rate still fills', quickAddRate('Terminal handling', undefined, [{ code: 'THC', name: 'Terminal Handling', defaultRate: 9500, defaultCurrency: 'INR' }]).rate === 9500);

// ── A8: replace a rate only after asking ──
const rates = [{ id: 'r1', date: '2027-01-01', currency: 'USD', rate: 90.85, type: 'Company' }] as any[];
ok('A8 same date, currency and type: asks first', replaceRateQuestion(rates, { date: '2027-01-01', currency: 'USD', rate: 91.1, type: 'Company' }, '2027-01-01') === "Replace today's USD Company rate ₹90.85 with ₹91.10?", replaceRateQuestion(rates, { date: '2027-01-01', currency: 'USD', rate: 91.1, type: 'Company' }, '2027-01-01'));
ok('A8 another day is named by its date', replaceRateQuestion(rates, { date: '2027-01-01', currency: 'USD', rate: 91.1, type: 'Company' }, '2027-01-02') === 'Replace the 01-Jan-2027 USD Company rate ₹90.85 with ₹91.10?');
ok('A8 the same rate again, another type or currency: no question', replaceRateQuestion(rates, { date: '2027-01-01', currency: 'USD', rate: 90.85, type: 'Company' }, '2027-01-01') === '' && replaceRateQuestion(rates, { date: '2027-01-01', currency: 'USD', rate: 91, type: 'Bank' }, '2027-01-01') === '' && replaceRateQuestion(rates, { date: '2027-01-01', currency: 'EUR', rate: 99, type: 'Company' }, '2027-01-01') === '');

// ── A9: a blocked print names the exact Settings tab ──
ok('A9 bank items open Bank Accounts, the rest Firm Identity', settingsTabForMissing('Primary Bank Account (Account No. & IFSC)') === 'bank' && settingsTabForMissing('Corporate Identification No. (CIN)') === 'firm' && settingsTabForMissing('Registered Office Address') === 'firm');

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
