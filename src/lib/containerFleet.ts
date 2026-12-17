import { Shipment } from '../types';
import { ManagedContainer } from '../data/container-control';
import { LifecycleStage } from '../data/container-control/types';
import { computeDnD, yardStayDays, type CompanyDdTariff } from './ddTariffs';
import { jobCarrierName, jobCarrierScac } from './trackingMilestones';

/**
 * Round 11c: the stage of a box comes from the job's own status and direction.
 * An export that is only booked is "BOOKING", never "ARRIVED"; ARRIVED is only ever an import stage.
 */
export function containerStageForJob(shp: Pick<Shipment, 'jobType' | 'status'>): LifecycleStage {
  const status = shp.status;
  if (shp.jobType === 'Import') {
    switch (status) {
      case 'at_port': return 'ARRIVED';
      case 'discharged': return 'DISCHARGED';
      case 'at_cfs':
      case 'destination_cfs':
      case 'customs_cleared': return 'AT CFS';
      case 'delivered': return 'DELIVERED';
      default: return 'CONFIRMED';
    }
  }
  switch (status) {
    case 'pickup_scheduled': return 'EMPTY PICKED UP';
    case 'at_cfs':
    case 'customs_cleared': return 'STUFFING';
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

/**
 * ONE place that builds the live container list (one entry per box on every active job) with its
 * free-time / demurrage risk. Container Control and the Dashboard both call this, so they always agree.
 */
export function buildActiveFleetContainers(
  activeShipments: Shipment[],
  managedContainers: ManagedContainer[],
  companyTariffs?: CompanyDdTariff[],
  mbls: any[] = [],
  hbls: any[] = [],
): ManagedContainer[] {
    return activeShipments.flatMap(shp =>
      (shp.containers || []).map((cntr, idx) => {
        const existing = managedContainers.find(
          m =>
            m.containerNumber.toUpperCase() === cntr.containerNumber.toUpperCase() ||
            (m.shipmentId.toUpperCase() === shp.id.toUpperCase() && idx === 0)
        );
        const resolvedCarrierName = jobCarrierName(shp as any, mbls, hbls) || shp.carrierName;
        const resolvedCarrierScac = jobCarrierScac(shp as any, mbls, hbls) || shp.carrierScac;
        const dd = computeDnD(shp.id, {
          shipments: [shp],
          managedContainers: existing ? [existing] : undefined,
          companyTariffs,
        });
        if (existing) {
          return {
            ...existing,
            shipmentId: shp.id,
            carrierName: resolvedCarrierName || existing.carrierName,
            carrierScac: resolvedCarrierScac || existing.carrierScac,
            freeTimeDays: dd.freeDays,
            freeTimeEnd: dd.expiryDateISO,
            demurragePerDayINR: dd.currentDailyRateINR,
            freeTimeHoursRemaining: dd.hoursRemaining,
            riskLevel: dd.riskLevel,
            totalDemurrageAccruedINR: dd.accruedChargesINR,
          };
        }
        return {
          id: cntr.id || `${shp.id}-${cntr.containerNumber}`,
          containerNumber: cntr.containerNumber,
          shipmentId: shp.id,
          shipperName: shp.shipperName,
          consigneeName: shp.consigneeName,
          carrierName: resolvedCarrierName,
          carrierScac: resolvedCarrierScac,
          equipmentType: (cntr.equipmentType === "45'HC" ? "40'HC" : cntr.equipmentType) as ManagedContainer['equipmentType'],
          cargoType: shp.isHazardous ? 'Hazardous / DG' : shp.isTempControlled ? 'Reefer' : 'General Cargo',
          sealNumber: cntr.sealNumber || '—',
          direction: shp.jobType === 'Import' ? 'Import' : 'Export',
          currentStage: containerStageForJob(shp),
          // B1: no invented stage history. A box that has never been moved in Container Control has no stage dates, so the
          // D&D clock reads the job's own dates (arrival, gate-out, empty pick-up) and nothing else.
          stageHistory: [],
          daysAtStage: 1,
          freeTimeDays: dd.freeDays,
          freeTimeStart: dd.clockStarted ? dd.startDateFormatted : '',
          freeTimeEnd: dd.expiryDateISO,
          freeTimeHoursRemaining: dd.hoursRemaining,
          riskLevel: dd.riskLevel,
          demurragePerDayINR: dd.currentDailyRateINR,
          detentionPerDayINR: dd.currentDailyRateINR,
          totalDemurrageAccruedINR: dd.accruedChargesINR,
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
          vgmWeightKg: cntr.vgmWeight || cntr.grossWeight || 0,
        };
      })
    );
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
export function countContainerRisk(fleet: ManagedContainer[], shipments: Shipment[], companyTariffs?: CompanyDdTariff[]): ContainerRiskCounts {
  const counts: ContainerRiskCounts = { total: fleet.length, safe: 0, watch: 0, urgent: 0, overdue: 0 };
  for (const c of fleet) {
    const level = computeDnD(c.shipmentId, { shipments, managedContainers: [c], companyTariffs }).riskLevel || c.riskLevel;
    if (level === 'Overdue') counts.overdue++;
    else if (level === 'Critical') counts.urgent++;
    else if (level === 'Watch') counts.watch++;
    else counts.safe++;
  }
  return counts;
}

/** Money already accruing (demurrage/detention) on boxes that are Critical or Overdue. 0 when there are none. */
export function sumContainerExposureINR(fleet: ManagedContainer[], shipments: Shipment[], companyTariffs?: CompanyDdTariff[]): number {
  let total = 0;
  for (const c of fleet) {
    const dd = computeDnD(c.shipmentId, { shipments, managedContainers: [c], companyTariffs });
    const level = dd.riskLevel || c.riskLevel;
    if (level === 'Overdue' || level === 'Critical') total += Number(dd.accruedChargesINR || 0);
  }
  return total;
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
