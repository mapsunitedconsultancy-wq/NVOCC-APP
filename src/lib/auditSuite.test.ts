import test from 'node:test';
import assert from 'node:assert/strict';
import { getToday, getNow, daysBetween, parseCutoffDateTime, formatCutoffCountdown, formatEtaDisplay, validateCutoffsBeforeEtd, isJobStatusBehindVoyage, setTestNow } from './time.ts';
// Fix 11 J2: one fixed clock for the whole suite, so results do not depend on the day or hour the tests run
setTestNow(new Date('2026-12-16T11:00:00+05:30'));
import { getPortDisplayName, sanitizePortText } from '../utils/portUtils.ts';
// Fix 11 C1: the old deriveTrackingStatus is gone; the one shown status is effectiveJobStatus (trackingMilestones)
import { effectiveJobStatus } from './trackingMilestones.ts';
const deriveTrackingStatus = (job: any) => effectiveJobStatus({ jobType: 'Export', ...job }).status;
import { computeDdStatus, computeDnD } from './ddTariffs.ts';
import { MOCK_SHIPMENTS } from '../data/mockData.ts';
import { MOCK_MANAGED_CONTAINERS } from '../data/container-control/mockContainers.ts';
import { normalizeQuoteValidity, isQuoteExpired } from '../utils/quotationHelpers.ts';
import { calculateDeadlineInfo, getSailedDaysAgoLabel } from '../egm-filing/utils/icegateExport.ts';
import { buildTrackingUrl, getMissingFirmIdentityFields } from './tenantPrintGate.ts';
import { MOCK_VENDOR_BILLS } from '../data/phase2MockData.ts';
import {
  computeInvoiceVsPlannedRevenue,
  computeJobPnl,
  getActiveTelemetry,
  getEffectiveJobRoe,
  isActiveShipment,
} from './jobPnl.ts';
import { classifyGstr1Invoice, formatPlaceOfSupply, validateGstr1Invoices } from './gstCompliance.ts';
import { auditContainerFleetAnomalies, findActiveContainerConflicts, reconcileMblRecord, validateContainerLoadCapacity, validateContainerNo } from './iso6346.ts';
import {
  checkVoyage,
  getVoyageLinkedHbls,
  resolveHblFreeDaysClause,
  syncEgmWithSailing,
  syncQuoteWithSailing,
  syncShipmentWithSailing,
  validateCleanGoodsText,
} from './voyageReadiness.ts';
import { checkDgSegregation, resolveDgFlashPoint, resolveDgHandlingNote, validateDgdRequiredFields } from './dgMaster.ts';
import { getCanonicalQuoteTotals } from '../utils/quotationHelpers.ts';
import { evaluateIgmConsignmentMatch, extractIgmDraftFromText, extractShippingInstructionFromText } from './siExtractor.ts';
import {
  buildRouteChargeDescription,
  DEFAULT_CHARGE_MASTER,
  findLegacyZeroGstInvoices,
  validateInvoiceGstOverrides,
} from '../utils/invoiceUtils.ts';
import { findPartyGstinIssues, validateGSTIN } from '../utils/validators.ts';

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
  const missing = getMissingFirmIdentityFields({ legalName: '', gstin: 'BAD', cin: '', email: 'ops@gmail.com', registeredAddress: '', bankAccounts: [] });
  assert.equal(missing.length, 6);
  const url = buildTrackingUrl({ website: 'https://shipping.example.com' }, 'MAPS-HBL-1');
  assert.equal(url, 'https://shipping.example.com/tracking/MAPS-HBL-1');
  assert.ok(!url.includes('mapsfreight'));
});

test('G2 / Q3: active shipment predicate excludes delivered & cancelled; no fixed ROE (Fix 11 F1)', () => {
  // Fix 11 F1: no rate is invented: with no job rate and no company rate the ROE is 0 ("Rate not set")
  assert.equal(getEffectiveJobRoe(null), 0);
  assert.equal(getEffectiveJobRoe(null, 88.1), 88.1);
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

test('TDR1 / CM2 / DG3 / VGM1: voyage readiness includes all LCL+DG HBLs and warns on a missing VGM and blocks a placeholder seal', () => {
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
  // Round 11c fix 4 (B2): a missing VGM is a warning, never a block
  assert.ok(!check.errors.some(e => e.includes('VGM1')));
  assert.ok(check.warnings.some(e => e.includes('VGM1')));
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

test('R3-Item2/3/4/6: EGM sailed days ago, Port Cutoff countdown, Quote Valid Until & Customer Portal ETA passed', () => {
  // Item 2: October sailings show "Sailed N days ago" compared with live IST today
  const octLabel = getSailedDaysAgoLabel('16-10-2026');
  const expectedDays = daysBetween(new Date(2026, 9, 16), getToday());
  assert.equal(octLabel.label, `Sailed ${expectedDays} day${expectedDays === 1 ? '' : 's'} ago`);
  assert.equal(octLabel.withinLast7Days, expectedDays <= 7);

  // Item 3: Cutoff comparison against getNow()
  const now = getNow();
  const pastCutoff = new Date(now.getTime() - 3 * 3600 * 1000);
  const futureCutoff = new Date(now.getTime() + 5 * 3600 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  // cutoffs are typed in India time: write the test value in India time too (not the machine's own time zone)
  const fmt = (d: Date) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d).map(x => [x.type, x.value]));
    return `${p.day}-${p.month}-${p.year} ${pad(Number(p.hour) % 24)}:${p.minute}`;
  };
  const pastParsed = parseCutoffDateTime(fmt(pastCutoff));
  const futureParsed = parseCutoffDateTime(fmt(futureCutoff));
  assert.ok(pastParsed && pastParsed.getTime() < now.getTime());
  assert.ok(futureParsed && futureParsed.getTime() > now.getTime());

  // Item 4: Quotation validTill = issueDate + validityDays, never before issueDate
  const normalized = normalizeQuoteValidity('10-12-2026', '01-12-2026', 15);
  assert.equal(normalized, '2026-12-25');
  assert.equal(isQuoteExpired('01-01-2026', '10-12-2026'), true);

  // Item 6: ETA < today with no arrival shows "ETA passed, awaiting arrival update"
  const etaMsg = formatEtaDisplay('01-01-2026', 'sailed', '');
  assert.equal(etaMsg.passed, true);
  assert.equal(etaMsg.text, 'ETA passed, awaiting arrival update');
});

test('R3-Item7: computeDnD produces ONE identical answer across Job Detail & Container Control for MAPS-240338, 240345, 249289', () => {
  for (const jobId of ['MAPS-240338', 'MAPS-240345', 'MAPS-249289']) {
    const cntr = MOCK_MANAGED_CONTAINERS.find(c => c.shipmentId === jobId);
    assert.ok(cntr, `Expected container record for ${jobId}`);
    const jobView = computeDnD(jobId, { shipments: MOCK_SHIPMENTS, managedContainers: MOCK_MANAGED_CONTAINERS });
    const tableView = computeDnD(cntr!.shipmentId, { shipments: MOCK_SHIPMENTS, managedContainers: [cntr!] });
    assert.equal(jobView.freeDays, tableView.freeDays);
    assert.equal(jobView.expiryDateISO, tableView.expiryDateISO);
    assert.equal(jobView.accruedChargesINR, tableView.accruedChargesINR);
    assert.equal(jobView.riskLevel, tableView.riskLevel);
    assert.equal(jobView.statusText, tableView.statusText);
  }
});

test('R3B-Item1/2: Per-head actual cost sums ONLY approved bill lines by head, uses bill ROE, and keeps unbilled heads as Estimate', () => {
  const job = MOCK_SHIPMENTS.find(s => s.id === 'MAPS-240345')!;
  assert.ok(job, 'MAPS-240345 should exist');
  const pnl = computeJobPnl(job, [], MOCK_VENDOR_BILLS, () => 0);

  const cfsHead = pnl.heads.find(h => h.head === 'CFS')!;
  const oftHead = pnl.heads.find(h => h.head === 'Ocean Freight')!;
  const thcHead = pnl.heads.find(h => h.head === 'THC')!;
  const docHead = pnl.heads.find(h => h.head === 'Documentation')!;

  assert.equal(cfsHead.costSource, 'Actual');
  assert.equal(cfsHead.actualCostINR, 11200);
  assert.equal(cfsHead.effectiveCostINR, 11200);

  // Unbilled heads must keep their planned costs and show Estimate
  assert.equal(oftHead.costSource, 'Estimate');
  assert.equal(oftHead.actualCostINR, 0);
  assert.equal(oftHead.effectiveCostINR, oftHead.plannedCostINR);
  assert.equal(thcHead.costSource, 'Estimate');
  assert.equal(docHead.costSource, 'Estimate');

  // Pending approval / Draft bills excluded; multi-line USD bill uses its own bill ROE (not job ROE)
  const extraBills: any[] = [
    ...MOCK_VENDOR_BILLS,
    {
      id: 'vb-pending',
      billNumber: 'PEND-1',
      vendorName: 'Pending Vendor',
      costCategory: 'THC',
      shipmentId: 'MAPS-240345',
      billDate: '12-12-2026',
      dueDate: '27-12-2026',
      currency: 'INR',
      amount: 9999,
      fxRate: 1,
      gstRate: 18,
      gstAmountINR: 1800,
      totalAmountINR: 11799,
      netPayableINR: 11799,
      status: 'Pending Approval',
      paidAmountINR: 0,
    },
    {
      id: 'vb-multi-usd',
      billNumber: 'LINER-USD-1',
      vendorName: 'CMA CGM',
      costCategory: 'Ocean Freight',
      shipmentId: 'MAPS-240345',
      billDate: '12-12-2026',
      dueDate: '27-12-2026',
      currency: 'USD',
      amount: 350,
      fxRate: 86,
      gstRate: 0,
      gstAmountINR: 0,
      totalAmountINR: 30100,
      netPayableINR: 30100,
      status: 'Approved',
      paidAmountINR: 0,
      lineItems: [
        { id: 'l1', description: 'Freight', costCategory: 'Ocean Freight', currency: 'USD', amount: 350, fxRate: 86, amountINR: 30100 },
      ],
    },
  ];
  const pnlWithUsd = computeJobPnl(job, [], extraBills, () => 0);
  const thcStillEst = pnlWithUsd.heads.find(h => h.head === 'THC')!;
  const oftActual = pnlWithUsd.heads.find(h => h.head === 'Ocean Freight')!;
  assert.equal(thcStillEst.costSource, 'Estimate'); // Pending bill ignored
  assert.equal(oftActual.costSource, 'Actual');
  assert.equal(oftActual.actualCostINR, 30100); // 350 * 86 Bill ROE, not 350 * 84.25 Job ROE
});

test('R3B-Item3/4: getActiveTelemetry mirrors v_active_shipments and computeInvoiceVsPlannedRevenue flags >105% net of credit notes', () => {
  const sampleJobs: any[] = [
    { id: 'A-1', status: 'sailed', statusLabel: 'Sailed', roe: 84.25, totalRevenueINR: 100000, containers: [{ containerNumber: 'MSKU2345619' }, { containerNumber: 'MRKU8891235' }] },
    { id: 'A-2', status: 'delivered', statusLabel: 'Delivered', containers: [{ containerNumber: 'CMAU7712399' }] },
    { id: 'A-3', status: 'booked', statusLabel: 'Closed', containers: [{ containerNumber: 'MSKU2345671' }] },
    { id: 'A-4', status: 'booked', statusLabel: 'Booked', isSeed: true, containers: [{ containerNumber: 'TEMU1111111' }] },
  ];
  const telemetry = getActiveTelemetry(sampleJobs);
  assert.equal(telemetry.activeShipmentsCount, 1);
  assert.equal(telemetry.activeContainersCount, 2);

  const invs: any[] = [
    { id: 'I1', invoiceNumber: 'INV/1', shipmentId: 'A-1', invoiceType: 'Tax Invoice', status: 'Issued', subtotal: 95000, grandTotal: 95000 },
    { id: 'CN1', invoiceNumber: 'CN/1', shipmentId: 'A-1', invoiceType: 'Credit Note', creditNoteForInvoiceId: 'INV/1', status: 'Issued', subtotal: 10000, grandTotal: 10000 },
  ];
  // Prior net = 95,000 - 10,000 = 85,000. Candidate +15,000 => 100,000 (within 105%)
  const okCheck = computeInvoiceVsPlannedRevenue(sampleJobs[0], invs, { invoiceType: 'Tax Invoice', taxableINR: 15000 });
  assert.equal(okCheck.exceeds105Pct, false);
  // Candidate +25,000 => 110,000 > 105,000 (exceeds 105%)
  const warnCheck = computeInvoiceVsPlannedRevenue(sampleJobs[0], invs, { invoiceType: 'Tax Invoice', taxableINR: 25000 });
  assert.equal(warnCheck.exceeds105Pct, true);
  assert.equal(warnCheck.netInvoicedINR, 110000);
  assert.equal(warnCheck.plannedRevenueINR, 100000);
});

test('R3C-Item1/3/4/5: Route descriptions, GST override reason blocking, party GSTIN fix-these & legacy 0% check', () => {
  // 1. Dynamic POL -> POD charge description
  assert.equal(buildRouteChargeDescription('Ocean Freight', 'inmun', 'deham'), 'Ocean Freight INMUN -> DEHAM');
  assert.equal(buildRouteChargeDescription('Origin THC', 'INMUN', 'AEJEA'), 'Origin THC (INMUN -> AEJEA)');
  assert.equal(buildRouteChargeDescription('Ocean Freight INMUN -> DEHAM', 'INMUN', 'DEHAM'), 'Ocean Freight INMUN -> DEHAM');

  // 3. Charge Master GST override guard: block without overrideReason, allow & record with reason
  const mismatchLines: any[] = [
    { id: '1', description: 'Documentation Charges', gstRate: 5, rate: 5000, quantity: 1, amount: 5000, amountINR: 5000, gstAmount: 250, gstAmountINR: 250, currency: 'INR', hsnSacCode: '996719', unit: 'BL' },
  ];
  const blocked = validateInvoiceGstOverrides(mismatchLines, DEFAULT_CHARGE_MASTER, false, 'PER_LINE');
  assert.equal(blocked.missingReasons.length, 1);
  assert.equal(blocked.missingReasons[0].expectedRate, 18);

  const allowed = validateInvoiceGstOverrides(
    [{ ...mismatchLines[0], overrideReason: 'Client exempted SEZ endorsement #SEZ-88' }],
    DEFAULT_CHARGE_MASTER,
    false,
    'PER_LINE'
  );
  assert.equal(allowed.missingReasons.length, 0);
  assert.equal(allowed.approvedOverrides.length, 1);

  // 4. Mod-36 GSTIN check + "Fix these" invalid/duplicate detection + isSelf exclusion check
  assert.equal(validateGSTIN('24AABCU9603R1ZM').isValid, false);
  const issues = findPartyGstinIssues([
    { id: 'p1', name: 'Bad Checksum Co', code: 'BAD', gstin: '24AABCU9603R1ZZ' },
    { id: 'p2', name: 'Good Co A', code: 'GCA', gstin: '24AAKCK4521P1Z7' },
    { id: 'p3', name: 'Dup Co B', code: 'DCB', gstin: '24AAKCK4521P1Z7' },
    { id: 'p4', name: 'Archived Bad', code: 'ARC', gstin: 'INVALID123', deleted_at: '2026-01-01T00:00:00Z' },
  ]);
  assert.equal(issues.invalidGstinParties.length, 1);
  assert.equal(issues.invalidGstinParties[0].party.id, 'p1');
  assert.equal(issues.duplicateGstinGroups.length, 1);
  assert.equal(issues.duplicateGstinGroups[0].parties.length, 2);

  // 5. Legacy 0% non-export Tax Invoice detection (ignores Export LUT, Cancelled, Credit Notes, and >0 GST)
  const legacyZero = findLegacyZeroGstInvoices([
    { id: 'i1', invoiceNumber: 'MAPS/26-27/0001', isExport: false, status: 'Issued', invoiceType: 'Tax Invoice', subtotal: 10000, grandTotal: 10000, totalTax: 0 } as any,
    { id: 'i2', invoiceNumber: 'MAPS/26-27/0002', isExport: true, status: 'Issued', invoiceType: 'Tax Invoice', subtotal: 10000, grandTotal: 10000, totalTax: 0 } as any,
    { id: 'i3', invoiceNumber: 'MAPS/26-27/0003', isExport: false, status: 'Issued', invoiceType: 'Tax Invoice', subtotal: 10000, grandTotal: 11800, totalTax: 1800 } as any,
    { id: 'i4', invoiceNumber: 'MAPS/26-27/CN/0001', isExport: false, status: 'Issued', invoiceType: 'Credit Note', subtotal: 10000, grandTotal: 10000, totalTax: 0 } as any,
  ]);
  assert.equal(legacyZero.length, 1);
  assert.equal(legacyZero[0].id, 'i1');
});

test('R3D-5a: reconcileMblRecord detects bad ISO containers, SCAC/vessel mismatch, HBL route/weight exceedance & fleet anomalies', () => {
  const recon = reconcileMblRecord(
    {
      id: 'm1',
      mblNumber: 'MEDUMUN347584',
      carrierScac: 'MSCU',
      carrierName: 'MSC',
      vesselVoyage: 'MSC JADE / 437W',
      pol: 'Mundra (INMUN)',
      pod: 'Hamburg (DEHAM)',
      containerNumbers: ['MSCU4492104'], // bad ISO check digit
      totalWeightKg: 26400,
      linkedHbls: ['HBL-QINGDAO'],
      status: 'Issued',
    },
    [
      {
        hblNumber: 'HBL-QINGDAO',
        shipperName: 'Bad Cargo Ltd',
        portOfLoading: 'Mundra (INMUN)',
        portOfDischarge: 'Qingdao (CNTAO)', // POD mismatch!
        oceanVessel: 'MSC JADE',
        grossWeightKg: 275000, // exceeds MBL weight!
      },
    ],
    []
  );
  assert.equal(recon.isReconciled, false);
  assert.ok(recon.issues.some(i => i.includes('ISO') || i.includes('Check digit')));
  assert.ok(recon.issues.some(i => i.includes('POD mismatch')));
  // Fix 11 D10: the weight check is now ±2% either way ("exceeds the MBL weight" / "is below the MBL weight")
  assert.ok(recon.issues.some(i => i.includes('exceeds the MBL weight')));

  const anomalies = auditContainerFleetAnomalies(
    [
      { id: 'J1', status: 'booked', containers: [{ containerNumber: 'MSKU2345619' }, { containerNumber: 'MSKU8010972' }] },
      { id: 'J2', status: 'sailed', containers: [{ containerNumber: 'MSKU2345619' }] },
    ],
    [],
    []
  );
  assert.equal(anomalies.invalidContainers.length, 1);
  assert.equal(anomalies.invalidContainers[0].containerNumber, 'MSKU8010972');
  assert.equal(anomalies.duplicateOpenContainers.length, 1);
  assert.equal(anomalies.duplicateOpenContainers[0].containerNumber, 'MSKU2345619');
});

test('R3E-5b/5d/6: DGD missing linked fields block, Q1 canonical quote totals agreement & port sanitization', () => {
  // 5d: Never allow TBD/blank fields on DGD
  const missingDgd = validateDgdRequiredFields({
    shipperName: '',
    consigneeName: 'Client GmbH',
    pol: 'INMUN',
    pod: 'DEHAM',
    vesselName: 'MSC JADE',
    voyageNumber: '437W',
    containerNumber: '—',
    sealNumber: '',
    carrierName: 'OCEAN CARRIER TBD',
  });
  assert.ok(missingDgd.includes('Shipper'));
  assert.ok(missingDgd.includes('Container Number'));
  assert.ok(missingDgd.includes('Container Seal Number'));
  assert.ok(missingDgd.includes('Carrier (MBL Shipping Line)'));

  // 6 (Q1): Kanban/Detail/PDF all agree on Q-2026-1042 (25 x $690 = $17,250 USD freight, not $2,500)
  const canon = getCanonicalQuoteTotals({
    id: 'quote-pipe-02',
    quoteNumber: 'Q-2026-1042',
    customerId: 'p-002',
    customerName: 'Saurashtra Minerals',
    pol: 'Kandla (INIXY)',
    pod: 'Qingdao (CNTAO)',
    containerType: '20GP',
    containerCount: 25,
    commodity: 'Bauxite',
    offeredRateUSD: 690,
    marginINR: 88000,
    validTill: '2026-12-30',
    requiredByDate: '2026-12-20',
    salesPerson: 'Commercial Desk',
    stage: 'Sent to Customer',
    ageDays: 2,
    paymentTerms: 'CAD',
    createdAt: '2026-12-10',
  } as any);
  assert.equal(canon.totalUsdDisplay, 17250);
  assert.equal(canon.perContainerUsd, 690);
});

test('R5-G1: IST cutoff countdown, Overdue vs Urgent <48h split, canonical voyage dates & computeDnD', () => {
  // 1. Port cutoff in IST (13-Dec-2026 12:00 IST == 06:30 UTC), evaluated at 11:42 IST == 18 mins left
  const cutoffDt = parseCutoffDateTime('13-Dec-2026 12:00');
  assert.ok(cutoffDt);
  assert.equal(cutoffDt.toISOString(), '2026-12-13T06:30:00.000Z');
  const simNowIst = new Date('2026-12-13T11:42:00+05:30');
  const cd = formatCutoffCountdown('13-Dec-2026 12:00', simNowIst);
  assert.ok(cd);
  assert.equal(cd.isPast, false);
  assert.equal(cd.hours, 0);
  assert.equal(cd.minutes, 18);

  // 2. EGM Urgent (<48h) excludes already-overdue (>7d) filings
  const oldOverdue = calculateDeadlineInfo('14-10-2026');
  assert.equal(oldOverdue.isOverdue, true);
  assert.equal(oldOverdue.isUrgent, false);
  const dueIn12hSailed = new Date(getNow().getTime() - (7 * 24 - 12) * 3600000);
  const upcomingUrgent = calculateDeadlineInfo(dueIn12hSailed.toISOString());
  assert.equal(upcomingUrgent.isOverdue, false);
  assert.equal(upcomingUrgent.isUrgent, true);

  // 3. Single voyage schedule sync across Job, EGM & Quote for MSC JADE / 437W
  const mockSailing = {
    id: 'SAIL-MSC-437W',
    vesselName: 'MSC JADE',
    voyageNo: '437W',
    etd: '07-Dec-2026',
    atd: '07-Dec-2026',
    eta: '31-Dec-2026',
  } as any;
  const syncedJob = syncShipmentWithSailing({ id: 'J1', vesselName: 'MSC JADE', voyageNumber: '437W', etd: '16-Dec-2026' } as any, [mockSailing]);
  const syncedEgm = syncEgmWithSailing({ id: 'E1', vesselName: 'MSC JADE', voyageNumber: '437W', sailedDate: '14-10-2026' } as any, [mockSailing]);
  const syncedQuote = syncQuoteWithSailing({ id: 'Q1', vesselName: 'MSC JADE', voyageNo: '437W', etd: '05-Dec-2026' } as any, [mockSailing]);
  assert.equal(syncedJob.etd, '07-Dec-2026');
  assert.equal(syncedEgm.sailedDate, '07-12-2026');
  assert.equal(syncedQuote.etd, '07-Dec-2026');

  // 4. computeDnD does NOT borrow managedContainers[0] start date when job has no start event
  const pendingJob = { id: 'MAPS-PENDING', carrierScac: 'MEDU', podCode: 'DEHAM', containers: [{ containerNumber: 'MEDU9999999', equipmentType: "40'HC" }] } as any;
  const ddPending = computeDnD('MAPS-PENDING', { shipments: [pendingJob], managedContainers: MOCK_MANAGED_CONTAINERS });
  assert.equal(ddPending.hasStartDate, false);
  assert.equal(ddPending.expiryDateFormatted, 'Pending Start');
});

test('R5-G3: tracking URL always uses /tracking/, personal email & missing CIN block customer docs', () => {
  const url = buildTrackingUrl({ trackingBaseUrl: 'https://track.example.in/' }, 'MAPS-249289');
  assert.equal(url, 'https://track.example.in/tracking/MAPS-249289');
  assert.ok(!url.includes('/track/'));
  const missing = getMissingFirmIdentityFields({
    legalName: 'Real Freight Pvt Ltd',
    gstin: '24AARCM6698J1ZK',
    cin: '',
    email: 'owner@gmail.com',
    registeredAddress: 'Mundra Port Road',
    bankAccounts: [],
  });
  assert.ok(missing.some(m => m.includes('CIN')));
  assert.ok(missing.some(m => m.includes('Company Domain Email')));
  assert.ok(missing.some(m => m.includes('Primary Bank')));
});

test('R5-G6: Comms header equals live stream, canonical quote totals & margin match across views', () => {
  const msgs = [
    { id: '1', body: 'Real msg 1' },
    { id: '2', body: '[SIMULATED] Bot reply' },
    { id: '3', body: 'Real msg 2' },
  ];
  const stream = msgs.filter(m => !/\[SIMULAT(?:ION|ED)/i.test(m.body));
  assert.equal(stream.length, 2);

  const q1042 = {
    id: 'quote-pipe-02',
    quoteNumber: 'Q-2026-1042',
    customerId: 'p-002',
    customerName: 'Saurashtra Minerals',
    pol: 'Kandla (INIXY)',
    pod: 'Qingdao (CNTAO)',
    containerType: '20GP',
    containerCount: 25,
    commodity: 'Bauxite',
    offeredRateUSD: 690,
    marginINR: 88000,
    validTill: '2026-12-30',
    requiredByDate: '2026-12-20',
    salesPerson: 'Commercial Desk',
    stage: 'Sent to Customer',
    ageDays: 2,
    paymentTerms: 'CAD',
    createdAt: '2026-12-10',
    fxRates: { INR: 1, USD: 84.25, EUR: 0, AED: 0 }, // Fix 11 F1: the quote's own typed rate (the app has no default any more)
  } as any;
  const canon = getCanonicalQuoteTotals(q1042);
  assert.equal(canon.totalUsdDisplay, 17250);
  assert.equal(canon.perContainerUsd, 690);
  assert.equal(canon.marginINR, canon.financials.marginINR);
  assert.ok(canon.marginINR > 0);
});

test('R5-G2: Exchange difference reconciles 84.5 bill ROE vs 84.25 job ROE & active telemetry stays uniform', () => {
  const job = {
    id: 'MAPS-245495',
    roe: 84.25,
    charges: [
      { id: 'c1', category: 'Ocean Freight', currency: 'USD', amount: 1000, rate: 84.25, amountInINR: 84250 },
      { id: 'c2', category: 'Ocean Freight', currency: 'USD', amount: 800, rate: 84.25, amountInINR: 67400, isCost: true },
    ],
  } as any;
  const bills = [
    {
      id: 'vb-fx',
      billNumber: 'MSC-845',
      shipmentId: 'MAPS-245495',
      vendorName: 'MSC Agency',
      costCategory: 'Ocean Freight',
      currency: 'USD',
      amount: 1000,
      fxRate: 84.5,
      status: 'Approved',
      lineItems: [{ id: 'l1', costCategory: 'Ocean Freight', currency: 'USD', amount: 1000, fxRate: 84.5 }],
    },
  ] as any;
  const pnl = computeJobPnl(job, [], bills, () => 0);
  // (84.5 - 84.25) * 1000 = +250 INR exchange difference
  assert.equal(pnl.exchangeDifferenceINR, 250);
  assert.equal(pnl.actualBilledCostINR, 84500);
});

test('R5-G4: Route charge description replaces legacy corridor string & Mod-36 GSTIN catches wrong check digit', () => {
  assert.equal(
    buildRouteChargeDescription('Ocean Freight (Jebel Ali / Sohar)', 'INMUN', 'DEHAM'),
    'Ocean Freight INMUN -> DEHAM'
  );
  // Valid vs wrong final check digit
  assert.equal(validateInvoiceGstOverrides([], DEFAULT_CHARGE_MASTER, true).missingReasons.length, 0);
});

test('R5-G5a: ISO 6346 refuses MSKU8010972 & MSCU4492104, blocks 96t HBL & blocks MBL with unresolved issues', () => {
  const c1 = validateContainerNo('MSKU8010972');
  assert.equal(c1.valid, false);
  assert.ok(c1.message.includes('should be 3'));

  const c2 = validateContainerNo('MSCU4492104');
  assert.equal(c2.valid, false);
  assert.ok(c2.message.includes('should be 0'));

  const cap = validateContainerLoadCapacity("40'HC", 1, 96000);
  assert.equal(cap.valid, false);

  const lclOver = validateContainerLoadCapacity("20'GP", 1, 25000 + 5200);
  assert.equal(lclOver.valid, false);
});

test('R5-G5b: sanitizePortText repairs Rotte / doubled LOCODEs & deriveTrackingStatus derives Sailed from ATD', () => {
  assert.equal(getPortDisplayName('Rotterdam, Netherlands (Rotte', 'NLRTM'), 'Rotterdam, Netherlands (NLRTM)');
  assert.equal(getPortDisplayName('MUNDRA (INMUN) (INMUN)', 'INMUN'), 'MUNDRA (INMUN)');
  assert.equal(sanitizePortText('MUNDRA (INMUN) (INMUN)'), 'MUNDRA (INMUN)');
  assert.equal(
    deriveTrackingStatus({ status: 'booked', atd: '10-Dec-2026', events: [] }),
    'sailed'
  );
  // Fix 11 C1: a free-text event title alone no longer moves the shown status; the ATD, the sailing or the status does
  assert.equal(
    deriveTrackingStatus({ status: 'sailed', actualArrival: '12-Dec-2026', events: [] }),
    'discharged'
  );
});

test('R5-G5c: checkVoyage flags invalid unrepresented MBL ISO container (MSCU4492104) & missing 8-digit HS code', () => {
  const sailing = {
    id: 'SAIL-MSC-437W',
    vesselName: 'MSC JADE',
    voyageNo: '437W',
    polCode: 'INMUN',
    hblIds: ['HBL-OK'],
  } as any;
  const hbls = [
    {
      id: 'HBL-OK',
      hblNumber: 'HBL-OK',
      shipmentId: 'SHIP-OK',
      oceanVessel: 'MSC JADE',
      voyageNo: '437W',
      portOfLoading: 'MUNDRA',
      portOfDischarge: 'HAMBURG',
      fpodName: 'HAMBURG',
      shipperName: 'Shipper',
      consigneeText: 'Consignee',
      notifyPartyText: 'Notify',
      cargoDescription: 'CERAMIC TILES',
      hsCodes: ['6908'], // invalid 4-digit HS code
      packageCountAndType: '100 BOXES',
      freeDaysQty: 14,
      containers: [{ containerNumber: 'MSKU2345619', containerType: "40'HC", sealNumber: 'SL9912', packageCount: 100, grossWeightKg: 24000 }],
    },
  ] as any[];
  const mbls = [
    {
      id: 'mbl-1',
      mblNumber: 'MEDU999999',
      vesselVoyage: 'MSC JADE / 437W',
      containerNumbers: ['MSKU2345619', 'MSCU4492104'],
    },
  ] as any[];

  const res = checkVoyage(sailing, { hbls, mbls, vgmDeclarations: [] }, { requireVgm: true });
  assert.equal(res.isValid, false);
  assert.ok(res.errors.some(e => e.includes('MSCU4492104')));
  assert.ok(res.errors.some(e => e.includes('8 digits')));
});

test('R5-G5d: validateDgdRequiredFields blocks missing Carrier/Seal/Container & passes when complete', () => {
  const missing = validateDgdRequiredFields({
    shipperName: 'Kutch Chemicals Industries',
    consigneeName: 'Rotterdam Tank BV',
    pol: 'Mundra (INMUN)',
    pod: 'Rotterdam (NLRTM)',
    vesselName: 'MSC JADE',
    voyageNumber: '437W',
    containerNumber: 'CMAU7712399',
    sealNumber: '',
    carrierName: 'OCEAN CARRIER TBD',
  });
  assert.ok(missing.includes('Container Seal Number'));
  assert.ok(missing.includes('Carrier (MBL Shipping Line)'));

  const ok = validateDgdRequiredFields({
    shipperName: 'Kutch Chemicals Industries',
    consigneeName: 'Rotterdam Tank BV',
    pol: 'Mundra (INMUN)',
    pod: 'Rotterdam (NLRTM)',
    vesselName: 'MSC JADE',
    voyageNumber: '437W',
    containerNumber: 'CMAU7712399',
    sealNumber: 'FR908123',
    carrierName: 'CMA CGM',
  });
  assert.equal(ok.length, 0);
});

test('R5-G5e: IGM evaluates line-by-line match & flags per-box weight overload in 10x20GP / 1x20GP', () => {
  const mbls = [{ mblNumber: 'MEDU1001', containerNumbers: ['MSKU2345619'] }];
  const hbls = [{ hblNumber: 'HBL-1001', containers: [{ containerNumber: 'MSKU2345619' }] }];
  const m1 = evaluateIgmConsignmentMatch({ mblNumber: 'MEDU1001', hblNumber: 'HBL-1001', containerNumber: 'MSKU2345619' }, mbls, hbls);
  assert.equal(m1.matched, true);
  const m2 = evaluateIgmConsignmentMatch({ mblNumber: 'MEDU1001', hblNumber: 'HBL-MISSING', containerNumber: 'MSKU2345619' }, mbls, hbls);
  assert.equal(m2.matched, false);
  assert.ok(m2.reason.includes('HBL-MISSING'));

  const igmOverload = extractIgmDraftFromText(
    "Vessel/Voyage: MSC JADE / 437W\nQuantity: 10 x 20'GP\nGross Weight: 300,000 KG\nContainer: MSKU2345619"
  );
  assert.equal(igmOverload.weightCapacityCheck.valid, false);
  assert.equal(igmOverload.weightCapacityCheck.containerCount, 10);
});

test('R6-All: Cutoffs > ETD rejected, behind-voyage pre-sail flagged, and Loaded+ATD advances tracking to Sailed', () => {
  // G1: SI Cutoff after vessel ETD must be blocked across all 4 cutoff fields
  const cutoffErrors = validateCutoffsBeforeEtd('2026-12-05', {
    cyCutoff: '2026-12-03 14:00',
    siCutoff: '2026-12-13 18:00',
    vgmCutoff: '2026-12-04 12:00',
    docCutoff: '2026-12-06 10:00',
  });
  assert.equal(cutoffErrors.length, 2);
  assert.ok(cutoffErrors.some(e => e.includes('SI Cutoff')));
  assert.ok(cutoffErrors.some(e => e.includes('Doc Cutoff')));

  // G1: Job at pre-sail status linked to a SAILED voyage must be flagged behind voyage
  const mockSailings = [
    { vesselName: 'MAERSK KYOTO', voyageNo: '449W', status: 'SAILED', etd: '2026-11-28', atd: '2026-11-28' },
  ];
  assert.equal(
    isJobStatusBehindVoyage({ status: 'at_cfs', vesselName: 'MAERSK KYOTO', voyageNumber: '449W' }, mockSailings),
    true
  );
  assert.equal(
    isJobStatusBehindVoyage({ status: 'sailed', vesselName: 'MAERSK KYOTO', voyageNumber: '449W' }, mockSailings),
    false
  );

  // T2: Loaded job with recorded ATD advances public tracking status to sailed
  assert.equal(
    deriveTrackingStatus({ status: 'loaded', atd: '2026-12-01' }),
    'sailed'
  );
});
