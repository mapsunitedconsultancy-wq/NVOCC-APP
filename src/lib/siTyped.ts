import { resolveUsesOfProduct } from './usesOfProduct';
/**
 * Round 11c (C7): a Shipping Instruction typed into a form (no paste needed).
 * The typed values go straight into their own fields. The "original" text is just those same values as labelled lines,
 * so the screen's original-text panel is never empty and the same parser reads it back to the same answer.
 */
export interface TypedSiInput {
  shipperName: string;
  consigneeName: string;
  pol: string;
  pod: string;
  cargoDescription: string;
  hsCode: string;
  /** B1: prefilled from the HS code description when empty */
  usesOfProduct?: string;
  packageCount: string;
  grossWeightKg: string;
  equipmentSummary: string;
  vesselVoyage: string;
}

export function blankTypedSi(): TypedSiInput {
  return { shipperName: '', consigneeName: '', pol: '', pod: '', cargoDescription: '', hsCode: '', packageCount: '', grossWeightKg: '', equipmentSummary: '', vesselVoyage: '' };
}

export function typedSiProblems(si: TypedSiInput): string[] {
  const out: string[] = [];
  if (!si.shipperName.trim()) out.push('Shipper');
  if (!si.consigneeName.trim()) out.push('Consignee');
  if (!si.pol.trim()) out.push('Port of loading');
  if (!si.pod.trim()) out.push('Port of discharge');
  return out;
}

export function buildTypedSi(si: TypedSiInput): { rawContent: string; parsedData: Record<string, any> } {
  const t = (v: string) => v.trim();
  const weight = Number(String(si.grossWeightKg).replace(/,/g, ''));
  const lines = [
    ['Shipper', si.shipperName], ['Consignee', si.consigneeName], ['POL', si.pol], ['POD', si.pod],
    ['Cargo', si.cargoDescription], ['HS Code', si.hsCode], ['Uses of Product', si.usesOfProduct || ''], ['Packages', si.packageCount],
    ['Gross Weight', Number.isFinite(weight) && weight > 0 ? `${weight} KG` : ''],
    ['Equipment', si.equipmentSummary], ['Vessel', si.vesselVoyage],
  ].filter(([, v]) => t(String(v)) !== '').map(([k, v]) => `${k}: ${t(String(v))}`);
  return {
    rawContent: lines.join('\n'),
    parsedData: {
      shipperName: t(si.shipperName) || undefined,
      consigneeName: t(si.consigneeName) || undefined,
      pol: t(si.pol) || undefined,
      pod: t(si.pod) || undefined,
      cargoDescription: t(si.cargoDescription) || undefined,
      hsCode: t(si.hsCode) || undefined,
      usesOfProduct: t(si.usesOfProduct || '') || resolveUsesOfProduct('', si.hsCode).toUpperCase() || undefined,
      packageCount: t(si.packageCount) || undefined,
      grossWeightKg: Number.isFinite(weight) && weight > 0 ? weight : undefined,
      equipmentSummary: t(si.equipmentSummary) || undefined,
      vesselVoyage: t(si.vesselVoyage) || undefined,
    },
  };
}
