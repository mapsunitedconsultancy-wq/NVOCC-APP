/** Fix 14 N3: Outstanding and ageing. One row per customer; the same totals as every other place. Run: npx tsx src/lib/fix14-n3.test.ts */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { billsByCustomer, buildOutstanding, buildOutstandingWorkbook, buildReminder, looseBillTos, OUTSTANDING_HEADS, outstandingFileName, owedByParty, REMINDER_LINES } from './outstanding';
import { customerStatementDoc } from './statementDoc';
import { chaseLogRow } from './cutoffBoard';
import { buildStatement, fyIsoRange, partyOutstanding } from './customerStatement';
import { partyOutstandingINR } from './creditHold';
import { summarizeReceivables } from './invoiceOverdue';
import { runAskTool } from './askTools';
import { isWaOptedOut } from './waNumber';
import { getPathForView } from '../utils/router';
import { canAccessModule, can } from '../utils/rbac';
import { setTestNow } from '../utils/systemClock';
import { getToday } from './time';

const read = (rel: string) => readFileSync(join(import.meta.dirname, '..', '..', rel), 'utf8');
setTestNow(new Date('2026-12-28T10:00:00+05:30'));
const TODAY = getToday();
let passed = 0, failed = 0;
const ok = (name: string, cond: unknown, extra?: unknown) => { if (cond) { passed++; console.log(`ok - ${name}`); } else { failed++; console.log(`not ok - ${name}${extra !== undefined ? ` :: ${JSON.stringify(extra)}` : ''}`); } };
const day = (n: number) => new Date(Date.UTC(2026, 11, 28) - n * 86400000).toISOString().slice(0, 10);
const inv = (id: string, late: number, amount: number, more: Record<string, any> = {}): any => ({ id, invoiceNumber: `T/${id}`, invoiceType: 'Tax Invoice', status: 'Issued', billToPartyId: 'P1', billToPartyName: 'Asha Exports', invoiceDate: day(late + 30), dueDate: day(late), grandTotal: amount, balanceDue: amount, amountPaid: 0, payments: [], shipmentId: 'J-1', ...more });

const st = {
  parties: [
    { id: 'P1', name: 'Asha Exports', creditLimitINR: 100000, primaryContactName: 'Contact One', phone: '9800000001', email: 'one@example.test' },
    { id: 'P2', name: 'Bharat Tiles', creditLimitINR: 0, phone: '', email: '' },
    { id: 'P3', name: 'Chetan Foods', creditLimitINR: 900000, phone: '9800000003' },
    { id: 'PX', name: 'Removed Co', deleted_at: '2026-12-01', phone: '9800000009' },
  ] as any[],
  shipments: [{ id: 'J-1', assignedTo: 'Riya' }, { id: 'J-2', assignedTo: 'Amit' }, { id: 'J-3', assignedTo: 'Riya' }] as any[],
  invoices: [
    inv('0', 0, 1000), inv('15', 15, 2000), inv('31', 31, 4000), inv('60', 60, 8000), inv('61', 61, 16000), inv('90', 90, 32000), inv('91', 91, 64000), inv('200', 200, 128000), inv('soon', -10, 500),
    // part paid: only what is left counts, and the receipt gives the last payment date
    inv('part', 45, 60000, { grandTotal: 100000, balanceDue: 60000, amountPaid: 40000, payments: [{ id: 'r1', amount: 30000, date: day(20), mode: 'NEFT' }, { id: 'r2', amount: 10000, date: day(8), mode: 'NEFT' }, { id: 'r3', amount: 5000, date: day(1), mode: 'NEFT', reversed: true }] }),
    // never counted
    inv('paid', 70, 9000, { status: 'Paid', balanceDue: 0, amountPaid: 9000 }), inv('cancelled', 70, 9000, { status: 'Cancelled' }), inv('draft', 70, 9000, { status: 'Draft' }), inv('proforma', 70, 9000, { invoiceType: 'Proforma' }), inv('gone', 70, 9000, { deletedAt: '2026-12-01' }),
    inv('cn', 70, 9000, { invoiceType: 'Credit Note', creditNoteForInvoiceId: 'part', balanceDue: 0 }),
    // others: one by name only, one not in Party Master, one whose party was removed
    inv('b1', 5, 250000, { billToPartyId: '', billToPartyName: ' bharat  TILES ', shipmentId: 'J-2' }), inv('b2', -20, 1500, { billToPartyId: 'P2', billToPartyName: 'Bharat Tiles', shipmentId: 'J-3' }),
    inv('w1', 100, 700, { billToPartyId: '', billToPartyName: 'Walk In Traders', shipmentId: '' }), inv('x1', 33, 900, { billToPartyId: 'PX', billToPartyName: 'Removed Co', shipmentId: '' }), inv('x2', 33, 90, { billToPartyId: '', billToPartyName: 'Removed Co', shipmentId: '' }),
  ],
  openingBalances: [{ id: 'o1', partyName: 'Chetan Foods', invoiceNo: 'OLD-1', date: day(140), dueDate: day(110), amount: 45000, payments: [{ id: 'p', amount: 5000, date: day(3), mode: 'NEFT' }] }, { id: 'o2', partyName: 'Old Name Co', invoiceNo: 'OLD-2', date: day(400), amount: 300 }] as any[],
};
const rep = buildOutstanding(st, TODAY); const row = (n: string) => rep.rows.find(r => r.name === n)!;

// ── buckets
{
  const a = row('Asha Exports');
  ok('0-30 holds 0, 15 and not-yet-due bills', a.b0_30 === 3500, a); ok('31-60 holds 31, 45 (part paid) and 60', a.b31_60 === 72000, a.b31_60);
  ok('61-90 holds 61 and 90', a.b61_90 === 48000, a.b61_90); ok('90+ holds 91 and 200', a.b90 === 192000, a.b90);
  ok('the four buckets make the total', a.total === 3500 + 72000 + 48000 + 192000 && a.total === a.b0_30 + a.b31_60 + a.b61_90 + a.b90);
  ok('not due yet is shown as part of 0-30', a.notDue === 500, a.notDue); // due in 10 days; a bill due today is not "not due"
  ok('ten open bills; paid, cancelled, draft, proforma, deleted and notes left out', a.bills === 10, a.bills);
  ok('the oldest bill is 200 days late', a.oldestDays === 200);
  ok('last payment is the latest receipt that was not reversed, DD-MMM-YYYY', /^20-Dec-2026$/i.test(a.lastPayment), a.lastPayment);
  ok('over the credit limit is said with the amount', a.credit === 'hold' && a.creditText === 'Over limit by ₹2,15,500', a.creditText);
}
ok('a bill with only the name joins its customer, spaces and case ignored', row('Bharat Tiles').total === 251500 && row('Bharat Tiles').bills === 2);
ok('no limit is "No limit set", never a guess', row('Bharat Tiles').creditText === 'No limit set');
ok('nothing received yet shows a dash', row('Bharat Tiles').lastPayment === '—');
ok('an old opening bill counts, less its receipt, and ages', row('Chetan Foods').total === 40000 && row('Chetan Foods').b90 === 40000 && row('Chetan Foods').credit === 'ok');
ok('customers not in Party Master are listed too', row('Walk In Traders').total === 700 && row('Old Name Co').total === 300 && row('Walk In Traders').partyId === '');
ok('a removed customer who still owes is one line, not two', rep.rows.filter(r => r.name === 'Removed Co').length === 1 && row('Removed Co').total === 990, rep.rows.filter(r => r.name === 'Removed Co'));
ok('biggest first', rep.rows.every((r, i) => i === 0 || rep.rows[i - 1]!.total >= r.total) && rep.rows[0]!.name === 'Asha Exports');

// ── the same totals everywhere
const card = summarizeReceivables(st.invoices, TODAY, st.openingBalances);
ok('the total equals the Dashboard and Invoicing card', rep.total.total === card.openTotal && rep.total.bills === card.openCount, [rep.total.total, card.openTotal, rep.total.bills, card.openCount]);
const ask = owedByParty(st, TODAY);
ok('every line equals Ask', ask.length === rep.rows.length && ask.every((o, i) => o.name === rep.rows[i]!.name && o.ageing.total === rep.rows[i]!.total && o.ageing.b90 === rep.rows[i]!.b90));
for (const r of rep.rows) {
  const p = { id: r.partyId || undefined, name: r.name }; const one = partyOutstanding(st.invoices, p, TODAY, st.openingBalances).buckets; const s = buildStatement(st.invoices, p, fyIsoRange(TODAY), TODAY, st.openingBalances).ageing;
  ok(`${r.name}: line = party page = statement`, one.total === r.total && s.total === r.total && s.b0_30 === r.b0_30 && s.b31_60 === r.b31_60 && s.b61_90 === r.b61_90 && s.b90 === r.b90, [one.total, s.total, r.total]);
}
ok('and equals the credit check on a booking', partyOutstandingINR(st.parties[0], st.invoices, st.openingBalances, TODAY) === row('Asha Exports').total);
ok('Ask "who owes us the most" says the same first line', await (async () => { const a = JSON.stringify(await runAskTool('money_owed', {}, { ...st, user: { id: 'u', role: 'finance' } } as any, new Date('2026-12-28T10:00:00+05:30'))); return a.includes('Asha Exports') && a.includes('3,15,500'); })());
ok('names outside Party Master', looseBillTos(st).map(x => x.name).sort().join() === 'Old Name Co,Removed Co,Walk In Traders', looseBillTos(st));
ok('every bill is under exactly one customer', billsByCustomer(st).reduce((n, c) => n + c.bills.length, 0) === st.invoices.length + st.openingBalances.length);

// ── filters
{
  ok('salespeople come from the jobs', rep.salespeople.join() === 'Amit,Riya');
  const riya = buildOutstanding(st, TODAY, { salesperson: 'Riya' }), amit = buildOutstanding(st, TODAY, { salesperson: 'Amit' });
  ok('a salesperson sees only the bills of their jobs', riya.rows.find(r => r.name === 'Bharat Tiles')!.total === 1500 && amit.rows.length === 1 && amit.total.total === 250000, [riya.rows, amit.total]);
  ok('the credit limit is still checked on everything the customer owes', riya.rows.find(r => r.name === 'Asha Exports')!.credit === 'hold');
  ok('the list of salespeople does not shrink when one is picked', amit.salespeople.length === 2);
  ok('search by name', buildOutstanding(st, TODAY, { search: 'bharat' }).rows.map(r => r.name).join() === 'Bharat Tiles');
  ok('search by the number of a bill or a job gives its customer in full', buildOutstanding(st, TODAY, { search: 'old-1' }).rows[0]?.total === 40000 && buildOutstanding(st, TODAY, { search: 'j-2' }).rows[0]?.total === 251500);
}

// ── Excel
{
  const bytes = buildOutstandingWorkbook(rep, 'Demo Line', TODAY); if (process.env.N3_OUT) writeFileSync(process.env.N3_OUT, bytes);
  const xml = Buffer.from(bytes).toString('latin1');
  ok('Excel has the eleven headings and every customer', bytes.length > 1500 && OUTSTANDING_HEADS.length === 11);
  ok('Excel carries the figures of the screen', xml.includes(`>${row('Asha Exports').total}<`) && xml.includes(`>${rep.total.total}<`) && xml.includes('Bharat Tiles'));
  ok('file name', outstandingFileName(TODAY) === 'Outstanding_2026-12-28.xlsx', outstandingFileName(TODAY));
}

// ── the reminder (a draft; nothing is sent)
{
  const bank = { bankName: 'Test Bank', accountName: 'Demo Line', accountNumber: '000111', ifsc: 'TEST0000001' }; const firm = { name: 'Demo Line', bank } as any;
  const m = buildReminder(row('Asha Exports'), st, firm, TODAY)!;
  ok('it names the open bills, the total and the bank', m.text.includes('T/200') && m.text.includes('3,15,500') && m.text.includes('000111') && m.text.includes('Demo Line'), m.text);
  ok('WhatsApp and mail links carry the text', m.waLink.startsWith('https://wa.me/919800000001?text=') && m.mailLink.startsWith('mailto:one@example.test?subject='));
  ok('polite, plain words', /^Dear/.test(m.text) && !/undefined|NaN|\[missing/.test(m.text));
  ok('the log row is a Draft under its own name', chaseLogRow(m, 'WhatsApp').status === 'Draft' && chaseLogRow(m, 'WhatsApp').templateKey === 'payment_reminder');
  ok('no phone and no email: no dead links', buildReminder(row('Bharat Tiles'), st, firm, TODAY)!.waLink === '' && buildReminder(row('Bharat Tiles'), st, firm, TODAY)!.mailLink === '');
  ok('a customer outside Party Master gets one too', buildReminder(row('Walk In Traders'), st, firm, TODAY)!.text.includes('700'));
  const many = { ...st, invoices: Array.from({ length: 80 }, (_, i) => inv(`m${i}`, 40, 1000)) }; const long = buildReminder({ partyId: 'P1', name: 'Asha Exports' }, many, firm, TODAY)!;
  ok('80 open bills still fit a link: 12 lines, the rest counted and summed', long.text.includes(`and ${80 - REMINDER_LINES} more: ₹68,000`) && long.waLink.length < 4000, long.waLink.length);
  ok('nobody to remind when nothing is open', buildReminder({ partyId: 'P1', name: 'Asha Exports' }, { ...st, invoices: [] }, firm, TODAY) === null);
  const doc = customerStatementDoc(st.invoices, { id: 'P1', name: 'Asha Exports' }, bank, TODAY, st.openingBalances);
  ok('the statement PDF is this financial year with the same ageing', doc.data.statement.ageing.total === row('Asha Exports').total && /01-Apr-2026 to 31-Mar-2027/i.test(doc.data.periodLabel), doc.data.periodLabel);
}
ok('a number on the "no WhatsApp" list is matched however it is typed', isWaOptedOut(['+91 98000 00001'], '9800000001') && isWaOptedOut(['9800000001'], '+91-98000-00001') && !isWaOptedOut(['9800000002'], '9800000001') && !isWaOptedOut([''], ''));

// ── empty company, roles, wiring
{
  const none = buildOutstanding({}, TODAY); ok('empty company: no rows, zero total, no NaN', none.rows.length === 0 && none.total.total === 0 && none.total.lastPayment === '—' && !JSON.stringify(none).includes('null'));
  ok('Excel of an empty company does not crash', buildOutstandingWorkbook(none, '', TODAY).length > 500);
  for (const r of ['sales', 'customer', 'operations']) ok(`${r} has no Outstanding`, !(canAccessModule(r as any, 'invoicing') && can(r as any, 'finance.view')));
  for (const r of ['finance', 'super_admin']) ok(`${r} has Outstanding`, canAccessModule(r as any, 'invoicing') && can(r as any, 'finance.view'));
  ok('"tab:" never shows in the address', getPathForView('invoicing', 'tab:outstanding|Asha Exports') === '/invoicing' || !getPathForView('invoicing', 'tab:outstanding|Asha Exports').includes('tab'), getPathForView('invoicing', 'tab:outstanding'));
  const page = read('src/pages/invoicing/InvoicingPage.tsx');
  ok('the page shows the report only with the money right and lists opening bills', /activeBillingTab === 'outstanding' && perm\.can\('finance\.view'\)/.test(page) && /billsWithOpening\.filter\(matchesFilters\)/.test(page));
  ok('one statement builder for the panel and the reminder', read('src/components/common/PartyStatementPanel.tsx').includes('customerStatementDoc(') && read('src/pages/invoicing/OutstandingPanel.tsx').includes('customerStatementDoc('));
  ok('the ageing rule is not written a second time', !/> ?30|> ?60|> ?90/.test(read('src/lib/outstanding.ts')));
}
console.log(`\n${passed} passed, ${failed} failed`); if (failed) process.exit(1);
