/**
 * Fix 9 C15 (X6): a detention / demurrage invoice drafted from the D&D clock.
 *
 *  - The clocks are the SAME computeDnD results Container Control shows (one per kind: import demurrage + import detention, or
 *    export detention). Nothing here works out a new charge.
 *  - One invoice line per tariff band: "Import detention MSCU1234567: 18-Dec to 22-Dec-2026, 5 days x ₹2,500.00"
 *    (quantity = days, rate = band rate, unit "day").
 *  - Chargeable day n falls on the free-time expiry date + n days. Fix 11 E6: the start day is day 1 and a day counts once it is
 *    complete, so the last day billed is the day before the empty return (or yesterday while the box is out).
 *  - Fix 11 E6: with combined import free time (the default) an import box has ONE clock (arrival -> empty return).
 *  - Days already billed are never billed again: the box is billed up to the latest "to" date of its D&D invoices that are not
 *    cancelled. Cancelling a D&D invoice frees its days again (the date is read from the invoices, so it moves back at once).
 *  - Nothing is created automatically: the draft opens in the normal Create Invoice form for a person to check and save.
 */
import type { CompanyDdTariff, ImportFreeTimeMode, UnifiedDnDResult } from './ddTariffs';
import { computeDnD, getImportFreeTimeMode, NO_DD_USD_RATE_MESSAGE } from './ddTariffs';
import { candidates, rememberText } from './listIndex';
import { defaultBillToPartyIds, isImportJob } from './importBilling';

type Rec = Record<string, any>;

export type DdClockLabel = 'Import demurrage' | 'Import detention' | 'Import free time' | 'Export detention';

export interface DdBillingClock {
  label: DdClockLabel;
  result: UnifiedDnDResult;
}

export interface DdBillLine {
  label: DdClockLabel;
  fromIso: string;
  toIso: string;
  days: number;
  rate: number;
  amount: number;
  description: string;
}

const normBoxText = rememberText(s => s.replace(/\s+/g, '').toUpperCase());
const normBox = (s: unknown) => normBoxText(String(s ?? ''));

const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseIso = (iso: string): Date | null => {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
};
export const addDaysIso = (iso: string, n: number): string => {
  const d = parseIso(iso);
  if (!d) return '';
  d.setDate(d.getDate() + n);
  return isoOf(d);
};
const diffDays = (fromIso: string, toIso: string): number => {
  const a = parseIso(fromIso); const b = parseIso(toIso);
  if (!a || !b) return 0;
  return Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86_400_000);
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dShort = (iso: string) => { const d = parseIso(iso); return d ? `${String(d.getDate()).padStart(2, '0')}-${MONTHS[d.getMonth()]}` : '—'; };
const dFull = (iso: string) => { const d = parseIso(iso); return d ? `${dShort(iso)}-${d.getFullYear()}` : '—'; };
/** "18-Dec to 22-Dec-2026" (the year once when both dates share it) */
export const periodText = (fromIso: string, toIso: string) =>
  fromIso.slice(0, 4) === toIso.slice(0, 4) ? `${dShort(fromIso)} to ${dFull(toIso)}` : `${dFull(fromIso)} to ${dFull(toIso)}`;

/**
 * Invoices that bill D&D for this box (cancelled ones excluded: their days are free again).
 * B8: a container number is reused across jobs, so when a shipmentId is given we match on BOTH the box and the
 * job — billing the same box on a new job must not read as "already billed" from an earlier job.
 */
export function ddInvoicesFor(invoices: Rec[], containerNumber: string, shipmentId?: string): Rec[] {
  const box = normBox(containerNumber);
  if (!box) return [];
  const sid = shipmentId ? String(shipmentId) : '';
  return candidates(invoices, 'ddBox', i => [normBox(i.ddContainerNumber)], [box]).filter(i =>
    i && i.status !== 'Cancelled' && i.invoiceType !== 'Credit Note' && normBox(i.ddContainerNumber) === box && i.ddTo &&
    // Fix 11 C10: this job's invoices only; an old D&D invoice with no job link still counts (never bill a day twice)
    (!sid || !String(i.shipmentId || '').trim() || String(i.shipmentId) === sid)
  );
}

/** The last day already billed for this box (ISO), '' when nothing is billed. */
export function ddBilledUpTo(invoices: Rec[], containerNumber: string, shipmentId?: string): string {
  return ddInvoicesFor(invoices, containerNumber, shipmentId).map(i => String(i.ddTo).slice(0, 10)).sort().pop() || '';
}

export type DdClockKind = 'demurrage' | 'detention' | 'combined';

/** Fix 11 E7: the clock a bill line belongs to. */
export function ddClockKindOf(label: string): DdClockKind {
  if (/combined|free time/i.test(label)) return 'combined';
  return /demurrage/i.test(label) ? 'demurrage' : 'detention';
}

/**
 * Fix 11 E7 / C10: the last day already billed for ONE clock of this box on THIS job. An invoice that says which clock
 * it billed (ddClockKind / ddClockTo) counts for that clock only; an old D&D invoice (saved before this) counts for every
 * clock of the box, as it did.
 */
export function ddBilledUpToClock(invoices: Rec[], containerNumber: string, shipmentId: string | undefined, kind: DdClockKind): string {
  return ddInvoicesFor(invoices, containerNumber, shipmentId)
    .map(i => {
      const perClock = i.ddClockTo && typeof i.ddClockTo === 'object' ? i.ddClockTo[kind] : undefined;
      if (perClock) return String(perClock).slice(0, 10);
      if (i.ddClockTo && typeof i.ddClockTo === 'object') return '';
      if (i.ddClockKind) return i.ddClockKind === kind ? String(i.ddTo).slice(0, 10) : '';
      return String(i.ddTo).slice(0, 10);
    })
    .filter(Boolean)
    .sort()
    .pop() || '';
}

/** The clocks a box can be billed for, from the same computeDnD the screens use. */
export function ddBillingClocks(
  row: Rec,
  shipments: Rec[],
  companyTariffs: CompanyDdTariff[] | undefined,
  opts: { sailings?: Rec[]; today?: Date; importFreeTimeMode?: ImportFreeTimeMode } = {},
): DdBillingClock[] {
  const job = (shipments || []).find(s => String(s.id).toUpperCase() === String(row.shipmentId || '').toUpperCase());
  const imp = job ? isImportJob(job) : row.direction === 'Import';
  const run = (direction: 'Import Demurrage' | 'Import Detention' | 'Export Detention') =>
    computeDnD(row.shipmentId, {
      shipments: shipments as any,
      managedContainers: [row as any],
      containerNumber: row.containerNumber,
      companyTariffs,
      sailings: opts.sailings,
      today: opts.today,
      lineOrScac: row.carrierScac || row.carrierName || undefined,
      direction,
      importFreeTimeMode: opts.importFreeTimeMode,
    });
  // Fix 11 E6: combined import free time = one clock (asking for both kinds would bill the same days twice)
  if (imp && (opts.importFreeTimeMode || getImportFreeTimeMode()) === 'combined') return [{ label: 'Import free time', result: run('Import Demurrage') }];
  return imp
    ? [{ label: 'Import demurrage', result: run('Import Demurrage') }, { label: 'Import detention', result: run('Import Detention') }]
    : [{ label: 'Export detention', result: run('Export Detention') }];
}

/** One line per tariff band for the days not billed yet (billedUpTo: one date for every clock, or one per clock). */
export function ddBillLines(clocks: DdBillingClock[], containerNumber: string, billedUpToArg: string | ((label: DdClockLabel) => string) = ''): DdBillLine[] {
  const out: DdBillLine[] = [];
  const box = normBox(containerNumber);
  for (const { label, result: r } of clocks) {
    if (!r || !r.clockStarted || !r.hasRate || !(r.chargeableDays > 0) || !r.expiryDateISO) continue;
    const billedUpTo = typeof billedUpToArg === 'function' ? billedUpToArg(label) : billedUpToArg;
    const F = Number(r.freeDays) || 0;
    const first = billedUpTo ? Math.max(1, diffDays(r.expiryDateISO, billedUpTo) + 1) : 1;
    if (first > r.chargeableDays) continue;
    const bands = (r.slabs || [])
      .filter(s => Number(s.rateINRPerDay) > 0)
      .map(s => ({ from: s.fromDay - F, to: s.toDay === null ? Number.POSITIVE_INFINITY : s.toDay - F, rate: Number(s.rateINRPerDay) }))
      .sort((a, b) => a.from - b.from);
    for (const b of bands) {
      const a = Math.max(first, b.from);
      const z = Math.min(r.chargeableDays, b.to);
      if (a > z) continue;
      const days = z - a + 1;
      const fromIso = addDaysIso(r.expiryDateISO, a);
      const toIso = addDaysIso(r.expiryDateISO, z);
      out.push({
        label, fromIso, toIso, days, rate: b.rate, amount: days * b.rate,
        description: `${label} ${box}: ${periodText(fromIso, toIso)}, ${days} day${days === 1 ? '' : 's'} x ₹${b.rate.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      });
    }
  }
  return out;
}

export interface DdBoxBilling {
  containerNumber: string;
  shipmentId: string;
  billedUpTo: string;
  invoiceNumbers: string[];
  lines: DdBillLine[];
  /** unbilled charge (INR) */
  toBill: number;
  /** a clock that has stopped (box returned / gated out) */
  closed: boolean;
  /** some D&D was billed and nothing is left */
  billed: boolean;
  /** Fix 11 E6: why nothing can be billed although days are due (e.g. a USD rate with no company USD rate) */
  blockedReason: string;
}

/** What is left to bill on a box, and what was billed. */
export function ddBoxBilling(row: Rec, clocks: DdBillingClock[], invoices: Rec[]): DdBoxBilling {
  // Fix 11 C10 / E7: billed days of THIS job's box only (a box reused on another job is a new occurrence), per clock
  const sid = row.shipmentId ? String(row.shipmentId) : undefined;
  const billedUpTo = ddBilledUpTo(invoices, row.containerNumber, sid);
  const lines = ddBillLines(clocks, row.containerNumber, label => ddBilledUpToClock(invoices, row.containerNumber, sid, ddClockKindOf(label)));
  const toBill = lines.reduce((s, l) => s + l.amount, 0);
  const invoiceNumbers = ddInvoicesFor(invoices, row.containerNumber, sid).map(i => String(i.invoiceNumber));
  const closed = clocks.length > 0 && clocks.every(c => !c.result.clockStarted || c.result.isClosed);
  // Fix 11 E6: USD bands with no company USD rate are blocked with the message, never dropped as "nothing to bill"
  const blockedReason = clocks.some(c => c.result?.usdRateMissing && Number(c.result?.chargeableDays) > 0) ? NO_DD_USD_RATE_MESSAGE : '';
  return { containerNumber: row.containerNumber, shipmentId: row.shipmentId, billedUpTo, invoiceNumbers, lines, toBill, closed, billed: invoiceNumbers.length > 0 && toBill === 0 && !blockedReason, blockedReason };
}

/** "To bill: ₹X" / "Billed" / '' for the fleet row, lifecycle window and job card. */
export function ddBillingText(b: DdBoxBilling): string {
  if (b.blockedReason) return b.blockedReason;
  if (b.toBill > 0) return `To bill: ₹${b.toBill.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (b.billed) return 'Billed';
  return '';
}

export interface DdInvoiceDraft {
  shipmentId: string;
  containerNumber: string;
  billToPartyId: string;
  billToName: string;
  fromIso: string;
  toIso: string;
  sacMissing: boolean;
  lines: Array<{ hsnSacCode: string; description: string; subDescription: string; quantity: number; unit: string; rate: number; currency: 'INR'; gstRate: number }>;
  /** Fix 11 E7: the last day billed of each clock in this draft (saved on the invoice) */
  clockTo: Partial<Record<DdClockKind, string>>;
  /** the clock when the draft bills only one */
  clockKind?: DdClockKind;
}

/** The charge master's detention / demurrage charge (kind first, then any D&D charge). */
export function ddChargeMasterEntry(chargeMaster: Rec[], label: DdClockLabel): Rec | undefined {
  const want = /demurrage/i.test(label) ? /demurrage/i : /detention/i;
  const list = chargeMaster || [];
  return list.find(m => want.test(`${m.name} ${m.code}`)) || list.find(m => /detention|demurrage|d\s*&\s*d/i.test(`${m.name} ${m.code}`));
}

/** The prefilled invoice draft (bill-to consignee on an import, shipper on an export; both editable in the form). */
export function ddInvoiceDraft(row: Rec, job: Rec | undefined, billing: DdBoxBilling, chargeMaster: Rec[]): DdInvoiceDraft | null {
  if (billing.lines.length === 0) return null;
  const imp = job ? isImportJob(job) : row.direction === 'Import';
  const clockTo: Partial<Record<DdClockKind, string>> = {};
  for (const l of billing.lines) {
    const k = ddClockKindOf(l.label);
    if (!clockTo[k] || l.toIso > clockTo[k]!) clockTo[k] = l.toIso;
  }
  const ids = defaultBillToPartyIds(job);
  let sacMissing = false;
  const lines = billing.lines.map(l => {
    const cm = ddChargeMasterEntry(chargeMaster, l.label);
    const sac = String(cm?.sacCode || '').trim();
    if (!sac) sacMissing = true;
    return {
      hsnSacCode: sac,
      description: l.description,
      subDescription: sac ? `Job ${billing.shipmentId}` : `Job ${billing.shipmentId} · SAC missing (set it in Charge Master)`,
      quantity: l.days,
      unit: 'day',
      rate: l.rate,
      currency: 'INR' as const,
      gstRate: cm ? Number(cm.gstRate) : 0, // Fix 11 F2: no assumed 18%; with no Charge Master line the invoice is blocked until it is added
    };
  });
  return {
    shipmentId: billing.shipmentId,
    containerNumber: billing.containerNumber,
    billToPartyId: ids.billToId,
    billToName: String((imp ? job?.consigneeName : job?.shipperName) || ''),
    fromIso: billing.lines.map(l => l.fromIso).sort()[0],
    toIso: billing.lines.map(l => l.toIso).sort().pop() as string,
    sacMissing,
    lines,
    clockTo,
    clockKind: Object.keys(clockTo).length === 1 ? (Object.keys(clockTo)[0] as DdClockKind) : undefined,
  };
}

/** Every box (live or finished job) with D&D left to bill, largest first. Same clocks as the fleet rows. */
export function ddBoxesToBill(
  rows: Rec[],
  shipments: Rec[],
  companyTariffs: CompanyDdTariff[] | undefined,
  invoices: Rec[],
  opts: { sailings?: Rec[]; today?: Date } = {},
): DdBoxBilling[] {
  return (rows || [])
    .filter(r => String(r.containerNumber || '').trim())
    .map(r => ddBoxBilling(r, ddBillingClocks(r, shipments, companyTariffs, opts), invoices))
    .filter(b => b.toBill > 0)
    .sort((a, b) => b.toBill - a.toBill);
}

/** The D&D invoices of the company (linked to a box by ddContainerNumber), newest first. */
export function ddInvoiceList(invoices: Rec[]): Rec[] {
  return (invoices || []).filter(i => i && String(i.ddContainerNumber || '').trim()).sort((a, b) => String(b.ddTo || '').localeCompare(String(a.ddTo || '')));
}
