import { HBL, Sailing, ArrivalNoticeRecord } from '../types';
import { addDaysFormatted, formatDateStandard, getSystemDate } from '../utils/systemClock';

const sysDate = getSystemDate();

export const DEFAULT_ARRIVAL_NOTICE_CLAUSES: string[] = [
  'This is to inform you that your consignment is expected to arrive on as per details mentioned above.',
  'Kindly arrange to present Original Bills of Lading / Sea Way / Surrendered / Telex Release duly discharged and obtain Delivery Order to clear the goods from the Port / CFS / ICD premises on payment of all relative charges as applicable with in normal / granted free days from time of Landing of container / Cargo at Port / CFS / ICD or else detention charges will be applicable as per prevailing tariff.',
  'If after 30 calendar days from the date of arrival of the goods have not been collected,{TENANT_LEGAL_NAME}. may notify you of your Uncleared and Abandoned Cargo Notice.',
  'You are also requested to note that if you fail to take the delivery of cargo within 60 days of landing at Port / CFS / ICD then your cargo may be auctioned / de-stuffed under section 61 & 62 of Major Port Trust Act, 1963 or TAMP or Section-48 of the Customs Act, 1962.'
];

export const PHASE3_SAILING_HBLS: HBL[] = [
  {
    id: 'MAPSMUNKLF260101',
    hblNumber: 'MAPSMUNKLF260101',
    shipmentId: 'MAPS-240345',
    mblNumber: 'DM-MUN-260401',
    shipperName: 'GRM FOODS PVT. LTD.',
    shipperAddress: 'Gohana Road, Industrial Area, Panipat, Haryana 132103\nGSTIN: 06AAACG1234F1Z2, IEC: 0591032767\nTel: +91 98120 44120 | Email: export@grmfoods.in',
    consigneeText: 'ARAKOZIA FOODSTUFF TRADING LLC\nAl Ras Deira, P.O. Box 44190, Dubai, UAE\nTel: +971 4 226 4410',
    notifyPartyText: 'SAME AS CONSIGNEE',
    preCarriageBy: 'Rail / Concor ICD',
    placeOfReceipt: 'Panipat, Haryana',
    oceanVessel: 'FU HAI SHENG',
    voyageNo: '2604',
    polCode: 'INMUN',
    portOfLoading: 'MUNDRA, INDIA',
    podCode: 'AEKLF',
    portOfDischarge: 'KHOR FAKKAN, UAE',
    fpodCode: 'AEKLF',
    fpodName: 'KHOR FAKKAN, UAE',
    placeOfDelivery: 'KHOR FAKKAN, UAE',
    marksAndNumbers: 'GRM / KLF / BASMATI / 2627',
    containerAndSeals: '3 x 20\'GP Containers\nXINU1028580, GLDU3319034, MOAU0735734',
    packageCountAndType: '3000 BOXES',
    cargoDescription: 'INDIAN STEAM BASMATI LONG GRAIN RICE',
    grossWeightKg: 61500,
    netWeightKg: 60000,
    measurementCbm: 82.5,
    hsCodes: ['10063092'],
    commercialInvoices: [
      { invoiceNo: 'GRM/EXP/020/2627', invoiceDate: addDaysFormatted(sysDate, -12), poNo: 'EXP/PO/0024/2627' },
      { invoiceNo: 'GRM/EXP/021/2627', invoiceDate: addDaysFormatted(sysDate, -12), poNo: 'EXP/PO/0023/2627' },
      { invoiceNo: 'GRM/EXP/022/2627', invoiceDate: addDaysFormatted(sysDate, -10), poNo: 'EXP/PO/0022/2627' }
    ],
    shippingBills: [
      { sbNo: '7979599', sbDate: addDaysFormatted(sysDate, -8), leoDate: addDaysFormatted(sysDate, -7), scheme: 'RoDTEP' },
      { sbNo: '7979619', sbDate: addDaysFormatted(sysDate, -8), leoDate: addDaysFormatted(sysDate, -7), scheme: 'RoDTEP' },
      { sbNo: '8008023', sbDate: addDaysFormatted(sysDate, -7), leoDate: addDaysFormatted(sysDate, -6), scheme: 'RoDTEP' }
    ],
    batches: [
      {
        batchNo: '9211401',
        mfgDate: addDaysFormatted(sysDate, -15),
        expiryDate: addDaysFormatted(sysDate, 715),
        packingSpec: '1000 BOXES (4 X 5 KG = 20KG) POUCHES PACKED IN 20KG BOX'
      }
    ],
    usesOfProduct: 'COMMERCIAL USE',
    usedInIndustry: 'FOOD & HOSPITALITY',
    commodityClass: 'GENERAL',
    freeDaysQty: 14,
    freeDaysType: 'DETENTION_AT_DESTINATION',
    freeDaysText: '14 DAYS FREE DETENTION AT DESTINATION',
    slotOperatorName: 'Diamond Maritime FZC',
    containers: [
      { id: 'c-fh-1', containerNumber: 'XINU1028580', isoSizeType: '22G1', containerType: "20'GP", sealNumber: 'SL260401', tareKg: 2250, packageCount: 1000, packageDescription: 'BOXES', grossWeightKg: 20500, netWeightKg: 20000, volumeCbm: 27.5, vgmKg: 22750, vgmMethod: 'Method 1' },
      { id: 'c-fh-2', containerNumber: 'GLDU3319034', isoSizeType: '22G1', containerType: "20'GP", sealNumber: 'SL260402', tareKg: 2250, packageCount: 1000, packageDescription: 'BOXES', grossWeightKg: 20500, netWeightKg: 20000, volumeCbm: 27.5, vgmKg: 22750, vgmMethod: 'Method 1' },
      { id: 'c-fh-3', containerNumber: 'MOAU0735734', isoSizeType: '22G1', containerType: "20'GP", sealNumber: 'SL260403', tareKg: 2250, packageCount: 1000, packageDescription: 'BOXES', grossWeightKg: 20500, netWeightKg: 20000, volumeCbm: 27.5, vgmKg: 22750, vgmMethod: 'Method 1' }
    ],
    freightPayableAt: 'Origin (Mundra)',
    freightTerm: 'Prepaid',
    freightCharges: [
      { description: 'Ocean Freight (3 x 20\'GP)', basis: 'Per TEU', rate: '920.00', currency: 'USD', amount: 2760, prepaidOrCollect: 'Prepaid' }
    ],
    totalFreightUSD: 2760,
    numberOfOriginals: 3,
    placeOfIssue: 'Gandhidham',
    dateOfIssue: addDaysFormatted(sysDate, -3),
    status: 'Issued',
    shippersLoadCountSeal: true,
    saidToContain: true,
    carrierName: 'DIAMOND MARITIME / FU HAI SHENG 2604',
    signatoryName: 'Authorized Signatory'
  },
  {
    id: 'MAPSMUNJEA260105',
    hblNumber: 'MAPSMUNJEA260105',
    shipmentId: 'MAPS-240350',
    mblNumber: 'DM-MUN-260402',
    shipperName: 'KRISHNA EXPORTS',
    shipperAddress: 'NR RMC EAST ZONE, NR KRISHNA VIDHYALAY,\nBHAVNAGAR ROAD, RAJKOT-360003, GUJARAT.\nGSTIN : 24AGFPC8887N2ZR, IEC : 2414010011',
    consigneeText: 'HERALD CONTRACTING CO LLC\nAl Quoz Industrial Area 3, Dubai, UAE\nTRN: 100060818000003',
    notifyPartyText: 'ARCHIMEDES SHIPPING LLC\nAl Ain Centre, Mankhool Road, Bur Dubai, UAE\nTel: +971 4 352 1190',
    preCarriageBy: 'Road Transport',
    placeOfReceipt: 'Rajkot, Gujarat',
    oceanVessel: 'FU HAI SHENG',
    voyageNo: '2604',
    polCode: 'INMUN',
    portOfLoading: 'MUNDRA, INDIA',
    podCode: 'AEKLF',
    portOfDischarge: 'KHOR FAKKAN, UAE',
    fpodCode: 'AEJEA',
    fpodName: 'JEBEL ALI, UAE',
    placeOfDelivery: 'JEBEL ALI, UAE',
    marksAndNumbers: 'MARBLE / TRAVERTINE / DXB',
    containerAndSeals: '2 x 20\'GP Containers\nCAIU8607749, CAIU8607456',
    packageCountAndType: '15 PACKAGES ON 241 SLABS',
    cargoDescription: 'MARBLE SLABS POLISHED BEIGE TRAVERTINE & POLISHED WHITE',
    grossWeightKg: 51677,
    netWeightKg: 50400,
    measurementCbm: 48.0,
    hsCodes: ['68022190', '68159990'],
    commercialInvoices: [
      { invoiceNo: 'E/2026-27/06', invoiceDate: addDaysFormatted(sysDate, -11), poNo: 'DXB-MAR-091' }
    ],
    shippingBills: [
      { sbNo: '8357164', sbDate: addDaysFormatted(sysDate, -9), leoDate: addDaysFormatted(sysDate, -8), scheme: 'Duty Drawback' }
    ],
    usesOfProduct: 'COMMERCIAL USE',
    usedInIndustry: 'BUILDING & ARCHITECTURE',
    commodityClass: 'GENERAL',
    freeDaysQty: 10,
    freeDaysType: 'DETENTION_AT_DESTINATION',
    freeDaysText: '10 DAYS FREE DETENTION AT DESTINATION',
    slotOperatorName: 'Diamond Maritime FZC',
    containers: [
      { id: 'c-fh-4', containerNumber: 'CAIU8607749', isoSizeType: '22G1', containerType: "20'GP", sealNumber: 'SL260410', tareKg: 2250, packageCount: 8, packageDescription: 'WOODEN CRATES (133 SLABS)', grossWeightKg: 26260, netWeightKg: 25600, volumeCbm: 24.0, vgmKg: 28510, vgmMethod: 'Method 1' },
      { id: 'c-fh-5', containerNumber: 'CAIU8607456', isoSizeType: '22G1', containerType: "20'GP", sealNumber: 'SL260411', tareKg: 2250, packageCount: 7, packageDescription: 'WOODEN CRATES (108 SLABS)', grossWeightKg: 25417, netWeightKg: 24800, volumeCbm: 24.0, vgmKg: 27667, vgmMethod: 'Method 1' }
    ],
    freightPayableAt: 'Origin (Mundra)',
    freightTerm: 'Prepaid',
    freightCharges: [
      { description: 'Ocean Freight (2 x 20\'GP)', basis: 'Per TEU', rate: '980.00', currency: 'USD', amount: 1960, prepaidOrCollect: 'Prepaid' }
    ],
    totalFreightUSD: 1960,
    numberOfOriginals: 3,
    placeOfIssue: 'Gandhidham',
    dateOfIssue: addDaysFormatted(sysDate, -3),
    status: 'Issued',
    shippersLoadCountSeal: true,
    saidToContain: true,
    carrierName: 'DIAMOND MARITIME / FU HAI SHENG 2604',
    signatoryName: 'Authorized Signatory'
  },
  {
    id: 'MAPSMUNJEA260107',
    hblNumber: 'MAPSMUNJEA260107',
    shipmentId: 'MAPS-240352',
    mblNumber: 'DM-MUN-260403',
    shipperName: 'PRAGATI CERAMICS LTD',
    shipperAddress: '8A National Highway, Morbi 363642, Gujarat\nGSTIN: 24AAACP7712K1Z9, IEC: 2409004123',
    consigneeText: 'AL FUTTAIM BUILDING MATERIALS LLC\nJebel Ali Industrial First, Dubai, UAE',
    notifyPartyText: 'SAME AS CONSIGNEE',
    preCarriageBy: 'Road Transport',
    placeOfReceipt: 'Morbi, Gujarat',
    oceanVessel: 'FU HAI SHENG',
    voyageNo: '2604',
    polCode: 'INMUN',
    portOfLoading: 'MUNDRA, INDIA',
    podCode: 'AEKLF',
    portOfDischarge: 'KHOR FAKKAN, UAE',
    fpodCode: 'AEJEA',
    fpodName: 'JEBEL ALI, UAE',
    placeOfDelivery: 'JEBEL ALI, UAE',
    marksAndNumbers: 'PRAGATI / JEA / 260107',
    containerAndSeals: '3 x 20\'GP Containers\nGLDU3940479, ETEU1286555, FCIU3542860',
    packageCountAndType: '4200 CARTONS',
    cargoDescription: 'GLAZED VITRIFIED PORCELAIN FLOOR TILES',
    grossWeightKg: 76249,
    netWeightKg: 74100,
    measurementCbm: 78.0,
    hsCodes: ['69072100'],
    commercialInvoices: [
      { invoiceNo: 'PCL/EXP/26-27/441', invoiceDate: addDaysFormatted(sysDate, -9), poNo: 'AFBM-2026-88' }
    ],
    shippingBills: [
      { sbNo: '8412901', sbDate: addDaysFormatted(sysDate, -7), leoDate: addDaysFormatted(sysDate, -6), scheme: 'RoDTEP' }
    ],
    usesOfProduct: 'COMMERCIAL USE',
    usedInIndustry: 'CONSTRUCTION',
    commodityClass: 'GENERAL',
    freeDaysQty: 7,
    freeDaysType: 'LINE_DETENTION_AT_DESTINATION',
    freeDaysText: '07 DAYS FREE LINE DETENTION AT DESTINATION',
    slotOperatorName: 'Diamond Maritime FZC',
    containers: [
      { id: 'c-fh-6', containerNumber: 'GLDU3940479', isoSizeType: '22G1', containerType: "20'GP", sealNumber: 'SL260421', tareKg: 2250, packageCount: 1400, packageDescription: 'CARTONS', grossWeightKg: 25416.4, netWeightKg: 24700, volumeCbm: 26.0, vgmKg: 27666.4, vgmMethod: 'Method 1' },
      { id: 'c-fh-7', containerNumber: 'ETEU1286555', isoSizeType: '22G1', containerType: "20'GP", sealNumber: 'SL260422', tareKg: 2250, packageCount: 1400, packageDescription: 'CARTONS', grossWeightKg: 25416.3, netWeightKg: 24700, volumeCbm: 26.0, vgmKg: 27666.3, vgmMethod: 'Method 1' },
      { id: 'c-fh-8', containerNumber: 'FCIU3542860', isoSizeType: '22G1', containerType: "20'GP", sealNumber: 'SL260423', tareKg: 2250, packageCount: 1400, packageDescription: 'CARTONS', grossWeightKg: 25416.3, netWeightKg: 24700, volumeCbm: 26.0, vgmKg: 27666.3, vgmMethod: 'Method 1' }
    ],
    freightPayableAt: 'Origin (Mundra)',
    freightTerm: 'Prepaid',
    freightCharges: [
      { description: 'Ocean Freight (3 x 20\'GP)', basis: 'Per TEU', rate: '910.00', currency: 'USD', amount: 2730, prepaidOrCollect: 'Prepaid' }
    ],
    totalFreightUSD: 2730,
    numberOfOriginals: 3,
    placeOfIssue: 'Gandhidham',
    dateOfIssue: addDaysFormatted(sysDate, -3),
    status: 'Issued',
    shippersLoadCountSeal: true,
    saidToContain: true,
    carrierName: 'DIAMOND MARITIME / FU HAI SHENG 2604',
    signatoryName: 'Authorized Signatory'
  }
];

export const MOCK_SAILINGS: Sailing[] = [
  {
    id: 'SAIL-FHS-2604',
    vesselName: 'FU HAI SHENG',
    voyageNo: '2604',
    carrierName: 'Diamond Maritime FZC',
    slotOperatorId: 'party-slot-1',
    slotOperatorName: 'DIAMOND MARITIME',
    polCode: 'INMUN',
    polName: 'MUNDRA, INDIA',
    podCode: 'AEKLF',
    podName: 'KHOR FAKKAN, UAE',
    etd: addDaysFormatted(sysDate, -3),
    atd: new Date(sysDate.getTime() - 3 * 86400000).toISOString().slice(0, 10),
    eta: addDaysFormatted(sysDate, 4),
    docCutoff: addDaysFormatted(sysDate, -5),
    vgmCutoff: addDaysFormatted(sysDate, -4),
    cyCutoff: addDaysFormatted(sysDate, -4),
    customsCutoff: addDaysFormatted(sysDate, -4),
    status: 'SAILED',
    destinationAgentName: 'Gulf Maritime Agency LLC (Khor Fakkan / Dubai)',
    destinationAgentEmail: 'import.uae@gulfmaritime.ae',
    hblIds: ['MAPSMUNKLF260101', 'MAPSMUNJEA260105', 'MAPSMUNJEA260107']
  },
  {
    id: 'SAIL-MSC-437W',
    vesselName: 'MSC JADE',
    voyageNo: '437W',
    carrierName: 'MSC (Mediterranean Shipping Company)',
    slotOperatorName: 'MSC Agency India',
    polCode: 'INMUN',
    polName: 'Mundra Port (INMUN)',
    podCode: 'DEHAM',
    podName: 'Hamburg (DEHAM)',
    etd: addDaysFormatted(sysDate, -6),
    atd: new Date(sysDate.getTime() - 6 * 86400000).toISOString().slice(0, 10),
    eta: addDaysFormatted(sysDate, 18),
    docCutoff: addDaysFormatted(sysDate, -8),
    vgmCutoff: addDaysFormatted(sysDate, -7),
    cyCutoff: addDaysFormatted(sysDate, -7),
    customsCutoff: addDaysFormatted(sysDate, -7),
    status: 'MANIFESTED',
    destinationAgentName: 'Hamburg Shipping Services GmbH',
    destinationAgentEmail: 'agency@hamburgshipping.de',
    hblIds: ['MAPS-HBL-246483-01', 'MAPS-HBL-240342-01']
  }
];

export const MOCK_ARRIVAL_NOTICES: ArrivalNoticeRecord[] = [
  {
    id: 'AN-2026-1005',
    noticeDate: formatDateStandard(sysDate),
    hblNumber: 'LOTKACSND2601005',
    blDate: addDaysFormatted(sysDate, -12),
    mblNumber: 'KRTASMAN2640E',
    lineIgmNumber: '249110',
    itemNumber: '018',
    vesselName: 'KR TASMAN',
    voyageNo: '2640E',
    eta: addDaysFormatted(sysDate, 2), // Within ETA - 72h alert window!
    polName: 'JEDDAH',
    podName: 'MUNDRA, INDIA',
    placeOfDelivery: 'ICD SANAND, INDIA',
    shipperName: 'RKG INTERNATIONAL FZC',
    shipperAddress: 'Hamriyah Free Zone, Sharjah, UAE',
    consigneeName: 'SUNIL METAL CORPORATION',
    consigneeAddress: 'Plot 14, GIDC Industrial Estate, Sanand, Ahmedabad, Gujarat 382110',
    consigneeGstin: '24AAACS4412P1Z8',
    consigneeIec: '0809004128',
    consigneeEmail: 'imports@sunilmetal.co.in',
    consigneePhone: '+91 98250 88120',
    notifyPartyName: 'SAME AS CONSIGNEE',
    goodsDescription: 'ALUMINIUM SCRAP TAINT TABOR AS PER ISRI',
    hsCodes: ['76020010'],
    cfsName: 'Allcargo Logistics CFS, Mundra',
    grantedFreeDays: 14,
    freeDaysExpiryDate: addDaysFormatted(sysDate, 16),
    containers: [
      {
        containerNumber: 'CLCU1306956',
        sizeType: "20'DV",
        sealNumber: 'MM1047999',
        packagesText: '1 LOOSE PACKAGES',
        grossWeightKg: 21040.0
      }
    ],
    charges: [
      { description: 'Destination Terminal Handling (DTHC)', amountINR: 11500, gstRate: 18, gstAmountINR: 2070, totalINR: 13570 },
      { description: 'Delivery Order (DO) Issuance Fee', amountINR: 4500, gstRate: 18, gstAmountINR: 810, totalINR: 5310 },
      { description: 'CFS De-stuffing / Examination Facilitation', amountINR: 12000, gstRate: 18, gstAmountINR: 2160, totalINR: 14160 }
    ],
    totalPayableINR: 33040,
    upiPaymentLink: 'upi://pay?pa=mapsfreight@hdfcbank&pn=Import%20Desk&am=33040&cu=INR',
    status: 'DRAFT',
    dispatchLogs: []
  },
  {
    id: 'AN-2026-1006',
    noticeDate: addDaysFormatted(sysDate, -1),
    hblNumber: 'LCSOHMUNSOH2600163',
    blDate: addDaysFormatted(sysDate, -15),
    mblNumber: 'MSCUSOH991042',
    lineIgmNumber: '249088',
    itemNumber: '042',
    vesselName: 'EUPHORIA',
    voyageNo: 'E603WMUN',
    eta: addDaysFormatted(sysDate, 1),
    polName: 'SOHAR, OMAN',
    podName: 'MUNDRA, INDIA',
    placeOfDelivery: 'MUNDRA CFS, MUNDRA',
    shipperName: 'AL BADI METALS LLC',
    consigneeName: 'ANANTA METAL RECYCLING PRIVATE LIMITED',
    consigneeAddress: 'Survey No. 88, Village Baroi, Mundra, Kachchh, Gujarat 370421',
    consigneeGstin: '24AAACA7712M1Z3',
    consigneeIec: '2412009981',
    consigneeEmail: 'logistics@anantametal.in',
    consigneePhone: '+91 98791 44500',
    notifyPartyName: 'SAME AS CONSIGNEE',
    goodsDescription: 'ALUMINIUM SCRAP CAST & SHEET GRADE',
    hsCodes: ['76020010', '76020090'],
    cfsName: 'Mundra CFS, Mundra',
    grantedFreeDays: 14,
    freeDaysExpiryDate: addDaysFormatted(sysDate, 15),
    containers: [
      {
        containerNumber: 'CMAU2210490',
        sizeType: "20'DV",
        sealNumber: 'CM789120',
        packagesText: '520 PLAIN PP BAGS',
        grossWeightKg: 25730.0
      }
    ],
    charges: [
      { description: 'Destination Terminal Handling (DTHC)', amountINR: 11500, gstRate: 18, gstAmountINR: 2070, totalINR: 13570 },
      { description: 'Delivery Order (DO) Issuance Fee', amountINR: 4500, gstRate: 18, gstAmountINR: 810, totalINR: 5310 },
      { description: 'Mundra CFS Container Handling', amountINR: 14500, gstRate: 18, gstAmountINR: 2610, totalINR: 17110 }
    ],
    totalPayableINR: 35990,
    upiPaymentLink: 'upi://pay?pa=mapsfreight@hdfcbank&pn=Import%20Desk&am=35990&cu=INR',
    status: 'SENT',
    dispatchLogs: [
      {
        id: 'dl-1',
        channel: 'Email',
        recipient: 'logistics@anantametal.in',
        sentAt: `${addDaysFormatted(sysDate, -1)} 16:45`,
        sentBy: 'Aman Dana',
        status: 'Sent'
      },
      {
        id: 'dl-2',
        channel: 'WhatsApp',
        recipient: '+91 98791 44500',
        sentAt: `${addDaysFormatted(sysDate, -1)} 16:46`,
        sentBy: 'Aman Dana',
        status: 'Delivered'
      }
    ]
  }
];
