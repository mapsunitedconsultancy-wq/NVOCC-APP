/**
 * Fix 14 S1/S9/R1: links and messages a customer receives. One secure tracking link everywhere, "Copied!" only when it is
 * true, no made-up facts and no button that only pretends.   Run: npx tsx src/lib/fix14-links.test.ts
 */
import fs from 'node:fs'; import path from 'node:path';
import { applyTrackingLinks } from './trackingLinks'; import { copyText } from './copyText'; import { executePaymentReceivedChain, executeVesselDelayChain } from '../utils/automationChains'; import { fillWhatsAppTemplate, WHATSAPP_ALERT_TEMPLATES } from '../data/container-control/whatsappTemplates';
let passed = 0; let failed = 0; const ok = (n: string, c: unknown, x?: unknown) => { if (c) { passed++; console.log(`ok - ${n}`); } else { failed++; console.log(`not ok - ${n}${x !== undefined ? ` :: ${JSON.stringify(x).slice(0, 400)}` : ''}`); } };
const files: string[] = []; const walk = (d: string) => fs.readdirSync(d, { withFileTypes: true }).forEach(e => { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.tsx?$/.test(e.name) && !/\.test\.ts$|mock|v4DemoData|ebmsData/.test(e.name)) files.push(p); }); walk('src');
const src = files.map(f => [f, fs.readFileSync(f, 'utf8')] as const); const having = (re: RegExp, except: string[] = []) => src.filter(([f, t]) => re.test(t) && !except.some(x => f.endsWith(x))).map(([f]) => f);

ok('copying goes through one function', having(/clipboard\.writeText/, ['lib/copyText.ts']).length === 0, having(/clipboard\.writeText/, ['lib/copyText.ts']));
ok('no page builds a /tracking/ link from a job number', having(/origin\}?[`'"+ ]*\/(tracking|track|ccontrol)\//, ['lib/useTrackingLink.ts']).length === 0, having(/origin\}?[`'"+ ]*\/(tracking|track|ccontrol)\//, ['lib/useTrackingLink.ts']));
ok('the staff-only container page is never put in a message', having(/origin[^\n]{0,20}\/ccontrol\//).length === 0);
ok('no button claims a WhatsApp gateway, a schedule or a bulk send', having(/Send via Business API|Bulk Sailing|\[SCHEDULED |Verified Business<|PDF Stamped/).length === 0, having(/Send via Business API|Bulk Sailing|\[SCHEDULED |Verified Business<|PDF Stamped/));
ok('no made-up container, berth or reference offered in a message', having(/'Container: MSKU2345671'|Mundra APSEZ Berth 2|LUT Reference Ready/).length === 0);

const t = 'Dear {party}, booked. Track: {{firm.tracking_url}}/{job}';
ok('with an address and a code: the link ends in the code', applyTrackingLinks(t, 'https://x.test/tracking', 'abc') === 'Dear {party}, booked. Track: https://x.test/tracking/abc');
ok('no address or no code: no link and no "Track:"', ['', 'https://x.test/tracking'].every((b, i) => !/Track|x\.test|\{\{/.test(applyTrackingLinks(t, b, i ? '' : 'abc'))));
const withLink = WHATSAPP_ALERT_TEMPLATES.filter(x => x.templateBody.includes('{{TRACKING_LINK}}')); ok('container messages: the link line is left out when there is no link', withLink.length > 0 && withLink.every(x => { const out = fillWhatsAppTemplate(x.id, { TRACKING_LINK: '' }); return !/Track|TRACKING/.test(out) && /https:\/\/a\.test/.test(fillWhatsAppTemplate(x.id, { TRACKING_LINK: 'https://a.test/tracking/c' })); }));

const delay = executeVesselDelayChain('MV Test', 2, '05-Jan-2027', [{ id: 'J-1', shipperName: 'Alpha', podName: 'Jebel Ali' } as any], 'Asha');
ok('a delay message gives no invented reason and no dead link', !/congestion|\/tracking\//.test(JSON.stringify(delay)) && /J-1/.test(delay.alertMessages[0].body) && delay.alertMessages[0].status === 'Draft', delay.alertMessages[0]?.body);
const paid = executePaymentReceivedChain({ invoiceNumber: 'I-1', grandTotal: 100, amountPaid: 0, billToPartyName: 'Alpha' } as any, 100, 'NEFT', '', 'Asha', 0);
ok('the payment steps claim only what happened', !/PDF generated|queued|UTR: \)/.test(paid.actions.join()) && /not sent/.test(paid.actions.join()), paid.actions);

// copyText: true only when the text is on the clipboard
const g = globalThis as any; const set = (nav: any, doc: any) => { Object.defineProperty(g, 'navigator', { value: nav, configurable: true }); Object.defineProperty(g, 'document', { value: doc, configurable: true }); };
const docWith = (result: boolean | 'throw') => ({ execCommand: () => { if (result === 'throw') throw new Error('no'); return result; }, createElement: () => ({ setAttribute() {}, style: {}, select() {}, remove() {} }), body: { appendChild() {} }, activeElement: null });
let got = ''; set({ clipboard: { writeText: async (x: string) => { got = x; } } }, undefined); ok('copy allowed: true and the text is there', (await copyText('hello')) === true && got === 'hello');
set({ clipboard: { writeText: async () => { throw new Error('denied'); } } }, docWith(true)); ok('refused, but the older way works: true', (await copyText('x')) === true);
set({ clipboard: { writeText: async () => { throw new Error('denied'); } } }, docWith(false)); ok('refused both ways: false, no crash', (await copyText('x')) === false);
set({}, docWith('throw')); ok('no clipboard at all: false, no crash', (await copyText('x')) === false);
console.log(`\n${passed} passed, ${failed} failed`); if (failed) process.exit(1);
