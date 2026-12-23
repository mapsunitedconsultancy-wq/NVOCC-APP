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
  subsidiaryRisk?: string;
  packingGroup: PackingGroup | '';
  flashPoint?: string;
  netQuantityKg: number;
  grossWeightKg: number;
  emsNumber: string;
  packageCount: string;
  packageKind: string;
  emergencyContact: string;
}

/** Field Guide Fix 4: EmS codes only, e.g. "F-E, S-E" (F-[A-J], S-[A-Z]). */
export function isValidEmsCode(ems: string): boolean {
  return /^F-[A-J]\s*,\s*S-[A-Z]$/i.test(String(ems || '').trim());
}

/** Field Guide 14e: Classes 2, 7 and Class 1 may omit packing group; all other classes (or blank class) require I/II/III. */
export function isPackingGroupExempt(imdgClass: string): boolean {
  const clean = String(imdgClass || '').trim();
  if (!clean) return false;
  const base = clean.replace(/^Class\s+/i, '').split(/[\s(]/)[0];
  return base === '2' || base.startsWith('2.') || base === '7' || base === '1' || base.startsWith('1.');
}

/** Field Guide 14f: Numeric closed-cup flash point is required when class is 3 or subsidiary risk is 3. */
export function isFlashPointRequired(imdgClass: string, subsidiaryRisk?: string): boolean {
  const cls = String(imdgClass || '').trim().replace(/^Class\s+/i, '');
  const sub = String(subsidiaryRisk || '').trim();
  return /^3\b/.test(cls) || /\(\s*3\s*\)/.test(cls) || /^3\b/.test(sub);
}

export function dgFormProblems(f: DgFormValues): string[] {
  const out: string[] = [];
  if (!/^UN\d{4}$/.test(f.unNumber.trim().toUpperCase())) out.push('UN number (UNxxxx)');
  if (!f.properShippingName.trim()) out.push('Proper shipping name');
  if (!f.imdgClass.trim()) out.push('IMDG class');
  if (!f.packingGroup && !isPackingGroupExempt(f.imdgClass)) out.push('Packing group');
  if (isFlashPointRequired(f.imdgClass, f.subsidiaryRisk)) {
    const fp = String(f.flashPoint || '').trim();
    if (!fp || !/-?\d+(?:\.\d+)?/.test(fp) || /^n\/a$/i.test(fp)) {
      out.push('Flash point (°C c.c.)');
    }
  }
  if (!(Number(f.netQuantityKg) > 0)) out.push('Net quantity (KG)');
  if (!(Number(f.grossWeightKg) > 0)) out.push('Gross mass (KG)');
  if (Number(f.netQuantityKg) > 0 && Number(f.grossWeightKg) > 0 && Number(f.netQuantityKg) > Number(f.grossWeightKg)) {
    out.push('Net mass must be <= Gross mass');
  }
  if (!f.emsNumber.trim()) {
    out.push('EmS');
  } else if (!isValidEmsCode(f.emsNumber)) {
    out.push('EmS code (F-[A-J], S-[A-Z], e.g. F-E, S-E)');
  }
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

/**
 * Fix 9 (A3): the Dangerous Goods record made from a hazardous quote. ONLY what the person typed is copied (UN number, class,
 * packing group, flash point, proper shipping name, gross weight, packages text) plus the company's own phone when it is set.
 * Every other field stays empty and the record is a draft that still needs its DG details. Nothing is made up.
 */
export function dgStubFromQuote(q: {
  id: string;
  quoteNumber: string;
  unNumber?: string;
  dgClass?: string;
  packingGroup?: string;
  flashPoint?: string;
  properShippingName?: string;
  grossWeightKg?: number;
  packagesText?: string;
  firmPhone?: string;
}) {
  const t = (v: unknown) => String(v ?? '').trim();
  const pg = t(q.packingGroup).toUpperCase();
  return {
    id: q.id,
    shipmentId: q.quoteNumber,
    hblNumber: `RFQ-${q.quoteNumber}`,
    unNumber: t(q.unNumber),
    properShippingName: t(q.properShippingName),
    imdgClass: t(q.dgClass),
    packingGroup: (pg === 'I' || pg === 'II' || pg === 'III' ? pg : '') as 'I' | 'II' | 'III' | '',
    flashPoint: t(q.flashPoint),
    marinePollutant: false,
    segregationGroup: '',
    emsNumber: '',
    status: 'DGD Drafted' as const,
    netQuantityKg: 0,
    grossWeightKg: Number(q.grossWeightKg) > 0 ? Number(q.grossWeightKg) : 0,
    packageType: t(q.packagesText),
    emergencyContact: t(q.firmPhone),
    consigneeNotice: '',
  };
}

/** Fix 9 (A3): the toast after the draft is made. No "undefined", no invented UN number. */
export function dgStubToastText(stub: { unNumber: string; imdgClass: string; shipmentId: string }): string {
  const what = [stub.unNumber, stub.imdgClass].filter(Boolean).join(' / ') || 'hazardous cargo';
  return `Draft DG record for ${what} (${stub.shipmentId}). Needs DG details before the DGD can print.`;
}
