/**
 * Fix 14 N1: search everything. Every kind of record is found by its number, spaces and capitals do not matter, deleted
 * records never show, each role sees only its own kinds, exact numbers come first, and it stays fast on big data.
 * Run: npx tsx src/lib/fix14-n1.test.ts
 */
import { addRecent, groupResults, maySearch, numberKey, recentResults, searchAll, shortcutsFor, SEARCH_CATEGORIES, type SearchState } from './globalSearch';
import { canAccessModule, setCustomRoleRegistry } from '../utils/rbac';
let passed = 0; let failed = 0;
const ok = (name: string, cond: unknown, extra?: unknown) => { if (cond) { passed++; console.log(`ok - ${name}`); } else { failed++; console.log(`not ok - ${name}${extra !== undefined ? ` :: ${JSON.stringify(extra).slice(0, 400)}` : ''}`); } };
setCustomRoleRegistry([{ id: 'custom_docs', name: 'Docs', view: ['dashboard', 'shipments', 'invoicing'], edit: [], actions: [] }]);
const SA = { role: 'super_admin' }; const OPS = { role: 'operations' }; const FIN = { role: 'finance' }; const SAL = { role: 'sales' }; const CUS = { role: 'customer' };

const st: SearchState = {
  shipments: [
    { id: 'MT-1', bookingNo: 'BKG-7788', shipperName: 'Aravalli Tiles', consigneeName: 'Gulf Build LLC', notifyPartyName: 'Harbour Notify', vesselName: 'MV Asha', voyageNumber: '204W', polCode: 'INMUN', polName: 'Mundra', podCode: 'AEJEA', podName: 'Jebel Ali', containers: [{ id: 'c1', containerNumber: 'MSKU 123456 7', sealNumber: 'SL-9001', equipmentType: "40'HC" }] },
    { id: 'MT-12', bookingNo: 'BKG-9', shipperName: 'Bhavya Foods', consigneeName: 'Oman Mart', vesselName: 'MV Bela', polCode: 'INNSA', podCode: 'OMSOH', containers: [] },
    { id: 'MT-99', shipperName: 'Deleted Shipper', deleted_at: '2026-12-01', containers: [{ id: 'x', containerNumber: 'DELU1111111' }] },
  ],
  managedContainers: [{ id: 'mc1', shipmentId: 'MT-1', containerNumber: 'MSKU1234567', currentStage: 'GATE-IN', equipmentType: "40'HC", sealNumber: 'SL-9001' }, { id: 'mc2', shipmentId: '', containerNumber: 'TCLU7654321', currentStage: 'EMPTY' }],
  hbls: [{ id: 'h1', hblNumber: 'MAPS/HBL/0007', shipmentId: 'MT-1', shipperName: 'Aravalli Tiles', placeOfDelivery: 'Jebel Ali' }, { id: 'h2', hblNumber: 'MAPS/HBL/0008', deletedAt: '2026-12-01' }],
  mbls: [{ id: 'm1', mblNumber: 'MAEU55667788', carrierName: 'Maersk', carrierBookingRef: 'MBK-1', pol: 'Mundra', pod: 'Jebel Ali' }],
  shippingInstructions: [{ id: 's1', siNumber: 'SI-2026-041', senderName: 'Ravi', channel: 'Email', matchedShipmentId: 'MT-1', parsedData: { shipper: 'Aravalli Tiles' } }],
  vgmDeclarations: [{ id: 'v1', vgmNumber: 'VGM-0031', containerNumber: 'MSKU1234567', shipmentId: 'MT-1' }],
  deliveryOrders: [{ id: 'd1', doNumber: 'DO/26/0044', consigneeName: 'Gulf Build LLC', shipmentId: 'MT-12', containers: [{ containerNumber: 'TCLU7654321' }] }],
  invoices: [
    { id: 'i1', invoiceNumber: 'MAPS/26-27/0101', invoiceType: 'Tax Invoice', billToPartyName: 'Aravalli Tiles', shipmentId: 'MT-1', grandTotal: 1000, status: 'Issued', payments: [{ id: 'p1', receiptNo: 'RCPT/0009', utr: 'UTRX5550001', amount: 400, date: '2026-12-20', mode: 'NEFT' }] },
    { id: 'i2', invoiceNumber: 'MAPS/CN/0003', invoiceType: 'Credit Note', billToPartyName: 'Aravalli Tiles', creditNoteForInvoiceId: 'i1' },
  ],
  openingBalances: [{ id: 'o1', partyName: 'Old Customer', invoiceNo: 'OLD-77', date: '2026-03-31', amount: 500 }],
  vendorBills: [{ id: 'b1', billNumber: 'VB-3321', vendorName: 'Shree Transport', costCategory: 'Transport', shipmentId: 'MT-1' }],
  salesQuotations: [{ id: 'q1', quoteNumber: 'QT-0055', customerName: 'Bhavya Foods', pol: 'Mundra', pod: 'Sohar' }],
  parties: [{ id: 'p1', name: 'Aravalli Tiles', city: 'Morbi', type: 'Shipper', gstin: '24ABCDE1234F1Z5', primaryContactName: 'Neha' }, { id: 'p2', name: 'Gone Party', city: 'Surat', type: 'Shipper', deleted_at: '2026-12-01' }],
  sailings: [{ id: 'sl1', vesselName: 'MV Asha', voyageNo: '204W', carrierName: 'Maersk', polCode: 'INMUN', podCode: 'AEJEA', etd: '2026-12-30' }],
  documents: [{ id: 'doc1', title: 'Packing list', fileName: 'packing-mt1.pdf', category: 'Packing List', shipmentId: 'MT-1' }, { id: 'doc2', title: 'Removed file', fileName: 'x.pdf', category: 'Other', deleted: { at: 'x', by: 'y' } }],
};
const find = (q: string, user = SA) => searchAll(st, q, user);
const has = (q: string, cat: string, id: string, user = SA) => find(q, user).some(r => r.category === cat && r.record.id === id);

// every kind by its number, or the name staff have in hand
const byNumber: Array<[string, string, string, string]> = [
  ['job number', 'MT-1', 'shipment', 'MT-1'], ['booking number', 'bkg7788', 'shipment', 'MT-1'], ['notify party', 'harbour notify', 'shipment', 'MT-1'], ['voyage', '204w', 'shipment', 'MT-1'], ['HBL number', 'maps/hbl/0007', 'hbl', 'h1'], ['MBL number', 'maeu 5566 7788', 'mbl', 'm1'], ['carrier booking on the MBL', 'mbk-1', 'mbl', 'm1'],
  ['SI number', 'si-2026-041', 'si', 's1'], ['VGM number', 'vgm-0031', 'vgm', 'v1'], ['DO number', 'do/26/0044', 'do', 'd1'], ['invoice number', 'maps/26-27/0101', 'invoice', 'i1'], ['bill-to name', 'aravalli', 'invoice', 'i1'], ['credit note number', 'maps/cn/0003', 'credit_note', 'i2'], ['receipt number', 'rcpt/0009', 'receipt', 'p1'], ['bank reference of a receipt', 'utrx5550001', 'receipt', 'p1'],
  ['vendor bill number', 'vb-3321', 'vendor_bill', 'b1'], ['vendor name', 'shree transport', 'vendor_bill', 'b1'], ['quote number', 'qt-0055', 'quote', 'q1'], ['party name', 'aravalli tiles', 'party', 'p1'], ['GSTIN', '24abcde1234f1z5', 'party', 'p1'], ['city', 'morbi', 'party', 'p1'], ['contact person', 'neha', 'party', 'p1'], ['vessel of a sailing', 'mv asha', 'sailing', 'sl1'], ['vault file name', 'packing-mt1', 'document', 'doc1'],
];
for (const [label, q, cat, id] of byNumber) ok(`found by ${label}: "${q}"`, has(q, cat, id), find(q).map(r => r.id));
ok('an imported opening bill is found by its number', find('old-77').some(r => r.category === 'invoice'));

// containers
for (const q of ['MSKU1234567', 'msku 123456 7', 'MSKU-123456-7', 'msku1234567 ']) { const boxes = find(q).filter(r => r.category === 'container'); ok(`container typed as "${q}" is one box, exact`, boxes.length === 1 && boxes[0].rank === 0 && /^open:MT-1\|/.test(boxes[0].route.param || ''), boxes); }
ok('a box only in Container Control is found', find('tclu7654321').some(r => r.category === 'container' && r.route.view === 'container_control'));
ok('a seal number finds its box', find('sl 9001').some(r => r.category === 'container' && numberKey(r.record.containerNumber) === 'MSKU1234567'));
ok('a part of a container number finds it', find('123456').some(r => r.category === 'container'));

// deleted
ok('deleted records never show', !find('MT-99').length && !find('DELU1111111').length && !find('gone party').length && !find('maps/hbl/0008').length && !find('removed file').length, find('MT-99').map(r => r.id));

// ranking
const one = find('MT-1').filter(r => r.category === 'shipment');
ok('an exact number is first, a longer one after it', one[0].record.id === 'MT-1' && one[0].rank === 0 && one[1].record.id === 'MT-12' && one[1].rank === 1, one.map(r => [r.record.id, r.rank]));
ok('starts-with comes before contains', (() => { const r = searchAll({ shipments: [{ id: 'A-55' }, { id: '55-B' }] }, '55-', SA); return r.map(x => x.record.id).join() === '55-B,A-55' || r[0].record.id === '55-B'; })());
ok('the kind with the exact number is shown first', groupResults(find('VB-3321'))[0].category === 'vendor_bill');
ok('several words must all be there', find('aravalli jebel').some(r => r.record.id === 'MT-1') && !find('aravalli sohar').length);

// roles
ok('Finance: money yes, jobs no', has('MAPS/26-27/0101', 'invoice', 'i1', FIN) && has('vb-3321', 'vendor_bill', 'b1', FIN) && !find('MT-1', FIN).some(r => r.category === 'shipment' || r.category === 'hbl'));
ok('Sales: jobs, quotes and parties, no money and no HBL', has('MT-1', 'shipment', 'MT-1', SAL) && has('qt-0055', 'quote', 'q1', SAL) && has('morbi', 'party', 'p1', SAL) && !find('aravalli', SAL).some(r => ['invoice', 'credit_note', 'receipt', 'vendor_bill', 'hbl'].includes(r.category)));
ok('Sales has no Container Control: a box opens its job instead', find('MSKU1234567', SAL).some(r => r.category === 'container' && r.route.view === 'shipments' && r.route.param === 'MT-1') && !find('TCLU7654321', SAL).some(r => r.category === 'container'));
ok('Ops: no invoices, receipts or vendor bills', !find('MT-1', OPS).some(r => ['invoice', 'credit_note', 'receipt', 'vendor_bill'].includes(r.category)) && has('MT-1', 'hbl', 'h1', OPS));
ok('a custom role with Invoicing but without "see money" gets no invoices', !find('aravalli', { role: 'custom_docs' }).some(r => r.category === 'invoice') && has('aravalli', 'shipment', 'MT-1', { role: 'custom_docs' }));
ok('Customer, signed out and unknown roles get nothing', [CUS, null, undefined, { role: 'boss' }].every(u => searchAll(st, 'MT-1', u as any).length === 0 && shortcutsFor(u as any).length === 0));
for (const u of [SA, OPS, FIN, SAL]) ok(`${u.role}: every result opens a page this login may open`, ['a', 'MT', 'maps', '1'].flatMap(q => find(q, u)).every(r => canAccessModule(u.role, r.route.view) && r.route.param));

// groups, recents, shortcuts
const many: SearchState = { shipments: Array.from({ length: 30 }, (_, i) => ({ id: `J-${i}`, shipperName: 'Same Name' })) };
const g = groupResults(searchAll(many, 'same name', SA));
ok('at most 8 per kind, with the full count', g[0].items.length === 8 && g[0].total === 30);
ok('"See all" shows them all', groupResults(searchAll(many, 'same name', SA), 'shipment')[0].items.length === 30);
let rec = [] as any[]; for (let i = 0; i < 7; i++) rec = addRecent(rec, { category: 'shipment', id: `shipment-J-${i}` }); rec = addRecent(rec, { category: 'shipment', id: 'shipment-J-5' });
ok('the last five opened, newest first, no repeats', rec.length === 5 && rec[0].id === 'shipment-J-5' && new Set(rec.map(r => r.id)).size === 5);
ok('a recent record that was deleted since is left out', recentResults({ shipments: [{ id: 'J-5' }, { id: 'J-6', deleted_at: 'x' }] }, rec, SA).map(r => r.record.id).join() === 'J-5');
ok('a recent record of a page the role lost is left out', recentResults(st, [{ category: 'invoice', id: 'invoice-i1' }], SAL).length === 0);
ok('shortcuts follow the role', shortcutsFor(SA).map(x => x.id).join() === 'today,new_job,cutoffs,outstanding' && shortcutsFor(FIN).map(x => x.id).join() === 'today,outstanding' && shortcutsFor(SAL).map(x => x.id).join() === 'today,new_job');
ok('empty company and empty question: nothing, no crash', searchAll({}, 'abc', SA).length === 0 && searchAll(st, '   ', SA).length === 0 && recentResults({}, rec, SA).length === 0);
ok('a changed list is read again', (() => { const l = [{ id: 'N-1' }]; const a = searchAll({ shipments: l }, 'N-2', SA).length; const b = searchAll({ shipments: [...l, { id: 'N-2' }] }, 'N-2', SA).length; return a === 0 && b === 1; })());
ok('every kind has a role rule', SEARCH_CATEGORIES.every(c => maySearch(SA, c.id) && !maySearch(CUS, c.id)));

// speed: 5,000 jobs, 20,000 boxes, 10,000 invoices
const big: SearchState = {
  shipments: Array.from({ length: 5000 }, (_, i) => ({ id: `BIG-${10000 + i}`, bookingNo: `BK${i}`, shipperName: `Shipper ${i % 300}`, consigneeName: `Consignee ${i % 200}`, vesselName: `Vessel ${i % 40}`, polCode: 'INMUN', podCode: 'AEJEA', containers: [0, 1, 2, 3].map(k => ({ id: `c${i}-${k}`, containerNumber: `MSKU${String(1000000 + i * 4 + k)}`, sealNumber: `S${i}${k}` })) })),
  managedContainers: Array.from({ length: 20000 }, (_, i) => ({ id: `m${i}`, shipmentId: `BIG-${10000 + Math.floor(i / 4)}`, containerNumber: `MSKU${1000000 + i}`, currentStage: 'GATE-IN' })),
  invoices: Array.from({ length: 10000 }, (_, i) => ({ id: `i${i}`, invoiceNumber: `INV/${i}`, billToPartyName: `Shipper ${i % 300}`, shipmentId: `BIG-${10000 + (i % 5000)}`, grandTotal: 1000 })),
};
const t0 = performance.now(); searchAll(big, 'warm up', SA); const first = performance.now() - t0;
const times: Array<[string, number]> = []; for (const q of ['m', 'ms', 'msk', 'msku 1', 'msku 1012', 'msku1012345', 'shipper 12', 'inv/99', 'big-14999', 'zzz']) { const runs = [0, 1, 2].map(() => { const t = performance.now(); groupResults(searchAll(big, q, SA)); return performance.now() - t; }); times.push([q, Math.round(Math.min(...runs) * 10) / 10]); }
console.log(`   first reading of the lists ${Math.round(first)} ms; per keystroke (ms): ${times.map(([q, t]) => `"${q}" ${t}`).join(', ')}`);
ok('under 50 ms per keystroke on 5,000 jobs, 20,000 boxes and 10,000 invoices', times.every(([, t]) => t < 50), times);
console.log(`\n${passed} passed, ${failed} failed`); if (failed) process.exit(1);
