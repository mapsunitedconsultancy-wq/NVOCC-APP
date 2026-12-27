/**
 * Fix 10 — D5 (WhatsApp ready-to-switch-on) + D11 (Email drafts). Run: npx tsx src/lib/fix10-d5d11.test.ts
 */
import { waDigits, waMeLink, mailtoLink, buildEmailDraft, notConnectedWhatsApp, notConnectedEmail } from './messagingAdapter';
import { readFileSync } from 'fs';
import { join } from 'path';

let passed = 0, failed = 0;
function ok(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
}
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

console.log('D5/D11 — phone + links');
ok('10-digit number gets 91', waDigits('98250 12345') === '919825012345');
ok('empty number → empty', waDigits('') === '');
ok('wa.me link built when number present', waMeLink('9825012345', 'hi').startsWith('https://wa.me/919825012345?text='));
ok('wa.me link empty when no number', waMeLink('', 'hi') === '');
const mt = mailtoLink({ to: 'a@b.com', cc: 'c@d.com', subject: 'S & T', body: 'line1\nline2' });
ok('mailto keeps @ in recipient', mt.startsWith('mailto:a@b.com?'));
ok('mailto encodes subject', mt.includes('subject=S%20%26%20T'));
ok('mailto carries cc + body', mt.includes('cc=c%40d.com') && mt.includes('body=line1%0Aline2'));

console.log('D5/D11 — email draft builder (no invented figures)');
const d = buildEmailDraft('invoice', { docNumber: 'MT/26-27/0001', partyName: 'Tapi Chem', amountText: '₹1,18,000.00', dueDateText: '25-Dec-2026', fromName: 'Mapstesting', signature: 'Ops Desk' });
ok('invoice subject', d.subject === 'Tax Invoice MT/26-27/0001');
ok('invoice body names amount + due', d.body.includes('₹1,18,000.00') && d.body.includes('25-Dec-2026'));
ok('body carries From + signature', d.body.includes('Mapstesting') && d.body.includes('Ops Desk'));
const an = buildEmailDraft('arrival_notice', { docNumber: 'HBL1', partyName: 'X', fromName: 'Co', signature: '' });
ok('missing vessel shows dash not invented', an.body.includes('Vessel / Voyage: —'));

console.log('D5/D11 — provider stubs never connect (R-f)');
ok('whatsapp stub not connected', notConnectedWhatsApp.connected === false);
ok('email stub not connected', notConnectedEmail.connected === false);

(async () => {
  const wa = await notConnectedWhatsApp.sendWhatsApp('booking', '9825012345', {});
  const em = await notConnectedEmail.sendEmail({ to: 'a@b.com', subject: 's', body: 'b' });
  ok('whatsapp stub returns Not connected', wa.ok === false && wa.status === 'Not connected');
  ok('email stub returns Not connected', em.ok === false && em.status === 'Not connected');

  console.log('D5/D11 — wiring');
  ok('EmailDraftModal exists', /data-email-draft/.test(read('src/components/common/EmailDraftModal.tsx')));
  ok('invoice has Email', /data-email-invoice/.test(read('src/pages/invoicing/InvoicingPage.tsx')));
  ok('statement has Email', /data-email-statement/.test(read('src/pages/invoicing/InvoicingPage.tsx')));
  ok('quote email opens mailto (not a fake send)', /handleOpenQuoteEmail/.test(read('src/pages/rates-quotes/QuotationPipelinePage.tsx')) && /Open in mail app/.test(read('src/pages/rates-quotes/QuotationPipelinePage.tsx')));
  ok('arrival notice opens mailto/wa.me', /mailtoLink/.test(read('src/pages/arrival-notices/ArrivalNoticePage.tsx')) && /waMeLink/.test(read('src/pages/arrival-notices/ArrivalNoticePage.tsx')));
  ok('DO has Email', /data-email-do/.test(read('src/pages/delivery-orders/DeliveryOrderPage.tsx')));
  ok('D&D reminder has Email', /data-email-dd/.test(read('src/pages/container-control/ContainerControlPage.tsx')));
  ok('Settings has email From name + signature', /data-email-from-name/.test(read('src/pages/settings/SettingsPage.tsx')) && /data-email-signature\b/.test(read('src/pages/settings/SettingsPage.tsx')));
  ok('WhatsApp hub status is Not Configured / connect in Settings', /Not Configured/.test(read('src/pages/communication/CommunicationHubPage.tsx')));

  console.log(`\nfix10-d5d11: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
})();
