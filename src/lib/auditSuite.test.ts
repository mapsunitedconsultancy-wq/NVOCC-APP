import test from 'node:test';
import assert from 'node:assert/strict';
import { getToday, daysBetween } from './time.ts';
import { computeDdStatus } from './ddTariffs.ts';
import { buildTrackingUrl, getMissingFirmIdentityFields } from './tenantPrintGate.ts';
import { DEFAULT_SYSTEM_ROE, getEffectiveJobRoe, isActiveShipment } from './jobPnl.ts';
import { classifyGstr1Invoice, formatPlaceOfSupply, validateGstr1Invoices } from './gstCompliance.ts';
import { findActiveContainerConflicts, validateContainerLoadCapacity, validateContainerNo } from './iso6346.ts';
import { checkVoyage, getVoyageLinkedHbls, resolveHblFreeDaysClause, validateCleanGoodsText } from './voyageReadiness.ts';
import { checkDgSegregation, resolveDgFlashPoint, resolveDgHandlingNote } from './dgMaster.ts';
import { extractIgmDraftFromText, extractShippingInstructionFromText } from './siExtractor.ts';

test('G1 / SH1: time helpers compute dynamic IST midnight and relative day diffs', () => {
  const today = getToday();
  assert.equal(today.getHours(), 0);
  assert.equal(daysBetween(today, today), 0);
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 3);
  assert.equal(daysBetween(today, tomorrow), 3);
});

test('AL3: D&D tariff engine keeps slab schedule aligned with free days', () => {
  const status = computeDdStatus({
    lineOrScac: 'MAEU',
    portCode: 'DEHAM',
    equipmentType: "40'HC",
    freeDaysOverride: 10,
  });
  assert.equal(status.freeDays, 10);
  assert.equal(status.slabs[0].toDay, 10);
  assert.equal(status.slabs[1].fromDay, 11);
});

test('TS1 / G3: tenant print gate blocks missing legal entity details and never leaks mapsfreight.in', () => {
  const missing = getMissingFirmIdentityFields({ legalName: '', gstin: 'BAD', registeredAddress: '', bankAccounts: [] });
  assert.equal(missing.length, 4);
  const url = buildTrackingUrl({ website: 'https://shipping.example.com' }, 'MAPS-HBL-1');
  assert.equal(url, 'https://shipping.example.com/tracking/MAPS-HBL-1');
  assert.ok(!url.includes('mapsfreight'));
});

test('G2 / Q3: active shipment predicate excludes delivered & cancelled and ROE defaults to 84.25', () => {
  assert.equal(DEFAULT_SYSTEM_ROE, 84.25);
  assert.equal(getEffectiveJobRoe(null), 84.25);
  assert.equal(isActiveShipment({ status: 'sailed', statusLabel: 'Sailed' } as any), true);
  assert.equal(isActiveShipment({ status: 'delivered', statusLabel: 'Delivered' } as any), false);
  assert.equal(isActiveShipment({ status: 'cancelled', statusLabel: 'Cancelled' } as any), false);
});

test('I5 / R2: GST state formatter, 6A overseas classification & pre-export GSTIN validation', () => {
  assert.equal(formatPlaceOfSupply('24'), '24 — Gujarat');
  assert.equal(formatPlaceOfSupply('96'), '96 — Other Country');

  const exportInv = {
    invoiceNumber: 'INV/001',
    invoiceType: 'Tax Invoice',
    isExport: true,
    placeOfSupply: '96',
    shipToCountry: 'Germany',
    billToGstin: '',
    totalTax: 0,
    grandTotal: 150000,
    status: 'Issued',
  } as any;
  assert.equal(classifyGstr1Invoice(exportInv).table, '6A');

  const issues = validateGstr1Invoices(
    [{ ...exportInv, isExport: false, placeOfSupply: '24', billToGstin: '24AAAAA0000A1Z0', billToPartyName: 'Bad Buyer' } as any],
    { gstin: '24AAACK1234F1Z9', legalName: 'Test Logistics Pvt Ltd' }
  );
  assert.ok(issues.some(i => i.code === 'BUYER_GSTIN_INVALID'));
});

test('S1 / S2 / LCL1: ISO 6346 validator, payload caps, and active box conflict check', () => {
  assert.equal(validateContainerNo('MSKU2345619').valid, true);
  assert.equal(validateContainerNo('MSKU2345610').valid, false);
  assert.equal(validateContainerNo('MSCU7710924').expectedCheckDigit, 6);

  const over = validateContainerLoadCapacity("20'GP", 1, 35000);
  assert.equal(over.valid, false);

  const conflict = findActiveContainerConflicts(
    'MSKU2345619',
    'NEW-JOB',
    [{ id: 'EXISTING-1', status: 'booked', containers: [{ containerNumber: 'MSKU2345619' }] }],
    []
  );
  assert.equal(conflict.hasConflict, true);
});

test('TDR1 / CM2 / DG3 / VGM1: voyage readiness includes all LCL+DG HBLs and blocks unacknowledged VGM / placeholder seal', () => {
  const sailing = {
    id: 'SAIL-MSC-437W',
    vesselName: 'MSC JADE',
    voyageNo: '437W',
    polCode: 'INMUN',
    hblIds: ['HBL-1'],
  } as any;
  const hbls = [
    {
      id: 'HBL-1',
      hblNumber: 'HBL-1',
      shipmentId: 'SHIP-1',
      oceanVessel: 'MSC JADE',
      voyageNo: '437W',
      portOfLoading: 'MUNDRA',
      portOfDischarge: 'HAMBURG',
      fpodName: 'HAMBURG',
      shipperName: 'Shipper A',
      consigneeText: 'Consignee A',
      notifyPartyText: 'Notify A',
      cargoDescription: 'CERAMIC TILES',
      hsCodes: ['69072100'],
      packageCountAndType: '100 BOXES',
      freeDaysQty: 14,
      shippingBills: [{ sbNo: '7557678', sbDate: '01-12-2026', leoDate: '02-12-2026' }],
      containers: [{ containerNumber: 'MSKU2345619', containerType: "40'HC", sealNumber: 'SEAL', packageCount: 100, grossWeightKg: 24000 }],
    },
    {
      id: 'HBL-2',
      hblNumber: 'HBL-2',
      shipmentId: 'SHIP-2',
      oceanVessel: 'MSC JADE',
      voyageNo: '437W',
      portOfLoading: 'MUNDRA',
      portOfDischarge: 'HAMBURG',
      fpodName: 'HAMBURG',
      shipperName: 'Shipper B',
      consigneeText: 'Consignee B',
      notifyPartyText: 'Notify B',
      cargoDescription: 'ZINC OXIDE RESIDUES (DOUBLE CHARGED)',
      hsCodes: ['79020010'],
      packageCountAndType: '24 BAGS',
      commodityClass: 'HAZARDOUS',
      freeDaysQty: 14,
      shippingBills: [{ sbNo: '7557999', sbDate: '01-12-2026', leoDate: '02-12-2026' }],
      containers: [{ containerNumber: 'MSKU2345671', containerType: "20'GP", sealNumber: 'SL9912', packageCount: 24, grossWeightKg: 24800 }],
    },
  ] as any[];

  const linked = getVoyageLinkedHbls(sailing, { hbls });
  assert.equal(linked.length, 2); // No short-circuit!
  assert.equal(resolveHblFreeDaysClause(hbls[0]), '14 DAYS FREE DETENTION AT DESTINATION');
  assert.ok(validateCleanGoodsText('CERAMIC TILES ,100 ,100').length > 0);

  const check = checkVoyage(
    sailing,
    {
      hbls,
      vgmDeclarations: [],
      dgShipments: [{ id: 'dg-2', shipmentId: 'SHIP-2', hblNumber: 'HBL-2', unNumber: 'UN3077', imdgClass: '9', status: 'DGD Submitted' } as any],
    },
    { requireVgm: true, requireSeal: true, requireCleanGoods: true, requireCustomsClearance: true }
  );
  assert.equal(check.isValid, false);
  assert.ok(check.errors.some(e => e.includes("placeholder container seal")));
  assert.ok(check.errors.some(e => e.includes('UN3077')));
  assert.ok(check.errors.some(e => e.includes('VGM1')));
  assert.ok(check.errors.some(e => e.includes('internal/debug')));
});

test('DG2 / DG7: UN3077 renders N/A solid flashpoint and IMDG Table 7.2.4 detects acid/alkali conflict', () => {
  const fp = resolveDgFlashPoint('UN3077', '11°C c.c.', '9');
  assert.equal(fp, 'N/A (Solid — Class 9)');
  const note = resolveDgHandlingNote('UN3077', '9', true);
  assert.ok(!/sources of ignition/i.test(note));
  assert.equal(checkDgSegregation('UN1789', 'UN1824').severity, 'INCOMPATIBLE');
});

test('SI1 / IGM2: SI extraction stays strictly anchored to rawContent and IGM flags bad container check digits', () => {
  const siRaw = `Booking Ref: MAPS-EXP-BKG-992
Commodity: Bauxite Lump in Bulk Bag
Port of Loading: Kandla (INIXY)
Discharge: Qingdao, China
Quantity: 10 x 20' Dry Containers
Weight: 275,000 Kgs total`;
  const extracted = extractShippingInstructionFromText(siRaw);
  assert.equal(extracted.fields.shipperName.value, '');
  assert.equal(extracted.fields.hsCode.value, '');
  assert.equal(extracted.fields.equipmentSummary.value, "10 x 20' Dry Containers");
  assert.equal(extracted.fields.cargoDescription.value, 'Bauxite Lump in Bulk Bag');
  assert.notEqual(extracted.overallConfidence, 89);

  const igm = extractIgmDraftFromText('VESSEL: MSC JADE / 439W\nHBL: LCMUNHAM2600299 | 1x40HC MSCU7710924');
  assert.equal(igm.containers[0].isoValid, false);
  assert.equal(igm.containers[0].expectedCheckDigit, 6);
});
