/**
 * Fix 10 — D14 MTO registration: status, expiry warning, final-HBL block.
 * Run: npx tsx src/lib/fix10-d14.test.ts
 */
import { mtoStatus, mtoExpired, canIssueFinalHblMto, mtoExpiryWarning } from './mtoRegistration';
import { readFileSync } from 'fs';
import { join } from 'path';

let passed = 0, failed = 0;
function ok(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
}
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const today = new Date(2026, 11, 25); // 25-Dec-2026

console.log('D14 — MTO status');
ok('no registration → state none', mtoStatus({}, today).state === 'none');
ok('far future → valid', mtoStatus({ mtoRegistrationNumber: 'MTO/1', mtoExpiryDate: '31-Dec-2027' }, today).state === 'valid');
ok('within 30 days → expiring', mtoStatus({ mtoRegistrationNumber: 'MTO/1', mtoExpiryDate: '10-Jan-2027' }, today).state === 'expiring');
ok('past date → expired', mtoStatus({ mtoRegistrationNumber: 'MTO/1', mtoExpiryDate: '01-Dec-2026' }, today).state === 'expired');
ok('number but no expiry → valid, not expired', mtoStatus({ mtoRegistrationNumber: 'MTO/1' }, today).state === 'valid');
ok('days to expiry computed', mtoStatus({ mtoExpiryDate: '10-Jan-2027' }, today).daysToExpiry === 16);

console.log('D14 — expiry / block / warning');
ok('expired helper true past date', mtoExpired({ mtoRegistrationNumber: 'M', mtoExpiryDate: '01-Dec-2026' }, today) === true);
ok('final HBL blocked when expired', canIssueFinalHblMto({ mtoRegistrationNumber: 'M', mtoExpiryDate: '01-Dec-2026' }, today).ok === false);
ok('final HBL allowed when valid', canIssueFinalHblMto({ mtoRegistrationNumber: 'M', mtoExpiryDate: '31-Dec-2027' }, today).ok === true);
ok('final HBL allowed when no MTO set at all', canIssueFinalHblMto({}, today).ok === true);
ok('warning text when expiring', /expires on 10-Jan-2027/.test(mtoExpiryWarning({ mtoRegistrationNumber: 'MTO/1', mtoExpiryDate: '10-Jan-2027' }, today)));
ok('no warning when valid and far off', mtoExpiryWarning({ mtoRegistrationNumber: 'MTO/1', mtoExpiryDate: '31-Dec-2027' }, today) === '');

console.log('D14 — wiring');
ok('FIRM_DETAILS carries the MTO fields', /mtoRegistrationNumber: ''/.test(read('src/data/mockData.ts')) && /mtoExpiryDate: ''/.test(read('src/data/mockData.ts')));
ok('Settings edits the MTO number and expiry', /data-mto-number/.test(read('src/pages/settings/SettingsPage.tsx')) && /data-mto-expiry/.test(read('src/pages/settings/SettingsPage.tsx')));
ok('HBL print shows the MTO line', /data-hbl-mto/.test(read('src/components/common/PrintModal.tsx')));
const hbl = read('src/pages/hbl/HblPage.tsx');
ok('final-HBL issue is gated on MTO', /canIssueFinalHblMto/.test(hbl) && /!mtoGate\.ok/.test(hbl));
ok('Dashboard shows the MTO warning', /data-mto-warning/.test(read('src/pages/dashboard/DashboardPage.tsx')));

console.log(`\nfix10-d14: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
