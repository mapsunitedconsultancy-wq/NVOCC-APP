/**
 * Fix 14 T2: what the rate builder may fill in by itself on a quote. Before this it took the first sailing of any route,
 * gave every shipping line 14 free days (MSC 10) and wrote "Weekly", and those invented figures were saved, printed and
 * carried on to the job and the House BL. Now: only a sailing of this lane that is still open, only the free days of the
 * company's own D&D tariff, otherwise the box stays empty for the person to fill in.
 */
import { canonicalCarrierKey } from './carrierLabel';
import { resolveDdTariff, type CompanyDdTariff } from './ddTariffs';
import { lineOptions, findLine } from './mblCarriers';
import { QUOTE_CARRIERS } from '../utils/quotationHelpers';
import { findMatchingSailing } from './voyageReadiness';

type Rec = Record<string, any>;
const code = (value: unknown, text: unknown) => (String(value || '').trim() || String(text || '').match(/\(([A-Z]{5})\)/)?.[1] || '').toUpperCase();

/** The sailing already named on the quote, else the next open sailing of the same POL, POD and line. */
export function sailingForQuote<T extends Rec>(quote: Rec, sailings: T[], todayIso: string): T | undefined {
  const live = (sailings || []).filter(s => s && !s.deleted_at);
  const named = findMatchingSailing(live as any, quote.vesselName, quote.voyageNo) as T | undefined;
  if (named || String(quote.vesselName || '').trim()) return named;
  const pol = code(quote.polCode, quote.pol); const pod = code(quote.podCode, quote.pod);
  if (!pol || !pod) return undefined;
  const line = String(quote.selectedCarrier || '').trim();
  return live
    .filter(s => s.polCode === pol && s.podCode === pod && s.status !== 'CLOSED' && s.status !== 'SAILED' && String(s.etd || '') >= todayIso
      && (!line || canonicalCarrierKey(s.carrierName) === canonicalCarrierKey(line)))
    .sort((a, b) => String(a.etd).localeCompare(String(b.etd)))[0];
}

/** Free days at destination from the company's own D&D tariff for this line, port and box; null when it has none. */
export function tariffFreeDays(p: { line?: string; podCode?: string; pod?: string; equipment?: string; parties?: Rec[]; tariffs?: CompanyDdTariff[] }): number | null {
  if (!String(p.line || '').trim()) return null;
  const scac = findLine(lineOptions(p.parties as any), p.line)?.scac || p.line;
  for (const direction of ['Import', 'Import Detention'] as const) {
    const t = resolveDdTariff({ lineOrScac: scac, portCode: code(p.podCode, p.pod), equipmentType: p.equipment, direction, companyTariffs: p.tariffs });
    if (t.hasRate) return t.freeDays;
  }
  return null;
}

/** The lines a quote can name: the usual ones, the company's own carriers, and the one already on the quote. */
export function quoteLineOptions(parties: Rec[] | undefined, current?: string): string[] {
  const byKey = new Map<string, string>();
  const add = (n: unknown) => { const t = String(n || '').trim(); const k = canonicalCarrierKey(t); if (t && k && !byKey.has(k)) byKey.set(k, t); };
  if (current) add(current);
  QUOTE_CARRIERS.forEach(add);
  (parties || []).filter(x => x && x.type === 'Carrier' && !x.deleted_at && !x.isSelf).forEach(x => add(x.name));
  return [...byKey.values()].sort((a, b) => a.localeCompare(b));
}

/** The people who may sign a quote: active staff, never a customer login or a removed one. */
export function quoteSignerOptions<T extends Rec>(users: T[], isCustomer: (u: T) => boolean): T[] {
  return (users || []).filter(u => u && u.name && !u.deleted_at && u.status !== 'inactive' && !isCustomer(u));
}
