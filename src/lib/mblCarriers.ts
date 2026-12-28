/**
 * Fix 14 T2: the shipping lines a master BL can be recorded for: the standard list plus every line saved in the
 * company's own Party Master. Before this, a line that was not one of the 17 could not be chosen, and opening such a
 * BL for editing silently moved it to the first line of the list.
 */
import { canonicalCarrierKey, canonicalScac } from './carrierLabel';

export interface LineOption { name: string; scac: string }
export const NO_LINE: LineOption = { name: '', scac: '' };

export const STANDARD_LINES: LineOption[] = [
  { name: 'Mediterranean Shipping Company (MSC)', scac: 'MSCU' },
  { name: 'Maersk Line', scac: 'MAEU' },
  { name: 'CMA CGM', scac: 'CMDU' },
  { name: 'Hapag-Lloyd', scac: 'HLCU' },
  { name: 'Ocean Network Express (ONE)', scac: 'ONEY' },
  { name: 'COSCO Shipping Lines', scac: 'COSU' },
  { name: 'Evergreen Line', scac: 'EGLV' },
  { name: 'ZIM Integrated Shipping', scac: 'ZIMU' },
  { name: 'HMM (Hyundai Merchant Marine)', scac: 'HDMU' },
  { name: 'Yang Ming Marine Transport', scac: 'YMLU' },
  { name: 'OOCL (Orient Overseas Container Line)', scac: 'OOLU' },
  { name: 'PIL (Pacific International Lines)', scac: 'PCIU' },
  { name: 'Wan Hai Lines', scac: 'WHLC' },
  { name: 'X-Press Feeders', scac: 'XPRS' },
  { name: 'Gold Star Line', scac: 'GSLL' },
  { name: 'Emirates Shipping Line', scac: 'ESPU' },
  { name: 'SeaLead Shipping', scac: 'SLSL' },
];

const s = (v: unknown) => String(v ?? '').trim();

/** A real four-letter line code, or '' (our own party code such as "SAMP-MUM" is never shown as a line code). */
export function realLineCode(name?: string, code?: string): string {
  const c = canonicalScac(name, code);
  return /^[A-Z]{4}$/.test(c) ? c : '';
}

export function findLine(options: LineOption[], name?: string, code?: string): LineOption | undefined {
  const n = s(name);
  if (!n && !s(code)) return undefined;
  return options.find(o => n && o.name.toLowerCase() === n.toLowerCase())
    || options.find(o => n && canonicalCarrierKey(o.name, o.scac) === canonicalCarrierKey(n, s(code)))
    || (n ? undefined : options.find(o => o.scac && o.scac === s(code).toUpperCase()));
}

export function lineOptions(parties: any[] | undefined | null, current?: { name?: string; scac?: string } | null): LineOption[] {
  const out = [...STANDARD_LINES];
  const add = (name: string, code: string) => { if (name && !findLine(out, name, code)) out.push({ name, scac: realLineCode(name, code) }); };
  for (const p of parties || []) if (p && !p.deleted_at && !p.isSelf && p.type === 'Carrier') add(s(p.name), s(p.code));
  if (current) add(s(current.name), s(current.scac));
  return out;
}

const LINE_KEYS: Array<[RegExp, string]> = [
  [/MAERSK|\bMAE[RSU]\b|\bMSKU\b|\bMRKU\b/, 'MAEU'], [/\bMSC\b|MEDITERRANEAN|\bMEDU\b|\bMSCU\b/, 'MEDU'], [/\bCMA\b|\bCMDU\b|\bCMAU\b/, 'CMDU'],
  [/HAPAG|\bHLCU\b|\bHLXU\b/, 'HLCU'], [/\bONE\b|OCEAN\s+NETWORK\s+EXPRESS|\bONEY\b|\bONEU\b/, 'ONEY'], [/\bCOSCO\b|\bCOSU\b/, 'COSU'],
  [/EVERGREEN|\bEGLV\b|\bEGHU\b/, 'EGLV'], [/YANG\s*MING|\bYMLU\b/, 'YMLU'], [/\bZIM\b|\bZIMU\b/, 'ZIMU'], [/\bHMM\b|HYUNDAI|\bHDMU\b/, 'HDMU'],
  [/\bOOCL\b|ORIENT\s+OVERSEAS|\bOOLU\b/, 'OOLU'], [/\bPIL\b|PACIFIC\s+INTERNATIONAL\s+LINE|\bPCIU\b/, 'PCIU'], [/WAN\s*HAI|\bWHLC\b/, 'WHLC'],
  [/\bX-?PRESS\b|\bXPRS\b/, 'XPRS'], [/GOLD\s+STAR|\bGSLL\b/, 'GSLL'], [/EMIRATES\s+SHIPPING|\bESPU\b/, 'ESPU'], [/SEALEAD|\bSLSL\b/, 'SLSL'],
];

/**
 * Fix 14 T3: one key per shipping line, from its name or its code ("COSCO Shipping Lines" = "COSU"). The D&D rate match
 * used the first four letters of the name: a COSCO, Evergreen, Yang Ming, ZIM or HMM rate never fitted a box that carried
 * the name, "ONE" was found inside "Stone", and two lines starting with the same letters shared a rate.
 */
export function lineKey(nameOrCode?: string): string {
  const v = s(nameOrCode).toUpperCase();
  if (!v) return 'DEFAULT';
  return LINE_KEYS.find(([re]) => re.test(v))?.[1] || canonicalCarrierKey(v).toUpperCase() || v;
}
