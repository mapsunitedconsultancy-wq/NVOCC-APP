/**
 * Fix 10 D15: port / e-DO export. Builds a CSV for upload to a port community system or EXIM portal from a Delivery
 * Order (or a vessel's whole import list). One row per container, with BL, consignee, CFS, validity and the DPD flag.
 * No API call (R-f) — this only produces a file the user uploads themselves.
 */
import { DeliveryOrderItem } from '../types';
import { buildCsv } from './csvCell';

export const PORT_PORTAL_HEADERS = [
  'DO Number', 'DO Date', 'MBL Number', 'BL Number', 'BL Date', 'Vessel / Voyage', 'Arrival Date',
  'Load Port', 'Discharge Port', 'Final Place of Delivery', 'Consignee', 'Notify Party',
  'CFS', 'Container Number', 'Seal Number', 'Size / Type', 'DO Valid Till', 'DPD (Direct Port Delivery)', 'Status',
];

/** One CSV row per container across the given DOs. A DO with no containers still gets one row (container blank). */
export function portPortalRows(dos: DeliveryOrderItem[]): unknown[][] {
  const rows: unknown[][] = [];
  for (const d of dos || []) {
    const dpd = d.directPortDelivery ? 'YES' : 'NO';
    const base = [
      d.doNumber, d.doDate, d.mblNumber, d.blNumber, d.blDate, d.vesselVoyage, d.arrivalDate,
      d.loadPort, d.dischargePort, d.finalPlaceOfDelivery, d.consigneeName, d.notifyParty,
      d.directPortDelivery ? 'DIRECT PORT DELIVERY' : d.cfsName,
    ];
    const boxes = d.containers && d.containers.length > 0 ? d.containers : [{ containerNumber: '', sealNumber: '', sizeType: '', doValidTill: '' }];
    for (const c of boxes) {
      rows.push([...base, c.containerNumber, c.sealNumber, c.sizeType, c.doValidTill || d.validTillDate, dpd, d.status]);
    }
  }
  return rows;
}

export function buildPortPortalCsv(dos: DeliveryOrderItem[]): string {
  return buildCsv(PORT_PORTAL_HEADERS, portPortalRows(dos));
}

/** The 48-hour note shown on a DPD delivery order. */
export const DPD_NOTE =
  'Direct Port Delivery (DPD): the importer takes delivery at the port terminal within 48 hours of discharge, without moving the cargo to a CFS.';
