import { candidates } from './listIndex';
import { readImportStoredStatus } from './importJobStatus';
import { Shipment } from '../types';
import { ManagedContainer } from '../data/container-control';
import { LifecycleStage } from '../data/container-control/types';
import { computeDnD, stageEventDate, yardStayDays, type CompanyDdTariff, type UnifiedDnDResult } from './ddTariffs';

/** Fix 9 D4: "Today" / "11d at this stage", or "—" when the stage shown has no date */
export function stageDaysText(row: { stageSince?: string; daysAtStage?: number }, suffix = 'at this stage'): string {
  if (!row?.stageSince) return '—';
  return row.daysAtStage === 0 ? 'Today' : `${row.daysAtStage}d ${suffix}`;
}
import { resolveJobCarrier } from './trackingMilestones';
import { vgmKgForContainer } from './printFacts';
import { deriveBoxStage, stageIndex } from './containerStageSync';
import { effectiveJobStatus } from './trackingMilestones';
import { statusRank, STATUS_RANK } from './jobStatusRank';
import { daysBetween, getToday } from './time';

/**
 * Round 11c: the stage of a box comes from the job's own status and direction.
 * An export that is only booked is "BOOKING", never "ARRIVED"; ARRIVED is only ever an import stage.
 */
export function containerStageForJob(shp: Pick<Shipment, 'jobType' | 'status'>): LifecycleStage {
  const status = shp.status;
  if (shp.jobType === 'Import') {
    // Fix 11 C2: an older import value is read in the new meaning (at_port / at_cfs = arrived, loaded = arrived or DO)
    switch (readImportStoredStatus(shp as any)) {
      // Fix 11 C2 / C6: "Arrived" is the box at the port; DISCHARGED only once a discharge date was typed
      case 'discharged': return String((shp as any).dischargeDate || '').trim() ? 'DISCHARGED' : 'ARRIVED';
      // Fix 14 T3: "DO issued" means the DO is out, not that the box moved to a CFS
      case 'destination_cfs': return String((shp as any).doStatus || '') === 'Issued' ? 'DO RECEIVED' : 'AT CFS';
      case 'customs_cleared': return 'AT CFS';
      case 'delivered': return 'DELIVERED'; // an older delivered job: the DO was delivered (the box record says if it was returned)
      default: return 'CONFIRMED';
    }
  }
  switch (status) {
    case 'pickup_scheduled': return 'EMPTY PICKED UP';
    case 'at_cfs': return 'STUFFING';
    case 'customs_cleared': return 'LEO/LOADED'; // Fix 11 D2: LEO granted = the box is past stuffing
    case 'at_port': return 'GATE-IN';
    case 'loaded': return 'LEO/LOADED';
    case 'on_vessel':
    case 'sailed':
    case 'transhipment':
    case 'discharged':
    case 'destination_cfs': return 'IN TRANSIT';
    case 'delivered': return 'BILLED';
    default: return 'BOOKING';
  }
}

/**
 * Where the CFS is, from the job itself. For an import the CFS is on the Indian side (final
 * destination / discharge port), never the overseas origin port. For an export it is where the
 * cargo is received. Blank when the job has none: the screen shows a dash rather than a guessed city.
 */
export function cfsLocationForJob(shp: Partial<Shipment>): string {
  const s = shp as any;
  const pick = (...v: Array<string | undefined>) => v.map(x => (x || '').trim()).find(Boolean) || '';
  if (shp.jobType === 'Import') {
    return pick(s.cfsLocation, s.fpodName, s.placeOfDelivery, s.podName);
  }
  return pick(s.cfsLocation, s.placeOfReceipt, s.polName);
}

const normBox = (v: unknown): string => String(v ?? '').replace(/\s+/g, '').toUpperCase();

/**
 * Fix 11 C10: two box records are the same record when their ids are equal, or when they belong to the same job and
 * carry the same box number. The box number alone never matches (one box serves many jobs over its life).
 */
export function isSameBoxRecord(a: { id?: string; shipmentId?: string; containerNumber?: string } | null | undefined, b: { id?: string; shipmentId?: string; containerNumber?: string } | null | undefined): boolean {
  if (!a || !b) return false;
  if (a.id && b.id && String(a.id) === String(b.id)) return true;
  const sa = String(a.shipmentId || '').trim();
  const no = normBox(a.containerNumber);
  return Boolean(sa) && Boolean(no) && sa === String(b.shipmentId || '').trim() && no === normBox(b.containerNumber);
}

/** One name for the party of a row: the consignee for an import, the shipper for an export ("—" when there is none). */
export function containerPartyName(c: Pick<ManagedContainer, 'direction' | 'shipperName' | 'consigneeName'>): string {
  const isImport = String(c?.direction || '').toUpperCase() === 'IMPORT';
  return (isImport ? (c?.consigneeName || c?.shipperName) : c?.shipperName) || '—';
}

export interface FleetOptions {
  /** the day "today" is (tests pass it; the app leaves it out) */
  today?: Date;
  sailings?: any[];
}

/**
 * The D&D result of ONE row, worked out the same way everywhere (table, Kanban, cards, lifecycle window, client view, Dashboard).
 * The row's own box, its resolved carrier and the company's tariffs are used.
 */
export function fleetRowDnD(row: ManagedContainer, shipments: Shipment[], companyTariffs?: CompanyDdTariff[], opts: FleetOptions = {}): UnifiedDnDResult {
  return computeDnD(row.shipmentId, {
    shipments,
    managedContainers: [row],
    containerNumber: row.containerNumber,
    companyTariffs,
    sailings: opts.sailings,
    today: opts.today,
    lineOrScac: row.carrierScac || row.carrierName || undefined,
  });
}

/**
 * Fix 9 D2: ONE D&D group per box, used by the gauge, the cards, the Dashboard and the client view.
 * A closed (returned / delivered / stopped) box is never "Safe" with a countdown (D26); a box whose clock has not started, or
 * that has no D&D rate, has its own group.
 */
export type DdGroup = 'Closed' | 'Not started' | 'No rate' | 'Safe' | 'Watch' | 'Critical' | 'Overdue';
export function ddGroupOf(dd: UnifiedDnDResult): DdGroup {
  if (dd.isClosed) return 'Closed';
  if (!dd.clockStarted) return 'Not started';
  if (!dd.hasRate) return 'No rate';
  return dd.riskLevel === 'Overdue' || dd.riskLevel === 'Critical' || dd.riskLevel === 'Watch' ? dd.riskLevel : 'Safe';
}

/** Fix 9 D2: the clock by its kind: "Import demurrage" / "Import detention" / "Export detention" */
export function ddClockLabel(dd: UnifiedDnDResult, direction: unknown): string {
  const isImport = String(direction || '').toUpperCase() === 'IMPORT';
  if (isImport && dd.clockKind === 'Free time') return 'Import free time'; // Fix 11 E6: combined clock
  return isImport ? (dd.clockKind === 'Detention' ? 'Import detention' : 'Import demurrage') : 'Export detention';
}

// Fix 11 H6 / R7: rupees with ₹ and paise
const rs = (n: number) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** Fix 9 D2: "Rs X accrued" on a running clock with a charge; "Final charge Rs X" on a closed one; '' when there is none */
export function ddAccruedText(dd: UnifiedDnDResult): string {
  if (dd.usdRateMissing && Number(dd.chargeableDays) > 0) return dd.rateMissingMessage; // Fix 11 E6: never "₹0" for a USD rate
  const v = Number(dd.accruedChargesINR || 0);
  if (v <= 0) return '';
  return dd.isClosed ? `Final charge ${rs(v)}` : `${rs(v)} accrued`;
}

/**
 * Fix 9 D1: every box of ONE job with its own clock (the same rows and the same function as Container Control) and the
 * job total = the sum of its boxes.
 */
export function jobBoxClocks(
  job: Shipment,
  managedContainers: ManagedContainer[],
  companyTariffs: CompanyDdTariff[] | undefined,
  mbls: any[] = [],
  hbls: any[] = [],
  sailings: any[] = [],
  opts: { today?: Date } = {},
): { boxes: Array<{ row: ManagedContainer; dd: UnifiedDnDResult; group: DdGroup }>; totalINR: number; liveINR: number } {
  const rows = buildActiveFleetContainers([job], managedContainers, companyTariffs, mbls, hbls, sailings, opts);
  const boxes = rows.map(row => {
    const dd = fleetRowDnD(row, [job], companyTariffs, { sailings, today: opts.today });
    return { row, dd, group: ddGroupOf(dd) };
  });
  const totalINR = boxes.reduce((a, b) => a + Number(b.dd.accruedChargesINR || 0), 0);
  const liveINR = boxes.filter(b => b.group !== 'Closed').reduce((a, b) => a + Number(b.dd.accruedChargesINR || 0), 0);
  return { boxes, totalINR, liveINR };
}

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * ONE place that builds the live container list (one entry per box on every active job) with its
 * free-time / demurrage risk. Container Control, the client view and the Dashboard all call this, so they always agree.
 *
 * Fix 7 (A1): a saved container record is matched to a job box by the box's id first, then by container number (spaces and case
 * ignored) and NEVER by job alone, so a job's boxes never borrow each other's record. A box with no record keeps its own
 * job-built row. Each container number appears once.
 * Fix 7 (A2): the stage shown moves forward (never backwards) when an EIR or a job date says the box has gone further. Display
 * only: the saved record is not rewritten.
 */
export function buildActiveFleetContainers(
  activeShipments: Shipment[],
  managedContainers: ManagedContainer[],
  companyTariffs?: CompanyDdTariff[],
  mbls: any[] = [],
  hbls: any[] = [],
  sailings: any[] = [],
  opts: { today?: Date; vgms?: any[] } = {},
): ManagedContainer[] {
  const today = opts.today ? new Date(opts.today.getFullYear(), opts.today.getMonth(), opts.today.getDate()) : getToday();
  const claimed = new Set<string>(); // a saved record is merged into at most one row
  const rows: Array<{ row: ManagedContainer; exact: boolean }> = [];
  const usedIds = new Set<string>();

  for (const shp of activeShipments) {
    (shp.containers || []).forEach((cntr, idx) => {
      const no = normBox(cntr.containerNumber);
      const rowId = cntr.id || (no ? `${shp.id}-${cntr.containerNumber}` : `${shp.id}-box-${idx + 1}`);
      const unclaimed = (m: ManagedContainer) => !claimed.has(m.id) && !(m as any).deletedAt;
      // Fix 11 C10: a saved box record belongs to ONE job: matched by its id, or by this job + the box number - never
      // by the number alone (a box returned on import A and picked up on export B keeps A's history on A)
      const saved = candidates(managedContainers, 'boxRecord', m => [`i${m.id}`, `s${String(m.shipmentId || '').trim()}`], [`i${rowId}`, `s${String(shp.id || '').trim()}`]);
      const existing =
        saved.find(m => m.id === rowId && unclaimed(m)) ||
        (no ? saved.find(m => isSameBoxRecord(m, { shipmentId: shp.id, containerNumber: cntr.containerNumber }) && unclaimed(m)) : undefined);
      if (existing) claimed.add(existing.id);

      const carrier = resolveJobCarrier(shp as any, mbls, hbls, sailings);
      const carrierName = carrier.name || shp.carrierName;
      const carrierScac = carrier.scac || (/^[A-Za-z]{4}$/.test(String(shp.carrierScac || '').trim()) ? shp.carrierScac : '');

      let base: ManagedContainer = existing
        ? {
            ...existing,
            shipmentId: shp.id,
            containerNumber: cntr.containerNumber || existing.containerNumber,
            carrierName: carrierName || existing.carrierName,
            carrierScac: carrierScac || existing.carrierScac,
            // Fix 11 D2: the seal, size and parties always come from the job box (an edit on the job shows here at once)
            sealNumber: cntr.sealNumber || existing.sealNumber,
            equipmentType: ((cntr.equipmentType === "45'HC" ? "40'HC" : cntr.equipmentType) || existing.equipmentType) as ManagedContainer['equipmentType'],
            shipperName: shp.shipperName || existing.shipperName,
            consigneeName: shp.consigneeName || existing.consigneeName,
          }
        : {
            id: rowId,
            containerNumber: cntr.containerNumber,
            shipmentId: shp.id,
            shipperName: shp.shipperName,
            consigneeName: shp.consigneeName,
            carrierName,
            carrierScac,
            equipmentType: (cntr.equipmentType === "45'HC" ? "40'HC" : cntr.equipmentType) as ManagedContainer['equipmentType'],
            cargoType: shp.isHazardous ? 'Hazardous / DG' : shp.isTempControlled ? 'Reefer' : 'General Cargo',
            sealNumber: cntr.sealNumber || '—',
            direction: shp.jobType === 'Import' ? 'Import' : 'Export',
            currentStage: containerStageForJob(shp),
            // B1: no invented stage history. A box that has never been moved in Container Control has no stage dates, so the
            // D&D clock reads the job's own dates (arrival, gate-out, empty pick-up) and nothing else.
            stageHistory: [],
            daysAtStage: 1,
            freeTimeDays: 0,
            freeTimeStart: '',
            freeTimeEnd: '',
            freeTimeHoursRemaining: 0,
            riskLevel: 'Safe',
            demurragePerDayINR: 0,
            detentionPerDayINR: 0,
            totalDemurrageAccruedINR: 0,
            cfsName: shp.cfsName || '',
            cfsLocation: cfsLocationForJob(shp),
            // B3: the yard stay starts at a real gate-in date; without one the box is not in a yard
            cfsEntryDate: shp.cfsGateInDate || '',
            cfsDays: shp.cfsGateInDate ? yardStayDays({ cfsEntryDate: shp.cfsGateInDate }) : 0,
            cfsChargesAccruedINR: 0,
            cfsChargesBreakdown: { groundRent: 0, handling: 0, documentation: 0, forklift: 0, weighment: 0, specialSurcharges: 0, subtotal: 0, gst18: 0, total: 0 },
            publicTrackingToken: `cct-${cntr.containerNumber}`,
            qrCodeUrl: '',
            alertsSent: [],
            grossWeightKg: cntr.grossWeight || shp.grossWeight || 0,
            // Fix 11 D2: the VGM column is the VGM weight (cargo + tare) from the VGM record, never the cargo weight
            vgmWeightKg: 0,
          };
      {
        const vgmKg = vgmKgForContainer(opts.vgms || [], cntr.containerNumber, shp.id) ?? (Number(cntr.vgmWeight) || 0);
        base = { ...base, vgmWeightKg: vgmKg };
      }

      // A2 / C3: show the stage the records say (never backwards). The extra history line is marked `derived` and is never saved.
      const shown = deriveBoxStage(base, shp as any, today);
      if (shown.changed) {
        base = {
          ...base,
          currentStage: shown.stage,
          daysAtStage: shown.date ? Math.max(0, daysBetween(shown.date, today)) : base.daysAtStage,
          stageHistory: [
            ...(base.stageHistory || []),
            { stage: shown.stage, timestamp: shown.date ? `${isoDay(shown.date)} 00:00` : '', location: base.cfsName || '', updatedBy: 'Shown from records', notes: shown.note, derived: true },
          ],
        };
      }

      // Fix 11 D2: an export box whose job has sailed (the status the screens show) is IN TRANSIT
      if (base.direction !== 'Import' && statusRank(effectiveJobStatus(shp as any, { sailings, hbls, vgms: opts.vgms, today }).status) >= STATUS_RANK.sailed
          && stageIndex('Export', String(base.currentStage || '').toUpperCase()) < stageIndex('Export', 'IN TRANSIT')) {
        base = { ...base, currentStage: 'IN TRANSIT' as LifecycleStage };
      }

      // Fix 9 D4: "days at this stage" = whole days from the date of the stage shown (its stage line or the EIR it came from)
      {
        const since = stageEventDate(base, [String(base.currentStage || '').toUpperCase()]);
        const sinceOk = since && since.getTime() <= today.getTime() ? since : null;
        base = { ...base, daysAtStage: sinceOk ? Math.max(0, daysBetween(sinceOk, today)) : 0, stageSince: sinceOk ? isoDay(sinceOk) : '' };
      }

      const dd = computeDnD(shp.id, {
        shipments: [shp],
        managedContainers: [base],
        containerNumber: base.containerNumber,
        companyTariffs,
        sailings,
        today,
        lineOrScac: base.carrierScac || base.carrierName || undefined,
      });
      const row: ManagedContainer = {
        ...base,
        freeTimeDays: dd.freeDays,
        freeTimeStart: existing ? base.freeTimeStart : (dd.clockStarted ? dd.startDateFormatted : ''),
        freeTimeEnd: dd.expiryDateISO,
        demurragePerDayINR: dd.currentDailyRateINR,
        detentionPerDayINR: existing ? base.detentionPerDayINR : dd.currentDailyRateINR,
        freeTimeHoursRemaining: dd.hoursRemaining,
        riskLevel: dd.riskLevel,
        totalDemurrageAccruedINR: dd.accruedChargesINR,
      };
      if (usedIds.has(row.id)) row.id = `${row.id}#${shp.id}-${idx + 1}`;
      usedIds.add(row.id);
      const exact = Boolean(existing && normBox(existing.shipmentId) === normBox(shp.id));
      rows.push({ row, exact });
    });
  }

  // each container number appears once; when two jobs list the same box, the row backed by its own saved record wins
  const out: Array<{ row: ManagedContainer; exact: boolean }> = [];
  const slot = new Map<string, number>();
  for (const r of rows) {
    const key = normBox(r.row.containerNumber);
    if (!key) { out.push(r); continue; }
    const at = slot.get(key);
    if (at === undefined) { slot.set(key, out.length); out.push(r); }
    else if (!out[at].exact && r.exact) out[at] = r;
  }
  return out.map(r => r.row);
}

export interface ContainerRiskCounts {
  total: number;
  safe: number;
  watch: number;
  /** Free time runs out within 1 day (still inside free time) */
  urgent: number;
  /** Free time already ran out: charges are accruing */
  overdue: number;
}

/**
 * ONE rule for "Urgent" and "Overdue" containers, used by the Dashboard and by Container Control.
 * The risk of each box is worked out the same way on both screens (computeDnD).
 */
export function countContainerRisk(fleet: ManagedContainer[], shipments: Shipment[], companyTariffs?: CompanyDdTariff[], opts: FleetOptions = {}): ContainerRiskCounts {
  const counts: ContainerRiskCounts = { total: fleet.length, safe: 0, watch: 0, urgent: 0, overdue: 0 };
  for (const c of fleet) {
    const level = ddGroupOf(fleetRowDnD(c, shipments, companyTariffs, opts));
    if (level === 'Overdue') counts.overdue++;
    else if (level === 'Critical') counts.urgent++;
    else if (level === 'Watch') counts.watch++;
    else counts.safe++;
  }
  return counts;
}

/** Money already accruing (demurrage/detention) on boxes that are Critical or Overdue. 0 when there are none. */
export function sumContainerExposureINR(fleet: ManagedContainer[], shipments: Shipment[], companyTariffs?: CompanyDdTariff[], opts: FleetOptions = {}): number {
  let total = 0;
  for (const c of fleet) {
    const dd = fleetRowDnD(c, shipments, companyTariffs, opts);
    const level = ddGroupOf(dd);
    if (level === 'Overdue' || level === 'Critical') total += Number(dd.accruedChargesINR || 0);
  }
  return total;
}

export interface FleetRiskSummary {
  total: number;
  imports: number;
  exports: number;
  safe: number;
  watch: number;
  critical: number;
  overdue: number;
  /** the "Free-time expiry alert" card: boxes with less than 72 h left (Watch + Critical) */
  expiryAlert: number;
  /** the "Demurrage penal risk" card: the charge of every LIVE row added up (Fix 9 D17: closed clocks are "To bill", not exposure) */
  exposureINR: number;
  /** Fix 9 D2: the "safe" boxes split into their own groups (running + notStarted + noRate + closed = safe) */
  running: number;
  notStarted: number;
  noRate: number;
  closed: number;
  /** Fix 9 D17: final charges of closed clocks (left to bill, see the D&D invoice) */
  closedChargeINR: number;
  /** every row's own D&D result, by row id, so the table shows exactly what the cards added up */
  byRowId: Map<string, UnifiedDnDResult>;
}

/**
 * Fix 7 (B5): the top cards add up EXACTLY the rows of the fleet (each box counted once). The page shows the same per-row results.
 */
export function summarizeFleetRisk(fleet: ManagedContainer[], shipments: Shipment[], companyTariffs?: CompanyDdTariff[], opts: FleetOptions = {}): FleetRiskSummary {
  const out: FleetRiskSummary = {
    total: fleet.length, imports: 0, exports: 0, safe: 0, watch: 0, critical: 0, overdue: 0, expiryAlert: 0, exposureINR: 0,
    running: 0, notStarted: 0, noRate: 0, closed: 0, closedChargeINR: 0, byRowId: new Map(),
  };
  for (const c of fleet) {
    const dd = fleetRowDnD(c, shipments, companyTariffs, opts);
    out.byRowId.set(c.id, dd);
    if (String(c.direction).toUpperCase() === 'IMPORT') out.imports++; else out.exports++;
    const group = ddGroupOf(dd);
    if (group === 'Overdue') out.overdue++;
    else if (group === 'Critical') out.critical++;
    else if (group === 'Watch') out.watch++;
    else {
      out.safe++;
      if (group === 'Closed') out.closed++;
      else if (group === 'Not started') out.notStarted++;
      else if (group === 'No rate') out.noRate++;
      else out.running++;
    }
    if (group === 'Closed') out.closedChargeINR += Number(dd.accruedChargesINR || 0);
    else out.exposureINR += Number(dd.accruedChargesINR || 0);
  }
  out.expiryAlert = out.watch + out.critical;
  return out;
}

export interface CfsDwellRow { cfsName: string; boxes: number; avgDays: number; maxDays: number }

/** Average days boxes have been at each CFS, from the company's own container records. Empty when none. */
export function cfsDwellStats(containers: ManagedContainer[]): CfsDwellRow[] {
  const map = new Map<string, number[]>();
  for (const c of containers) {
    const name = (c.cfsName || '').trim();
    if (!name || !Number.isFinite(c.cfsDays) || c.cfsDays <= 0) continue;
    map.set(name, [...(map.get(name) || []), c.cfsDays]);
  }
  return Array.from(map.entries()).map(([cfsName, d]) => ({
    cfsName, boxes: d.length,
    avgDays: Math.round((d.reduce((a, b) => a + b, 0) / d.length) * 10) / 10,
    maxDays: Math.max(...d),
  })).sort((a, b) => b.avgDays - a.avgDays);
}
