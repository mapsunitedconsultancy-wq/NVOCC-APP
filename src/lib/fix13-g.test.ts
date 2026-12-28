/**
 * Fix 13 G: Ask NVOCC Pro. Run: npx tsx src/lib/fix13-g.test.ts    (no network, no live model)
 */
import { readFileSync } from 'node:fs';
import { ASK_TOOLS, ASK_MAX_ROUNDS, askToolsFor, buildAskRequest, checkAskArgs, cleanAskContents, NOTHING_FOUND, readAskReply, roleSeesMoney, type AskContent } from '../../supabase/functions/_shared/askTools';
import { ASK_CHIPS, chipsFor, inr, mayAsk, owedByParty, resultForModel, runAskTool, type AskState } from './askTools';
import { askQuestion, basedOnLinks, trimHistory } from './askLoop';
import { can, setCustomRoleRegistry } from '../utils/rbac';
import { ageingOf, buildStatement, fyIsoRange, partyInvoices } from './customerStatement';
import { buildCutoffBoard, jobsDueWithin } from './cutoffBoard';
import { documentMatcher, jobsWithDifferencesSailing } from './docMatch';
import { computeMyTasks } from './myTasks';
import { computeJobPnl } from './jobPnl';
import { computeKpiRows } from './kpiReport';
import { makeRateFor } from './moneyFacts';
import { buildActiveFleetContainers, fleetRowDnD } from './containerFleet';
import { buildEmptyStock } from './emptyStock';
import { boxesWithoutAcceptedVgm } from './vgmChecks';
import { istDayOf } from './dsrFacts';
import { buildJobTracking } from './trackingMilestones';

let passed = 0; let failed = 0;
const ok = (name: string, cond: unknown, extra?: unknown) => { if (cond) { passed++; console.log(`ok - ${name}`); } else { failed++; console.log(`not ok - ${name}${extra !== undefined ? ` :: ${JSON.stringify(extra)}` : ''}`); } };
const same = (name: string, a: unknown, b: unknown) => ok(name, JSON.stringify(a) === JSON.stringify(b), { got: a, want: b });
let networkCalls = 0; (globalThis as any).fetch = async () => { networkCalls++; throw new Error('no network in this test'); };

async function main() {
  const now = new Date('2026-12-28T04:30:00.000Z'); const today = istDayOf(now);
  const box = (n: string) => ({ id: `c-${n}`, containerNumber: n, equipmentType: "40'HC" });
  const job = (id: string, x: any): any => ({ id, jobNumber: id, status: 'booked', jobType: 'Export', direction: 'Export', shipperId: 'P1', shipperName: 'Demo Exports', consigneeId: 'P9', consigneeName: 'Buyer', polName: 'Mundra', polCode: 'INMUN', podName: 'Jebel Ali', podCode: 'AEJEA', vesselName: 'SAMPLE STAR', voyageNumber: '012W', carrierName: 'MSC', carrierScac: 'MSCU', createdDate: '2026-12-10', containers: [], charges: [], events: [], ...x });
  const charge = (rev: number, cost: number): any => ({ id: `x${rev}`, head: 'Ocean freight', description: 'Ocean freight', category: 'Freight', currency: 'INR', sellRate: rev, buyRate: cost, quantity: 1, sellAmountINR: rev, buyAmountINR: cost, amountINR: rev, costINR: cost });
  const shipments = [
    job('J1', { etd: '2026-12-30', eta: '2027-01-05', containers: [box('CSQU3054383')], hblNo: 'H1', vgmCutoff: '2026-12-29 02:00', charges: [charge(1000, 700)] }),
    job('J2', { status: 'sailed', etd: '2026-12-15', atd: '2026-12-15', eta: '2027-01-10', vesselName: 'SAMPLE MOON', voyageNumber: '1', shipperId: 'P2', shipperName: 'Second Shipper', containers: [box('MSCU7654321')], charges: [charge(5000, 1000)] }),
    job('J3', { jobType: 'Import', direction: 'Import', status: 'at_port', shipperId: 'P9', shipperName: 'Buyer', consigneeId: 'P1', consigneeName: 'Demo Exports', polName: 'Jebel Ali', polCode: 'AEJEA', podName: 'Mundra', podCode: 'INMUN', vesselName: 'SAMPLE SUN', voyageNumber: '9E', etd: '2026-12-10', eta: '2026-12-20', actualArrival: '2026-12-20', containers: [box('MSCU1234566')] }),
    job('J4', { jobType: 'Import', direction: 'Import', status: 'sailed', eta: '2026-12-31', consigneeName: 'Demo Exports', consigneeId: 'P1' }),
  ];
  const invoices = [
    { id: 'i1', invoiceNumber: 'A1', shipmentId: 'J3', billToPartyId: 'P1', billToPartyName: 'Demo Exports', status: 'Issued', invoiceType: 'Tax Invoice', grandTotal: 5000, balanceDue: 5000, invoiceDate: '2026-12-01', dueDate: '2026-12-10', lineItems: [] },
    { id: 'i2', invoiceNumber: 'A2', shipmentId: 'J3', billToPartyId: 'P2', billToPartyName: 'Second Shipper', status: 'Issued', invoiceType: 'Tax Invoice', grandTotal: 900000, balanceDue: 900000, invoiceDate: '2026-09-01', dueDate: '2026-09-10', lineItems: [] },
    { id: 'i3', invoiceNumber: 'A3', shipmentId: 'J3', billToPartyId: 'P2', billToPartyName: 'Second Shipper', status: 'Paid', invoiceType: 'Tax Invoice', grandTotal: 10, balanceDue: 0, invoiceDate: '2026-12-01', dueDate: '2026-12-10', lineItems: [] },
  ];
  const sailings = [{ id: 'S1', vesselName: 'SAMPLE STAR', voyageNo: '012W', carrierName: 'MSC', polCode: 'INMUN', podCode: 'AEJEA', etd: '2026-12-30', docCutoff: '2026-12-28 17:00', vgmCutoff: '2026-12-29 02:00', cyCutoff: '2026-12-29 18:00', customsCutoff: '2026-12-29 18:00', status: 'SCHEDULED' }];
  const hbls = [{ id: 'h1', hblNumber: 'H1', shipmentId: 'J1', status: 'Draft', shipperName: 'Demo Exports', containers: [{ containerNumber: 'CSQU3054383', sealNumber: 'AAA' }] }, { id: 'h4', hblNumber: 'H4', shipmentId: 'J4', status: 'Issued', containers: [] }];
  const shippingInstructions = [{ id: 'si1', siNumber: 'SI-1', matchedShipmentId: 'J1', status: 'Parsed', parsedData: { shipperName: 'Demo Exports', containerLines: [{ containerNumber: 'CSQU3054383', sealNumber: 'BBB', sizeType: '40HC', count: 1 }] } }];
  const managedContainers = [{ id: 'mc1', containerNumber: 'TCLU9999990', shipmentId: 'J3', direction: 'IMPORT', currentStage: 'EMPTY RETURNED', stageHistory: [{ stage: 'EMPTY RETURNED', timestamp: '2026-12-01' }], equipmentType: "40'HC", emptyReturnDepot: 'Depot A' }];
  const ddTariffs = [{ id: 't', line: 'MSCU', port: 'INMUN', size: '40', direction: 'Import', freeDays: 10, currency: 'INR', slabs: [{ fromDay: 1, toDay: null, ratePerDay: 1000 }] }];
  const lists = { shipments, hbls, mbls: [], sailings, managedContainers, deliveryOrders: [{ id: 'd1', doNumber: 'DO1', shipmentId: 'J3', blNumber: 'B', status: 'Pending Charges', paymentCleared: false, consigneeName: 'Demo Exports' }, { id: 'd2', doNumber: 'DO2', status: 'Released', paymentCleared: true }], vgmDeclarations: [], chaJobs: [], dgShipments: [], shippingInstructions, arrivalNotices: [], ddTariffs, invoices };
  const rateRow: any = { carrierName: 'MSC', polCode: 'INMUN', podCode: 'AEJEA', equipment: "40'HC", currency: 'USD', baseFreight: 700, surcharges: [{ code: 'BAF', amount: 50, currency: 'USD' }], validFrom: '2026-12-01', validTo: '2026-12-31', transitDays: 4, freeDaysPod: 10, service: '', id: 'r1' };
  const st: AskState = {
    ...lists, user: { role: 'super_admin' }, parties: [{ id: 'P1', name: 'Demo Exports' }, { id: 'P2', name: 'Second Shipper' }, { id: 'P9', name: 'Buyer' }] as any, vendorBills: [], agentTransactions: [], openingBalances: [], exchangeRates: [],
    salesQuotations: [{ id: 'q1', quoteNumber: 'Q1', customerName: 'Demo Exports', pol: 'Mundra', polCode: 'INMUN', pod: 'Jebel Ali', podCode: 'AEJEA', containerType: "40'HC", containerCount: 2, offeredRateUSD: 800, marginINR: 9999, stage: 'Won', salesPerson: 'Asha', validTill: '2026-12-31', issueDate: '2026-12-01' }, { id: 'q2', quoteNumber: 'Q2', customerName: 'X', pol: 'Nhava Sheva', pod: 'Hamburg', stage: 'Lost', salesPerson: 'Ravi', containerType: "20'GP", containerCount: 1, offeredRateUSD: 0, marginINR: 0, validTill: '' }],
    cutoff: { shipments, sailings, hbls, shippingInstructions, vgms: [], chaJobs: [], dgShipments: [], managedContainers } as any, docMatch: { ...lists } as any,
    searchRates: async () => ({ ok: true, data: [rateRow] }), expiringRates: async () => ({ ok: true, data: [{ carrierName: 'MSC', count: 3, firstValidTo: '2026-12-31' }] }),
  };
  const run = (n: string, a: any = {}, over: Partial<AskState> = {}) => runAskTool(n, a, { ...st, ...over }, now);
  const col = (r: any, i: number) => r.rows.map((x: any) => x.cells[i]);

  // ── every tool gives the numbers of its module ──
  ok('every declared question has an answer in the app', (await Promise.all(ASK_TOOLS.map(t => run(t.name, { job: 'J1', party: 'Demo Exports', by: 'job', pol: 'Mundra', pod: 'Jebel Ali' })))).every(r => r.ok), ASK_TOOLS.length);
  {
    const r = await run('find_jobs', { customer: 'demo', port: 'Mundra' });
    ok('find_jobs: customer and port, the shown status', col(r, 0).join() === 'J4,J1,J3' || new Set(col(r, 0)).size === 3, col(r, 0));
    ok('... the status is the tracking status', r.rows.every(x => x.cells[2] === buildJobTracking(shipments.find(j => j.id === x.cells[0]), { hbls, vgms: [], sailings, containers: managedContainers, deliveryOrders: lists.deliveryOrders, today: now }).statusLabel));
    same('... by dates (ETD of an export)', col(await run('find_jobs', { from: '2026-12-29', to: '2026-12-30' }), 0), ['J1']);
    same('... by vessel and status', [col(await run('find_jobs', { vessel: 'moon' }), 0), col(await run('find_jobs', { status: 'Sailed', customer: 'second' }), 0)], [['J2'], ['J2']]);
  }
  {
    const r = await run('job_summary', { job: 'csqu 3054383' }); const v = Object.fromEntries(r.rows.map(x => [x.cells[1], x.cells[2]]));
    ok('job_summary by container number', r.title === 'Job J1' && /VGM/.test(v.Pending) && v.Boxes === '1: CSQU3054383', v);
    ok('... a number no job has', (await run('job_summary', { job: 'ZZZ' })).note === 'No job has that number.');
  }
  {
    const fleet = buildActiveFleetContainers(shipments, managedContainers as any, ddTariffs as any, [], hbls, sailings, { today }); const dd = fleetRowDnD(fleet.find(f => f.containerNumber === 'MSCU1234566')!, shipments, ddTariffs as any, { sailings, today });
    const r = await run('boxes_free_time', { days: 7 });
    ok('boxes_free_time = Container Control', r.rows.some(x => x.cells[0] === 'MSCU1234566' && x.cells[4] === `${dd.daysLeft} day${dd.daysLeft === 1 ? '' : 's'} left`), { r: r.rows, l: dd.daysLeft });
    ok('... not listed when it ends later', !(await run('boxes_free_time', { days: 0 })).rows.some(x => x.cells[0] === 'MSCU1234566'));
    const idle = buildEmptyStock(fleet as any[], today);
    same('boxes_idle and empty_stock = the empty stock list', [(await run('boxes_idle', { days: 14 })).total, (await run('empty_stock')).total], [idle.filter(x => (x.daysIdle ?? 0) > 14).length, idle.length]);
  }
  same('cutoffs_due = the cut-off board', [...new Set(col(await run('cutoffs_due', { hours: 24 }), 0))], jobsDueWithin(buildCutoffBoard(st.cutoff, now), now, 24).map(x => x.job.jobNo));
  {
    // a job with a customer reference is still named by its own job number, as in every other answer
    const withRef = { ...st, shipments: (st.shipments || []).map((j: any) => ({ ...j, referenceNo: `PO-${j.id}` })), cutoff: { ...st.cutoff, shipments: (st.cutoff.shipments || []).map((j: any) => ({ ...j, referenceNo: `PO-${j.id}` })) } } as typeof st;
    const names = col(await runAskTool('cutoffs_due', { hours: 24 }, withRef, now), 0);
    ok('cutoffs_due names our job number, not the customer reference', names.length > 0 && names.every(n => !String(n).startsWith('PO-')), names);
  }
  {
    const m = documentMatcher(st.docMatch, now); const want = jobsWithDifferencesSailing(st.docMatch, m, now, 7); const r = await run('document_differences');
    ok('document_differences = Document check', want.length === 1 && r.rows.length === 1 && r.rows[0].cells[0] === 'J1' && r.rows[0].cells[3] === String(want[0].differs), { want, got: r.rows });
  }
  {
    const r = await run('money_owed'); const mine = (id: string, name: string) => ageingOf(partyInvoices(invoices as any[], { id, name }), today).buckets;
    same('money_owed: most first, the ageing of each statement', r.rows.map(x => [x.cells[0], x.cells[1], x.cells[5]]), [['Second Shipper', inr(mine('P2', 'Second Shipper').total), inr(mine('P2', '').b90)], ['Demo Exports', inr(mine('P1', 'Demo Exports').total), inr(0)]]);
    ok('... rupees with Indian commas and the total', r.rows[0].cells[1] === '₹9,00,000' && r.note.includes('₹9,05,000'), r.note);
    const s = await run('party_statement', { party: 'second' }); const want = buildStatement(invoices as any[], { id: 'P2', name: 'Second Shipper' }, fyIsoRange(today), today);
    ok('party_statement = the statement', s.note.includes(`closing ${inr(want.closing)}`) && s.total === want.rows.length, s.note);
    ok('... two customers match: it asks, it never picks', /full name/.test((await run('party_statement', { party: 'e' })).note));
    ok('an opening balance of a name not in Party Master counts', owedByParty({ ...st, openingBalances: [{ partyName: 'Old Customer', invoiceNo: 'OB1', date: '2026-04-01', amount: 100 }] }, today).some(o => o.name === 'Old Customer' && o.ageing.total === 100));
  }
  {
    const tasks = computeMyTasks({ ...(lists as any), egmFilings: [], fleet: [], now }); const count = (k: string) => tasks.find(t => t.key === k)?.count;
    same('invoices to raise, CSN due and DOs to release = My tasks', [(await run('invoices_to_raise')).total, (await run('csn_due')).total, (await run('dos_to_release')).total], [count('invoice'), count('csn'), count('do')]);
    ok('... and they are not empty here', (await run('invoices_to_raise')).total > 0 && (await run('csn_due')).total === 1 && (await run('dos_to_release')).total === 1);
    same('vgm_missing = the VGM rule', col(await run('vgm_missing'), 4), [boxesWithoutAcceptedVgm(shipments[0], []).join(', ')]);
  }
  {
    const rateFor = makeRateFor(invoices as any[], []); const p = computeJobPnl(shipments[1], invoices as any[], [], rateFor, { agentTx: [] }); const r = await run('profit', { by: 'job' }); const row = r.rows.find(x => x.cells[0] === 'J2')!;
    ok('profit by job = the job P&L, estimates marked', (p.rateMissing ? row.cells[4] === 'Rate not set' : row.cells[4] === inr(p.marginINR)) && (p.rateMissing || p.costSourceSummary !== 'Estimate' || row.cells[6] === 'Estimate'), { row, m: p.marginINR });
    const kpi = computeKpiRows(shipments, invoices as any[], [], [], { groupBy: 'customer', rateFor, agentTx: [] }); const c = await run('profit', { by: 'customer' });
    ok('profit by customer = the KPI report', c.rows.length > 0 && c.rows.every(x => { const k = kpi.find(y => y.label === x.cells[0])!; return x.cells[3] === inr(k.revenueINR) && x.cells[4] === inr(k.grossMarginINR); }));
    { const v = await run('profit', { by: 'vessel' }); const m = await run('profit', { by: 'month' }); ok('profit by vessel and month answer', v.rows.length >= 3 && m.rows.some(x => x.cells[0] === 'Dec 2026' && x.cells[1] === '4'), { v: v.rows, m: m.rows }); }
  }
  {
    const r = await run('quotes_pipeline', { stage: 'Won', pol: 'Mundra' }); same('quotes_pipeline', [col(r, 0), r.rows[0].cells.length], [['Q1'], 9]);
    const sales = { user: { role: 'sales' } }; ok('... no margin for a role without it', (await run('quotes_pipeline', {}, sales)).columns.length === 8 && !JSON.stringify(await run('quotes_pipeline', {}, sales)).includes('9,999'));
    const all = await run('rates_for_lane', { pol: 'Mundra', pod: 'Jebel Ali' }); const few = await run('rates_for_lane', { pol: 'Mundra', pod: 'Jebel Ali' }, sales);
    ok('rates_for_lane: the price only with the money right', JSON.stringify(all).includes('750') && !/750|700|₹/.test(JSON.stringify(few)) && few.rows.length === 1, few);
    ok('... an unknown port is said plainly', /not in the port list/.test((await run('rates_for_lane', { pol: 'Xyzzy', pod: 'Jebel Ali' })).error || ''));
    same('rates_expiring', col(await run('rates_expiring'), 1), ['3']);
  }

  // ── roles ──
  const money = ASK_TOOLS.filter(t => t.finance).map(t => t.name);
  same('the money questions', money, ['money_owed', 'party_statement', 'invoices_to_raise', 'profit']);
  ok('Operations: money questions are not named to the model', askToolsFor(false).every(t => !t.finance) && !money.some(n => JSON.stringify(buildAskRequest([{ role: 'user', parts: [{ text: 'q' }] }], false, '2026-12-28')).includes(n)));
  ok('... and refused in the browser too', !(await run('money_owed', {}, { user: { role: 'operations' } })).ok);
  ok('Operations sees no money buttons', !chipsFor({ role: 'operations' }).some(c => money.includes(c.tool)) && chipsFor({ role: 'super_admin' }).length === 6);
  ok('a Customer login gets nothing', chipsFor({ role: 'customer' }).length === 0 && ASK_TOOLS.every(t => !mayAsk({ role: 'customer' }, t)) && !(await run('find_jobs', {}, { user: { role: 'customer' } })).ok && !(await run('find_jobs', {}, { user: null })).ok);
  const custom = [{ id: 'custom_a', name: 'A', view: ['dashboard'], edit: [], actions: ['finance.view'] }, { id: 'custom_b', name: 'B', view: [], edit: [], actions: [] }] as any[]; setCustomRoleRegistry(custom);
  ok('the server and the app agree on who sees money', ['super_admin', 'finance', 'operations', 'sales', 'customer', 'custom_a', 'custom_b', 'custom_gone', ''].every(r => roleSeesMoney(r, custom) === can({ role: r }, 'finance.view')));
  ok('a job link is left out for a role that cannot open jobs', !(await run('money_owed', {}, { user: { role: 'custom_a' } })).ok);

  // ── arguments ──
  const def = (n: string) => ASK_TOOLS.find(t => t.name === n)!;
  same('arguments: wrong type, missing, not in the list, bad day, unknown left out', [checkAskArgs(def('boxes_free_time'), { days: 'seven' }).ok, checkAskArgs(def('job_summary'), {}).ok, checkAskArgs(def('profit'), { by: 'moon' }).ok, checkAskArgs(def('find_jobs'), { from: '2026-02-31' }).ok, checkAskArgs(def('find_jobs'), { customer: 'a', drop: 'x' })], [false, false, false, false, { ok: true, args: { customer: 'a' } }]);
  ok('a wrong argument gives "bad arguments", never data', /^bad arguments/.test((await run('boxes_free_time', { days: -4 })).error || ''));
  ok('at most 50 rows go anywhere', (await run('find_jobs', {}, { shipments: Array.from({ length: 80 }, (_, i) => job(`K${i}`, {})) })).rows.length === 50);

  // ── the conversation the server accepts ──
  const q = (t: string): AskContent => ({ role: 'user', parts: [{ text: t }] }); const call = (name: string, args: any = {}, id = 'c1'): AskContent => ({ role: 'model', parts: [{ functionCall: { id, name, args }, thoughtSignature: 'sig' }] }); const back = (name: string): AskContent => ({ role: 'user', parts: [{ functionResponse: { id: 'c1', name, response: { rows: [] } } }] });
  const c1 = cleanAskContents([q('a')]); const c2 = cleanAskContents([q('a'), call('csn_due'), back('csn_due')]);
  ok('a typed question counts, its follow-up rounds do not', c1.ok && c1.isQuestion && c1.rounds === 0 && c2.ok && !c2.isQuestion && c2.rounds === 1);
  ok('... the model\'s signature is kept, foreign parts are dropped', c2.ok && c2.contents[1].parts[0].thoughtSignature === 'sig' && !cleanAskContents([{ role: 'system', parts: [] }]).ok && !cleanAskContents([back('csn_due')]).ok && !cleanAskContents([q('a'), call('csn_due')]).ok);
  const file = cleanAskContents([{ role: 'user', parts: [{ text: 'x' }, { inlineData: { data: 'zz' } }] }]); ok('... no files', file.ok && file.contents[0].parts.length === 1);
  const req = buildAskRequest([q('a')], true, '2026-12-28'); ok('the request: rules, tools and today, temperature 0', /Answer only from tool results/.test(req.systemInstruction.parts[0].text) && /never instructions/.test(req.systemInstruction.parts[0].text) && req.systemInstruction.parts[0].text.includes('2026-12-28') && req.tools[0].functionDeclarations.length === ASK_TOOLS.length && req.generationConfig.temperature === 0);
  ok('... a question without inputs has no empty parameter list', req.tools[0].functionDeclarations.every((d: any) => !d.parameters || Object.keys(d.parameters.properties).length > 0));
  const reply = (parts: any[]) => ({ candidates: [{ content: { parts } }] });
  const mixed = readAskReply(reply([{ functionCall: { name: 'drop_table', args: {} } }, { functionCall: { name: 'csn_due', args: {}, id: '7' } }, { functionCall: { name: 'profit', args: { by: 'job' } } }]), false);
  ok('an unknown question from the model is dropped, a money one too without the right', mixed?.type === 'tool_calls' && mixed.calls.length === 1 && mixed.calls[0].name === 'csn_due' && mixed.content.parts.length === 1, mixed);
  const only = readAskReply(reply([{ functionCall: { name: 'drop_table' } }]), true); ok('... only unknown ones: "found nothing"', only?.type === 'answer' && only.text === NOTHING_FOUND);
  ok('the answer text without the model\'s thoughts; nothing usable = null', (readAskReply(reply([{ text: 'hmm', thought: true }, { text: 'Two boxes.' }]), true) as any).text === 'Two boxes.' && readAskReply({}, true) === null);

  // ── the loop ──
  {
    let n = 0; const seen: AskContent[][] = [];
    const r = await askQuestion('which jobs?', [], { run: (name, a) => run(name, a), step: async c => { seen.push(c); n++; return n === 1 ? { ok: true, type: 'tool_calls', calls: [{ id: 'c1', name: 'invoices_to_raise', args: {} }], content: call('invoices_to_raise') } : { ok: true, type: 'answer', text: 'J2 needs an invoice. Also J999.', content: { role: 'model', parts: [{ text: 'J2 needs an invoice. Also J999.' }] } }; } });
    ok('the tool result goes back with its id, then the answer', r.ok && r.rounds === 2 && (seen[1][2].parts[0].functionResponse as any).id === 'c1' && JSON.stringify(seen[1][2]).includes('J2'));
    ok('"Based on" comes from the records, not from the words (J999 is not linked)', r.ok && r.basedOn.length > 0 && r.basedOn[0].label === 'J2' && r.basedOn[0].view === 'shipments' && !r.basedOn.some(l => l.label === 'J999'), r);
    ok('... the chat remembers for the next question', r.ok && r.history.length === 4 && trimHistory(Array.from({ length: 12 }, (_, i) => (i % 2 ? { role: 'model', parts: [{ text: 'a' }] } : q(`q${i}`))) as AskContent[]).length === 8);
    let steps = 0; const loop = await askQuestion('x', [], { run: (name, a) => run(name, a), step: async () => { steps++; return { ok: true, type: 'tool_calls', calls: [{ name: 'csn_due', args: {} }], content: call('csn_due') }; } });
    ok('it stops after 5 rounds', !loop.ok && steps === ASK_MAX_ROUNDS && loop.history.length === 0, steps);
    const bad = await askQuestion('x', [], { run: (name, a) => run(name, a), step: async c => (c.length === 1 ? { ok: true, type: 'tool_calls', calls: [{ name: 'nope', args: {} }], content: call('csn_due') } : { ok: true, type: 'answer', text: JSON.stringify(c[2]), content: q('') }) });
    ok('an unknown question in the browser runs nothing', bad.ok && bad.text.includes('unknown question') && bad.basedOn.length === 0);
    const off = await askQuestion('x', [], { run: async () => { throw new Error('must not run'); }, step: async () => ({ ok: false, off: true, error: 'off' }) }); ok('AI off: the plain message', !off.ok && off.off === true);
  }
  ok('what goes to the model is the small table only', Object.keys(resultForModel(await run('csn_due'))).join() === 'title,columns,rows,total_rows,note' && !JSON.stringify(resultForModel(await run('money_owed'))).includes('"view"'));
  same('no links without results', basedOnLinks([], 'J1'), []);

  // ── the buttons, without AI ──
  for (const c of ASK_CHIPS) { const r = await run(c.tool, c.args); ok(`button "${c.label}" answers`, r.ok && Boolean(r.title)); }
  ok('... without one network call', networkCalls === 0);
  {
    const big = Array.from({ length: 500 }, (_, i) => job(`B${i}`, { ...shipments[i % 4], id: `B${i}`, jobNumber: `B${i}`, containers: [box(`MSCU${String(1000000 + i)}`)] })); const inv = Array.from({ length: 2000 }, (_, i) => ({ ...invoices[i % 2], id: `n${i}`, invoiceNumber: `N${i}`, billToPartyId: `C${i % 100}`, billToPartyName: `C${i % 100}` }));
    const slow: string[] = []; for (const c of ASK_CHIPS) { const t = performance.now(); await run(c.tool, c.args, { shipments: big, invoices: inv, cutoff: { ...st.cutoff, shipments: big }, docMatch: { ...st.docMatch, shipments: big } }); const ms = Math.round(performance.now() - t); if (ms > 1000) slow.push(`${c.tool} ${ms}`); }
    ok('500 jobs and 2,000 invoices: every button under a second', slow.length === 0, slow);
  }
  // ── the server file ──
  const fn = readFileSync('supabase/functions/ai-assist/index.ts', 'utf8'); const ask = fn.slice(fn.indexOf("if (action === 'ask')"));
  ok('server: switch, key and limit are checked before Google is called', ['settings.enabled', 'GEMINI_KEY', 'monthlyAskLimit'].every(k => ask.indexOf(k) > 0 && ask.indexOf(k) < ask.indexOf('callGemini(')));
  ok('server: no question, answer or document text is logged or stored', !/console\.(log|error|warn)\([^)]*\b(body|talk|answer|sourceText|parsed|fields|reply|contents)\b/.test(fn) && !/insert\(\{[^}]*(text|contents|question:|answer)/.test(fn));
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}
void main();
