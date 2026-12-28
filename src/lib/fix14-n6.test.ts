/** Fix 14 N6: Today. Counts equal the pages' own functions; India day edges; roles; an empty company. npx tsx src/lib/fix14-n6.test.ts */
import { buildCutoffBoard, jobsDueTodayTomorrow } from './cutoffBoard'; import { buildActiveFleetContainers } from './containerFleet'; import { buildFreeTime, nearFreeTimeEnd } from './freeTime';
import { getFleetShipments } from './jobPnl'; import { summarizeReceivables } from './invoiceOverdue'; import { ddBoxesToBill } from './ddInvoice'; import { computeMyTasks, tasksForUser } from './myTasks';
import { buildToday, jobsMissingDocuments, quotesEndingSoon, sailingThisWeek, todayCardsFor, type TodayState } from './todayView'; import { setTestNow } from '../utils/systemClock'; import { docCompleteness } from './dashboardView'; import { istDayOf } from './time';
let pass = 0, fail = 0; const ok = (n: string, c: boolean, x?: unknown) => { if (c) pass++; else { fail++; console.error('FAIL', n, x === undefined ? '' : JSON.stringify(x)); } };
const NOW = new Date('2026-12-28T06:00:00Z'); setTestNow(NOW); // 11:30 AM in India
const job = (id: string, o: any = {}) => ({ id, referenceNo: id, jobType: 'Export', status: 'booked', shipperId: 'P1', shipperName: 'Asha Exports', vesselName: 'MV TEST', voyageNumber: '01E', polCode: 'INNSA', podCode: 'AEJEA', etd: '30-Dec-2026', eta: '05-Jan-2027', containers: [], events: [], ...o });
const sailing = (id: string, v: string, etd: string, o: any = {}) => ({ id, vesselName: v, voyageNo: '01E', carrierName: 'Maersk', polCode: 'INNSA', podCode: 'AEJEA', etd, status: 'OPEN', hblIds: [], ...o });
const shipments: any[] = [
  job('MT-1', { siCutoff: '' }), job('MT-2', { deleted_at: '2026-12-01' }), job('MT-3', { status: 'cancelled' }), job('MT-4', { vesselName: 'MV LATER', etd: '20-Jan-2027' }),
  job('MT-5', { jobType: 'Import', actualArrival: '01-Dec-2026', vesselName: 'MV IN', carrierName: 'Maersk', carrierScac: 'MAEU', status: 'discharged', consigneeName: 'Bina Imports', consigneeId: 'P2', hblNo: 'H5', mblNo: 'M5', cargoDescription: 'Tiles', hsCode: '6907', containers: [{ id: 'c5', containerNumber: 'MSKU1234565', equipmentType: '40HC' }] }),
];
const sailings: any[] = [sailing('S1', 'MV TEST', '30-Dec-2026', { docCutoff: '28-Dec-2026 18:00', vgmCutoff: '29-Dec-2026 23:59', cyCutoff: '30-Dec-2026 00:01' }), sailing('S2', 'MV LATER', '20-Jan-2027'), sailing('S3', 'MV EMPTY', '03-Jan-2027', { docCutoff: '01-Jan-2027 12:00' }), sailing('S4', 'MV EIGHT', '04-Jan-2027', { docCutoff: '02-Jan-2027 12:00' })];
const inv = (id: string, due: string, bal: number, o: any = {}) => ({ id, invoiceNumber: id, invoiceType: 'Tax Invoice', status: 'Issued', billToPartyName: 'Asha Exports', billToPartyId: 'P1', shipmentId: 'MT-1', dueDate: due, balanceDue: bal, grandTotal: bal, ...o });
const invoices: any[] = [inv('I1', '27-Dec-2026', 1000), inv('I2', '28-Dec-2026', 2000), inv('I3', '01-Oct-2026', 3000), inv('I4', '01-Oct-2026', 9000, { deleted_at: 'x' }), inv('I5', '01-Oct-2026', 9000, { status: 'Draft' })];
const tariffs: any[] = [{ id: 'T1', line: 'MAEU', port: 'AEJEA', size: '40', direction: 'Import Demurrage', freeDays: 5, currency: 'INR', slabs: [{ fromDay: 1, toDay: null, ratePerDay: 1000 }] }];
const board = buildCutoffBoard({ shipments, sailings } as any, NOW);
const fleet = buildActiveFleetContainers(getFleetShipments(shipments, []), [] as any, tariffs, [], [], sailings); const freeTime = buildFreeTime(fleet, shipments, tariffs, { sailings });
const quotes: any[] = [{ id: 'Q1', quoteNumber: 'Q1', customerName: 'A', validTill: '2026-12-28', stage: 'Sent to Customer', salesPerson: 'Desk' }, { id: 'Q2', quoteNumber: 'Q2', customerName: 'B', validTill: '2027-01-03', stage: 'Negotiating', salesPerson: 'Test sal' }, { id: 'Q3', validTill: '2027-01-04', stage: 'Negotiating' }, { id: 'Q4', validTill: '2026-12-27', stage: 'Negotiating' }, { id: 'Q5', validTill: '2026-12-29', stage: 'Won' }, { id: 'Q6', validTill: '2026-12-29', stage: 'Sent to Customer', deletedAt: 'x' }];
const st: TodayState = { shipments, hbls: [], invoices, openingBalances: [], salesQuotations: quotes, board, freeTime };
const owner = { role: 'super_admin', name: 'Test owner' }; const cards = buildToday(st, owner, NOW); const card = (k: string) => cards.find(c => c.key === k)!;

// 1. counts equal their sources
ok('cut-offs = the board', card('cutoffs').count === jobsDueTodayTomorrow(board, NOW).length && card('cutoffs').count === 1, card('cutoffs'));
ok('it names what is missing', /VGM/.test(card('cutoffs').lines[0]!.detail), card('cutoffs').lines);
ok('a cut-off at 00:01 the day after tomorrow is not in the list', !jobsDueTodayTomorrow(board, NOW)[0]!.items.some(i => i.key === 'gate'), jobsDueTodayTomorrow(board, NOW)[0]!.items.map(i => i.key));
ok('sailing = today and the next six days', sailingThisWeek(board, NOW).map(v => v.vesselName).join() === 'MV TEST,MV EMPTY' && card('sailing').count === 2, sailingThisWeek(board, NOW).map(v => v.vesselName));
ok('jobs on the vessel', /1 job\b/.test(card('sailing').lines[0]!.detail) && /0 jobs/.test(card('sailing').lines[1]!.detail), card('sailing').lines);
ok('documents = active jobs only (no deleted, cancelled or complete one)', jobsMissingDocuments(st).map(x => x.job.id).join() === 'MT-1,MT-4', jobsMissingDocuments(st).map(x => [x.job.id, x.missing]));
ok('documents opens exactly those jobs', card('documents').all.param === 'filter:ids:MT-1,MT-4');
ok('docCompleteness count and missing agree', docCompleteness(shipments[0], { hbls: [], invoices }).count + docCompleteness(shipments[0], { hbls: [], invoices }).missing.length === 5);
const r = summarizeReceivables(invoices, istDayOf(NOW), []);
ok('overdue = the receivables rule (due today is not overdue)', card('overdue').count === r.overdueCount && r.overdueCount === 2 && card('overdue').note === '₹4,000 overdue', card('overdue'));
ok('oldest bill first', card('overdue').lines[0]!.param === 'I3');
ok('free time = the Free time tab', card('free_time').count === nearFreeTimeEnd(freeTime).length && card('free_time').count === 1 && card('free_time').lines[0]!.param === 'open:MT-5|MSKU1234565', card('free_time'));
ok('quotes ending this week, own first', quotesEndingSoon(quotes, NOW, 'Test sal').map(q => q.id).join() === 'Q2,Q1' && card('quotes').count === 2, quotesEndingSoon(quotes, NOW).map(q => q.id));

// 2. India day edges: 11:59 PM and 12:01 AM (18:29Z / 18:31Z)
const late = new Date('2026-12-28T18:29:00Z'), next = new Date('2026-12-28T18:31:00Z'); const at = (d: Date) => { setTestNow(d); const b = buildCutoffBoard({ shipments, sailings } as any, d); const c = buildToday({ ...st, board: b }, owner, d); setTestNow(NOW); return (k: string) => c.find(x => x.key === k)!; };
ok('11:59 PM: a bill due today is still not overdue; one minute past midnight it is', at(late)('overdue').count === 2 && at(next)('overdue').count === 3, [at(late)('overdue').count, at(next)('overdue').count]);
ok('the vessel of 04-Jan joins the week at midnight', at(late)('sailing').count === 2 && at(next)('sailing').count === 3, [at(late)('sailing').count, at(next)('sailing').count]);
ok('a cut-off that passed today stays, marked passed', at(late)('cutoffs').lines[0]!.tag === 'Cut-off passed', at(late)('cutoffs').lines);
ok('the 30-Dec 00:01 gate-in counts after midnight', jobsDueTodayTomorrow(buildCutoffBoard({ shipments, sailings } as any, next), next)[0]!.items.some(i => i.cutoffAt === new Date('2026-12-29T18:31:00Z').getTime()));

// 3. roles
const keys = (role: string) => todayCardsFor({ role }).join();
ok('Super Admin sees all', keys('super_admin') === 'cutoffs,sailing,documents,overdue,free_time,quotes', keys('super_admin'));
ok('Operations: job work, no money', keys('operations') === 'cutoffs,sailing,documents,free_time', keys('operations'));
ok('Finance: overdue bills and D&D, no job work', keys('finance').includes('overdue') && !/cutoffs|documents|quotes/.test(keys('finance')), keys('finance'));
ok('Sales: sailings and quotes only', keys('sales') === 'sailing,quotes', keys('sales'));
{ const c = buildToday(st, { role: 'sales', name: 'x' }, NOW).find(x => x.key === 'sailing')!; ok('Sales opens the jobs of the vessel, not the Sailing Hub', c.lines[0]!.view === 'shipments' && c.lines[0]!.param === 'filter:ids:MT-1' && c.lines[1]!.view === '', c.lines); }
ok('Customer and unknown logins get nothing', keys('customer') === '' && todayCardsFor({}).length === 0 && keys('custom_nothere') === '');

// 4. My tasks counts equal the pages, and only what the login can open
const tasks = computeMyTasks({ shipments, invoices, hbls: [{ id: 'H1', status: 'Draft', deletedAt: 'x' }, { id: 'H2', status: 'Draft' }] as any, shippingInstructions: [], deliveryOrders: [], vgmDeclarations: [], egmFilings: [], fleet, ddTariffs: tariffs, sailings, openingBalances: [], now: NOW });
const n = (k: string) => tasks.find(t => t.key === k)!.count;
ok('overdue task = the Today card', n('pay') === card('overdue').count); ok('D&D to bill = Container Control', n('dd') === ddBoxesToBill(fleet as any[], shipments, tariffs, invoices, { sailings }).length && n('dd') === 1, n('dd')); ok('a deleted BL is no task', n('bl') === 1);
const seen = (role: string) => tasksForUser(tasks, { role }).map(t => t.key); ok('Operations never sees money tasks', !seen('operations').some(k => k === 'pay' || k === 'invoice'), seen('operations')); ok('Finance sees them', seen('finance').includes('pay') && !seen('finance').includes('vgm'), seen('finance'));

// 5. empty company, holes in data
const none = buildToday({ shipments: [], hbls: [], invoices: [], board: [], freeTime: [] }, owner, NOW); ok('empty company: zeros and a plain sentence', none.length === 6 && none.every(c => c.count === 0 && c.lines.length === 0 && c.empty.length > 5));
const odd = buildToday({ shipments: [{ id: 'X', status: 'booked' }], hbls: [null as any].filter(Boolean), invoices: [{ id: 'Y', status: 'Issued', balanceDue: 5, dueDate: '01-Dec-2026', invoiceType: 'Tax Invoice' }], salesQuotations: [{ id: 'Z', validTill: 'soon', stage: 'Sent to Customer' }], board: [], freeTime: [] }, owner, NOW);
ok('half-filled records show dashes, never undefined', !/undefined|NaN|Invalid|null/.test(JSON.stringify(odd)), odd);
setTestNow(null); console.log(`fix14-n6: ${pass} passed, ${fail} failed`); if (fail) process.exit(1);
