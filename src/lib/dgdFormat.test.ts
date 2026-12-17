import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { dgFormProblems, isFlashPointRequired, isPackingGroupExempt, isValidEmsCode } from './dgForm.ts';
import {
  DGD_CONTAINER_PACKING_CERT_TEXT,
  DGD_SHIPPER_DECLARATION_TEXT,
  formatFlashPointForDgd,
  formatProperShippingNameForDgd,
  validateDgdVgmMatch,
} from './dgMaster.ts';
import { buildBlankDgdModel, buildDgdPrintModel, paginateDgdRows } from './dgdModel.ts';
import { buildDgdFormatPdfDoc } from './dgdPdf.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => fs.readFileSync(path.resolve(__dirname, rel), 'utf8');

test('DGD Field Guide: EmS format check, Class 2/7 PG exemption, Class 3 flash point, Marine Pollutant & N.O.S. formatting', () => {
  assert.equal(isValidEmsCode('F-E, S-E'), true);
  assert.equal(isValidEmsCode('F-A, S-B'), true);
  assert.equal(isValidEmsCode('Call fire brigade'), false);
  assert.equal(isValidEmsCode('F-Z, S-A'), false);

  assert.equal(isPackingGroupExempt('2.1'), true);
  assert.equal(isPackingGroupExempt('7'), true);
  assert.equal(isPackingGroupExempt('3'), false);
  assert.equal(isPackingGroupExempt(''), false);

  assert.equal(isFlashPointRequired('3'), true);
  assert.equal(isFlashPointRequired('8 (3)'), true);
  assert.equal(isFlashPointRequired('8'), false);

  // Class 2.1 allows blank PG, while invalid EmS fails and Class 3 without flash point fails
  const gasProblems = dgFormProblems({
    unNumber: 'UN1950',
    properShippingName: 'AEROSOLS',
    imdgClass: '2.1',
    packingGroup: '',
    flashPoint: '',
    netQuantityKg: 500,
    grossWeightKg: 600,
    emsNumber: 'F-D, S-U',
    packageCount: '50',
    packageKind: 'CARTONS',
    emergencyContact: '+91 98250 11111',
  });
  assert.deepEqual(gasProblems, []);

  const class3NoFpProblems = dgFormProblems({
    unNumber: 'UN1263',
    properShippingName: 'PAINT',
    imdgClass: '3',
    packingGroup: 'II',
    flashPoint: '',
    netQuantityKg: 500,
    grossWeightKg: 600,
    emsNumber: 'BAD EMS',
    packageCount: '10',
    packageKind: 'STEEL DRUMS',
    emergencyContact: '+91 98250 11111',
  });
  assert.ok(class3NoFpProblems.some(p => /Flash point/i.test(p)));
  assert.ok(class3NoFpProblems.some(p => /EmS/i.test(p)));

  assert.equal(
    formatProperShippingNameForDgd('CORROSIVE LIQUID, N.O.S.', 'ALUMINIUM CHLORIDE', true),
    'CORROSIVE LIQUID, N.O.S. (ALUMINIUM CHLORIDE) — MARINE POLLUTANT'
  );
  assert.equal(formatFlashPointForDgd('23°C c.c.', '3'), '23°C');
  assert.equal(formatFlashPointForDgd('N/A', '8'), '—');
});

test('DGD Field Guide Fix 2: Box 12 (tare + all cargo) must match container VGM', () => {
  const mismatch = validateDgdVgmMatch({ tareKg: 2200, allCargoKg: 18000, containerVgmKg: 21500 });
  assert.equal(mismatch.grossInclTareKg, 20200);
  assert.equal(mismatch.mismatch, true);
  assert.match(mismatch.message, /20,200.*21,500/);

  const match = validateDgdVgmMatch({ tareKg: 2200, allCargoKg: 18000, containerVgmKg: 20200 });
  assert.equal(match.mismatch, false);
});

test('DGD Model & Vector PDF: builds MAPS-IMDG-DG-DECLARATION-FORMAT layout, paginates >5 rows & outputs valid PDF bytes', async () => {
  const baseItem = {
    id: 'dg-1797331963267',
    declarationNumber: 'ACME/DGD/26-27/0001',
    shipmentId: 'ship-1',
    hblNumber: 'ACMUNHAM260001',
    containerNumber: 'TGHU4512070',
    containerType: "20'GP",
    tareKg: 2200,
    unNumber: 'UN1263',
    properShippingName: 'PAINT',
    imdgClass: '3',
    packingGroup: 'II' as const,
    flashPoint: '23',
    marinePollutant: true,
    lqEq: 'LQ' as const,
    emsNumber: 'F-E, S-E',
    packageCount: 40,
    packageType: '40 STEEL DRUMS (1A1)',
    grossWeightKg: 10000,
    netQuantityKg: 9200,
    emergencyContact: 'R. Patel +91 98250 12345',
    segregationGroup: 'None',
    status: 'DGD Submitted' as const,
    consigneeNotice: '',
  };

  // 7 DG lines on the same HBL + container => 2 pages (5 + 2)
  const dgShipments = Array.from({ length: 7 }, (_, i) => ({
    ...baseItem,
    id: `dg-${i + 1}`,
    grossWeightKg: 1000,
    netQuantityKg: 900,
    packageCount: 10,
    packageType: '10 DRUMS',
  }));

  const model = buildDgdPrintModel({
    item: dgShipments[0],
    dgShipments,
    shipments: [
      {
        id: 'ship-1',
        jobNumber: 'ACME-EXP-001',
        hblNo: 'ACMUNHAM260001',
        mblNo: 'MAEU99887766',
        shipperName: 'Gujarat Chemicals Ltd',
        shipperAddress: 'GIDC Ankleshwar, Gujarat',
        consigneeName: 'Hamburg Coatings GmbH',
        consigneeAddress: 'Speicherstadt 12, Hamburg',
        polName: 'Mundra',
        polCode: 'INMUN',
        podName: 'Hamburg',
        podCode: 'DEHAM',
        vesselName: 'MV MAERSK SEVILLE',
        voyageNumber: '650W',
        containers: [{ containerNumber: 'TGHU4512070', containerType: "20'GP", sealNumber: 'SEAL7788' }],
      },
    ],
    vgmDeclarations: [
      {
        containerNumber: 'TGHU4512070',
        shipmentId: 'ship-1',
        status: 'Verified',
        method: 'METHOD_1',
        weighbridgeReadingKg: 9200,
        tareWeightKg: 2200,
      },
    ],
    firmDetails: {
      legalName: 'Acme Maritime Pvt Ltd',
      registeredAddress: 'Plot 14, Gandhidham, Gujarat',
      gstin: '24AAAAA0000A1Z5',
      manifestFormatsApproved: true,
    },
    docPrefix: 'ACME',
  });

  assert.equal(model.companyName, 'Acme Maritime Pvt Ltd');
  assert.equal(model.pages.length, 2);
  assert.equal(model.pages[0].length, 5);
  assert.equal(model.pages[1].length, 2);
  assert.equal(model.pages[0][0].marinePollutant, 'Yes');
  assert.equal(model.pages[0][0].lqEq, 'LQ');
  assert.match(model.pages[0][0].properShippingName, /MARINE POLLUTANT/);
  assert.equal(model.sizeType, "22G1 (20'GP)");
  assert.equal(model.tareKg, 2200);
  assert.equal(model.totalGrossKg, 7000);
  assert.equal(model.totalNetKg, 6300);
  assert.equal(model.grossInclTareKg, 9200);
  assert.equal(model.vgmMismatch, false);
  assert.equal(model.isDraft, false);
  assert.equal(model.shipperDeclarationText, DGD_SHIPPER_DECLARATION_TEXT);
  assert.equal(model.packingCertificateText, DGD_CONTAINER_PACKING_CERT_TEXT);

  const pdf = await buildDgdFormatPdfDoc(model);
  assert.equal(pdf.getNumberOfPages(), 2);
  const out = pdf.output('arraybuffer');
  const header = Buffer.from(out.slice(0, 5)).toString('ascii');
  assert.equal(header, '%PDF-');

  // Blank format PDF also compiles cleanly on 1 page
  const blank = buildBlankDgdModel({ firmDetails: { legalName: 'Acme Maritime Pvt Ltd' } });
  const blankPdf = await buildDgdFormatPdfDoc(blank);
  assert.equal(blankPdf.getNumberOfPages(), 1);
  assert.equal(paginateDgdRows([], 5).length, 1);
});

test('IMDG section exposes format PDF downloads and PrintModal mounts DgdPrint', () => {
  const dgPage = read('../pages/transport/DangerousGoodsPage.tsx');
  const printModal = read('../components/common/PrintModal.tsx');
  const dgdPrint = read('../components/common/prints/DgdPrint.tsx');

  assert.match(dgPage, /Download Format PDF/);
  assert.match(dgPage, /Download PDF/);
  assert.match(dgPage, /downloadDgdFormatPdf/);
  assert.match(printModal, /DgdPrint/);
  assert.match(printModal, /buildDgdFormatPdfDoc/);
  assert.match(dgdPrint, /DANGEROUS GOODS DECLARATION/);
  assert.match(dgdPrint, /CONTAINER PACKING CERTIFICATE \(IMDG 5\.4\.2\)/);
});
