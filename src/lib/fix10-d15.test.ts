/**
 * Fix 10 — D15 port / e-DO export: CSV rows, DPD flag, headers. Run: npx tsx src/lib/fix10-d15.test.ts
 */
import { buildPortPortalCsv, portPortalRows, PORT_PORTAL_HEADERS, DPD_NOTE } from './portPortalExport';
import { DeliveryOrderItem } from '../types';
import { readFileSync } from 'fs';
import { join } from 'path';

let passed = 0, failed = 0;
function ok(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
}
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const doA: DeliveryOrderItem = {
  id: 'do1', doNumber: 'DO/1', doDate: '15-Oct-2026', shipmentId: 'J1', mblNumber: 'MBL1', blNumber: 'HBL1', blDate: '10-Oct-2026',
  vesselVoyage: 'EUPHORIA / E603', arrivalDate: '12-Oct-2026', loadPort: 'SOHAR', dischargePort: 'MUNDRA', finalPlaceOfDelivery: 'MUNDRA',
  destuffingType: 'CFS DE-STUFF', cfsName: 'MUNDRA CFS', cfsAddress: 'addr', consigneeName: 'ANANTA METAL', consigneeAddress: 'c-addr',
  notifyParty: 'SAME', deliverToParty: 'ANANTA', cargoDescription: 'ALU SCRAP', hsCode: '76020010', packageCount: '1 LOT', totalGrossWt: '25 MT',
  containers: [
    { containerNumber: 'ABCU1', sealNumber: 'S1', sizeType: "20'GP", doValidTill: '20-Oct-2026' },
    { containerNumber: 'ABCU2', sealNumber: 'S2', sizeType: "20'GP", doValidTill: '20-Oct-2026' },
  ],
  totalContainersSummary: "02X20'", emptyReturnDepot: 'KDPP', emptyReturnAddress: 'e-addr', emptyReturnContact: '123', emptyReturnEmail: 'e@x.com',
  status: 'Issued', validTillDate: '20-Oct-2026', paymentCleared: true, securityDepositINR: 0,
};
const doDpd: DeliveryOrderItem = { ...doA, id: 'do2', doNumber: 'DO/2', directPortDelivery: true, containers: [] };

console.log('D15 — rows');
ok('one row per container', portPortalRows([doA]).length === 2);
ok('a DO with no containers still gets one row', portPortalRows([doDpd]).length === 1);
ok('DPD column reads NO when off', String(portPortalRows([doA])[0]).includes('NO'));
const dpdRow = portPortalRows([doDpd])[0] as string[];
ok('DPD column reads YES when on', dpdRow.includes('YES'));
ok('DPD DO shows DIRECT PORT DELIVERY in the CFS column', dpdRow.includes('DIRECT PORT DELIVERY'));
ok('container valid-till falls back to DO validTill', (portPortalRows([doDpd])[0] as any[]).includes('20-Oct-2026'));

console.log('D15 — csv');
const csv = buildPortPortalCsv([doA]);
ok('CSV has the header row', csv.includes(PORT_PORTAL_HEADERS[0]) && csv.includes('DPD (Direct Port Delivery)'));
ok('CSV quotes every cell (safe)', csv.includes('"DO/1"') && csv.includes('"ABCU1"'));
ok('headers include consignee, CFS, validity', PORT_PORTAL_HEADERS.includes('Consignee') && PORT_PORTAL_HEADERS.includes('CFS') && PORT_PORTAL_HEADERS.includes('DO Valid Till'));
ok('DPD note mentions 48 hours', /48 hours/.test(DPD_NOTE));

console.log('D15 — wiring');
ok('DeliveryOrderItem type carries directPortDelivery', /directPortDelivery\?: boolean/.test(read('src/types/index.ts')));
const page = read('src/pages/delivery-orders/DeliveryOrderPage.tsx');
ok('DO detail has the DPD control', /data-do-dpd/.test(page));
ok('DO detail has a port-portal export', /data-do-port-export/.test(page));
ok('DO list has a port-portal export', /data-do-port-export-list/.test(page));

console.log(`\nfix10-d15: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
