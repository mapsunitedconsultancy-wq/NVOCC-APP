/**
 * Fix 9 C17 (W5): a charge line is quantity x rate on a basis.
 *
 *  - One basis list for the booking wizard, the job's charges and the quote lines.
 *  - The quantity fills from the job (number of 20' / 40' boxes, HBLs, CBM, weight) and stays editable.
 *  - amount = quantity x rate. The saved `amount` keeps meaning the line total, so job P&L, invoices and reports read it
 *    unchanged.
 *  - Old lines without a basis read as "Per shipment, qty 1" and keep their saved amount (nothing is rewritten).
 */
import { teuOfEquipment } from '../utils/equipmentMaster';

type Rec = Record<string, any>;

export const CHARGE_BASES = [
  'Per shipment',
  "Per container 20'",
  "Per container 40'",
  'Per container (any)',
  'Per B/L',
  'Per CBM',
  'Per tonne',
  'Per KG',
  'Per day',
  // Fix 16 1.2: per TEU (20' = 1, 40' and 45' = 2, the one TEU rule teuOfEquipment)
  'Per TEU',
] as const;
export type ChargeBasis = (typeof CHARGE_BASES)[number];

/** Old quote basis words map onto the list (display only; a saved quote line is not rewritten). */
/** Fix 16: a basis counted per box (one reader; the price finder and rate requests use it) */
export const isContainerBasis = (b: ChargeBasis | string) => b === 'Per container (any)' || b === "Per container 20'" || b === "Per container 40'" || b === 'Per TEU';

export function normalizeBasis(b: unknown): ChargeBasis {
  const s = String(b ?? '').trim();
  if ((CHARGE_BASES as readonly string[]).includes(s)) return s as ChargeBasis;
  switch (s) {
    case 'Per Container': return 'Per container (any)';
    case 'Per BL': return 'Per B/L';
    case 'Per CBM': return 'Per CBM';
    case 'Per Lot': return 'Per shipment';
    default: return 'Per shipment';
  }
}

export interface ChargeJobFacts {
  /** equipment types, one entry per box (e.g. "40'HC") */
  boxes: string[];
  hblCount: number;
  cbm: number;
  weightKg: number;
}

const is20 = (t: string) => /^\s*20/.test(t);
const is40 = (t: string) => /^\s*4[05]/.test(t);

/** The job facts a quantity is filled from. */
export function jobChargeFacts(job: Rec | undefined, hblCount = 0): ChargeJobFacts {
  const boxes: string[] = (job?.containers || []).map((c: Rec) => String(c.equipmentType || c.containerType || ''));
  return {
    boxes,
    hblCount: Math.max(hblCount, job?.hblNo ? 1 : 0),
    cbm: Number(job?.volumeCbm) || 0,
    weightKg: Number(job?.grossWeight) || 0,
  };
}

/** Quote equipment rows ({ containerType, qty }) as job facts. */
export function quoteChargeFacts(quote: Rec | undefined): ChargeJobFacts {
  const rows: Rec[] = Array.isArray(quote?.equipmentRows) && quote!.equipmentRows.length > 0
    ? quote!.equipmentRows
    : [{ containerType: quote?.containerType || '', qty: Number(quote?.containerCount) || 0 }];
  const boxes: string[] = [];
  rows.forEach(r => { for (let i = 0; i < (Number(r.qty) || 0); i++) boxes.push(String(r.containerType || '')); });
  return { boxes, hblCount: 1, cbm: Number(quote?.volumeCbm || quote?.cbm) || 0, weightKg: Number(quote?.grossWeightKg || quote?.grossWeight) || 0 };
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** The quantity a basis fills from the job (the user can change it). Per day starts at 1 (days are typed). */
export function quantityForBasis(basis: ChargeBasis, f: ChargeJobFacts): number {
  switch (basis) {
    case "Per container 20'": return f.boxes.filter(is20).length;
    case "Per container 40'": return f.boxes.filter(is40).length;
    case 'Per container (any)': return f.boxes.length;
    case 'Per B/L': return Math.max(1, f.hblCount);
    case 'Per CBM': return round3(f.cbm);
    case 'Per tonne': return round3(f.weightKg / 1000);
    case 'Per KG': return round3(f.weightKg);
    case 'Per day': return 1;
    case 'Per TEU': return f.boxes.reduce((t, b) => t + teuOfEquipment(b), 0);
    default: return 1;
  }
}

export const lineAmount = (qty: unknown, rate: unknown) => Math.round((Number(qty) || 0) * (Number(rate) || 0) * 100) / 100;

/** A saved line read with its basis: old lines are "Per shipment, qty 1" at their saved amount. */
export function lineBasisOf(line: Rec): { basis: ChargeBasis; quantity: number; unitRate: number; amount: number; legacy: boolean } {
  const amount = Number(line?.amount) || 0;
  if (!line?.basis) return { basis: 'Per shipment', quantity: 1, unitRate: amount, amount, legacy: true };
  const quantity = Number(line.quantity ?? line.qty);
  const q = Number.isFinite(quantity) ? quantity : 1;
  const unitRate = Number(line.unitRate ?? (q ? amount / q : amount));
  return { basis: normalizeBasis(line.basis), quantity: q, unitRate, amount, legacy: false };
}

/** The unit printed on an invoice line for a basis. */
export function unitForBasis(basis: ChargeBasis): string {
  switch (basis) {
    case "Per container 20'": return "CNTR 20'";
    case "Per container 40'": return "CNTR 40'";
    case 'Per container (any)': return 'CNTR';
    case 'Per B/L': return 'BL';
    case 'Per CBM': return 'CBM';
    case 'Per tonne': return 'TONNE';
    case 'Per KG': return 'KG';
    case 'Per day': return 'DAY';
    case 'Per TEU': return 'TEU';
    default: return 'Shipment';
  }
}

const SHORT: Record<ChargeBasis, string> = {
  'Per shipment': 'shipment',
  "Per container 20'": "20'",
  "Per container 40'": "40'",
  'Per container (any)': 'container',
  'Per B/L': 'B/L',
  'Per CBM': 'CBM',
  'Per tonne': 'tonne',
  'Per KG': 'KG',
  'Per day': 'day',
  'Per TEU': 'TEU',
};

const num = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 3 });

/** "2 x 40' @ USD 1,200" (the quote PDF and the line hint). */
export function basisText(basis: unknown, qty: unknown, currency: string, rate: unknown): string {
  const b = normalizeBasis(basis);
  return `${num(Number(qty) || 0)} x ${SHORT[b]} @ ${currency} ${num(Number(rate) || 0)}`;
}

/** The invoice line for a job charge: quantity, unit and rate from the basis; old lines keep today's rule. */
export function invoiceLineFromCharge(ch: Rec, containerCount: number): { quantity: number; unit: string; rate: number } {
  if (ch?.basis) {
    const lb = lineBasisOf(ch);
    const total = Number(ch.sellRate ?? ch.amount ?? 0);
    return { quantity: lb.quantity, unit: unitForBasis(lb.basis), rate: lb.quantity ? Math.round((total / lb.quantity) * 100) / 100 : total };
  }
  const unit = ch?.unit || 'Job';
  const chAmt = Number(ch?.sellRate ?? ch?.amount ?? 0);
  const qty = String(unit).toUpperCase().includes('CNTR') || String(unit).toUpperCase().includes('CONTAINER') ? Math.max(1, containerCount || 1) : 1;
  return { quantity: qty, unit, rate: qty > 1 ? Number((chAmt / qty).toFixed(2)) : chAmt };
}
