/** Fix 13 F3: who gets the daily status report and how often (Party Master). Small, so Party Master stays light. */
import { getSystemDateISO } from '../utils/systemClock';

type Rec = Record<string, any>;
export type DsrFrequency = 'daily' | 'weekly' | 'off';
export const DSR_FREQUENCY_LABEL: Record<DsrFrequency, string> = { daily: 'Daily', weekly: 'Weekly (Monday)', off: 'Off' };
export const dsrFrequencyOf = (p: Rec | null | undefined): DsrFrequency => (p?.dsrFrequency === 'daily' || p?.dsrFrequency === 'weekly' ? p.dsrFrequency : 'off');
/** "Prepare all": daily parties every day, weekly parties on Mondays (India). */
export const dsrDueToday = (p: Rec, now: Date): boolean => { const f = dsrFrequencyOf(p); return f === 'daily' || (f === 'weekly' && new Date(`${getSystemDateISO(now)}T00:00:00Z`).getUTCDay() === 1); };
export const dsrEmailList = (raw: unknown): string[] => [...new Set(String(raw ?? '').split(/[,;\s]+/).filter(Boolean))];
export const badDsrEmails = (raw: unknown): string[] => dsrEmailList(raw).filter(e => !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(e));
