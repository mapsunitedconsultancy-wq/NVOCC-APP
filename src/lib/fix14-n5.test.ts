/** Fix 14 N5: a job's history. Run: npx tsx src/lib/fix14-n5.test.ts */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildJobHistory, filterHistory, historyCsv, historyKindOf, jobRefs, namesExactly, type HistoryState } from './jobHistory';
import { auditFieldChanges, plainAuditAction, plainAuditDetails, plainFieldName } from './auditWording';

const read = (rel: string) => readFileSync(join(import.meta.dirname, '..', '..', rel), 'utf8');
let passed = 0, failed = 0;
const ok = (name: string, cond: unknown, extra?: unknown) => { if (cond) { passed++; console.log(`ok - ${name}`); } else { failed++; console.log(`not ok - ${name}${extra !== undefined ? ` :: ${JSON.stringify(extra)}` : ''}`); } };
let n = 0; const log = (when: string, action: string, module: string, entityId: string, details: string, oldValue?: string, newValue?: string, user = 'Asha'): any => ({ id: `a${++n}`, timestamp: `${when} IST`, user, action, module, entityId, details, oldValue, newValue });

const jobs: any[] = [
  { id: 'MT-1', jobNumber: 'MT-1', jobType: 'Export', status: 'booked', createdDate: '10-Dec-2026', polCode: 'INMUN', podCode: 'AEJEA', hblNo: 'HB-1', mblNo: 'MB-1', bookingNo: 'BK1', vesselName: 'MV TEST', voyageNumber: '001E', containers: [{ id: 'c1', containerNumber: 'MSKU1000001' }, { id: 'c9', containerNumber: 'MSKU9000009' }],
    events: [{ id: 'e1', timestamp: '11 Dec 2026 09:00 IST', title: 'Empty box collected', location: 'Mundra', description: '', category: 'port', source: 'MANUAL' }, { id: 'e2', timestamp: '15 Dec 2026 12:00 IST', title: 'Sailed', location: 'Mundra', description: 'Stage updated to Sailed', category: 'vessel', source: 'MANUAL', user: 'Asha' }] },
  { id: 'MT-12', jobNumber: 'MT-12', jobType: 'Export', status: 'booked', createdDate: '10-Dec-2026', hblNo: 'HB-12', mblNo: 'MB-12', containers: [{ id: 'c12', containerNumber: 'MSKU9000009' }], events: [] },
];
const st: HistoryState = {
  shipments: jobs,
  hbls: [{ id: 'h1', hblNumber: 'HB-1', shipmentId: 'MT-1' }, { id: 'h12', hblNumber: 'HB-12', shipmentId: 'MT-12' }],
  mbls: [{ id: 'm1', mblNumber: 'MB-1', shipmentId: 'MT-1', linkedHbls: ['HB-1'] }],
  shippingInstructions: [{ id: 'si1', siNumber: 'SI/001', matchedShipmentId: 'MT-1' }, { id: 'si12', siNumber: 'SI/0012', matchedShipmentId: 'MT-12' }],
  vgmDeclarations: [{ id: 'v1', vgmNumber: 'VGM/1', shipmentId: 'MT-1', containerNumber: 'MSKU1000001' }],
  deliveryOrders: [], managedContainers: [{ id: 'x1', containerNumber: 'MSKU1000001', shipmentId: 'MT-1' }],
  invoices: [{ id: 'i1', invoiceNumber: 'INV-1', shipmentId: 'MT-1', status: 'Issued', invoiceDate: '2026-12-16', grandTotal: 11800, billToPartyName: 'Alpha', payments: [{ id: 'p1', receiptNo: 'R-1', date: '2026-12-18', amount: 5000, tds: 0, mode: 'NEFT', utr: 'U1', recordedBy: 'Farah', recordedAt: '2026-12-18T09:00:00.000Z' }] }, { id: 'i2', invoiceNumber: '', shipmentId: 'MT-1', status: 'Draft', grandTotal: 1 }, { id: 'i12', invoiceNumber: 'INV-12', shipmentId: 'MT-12', status: 'Issued', invoiceDate: '2026-12-16', grandTotal: 99 }],
  vendorBills: [{ id: 'b1', billNumber: '77', shipmentId: 'MT-1' }, { id: 'b12', billNumber: '77', shipmentId: 'MT-12' }],
  documents: [{ id: 'd1', title: 'Packing List', fileName: 'pl-1.pdf', shipmentId: 'MT-1', uploadedAt: '12 Dec 2026 10:00 IST', uploadedBy: 'Asha' }, { id: 'd2', title: 'Packing List', fileName: 'old.pdf', shipmentId: 'MT-1', uploadedAt: '11 Dec 2026 10:00 IST', uploadedBy: 'Asha' }, { id: 'd3', title: 'Gone', fileName: 'gone.pdf', shipmentId: 'MT-1', uploadedAt: '11 Dec 2026 10:00 IST', deleted: { at: 'x', by: 'y' } }],
  communications: [{ id: 'k1', shipmentId: 'MT-1', partyName: 'Alpha', channel: 'WhatsApp', direction: 'Outbound', recipient: '98', body: 'SI is due\nsecond line', timestamp: '13 Dec 2026 10:00 IST', status: 'Draft' }, { id: 'k2', shipmentId: 'MT-12', shipmentIds: ['MT-12', 'MT-1'], partyName: 'Alpha', channel: 'Email', direction: 'Outbound', recipient: 'a', body: 'both jobs', timestamp: '13 Dec 2026 11:00 IST', status: 'Opened' }, { id: 'k3', shipmentId: 'MT-12', partyName: 'Beta', channel: 'Email', direction: 'Outbound', recipient: 'a', body: 'not ours', timestamp: '13 Dec 2026 11:00 IST', status: 'Opened' }],
  sailings: [{ id: 's1', vesselName: 'MV TEST', voyageNo: '001E', polCode: 'INMUN', podCode: 'AEJEA', cutoffHistory: [{ field: 'vgmCutoff', from: '2026-12-13 18:00', to: '2026-12-14 12:00', at: '2026-12-12T06:00:00.000Z', by: 'Asha' }, { field: 'docCutoff', from: '2026-12-01 18:00', to: '2026-12-02 12:00', at: '2026-11-30T06:00:00.000Z', by: 'Asha' }] }],
  salesQuotations: [], truckingTrips: [{ id: 't1', tripNumber: 'TR-1', shipmentId: 'MT-1' }], chaJobs: [], dgShipments: [], arrivalNotices: [],
  auditLogs: [
    log('10 Dec 2026 10:00', 'Created Booking', 'Shipments', 'MT-1', 'Alpha · INMUN → AEJEA (2 ctr)'),
    log('10 Dec 2026 10:01', 'Created Booking', 'Shipments', 'MT-12', 'Alpha'),
    log('11 Dec 2026 10:00', 'Updated Shipment', 'Shipments', 'MT-1', 'Updated fields: cyCutoff, updatedAt, etd', 'cyCutoff: 2026-12-13 | updatedAt: a | etd: 2026-12-14', 'cyCutoff: 2026-12-14 | updatedAt: b | etd: 2026-12-15'),
    log('11 Dec 2026 11:00', 'Updated Shipment', 'Shipments', 'MT-1', 'Updated fields: grossWeight, marginINR', 'grossWeight: 100 | marginINR: 500', 'grossWeight: 200 | marginINR: 700'),
    log('11 Dec 2026 11:05', 'Updated Shipment', 'Shipments', 'MT-1', 'Updated fields: charges, marginINR', 'charges: [1 items] | marginINR: 500', 'charges: [2 items] | marginINR: 700'),
    log('15 Dec 2026 12:00', 'Updated Shipment', 'Shipments', 'MT-1', 'Updated fields: status, statusLabel', 'status: booked | statusLabel: Booked', 'status: sailed | statusLabel: Sailed'),
    log('12 Dec 2026 10:00', 'Uploaded Document', 'Vault', 'Packing List', 'Uploaded pl-1.pdf (Packing List) [Pending] on job MT-1'),
    log('12 Dec 2026 11:00', 'UPDATE_STAGE', 'Container Control', 'MSKU1000001', 'Asha moved container MSKU1000001 (job MT-1) from BOOKED to EMPTY PICKED UP', 'BOOKED', 'EMPTY PICKED UP'),
    log('12 Dec 2026 11:01', 'UPDATE_STAGE', 'Container Control', 'MSKU9000009', 'Asha moved container MSKU9000009 (job MT-12) from BOOKED to GATE-IN'),
    log('12 Dec 2026 11:02', 'Updated Container Details', 'Container Control', 'MSKU9000009', 'Depot: A → B'),
    log('12 Dec 2026 11:03', 'Updated Container Details', 'Container Control', 'MSKU1000001', 'Depot: A → B'),
    log('12 Dec 2026 12:00', 'Issued HBL (final)', 'HBL', 'HB-1', 'Asha issued HB-1 as a final Bill of Lading (was Draft).'),
    log('12 Dec 2026 12:01', 'Issued HBL (final)', 'HBL', 'HB-12', 'Asha issued HB-12.'),
    log('12 Dec 2026 12:05', 'Draft HBL follows job', 'House B/L', 'HB-1, HB-7', 'Vessel changed; Draft HBL updated to match.'),
    log('12 Dec 2026 12:10', 'Logged MBL', 'MBL', 'MB-1', 'Logged MB-1'), log('12 Dec 2026 12:11', 'Updated Shipping Instruction', 'SI', 'si1', 'Updated SI fields: status, senderName'), log('12 Dec 2026 12:12', 'Marked VGM Verified', 'VGM', 'v1', 'Asha marked VGM/1 as verified.'),
    log('16 Dec 2026 10:00', 'Generated Invoice', 'Invoicing', 'INV-1', 'Billed to Alpha for ₹11,800'), log('16 Dec 2026 10:05', 'Generated Invoice', 'Invoicing', 'INV-12', 'Billed to Alpha for ₹99'),
    log('17 Dec 2026 10:00', 'Approved Vendor Bill', 'Payables', '77', 'Approved bill 77'), log('17 Dec 2026 10:01', 'Booked Vendor Bill', 'Payables', '77', 'Booked Freight bill from Line: ₹500 against MT-1'),
    log('17 Dec 2026 11:00', 'Changed trip status', 'Trucking', 'TR-1', 'Trip TR-1 for job MT-1 is now In Transit'),
    log('17 Dec 2026 12:00', 'Save refused: older copy', 'Shipments', 'MT-1', 'raw text'), log('17 Dec 2026 12:01', 'Blocked Action', 'Permissions', 'MT-12', 'Asha tried'),
  ],
};
const job = jobs[0]; const owner = { role: 'super_admin' }, ops = { role: 'operations' };
const rows = buildJobHistory(job, st, owner); const texts = rows.map(r => `${r.what} | ${r.detail}`);

// ── exact numbers
ok('MT-1 is not found inside MT-12, MT-1/A or XMT-1', !namesExactly('for MT-12.', 'MT-1') && !namesExactly('MT-1/A', 'MT-1') && !namesExactly('XMT-1', 'MT-1') && !namesExactly('MT-1.5', 'MT-1'));
ok('MT-1 is found at the end of a sentence, in brackets, in lower case', namesExactly('saved on MT-1.', 'MT-1') && namesExactly('(job mt-1)', 'MT-1') && namesExactly('MT-1: x', 'MT-1') && namesExactly('MT-12 and MT-1', 'MT-1'));
ok('no row of MT-12 is in MT-1', !texts.some(t => /MT-12|HB-12|INV-12|not ours/.test(t)), texts.filter(t => /12/.test(t)));
const twelve = buildJobHistory(jobs[1], st, owner).map(r => `${r.what} | ${r.detail}`);
ok('and no row of MT-1 is in MT-12', !twelve.some(t => /MT-1\b(?!2)|HB-1\b|INV-1\b|11,800/.test(t)), twelve);
ok('a box that is on two jobs: only the rows that name this job', !texts.some(t => t.includes('MSKU9000009')) && twelve.some(t => t.includes('MSKU9000009 (job MT-12)')) && jobRefs(job, st).get('MSKU9000009')!.shared === true);
ok('a bill number two vendors use: only the row that names this job', texts.filter(t => t.startsWith('Added vendor bill')).length === 1 && !texts.some(t => t.startsWith('Approved Vendor Bill')));

// ── everything is there, once
for (const [what, want] of [['the booking', 'Created Booking'], ['the HBL', 'Issued HBL (final)'], ['the MBL', 'Logged MBL'], ['the SI', 'Updated SI'], ['the VGM', 'Marked VGM Verified'], ['the box move', 'Moved box'], ['the box details', 'Updated Container Details'], ['a row that lists several HBLs', 'Draft HBL follows job'], ['the trip', 'Changed trip status'], ['the milestone', 'Empty box collected'], ['the receipt', 'Recorded receipt'], ['a message', 'Prepared WhatsApp draft'], ['a message about several jobs', 'Opened Email draft'], ['the cut-off change', 'VGM cut-off changed']] as const) ok(`has ${what}`, rows.filter(r => r.what === want).length === 1, rows.filter(r => r.what === want).length);
ok('a document in the log is not listed twice; an older one is still listed', rows.filter(r => r.what === 'Uploaded Document').length === 2 && texts.filter(t => t.includes('pl-1.pdf')).length === 1 && !texts.some(t => t.includes('gone.pdf')));
ok('the invoice once; no line for a draft', rows.filter(r => r.what === 'Generated Invoice').length === 1);
ok('the stage line and the change of status in the same minute are one row', !rows.some(r => /^Stage updated/.test(r.detail)) && texts.some(t => /Status: Booked → Sailed/i.test(t)), texts.filter(t => /ailed/.test(t)));
ok('a cut-off that moved before the job was opened is not its history', !rows.some(r => r.what === 'SI cut-off changed'));

// ── order and time
ok('newest first', rows.every((r, i) => !i || rows[i - 1]!.at >= r.at), rows.map(r => r.when)); ok('IST times', rows.every(r => / IST$/.test(r.when)), rows.map(r => r.when).filter(w => !/IST$/.test(w)));
ok('a saved UTC time is shown in IST', rows.find(r => r.what === 'Recorded receipt')!.when === '18-Dec-2026 14:30 IST', rows.find(r => r.what === 'Recorded receipt')!.when);
{ const old = buildJobHistory({ id: 'OLD-1', createdDate: '05-Jan-2026', polCode: 'INMUN', podCode: 'AEJEA', assignedTo: 'Somebody', events: [{ id: 'e', timestamp: '06-Jan-2026', title: 'Booked' }] }, { auditLogs: [] }, owner); ok('a day without a time shows no made-up time, and nobody is guessed', old.length === 2 && old.every(r => !/00:00/.test(r.when) && r.who === '—') && old[1]!.when === '05-Jan-2026', old); }

// ── plain words
ok('fields by their name, old → new, dates as people write them', texts.some(t => t.includes('Gate-in cut-off: 13-Dec-2026 → 14-Dec-2026') && t.includes('ETD: 14-Dec-2026 → 15-Dec-2026') && !/updatedAt|cyCutoff/.test(t)), texts.filter(t => /cut-off/i.test(t)));
ok('a list field says it changed, without code', !texts.some(t => /\[\d items\]|undefined|\[record\]/.test(t)) && texts.some(t => /charges changed/i.test(t)), texts.filter(t => /charges/i.test(t)));
ok('no code names anywhere', !rows.some(r => /[A-Z]{3,}_[A-Z]|[a-z][A-Z][a-z]/.test(r.what.replace('WhatsApp', '')) || /\b[a-z]+[A-Z][a-z]+\b/.test(r.detail)), rows.filter(r => /\b[a-z]+[A-Z][a-z]+\b/.test(r.detail)));
ok('a refused save reads in plain words', texts.some(t => t.startsWith('Save blocked | Save blocked: someone else')));
ok('unknown names are split into words', plainFieldName('someNewField') === 'some new field' && plainFieldName('hsCode') === 'HS code' && plainAuditAction('SOME_NEW_ACTION') === 'Some new action' && plainAuditAction('Created HBL') === 'Created HBL');
ok('a value with " | " or ": " in it is kept whole', auditFieldChanges({ oldValue: 'notes: a | b', newValue: 'notes: c: d | e' })[0]!.to === 'c: d | e'); ok('plain text is left alone', plainAuditDetails('X', 'Status: open') === 'Status: open' && plainAuditDetails('X', 'Stage changed.', { oldValue: 'A', newValue: 'B' }) === 'Stage changed. · A → B');

// ── filters and roles
ok('filters: every row is in one list', ['documents', 'money', 'status', 'messages'].every(k => filterHistory(rows, { kind: k as any }).length > 0) && filterHistory(rows, { kind: 'all' }).length === rows.length);
ok('messages, money, status and documents land where people look', rows.find(r => r.what === 'Prepared WhatsApp draft')!.kind === 'messages' && rows.find(r => r.what === 'Generated Invoice')!.kind === 'money' && texts.length > 0 && rows.find(r => /Booked → Sailed/.test(r.detail))!.kind === 'status' && rows.find(r => r.what === 'Issued HBL (final)')!.kind === 'documents');
ok('search and person', filterHistory(rows, { search: 'pl-1' }).length === 1 && filterHistory(rows, { who: 'Farah' }).length === 1);
const forOps = buildJobHistory(job, st, ops); const opsText = forOps.map(r => `${r.what} ${r.detail}`).join('\n');
ok('Operations sees the history without any money', forOps.length > 10 && !forOps.some(r => r.kind === 'money') && !/₹|profit|margin|charges/i.test(opsText), opsText.match(/.*(₹|profit|margin|charges).*/i)?.[0]); ok('an edit with weight and profit shows only the weight', /Gross weight: 100 → 200/.test(opsText));
ok('a Customer never sees it', buildJobHistory(job, st, { role: 'customer' }).length === 0 && buildJobHistory(job, st, null).length === 0 && buildJobHistory(job, st, { role: '' }).length === 0);
ok('links only to pages the login has', forOps.find(r => r.what === 'Issued HBL (final)')!.open?.view === 'hbl' && rows.find(r => r.what === 'Generated Invoice')!.open?.param === 'i1' && !forOps.some(r => r.open?.view === 'invoicing'));
ok('no history: an empty list, and the screen says so', buildJobHistory({ id: 'NEW-1' }, { auditLogs: [] }, owner).length === 0 && read('src/pages/shipments/JobHistoryTab.tsx').includes('NO_HISTORY'));
ok('money by its text too', historyKindOf(log('1 Jan 2026 10:00', 'Something', 'Shipments', 'x', 'Total ₹500')) === 'money' && historyKindOf(log('1 Jan 2026 10:00', 'Updated Shipment', 'Shipments', 'x', 'Updated fields: operator', 'operator: a', 'operator: b')) === 'other');
ok('Excel cannot run a cell of the CSV', historyCsv([{ ...rows[0]!, detail: '=1+1', who: 'A "B"' }]).includes(`"'=1+1"`) && historyCsv([{ ...rows[0]!, who: 'A "B"' }]).includes('"A ""B"""'));

// ── wiring
{ const page = read('src/pages/shipments/ShipmentDetailPage.tsx'), sync = read('src/services/supabaseSyncService.ts');
  ok('the loose match is gone', !/details\.includes\(shipment\.id\)/.test(page) && !/Immutable/.test(page)); ok('the job page reads the job\'s whole history, not the newest 200 rows', /loadJobHistory\(/.test(read('src/pages/shipments/JobHistoryTab.tsx')) && /fetchAuditEventsForJob/.test(sync)); ok('long histories are read page by page', /\.range\(from/.test(sync)); }
console.log(`\n${passed} passed, ${failed} failed`); if (failed) process.exit(1);
