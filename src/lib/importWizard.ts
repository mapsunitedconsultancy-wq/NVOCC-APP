/**
 * Round 11c fix 4 (H7): the booking wizard on an IMPORT only offers inbound sailings, shows no export cutoffs and adds only
 * import charge lines from its presets. The Sailing Hub never lists a sailing that loads and discharges at the same port.
 */
import { isSamePort } from './importRoute';

type SailingLeg = { polCode?: string | null; polName?: string | null; podCode?: string | null; podName?: string | null; status?: string };

const INDIAN_CODE = /^IN[A-Z0-9]{3}$/i;
const isIndianLeg = (code?: string | null, name?: string | null): boolean =>
  INDIAN_CODE.test(String(code || '').trim()) || /\bindia\b/i.test(String(name || ''));

/** A sailing that loads and discharges at the same port (e.g. Mundra to Mundra) is never listed. */
export function isSameLegSailing(s: SailingLeg): boolean {
  const pol = String(s.polCode || '').trim() || String(s.polName || '').trim();
  const pod = String(s.podCode || '').trim() || String(s.podName || '').trim();
  if (!pol || !pod) return false;
  return isSamePort(pol, pod) || isSamePort(String(s.polName || ''), String(s.podName || '')) && Boolean(String(s.polName || '').trim());
}

export function visibleSailings<T extends SailingLeg>(sailings: T[] | undefined | null): T[] {
  return (sailings || []).filter(s => !isSameLegSailing(s));
}

/** inbound = discharges at an Indian port after loading abroad; outbound = loads at an Indian port. */
export function sailingDirection(s: SailingLeg): 'inbound' | 'outbound' | 'unknown' {
  const polIn = isIndianLeg(s.polCode, s.polName);
  const podIn = isIndianLeg(s.podCode, s.podName);
  if (podIn && !polIn) return 'inbound';
  if (polIn && !podIn) return 'outbound';
  return 'unknown';
}

/** The sailings the wizard offers: open ones, never same-port, and on an import only inbound ones. */
export function sailingsForJob<T extends SailingLeg>(sailings: T[] | undefined | null, jobType: string | undefined): T[] {
  const open = visibleSailings(sailings).filter(s => s.status !== 'CLOSED');
  if (String(jobType || '').toLowerCase() === 'import') return open.filter(s => sailingDirection(s) === 'inbound');
  return open.filter(s => sailingDirection(s) !== 'inbound');
}

export interface PresetLine {
  chargeCode: string;
  chargeName: string;
  category: 'Ocean Freight' | 'THC' | 'Documentation' | 'CFS' | 'Misc';
  currency: 'USD' | 'INR';
}

/** Import charge lines for the three presets: names only, the amounts are typed by the user (no tariff is invented). */
export function importPresetLines(preset: 'europe_fcl' | 'gulf_fcl' | 'lcl_cfs', originCode: string, podCode: string): PresetLine[] {
  const lane = [originCode, podCode].filter(Boolean).join(' -> ');
  if (preset === 'lcl_cfs') {
    return [
      { chargeCode: 'LCL', chargeName: `LCL Ocean Freight (per CBM)${lane ? ` (${lane})` : ''}`, category: 'Ocean Freight', currency: 'USD' },
      { chargeCode: 'CFS', chargeName: `CFS De-stuffing & Handling${podCode ? ` (${podCode})` : ''}`, category: 'CFS', currency: 'INR' },
      { chargeCode: 'DO', chargeName: 'Delivery Order Fee', category: 'Documentation', currency: 'INR' },
    ];
  }
  return [
    { chargeCode: 'BAS', chargeName: `Ocean Freight${lane ? ` (${lane})` : ''}`, category: 'Ocean Freight', currency: 'USD' },
    { chargeCode: 'THC-D', chargeName: `Destination Terminal Handling${podCode ? ` (${podCode})` : ''}`, category: 'THC', currency: 'INR' },
    { chargeCode: 'DO', chargeName: 'Delivery Order Fee', category: 'Documentation', currency: 'INR' },
    { chargeCode: 'DOC', chargeName: 'Import Documentation Fee', category: 'Documentation', currency: 'INR' },
  ];
}
