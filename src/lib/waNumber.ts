/**
 * Fix 10 A7: never invent a WhatsApp number. The share modal is filled from the party's own WhatsApp / phone, or
 * left blank. This pure resolver is used by the HBL / MBL share buttons and tested.
 */
export function partyWhatsAppNumber(
  parties: Array<{ name?: string; whatsapp?: string; whatsappNumber?: string; phone?: string }>,
  name?: string,
): string {
  if (!name) return '';
  const target = name.trim().toLowerCase();
  if (!target) return '';
  const p = (parties || []).find(x => (x.name || '').trim().toLowerCase() === target);
  if (!p) return '';
  return String(p.whatsapp || p.whatsappNumber || p.phone || '').trim();
}

/** True when a string holds enough digits to open a wa.me chat (country + number). */
export function hasDialableWhatsApp(value?: string): boolean {
  return (value || '').replace(/[^0-9]/g, '').length >= 8;
}

/** Fix 14: the number is on the company's "no WhatsApp" list, however it was typed (+91, spaces, 10 digits). */
export function isWaOptedOut(list: unknown[] | undefined | null, phone?: string): boolean {
  const last10 = (v: unknown) => String(v ?? '').replace(/[^0-9]/g, '').slice(-10);
  const d = last10(phone);
  return d.length >= 8 && (list || []).some(n => last10(n) === d);
}
