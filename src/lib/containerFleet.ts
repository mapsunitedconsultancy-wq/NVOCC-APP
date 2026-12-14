import { Shipment } from '../types';
import { ManagedContainer } from '../data/container-control';
import { computeDnD } from './ddTariffs';

/**
 * ONE place that builds the live container list (one entry per box on every active job) with its
 * free-time / demurrage risk. Container Control and the Dashboard both call this, so they always agree.
 */
export function buildActiveFleetContainers(activeShipments: Shipment[], managedContainers: ManagedContainer[]): ManagedContainer[] {
    return activeShipments.flatMap(shp =>
      (shp.containers || []).map((cntr, idx) => {
        const existing = managedContainers.find(
          m =>
            m.containerNumber.toUpperCase() === cntr.containerNumber.toUpperCase() ||
            (m.shipmentId.toUpperCase() === shp.id.toUpperCase() && idx === 0)
        );
        const dd = computeDnD(shp.id, {
          shipments: [shp],
          managedContainers: existing ? [existing] : undefined,
        });
        if (existing) {
          return {
            ...existing,
            shipmentId: shp.id,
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
          carrierName: shp.carrierName,
          carrierScac: shp.carrierScac,
          equipmentType: (cntr.equipmentType === "45'HC" ? "40'HC" : cntr.equipmentType) as ManagedContainer['equipmentType'],
          cargoType: shp.isHazardous ? 'Hazardous / DG' : shp.isTempControlled ? 'Reefer' : 'General Cargo',
          sealNumber: cntr.sealNumber || '—',
          direction: shp.jobType === 'Import' ? 'Import' : 'Export',
          currentStage:
            shp.status === 'discharged' ? 'DISCHARGED'
            : shp.status === 'at_cfs' ? 'AT CFS'
            : shp.status === 'on_vessel' || shp.status === 'sailed' ? 'IN TRANSIT'
            : shp.status === 'loaded' ? 'LEO/LOADED'
            : 'ARRIVED',
          stageHistory: shp.events.map(e => ({
            stage: (shp.jobType === 'Import' ? 'ARRIVED' : 'IN TRANSIT') as any,
            timestamp: e.timestamp,
            location: e.location,
            updatedBy: e.user || e.source,
            notes: e.description,
          })),
          daysAtStage: 1,
          freeTimeDays: dd.freeDays,
          freeTimeStart: dd.startDateFormatted,
          freeTimeEnd: dd.expiryDateISO,
          freeTimeHoursRemaining: dd.hoursRemaining,
          riskLevel: dd.riskLevel,
          demurragePerDayINR: dd.currentDailyRateINR,
          detentionPerDayINR: dd.currentDailyRateINR,
          totalDemurrageAccruedINR: dd.accruedChargesINR,
          cfsName: shp.cfsName || `${shp.polName || 'Mundra'} CFS`,
          cfsLocation: shp.placeOfReceipt || shp.polName || 'Mundra',
          cfsEntryDate: shp.cfsGateInDate || shp.etd || '',
          cfsDays: 1,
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
export function countContainerRisk(fleet: ManagedContainer[], shipments: Shipment[]): ContainerRiskCounts {
  const counts: ContainerRiskCounts = { total: fleet.length, safe: 0, watch: 0, urgent: 0, overdue: 0 };
  for (const c of fleet) {
    const level = computeDnD(c.shipmentId, { shipments, managedContainers: [c] }).riskLevel || c.riskLevel;
    if (level === 'Overdue') counts.overdue++;
    else if (level === 'Critical') counts.urgent++;
    else if (level === 'Watch') counts.watch++;
    else counts.safe++;
  }
  return counts;
}

/** Money already accruing (demurrage/detention) on boxes that are Critical or Overdue. 0 when there are none. */
export function sumContainerExposureINR(fleet: ManagedContainer[], shipments: Shipment[]): number {
  let total = 0;
  for (const c of fleet) {
    const dd = computeDnD(c.shipmentId, { shipments, managedContainers: [c] });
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
