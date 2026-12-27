/**
 * Fix 10 D8: read the fields out of an uploaded shipping document (text PDF or Excel) with the SAME deterministic
 * rules the SI parser uses — no AI, nothing sent anywhere (R-f), nothing invented (R-c). A field that is not written
 * in the file shows "not found", never a guess. A scanned image / scanned PDF has no text, so we ask the user to type.
 */
import { extractShippingInstructionFromText } from './siExtractor';

export interface DocField {
  key: string;
  label: string;
  value: string;
  found: boolean;
}

/** The labelled found/not-found list for the Document Vault "Read fields" panel. */
export function documentFieldsFromText(raw: string): DocField[] {
  const r = extractShippingInstructionFromText(String(raw || ''));
  const f = r.fields;
  const containersText = r.containers.length > 0
    ? r.containers.map(c => [c.containerNumber, c.sealNumber, c.sizeType].filter(Boolean).join(' / ')).join('; ')
    : '';
  const rows: Array<{ key: string; label: string; value: string }> = [
    { key: 'bookingRef', label: 'B/L / Booking no', value: f.bookingRef.value || '' },
    { key: 'shipperName', label: 'Shipper', value: f.shipperName.value || '' },
    { key: 'consigneeName', label: 'Consignee', value: f.consigneeName.value || '' },
    { key: 'notifyParty', label: 'Notify party', value: f.notifyParty.value || '' },
    { key: 'vesselVoyage', label: 'Vessel / Voyage', value: f.vesselVoyage.value || '' },
    { key: 'pol', label: 'Port of loading', value: f.pol.value || '' },
    { key: 'pod', label: 'Port of discharge', value: f.pod.value || '' },
    { key: 'cargoDescription', label: 'Cargo description', value: f.cargoDescription.value || '' },
    { key: 'hsCode', label: 'HS code', value: f.hsCode.value || '' },
    { key: 'packageCount', label: 'Packages', value: f.packageCount.value || '' },
    { key: 'grossWeightKg', label: 'Gross weight (kg)', value: f.grossWeightKg.value ? String(f.grossWeightKg.value) : '' },
    { key: 'equipmentSummary', label: 'Equipment', value: f.equipmentSummary.value || '' },
    { key: 'containers', label: 'Containers / seals', value: containersText },
    { key: 'shipperGstin', label: 'Shipper GSTIN', value: f.shipperGstin.value || '' },
    { key: 'shipperIec', label: 'Shipper IEC', value: f.shipperIec.value || '' },
  ];
  return rows.map(row => ({ ...row, found: Boolean(row.value && row.value.trim()) }));
}

/** How many fields were actually found (for the "N of M fields found" line; no percentage claim). */
export function docFieldsFoundCount(fields: DocField[]): number {
  return fields.filter(f => f.found).length;
}
