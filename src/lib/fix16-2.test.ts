/** Fix 16 Phase 2: rate requests with HQ approval. Run: npx tsx src/lib/fix16-2.test.ts */
import { readFileSync } from 'node:fs';
import {
  rateRequestView, rateRequestCounts, rateRequestLinesFor, rateRequestProblems, mayDecideRateRequest, approveRateRequest,
  counterRateRequest, acceptCounter, rejectRateRequest, customerRatesFromRequest, linkJobToRequest, bookingFromRateRequest,
  canBookFrom, quoteLinesBelowTariff, rateRequestFromQuote, rateSummary, rateRequestsOfParty, lineDifference, lineMargin,
  liveRateRequests, rrLabel, usedBls, buyRatesOf, buyKey,
} from './rateRequest';
import { priceLinesFor, type PriceState } from './priceFinder';
import { rateRowProblems, type TariffRate, type CustomerRate } from './tariff';
import { can, PERMISSION_ACTIONS, canDecideApproval } from '../utils/rbac';
import { planSeries } from './docNumbers';
import type { SpecialRateRequest } from '../types';
import { rateApprovalNeeded } from './flowSettings';
import { auditRowsQueuedDuring } from './workspaceSync';

let pass = 0, fail = 0; const ok = (n: string, c: unknown, d?: unknown) => { if (c) pass++; else { fail++; console.log('FAIL', n, d === undefined ? '' : JSON.stringify(d)); } };
let seq = 0; const newId = () => `id${++seq}`;

const cm = [
  { id: 'h1', code: 'OFR', name: 'Ocean Freight', category: 'Ocean Freight', appliesTo: 'Freight', sacCode: '996521', gstRate: 5, defaultCurrency: 'USD', defaultRate: 0 },
  { id: 'h2', code: 'THC', name: 'THC', category: 'THC', appliesTo: 'Origin local', sacCode: '996711', gstRate: 18, defaultCurrency: 'INR', defaultRate: 0 },
  { id: 'h3', code: 'DOC', name: 'BL fee', category: 'Documentation', appliesTo: 'Documentation', sacCode: '996799', gstRate: 18, defaultCurrency: 'INR', defaultRate: 0 },
  { id: 'h4', code: 'BAF', name: 'BAF', category: 'Ocean Freight', appliesTo: 'Freight', sacCode: '996521', gstRate: 5, defaultCurrency: 'USD', defaultRate: 0 },
] as any[];
const T = (o: Partial<TariffRate>): TariffRate => ({ id: newId(), chargeCode: 'OFR', direction: 'Export', serviceType: 'Any', containerType: 'Any', cargoCategory: 'Any', basis: 'Per container (any)', currency: 'USD', sellRate: 0, validFrom: '2027-01-01', ...o });
const tariffRates: TariffRate[] = [
  T({ pol: 'INMUN', pod: 'AEJEA', containerType: "40'HC", sellRate: 1000, buyRate: 700 }),
  T({ pol: 'INMUN', pod: 'AEJEA', containerType: "20'GP", sellRate: 600, buyRate: 450 }),
  T({ chargeCode: 'THC', currency: 'INR', pol: 'INMUN', sellRate: 15500 }),
  T({ chargeCode: 'DOC', currency: 'INR', basis: 'Per B/L', sellRate: 4500 }),
];
const customerRates: CustomerRate[] = [
  { ...T({ pol: 'INMUN', pod: 'AEJEA', containerType: "40'HC", sellRate: 950 }), partyId: 'cust1', source: 'Typed' } as CustomerRate,
];
const st: PriceState = { tariffRates, customerRates, chargeMaster: cm, srrs: [] };
const today = '2027-01-02';

// ── 2.2 lines pre-filled from the tariff ──
const lane = { direction: 'Export' as const, serviceType: 'FCL' as const, pol: 'INMUN', pod: 'AEJEA', customerId: 'cust1', containers: [{ type: "40'HC", count: 2 }, { type: "20'GP", count: 1 }], date: '2027-01-10' };
const lines = rateRequestLinesFor(lane, st, { withBuy: true, newId });
const L = (code: string, box = '') => lines.find(l => l.chargeCode === code && l.containerType === box);
ok('one freight line per box type', L('OFR', "40'HC")?.kind === 'freight' && L('OFR', "20'GP")?.kind === 'freight', lines);
ok('40HC line shows the tariff 1000 and the customer\'s 950; the ask starts at the customer rate', L('OFR', "40'HC")?.tariffRate === 1000 && L('OFR', "40'HC")?.customerRate === 950 && L('OFR', "40'HC")?.requestedRate === 950, L('OFR', "40'HC"));
ok('20GP: tariff only', L('OFR', "20'GP")?.tariffRate === 600 && L('OFR', "20'GP")?.customerRate === undefined && L('OFR', "20'GP")?.requestedRate === 600);
ok('buy rate only when asked (finance)', L('OFR', "40'HC")?.buyRate === 700 && rateRequestLinesFor(lane, st, { newId }).every(l => l.buyRate === undefined));
ok('local charges are "service" lines, ticked (the included services)', L('THC', "40'HC")?.kind === 'service' && L('THC', "40'HC")?.included === true);
ok('a per-BL head is one line, not one per box', lines.filter(l => l.chargeCode === 'DOC').length === 1 && L('DOC')?.requestedRate === 4500);
ok('a head nobody priced is not listed (BAF)', !lines.some(l => l.chargeCode === 'BAF'));
ok('difference and margin', lineDifference({ requestedRate: 900, customerRate: 950, tariffRate: 1000 }) === -50 && lineDifference({ requestedRate: 900 }) === null && lineMargin({ requestedRate: 900, buyRate: 700 }) === 200 && lineMargin({ requestedRate: 900 }) === null);
{ // a request made by Sales stores no buy rate; a finance person sees it worked out from the tariff for the lane
  const salesLines = rateRequestLinesFor(lane, st, { newId });
  const req = { ...lane, pol: lane.pol, pod: lane.pod, lines: salesLines } as any;
  const bm = buyRatesOf(req, st, '2027-01-10');
  const ofr = salesLines.find(l => l.chargeCode === 'OFR' && l.containerType === "40'HC")!;
  ok('buy rates for finance are worked out, not stored (OFR 40HC buy 700 from the tariff)', ofr.buyRate === undefined && bm.get(buyKey(ofr)) === 700, [...bm]);
  ok('margin from the worked-out buy rate (asked 800 − 700 = 100)', lineMargin({ ...ofr, requestedRate: 800, buyRate: bm.get(buyKey(ofr)) }) === 100);
  ok('no lane: no buy rates, no crash', buyRatesOf({}, st, '2027-01-10').size === 0);
}
ok('empty lane gives no lines and no crash', rateRequestLinesFor({ direction: 'Export', containers: [] }, { tariffRates: [], customerRates: [], chargeMaster: cm }, { newId }).length === 0);

// ── a request ──
const base = (o: Partial<SpecialRateRequest> = {}): SpecialRateRequest => ({
  id: 'rr1', srrNumber: '', principal: '', salesPerson: 'Sam', bookingParty: 'Made-up Tiles', shipper: 'Made-up Tiles', noOfBlsAgreed: 3,
  effectFrom: '2027-01-01', effectTo: '2027-01-31', rateType: 'Contract Rate', dpdFlag: false, status: 'Open', requestedBy: 'Sam', requestedById: 'u-sales', requestedDate: today, items: [],
  customerId: 'cust1', direction: 'Export', serviceType: 'FCL', pol: 'INMUN', pod: 'AEJEA', containers: lane.containers, lines: lines.map(l => ({ ...l })), ...o,
});
const checkCtx = { partyIds: new Set(['cust1']), heads: cm };
ok('a complete request has no problems', rateRequestProblems(base(), checkCtx).length === 0, rateRequestProblems(base(), checkCtx));
const bad = rateRequestProblems(base({ customerId: '', pol: '', containers: [], effectTo: '2026-12-01', noOfBlsAgreed: 0, lines: [{ id: 'x', kind: 'freight', chargeCode: 'NOPE', containerType: '', basis: 'Per B/L', currency: 'XYZ', requestedRate: 1 }] }), checkCtx);
ok('problems named: customer, POL, boxes, dates, BLs, head, currency', ['customer', 'port of loading', 'boxes', 'before valid from', 'how many BLs', 'NOPE', 'XYZ'].every(w => bad.some(p => p.includes(w))), bad);
ok('LCL needs no boxes', !rateRequestProblems(base({ serviceType: 'LCL', containers: [] }), checkCtx).some(p => p.includes('boxes')));
ok('unticked services are not asked; with none left it says so', rateRequestProblems(base({ lines: lines.map(l => ({ ...l, included: false })) }), checkCtx).some(p => p.includes('at least one line')));

// ── tabs ──
ok('Open = Pending (Draft), Submitted = Pending (Sent to HQ), Countered = Pending (Countered)',
  rateRequestView(base(), today).tab === 'Pending' && rateRequestView(base(), today).badge === 'Draft'
  && rateRequestView(base({ status: 'Submitted' }), today).badge === 'Sent to HQ'
  && rateRequestView(base({ status: 'Countered' }), today).badge === 'Countered' && rateRequestView(base({ status: 'Line Counter' }), today).tab === 'Pending');
ok('Approved, 1 of 3 BLs used', (() => { const v = rateRequestView(base({ status: 'Approved', usedByJobIds: ['j1'] }), today); return v.tab === 'Approved' && v.usedText === '1 of 3 BLs used'; })());
ok('Approved with its 3 BLs used = Utilised (a job with 2 HBLs counts 2)', rateRequestView(base({ status: 'Approved', usedByJobIds: ['j1', 'j2'] }), today, id => id === 'j1' ? 2 : 1).tab === 'Utilised');
ok('Approved, dates ended with one job = Utilised', rateRequestView(base({ status: 'Approved', usedByJobIds: ['j1'] }), '2027-02-05').tab === 'Utilised');
ok('Approved, dates ended with no job = Approved + Expired', (() => { const v = rateRequestView(base({ status: 'Approved' }), '2027-02-05'); return v.tab === 'Approved' && v.badge === 'Expired'; })());
ok('Rejected tab', rateRequestView(base({ status: 'Rejected' }), today).tab === 'Rejected');
ok('an old request (converted booking, no list) counts its one job', usedBls(base({ usedByJobIds: undefined, convertedBookingId: 'old-job' })) === 1);
const counts = rateRequestCounts([base(), base({ id: 'b', status: 'Submitted' }), base({ id: 'c', status: 'Approved' }), base({ id: 'd', status: 'Rejected' }), base({ id: 'e', status: 'Approved', deletedAt: today })], today);
ok('counts per tab; a soft-deleted request counts nowhere', counts.Pending === 2 && counts.Approved === 1 && counts.Rejected === 1 && counts.Utilised === 0, counts);
ok('rrLabel: Draft before a number', rrLabel(base()) === 'Draft' && rrLabel(base({ srrNumber: 'MT/RR/26-27/0004' })) === 'MT/RR/26-27/0004');

// ── who decides ──
const sent = base({ status: 'Submitted', srrNumber: 'MT/RR/26-27/0004' });
ok('needs the right', !mayDecideRateRequest({ id: 'u-boss' }, sent, false).ok);
ok('nobody approves their own request (by id, and by name for an old one)', !mayDecideRateRequest({ id: 'u-sales', name: 'Sam' }, sent, true).ok && !mayDecideRateRequest({ id: 'x', name: 'sam' }, { ...sent, requestedById: undefined }, true).ok);
ok('another person with the right may', mayDecideRateRequest({ id: 'u-boss', name: 'Boss' }, sent, true).ok);
ok('only a sent request is decided', !mayDecideRateRequest({ id: 'u-boss' }, base(), true).ok);
ok('rbac: rates.approve exists; Super Admin has it; Sales, Operations, Finance and Customer do not', PERMISSION_ACTIONS.includes('rates.approve' as any) && can('super_admin', 'rates.approve' as any) && !can('sales', 'rates.approve' as any) && !can('operations', 'rates.approve' as any) && !can('finance', 'rates.approve' as any) && !can('customer', 'rates.approve' as any));
const apprReq = { entityType: 'RATE_REQUEST', requiredRole: 'super_admin', requestedById: 'u-sales', requestedBy: 'Sam' } as any;
ok('the approval inbox rule: RATE_REQUEST needs rates.approve and not own', canDecideApproval({ id: 'u-boss', role: 'super_admin' }, apprReq) && !canDecideApproval({ id: 'u-sales', role: 'super_admin' }, apprReq) && !canDecideApproval({ id: 'u-fin', role: 'finance' }, apprReq));
ok('the approval inbox rule: other requests unchanged', canDecideApproval({ id: 'f', role: 'finance' }, { entityType: 'QUOTE_DISCOUNT', requiredRole: 'finance' } as any, { hasActiveFinanceUser: true }) && !canDecideApproval({ id: 's', role: 'sales' }, { entityType: 'QUOTE_DISCOUNT', requiredRole: 'finance' } as any));

// ── approve / counter / reject ──
const l40 = sent.lines!.find(l => l.chargeCode === 'OFR' && l.containerType === "40'HC")!;
const approved = approveRateRequest(sent, { [l40.id]: 900 }, 'Boss', today, 'ok');
ok('approve: status, who, when; the changed line at 900, others as asked', approved.status === 'Approved' && approved.approvedBy === 'Boss' && approved.approvedDate === today && approved.lines!.find(l => l.id === l40.id)!.approvedRate === 900 && approved.lines!.filter(l => l.id !== l40.id).every(l => l.approvedRate === l.requestedRate));
ok('summary line for the audit', rateSummary(approved, 'approved') === "OFR USD 900 per 40'HC and 4 more lines, valid to 31-Jan-2027", rateSummary(approved, 'approved'));
const made = customerRatesFromRequest(approved, newId, { by: 'Boss', at: today });
ok('SYNC 2 (i) one customer rate per approved line, with the request id and dates', made.length === approved.lines!.length && made.every(r => r.rateRequestId === 'rr1' && r.source === 'Rate request' && r.partyId === 'cust1' && r.validFrom === '2027-01-01' && r.validTo === '2027-01-31'));
ok('the 40HC customer rate is at the approved 900', made.find(r => r.chargeCode === 'OFR' && r.containerType === "40'HC")?.sellRate === 900);
ok('the rates a request makes pass the customer-rate checks (no overlap with the typed rate)', made.every(r => rateRowProblems(r, { heads: cm, rows: [...customerRates, ...made.filter(x => x.id !== r.id)], customer: true, partyIds: new Set(['cust1']) }).length === 0), made.map(r => rateRowProblems(r, { heads: cm, rows: [...customerRates, ...made.filter(x => x.id !== r.id)], customer: true, partyIds: new Set(['cust1']) })));
const st2: PriceState = { ...st, customerRates: [...customerRates, ...made], srrs: [approved] };
const priced = priceLinesFor({ direction: 'Export', serviceType: 'FCL', pol: 'INMUN', pod: 'AEJEA', partyId: 'cust1', containers: [{ type: "40'HC", count: 1 }], date: '2027-01-10', rateRequestId: 'rr1' }, st2);
ok('the price finder uses it first, labelled with the request number', priced.find(l => l.chargeCode === 'OFR')?.rate === 900 && priced.find(l => l.chargeCode === 'OFR')?.sourceLabel === 'Rate request MT/RR/26-27/0004', priced.find(l => l.chargeCode === 'OFR'));
ok('unticked and slot lines make no customer rate', customerRatesFromRequest(approveRateRequest({ ...sent, lines: [{ ...l40, included: false }, { ...l40, id: 's', kind: 'slot' }] }, {}, 'B', today), newId, { by: 'B', at: today }).length === 0);
ok('a request not approved makes none', customerRatesFromRequest(sent, newId, { by: 'B', at: today }).length === 0);
const rej = rejectRateRequest(sent, '', 'Boss', today);
ok('reject needs a reason', 'error' in rej);
const rej2 = rejectRateRequest(sent, 'Below cost', 'Boss', today) as SpecialRateRequest;
ok('SYNC 2 (iii) reject: status Rejected with the reason, and no customer rate', rej2.status === 'Rejected' && rej2.rejectReason === 'Below cost' && customerRatesFromRequest(rej2, newId, { by: 'B', at: today }).length === 0);
const ctr = counterRateRequest(sent, { [l40.id]: 920 }, 'Boss', today);
ok('counter: Countered, the counter rate on the line', ctr.status === 'Countered' && ctr.lines!.find(l => l.id === l40.id)!.counterRate === 920 && rateRequestView(ctr, today).badge === 'Countered');
const acc = acceptCounter(ctr);
ok('accepting the counter makes it the ask', acc.lines!.find(l => l.id === l40.id)!.requestedRate === 920 && acc.lines!.find(l => l.id === l40.id)!.counterRate === undefined);

// ── booking from it ──
ok('book only from Approved, not used up, not expired', canBookFrom(approved, today).ok && !canBookFrom(sent, today).ok && !canBookFrom(approved, '2027-03-01').ok && !canBookFrom({ ...approved, usedByJobIds: ['a', 'b', 'c'] }, today).ok);
const bk = bookingFromRateRequest(approved);
ok('booking draft: export customer = shipper, lane, boxes, rate request id', bk.shipperId === 'cust1' && bk.consigneeId === '' && bk.pol === 'INMUN' && bk.fpod === 'AEJEA' && bk.containers.length === 2 && bk.rateRequestId === 'rr1');
ok('import: customer = consignee', bookingFromRateRequest({ ...approved, direction: 'Import' }).consigneeId === 'cust1');
const linked = linkJobToRequest(approved, 'job9');
ok('SYNC 2 (ii) the job is added once', linked.usedByJobIds!.join() === 'job9' && linkJobToRequest(linked, 'job9').usedByJobIds!.length === 1 && linked.convertedBookingId === 'job9');
ok('party page: requests of a party by id (and old ones by name)', rateRequestsOfParty([approved, base({ id: 'z', customerId: 'other' }), { ...base({ id: 'old' }), customerId: undefined, bookingParty: 'OLD CO' }], { id: 'cust1', name: 'Old Co' }).map(r => r.id).join() === 'rr1,old');
ok('liveRateRequests drops soft-deleted', liveRateRequests([approved, { ...approved, id: 'gone', deletedAt: today }]).length === 1);

// ── 2.5 quote ──
const quote = { id: 'q1', quoteNumber: 'MT/QTN/26-27/0007', customerId: 'cust1', customerName: 'Made-up Tiles', polCode: 'INMUN', podCode: 'AEJEA', containerType: "40'HC", containerCount: 2, validUntil: '2027-01-20', chargeLines: [{ code: 'OFR', basis: 'Per container (any)', currency: 'USD', rate: 850, qty: 2 }, { code: 'THC', basis: 'Per container (any)', currency: 'INR', rate: 15500, qty: 2 }] };
const qLines = priceLinesFor({ direction: 'Export', pol: 'INMUN', pod: 'AEJEA', partyId: 'cust1', containers: [{ type: "40'HC", count: 2 }], date: today }, st);
const below = quoteLinesBelowTariff(quote, qLines);
ok('quote below the customer rate is found (OFR 850 < 950); THC at tariff is not', below.length === 1 && below[0].code === 'OFR' && below[0].reference === 950, below);
const fromQ = rateRequestFromQuote(quote, qLines, { direction: 'Export', newId, today, by: 'Sam', byId: 'u-sales' });
ok('request from a quote: quote id, customer, lane, boxes, quote rates as the ask', fromQ.quoteId === 'q1' && fromQ.customerId === 'cust1' && fromQ.pol === 'INMUN' && fromQ.containers![0].count === 2 && fromQ.lines!.find(l => l.chargeCode === 'OFR')!.requestedRate === 850 && fromQ.lines!.find(l => l.chargeCode === 'OFR')!.customerRate === 950 && fromQ.effectTo === '2027-01-20');
ok('request from a quote passes the checks', rateRequestProblems(fromQ, checkCtx).length === 0, rateRequestProblems(fromQ, checkCtx));

// ── numbering (RR series, online only) ──
const plan = planSeries('RR', '2027-01-02', { cfg: { docPrefix: 'MT' }, legacy: false, used: ['MT/RR/26-27/0003'] });
ok('RR series: MT/RR/26-27/0004 after 0003', plan.ok && plan.format(plan.seedMax + 1) === 'MT/RR/26-27/0004', plan);

// ── wiring (the screens call these; nothing approves by itself) ──
const ctxSrc = readFileSync('src/context/AppContext.tsx', 'utf8');
ok('AppContext: send numbers through requestDocNumber(\'RR\') and raises RATE_REQUEST', /requestDocNumber\('RR'/.test(ctxSrc) && /entityType: 'RATE_REQUEST'/.test(ctxSrc));
ok('AppContext: decisions refused without rates.approve', /requirePermission\('rates\.approve'/.test(ctxSrc));
ok('AppContext: approval makes customer rates through customerRatesFromRequest', /customerRatesFromRequest\(/.test(ctxSrc));
ok('AppContext: audit lines for sent, approved, countered, rejected, utilised', ['sent to HQ', 'approved by', 'countered by', 'rejected by', 'Utilised'].every(w => ctxSrc.includes(w)));
const appSrc = readFileSync('src/App.tsx', 'utf8');
ok('the screen is lazy-loaded', /React\.lazy\(\(\) => import\('\.\/pages\/rates-quotes\/RateRequestsPage'\)\)/.test(appSrc));
const inbox = readFileSync('src/components/common/ApprovalQueueModal.tsx', 'utf8');
const owner = readFileSync('src/pages/owner/OwnerPage.tsx', 'utf8');
ok('SYNC 2 (v) the approval inbox and the Owner screen use the same rule (canDecideApproval)', /canDecideApproval\(/.test(inbox) && /canDecideApproval\(/.test(owner));
const portal = readFileSync('src/lib/customerPortalScope.ts', 'utf8');
ok('SYNC 2 (iv) the customer portal never gets srrs', !/['"]srrs['"]/.test(portal));

// ── Aman 02-Jan: "Rate approval needed" per company, OFF by default, checked on the server too ──
ok('switch reader: default OFF, ON only when true', !rateApprovalNeeded(undefined) && !rateApprovalNeeded({}) && !rateApprovalNeeded({ rateApprovalNeeded: false }) && rateApprovalNeeded({ rateApprovalNeeded: true }));
ok('AppContext: switch OFF approves a complete request when it is saved (audit names who, customer rates made)', /if \(!rateApprovalNeeded\(flowSettings\)\)/.test(ctxSrc) && /saved as approved by \$\{currentUser\.name\} \(rate approval is off for this company\)/.test(ctxSrc));
ok('AppContext: only settings.edit changes the switch, with an audit line', /requirePermission\('settings\.edit', 'Rate approval needed'\)/.test(ctxSrc) && /Rate approval turned on/.test(ctxSrc));
ok('AppContext: HQ approval writes the approver\'s login id (the server compares it)', /approveRateRequest\(r, rates, by, today, note, currentUser\.id\)/.test(ctxSrc));
const settingsSrc = readFileSync('src/pages/settings/SettingsPage.tsx', 'utf8');
ok('Settings > Approvals has the switch, disabled for non-admins', /data-rate-approval-toggle/.test(settingsSrc) && /disabled=\{!canEditSettings\}/.test(settingsSrc));
const formSrc = readFileSync('src/pages/rates-quotes/RateRequestForm.tsx', 'utf8');
ok('the form says which way it works and labels the button', /needsHq \? 'Send to HQ' : 'Save \(approved\)'/.test(formSrc) && /data-rr-mode/.test(formSrc));
const sql = readFileSync('supabase/migrations/20270102000001_fix16.sql', 'utf8');
ok('server check: a trigger on the company save, safe to run twice, fixed search path', /drop trigger if exists trg_workspace_check_rate_requests/.test(sql) && /create or replace function public\.tg_workspace_check_rate_requests\(\)\s+returns trigger\s+language plpgsql\s+set search_path = public/.test(sql));
ok('server check: the switch, the right (rates.approve or super_admin), the approver\'s own login, never your own', ['rateApprovalNeeded', "'rates.approve'", "'settings.edit'", 'approvedById', 'requestedById', 'Only a Super Admin'].every(w => sql.includes(w)));
ok('server check: no data changed (no insert / update / delete / alter table in the SQL)', !/^\s*(insert|update|delete|alter\s+table|drop\s+table|truncate)\b/im.test(sql.replace(/--.*$/gm, '')));
ok('server check has its own SQL test', readFileSync('supabase/tests/fix16_rate_approval_test.sql', 'utf8').includes('ok - F16'));

// Found in passing: the booking wizard read an EMPTY ETA as today and refused a future ETD ("ETA () cannot be earlier")
const wizSrc = readFileSync('src/pages/shipments/CreateShipmentModal.tsx', 'utf8');
ok('booking wizard: an empty ETA never blocks the save', /const etaDateObj = eta\.trim\(\) \? parseStandardDate\(eta\) : new Date\(NaN\);/.test(wizSrc) && !/const etaDateObj = parseStandardDate\(eta\);/.test(wizSrc));
ok('booking wizard: the booking links the job to its rate request', /linkJobToRateRequest\(linkedRateRequestId, newId\)/.test(wizSrc) && /rateRequestId: linkedRateRequestId/.test(wizSrc));

// Found in passing: an audit line queued while another was being sent waited for the next action or sign-in
{
  const row = (id: string, t = 't1') => ({ tenant_id: t, event_id: id } as any);
  const queue = [row('a'), row('b'), row('c'), row('x', 't2')];
  ok('audit: rows queued during a send are found (b, c), rows of the batch and of another company are not', auditRowsQueuedDuring(queue, [row('a')], 't1').map(r => r.event_id).join() === 'b,c');
  ok('audit: a failed batch row is not "new" (no loop on a failing row)', auditRowsQueuedDuring([row('a')], [row('a')], 't1').length === 0);
  ok('audit: the sender goes round again for them', /if \(auditRowsQueuedDuring\(auditPendingRef\.current, batch, owner\)\.length > 0\) setTimeout/.test(ctxSrc));
}

console.log(`fix16-2: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
