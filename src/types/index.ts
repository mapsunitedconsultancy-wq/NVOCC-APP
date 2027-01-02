export type UserRole = 'super_admin' | 'operations' | 'finance' | 'sales' | 'customer' | `custom_${string}`;

export interface User {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  avatar?: string;
  title: string;
  department: string;
  branch?: string;
  status: 'active' | 'inactive';
  lastLogin: string;
  companySeal?: string;
  onboardingCompleted?: boolean;
  // Fix 10 A12: a Customer login is tied to exactly one party; the portal scopes strictly by this id, never by name.
  partyId?: string;
  /** Fix 11 A5: the login exists but its company profile row is missing ("Setup incomplete" + Retry in Settings > Users). */
  setupIncomplete?: boolean;
}

export type ShipmentStatus = 
  | 'draft'
  | 'booked'
  | 'pickup_scheduled'
  | 'at_cfs'
  | 'customs_cleared'
  | 'at_port'
  | 'loaded'
  | 'on_vessel'
  | 'sailed'
  | 'transhipment'
  | 'discharged'
  | 'destination_cfs'
  | 'delivered'
  | 'delayed'
  | 'cancelled';

export type Incoterm = 'EXW' | 'FCA' | 'CPT' | 'CIP' | 'DAP' | 'DPU' | 'DDP' | 'FAS' | 'FOB' | 'CFR' | 'CIF';
export type EquipmentType = 
  | "20'GP" 
  | "40'GP" 
  | "40'HC" 
  | "45'HC"
  | "20'RF" 
  | "40'RF" 
  | "20'OT" 
  | "40'OT" 
  | "20'FR" 
  | "40'FR" 
  | "20'TK" 
  | "40'TK";

export interface HblCommercialInvoice {
  invoiceNo: string;
  invoiceDate: string;
  poNo?: string;
  poDate?: string;
}

export interface HblShippingBill {
  sbNo: string;
  sbDate: string;
  leoDate?: string;
  scheme?: string;
}

export interface HblBatchSpec {
  batchNo: string;
  mfgDate?: string;
  expiryDate?: string;
  packingSpec?: string;
}

export type FreeDaysType =
  | 'DETENTION_AT_DESTINATION'
  | 'LINE_DETENTION_AT_DESTINATION'
  | 'COMBINED_DEM_DET';

export interface HblContainerItem {
  id?: string;
  hblId?: string;
  containerNumber: string;
  isoSizeType?: string;
  containerType: string;
  sealNumber: string;
  tareKg?: number;
  packageCount?: string | number;
  packageDescription?: string;
  grossWeightKg?: number;
  netWeightKg?: number;
  volumeCbm?: number;
  vgmKg?: number;
  vgmMethod?: 'Method 1' | 'Method 2' | 'METHOD_1' | 'METHOD_2';
  cfsName?: string;
  freeDays?: number;
  freeDaysExpiry?: string;
  freeTimeStart?: string;
}

export interface VgmDeclaration {
  id: string;
  shipmentId: string;
  hblId?: string;
  hblNumber?: string;
  containerNumber: string;
  equipmentType: EquipmentType;
  method: 'METHOD_1' | 'METHOD_2';
  cargoWeightKg: number;
  packingWeightKg: number;
  dunnageWeightKg: number;
  tareWeightKg: number;
  vgmWeightKg: number;
  /** Method 1: the weighed total as read from the weighbridge (this is the declared VGM). */
  weighbridgeReadingKg?: number;
  maxGrossKg: number;
  varianceWarning?: string;
  weighbridgeName?: string;
  weighbridgeSlipNo?: string;
  weighbridgeDate?: string;
  signatoryName: string;
  signatoryDesignation: string;
  /** H3: the company's own VGM series number (PREFIX/VGM/26-27/0001); older records show their id instead. */
  vgmNumber?: string;
  /** H2: the SHIPPER's authorised signatory (a person at the shipper, blank until entered). Printed in the shipper boxes. */
  shipperSignatoryName?: string;
  shipperSignatoryDesignation?: string;
  signedAt?: string;
  submittedToLineAt?: string;
  lineAckRef?: string;
  /** Fix 9 (A8): the date the shipping line confirmed the VGM (typed, ISO yyyy-mm-dd) */
  lineAckAt?: string;
  /** Marked by hand as acknowledged by the carrier (R4), with who did it. */
  carrierAckMarkedBy?: string;
  /** Marked by hand as accepted by the terminal (P8). */
  terminalAcceptedAt?: string;
  terminalAcceptedRef?: string;
  terminalAcceptedBy?: string;
  vgmCutoff?: string;
  status: 'Draft' | 'Verified' | 'Submitted to Line' | 'Acknowledged' | 'Rejected';
  /** Fix 11 D3: a newer VGM of the same job + box replaced this one (it no longer counts anywhere) */
  replacedById?: string;
  replacedAt?: string;
  /** Fix 11 D3: why the line rejected it */
  rejectedReason?: string;
}

export interface VendorBillLineItem {
  id: string;
  description: string;
  costCategory: VendorBill['costCategory'];
  currency: import('../lib/exchangeRates').Currency; // Fix 15b A7: the one currency list
  amount: number;
  fxRate?: number;
  amountINR: number;
}

export interface VendorBill {
  id: string;
  billNumber: string;
  vendorId?: string;
  vendorName: string;
  vendorGstin?: string;
  costCategory: 'Ocean Freight' | 'THC' | 'CFS' | 'VGM' | 'Transport' | 'CHA' | 'Detention' | 'Agent FX' | 'Co-Load' | 'Documentation' | 'Misc';
  shipmentId: string;
  hblNumber?: string;
  containerNumber?: string;
  billDate: string;
  dueDate: string;
  currency: import('../lib/exchangeRates').Currency; // Fix 15b A7: the one currency list
  amount: number;
  fxRate: number;
  gstRate: number;
  gstAmountINR: number;
  totalAmountINR: number;
  tdsSection?: '194C' | '194J' | '194I' | '194H' | '195' | '194C(6)' | 'None';
  /** B4: the deductee type and editable rate (%) that produced tdsAmountINR. Optional for old records. */
  tdsDeducteeType?: string;
  tdsRate?: number;
  tdsAmountINR?: number;
  netPayableINR: number;
  status: 'Draft' | 'Pending Approval' | 'Approved' | 'Partially Paid' | 'Paid' | 'Disputed' | 'Cancelled';
  paidAmountINR: number;
  amountINR?: number;
  lineItems?: VendorBillLineItem[];
  isSeed?: boolean;
  paymentRef?: string;
  notes?: string;
  /** Fix 11 F5 (all optional; old bills load as before): who booked and approved it, dispute / cancel reasons, and
   *  one entry per payment (lib/vendorBills.ts) */
  createdBy?: string;
  createdById?: string;
  approvedBy?: string;
  approvedAt?: string;
  disputeReason?: string;
  cancelReason?: string;
  slotPurchaseId?: string;
  payments?: import('../lib/vendorBills').VendorPayment[];
}

export interface BankAccount {
  id: string;
  bankName: string;
  accountName: string;
  accountNumber: string;
  accountType: string;
  ifsc: string;
  branch: string;
  swift: string;
  upiId: string;
  isPrimary?: boolean;
}

export interface DocumentNumberingConfig {
  hblFormatMode: 'INDUSTRY' | 'SIMPLE';
  hblPrefix: string;
  hblSerialWidth: number;
  hblNextSeq: number;
  invoicePrefix: string;
  invoiceNextSeq: number;
  cnNextSeq?: number;
  invoiceSeqFy?: string; // financial year the invoice counter belongs to (new FY restarts at 0001)
  cnSeqFy?: string; // same, for the credit-note series
  quotePrefix: string;
  quoteNextSeq: number;
  quoteSeqFy?: string; // financial year the quotation counter belongs to
  doPrefix: string;
  doNextSeq: number;
  doSeqFy?: string; // financial year the delivery-order counter belongs to
  // Round 11 fix 1: the company's own prefix for VGM / EGM / IGM and other documents (never MAPS for a non-demo company).
  docPrefix?: string;
  // Round 11b: VGM / EGM / IGM manifest numbering counters per company.
  vgmNextSeq?: number;
  egmNextSeq?: number;
  igmNextSeq?: number;
  // Fix 9 (B4): more company series, each restarting every financial year: <prefix>/SI/26-27/0001 ...
  siNextSeq?: number;
  siSeqFy?: string;
  lrNextSeq?: number;
  lrSeqFy?: string;
  tripNextSeq?: number;
  tripSeqFy?: string;
  receiptNextSeq?: number;
  receiptSeqFy?: string;
  /** Fix 9 C5: the IGM series restarts every financial year like the others. */
  igmSeqFy?: string;
  resetYearly: boolean;
}

export interface ContainerItem {
  id: string;
  containerNumber: string;
  equipmentType: EquipmentType;
  sealNumber: string;
  tareWeight: number; // in KG
  cargoWeight: number; // in KG
  grossWeight: number; // in KG
  vgmWeight: number; // in KG
  vgmMethod: 'Method 1' | 'Method 2' | 'SM1' | 'SM2' | 'Pending';
  vgmCertifier: string;
  vgmDate: string;
  currentLocation: string;
  status: string;
  freeTimeDays: number;
  freeTimeStart?: string;
  freeTimeExpiry: string;
  demurragePerDay: number; // in INR
}

export interface TimelineEvent {
  id: string;
  timestamp: string;
  title: string;
  location: string;
  description: string;
  category: 'booking' | 'customs' | 'port' | 'vessel' | 'delivery' | 'alert';
  source: 'MANUAL' | 'ICEGATE' | 'PORT_GATE' | 'CARRIER_EDI' | 'CONTAINER_CONTROL';
  user?: string;
}

export interface ChargeItem {
  id: string;
  chargeCode: string;
  chargeName: string;
  category: 'Ocean Freight' | 'THC' | 'Documentation' | 'VGM' | 'Customs' | 'CFS' | 'Transport' | 'Misc';
  currency: 'INR' | 'USD' | 'EUR' | 'AED';
  amount: number;
  rate: number; // exchange rate to INR
  amountInINR: number;
  billedTo: 'shipper' | 'consignee' | 'agent' | 'carrier';
  paymentTerm: 'Prepaid' | 'Collect';
  status: 'pending' | 'invoiced' | 'paid';
  invoiceId?: string;
  isCost?: boolean; // false = revenue, true = our cost
  sellRate?: number;
  sellCurrency?: 'INR' | 'USD' | 'EUR' | 'AED';
  unit?: string;
  // Fix 9 C17: quantity x rate on a basis. `amount` stays the line total; old lines have none of these ("Per shipment, qty 1").
  basis?: import('../lib/chargeBasis').ChargeBasis;
  quantity?: number;
  unitRate?: number;
  /** Fix 16 1.5: where the price came from when it was filled ("Tariff: INMUN → AEJEA", "Rate request RR-0004"). */
  priceSource?: { source: 'rateRequest' | 'customerRate' | 'tariff' | 'history' | 'none' | 'cfs'; id: string; label: string };
  /** Fix 16 6.4 (O3): the SAC / GST % a quote line carried, kept when its code is not a Charge Master head */
  sacCode?: string;
  gstRate?: number;
}

export interface SlotPurchase {
  id: string;
  soldByName: string;
  soldByPartyId?: string;
  teu: number;
  costPerTeu: number;
  currency: string;
  reference?: string;
  date?: string;
  roe?: number;
}

export interface Shipment {
  id: string; // MAPS-240342
  referenceNo: string;
  /** Set when a Delivery Order is issued for this (import) job. */
  doNumber?: string;
  doStatus?: 'Issued';
  doIssuedAt?: string;
  bookingNo: string;
  mblNo?: string;
  hblNo?: string;
  jobType: 'Export' | 'Import' | 'Cross-trade';
  mode: 'Ocean' | 'Air';
  serviceType: 'FCL' | 'LCL' | 'Breakbulk';
  incoterm: Incoterm;
  status: ShipmentStatus;
  statusLabel: string;
  createdDate: string;
  bookingDate?: string;
  shippingLine?: string;
  assignedTo: string; // User ID / Name
  isSeed?: boolean;
  deleted_at?: string;

  // Parties
  shipperId: string;
  shipperName: string;
  shipperAddress: string;
  shipperGstin: string;

  consigneeId: string;
  consigneeName: string;
  consigneeAddress: string;
  consigneeCountry: string;

  notifyPartyName?: string;
  notifyPartyAddress?: string;

  agentId: string;
  agentName: string;

  chaName?: string;
  transporterName?: string;
  slotOperatorId?: string;
  slotOperatorName?: string;
  coloadFromPartyId?: string;
  coloadFromPartyName?: string;
  coloadToPartyId?: string;
  coloadToPartyName?: string;

  // Routing (B-2: POD vs FPOD split)
  placeOfReceipt: string;
  polCode: string; // INMUN
  polName: string; // Mundra, India
  /** Import jobs: the overseas port the cargo loaded at (last foreign port). Printed in IGM Box 5. */
  originPortCode?: string;
  originPortName?: string;
  viaPort?: string;
  podCode: string; // AEKLF (Transhipment or Discharge Port)
  podName: string; // Khor Fakkan, UAE
  fpodCode?: string; // AEJEA (Final Port of Delivery)
  fpodName?: string; // Jebel Ali, UAE
  placeOfDelivery: string;

  // Vessel & Carrier
  carrierId: string;
  carrierName: string;
  carrierScac: string;
  vesselName: string;
  voyageNumber: string;
  etd: string;
  atd?: string;
  eta: string;
  actualDeparture?: string;
  actualArrival?: string;
  /** Fix 11 D2: the date the boxes gated in at the port (ISO), written on the GATE-IN stage */
  portGateInDate?: string;
  /** Fix 11 D4: set when the app could not move the job by itself (e.g. "Sailed without LEO/VGM"); shown in My tasks and the job header */
  statusFlag?: string;
  transitDays: number;
  roe?: number;
  roeDate?: string;
  /** Fix 10 D6: last known position of the vessel / box — typed by the user (lat/long or a port), with the date it was true.
   *  Never filled by an API in this build (R-f): a tracking provider is "ready to switch on" only. */
  lastKnownPosition?: { lat?: number; lng?: number; portCode?: string; portName?: string; asOf?: string; note?: string };

  // CFS, Gate-In, Deposit & Empty Return (G5 / S6 / AL3)
  cfsName?: string;
  cfsGateInDate?: string;
  eirNumber?: string;
  terminalBerth?: string;
  depositAmountINR?: number;
  depositRef?: string;
  emptyReturnYard?: string;
  emptyReturnCutoff?: string;
  gateOutDate?: string;
  emptyPickupDate?: string;
  /** Fix 7: written once by Container Control when the first box is discharged / returns its empty */
  dischargeDate?: string;
  emptyReturnDate?: string;
  egmNumber?: string;

  // Cutoffs
  cyCutoff: string;
  siCutoff: string;
  vgmCutoff: string;
  docCutoff: string;
  /** Fix 13 A4: written on the line's booking (all optional; shown as "—" when not known) */
  customsCutoff?: string;
  emptyPickupDepot?: string;
  emptyPickupValidTill?: string;
  gateInTerminal?: string;
  freeDaysPol?: number;
  serviceName?: string;
  bookingRemarks?: string;

  // Cargo & Structured Facts (B-4, B-9)
  cargoDescription: string;
  hsCode: string;
  hsCodes?: string[];
  packagesCount: number;
  packageType: string;
  grossWeight: number; // KG
  netWeight: number; // KG
  volumeCbm: number;
  marksAndNumbers: string;
  usesOfProduct?: string;
  usedInIndustry?: string;
  commodityClass?: 'GENERAL' | 'HAZARDOUS';
  commercialInvoices?: HblCommercialInvoice[];
  shippingBills?: HblShippingBill[];
  batches?: HblBatchSpec[];
  isHazardous: boolean;
  unNumber?: string;
  dgClass?: string;
  carrierApprovalRef?: string;
  /** DG carrier/line approval number and its validity (printed on VGM Box 9). */
  dgApprovalNo?: string;
  dgApprovalValidTill?: string;
  isTempControlled: boolean;
  targetTemp?: string;

  // Credit Gate & Override (A-14)
  creditCheckStatus?: 'Approved' | 'Advance Required' | 'Credit Hold' | 'Override Approved';
  creditApprovedBy?: string;
  creditOverrideAt?: string;

  // Free Days Structured (B-5)
  freeDaysQty?: number;
  freeDaysType?: FreeDaysType;
  freeDaysText?: string;

  // Indian Customs & Gate Compliance (Testing Pack)
  shippingBillNo?: string;
  shippingBillDate?: string;
  leoDate?: string; // Let Export Order date (mandatory gate for loaded status)
  egmNo?: string;

  /** Fix 16 2.4: the approved rate request this booking was made from (its charges show "Rate request RR-…") */
  rateRequestId?: string;
  // Containers
  containers: ContainerItem[];

  // Charges & Financials
  charges: ChargeItem[];
  totalRevenueINR: number;
  totalCostINR: number;
  marginINR: number;
  marginPercent: number;

  // Timeline
  events: TimelineEvent[];
  rolledCount?: number;

  // Fix 10 D19: slot / co-loading purchases bought for this job (line or NVOCC). Optional; old records load without.
  slotPurchases?: SlotPurchase[];

  // Internal Notes & Flags
  isPinned?: boolean;
  notes?: string;
  specialInstructions?: string;
  overseasAgentId?: string;
  overseasAgentName?: string;
  preCarriageBy?: string;
  modeOfTransport?: string;
  exchangeRate?: number;
  direction?: 'EXPORT' | 'IMPORT';
  cargoMode?: 'FCL' | 'LCL';
  containerCount?: number;
}

export interface HBL {
  id: string; // MAPS-HBL-240342-01
  hblNumber: string;
  shipmentId: string;
  mblNumber: string;
  shipperName: string;
  shipperAddress: string;
  consigneeText: string; // e.g. "TO ORDER OF DEUTSCHE BANK AG" or named
  notifyPartyText: string;
  preCarriageBy: string;
  placeOfReceipt: string;
  oceanVessel: string;
  voyageNo: string;
  polCode?: string;
  portOfLoading: string;
  podCode?: string;
  portOfDischarge: string;
  fpodCode?: string;
  fpodName?: string;
  placeOfDelivery: string;
  marksAndNumbers: string;
  containerAndSeals: string;
  packageCountAndType: string;
  cargoDescription: string;
  grossWeightKg: number;
  measurementCbm: number;
  freightPayableAt: string;
  freightTerm: 'Prepaid' | 'Collect';
  freightCharges: {
    description: string;
    basis: string;
    rate: string;
    currency: string;
    amount: number;
    prepaidOrCollect: 'Prepaid' | 'Collect';
  }[];
  totalFreightUSD: number;
  numberOfOriginals: number;
  placeOfIssue: string;
  dateOfIssue: string;
  status: 'Draft' | 'Issued' | 'Original Released' | 'Surrendered' | 'Switched' | 'Telex Released' | 'Cancelled';
  shippersLoadCountSeal: boolean;
  saidToContain: boolean;
  carrierName: string;
  signatoryName: string;
  netWeightKg?: number;
  deliveryContact?: string;
  asAgentsCarrier?: string;
  modesMeansOfTransport?: string;
  routePlaceOfTransport?: string;
  // B-1 One-to-Many Containers
  containers?: HblContainerItem[];
  // B-4 & B-9 Structured Cargo Facts
  hsCodes?: string[];
  commercialInvoices?: HblCommercialInvoice[];
  shippingBills?: HblShippingBill[];
  batches?: HblBatchSpec[];
  usesOfProduct?: string;
  usedInIndustry?: string;
  commodityClass?: 'GENERAL' | 'HAZARDOUS';
  // B-5 Structured Free Days
  freeDaysQty?: number;
  freeDaysType?: FreeDaysType;
  freeDaysText?: string;
  // B-8 Slot Operator & Co-Loader
  slotOperatorId?: string;
  slotOperatorName?: string;
  coloadFromPartyId?: string;
  coloadFromPartyName?: string;
  coloadToPartyId?: string;
  coloadToPartyName?: string;
  // Fix 9 C14: amendments (Rev 2, 3 ...) and cancellation, all optional so old HBLs load
  revisions?: import('../lib/hblAmend').HblRevision[];
  cancelReason?: string;
  cancelledAt?: string;
  cancelledBy?: string;
  // Fix 10 D2: SCMTR Cargo Summary Notification (CSN) fields typed back from ICEGATE 2.0. Optional; old HBLs load without.
  csn?: HblCsn;
}

/** Fix 10 D2: the extra CSN fields not already on the HBL (consignee IEC/PAN, line code, the ack typed back, filing). */
export interface HblCsn {
  consigneeIec?: string;
  consigneePan?: string;
  mblDate?: string;
  lineCode?: string;        // NVOCC / line code used in the CSN
  finalDestination?: string;
  pcin?: string;            // PCIN / acknowledgement number returned by ICEGATE 2.0
  filedDate?: string;
  amendments?: { date: string; note: string }[];
}

export interface MBL {
  id: string;
  mblNumber: string;
  carrierName: string;
  carrierScac?: string;
  carrierBookingRef: string;
  /** The booking (job) this MBL is linked to. */
  shipmentId?: string;
  vesselVoyage: string;
  pol: string;
  pod: string;
  etd: string;
  eta: string;
  status: 'Carrier Draft' | 'Issued' | 'Originals Received' | 'Surrendered' | 'Telex Released' | 'Cancelled';
  containerNumbers: string[];
  totalContainers: number;
  totalTeu: number;
  totalWeightKg: number;
  linkedHbls: string[]; // HBL numbers
  freightAmountUSD: number;
  paymentStatus: 'Paid' | 'Collect';
  reconciled: boolean;
  shipperName?: string;
  consigneeName?: string;
  notifyParty?: string;
  sealNumbers?: string[];
  dateOfIssue?: string;
  placeOfIssue?: string;
  cargoDescription?: string;
  packageCount?: string;
  uploadedCopyName?: string;
  uploadedCopyUrl?: string;
  /** Fix 9 C4: the carrier MBL file in Storage (B1). Old copies keep uploadedCopyUrl (base64, display only). */
  uploadedCopy?: import('../lib/fileStore').FileRef;
  /** Fix 9 C4: printed on the MBL. */
  consigneeAddress?: string;
  notifyAddress?: string;
  /** Fix 9 C4: edits after Issued (with reason) and the cancellation, oldest first. */
  history?: MblHistoryEntry[];
  cancelledAt?: string;
  cancelledBy?: string;
  cancelReason?: string;
}

export interface MblHistoryEntry {
  at: string;
  by: string;
  action: 'Edited' | 'Cancelled';
  reason: string;
  changes: Array<{ field: string; from: string; to: string }>;
}

export interface ChargeMasterItem {
  id: string;
  code: string;
  name: string;
  category: ChargeItem['category'];
  sacCode: string;
  gstRate: 0 | 5 | 12 | 18;
  /** Fix 15b A7: any currency of the one list (CURRENCIES in src/lib/exchangeRates.ts); old heads are INR or USD */
  defaultCurrency: string;
  defaultRate: number;
  exportZeroRatedUnderLut: boolean;
  /** Fix 9 C17: optional default basis for this charge (a new line with this code starts on it) */
  defaultBasis?: import('../lib/chargeBasis').ChargeBasis;
  // Fix 10 D4: per-charge GST treatment. All optional with safe defaults so old charges load (taxable at gstRate, ITC with, no RCM).
  rcm?: boolean;                                  // reverse charge — tax paid by the recipient
  itc?: 'with' | 'without';                       // input tax credit option (e.g. multimodal 5% without / 18% with)
  taxTreatment?: 'taxable' | 'exempt' | 'zero_rated';
  // Fix 16 1.1: what kind of head this is (all optional; an old head reads as Both / Other / not a cost). The price of a
  // head now lives in the Tariff (Commercial > Tariff); defaultRate stays for old data only.
  direction?: 'Export' | 'Import' | 'Both';
  appliesTo?: 'Freight' | 'Origin local' | 'Destination local' | 'Documentation' | 'Equipment' | 'Penalty' | 'Other';
  /** a cost head (e.g. Rebate): a line made from it is our cost, not the customer's charge */
  isCost?: boolean;
}

export interface InvoiceLineItem {
  id: string;
  hsnSacCode: string;
  description: string;
  subDescription?: string;
  quantity: number;
  unit: string;
  rate: number;
  currency: 'INR' | 'USD';
  amount: number;
  gstRate: number; // 0, 5, 12, 18
  gstAmount: number;
  totalAmount: number;
  overrideReason?: string;
  // Fix 10 D4: GST treatment carried from the Charge Master line (optional; old lines default to taxable, ITC with, no RCM).
  sacCode?: string;
  rcm?: boolean;
  itc?: 'with' | 'without';
  taxTreatment?: 'taxable' | 'exempt' | 'zero_rated';
  /** Fix 11 D13: the job charge this line was made from (so the charge is billed once). Optional; old lines have none. */
  sourceChargeId?: string;
}

export interface Invoice {
  id: string; // MAPS/24-25/INV/001
  invoiceNumber: string;
  invoiceType: 'Tax Invoice' | 'Freight Invoice' | 'Credit Note' | 'Debit Note' | 'Proforma' | 'Advance' | 'Final' | 'Commission';
  copyLabel?: string;
  invoiceDate: string;
  dueDate: string;
  shipmentId?: string;
  hblId?: string;
  houseBlNo?: string;
  masterBlNo?: string;
  containerInfo?: string;
  vesselVoyage?: string;
  etdDate?: string;
  etaDate?: string;
  polName?: string;
  podName?: string;
  cargoDescription?: string;
  grossWeight?: string;
  referenceNo?: string;
  
  // Parties
  billToPartyId: string;
  billToPartyName: string;
  billToAddress: string;
  billToAttn?: string;
  billToGstin: string;
  billToPan?: string;
  billToState: string;
  billToStateCode: string;
  /** Country of the billed party (fix 4 A1). A party outside India is billed with place of supply 96 and no Indian state code. */
  billToCountry?: string;
  /** Tax ID / VAT number of a foreign billed party (a GSTIN is kept in billToGstin for Indian parties only). */
  billToVatId?: string;

  shipToPartyName?: string;
  shipToAddress?: string;
  shipToAttn?: string;
  shipToGstin?: string;
  shipToVatId?: string;
  shipToCountry?: string;
  shipToEori?: string;

  placeOfSupply: string;
  isExport: boolean;
  isReverseCharge: boolean;
  currencyMode?: string;
  exchangeRate?: number;
  exchangeRateRefDate?: string;
  lutArn?: string;

  lineItems: InvoiceLineItem[];
  usdSubtotal?: number;
  usdInInrSubtotal?: number;
  inrSubtotal?: number;
  subtotal: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalTax: number;
  roundOff: number;
  grandTotal: number;
  amountInWords: string;

  bankAccountName?: string;
  bankAccountNumber?: string;
  bankName?: string;
  bankIfsc?: string;
  bankSwift?: string;
  bankUpi?: string;
  termsConditions?: string[];
  irnNumber?: string;
  ackNumber?: string;
  // Fix 10 D9: e-invoice acknowledgement details typed / pasted from the IRP portal (never generated — R-c). Printed with the QR when present.
  ackDate?: string;
  signedInvoiceQr?: string;

  amountPaid: number;
  balanceDue: number;
  status: 'Draft' | 'Issued' | 'Partially Paid' | 'Paid' | 'Overdue' | 'Cancelled' | 'Credited' | 'Partly credited';
  cancellationReason?: string;
  cancelledAt?: string;
  creditNoteForInvoiceId?: string;
  // Fix 9 C15: a D&D invoice drafted from the clock: the box and the days it bills (ISO dates). Cancelling frees the days.
  ddContainerNumber?: string;
  ddFrom?: string;
  ddTo?: string;
  /** Fix 11 E7: which D&D clock this invoice bills, and the last day billed of each clock (optional; old invoices count for every clock) */
  ddClockKind?: 'demurrage' | 'detention' | 'combined';
  ddClockTo?: Partial<Record<'demurrage' | 'detention' | 'combined', string>>;
  /** Fix 14 T3: how much of this invoice is D&D (INR before GST); D&D is never part of the job's quote */
  ddAmountINR?: number;
  receiptDate?: string;
  receiptUtr?: string;
  receiptBank?: string;
  receiptMode?: string;
  tdsDeductedINR?: number;
  paymentTerms: string;
  upiPaymentLink?: string;
  notes?: string;
}

export interface Party {
  id: string;
  name: string;
  code: string;
  type: 'Shipper' | 'Consignee' | 'Overseas Agent' | 'Shipping Agent' | 'Carrier' | 'CHA' | 'Transporter' | 'CFS Operator' | 'Slot Operator' | 'Co-Loader';
  country: string;
  city: string;
  state?: string;
  address: string;
  pincode?: string;
  gstin?: string;
  pan?: string;
  iec?: string;
  vatTaxId?: string;
  primaryContactName: string;
  email: string;
  phone: string;
  creditTermsDays: number;
  creditLimitINR: number;
  outstandingBalanceINR: number;
  rating: number; // 1-5
  lastTransactionDate: string;
  shipmentCount: number;
  isSelf?: boolean;
  deleted_at?: string | null;
  mergedIntoPartyId?: string;
  /** Fix 13 F3: who gets the daily status report (comma list) and how often; no value = off */
  dsrEmails?: string;
  dsrFrequency?: 'daily' | 'weekly' | 'off';
  /** Fix 15b E2: what a person saved as this party's usual details (wins over what is learned from its jobs) */
  usualDetails?: import('../lib/partyDefaults').UsualDetails;
  bankDetails?: {
    bankName: string;
    accountNumber: string;
    ifscSwift: string;
    branch: string;
  };
}

/**
 * Fix 13 A6: one accepted document read (AI or the free text reading). Only the accepted values are kept, never the
 * document's text. Feature B compares the line's booking with the job through `values`.
 */
export interface DocumentReadRecord {
  id: string;
  docKind: 'booking_confirmation' | 'shipping_instruction' | 'carrier_mbl' | 'vendor_invoice' | 'rate_sheet';
  /** 'ai' = Gemini, 'text' = the free text reading */
  method: 'ai' | 'text';
  /** the Vault document it was read from, when there is one */
  documentId?: string;
  /** the file name, or "pasted text" */
  source: string;
  shipmentId?: string;
  siId?: string;
  mblId?: string;
  billId?: string;
  acceptedCount: number;
  values: Record<string, string | number>;
  equipment?: Array<{ type: string; count: number }>;
  containers?: Array<{ number?: string; seal?: string; type?: string; packages?: number; grossKg?: number }>;
  by: string;
  /** ISO time */
  at: string;
  deleted_at?: string;
}

export interface CarrierRate {
  id: string;
  carrierId: string;
  carrierName: string;
  polCode: string;
  polName: string;
  podCode: string;
  podName: string;
  equipmentType: EquipmentType;
  baseFreightUSD: number;
  bafUSD: number;
  cafUSD: number;
  thcOriginINR: number;
  docFeeINR: number;
  validFrom: string;
  validTo: string;
  transitDays: number;
  serviceRoute: string;
  contractNo: string;
  reliabilityScore: number; // 1-100%
}

export interface Quotation {
  id: string;
  quoteNumber: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  polName: string;
  podName: string;
  equipmentType: EquipmentType;
  carrierName: string;
  baseFreightUSD: number;
  surchargesUSD: number;
  localChargesINR: number;
  marginINR: number;
  totalPriceINR: number;
  validUntil: string;
  status: 'Draft' | 'Sent' | 'Viewed' | 'Accepted' | 'Declined' | 'Converted';
  paymentTerms: string;
  notes: string;
  createdDate: string;
}

export interface AgentTransaction {
  id: string;
  agentId: string;
  date: string;
  type: 'Debit' | 'Credit';
  description: string;
  shipmentId: string;
  hblNo: string;
  currency: 'EUR' | 'USD' | 'JPY';
  amount: number;
  fxRate: number;
  amountINR: number;
  status: 'Matched' | 'Unmatched' | 'Disputed';
  reconciledDate?: string;
}

export interface DocumentItem {
  id: string;
  shipmentId?: string;
  partyId?: string;
  title: string;
  category: 
    | 'Commercial Invoice'
    | 'Packing List'
    | 'HBL'
    | 'MBL'
    | 'Shipping Bill'
    | 'Bill of Entry'
    | 'VGM Certificate'
    | 'Certificate of Origin'
    | 'Phytosanitary'
    | 'Insurance Certificate'
    | 'Customs LEO'
    | 'Delivery Order'
    | 'DG Compliance'
    | 'Agreement'
    | 'Other';
  fileName: string;
  fileSize: string;
  fileDataUrl?: string;
  mimeType?: string;
  uploadedAt: string;
  uploadedBy: string;
  ocrExtracted?: Record<string, string | number>;
  ocrError?: string;
  expiryDate?: string;
  status: 'Verified' | 'Pending' | 'Expiring Soon' | 'OCR Failed';
  /** Fix 9 C9: the file in Storage (new uploads); old records keep fileDataUrl (display only). */
  file?: import('../lib/fileStore').FileRef;
  /** 'customer_portal' when a customer uploaded it from the portal. */
  source?: string;
  /** Fix 11 A7: the party (customer) that uploaded it from the portal. */
  submittedByPartyId?: string;
  /** Fix 11 A7: staff ticked "Show on customer portal" (only then a staff document reaches the customer). */
  customerVisible?: boolean;
  /** Removed from the vault (the record stays, hidden; the file is removed from Storage). */
  deleted?: { at: string; by: string };
}

export interface AuditLogItem {
  id: string;
  timestamp: string;
  user: string;
  action: string;
  module: string;
  entityId: string;
  details: string;
  oldValue?: string;
  newValue?: string;
}

/** Fix 10 D10: an opening-balance entry imported from the old system — a receivable carried forward. Appears in the party statement. */
export interface OpeningBalanceEntry {
  id: string;
  partyName: string;
  invoiceNo: string;
  date: string;      // ISO or display; the statement reads it as the document date
  amount: number;    // INR, positive = owed to us (debit)
  dueDate?: string;
  importedAt: string;
  /** Fix 14 S8: receipts recorded against this old bill */
  payments?: import('../lib/invoicePayments').InvoicePayment[];
  deletedAt?: string | null;
}

export interface CommunicationMessage {
  /** Fix 14 N5: who prepared it (shown in the job history) */
  createdBy?: string;
  id: string;
  shipmentId?: string;
  partyName: string;
  channel: 'WhatsApp' | 'Email' | 'SMS';
  direction: 'Outbound' | 'Inbound';
  recipient: string;
  subject?: string;
  body: string;
  timestamp: string;
  // Fix 10 D5/D11: 'Draft' = queued in the To-send list; 'Opened' = the user opened wa.me / mailto; 'Sent' = the user confirmed they sent it.
  status: 'Sent' | 'Delivered' | 'Read' | 'Failed' | 'Not sent' | 'Draft' | 'Opened';
  attachments?: string[];
  /** Fix 13 C3: one message can be about several jobs of the same shipper (shipmentId is the first of them) */
  shipmentIds?: string[];
  /** Fix 10 D5/D11: which template/document produced this draft, and the variables used (for the log). */
  templateKey?: string;
}

// ═══════════════════════════════════════════════════════════════
// DELIVERY ORDER (Module 8 - Exact Lancer Format)
// ═══════════════════════════════════════════════════════════════
export interface DeliveryOrderItem {
  id: string;
  doNumber: string; // LANDOMUN3632026
  doDate: string; // 15-10-2026
  shipmentId: string;
  mblNumber: string;
  blNumber: string; // LCSOHMUNSOH2600163
  blDate: string;
  vesselVoyage: string; // EUPHORIA / 'E603WMUN
  arrivalDate: string; // 12-10-2026
  loadPort: string; // SOHAR
  dischargePort: string; // MUNDRA
  finalPlaceOfDelivery: string; // MUNDRA
  destuffingType: 'FACTORY DE-STUFF' | 'CFS DE-STUFF' | 'DOCK DE-STUFF';
  cfsName: string; // MUNDRA CFS, MUNDRA
  cfsAddress: string;
  consigneeName: string; // ANANTA METAL RECYCLING PRIVATE LIMITED
  consigneeAddress: string;
  notifyParty: string; // SAME AS CONSIGNEE
  deliverToParty: string; // UNIQUE SPEDITORER PVT LTD or bearer ANANTA METAL RECYCLING PRIVATE LIMITED
  cargoDescription: string; // ALUMINIUM SCRAP
  hsCode: string; // 76020010
  packageCount: string; // 1 LOT
  totalGrossWt: string; // 25.730 MT
  totalNetWt?: string; // 24.900 MT
  containers: {
    containerNumber: string;
    sealNumber: string;
    sizeType: string;
    doValidTill: string;
  }[];
  totalContainersSummary: string; // 01X20'
  emptyReturnDepot: string; // KDPP TERMINALS
  emptyReturnAddress: string; // Samagoga Survey no.120/1,- Near Borana yash water plant ,Pragpar-,Vill - Nana Kapaya Kutch - 370421
  emptyReturnContact: string; // 8488006739
  emptyReturnEmail: string; // docs.mundra@kdppcontainer.com
  status: 'Issued' | 'Pending Charges' | 'Expired' | 'Delivered' | 'Cancelled';
  validTillDate: string;
  paymentCleared: boolean;
  securityDepositINR: number;
  // Fix 10 D15: Direct Port Delivery — cargo cleared at the port without moving to a CFS.
  // Optional; old records load as not-DPD. The 48-hour note is shown on the DO when true.
  directPortDelivery?: boolean;
}

// ═══════════════════════════════════════════════════════════════
// SPECIAL RATE REQUEST (Module 3 - eBMS Pricing Workflow)
// ═══════════════════════════════════════════════════════════════
export interface SRRLineItem {
  id: string;
  poo: string; // Place of Origin
  pol: string; // Port of Loading
  pod: string; // Port of Discharge
  fpod: string; // Final POD
  containerType: EquipmentType;
  serviceMode: 'CY/CY' | 'CY/CFS' | 'CFS/CY' | 'CFS/CFS';
  slotOperator: string; // Maersk, MSC, CMA CGM, COSCO, ONE, Hapag
  polFreeDays: number;
  fpodFreeDays: number;
  volumeExpected: number;
  weightPerContainer: number;
  totalWeight: number;
  weightUnit: 'KGS' | 'MT';
  switchBlRequired: boolean;
  destinationAgent: string;
  commodity: string;
  imcoClass?: string;
  unNumber?: string;
  hazRefNumber?: string;
  chargeCode: string;
  accountCode: string;
  currency: 'USD' | 'AED' | 'INR' | 'EUR';
  rateRequested: number;
  approvedRate?: number;
  counterRate?: number;
  collectPort: string;
}

export interface SpecialRateRequest {
  id: string; // SRR-2026-0891
  srrNumber: string;
  principal: string;
  salesPerson: string;
  bookingParty: string;
  shipper: string;
  forwarder?: string;
  rebateParty?: string;
  noOfBlsAgreed: number;
  effectFrom: string;
  effectTo: string;
  /** Fix 16 7F: Slot = a slot rate quote (buy side) */
  rateType: 'Contract Rate' | 'Voyage Specific' | 'Service Specific' | 'Single Lot Rate' | 'Slot';
  vessel?: string;
  voyage?: string;
  dpdFlag: boolean;
  nomination?: string;
  fpodRemarks?: string;
  remarks?: string;
  /** Fix 16 2.4: Utilised = its agreed BLs are used (or its dates ended with at least one job) */
  status: 'Open' | 'Submitted' | 'Approved' | 'Rejected' | 'Countered' | 'Line Counter' | 'Utilised';
  requestedBy: string;
  requestedDate: string;
  approvedBy?: string;
  approvedDate?: string;
  approvalRemarks?: string;
  items: SRRLineItem[];
  convertedBookingId?: string;
  // ── Fix 16 2.1 (all optional; an old request keeps only the fields above) ──
  /** the parties by id (the text fields above stay for old requests and are written with the names) */
  customerId?: string;
  principalId?: string;
  shipperId?: string;
  forwarderId?: string;
  rebatePartyId?: string;
  direction?: 'Export' | 'Import';
  serviceType?: 'FCL' | 'LCL' | 'Any';
  servicePort?: string;
  pol?: string;
  pod?: string;
  fpod?: string;
  /** the line / principal the rate is for (shipping line name) */
  shippingLine?: string;
  commodity?: string;
  hsCode?: string;
  cargoCategory?: 'General' | 'Hazardous' | 'Reefer' | 'OOG' | 'Any';
  containers?: Array<{ type: string; count: number }>;
  /** freight lines and the included local services, each with its tariff / customer / requested / approved rate */
  lines?: RateRequestLine[];
  rebate?: { amount: number; currency: string; basis: string; partyId?: string };
  quoteId?: string;
  approvalRequestId?: string;
  requestedById?: string;
  /** the login that approved it (HQ, or the person who saved it while "Rate approval needed" is off) */
  approvedById?: string;
  /** true when it was approved by being saved ("Rate approval needed" off) */
  autoApproved?: boolean;
  usedByJobIds?: string[];
  rejectReason?: string;
  counteredBy?: string;
  counteredDate?: string;
  createdAt?: string;
  deletedAt?: string;
}

/** Fix 16 2.1: one line of a rate request. */
export interface RateRequestLine {
  id: string;
  /** freight (ocean freight, BAF ...), a local service included in the rate, or a slot rate (buy side, Phase 7 F) */
  kind: 'freight' | 'service' | 'slot';
  chargeCode: string;
  containerType: string;
  basis: string;
  currency: string;
  requestedRate: number;
  /** what the tariff / the customer's current rate said when the request was made (shown beside the ask) */
  tariffRate?: number;
  customerRate?: number;
  /** finance only */
  buyRate?: number;
  marketRate?: number;
  approvedRate?: number;
  counterRate?: number;
  /** a service line can be left out of the request (unticked) */
  included?: boolean;
}

// ═══════════════════════════════════════════════════════════════
// EXPORT MANIFEST (Module 7)
// ═══════════════════════════════════════════════════════════════
export interface ManifestItem {
  hblNumber: string;
  mblNumber: string;
  shipperName: string;
  consigneeName: string;
  notifyParty?: string;
  containerNumber: string;
  sealNumber: string;
  sizeType: string;
  packageCount: string;
  cargoDescription: string;
  grossWeightKg: number;
  netWeightKg: number;
  volumeCbm: number;
  isHazardous: boolean;
  imdgClass?: string;
  unNumber?: string;
  flashPoint?: string;
  freightTerm: 'Prepaid' | 'Collect';
}

export interface ExportManifest {
  id: string;
  manifestNumber: string;
  vesselName: string;
  voyageNumber: string;
  carrierName: string;
  pol: string;
  pod: string;
  sailDate: string;
  terminal: string; // MICT, APSEZ CT-2, Kandla DPT
  totalContainers: number;
  totalTeu: number;
  totalGrossWtKg: number;
  totalCbm: number;
  status: 'Draft' | 'Finalized' | 'Customs Lodged';
  isDgManifest?: boolean;
  consignments: ManifestItem[];
}

// ═══════════════════════════════════════════════════════════════
// PHASE 3: SAILING HUB, TDR, IMPORT ARRIVAL NOTICE & CARGO MANIFEST
// ═══════════════════════════════════════════════════════════════
export interface Sailing {
  id: string;
  vesselName: string;
  voyageNo: string;
  carrierId?: string;
  carrierName: string;
  slotOperatorId?: string;
  slotOperatorName: string;
  polCode: string;
  polName: string;
  podCode: string;
  podName: string;
  etd: string;
  atd?: string;
  eta: string;
  docCutoff: string;
  vgmCutoff: string;
  cyCutoff: string;
  customsCutoff: string;
  status: 'OPEN' | 'CLOSED' | 'SAILED' | 'MANIFESTED';
  destinationAgentName?: string;
  destinationAgentEmail?: string;
  /** Vessel particulars used on the EGM / IGM / VGM prints (blank when unknown). */
  imoNumber?: string;
  flag?: string;
  berth?: string;
  hblIds: string[];
  /** Fix 13 C5: each change of a cut-off (the old value, who, when, and what it came from) */
  cutoffHistory?: Array<{ field: 'docCutoff' | 'vgmCutoff' | 'cyCutoff' | 'customsCutoff'; from: string; to: string; at: string; by: string; source?: string }>;
}

export interface ArrivalNoticeChargeItem {
  description: string;
  /** C1: currency, rate and quantity of the editable Charges block (amount = rate x quantity x ROE) */
  currency?: string;
  rate?: number;
  quantity?: number;
  roe?: number;
  amountINR: number;
  gstRate: number;
  gstAmountINR: number;
  totalINR: number;
}

export interface ArrivalNoticeDispatchLog {
  id: string;
  channel: 'Email' | 'WhatsApp';
  recipient: string;
  sentAt: string;
  sentBy: string;
  /** Fix 11 I3: 'Draft opened' = the app opened the e-mail / WhatsApp draft for the person to send */
  status: 'Sent' | 'Delivered' | 'Acknowledged' | 'Draft opened';
}

export interface ArrivalNoticeRecord {
  id: string;
  noticeDate: string;
  hblNumber: string;
  blDate: string;
  mblNumber: string;
  lineIgmNumber?: string;
  lineIgmDate?: string;
  itemNumber?: string;
  vesselName: string;
  voyageNo: string;
  eta: string;
  polName: string;
  podName: string;
  placeOfDelivery: string;
  shipperName: string;
  shipperAddress?: string;
  consigneeName: string;
  consigneeAddress: string;
  consigneeGstin?: string;
  consigneeIec?: string;
  consigneeEmail?: string;
  consigneePhone?: string;
  notifyPartyName: string;
  notifyPartyAddress?: string;
  goodsDescription: string;
  hsCodes: string[];
  cfsName: string;
  grantedFreeDays: number;
  /** Fix 11 E3: true only when the person typed the free days on the notice (then they win); otherwise they follow the booking / container / company rate */
  freeDaysTyped?: boolean;
  /** Fix 11 E3: display only: the expiry shown is the one saved on an old notice (no arrival known yet) */
  freeDaysExpiryAsPrinted?: boolean;
  freeDaysExpiryDate: string;
  containers: {
    containerNumber: string;
    sizeType: string;
    sealNumber: string;
    packagesText: string;
    grossWeightKg: number;
  }[];
  charges: ArrivalNoticeChargeItem[];
  /** C1: true once the person edited the Charges block (an empty block then stays empty) */
  chargesEdited?: boolean;
  totalPayableINR: number;
  upiPaymentLink?: string;
  customBodyClauses?: string[];
  status: 'DRAFT' | 'SENT' | 'ACKNOWLEDGED';
  dispatchLogs: ArrivalNoticeDispatchLog[];
}

export * from './v4Types';
