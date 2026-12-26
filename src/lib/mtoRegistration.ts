/**
 * Fix 10 D14: DG Shipping MTO (Multimodal Transport Operator) registration.
 * One shared helper for: the HBL print line, the dashboard expiry warning (30 days out), and the block on
 * issuing a final HBL once the registration has expired. Nothing is invented — blank fields mean "not set".
 */
import { parseStandardDate } from '../utils/systemClock';

export interface MtoFirm {
  mtoRegistrationNumber?: string;
  mtoExpiryDate?: string;
}

export type MtoState = 'none' | 'valid' | 'expiring' | 'expired';

export interface MtoStatus {
  number: string;
  expiry: string;           // the raw stored expiry (display string), '' when not set
  hasNumber: boolean;
  hasExpiry: boolean;
  state: MtoState;
  daysToExpiry: number | null; // whole days from `today` to expiry (negative once expired); null when no expiry
}

const WARN_DAYS = 30;

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function mtoStatus(firm: MtoFirm | null | undefined, today: Date = new Date()): MtoStatus {
  const number = String(firm?.mtoRegistrationNumber || '').trim();
  const expiry = String(firm?.mtoExpiryDate || '').trim();
  const hasNumber = number.length > 0;
  const hasExpiry = expiry.length > 0;

  let daysToExpiry: number | null = null;
  if (hasExpiry) {
    const exp = parseStandardDate(expiry);
    if (!isNaN(exp.getTime())) {
      const ms = startOfDay(exp).getTime() - startOfDay(today).getTime();
      daysToExpiry = Math.round(ms / 86400000);
    }
  }

  let state: MtoState = 'none';
  if (hasNumber || hasExpiry) {
    if (daysToExpiry === null) state = 'valid';           // a number but no / unreadable expiry — treat as valid, not expired
    else if (daysToExpiry < 0) state = 'expired';
    else if (daysToExpiry <= WARN_DAYS) state = 'expiring';
    else state = 'valid';
  }

  return { number, expiry, hasNumber, hasExpiry, state, daysToExpiry };
}

export function mtoExpired(firm: MtoFirm | null | undefined, today: Date = new Date()): boolean {
  return mtoStatus(firm, today).state === 'expired';
}

/** Whether a final HBL may be issued under the MTO rule, with a reason when it may not. */
export function canIssueFinalHblMto(firm: MtoFirm | null | undefined, today: Date = new Date()): { ok: boolean; reason: string } {
  const s = mtoStatus(firm, today);
  if (s.state === 'expired') {
    return { ok: false, reason: `MTO registration ${s.number || ''} expired on ${s.expiry}. Renew it in Settings > Firm Identity before issuing a final HBL.`.replace(/\s+/g, ' ').trim() };
  }
  return { ok: true, reason: '' };
}

/** The dashboard banner message 30 days before expiry (and after), or '' when nothing to warn about. */
export function mtoExpiryWarning(firm: MtoFirm | null | undefined, today: Date = new Date()): string {
  const s = mtoStatus(firm, today);
  if (s.state === 'expiring') return `MTO registration ${s.number} expires on ${s.expiry} (${s.daysToExpiry} day${s.daysToExpiry === 1 ? '' : 's'} left). Renew it in Settings > Firm Identity.`;
  if (s.state === 'expired') return `MTO registration ${s.number} expired on ${s.expiry}. You cannot issue a final HBL until it is renewed (Settings > Firm Identity).`;
  return '';
}
