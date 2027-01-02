// ══════════════════════════════════════════════════════════════════════════
// MAPS NVOCC PRO v4.0 — TYPE DEFINITIONS & SCHEMAS
// ══════════════════════════════════════════════════════════════════════════

// A1. Export Manifest (EGM)
export interface EgmAmendment {
  id: string;
  filedAt: string;
  priorValues: Record<string, any>;
  newValues: Record<string, any>;
  reasonCode: string; // e.g., 'DGFT-01: Quantity discrepancy', 'DGFT-04: Shipper amendment'
  reasonDescription: string;
  approvedBy: string;
}

export interface EgmFiling {
  id: string;
  vesselVoyage: string;
  vesselName: string;
  voyageNumber: string;
  carrierName: string;
  pol: string;
  pod: string;
  sailedDate: string;
  filingDeadline: string; // 7 days from sailing
  hblCount: number;
  containerCount: number;
  totalGrossWtKg: number;
  status: 'Draft' | 'Filed' | 'Amended';
  iemNumber?: string;
  filedAt?: string;
  filedBy?: string;
  amendments: EgmAmendment[];
  hblList: string[];
  isDeadlineUrgent: boolean; // < 48 hours left
  hoursRemaining: number;
}

// A2. Import Manifest (IGM)
export interface IgmConsignment {
  id: string;
  hblNumber: string;
  mblNumber: string;
  shipper: string;
  consignee: string;
  consigneeGstin?: string;
  consigneeIec?: string;
  isIecVerified: boolean;
  containerNumber: string;
  sealNumber: string;
  sizeType: string;
  cargoDescription: string;
  grossWeightKg: number;
  packageCount: string;
  lineMatched: boolean;
  arrivalNoticeSent: boolean;
  arrivalNoticeSentAt?: string;
  doStatus: 'Not Requested' | 'Requested' | 'Issued';
  cfsName: string;
  chargesEstimateINR: number;
  /** Fix 9 C5: IGM line particulars (all optional; old lines load as blank). Codes: check with your customs broker. */
  cargoMovement?: '' | 'LC' | 'TI' | 'TC';
  natureOfCargo?: string;
  itemType?: string;
  finalDestination?: string;
  cfsCode?: string;
  packagesNumber?: number;
  packageKind?: string;
  marks?: string;
}

export interface IgmRecord {
  id: string;
  vesselVoyage: string;
  vesselName: string;
  voyageNumber: string;
  agentOrigin: string;
  eta: string;
  /** The ETA as a real date (YYYY-MM-DD). Used for the inbound-vessel counts and the review header. */
  etaDate?: string;
  /** Overseas port the vessel loaded at (last foreign port), from the import job. */
  originPortCode?: string;
  originPortName?: string;
  hblCount: number;
  lineIgmNumber: string;
  lineIgmDate: string;
  itemNumber: string;
  status: 'Pending' | 'Partial' | 'Full' | 'Reconciled' | 'Pending Review';
  matchPercentage: number;
  consignments: IgmConsignment[];
  discrepanciesCount: number;
  /** Set when the line was listed automatically from a saved import job. */
  sourceJobId?: string;
  /** Fix 9 C5: the company IGM series number (<prefix>/IGM/26-27/0001). Old records have none. */
  igmNumber?: string;
  /** Fix 9 C5: the carrier's IGM file (Storage). */
  attachedFile?: import('../lib/fileStore').FileRef;
}

// A3. Shipping Instructions (SI)
export interface ShippingInstruction {
  id: string;
  siNumber: string;
  channel: 'WhatsApp' | 'Portal' | 'Email';
  senderName: string;
  senderContact: string;
  receivedAt: string;
  matchedShipmentId?: string;
  matchedHblNumber?: string;
  status: 'New' | 'Unparsed' | 'Parsed' | 'Converted to HBL Draft' | 'Rejected';
  convertedHblNo?: string;
  rawContent: string;
  parsedData: {
    shipperName?: string;
    shipperAddress?: string;
    consigneeName?: string;
    consigneeAddress?: string;
    notifyParty?: string;
    pol?: string;
    pod?: string;
    cargoDescription?: string;
    hsCode?: string;
    /** B1: what the goods are used for; prefilled from the HS code description, editable */
    usesOfProduct?: string;
    packageCount?: string;
    grossWeightKg?: number;
    volumeCbm?: number;
    equipmentSummary?: string;
    vesselVoyage?: string;
    containers?: Array<{
      containerNumber: string;
      sealNumber: string;
      sizeType: string;
    }>;
    specialInstructions?: string;
    /** Fix 9 C3: one line per container (all optional; old SIs have none). */
    containerLines?: SiContainerLine[];
    marksAndNumbers?: string;
    freightTerms?: 'Prepaid' | 'Collect' | '';
    bookingNo?: string;
    placeOfReceipt?: string;
    placeOfDelivery?: string;
    /** Number of original B/Ls asked for. */
    originalBls?: number;
    packageKind?: string;
    /** Fix 13 A1: read from the SI when written on it */
    notifyAddress?: string;
    consigneeIec?: string;
    shipperIec?: string;
    shipperGstin?: string;
    blType?: string;
    shipperInvoiceNo?: string;
    shippingBillNo?: string;
    shippingBillDate?: string;
  };
  parsingConfidence: number;
  attachedDocName?: string;
  /** Fix 9 C3: the SI file uploaded to Storage (B1). Old SIs keep attachedDocName only. */
  attachedFile?: import('../lib/fileStore').FileRef;
}

/** Fix 9 C3: one container line of a Shipping Instruction. */
export interface SiContainerLine {
  /** Number of containers on this line (1 for a numbered box; "2 x 40HC" lines without numbers keep 2). */
  count: number;
  sizeType: string;
  containerNumber: string;
  sealNumber: string;
  packages: number;
  packageKind: string;
  grossKg: number;
  /** Fix 13 A1 */
  netKg?: number;
  cbm: number;
}

// A4. Quotation Pipeline (Sales CRM)
export interface CarrierOption {
  carrier: string;
  transitDays: number;
  baseFreightUSD: number;
  surchargesUSD: number;
  totalUSD: number;
  validTill: string;
  frequency: string;
}

/** Fix 15b A7: the one currency list (CURRENCIES in src/lib/exchangeRates.ts) */
export type QuotationCurrency = import('../lib/exchangeRates').Currency;
// Fix 9 C17: the old four words stay valid on saved quotes; new lines use the shared basis list
export type QuotationChargeBasis = 'Per Container' | 'Per BL' | 'Per CBM' | 'Per Lot' | import('../lib/chargeBasis').ChargeBasis;
export type QuotationServiceType = 'FCL' | 'LCL' | 'Air' | 'Multimodal';
export type QuotationServiceScope = 'Door-to-CY' | 'Door-to-Door' | 'CY-to-CY' | 'CFS-to-CFS';

export interface QuotationChargeLine {
  id: string;
  code: string; // e.g. 'OFT', 'BAF', 'CAF', 'ISPS', 'LSS', 'THC-O', 'THC-D', 'DOC', 'SEAL', 'VGM', 'TRP'
  description: string;
  basis: QuotationChargeBasis;
  qty: number;
  currency: QuotationCurrency;
  buyRate: number; // Internal cost unit rate (never shown on customer PDF)
  rate: number;    // Customer sell unit rate
  amount: number;  // Computed qty * rate
  paymentTerm?: 'Prepaid' | 'Collect';
  // Fix 10 D4: GST treatment carried from the Charge Master line (optional; old lines load without it)
  sacCode?: string;
  gstRate?: number;
  rcm?: boolean;
  itc?: 'with' | 'without';
  taxTreatment?: 'taxable' | 'exempt' | 'zero_rated';
}

export interface QuotationEquipmentRow {
  id: string;
  containerType: string;
  qty: number;
}

export interface QuotationShipperContact {
  name: string;
  role: string;
  email: string;
  phone: string;
}

export interface SalesQuotation {
  id: string;
  quoteNumber: string;
  issueDate?: string; // YYYY-MM-DD
  customerId: string;
  customerName: string;
  shipperAddress?: string;
  shipperGstin?: string;
  shipperIec?: string;
  shipperContact?: QuotationShipperContact;
  consigneeId?: string;
  consigneeName?: string; // Or "TO ORDER OF BANK XYZ"
  consigneeAddress?: string;
  consigneeVatEori?: string;
  notifyParty?: string; // Defaults to "Same as Consignee"
  placeOfReceipt?: string;
  pol: string;
  polCode?: string;
  pod: string;
  podCode?: string;
  fpod?: string;
  fpodCode?: string;
  serviceType?: QuotationServiceType;
  serviceScope?: QuotationServiceScope;
  containerType: string;
  containerCount: number;
  equipmentRows?: QuotationEquipmentRow[];
  commodity: string;
  hsCode?: string;
  packagesText?: string; // e.g. "1,180 Bags on Pallets"
  targetRateUSD?: number;
  offeredRateUSD: number;
  marginINR: number;
  validTill: string;
  requiredByDate: string;
  salesPerson: string;
  stage: 'RFQ Received' | 'Quote Drafted' | 'Sent to Customer' | 'Negotiating' | 'Won' | 'Lost' | 'Expired';
  lossReason?: 'Rate Too High' | 'Transit Time' | 'No Space / Equipment' | 'Customer Delayed' | 'Competitor Won';
  ageDays: number;
  carrierOptions: CarrierOption[];
  selectedCarrier?: string;
  vesselName?: string;
  voyageNo?: string;
  etd?: string;
  eta?: string;
  transitDays?: number;
  freeDaysPod?: number;
  fxRates?: Partial<Record<QuotationCurrency, number>>;
  chargeLines?: QuotationChargeLine[];
  laneTemplateName?: string;
  bookingCreatedId?: string;
  /** Fix 16 2.5: the rate request asked for this quote ("Ask HQ"); when approved the booking uses its rates */
  rateRequestId?: string;
  createdAt: string;
  paymentTerms: string;
  termsTemplate?: string;
  signatoryName?: string;
  signatoryRole?: string;
  upiId?: string;
  incoterm?: string;
  cargoWeightKg?: number;
  volumeCbm?: number;
  isHazardous?: boolean;
  dgClass?: string;
  unNumber?: string;
  packingGroup?: 'I' | 'II' | 'III';
  flashPoint?: string;
  properShippingName?: string;
  originChargesINR?: number;
  destinationChargesINR?: number;
  termsConditions?: string;
}

// A5. CHA & Shipping Bill Tracker
export interface ChaJob {
  id: string;
  direction?: 'Export' | 'Import';
  shipmentId: string;
  hblNumber: string;
  chaId: string;
  chaName: string;
  chaContact: string;
  shippingBillNumber: string;
  shippingBillDate: string;
  boeType?: string;
  boeNumber?: string;
  bondNumber?: string;
  leoDate?: string;
  examinationDate?: string;
  dutyStatus: 'Exempted' | 'Paid' | 'Pending Assessment' | 'Under Query';
  dutyPaidAmountINR: number;
  currentStage: 'SB Filed' | 'Examined' | 'LEO' | 'Loaded';
  scheme: 'None' | 'RoDTEP' | 'Duty Drawback (DBK)' | 'Advance Authorization' | 'EPCG' | 'SEZ Zero Rated';
  schemeReference?: string;
  icegateStatus: string;
  lastCheckedIcegateAt?: string;
  documents: Array<{
    name: string;
    type: 'SB' | 'LEO' | 'EP' | 'Other';
    uploadedAt: string;
    /** Fix 9 C6: the file in Storage (B1), linked to this CHA record and its job. */
    file?: import('../lib/fileStore').FileRef;
    shipmentId?: string;
  }>;
}

// A6. Transporter / Trucking Jobs
export interface TruckingTrip {
  id: string;
  tripNumber: string;
  shipmentId?: string;
  containerNumber: string;
  tripType: 'Empty Pickup' | 'Factory to CFS' | 'CFS to Port' | 'Port to Factory' | 'Empty Return';
  origin: string;
  destination: string;
  transporterId: string;
  transporterName: string;
  lrNumber: string;
  truckNumber: string;
  driverName: string;
  driverPhone: string;
  scheduledPickup: string;
  actualPickup?: string;
  deliveredTime?: string;
  status: 'Assigned' | 'En Route' | 'At Terminal/CFS' | 'Gate Out' | 'Completed' | 'Delayed';
  agreedRateINR: number;
  fuelSurchargeINR: number;
  detentionChargeINR: number;
  sealPhotoUrl?: string;
  podPhotoUrl?: string;
  lrCopyUrl?: string;
  notes?: string;
  /** Fix 9 C8: step times (ISO, typed), receiver, POD file in Storage, delay reason, LR details. */
  gateInTime?: string;
  gateOutTime?: string;
  receiverName?: string;
  podFile?: import('../lib/fileStore').FileRef;
  delayReason?: string;
  delayedAt?: string;
  statusBeforeDelay?: 'Assigned' | 'En Route' | 'At Terminal/CFS' | 'Gate Out';
  lrDate?: string;
  sealNumber?: string;
  consignor?: string;
  consignee?: string;
  /** Finance chose to print the freight amount on the LR (else "As agreed"). */
  printFreightAmount?: boolean;
}

export interface TransporterRateMatrix {
  id: string;
  transporterName: string;
  origin: string;
  destination: string;
  containerType: string;
  baseRateINR: number;
  fuelSurchargePercent: number;
  freeWaitingHours: number;
  waitingPerHourINR: number;
}

// A7. Dangerous Goods (IMDG) Module
export interface DangerousGoodsItem {
  id: string;
  /** P9: the document number printed on the declaration (company numbering), set when it is created. */
  declarationNumber?: string;
  shipmentId: string;
  hblNumber: string;
  unNumber: string;
  properShippingName: string;
  technicalName?: string;
  imdgClass: string;
  subsidiaryRisk?: string;
  packingGroup: 'I' | 'II' | 'III' | '';
  flashPoint?: string;
  marinePollutant: boolean;
  lqEq?: 'LQ' | 'EQ' | 'No';
  marksAndNumbers?: string;
  segregationGroup: string;
  emsNumber: string;
  status: 'DGD Drafted' | 'DGD Submitted' | 'Carrier Approved' | 'Loaded' | 'Rejected';
  carrierApprovalRef?: string;
  approvedBy?: string;
  approvedAt?: string;
  containerNumber?: string;
  containerType?: string;
  tareKg?: number;
  vesselName?: string;
  voyageNo?: string;
  netQuantityKg: number;
  grossWeightKg: number;
  packageType: string;
  /** Number of packages (the package type holds the count and the kind, e.g. "80 STEEL DRUMS"). */
  packageCount?: number;
  emergencyContact: string;
  consigneeNotice: string;
  declarationDate?: string;
  additionalHandlingInfo?: string;
  declarantName?: string;
  declarantPlaceDate?: string;
  packerName?: string;
  packerPlaceDate?: string;
  /** Fix 9 C7: control and emergency temperatures (division 4.1 self-reactive and 5.2 only), as typed. */
  controlTemperature?: string;
  emergencyTemperature?: string;
}

export interface UnReferenceItem {
  unNumber: string;
  properShippingName: string;
  imdgClass: string;
  subsidiaryRisk?: string;
  /** Fix 9 C7: '' when the entry has no packing group (e.g. UN1950 aerosols). */
  packingGroup: 'I' | 'II' | 'III' | '';
  /** Fix 9 C7: entries that can be more than one packing group (e.g. UN1263 paint: I, II or III). */
  packingGroupOptions?: Array<'I' | 'II' | 'III'>;
  packingGroupNote?: string;
  marinePollutant: boolean;
  segregationGroup: string;
  ems: string;
}

// C1. Approval Chain Engine
export interface ApprovalRule {
  id: string;
  title: string;
  conditionDescription: string;
  thresholdType: 'PERCENT' | 'AMOUNT' | 'FLAG';
  thresholdValue: number;
  requiredRole: 'operations' | 'finance' | 'super_admin';
  isActive: boolean;
}

/** A new-user request raised by a non-Super-Admin, carried on an approval request until a Super Admin decides. */
export interface RequestedUser {
  name: string;
  email: string;
  phone?: string;
  role: 'operations' | 'finance' | 'sales' | 'customer' | 'super_admin';
  branch?: string;
  title?: string;
}

export interface ApprovalRequest {
  id: string;
  ruleId: string;
  ruleTitle: string;
  entityType: 'QUOTE_DISCOUNT' | 'DO_RELEASE_UNPAID' | 'CREDIT_LIMIT_INCREASE' | 'BOOKING_CREDIT_HOLD' | 'INVOICE_WRITEOFF' | 'AGENT_PAYMENT' | 'RATE_BELOW_COST' | 'SURRENDER_OVERRIDE' | 'MANIFEST_OVERRIDE' | 'DG_RELEASE' | 'USER_REQUEST'
    // Fix 16 2.3: a rate request sent to HQ (decided by a person with "Approve a rate request")
    | 'RATE_REQUEST';
  entityId: string;
  entityReference: string;
  requestedBy: string;
  /** Fix 16: the login that asked (nobody decides their own rate request) */
  requestedById?: string;
  requestedAt: string;
  requiredRole: 'operations' | 'finance' | 'super_admin';
  /** Fix 16 2.3: Countered = HQ sent a rate request back with other rates */
  status: 'Pending' | 'Approved' | 'Rejected' | 'Countered';
  amountOrPercent?: number;
  reason: string;
  /** Structured payload for a USER_REQUEST (the staff member a Super Admin would create a login for). */
  requestedUser?: RequestedUser;
  decisionNotes?: string;
  decidedBy?: string;
  decidedAt?: string;
}

// C3. Letter of Credit (LC)
export interface LetterOfCredit {
  id: string;
  shipmentId: string;
  lcNumber: string;
  issuingBank: string;
  advisingBank: string;
  beneficiaryBank: string;
  amountUSD: number;
  latestShipmentDate: string;
  expiryDate: string;
  status: 'Active' | 'Discrepant' | 'Bank Set Dispatched' | 'Realized';
  requiredDocuments: string[];
  discrepancies: string[];
  courierAwb?: string;
  bankAckDate?: string;
}

// C4. Marine Insurance
export interface MarineInsurancePolicy {
  id: string;
  shipmentId: string;
  policyType: 'Open Policy' | 'Specific' | 'Declared Value';
  policyNumber: string;
  certificateNumber: string;
  insurer: string;
  insuredValueINR: number;
  premiumINR: number;
  coverType: 'ICC (A) All Risks' | 'ICC (B) Specified Perils' | 'ICC (C) Basic Perils';
  issueDate: string;
  status: 'Active' | 'Claim Lodged' | 'Settled';
  surveyorAssigned?: string;
}

// C5. Advance Filings (Pre-arrival)
export interface AdvanceFiling {
  id: string;
  shipmentId: string;
  country: 'USA (ISF 10+2)' | 'EU (ENS)' | 'Japan (AFR)' | 'China (CSD-ADV)';
  filingType: string;
  deadline: string;
  status: 'Pending' | 'Submitted' | 'Accepted' | 'Rejected';
  referenceNumber?: string;
  submittedAt?: string;
}

// B3. BL Template
export interface BlTemplate {
  id: string;
  name: string;
  isDefault: boolean;
  prefix: string;
  tradeLane: string;
  headerLogoUrl?: string;
  tcClauses: string[];
  showMarks: boolean;
  showFreightCharges: boolean;
}

// B5. Container Repositioning & EIR
export interface ContainerRepositioningJob {
  id: string;
  fromDepot: string;
  toDepot: string;
  containerCount: number;
  containerType: string;
  costEstimateINR: number;
  projectedRoiPercent: number;
  status: 'Planned' | 'In Transit' | 'Completed';
  vesselVoyageOrTruck: string;
  startDate: string;
  arrivalDate: string;
}

export interface EirRecord {
  id: string;
  containerNumber: string;
  eirType: 'Pickup EIR' | 'In-Gate Port' | 'Out-Gate Dest' | 'Return EIR';
  location: string;
  inspectedAt: string;
  inspectorName: string;
  condition: 'Clean & Sound' | 'Floor Damage' | 'Wall Dent' | 'Door Gasket Defect';
  repairEstimateINR: number;
  signedOff: boolean;
  photos: string[];
}
