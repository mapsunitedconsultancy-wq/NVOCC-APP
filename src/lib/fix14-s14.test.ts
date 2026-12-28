/** Fix 14 S14: where a person lands after signing in, and what they see while the company's data loads. */
import { spawnSync } from 'node:child_process';
import { fillMissingFields } from './recordShape';
import { landingPathAfterSignIn, openingScreen, signUpInProgress, targetAfterSignIn } from './signInLanding';
let passed = 0, failed = 0;
const ok = (n: string, c: unknown, x?: unknown) => { if (c) { passed++; console.log(`ok - ${n}`); } else { failed++; console.log(`not ok - ${n} :: ${JSON.stringify(x)}`); } };
const route = (view: string, param?: string) => JSON.stringify({ view, param });

ok('staff land on the dashboard', landingPathAfterSignIn('/login', null, 'operations') === '/dashboard');
ok('a customer lands on the portal', landingPathAfterSignIn('/login', null, 'customer') === '/customer-portal');
ok('the page first asked for wins', landingPathAfterSignIn('/login', route('shipments', 'AL-260001'), 'operations') === '/shipments/AL-260001');
ok('a saved sign-in or unknown page is never a target', ['login', 'register', 'not_found'].every(v => targetAfterSignIn(route(v), 'finance').view === 'dashboard'));
ok('an unreadable note opens the first page', targetAfterSignIn('{oops', 'sales').view === 'dashboard');
ok('a sign-up or a deep link is left where it is', landingPathAfterSignIn('/register', null, 'super_admin') === undefined && landingPathAfterSignIn('/hbl', null, 'super_admin') === undefined);
ok('the site root counts as the sign-in page', landingPathAfterSignIn('/', null, 'super_admin') === '/dashboard' && landingPathAfterSignIn('/login/', null, 'super_admin') === '/dashboard');

const base = { registrationComplete: false, signUpInProgress: false, role: 'super_admin', ownsCompany: true, companyDataLoaded: true };
ok('a complete company opens the app at once', openingScreen({ ...base, registrationComplete: true, companyDataLoaded: false }) === 'app');
ok('while the data is on its way: loading, never the company form', openingScreen({ ...base, companyDataLoaded: false }) === 'loading' && openingScreen({ ...base, role: 'operations', ownsCompany: false, companyDataLoaded: false }) === 'loading');
ok('the owner of a company with no GSTIN fills it in', openingScreen(base) === 'company_form');
ok('staff of a company with no profile yet still get in', ['operations', 'finance', 'sales', 'custom_night_desk'].every(role => openingScreen({ ...base, role, ownsCompany: false }) === 'app'));
ok('a customer login never sees the company form', openingScreen({ ...base, role: 'customer', ownsCompany: false }) === 'app' && openingScreen({ ...base, role: 'customer', ownsCompany: true }) === 'app');
ok('a sign-up in progress always continues its form', openingScreen({ ...base, registrationComplete: true, signUpInProgress: true }) === 'company_form');
ok('the staged sign-up note is read safely', signUpInProgress('{"onboardingCompleted":false}') && !signUpInProgress('{"onboardingCompleted":true}') && !signUpInProgress(null) && !signUpInProgress('{bad'));

// ── a patchy record never takes a page down ──
const whole = { id: 'J1', shippingLine: undefined, containers: [{ id: 'c', containerNumber: 'A', equipmentType: "20'GP", sealNumber: '', vgmMethod: '', vgmCertifier: '', vgmDate: '', currentLocation: '', status: '', freeTimeExpiry: '' }] } as any;
const snap: any = { shipments: [whole], hbls: [{ id: 'h' }], shippingInstructions: [{ id: 's', siNumber: 'SI1' }], invoices: [{ id: 'i', grandTotal: 5, lineItems: [{ id: 'l', amount: 5 }] }], parties: [{ id: 'p', name: null }], waRules: { a: 1 } };
const filled = fillMissingFields(snap);
ok('missing text becomes blank, missing lists become empty', filled.hbls[0].shipperName === '' && Array.isArray(filled.hbls[0].freightCharges) && filled.shippingInstructions[0].senderName === '' && filled.parties[0].name === '' && filled.invoices[0].lineItems[0].description === '');
ok('a missing nested record is there but empty', JSON.stringify(filled.shippingInstructions[0].parsedData) === '{}');
ok('numbers, ids and optional fields are never invented', !('grossWeightKg' in filled.hbls[0]) && filled.hbls[0].id === 'h' && !('fpodName' in filled.hbls[0]) && !('totalWeightKg' in (filled.mbls?.[0] || {})) && !('containers' in filled.hbls[0]));
ok('nothing that was typed is changed', filled.invoices[0].grandTotal === 5 && filled.shipments[0].containers[0] === whole.containers[0] && filled.waRules === snap.waRules);
const twice = fillMissingFields(filled);
ok('a complete copy is returned as the very same object (never seen as an edit)', twice === filled);
ok('an empty company is left alone', JSON.stringify(fillMissingFields({})) === '{}');
const check = spawnSync('node', ['scripts/build-record-shape.mjs', '--check'], { encoding: 'utf8' });
ok('the list of fields is up to date with the record types', check.status === 0, check.stderr);

console.log(`\n${passed} passed, ${failed} failed`); if (failed) process.exit(1);
