import { formatDateStandard } from '../utils/systemClock';
import { jobStatusLabel } from './jobStatusMove';

/**
 * Round 11c fix 5 (G8): the audit trail keeps every row, but a data-safety row reads in plain words.
 * Fix 14 N5: so does every other row. Older versions wrote code names ("UPDATE_STAGE", "Updated fields: cyCutoff");
 * the rows are never changed, only the way they are shown. Settings > Audit Log and the job's History share this.
 */
export const SAVE_BLOCKED_TEXT = 'Save blocked: someone else changed this record first';

export function isSaveRefusedRow(action?: string | null): boolean {
  return /save\s+refused/i.test(String(action || ''));
}

const ACTION_WORDS: Record<string, string> = {
  'Payment Received Chain': 'Recorded receipt', UPDATE_STAGE: 'Moved box', BLOCKED_STAGE: 'Box move blocked', STAGE_OVERRIDE: 'Moved box past a check', RECORD_EIR: 'Recorded EIR', REGISTER_CONTAINER: 'Added box', WHATSAPP_ALERT_DRAFT: 'Prepared free-time message',
  DO_RELEASE_BLOCKED: 'DO release blocked', DO_RELEASE_WAIVER: 'DO released without proof', DO_GATE_OVERRIDE_BLOCKED: 'DO override blocked', DO_VALIDITY_EXTENDED: 'Extended DO validity', MANAGER_CREDIT_OVERRIDE_DO: 'DO released over the credit limit', BLOCKED_DO_ACCESS_ATTEMPT: 'DO blocked',
  BLOCKED_CREDIT_HOLD: 'Blocked by credit hold', CREDIT_HOLD_RELEASED: 'Released credit hold', MARK_AS_SAILED: 'Marked sailed', CREATED_DGD: 'Created DG declaration', MANIFEST_OVERRIDE: 'Changed manifest text', RESET_MANIFEST_OVERRIDE: 'Reset manifest text',
  'Updated Shipment': 'Updated job', 'Deleted Shipment': 'Deleted job', 'Ingested Shipping Instruction': 'Received SI', 'Updated Shipping Instruction': 'Updated SI', 'Submitted VGM': 'Recorded VGM', 'Booked Vendor Bill': 'Added vendor bill',
};

/** The action label shown for a row (the row itself is kept). */
export function plainAuditAction(action?: string | null): string {
  if (isSaveRefusedRow(action)) return 'Save blocked';
  const a = String(action ?? '').trim();
  if (ACTION_WORDS[a]) return ACTION_WORDS[a]!;
  return /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/.test(a) ? a.charAt(0) + a.slice(1).toLowerCase().replace(/_/g, ' ') : a;
}

const FIELD_WORDS: Record<string, string> = {
  etd: 'ETD', eta: 'ETA', atd: 'sailed on (ATD)', ata: 'arrived on (ATA)', roe: 'exchange rate (ROE)', cyCutoff: 'gate-in cut-off', siCutoff: 'SI cut-off', vgmCutoff: 'VGM cut-off', docCutoff: 'document cut-off', customsCutoff: 'customs cut-off',
  polCode: 'POL code', polName: 'POL', podCode: 'POD code', podName: 'POD', fpodCode: 'final port code', fpodName: 'final port', hblNo: 'HBL no.', hblNumber: 'HBL no.', mblNo: 'MBL no.', mblNumber: 'MBL no.', bookingNo: 'booking no.', referenceNo: 'our reference',
  hsCode: 'HS code', grossWeight: 'gross weight', netWeight: 'net weight', volumeCbm: 'CBM', packagesCount: 'packages', cargoDescription: 'cargo', vesselName: 'vessel', voyageNumber: 'voyage', voyageNo: 'voyage', carrierName: 'line', carrierScac: 'line code',
  shipperName: 'shipper', consigneeName: 'consignee', notifyPartyName: 'notify party', containers: 'boxes', containerNumbers: 'boxes', charges: 'charges', sbNumber: 'shipping bill no.', shippingBillNumber: 'shipping bill no.', leoDate: 'LEO date', igmNumber: 'IGM no.', beNumber: 'BE no.',
  totalRevenueINR: 'sell total', totalCostINR: 'buy total', marginINR: 'profit', marginPercent: 'margin %', actualArrival: 'arrival date', emptyPickupDate: 'empty pick-up date', emptyReturnDate: 'empty return date', gateOutDate: 'gate-out date', assignedTo: 'handled by',
};
/** "cyCutoff" -> "gate-in cut-off"; an unknown name is split into words, never shown as code. */
export function plainFieldName(key: string): string {
  const k = String(key || '').trim(); if (FIELD_WORDS[k]) return FIELD_WORDS[k]!;
  return k.replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').split(' ').map(w => (/^[A-Z0-9]{2,}$/.test(w) ? w : w.toLowerCase())).join(' ').replace(/\bid\b/, 'link').replace(/\bINR\b/, '(₹)').trim();
}
/** Fields the app keeps for itself: they say nothing to a person. */
const QUIET = /^(updatedAt|updated_at|createdAt|created_at|statusFlag|statusLabel|statusSource|events|id|version|isSeed|firmUpdatedAt|lastUpdated)$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const plainValue = (key: string, raw: string): string => {
  const v = raw.trim();
  if (!v || v === 'undefined' || v === 'null' || v === '—') return '—';
  if (v === 'true') return 'Yes'; if (v === 'false') return 'No';
  if (key === 'status' && /^[a-z_]+$/.test(v)) return jobStatusLabel(v) || v;
  if (DAY.test(v)) return formatDateStandard(v);
  if (/^[[{]/.test(v)) return '';   // a list or a record: "changed" says enough
  return v;
};

export interface FieldChange { field: string; label: string; from: string; to: string }
const pairs = (text?: string | null): Map<string, string> => {
  const out = new Map<string, string>(); let last = '';
  for (const part of String(text || '').split(' | ')) { const m = part.match(/^([A-Za-z_][A-Za-z0-9_]*): ([\s\S]*)$/) || part.match(/^([A-Za-z_][A-Za-z0-9_]*):()$/); if (m) { last = m[1]!; out.set(last, m[2]!); } else if (last) out.set(last, `${out.get(last)} | ${part}`); else return new Map(); }
  return out;
};
/** The fields an edit row changed, in plain words. [] when the row has no old / new pairs. */
export function auditFieldChanges(row: { oldValue?: string | null; newValue?: string | null }): FieldChange[] {
  const before = pairs(row.oldValue), after = pairs(row.newValue); const out: FieldChange[] = [];
  for (const field of new Set([...before.keys(), ...after.keys()])) {
    if (QUIET.test(field)) continue;
    const from = plainValue(field, before.get(field) ?? ''), to = plainValue(field, after.get(field) ?? '');
    if (from === to && from !== '') continue;
    out.push({ field, label: plainFieldName(field), from, to });
  }
  return out;
}
const changeText = (c: FieldChange) => (c.from && c.to ? `${c.label}: ${c.from} → ${c.to}` : `${c.label} changed`);
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** The detail text shown for a row. Pass the row's old / new values to have them read out field by field. */
export function plainAuditDetails(action: string | null | undefined, details: string, values?: { oldValue?: string | null; newValue?: string | null }, keep: (c: FieldChange) => boolean = () => true): string {
  if (isSaveRefusedRow(action)) return `${SAVE_BLOCKED_TEXT}. The latest data was loaded again; please repeat your change.`;
  details = String(details ?? '').replace(/\bMETHOD_1\b/g, 'Method 1 (weighbridge)').replace(/\bMETHOD_2\b/g, 'Method 2 (calculated)');
  const text = details.trim(); const list = text.match(/^(.*?)\b(?:Updated|Fields updated)[^:]*:\s*([A-Za-z0-9_]+(?:, [A-Za-z0-9_]+)*)$/);
  if (!values) return details;
  const changes = auditFieldChanges(values).filter(keep);
  if (list) {
    const lead = (list[1] || '').replace(/[·\s]+$/, '');
    const named = changes.length ? changes.map(changeText).join('; ') : list[2]!.split(', ').filter(k => !QUIET.test(k)).map(k => ({ field: k, label: plainFieldName(k), from: '', to: '' })).filter(keep).map(c => c.label).join(', ');
    return [lead, named ? cap(changes.length ? named : `Changed ${named}`) : 'Saved'].filter(Boolean).join(' · ');
  }
  if (changes.length) return [text, changes.map(changeText).join('; ')].filter(Boolean).join(' · ');
  const o = String(values.oldValue || '').trim(), n = String(values.newValue || '').trim();
  return (o || n) && !pairs(o).size && !pairs(n).size && !(text.includes(o || '\u0000') && text.includes(n || '\u0000')) ? `${text}${text ? ' · ' : ''}${o || '—'} → ${n || '—'}` : text;
}
