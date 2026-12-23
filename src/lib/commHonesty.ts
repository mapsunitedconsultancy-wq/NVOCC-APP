/**
 * Round 11c fix 5 (F3): the Communication Hub never claims a message went out when no gateway is connected.
 * No WhatsApp or e-mail gateway is configured in this app, so every message is a saved draft: "Not sent (simulation)".
 */
export const COMM_GATEWAY_CONNECTED = false;

export function commGatewayLabel(connected: boolean = COMM_GATEWAY_CONNECTED): string {
  return connected ? 'Gateway: Connected' : 'Gateway: Not connected';
}

/** The status shown for a message: with no gateway, anything that is not a failure reads "Not sent (simulation)". */
export function commStatusLabel(status?: string | null, connected: boolean = COMM_GATEWAY_CONNECTED): string {
  const s = String(status || '').trim();
  if (s === 'Failed') return 'Failed';
  if (!connected) return 'Not sent (simulation)';
  return s || 'Sent';
}

/** A message body without test references such as "(Ref: SWIFT-TEST-MT0004)" (R-b). */
export function cleanCommBody(body?: string | null): string {
  return String(body ?? '')
    .replace(/\s*[(\[]?\s*Ref:?\s*[A-Z0-9]*-?TEST[-A-Z0-9_]*\s*[)\]]?/gi, '')
    // Fix 9 E9: an old message saved with an empty reference "(Ref: )" shows without it
    .replace(/\s*[(\[]\s*Ref:?\s*[)\]]/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
