/**
 * Fix 11 B6 / R6: the id of every new record is a random UUID (crypto.randomUUID). An id is never a document number
 * (the number lives in its own field: invoiceNumber, hblNumber, ...) and never made with Math.random(), so two people
 * creating records at the same moment can never produce the same id, and a merge can never mistake one record for
 * another. An optional prefix keeps ids readable in the audit log ("pay-3f2a…").
 */
export function newRecordId(prefix?: string): string {
  const c: any = (globalThis as any).crypto;
  let uuid = '';
  if (c && typeof c.randomUUID === 'function') uuid = c.randomUUID();
  else if (c && typeof c.getRandomValues === 'function') {
    const b = new Uint8Array(16);
    c.getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
    uuid = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  } else {
    throw new Error('This browser cannot make secure record ids (crypto is missing).');
  }
  return prefix ? `${prefix}-${uuid}` : uuid;
}
