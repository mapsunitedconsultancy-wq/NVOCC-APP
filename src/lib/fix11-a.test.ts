/**
 * Fix 11 — Part A (database + edge functions), the parts that are code in the app. Run: npx tsx src/lib/fix11-a.test.ts
 * The SQL side is tested by supabase/tests/run_migrations_twice.sh (off | on).
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { execFileSync } from 'child_process';
import {
  appendCustomerSubmission,
  buildCustomerPortalSlice,
  customerWorkspaceFromSlice,
  pickPublicShipmentFields,
  publicTrackingForSnapshot,
} from './customerPortalScope';
import { WORKSPACE_COLLECTION_KEYS } from './workspaceSync';
import { can, isCustomRoleId, setCustomRoleRegistry } from '../utils/rbac';
import { planSeries } from './docNumbers';

let passed = 0, failed = 0;
function ok(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ok - ${name}`); }
  else { failed++; console.log(`  not ok - ${name}`); }
}
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

// ─────────────────────────────────────────────────────────────────────────────────────────────────
console.log('A7 — the customer slice: own data only, nothing internal');
const snap = {
  parties: [{ id: 'P1', name: 'Tapi Chem' }, { id: 'P2', name: 'Gulf Buyer' }],
  shipments: [
    {
      id: 'J1', referenceNo: 'MT-26-0001', jobType: 'Import', shipperId: 'P2', consigneeId: 'P1', vesselName: 'MSC ANNA', voyageNumber: '012E',
      hblNo: 'HB-1', status: 'sailed', totalCostINR: 50000, marginINR: 12000, marginPercent: 19, notes: 'internal note',
      charges: [{ id: 'c1', description: 'Ocean freight sell', amount: 500, isCost: false }, { id: 'c2', description: 'Ocean freight buy', amount: 380, isCost: true, rate: 380 }],
      containers: [{ containerNumber: 'MSCU1234565', equipmentType: "40'HC" }],
      events: [{ title: 'Booking confirmed', timestamp: '01-Dec-2026' }, { title: 'Margin check', description: 'margin 19%', timestamp: '02-Dec-2026' }],
    },
    { id: 'J2', referenceNo: 'MT-26-0002', shipperId: 'P2', consigneeId: 'P2', hblNo: 'HB-2' },
  ],
  hbls: [{ id: 'H1', shipmentId: 'J1', hblNumber: 'HB-1' }, { id: 'H2', shipmentId: 'J2', hblNumber: 'HB-2' }],
  mbls: [{ id: 'M1', shipmentId: 'J1', mblNumber: 'MSCUAB1', vesselVoyage: 'MSC ANNA / 012E', freightAmountUSD: 900, linkedHbls: ['HB-1'] }],
  invoices: [
    { id: 'I1', invoiceNumber: 'MT/26-27/0001', shipmentId: 'J1', billToPartyId: 'P1', status: 'Issued' },
    { id: 'I2', invoiceNumber: 'MT/26-27/0002', shipmentId: 'J1', billToPartyId: 'P2', status: 'Issued' },
    { id: 'I3', invoiceNumber: '', shipmentId: 'J1', billToPartyId: 'P1', status: 'Draft' },
    { id: 'I4', invoiceNumber: 'MT/26-27/PF/0001', shipmentId: 'J1', billToPartyId: 'P1', status: 'Issued', invoiceType: 'Proforma' },
  ],
  arrivalNotices: [{ id: 'AN1', hblNumber: 'HB-1' }, { id: 'AN2', hblNumber: 'HB-2' }],
  managedContainers: [
    { id: 'MC1', shipmentId: 'J1', containerNumber: 'MSCU1234565', currentStage: 'ARRIVED', stageHistory: [{ stage: 'ARRIVED', timestamp: '10-Dec-2026' }] },
    { id: 'MC2', shipmentId: 'J9', containerNumber: 'MSCU1234565', currentStage: 'EMPTY RETURNED' },
  ],
  sailings: [{ id: 'S1', vesselName: 'MSC ANNA', voyageNo: '012E', status: 'SAILED' }, { id: 'S2', vesselName: 'OTHER', voyageNo: '1' }],
  documents: [
    { id: 'D1', shipmentId: 'J1', customerVisible: true, fileName: 'hbl.pdf' },
    { id: 'D2', shipmentId: 'J1', fileName: 'internal-cost-sheet.xlsx' },
    { id: 'D3', shipmentId: 'J1', source: 'customer_portal', submittedByPartyId: 'P1', fileName: 'po.pdf' },
  ],
  vgmDeclarations: [], deliveryOrders: [],
  customerPartyLinks: { 'buyer@tapi.test': 'P1' },
};
const slice = buildCustomerPortalSlice(snap, 'P1', { today: new Date(2026, 11, 20) });
const j1 = slice.shipments[0] as any;
ok('only J1 (P1 is consignee); J2 not', slice.shipments.map((j: any) => j.id).join(',') === 'J1');
ok('no cost line on the job', (j1.charges || []).every((c: any) => !c.isCost) && j1.charges.length === 1);
ok('no cost / margin / notes fields', !('totalCostINR' in j1) && !('marginINR' in j1) && !('marginPercent' in j1) && !('notes' in j1));
ok('internal event removed (Margin check)', !(j1.events || []).some((e: any) => /margin/i.test(e.title)));
ok('invoice to another party not sent (I2); no Draft (I3) or Proforma (I4)', slice.invoices.map((i: any) => i.id).join(',') === 'I1');
ok('MBL has no buy rate', slice.mbls.length === 1 && !('freightAmountUSD' in slice.mbls[0]) && slice.mbls[0].mblNumber === 'MSCUAB1');
ok('arrival notice matched by HBL number (AN1, not AN2)', slice.arrivalNotices.map((a: any) => a.id).join(',') === 'AN1');
ok("the job's container records only (MC1, not another job's MC2)", slice.managedContainers.map((c: any) => c.id).join(',') === 'MC1');
ok('the sailing the job uses (S1)', slice.sailings.map((s: any) => s.id).join(',') === 'S1');
ok('documents: marked visible + own upload, not internal (D1, D3)', slice.documents.map((d: any) => d.id).sort().join(',') === 'D1,D3');
ok('own party only, with partyId', slice.parties.length === 1 && (slice.parties[0] as any).id === 'P1' && slice.partyId === 'P1');
ok('tracking built on the server (milestones only)', Array.isArray(slice.tracking.J1?.milestones) && !('charges' in (slice.tracking.J1 as any)));
ok('tracking arrival = box ARRIVED date (never ETA)', slice.tracking.J1?.arrivedDate === '10-Dec-2026');
ok('another party (P2) sees J1 and J2, never P1 invoice', (() => {
  const s2 = buildCustomerPortalSlice(snap, 'P2');
  return s2.shipments.length === 2 && !s2.invoices.some((i: any) => i.billToPartyId === 'P1');
})());
ok('pickPublicShipmentFields strips buy rate of a sell line too', !('rate' in (pickPublicShipmentFields({ charges: [{ isCost: false, rate: 10 }] }).charges[0])));

console.log('A7 — public tracking: milestones, status label and real arrival only');
const pub = publicTrackingForSnapshot(snap, 'J1', { today: new Date(2026, 11, 20) }) as any;
ok('found, with milestones and arrival', pub.found && Array.isArray(pub.milestones) && pub.arrivedDate === '10-Dec-2026');
ok('no money, no events, no documents', !('invoices' in pub) && !('events' in pub) && !('charges' in pub) && !('documents' in pub));

console.log('A7 — a Customer login starts with every list empty');
const ws = customerWorkspaceFromSlice(slice, WORKSPACE_COLLECTION_KEYS);
ok('every list collection is present', WORKSPACE_COLLECTION_KEYS.filter(k => !['firmProfile', 'numberingConfig', 'waRules', 'customerPartyLinks'].includes(k)).every(k => Array.isArray(ws[k])));
ok('lists not in the slice are empty (vendor bills, quotes, parties of others)', ws.vendorBills.length === 0 && ws.salesQuotations.length === 0 && ws.parties.length === 1);
ok('an error slice gives all-empty lists', Object.values(customerWorkspaceFromSlice({ ok: false, error: 'x' }, WORKSPACE_COLLECTION_KEYS)).every((v: any) => Array.isArray(v) && v.length === 0));
const app = read('src/context/AppContext.tsx');
ok('the app applies the slice over an all-empty workspace and keeps partyId', /applyWorkspaceSnapshot\(fillMissingFields\(customerWorkspaceFromSlice\(slice\.ok \? slice : \{\}, WORKSPACE_COLLECTION_KEYS\)\) as any, true\)/.test(app) && /setPortalPartyId\(String\(slice\.partyId/.test(app));
ok('slice.error is shown as a toast', /showToast\('error', 'Customer portal', slice\.error\)/.test(app));
const page = read('src/pages/customer-portal/CustomerPortalPage.tsx');
ok('portal matches a Customer login by party id only', /const matchByIdOnly = customerLogin \|\|/.test(page) && /portalPartyId/.test(page));

console.log('A8 — what a customer may add (server-side append)');
const ctx = { newId: 'uuid-1', nowIso: '2026-12-20T10:00:00.000Z', uploadedBy: 'buyer@tapi.test (Portal)', workspaceKey: 'TENANT-A' };
const fileOk = { storagePath: 'TENANT-A/portal/P1/20261220-po.pdf', fileName: 'po.pdf', mimeType: 'application/pdf', sizeBytes: 100 };
const wrongParty = appendCustomerSubmission(snap, 'P1', 'document', { shipmentId: 'J2', file: { ...fileOk } }, ctx);
ok('a document for another party\'s job is refused', !wrongParty.ok);
const wrongFolder = appendCustomerSubmission(snap, 'P1', 'document', { shipmentId: 'J1', file: { ...fileOk, storagePath: 'TENANT-A/portal/P2/x.pdf' } }, ctx);
ok('a file outside the party\'s portal folder is refused', !wrongFolder.ok);
const good = appendCustomerSubmission(snap, 'P1', 'document', { shipmentId: 'J1', category: 'Packing List', file: fileOk, id: 'HACK', source: 'staff', customerVisible: true }, ctx);
ok('the right party adds exactly one document', good.ok && good.snapshot.documents.length === snap.documents.length + 1);
ok('id, source and party are set by the server (browser values ignored)', good.ok && good.record.id === 'uuid-1' && good.record.source === 'customer_portal' && good.record.submittedByPartyId === 'P1' && !('customerVisible' in good.record));
ok('the original snapshot is not changed', snap.documents.length === 3);
const siNoNumber = appendCustomerSubmission(snap, 'P1', 'shipping_instruction', { rawContent: 'Shipper: X' }, ctx);
ok('an SI without a server number is refused', !siNoNumber.ok);
const si = appendCustomerSubmission(snap, 'P1', 'shipping_instruction', { rawContent: 'Shipper: X', parsingConfidence: 70, parsedData: { pol: 'Mundra' }, status: 'Converted to HBL Draft', siNumber: 'HACK' }, { ...ctx, siNumber: 'MT/SI/26-27/0005' });
ok('an SI is added once, numbered by the server, status from the parse (not from the browser)', si.ok && si.snapshot.shippingInstructions.length === 1 && si.record.siNumber === 'MT/SI/26-27/0005' && si.record.status === 'Parsed' && si.record.channel === 'Portal');
const siWrongJob = appendCustomerSubmission(snap, 'P1', 'shipping_instruction', { rawContent: 'x', shipmentId: 'J2' }, { ...ctx, siNumber: 'MT/SI/26-27/0006' });
ok('an SI naming another party\'s job is refused', !siWrongJob.ok);
ok('no browser-side customer write list any more', !/CUSTOMER_WRITABLE_COLLECTIONS/.test(read('src/utils/rbac.ts')));
ok('portal shows "Sent" only after the server ok', /const res = await submitPortalDocument\(newDoc as any\);[\s\S]{0,120}if \(!res\.ok\) \{ showToast\('error', 'Not sent', res\.error\); return; \}/.test(page));
ok('portal SI goes through the server', /submitPortalShippingInstruction\(siBody\)/.test(page));

console.log('A8 — the SI number series the server uses');
const plan = planSeries('SI', '2026-12-20', { cfg: { docPrefix: 'MT' }, legacy: false, used: ['MT/SI/26-27/0004', 'MT/SI/25-26/0099'] });
ok('series MT / 26-27, continues after 0004', plan.ok && plan.fy === '26-27' && plan.counterPrefix === 'MT' && plan.seedMax === 4 && plan.format(5) === 'MT/SI/26-27/0005');

console.log('A7 — the edge function runs exactly the app code (bundle is current)');
const fresh = execFileSync(process.execPath, ['scripts/build-portal-scope.mjs', '--stdout'], { encoding: 'utf8' });
const committed = read('supabase/functions/_shared/portalScope.bundle.js');
ok('committed bundle == fresh bundle from src (run node scripts/build-portal-scope.mjs if this fails)', fresh === committed);
const fn = read('supabase/functions/customer-portal/index.ts');
ok('edge function imports the shared bundle', /from '\.\.\/_shared\/portalScope\.bundle\.js'/.test(fn));
ok('edge function has upload_url, submit_document, submit_si', /action === 'upload_url'/.test(fn) && /'submit_document'/.test(fn) && /'submit_si'/.test(fn));
ok('edge function saves with the version check (compare-and-swap)', /\.eq\('version', cur\.version\)/.test(fn));
ok('no hand-written copy of the scope rules left in the edge function', !/function scopeCustomerPortal/.test(fn));

console.log('A5 — unknown role = Customer; setup incomplete is visible');
ok('admin-users has retry_profile and list_incomplete', /action === 'retry_profile'/.test(read('supabase/functions/admin-users/index.ts')) && /action === 'list_incomplete'/.test(read('supabase/functions/admin-users/index.ts')));
// Fix 14 S6: the rule moved out of each function into one shared helper, so all four copies cannot drift. The check
// now follows it there instead of looking for the old line.
ok('portal function treats an unknown role as customer', /trustedRoleFor\(callerUser, callerRow\)/.test(fn));
{
  const shared = read('supabase/functions/_shared/trustedCompany.ts');
  ok('the shared role rule ends at Customer when nothing says anything', /return fromToken \|\| 'customer';/.test(shared));
  ok('the shared role rule reads the users row first, then the token',
    shared.indexOf('usersRow?.role') < shared.indexOf('app_metadata?.role'));
}

console.log('A6 — custom roles');
setCustomRoleRegistry([{ id: 'custom_docs_team', name: 'Docs team', view: ['hbl'], edit: ['hbl'], actions: ['hbl.amend'] } as any]);
ok('custom role id recognised', isCustomRoleId('custom_docs_team') && !isCustomRoleId('hacker'));
ok('can() allows the ticked action for a custom role', can({ role: 'custom_docs_team' }, 'hbl.amend'));
ok('can() refuses an action not ticked', !can({ role: 'custom_docs_team' }, 'invoice.issue'));
ok('UserRole type includes custom_<name>', /`custom_\$\{string\}`/.test(read('src/types/index.ts').split('\n')[0]));

console.log('A10/A11 — no tenants logo columns, no dead parties writes');
const branding = read('src/services/brandingService.ts');
ok('branding images go to workspace-files under <workspace>/branding/', /branding\//.test(branding) && /WORKSPACE_FILES_BUCKET|'workspace-files'/.test(branding));
ok('no tenants.logo_url / letterhead_url writes', !/logo_url|letterhead_url/.test(branding));
ok("no 'default-firm' update", !/default-firm/.test(branding));
ok('no parties-table writes left (syncPartyToSupabase removed)', !/syncPartyToSupabase/.test(app) && !/syncPartyToSupabase/.test(read('src/services/supabaseSyncService.ts')));

console.log(`\nfix11-a: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
