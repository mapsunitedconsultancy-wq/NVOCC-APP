/**
 * Fix 11 Part I: clean-up of fake and dead code (deleted fakes, no sample data for a real company, no "Sent" entries
 * the app wrote when nothing was sent, no Math.random ids or numbers).
 * Run: npx tsx src/lib/fix11-i.test.ts   (prints one line per case, exits non-zero on a failure)
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { hsDescription, resolveUsesOfProduct } from './usesOfProduct';
import { newAuditEventId } from './workspaceSync';
import { setTestNow } from './time';

setTestNow(new Date('2026-12-20T10:00:00+05:30'));

let passed = 0;
let failed = 0;
const ok = (name: string, cond: unknown, extra?: unknown) => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`not ok - ${name}${extra !== undefined ? ` :: ${JSON.stringify(extra)}` : ''}`); }
};
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const exists = (p: string) => existsSync(new URL(p, import.meta.url));
const code = (src: string) => src.split('\n').filter(l => !/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(l)).map(l => l.replace(/\/\/.*$/, '')).join('\n');

const SRC = new URL('..', import.meta.url).pathname;
const walk = (dir: string, out: string[] = []): string[] => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
};
const appFiles = walk(SRC).filter(f => !f.includes('/data/'));
const rel = (f: string) => f.slice(SRC.length);

// ───────────────────────────── I1 ─────────────────────────────
{
  ok('I1: the fake integrations file (fake ICEGATE / GST / AiSensy / Razorpay / "AI OCR" / e-mail) is deleted', !exists('../services/integrationsService.ts'));
  ok('I1: the unused testing-pack window (it called the fake integrations) is deleted', !exists('../components/common/TestingPackCenterModal.tsx'));
  const chains = read('../utils/automationChains.ts');
  ok('I1: executeShipmentCreationChain, calculateGST, calculateDemurrageDetention and processAIQuery are deleted',
    !/export function (executeShipmentCreationChain|calculateGST|calculateDemurrageDetention|processAIQuery)\b/.test(chains) && !/export function createInvoiceFromShipment|executeInvoiceCreationFromShipment\(/.test(chains));
  const deadNames = ['createInvoiceFromShipment', 'DEFAULT_FX_RATES', 'USD_TO_INR_RATE', 'deriveTrackingStatus', 'allocateDocNumberRpc', 'getDefaultFxRate', 'sendPasswordResetConfirmationEmail', 'exportManifests', 'lcRecords', 'marinePolicies', 'advanceFilings', 'blTemplates', 'repositioningJobs', 'eirRecords'];
  const hits = deadNames.flatMap(n => appFiles.filter(f => new RegExp(`\\b${n}\\b`).test(code(readFileSync(f, 'utf8')))).map(f => `${n} in ${rel(f)}`));
  ok('I1: no deleted name is still used anywhere in the app', hits.length === 0, hits);
  const login = read('../pages/auth/LoginPage.tsx');
  ok('I1 / I3: the password reset no longer claims a confirmation e-mail was dispatched', !/Confirmation email dispatched/.test(login) && !/sendPasswordResetConfirmationEmail/.test(code(login)));
}

// ───────────────────────────── I2 ─────────────────────────────
{
  const ctx = read('../context/AppContext.tsx');
  ok('I2: every seed(...) of sample records goes through the new-company gate', /const seed = <T,>\(demoRecords: T\[\]\): T\[\] => \(NEW_TENANT \? \[\] : demoRecords\);/.test(ctx));
  const mockUsers = appFiles.filter(f => !/AppContext\.tsx$|workspaceIsolation\.ts$|authService\.ts$|egm-filing\/data\//.test(f))
    .filter(f => /import[^;]*\bMOCK_[A-Z_]+[^;]*from/.test(readFileSync(f, 'utf8')))
    .map(rel);
  const allowed = ['pages/transport/TruckingJobsPage.tsx', 'egm-filing/hooks/useEgmManager.ts'];
  ok('I2: MOCK_ imports outside the data folder are only the gated ones (Trucking demoOnly, EGM manager default used by the demo company only)', mockUsers.every(f => allowed.includes(f)), mockUsers);
  ok('I2: Trucking sample rates are demo-only', /demoOnly\(MOCK_TRANSPORTER_RATES\)/.test(read('../pages/transport/TruckingJobsPage.tsx')));
  ok('I2: the EGM screen gives a new company no sample consignments', /initialConsignments=\{isNewTenantWorkspace\(\) \? \{\} : undefined\}/.test(read('../pages/manifests/ExportManifestPage.tsx')) && !/MOCK_EGM_CONSIGNMENTS/.test(read('../egm-filing/utils/icegateExport.ts')));
  const booking = read('../pages/shipments/CreateShipmentModal.tsx');
  ok('I2: the booking form lists equipment from the equipment master (no MOCK_EQUIPMENTS / MOCK_HS_CODES)', !/MOCK_EQUIPMENTS|MOCK_HS_CODES/.test(booking) && /EQUIPMENT_MASTER\.map/.test(booking));
  ok('I2: an HS description comes only from the full HS file (no built-in sample list)', hsDescription('69072100') === '' && resolveUsesOfProduct('', '69089090') === '' && !/MOCK_HS_CODES/.test(read('./usesOfProduct.ts')));
  ok('I2: a caller-given master still works', hsDescription('85076000', [{ code: '850760', desc: 'Lithium-ion accumulators' }]) === 'Lithium-ion accumulators');
  ok('I2: the HBL and SI screens load the full HS list', /loadHsList\(\)/.test(read('../pages/hbl/CreateHblModal.tsx')) && /loadHsList\(\)/.test(read('../pages/customs-cha/ShippingInstructionsPage.tsx')));
  const demoText = appFiles.filter(f => !/lclBoxes\.ts$|CustomerPortalPage\.tsx$/.test(f))
    .filter(f => /KRISHNA CERAMICS|Krishna Ceramics|98250 12345|98250 11492|AiSensy|AI OCR/.test(code(readFileSync(f, 'utf8'))))
    .map(rel);
  ok('I2: no sample customer name or sample phone number in the app code (outside the demo company\'s gated samples)', demoText.length === 0, demoText);
  ok('I2: the two gated samples left are demo-company only', /isNewTenant \? \[BLANK_LCL_BOX\] : DEMO_LCL_BOXES/.test(read('./lclBoxes.ts')) && /isNewCompany: isNewTenantWorkspace\(\)/.test(read('../pages/customer-portal/CustomerPortalPage.tsx')));
}

// ───────────────────────────── I3 ─────────────────────────────
{
  const ctx = read('../context/AppContext.tsx');
  ok('I3: every message the app makes is saved as a Draft', /status: msg\.status === 'Failed' \? 'Failed' : 'Draft',/.test(ctx));
  const sentWriters = appFiles.filter(f => !/\/types\//.test(f)).filter(f => /status: 'Sent'/.test(code(readFileSync(f, 'utf8')))).map(rel);
  ok('I3: no app code writes status "Sent"', sentWriters.length === 0, sentWriters);
  const igm = ctx.slice(ctx.indexOf('const sendIgmArrivalNotices = '), ctx.indexOf('const hydrateAndAutoParseSi = '));
  ok('I3: the IGM notice button saves drafts only (no line or notice marked sent, no "Mundra Port" text)', !/arrivalNoticeSent: true/.test(igm) && !/status: 'SENT'/.test(igm) && !/Mundra Port/.test(igm) && /status: 'Draft'/.test(igm));
  const im = read('../pages/manifests/ImportManifestPage.tsx');
  ok('I3: the IGM screen no longer says "Sent via WhatsApp" or "Arrival Notice Dispatched"', !/Sent via WhatsApp/.test(im) && !/Arrival Notice Dispatched/.test(im) && /sendIgmArrivalNotices\(selectedIgm\.id, c\.id\)/.test(im));
  const alert = ctx.slice(ctx.indexOf('const sendContainerWhatsAppAlert = '), ctx.indexOf('const saveCfsChargeToShipment = '));
  ok('I3 / R6: the container alert uses no made-up phone or "3 days overdue", and is a draft', !/98250|DAYS_OVERDUE: '3'/.test(alert) && /status: 'draft'/.test(alert) && !/WhatsApp Alert Sent/.test(alert));
  const cc = read('../pages/container-control/ContainerControlPage.tsx');
  ok('I3: the bulk alert toast no longer says "dispatched"', !/Bulk Alerts Dispatched/.test(cc) && /Alert drafts saved \(not sent\)/.test(cc));
  ok('I3: HBL issue / vessel delay / EGM draft toasts make no "queued / auto-notified" claim', !/WhatsApp dispatch queued/.test(ctx) && !/Shippers auto-notified/.test(ctx) && !/queued for ICEGATE filing/.test(ctx));
  ok('I3: Shipments "Send Updates" is shown disabled with the reason (it never sent anything)', !/notification queued/.test(read('../pages/shipments/ShipmentsPage.tsx')));
  ok('I3: an arrival-notice dispatch is logged as "Draft opened", not "Sent"', /status: 'Draft opened'/.test(ctx) && !/status: 'Sent' as any/.test(ctx));
}

// ───────────────────────────── R6: no Math.random for ids, numbers or references ─────────────────────────────
{
  const rnd = appFiles.filter(f => /Math\.random\(/.test(code(readFileSync(f, 'utf8')))).map(rel);
  ok('R6: no Math.random() left in the app code', rnd.length === 0, rnd);
  const a = newAuditEventId(); const b = newAuditEventId();
  ok('R6: audit event ids stay unique', a !== b && /^aud-\d+-\d+-/.test(a));
  ok('R6: the VGM weighbridge slip is never made up', !/WB-MUN-/.test(read('../pages/vgm/VgmPage.tsx')));
  ok('B6: party ids from Party Master and the quick-add form are UUIDs', /id: newRecordId\('party'\)/.test(read('../pages/parties/PartyMasterPage.tsx')) && /id: newRecordId\('party'\)/.test(read('../pages/rates-quotes/QuickTradePartyModal.tsx')));
}

setTestNow(null);
console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
