/**
 * Fix 14 T3: what kind of charge a line is, and who pays it. Pure.
 * The job form saved every first line as "Ocean Freight, billed to the shipper", also a delivery order charge on an
 * import job, so the arrival notice told the importer there was nothing to pay.
 */
import type { ChargeItem } from '../types';

type Category = ChargeItem['category'];

/** The category that the code / name says (delivery order, THC, customs ...); the saved one when they say nothing. */
export function chargeCategoryOf(code: unknown, name: unknown, saved: Category = 'Misc'): Category {
  const c = String(code || '').trim().toUpperCase();
  const n = String(name || '').toLowerCase();
  if (/^(BAS|OFT|OFR|IOFT|BAF|CAF|LSS|ISPS|LCL)$/.test(c) || /ocean freight|sea freight|bunker|\bbaf\b|\bcaf\b/.test(n)) return 'Ocean Freight';
  if (/THC/.test(c) || /\bthc\b|terminal handling/.test(n)) return 'THC';
  if (/\bvgm\b/.test(n) || c === 'VGM') return 'VGM';
  if (/delivery order|\bdo (fee|charge)|document|b\/l|\bhbl\b|\bmbl\b|bill of lading|telex|manifest|\begm\b|\bigm\b/.test(n) || /^(DO|IDO|DOC)$/.test(c)) return 'Documentation';
  if (/customs|clearance|\bcha\b/.test(n)) return 'Customs';
  if (/\bcfs\b|stuff|ground rent|palleti|\bseal\b/.test(n) || c === 'CFS') return 'CFS';
  if (/transport|haulage|trucking|drayage/.test(n) || c === 'TRP') return 'Transport';
  return saved;
}

/** Who pays: Collect = consignee. On an import job the importer also pays every local charge; prepaid freight stays with the shipper. */
export function chargePayer(jobType: unknown, line: { chargeCode?: unknown; chargeName?: unknown; category?: Category; paymentTerm?: unknown }): 'shipper' | 'consignee' {
  if (line.paymentTerm === 'Collect') return 'consignee';
  if (String(jobType || '') !== 'Import') return 'shipper';
  return chargeCategoryOf(line.chargeCode, line.chargeName, line.category) === 'Ocean Freight' ? 'shipper' : 'consignee';
}
