/**
 * Round 11c (C12): the Dangerous Goods Declaration form.
 *
 *  - No packing group is preselected: the person (or the UN substance table) chooses it.
 *  - No made-up net weight, EmS code or package type: what is not entered stays blank and is asked for.
 *  - EmS and the package count / kind are their own fields.
 */
export type PackingGroup = 'I' | 'II' | 'III';

export interface DgFormValues {
  unNumber: string;
  properShippingName: string;
  imdgClass: string;
  packingGroup: PackingGroup | '';
  netQuantityKg: number;
  grossWeightKg: number;
  emsNumber: string;
  packageCount: string;
  packageKind: string;
  emergencyContact: string;
}

export function dgFormProblems(f: DgFormValues): string[] {
  const out: string[] = [];
  if (!/^UN\d{4}$/.test(f.unNumber.trim().toUpperCase())) out.push('UN number (UNxxxx)');
  if (!f.properShippingName.trim()) out.push('Proper shipping name');
  if (!f.imdgClass.trim()) out.push('IMDG class');
  if (!f.packingGroup) out.push('Packing group');
  if (!(Number(f.netQuantityKg) > 0)) out.push('Net quantity (KG)');
  if (!(Number(f.grossWeightKg) > 0)) out.push('Gross mass (KG)');
  if (!f.emsNumber.trim()) out.push('EmS');
  if (!(Number(String(f.packageCount).replace(/,/g, '')) > 0)) out.push('Package count');
  if (!f.packageKind.trim()) out.push('Package type');
  if (!f.emergencyContact.trim()) out.push('24-hour emergency phone');
  return out;
}

/** "80 STEEL DRUMS" */
export function dgPackageText(count: string | number, kind: string): string {
  const n = Number(String(count).replace(/,/g, ''));
  const k = String(kind || '').trim().toUpperCase();
  if (!(n > 0)) return k;
  return `${n.toLocaleString('en-IN')} ${k}`.trim();
}
