/**
 * Round 11c (F6): Settings > Integrations only says "Connected" when credentials were saved for that connector.
 * The app has no screen that stores gateway credentials yet, so Tally, WhatsApp, ICEGATE, Razorpay and EDI all
 * read "Not connected". The UPI link is not a gateway: it only needs a UPI id on the primary bank account.
 */
export type IntegrationKey = 'tally' | 'whatsapp' | 'icegate' | 'razorpay' | 'edi' | 'upi';

export interface IntegrationRow {
  key: IntegrationKey;
  name: string;
  desc: string;
  status: 'Not connected' | 'Connected' | 'Configured' | 'Set UPI in Bank tab';
  connected: boolean;
}

/** `saved` holds the credentials a company has stored per connector, e.g. { whatsapp: { apiKey: '…' } }. */
export function buildIntegrationRows(
  saved: Partial<Record<IntegrationKey, { apiKey?: string; token?: string; username?: string; password?: string } | undefined>> | null | undefined,
  upiId?: string | null
): IntegrationRow[] {
  const hasCreds = (k: IntegrationKey) => {
    const c = saved?.[k];
    return Boolean(c && (String(c.apiKey || '').trim() || String(c.token || '').trim() || (String(c.username || '').trim() && String(c.password || '').trim())));
  };
  const gate = (key: IntegrationKey, name: string, desc: string): IntegrationRow => ({
    key, name, desc, connected: hasCreds(key), status: hasCreds(key) ? 'Connected' : 'Not connected',
  });
  return [
    gate('tally', 'Tally Prime', 'Not connected. Voucher files can still be downloaded from Reports and imported into Tally by hand.'),
    gate('whatsapp', 'WhatsApp Business API', 'Not connected. Messages can be opened in WhatsApp on your own phone or computer; nothing is sent from the app.'),
    gate('icegate', 'ICEGATE Customs EDI', 'Not connected. EGM / IGM files can be downloaded and uploaded to the ICEGATE portal by hand.'),
    gate('razorpay', 'Razorpay Collections', 'Not connected. Payments are recorded by hand against the invoice.'),
    gate('edi', 'Carrier EDI', 'Not connected. No EDI messages are received or sent.'),
    {
      key: 'upi', name: 'UPI QR Remittance Link', desc: 'Makes a upi:// link from the primary bank account UPI id',
      connected: Boolean(String(upiId || '').trim()), status: String(upiId || '').trim() ? 'Configured' : 'Set UPI in Bank tab',
    },
  ];
}
