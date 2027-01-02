import { copyText, COPY_REFUSED } from '../../lib/copyText';
import { quoteHasBooking } from '../../lib/quoteBooking';
import { newRecordId } from '../../lib/recordIds';
import { quoteDeskOptions } from '../../lib/quoteDesks';
import { dgStubFromQuote, dgStubToastText } from '../../lib/dgForm';
import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import {
  QuotationChargeLine,
  QuotationEquipmentRow,
  QuotationServiceScope,
  QuotationServiceType,
  SalesQuotation,
} from '../../types/v4Types';
import { Party } from '../../types';
import { HsCodeInput } from '../../components/common/HsCodeInput';
import { getLoadedHs, loadHsList, onHsLoaded, searchHs } from '../../lib/fullLists';
import { IMDG_CLASS_OPTIONS, imdgClassNumber } from '../../lib/dgMaster';
import { getPortDisplayName } from '../../utils/portUtils';
import { PortSelect } from '../../components/common/PortSelect';
import { findPort, getAllPorts, portLabel } from '../../lib/portList';
import { canViewFinancialMetrics, can } from '../../utils/rbac';
import {
  addDays,
  formatDateStandard,
  getSystemDate,
  getSystemDateISO,
  parseStandardDate,
} from '../../utils/systemClock';
import { daysBetween, getToday } from '../../lib/time';
import { getPrimaryBankAccount } from '../../lib/tenantPrintGate';
import { quoteSigner } from '../../lib/quoteSigner';
import { exportSailingOptions } from '../../lib/sailingKind';
import {
  computeChargeFinancials,
  UNSET_FX_RATES,
  formatEquipmentSummary,
  getCanonicalQuoteTotals,
  hydrateQuoteChargeLines,
  ICC_2020_INCOTERMS,
  isQuoteExpired,
  PLACE_OF_RECEIPT_SUGGESTIONS,
  QUOTATION_EQUIPMENT_TYPES,
  TERMS_TEMPLATES,
  validateCbmAgainstContainers,
} from '../../utils/quotationHelpers';
import { QuoteRateBuilder } from './QuoteRateBuilder';
import { QuickTradePartyModal } from './QuickTradePartyModal';
import { corridorStats, salespersonStats, lostReasonBreakdown, avgQuoteToCloseDays, carrierMarginStats, containerMixStats, quoteAgeDays, quoteCloseDays, winRateLast30Days, quoteUsdRate } from '../../lib/quoteAnalytics';
import { companyRateFor, resolveCompanyUsdRate } from '../../lib/companyFx';
import { FX_CURRENCIES } from '../../lib/exchangeRates';
import { isNewTenantWorkspace } from '../../lib/tenantWorkspace';
import { WhatsAppPreviewModal } from '../../components/common/WhatsAppPreviewModal';
import { mailtoLink } from '../../lib/messagingAdapter';
import { Modal } from '../../components/common/Modal';
import {
  AlertCircle,
  ArrowLeft,
  BarChart2,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  DollarSign,
  ExternalLink,
  FileText,
  Layers,
  Lock,
  Mail,
  MessageSquare,
  Plus,
  Printer,
  Search,
  Send,
  ShieldAlert,
  Ship,
  SlidersHorizontal,
  Trash2,
  TrendingUp,
  User,
  UserPlus,
} from 'lucide-react';

import type { RateQuote } from './RateDesk';
import { defaultsFor, fillEmpty, filledNote } from '../../lib/partyDefaults';
import { FilledNote } from '../../components/common/FilledNote';
import { priceLinesFor, priceContextOfQuote } from '../../lib/priceFinder';
import { quoteLinesBelowTariff, rrLabel, rateRequestView } from '../../lib/rateRequest';
import { setOpenHint } from '../../lib/openHint';

/** Fix 13 E: the Rates tab loads only when it is opened. */
const RateDesk = lazy(() => import('./RateDesk'));

const STAGES: Array<SalesQuotation['stage']> = [
  'RFQ Received',
  'Quote Drafted',
  'Sent to Customer',
  'Negotiating',
  'Won',
  'Lost',
];

export const QuotationPipelinePage: React.FC = () => {
  const {
    salesQuotations,
    shipments,
    invoices,
    addSalesQuotation,
    updateSalesQuotation,
    setActiveView,
    setViewParam,
    viewParam,
    setActivePrintDoc,
    sendMessage,
    parties,
    addParty,
    sailings,
    users,
    firmDetails,
    requestDocNumber,
    ensureNumberingPrefix,
    addDgShipment,
    openBookingFromQuote,
    approvalRequests,
    createApprovalRequest,
    showToast,
    currentUser,
    customPorts,
    exchangeRates,
    srrs,
    tariffRates,
    customerRates,
    chargeMaster,
  } = useApp();

  const [activeTab, setActiveTab] = useState<'funnel' | 'analytics' | 'intake' | 'rates'>(viewParam === 'tab:rates' ? 'rates' : 'funnel');
  /** Fix 13 E4: the rate chosen on the Rates tab ("Quote this"), waiting for the quote to be created */
  const [rateQuote, setRateQuote] = useState<RateQuote | null>(null);
  const [filterSalesPerson, setFilterSalesPerson] = useState<string>('ALL');
  const [mobileStageFilter, setMobileStageFilter] = useState<'ALL' | SalesQuotation['stage']>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedQuote, setSelectedQuote] = useState<SalesQuotation | null>(null);
  const [showRateBuilder, setShowRateBuilder] = useState<boolean>(true);
  const [editingValidityDays, setEditingValidityDays] = useState<number | null>(null);
  const [validityEditError, setValidityEditError] = useState<string | null>(null);

  // WhatsApp & Email Dispatch Modals (Step 12)
  const [waModalQuote, setWaModalQuote] = useState<SalesQuotation | null>(null);
  const [emailModalQuote, setEmailModalQuote] = useState<SalesQuotation | null>(null);
  const [emailTo, setEmailTo] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');

  // Inline Add Trade Party Modal (Section 2)
  const [partyModalOpen, setPartyModalOpen] = useState(false);
  const [partyModalRole, setPartyModalRole] = useState<'Shipper' | 'Consignee'>('Shipper');

  const todayIso = formatDateStandard(getSystemDate());
  const isSuperAdmin = can(currentUser, 'quote.backdate'); // Fix 11 G2: through can() (Super Admin by default)
  const canViewMargin = canViewFinancialMetrics(currentUser?.role);

  const detailQuote =
    viewParam && !viewParam.startsWith('filter:') && !viewParam.startsWith('tab:')
      ? salesQuotations.find(q => q.id === viewParam || q.quoteNumber === viewParam) || selectedQuote
      : selectedQuote;

  useEffect(() => {
    if (viewParam === 'tab:rates') { setSelectedQuote(null); setActiveTab('rates'); }
  }, [viewParam]);

  // Fix 16 2.5: the quote's rate request, and the lines quoted below the customer's rate or the tariff ("Ask HQ")
  const quoteRateRequest = detailQuote?.rateRequestId ? srrs.find(r => r.id === detailQuote.rateRequestId && !r.deletedAt) : undefined;
  const quoteBelow = useMemo(() => {
    if (!detailQuote) return [];
    try {
      const iso = getSystemDateISO();
      return quoteLinesBelowTariff(detailQuote, priceLinesFor(priceContextOfQuote(detailQuote as any, iso), { tariffRates, customerRates, chargeMaster, srrs, today: iso }));
    } catch { return []; }
  }, [detailQuote, tariffRates, customerRates, chargeMaster, srrs]);
  const askHq = (q: SalesQuotation) => {
    if (quoteRateRequest && quoteRateRequest.status !== 'Rejected') setOpenHint('rate_requests', quoteRateRequest.id);
    else setOpenHint('rate_requests', `quote:${q.id}`);
    setActiveView('rate_requests');
  };

  const activeParties = useMemo(
    () => parties.filter(p => !p.deleted_at && !p.isSelf),
    [parties]
  );
  const shipperParties = useMemo(
    () => activeParties.filter(p => p.type === 'Shipper' || p.type === 'Co-Loader'),
    [activeParties]
  );
  const consigneeParties = useMemo(
    () => activeParties.filter(p => p.type === 'Consignee' || p.type === 'Overseas Agent'),
    [activeParties]
  );

  // ══════════════════════════════════════════════════════════════════════════
  // STEP 11: GENERATE QUOTE PDF (via PrintModal 'QUOTE' — zero internal margin)
  // ══════════════════════════════════════════════════════════════════════════
  const handleOpenQuotePdf = (quote: SalesQuotation) => {
    if (isQuoteDiscountBlocked(quote)) {
      showToast('error', 'Approval Required (Quote Discount > 10%)', `Generating Quote PDF for ${quote.quoteNumber} is blocked until approved in Approvals.`);
      return;
    }
    const matchedParty = parties.find(
      p => p.id === quote.customerId || p.name.toLowerCase() === quote.customerName.toLowerCase()
    );
    const { chargeLines: hydratedLines, financials: fin, totalUsdDisplay, totalSellINR } = getCanonicalQuoteTotals(quote);
    const fx = quote.fxRates || UNSET_FX_RATES;
    // Fix 9 D18: the carrier is printed only when one was chosen on the quote (never the first option by default)
    const chosenCarrier = String(quote.selectedCarrier || '').trim();
    const preferredCarrier = chosenCarrier ? quote.carrierOptions?.find(o => String(o.carrier || '').trim().toUpperCase() === chosenCarrier.toUpperCase()) : undefined;

    setActivePrintDoc({
      type: 'QUOTE',
      data: {
        quoteNumber: quote.quoteNumber,
        // P2/R26: the title and footer follow the quote's own status (DRAFT only while it is a draft)
        stage: quote.stage,
        issueDate: quote.issueDate || todayIso,
        validUntil: quote.validTill,
        customerName: quote.customerName,
        shipperAddress: quote.shipperAddress || matchedParty?.address || '',
        shipperGstin: quote.shipperGstin || matchedParty?.gstin || '',
        shipperIec: quote.shipperIec || matchedParty?.iec || '',
        customerEmail: quote.shipperContact?.email || matchedParty?.email || '',
        customerPhone: quote.shipperContact?.phone || matchedParty?.phone || '',
        shipperContactName: quote.shipperContact?.name || matchedParty?.primaryContactName || '',
        shipperContactRole: quote.shipperContact?.role || '',
        consigneeName: quote.consigneeName || '',
        consigneeAddress: quote.consigneeAddress || '',
        consigneeVatEori: quote.consigneeVatEori || '',
        notifyParty: quote.notifyParty || '',
        placeOfReceipt: quote.placeOfReceipt || '',
        polName: getPortDisplayName(quote.pol, quote.polCode),
        podName: getPortDisplayName(quote.pod, quote.podCode),
        fpodName: quote.fpod ? getPortDisplayName(quote.fpod, quote.fpodCode) : getPortDisplayName(quote.pod, quote.podCode),
        serviceType: quote.serviceType || 'FCL',
        serviceScope: quote.serviceScope || 'CY-to-CY',
        incoterm: quote.incoterm || 'CIF',
        equipmentType: formatEquipmentSummary(quote),
        equipmentRows: quote.equipmentRows,
        commodity: quote.commodity,
        hsCode: quote.hsCode || '',
        cargoWeightKg: quote.cargoWeightKg || 0,
        volumeCbm: quote.volumeCbm || 0,
        packagesText: quote.packagesText || '',
        isHazardous: quote.isHazardous,
        unNumber: quote.unNumber,
        dgClass: quote.dgClass,
        packingGroup: quote.packingGroup,
        flashPoint: quote.flashPoint,
        properShippingName: quote.properShippingName,
        carrierName: chosenCarrier,
        vesselName: quote.vesselName || '',
        voyageNo: quote.voyageNo || '',
        etd: quote.etd || '',
        eta: quote.eta || '',
        transitDays: quote.transitDays || preferredCarrier?.transitDays || 0,
        freeDaysPod: quote.freeDaysPod ?? 0,
        chargeLines: hydratedLines.map(({ buyRate: _omitBuy, ...customerLine }) => customerLine),
        fxRates: fx,
        currencyTotals: fin.currencyTotals,
        baseFreightUSD: totalUsdDisplay,
        surchargesUSD: 0,
        localChargesINR: quote.originChargesINR ?? 0,
        destinationChargesINR: quote.destinationChargesINR ?? 0,
        totalPriceINR: totalSellINR,
        paymentTerms: quote.paymentTerms || '',
        termsConditions: quote.termsConditions,
        signatoryName: quoteSigner(quote, currentUser).name,
        signatoryRole: quoteSigner(quote, currentUser).designation,
        upiId: (quote.upiId && quote.upiId !== 'mapsfreight@hdfcbank' ? quote.upiId : '') || getPrimaryBankAccount(firmDetails)?.upiId || '',
      },
    });
  };

  // ══════════════════════════════════════════════════════════════════════════
  // STEP 12: SEND VIA WHATSAPP & EMAIL DISPATCH
  // ══════════════════════════════════════════════════════════════════════════
  const openWhatsAppDispatch = (quote: SalesQuotation) => {
    if (isQuoteDiscountBlocked(quote)) {
      showToast('error', 'Approval Required (Quote Discount > 10%)', `Sending ${quote.quoteNumber} is blocked until approved in Approvals.`);
      return;
    }
    setWaModalQuote(quote);
    if (quote.stage === 'Quote Drafted') {
      updateSalesQuotation(quote.id, { stage: 'Sent to Customer' });
    }
  };

  const openEmailDispatch = (quote: SalesQuotation) => {
    if (isQuoteDiscountBlocked(quote)) {
      showToast('error', 'Approval Required (Quote Discount > 10%)', `Emailing ${quote.quoteNumber} is blocked until approved in Approvals.`);
      return;
    }
    const matchedParty = parties.find(
      p => p.id === quote.customerId || p.name.toLowerCase() === quote.customerName.toLowerCase()
    );
    const canonical = getCanonicalQuoteTotals(quote);
    setEmailTo(quote.shipperContact?.email || matchedParty?.email || '');
    setEmailSubject(`Freight Quotation ${quote.quoteNumber} — ${getPortDisplayName(quote.pol)} to ${getPortDisplayName(quote.pod)}`);
    setEmailBody(
      `Dear ${quote.shipperContact?.name || quote.customerName},\n\n` +
      `Please find our commercial offer ${quote.quoteNumber} (${quote.incoterm || 'CIF'} · ${quote.serviceType || 'FCL'}):\n` +
      `• Equipment: ${formatEquipmentSummary(quote)} | Commodity: ${quote.commodity}${quote.hsCode ? ` (HS ${quote.hsCode})` : ''}\n` +
      `${[quote.selectedCarrier, quote.vesselName ? `(${quote.vesselName} ${quote.voyageNo || ''})`.trim() : '', Number(quote.freeDaysPod) > 0 ? `Free Days POD: ${quote.freeDaysPod}` : ''].filter(Boolean).length ? `• Carrier / Schedule: ${[quote.selectedCarrier, quote.vesselName ? `(${quote.vesselName} ${quote.voyageNo || ''})`.trim() : ''].filter(Boolean).join(' ')}${Number(quote.freeDaysPod) > 0 ? ` · Free Days POD: ${quote.freeDaysPod}` : ''}\n` : ''}` +
      `• Total Quote Value (INR Eqv.): ₹${canonical.totalSellINR.toLocaleString('en-IN')} (GST extra as applicable)\n` +
      `• Payment Terms: ${quote.paymentTerms}\n` +
      `• Valid Until: ${formatDateStandard(quote.validTill)}\n\n` +
      `${getPrimaryBankAccount(firmDetails)?.upiId ? `UPI Advance Remittance ID: ${getPrimaryBankAccount(firmDetails)!.upiId}\n\n` : ''}` +
      `Regards,\n${quoteSigner(quote, currentUser).name || firmDetails.legalName}${quoteSigner(quote, currentUser).designation ? `\n${quoteSigner(quote, currentUser).designation}` : ''}\n${firmDetails.legalName}`
    );
    setEmailModalQuote(quote);
  };

  // Fix 10 D11 / R-f: nothing is sent by the app. Open a ready mailto the user sends, and log the draft honestly.
  const logQuoteEmail = (status: 'Draft' | 'Opened') => {
    if (!emailModalQuote) return;
    sendMessage({
      partyName: emailModalQuote.customerName,
      channel: 'Email',
      recipient: `${emailModalQuote.customerName} (${emailTo})`,
      shipmentId: emailModalQuote.quoteNumber,
      direction: 'Outbound',
      status,
      subject: emailSubject,
      body: emailBody,
      templateKey: 'email:quote',
    } as any);
    if (emailModalQuote.stage === 'Quote Drafted') {
      updateSalesQuotation(emailModalQuote.id, { stage: 'Sent to Customer' });
    }
  };
  const handleOpenQuoteEmail = (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailModalQuote) return;
    window.open(mailtoLink({ to: emailTo, subject: emailSubject, body: emailBody }), '_blank');
    logQuoteEmail('Opened');
    showToast('info', 'Mail app opened', `Your email app opened with the ${emailModalQuote.quoteNumber} draft. Attach the PDF and send it yourself.`);
    setEmailModalQuote(null);
  };
  const handleCopyQuoteEmail = async () => {
    if (!(await copyText(`Subject: ${emailSubject}\n\n${emailBody}`))) { showToast('error', 'Not copied', COPY_REFUSED); return; }
    showToast('success', 'Copied', 'Subject and body copied.');
    logQuoteEmail('Draft');
  };

  // ══════════════════════════════════════════════════════════════════════════
  // STEP 13: + CONVERT TO BOOKING (Launches 7-Step CreateShipmentModal pre-filled)
  // ══════════════════════════════════════════════════════════════════════════
  const handleConvertToBooking = (quote: SalesQuotation) => {
    if (isQuoteExpired(quote.validTill, todayIso)) {
      showToast('error', 'Quote Expired', `Quote ${quote.quoteNumber} expired on ${formatDateStandard(quote.validTill)}. Renew validity before converting to a booking.`);
      return;
    }
    openBookingFromQuote(quote);
    showToast('info', 'Booking Wizard Pre-Filled', `Loaded ${quote.quoteNumber} into 7-step Booking Wizard.`);
  };

  // ══════════════════════════════════════════════════════════════════════════
  // SECTIONS 1–4 RFQ INTAKE STATE
  // ══════════════════════════════════════════════════════════════════════════
  const defaultShipper = shipperParties[0];
  const defaultConsignee = consigneeParties[0];

  // Section 1: Identity
  const defaultValidityDays = Math.max(1, Number((firmDetails as any)?.quoteValidityDays) || 14);
  const [issueDate, setIssueDate] = useState<string>(() => getSystemDateISO());
  const [validUntil, setValidUntil] = useState<string>(() =>
    getSystemDateISO(addDays(getSystemDate(), defaultValidityDays))
  );
  const [validUntilEdited, setValidUntilEdited] = useState(false);

  // Section 2: Trade Parties (G6: Create RFQ form opens completely empty — no prefilled mock party/cargo/margin)
  const [shipperSearch, setShipperSearch] = useState('');
  const [selectedShipperId, setSelectedShipperId] = useState<string>('');
  const [customerName, setCustomerName] = useState<string>('');
  const [shipperAddress, setShipperAddress] = useState<string>('');
  const [shipperGstin, setShipperGstin] = useState<string>('');
  const [shipperIec, setShipperIec] = useState<string>('');
  const [contactName, setContactName] = useState<string>('');
  const [contactRole, setContactRole] = useState<string>('');
  const [contactEmail, setContactEmail] = useState<string>('');
  const [contactPhone, setContactPhone] = useState<string>('');

  const [consigneeMode, setConsigneeMode] = useState<'CRM' | 'FREE_TEXT'>('CRM');
  const [selectedConsigneeId, setSelectedConsigneeId] = useState<string>('');
  const [consigneeName, setConsigneeName] = useState<string>('');
  const [consigneeAddress, setConsigneeAddress] = useState<string>('');
  const [consigneeVatEori, setConsigneeVatEori] = useState<string>('');
  const [notifySameAsConsignee, setNotifySameAsConsignee] = useState<boolean>(true);
  const [notifyPartyCustom, setNotifyPartyCustom] = useState<string>('');

  // Section 3: Routing, Service & Incoterm
  const [placeOfReceipt, setPlaceOfReceipt] = useState<string>('');
  const [polCode, setPolCode] = useState<string>('');
  const [podCode, setPodCode] = useState<string>('');
  const [fpodSameAsPod, setFpodSameAsPod] = useState<boolean>(true);
  const [fpodCode, setFpodCode] = useState<string>('');
  const [serviceType, setServiceType] = useState<QuotationServiceType>('FCL');
  const [serviceScope, setServiceScope] = useState<QuotationServiceScope>('Door-to-CY');
  const [rfqIncoterm, setRfqIncoterm] = useState<string>('CIF');

  // Section 4: Equipment & Cargo
  const [equipmentRows, setEquipmentRows] = useState<QuotationEquipmentRow[]>([
    { id: 'eq-1', containerType: "40'HC", qty: 1 },
  ]);
  const [commodity, setCommodity] = useState<string>('');
  const [hsSearch, setHsSearch] = useState<string>('');
  const [hsCode, setHsCode] = useState<string>('');
  const [cargoWeightKg, setCargoWeightKg] = useState<number>(0);
  const [cargoVolumeCbm, setCargoVolumeCbm] = useState<number>(0);
  const [packagesText, setPackagesText] = useState<string>('');
  const [rfqHazardous, setRfqHazardous] = useState<boolean>(false);
  const [rfqDgClass, setRfqDgClass] = useState<string>('');
  const [rfqUnNumber, setRfqUnNumber] = useState<string>('');
  const [rfqPackingGroup, setRfqPackingGroup] = useState<'I' | 'II' | 'III'>('II');
  const [rfqFlashPoint, setRfqFlashPoint] = useState<string>('');
  const [rfqProperShippingName, setRfqProperShippingName] = useState<string>('');
  const [intakeValidationError, setIntakeValidationError] = useState<string | null>(null);

  // Commercial / Rate quick baseline on Intake (empty until user enters rates)
  const [targetRateUSD, setTargetRateUSD] = useState('');
  const [offeredRateUSD, setOfferedRateUSD] = useState('');
  const [marginINR, setMarginINR] = useState('');
  const [originChargesINR, setOriginChargesINR] = useState<number>(0);
  const [destinationChargesINR, setDestinationChargesINR] = useState<number>(0);
  const [paymentTerms, setPaymentTerms] = useState<string>(TERMS_TEMPLATES[0].paymentTerms);
  const [termsConditions, setTermsConditions] = useState<string>(TERMS_TEMPLATES[0].body);
  const [salesPerson, setSalesPerson] = useState<string>('Commercial Desk');
  // Desks come from the company's own branches (demo company keeps its sample desks)
  const deskOptions = quoteDeskOptions(isNewTenantWorkspace(), (firmDetails as any)?.branches, salesQuotations.map(q => q.salesPerson));

  const filteredShipperOptions = useMemo(() => {
    const q = shipperSearch.trim().toLowerCase();
    if (!q) return shipperParties;
    return shipperParties.filter(
      p => p.name.toLowerCase().includes(q) || (p.city || '').toLowerCase().includes(q) || (p.gstin || '').toLowerCase().includes(q)
    );
  }, [shipperParties, shipperSearch]);

  // Fix 9 C2: the search box reads the full HS 2022 list (loaded on first use).
  const [hsListTick, setHsListTick] = useState(0);
  useEffect(() => onHsLoaded(() => setHsListTick(t => t + 1)), []);
  const filteredHsCodes = useMemo(() => {
    const q = hsSearch.trim();
    if (!q) return [];
    return searchHs(q, getLoadedHs(), [], 8);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hsSearch, hsListTick]);

  const handleSelectShipperParty = (party: Party) => {
    setSelectedShipperId(party.id);
    setCustomerName(party.name);
    setShipperAddress(party.address || '');
    setShipperGstin(party.gstin || '');
    setShipperIec(party.iec || '');
    setContactName(party.primaryContactName || '');
    setContactEmail(party.email || '');
    setContactPhone(party.phone || '');
  };

  /** Fix 13 E4: "Quote this" fills the existing form; the rate's lines are used when the quote is created. */
  const handleQuoteRate = (q: RateQuote) => {
    const customer = parties.find(p => p.id === q.customerId);
    if (customer) handleSelectShipperParty(customer);
    setPolCode(q.draft.polCode);
    setPodCode(q.draft.podCode);
    setEquipmentRows([{ id: 'eq-1', containerType: q.draft.equipment as any, qty: q.draft.count }]);
    setOfferedRateUSD(q.draft.offeredUsd > 0 ? String(q.draft.offeredUsd) : '');
    setMarginINR('');
    setIssueDate(getSystemDateISO());
    setValidUntil(q.draft.validUntil);
    setValidUntilEdited(true);
    setRateQuote(q);
    setViewParam(undefined);
    setActiveTab('intake');
    showToast('success', `${q.draft.carrier} rate put in the quote`, `${q.draft.marginNote || 'Freight, ports, container and validity are filled.'} ${customer ? 'Add the cargo' : 'Choose the customer, add the cargo'} and create the quote.`);
  };
  const rateInUse = rateQuote && rateQuote.fits({ polCode, podCode, equipmentRows }) ? rateQuote : null;

  const handleSelectConsigneeParty = (party: Party) => {
    setSelectedConsigneeId(party.id);
    setConsigneeName(party.name);
    setConsigneeAddress(party.address || '');
    setConsigneeVatEori(party.vatTaxId || '');
  };

  // Fix 15b E2: the customer's usual details fill only EMPTY fields; "Undo" puts back what the person has not changed
  const [partyFill, setPartyFill] = useState<{ text: string; undo: () => void } | null>(null);
  const fillFromParty = (party: Party) => {
    const d = defaultsFor(party.id, { shipments: shipments as any[], parties: parties as any[] });
    if (!d) return;
    const v = (k: keyof typeof d.values) => d.values[k]?.value || '';
    const undos: Array<() => void> = [];
    const counter = parties.find(p => p.id === v('counterPartyId') && !p.deleted_at && p.type === 'Consignee');
    if (counter && consigneeMode === 'CRM' && !selectedConsigneeId && !consigneeName.trim()) {
      handleSelectConsigneeParty(counter);
      undos.push(() => { setSelectedConsigneeId(prev => (prev === counter.id ? '' : prev)); setConsigneeName(prev => (prev === counter.name ? '' : prev)); setConsigneeAddress(prev => (prev === (counter.address || '') ? '' : prev)); setConsigneeVatEori(prev => (prev === (counter.vatTaxId || '') ? '' : prev)); });
    }
    const f = fillEmpty({ polCode, podCode, commodity, hsCode }, { polCode: v('polCode'), podCode: v('podCode'), commodity: v('commodity'), hsCode: v('hsCode') });
    const setters: Record<string, React.Dispatch<React.SetStateAction<string>>> = { polCode: setPolCode, podCode: setPodCode, commodity: setCommodity, hsCode: setHsCode };
    for (const [k, val] of Object.entries(f.patch) as Array<[string, string]>) {
      const set = setters[k]; const before = (f.before as Record<string, string>)[k] ?? '';
      set(val); undos.push(() => set(prev => (prev === val ? before : prev)));
    }
    const box = v('equipmentType');
    if (box && equipmentRows.length === 1 && equipmentRows[0].id === 'eq-1' && equipmentRows[0].qty === 1 && equipmentRows[0].containerType !== box) {
      const old = equipmentRows[0].containerType;
      setEquipmentRows(prev => prev.map(r => (r.id === 'eq-1' ? { ...r, containerType: box as any } : r)));
      undos.push(() => setEquipmentRows(prev => prev.map(r => (r.id === 'eq-1' && r.containerType === box ? { ...r, containerType: old } : r))));
    }
    if (!undos.length) return;
    setPartyFill({ text: filledNote(d.partyName), undo: () => { undos.forEach(u => u()); setPartyFill(null); } });
  };

  const handleIssueDateChange = (nextDate: string) => {
    setIssueDate(nextDate);
    if (!validUntilEdited && nextDate) {
      const parsed = parseStandardDate(nextDate);
      if (!Number.isNaN(parsed.getTime())) {
        setValidUntil(getSystemDateISO(addDays(parsed, defaultValidityDays)));
      }
    }
  };

  const handleCommodityChange = (val: string) => {
    setCommodity(val);
    // R7: nothing is preselected. The HS box is typed by the user; the suggestions list helps them search.
    setHsSearch(val.trim().length >= 3 ? val.trim() : '');
  };

  const resolvePortLabel = (code: string) => {
    const p = findPort(code, getAllPorts(customPorts));
    return p ? portLabel(p) : code;
  };

  // Filtered pipeline cards
  const filteredQuotes = salesQuotations.filter(q => {
    const matchSales = filterSalesPerson === 'ALL' || q.salesPerson === filterSalesPerson;
    const matchQuery =
      q.customerName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      q.quoteNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
      q.pod.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (q.hsCode || '').includes(searchQuery);
    return matchSales && matchQuery;
  });

  // Pipeline Analytics
  const totalQuotes = salesQuotations.length;
  const wonQuotes = salesQuotations.filter(q => q.stage === 'Won').length;
  const lostQuotes = salesQuotations.filter(q => q.stage === 'Lost').length;
  const corridors = corridorStats(salesQuotations);
  const salesStats = salespersonStats(salesQuotations);
  const lostReasons = lostReasonBreakdown(salesQuotations);
  const quoteToCloseDays = avgQuoteToCloseDays(salesQuotations, shipments as any[]);
  const carrierStats = carrierMarginStats(salesQuotations);
  const mixStats = containerMixStats(salesQuotations);
  // Win rate, quote-to-close and top desk need a meaningful sample: they are hidden below 5 quotes
  const kpiReady = totalQuotes >= 5;
  const winRate = totalQuotes > 0 ? Math.round((wonQuotes / (wonQuotes + lostQuotes || 1)) * 100) : 0;
  // Fix 9 E15: the KPI card counts only the quotes decided in the last 30 days
  const win30 = winRateLast30Days(salesQuotations, getToday());
  const companyUsd = resolveCompanyUsdRate(invoices as any[], exchangeRates);
  const totalPipelineValueUSD = salesQuotations
    .filter(q => q.stage !== 'Lost' && q.stage !== 'Expired')
    .reduce((acc, q) => acc + q.offeredRateUSD * q.containerCount, 0);
  // L2: the KPI cards show rupees like the quote cards do (total sell in INR); the USD freight stays as a note.
  const totalPipelineValueINR = salesQuotations
    .filter(q => q.stage !== 'Lost' && q.stage !== 'Expired')
    .reduce((acc, q) => acc + (getCanonicalQuoteTotals(q).totalSellINR || 0), 0);

  const handleCreateRfq = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName.trim() || !polCode.trim() || !podCode.trim() || !commodity.trim()) {
      const err = 'Shipper Name, POL, POD, and Commodity are required to create an RFQ.';
      setIntakeValidationError(err);
      showToast('error', 'Missing Required Fields', err);
      return;
    }
    if (!Number(offeredRateUSD) || Number(offeredRateUSD) <= 0) {
      const err = 'Offered Freight (USD) must be greater than 0.';
      setIntakeValidationError(err);
      showToast('error', 'Invalid Offered Rate', err);
      return;
    }
    if (!issueDate || !validUntil || daysBetween(issueDate, validUntil) < 0) {
      const err = `Valid Until (${validUntil || 'blank'}) must be on or after the Quote Issue Date (${issueDate}).`;
      setIntakeValidationError(err);
      showToast('error', 'Invalid Quote Validity Date', err);
      return;
    }
    if (hsCode && hsCode.replace(/\D/g, '').length !== 8) {
      const err = 'HS code must be exactly 8 digits (ITC-HS), or leave it blank.';
      setIntakeValidationError(err);
      showToast('error', 'Invalid HS Code', err);
      return;
    }
    const cbmErr = validateCbmAgainstContainers(equipmentRows, Number(cargoVolumeCbm));
    if (cbmErr) {
      setIntakeValidationError(cbmErr);
      showToast('error', 'Cargo Volume Required', cbmErr);
      return;
    }
    setIntakeValidationError(null);

    const totalContainers = Math.max(
      1,
      equipmentRows.reduce((sum, r) => sum + (Number(r.qty) || 0), 0)
    );
    const primaryEq = equipmentRows[0]?.containerType || "40'HC";
    // A4: a new company is asked for its prefix first.
    if (!(await ensureNumberingPrefix())) return;
    // Fix 11 B6: the quote number comes from the server, only after every check above passed
    const quoteNo = await requestDocNumber('QUOTE', getSystemDateISO());
    if (!quoteNo.ok) {
      showToast('error', 'Quote not saved', quoteNo.offline ? "Couldn't get a quote number from the server. Nothing was saved; try again when you're online." : quoteNo.error);
      return;
    }
    const allocatedQuoteNumber = quoteNo.number;
    const polDisplay = resolvePortLabel(polCode);
    const podDisplay = resolvePortLabel(podCode);
    const effectiveFpodCode = fpodSameAsPod ? podCode : fpodCode;
    const fpodDisplay = resolvePortLabel(effectiveFpodCode);
    const offeredNum = Number(offeredRateUSD) || 0;

    // B5: a new quote starts with ONLY the lines the user typed. The ocean-freight line appears only when an offered
    // rate was entered, the origin-charges line only when origin charges were entered; there is no automatic Rs 4,500
    // documentation fee and no invented charge.
    // Fix 13 E4: with a rate from the Rates tab, its own lines (buy and sell) take the place of the one typed freight line.
    const initialLines: QuotationChargeLine[] = [
      ...(rateInUse ? rateInUse.lines(totalContainers) : offeredNum > 0 ? [{
        id: `ql-${Date.now()}-1`,
        code: 'OFT',
        description: `Ocean Freight (${polCode} → ${podCode})`,
        basis: 'Per Container' as const,
        qty: totalContainers,
        currency: 'USD' as const,
        buyRate: 0, // Fix 9 E15: the buy rate is typed (starts empty)
        rate: offeredNum,
        amount: totalContainers * offeredNum,
        paymentTerm: 'Prepaid' as const,
      }] : []),
      ...(Number(originChargesINR) > 0 ? [{
        id: `ql-${Date.now()}-2`,
        code: 'THC-O',
        description: 'Origin Terminal Handling (Indian Port)',
        basis: 'Per Container' as const,
        qty: totalContainers,
        currency: 'INR' as const,
        buyRate: 0,
        rate: Math.round(originChargesINR / totalContainers),
        amount: originChargesINR,
        paymentTerm: 'Prepaid' as const,
      }] : []),
    ];
    // A5/D1: price the preview with the company USD rate (table/invoice); 0 when none so USD lines read "set FX rate".
    const quoteFxRates = (companyUsd.source === 'table' || companyUsd.source === 'invoice') && companyUsd.rate > 1
      ? { ...UNSET_FX_RATES, USD: companyUsd.rate }
      : { ...UNSET_FX_RATES, USD: 0 };
    for (const c of FX_CURRENCIES.filter(x => x !== 'USD')) if (initialLines.some(l => l.currency === c)) quoteFxRates[c] = companyRateFor(c, invoices as any[], exchangeRates).rate;
    const fin = computeChargeFinancials(initialLines, quoteFxRates);

    const newQ: SalesQuotation = {
      id: newRecordId('quote'),
      quoteNumber: allocatedQuoteNumber,
      issueDate: formatDateStandard(issueDate),
      customerId: selectedShipperId || `p-${Date.now()}`,
      customerName,
      shipperAddress,
      shipperGstin,
      shipperIec,
      shipperContact: {
        name: contactName,
        role: contactRole,
        email: contactEmail,
        phone: contactPhone,
      },
      consigneeId: consigneeMode === 'CRM' ? selectedConsigneeId : undefined,
      // B5: no invented "TO ORDER" default — the consignee is blank until the user types one.
      consigneeName: consigneeName || '',
      consigneeAddress,
      consigneeVatEori,
      notifyParty: notifySameAsConsignee ? 'Same as Consignee' : notifyPartyCustom || 'Same as Consignee',
      placeOfReceipt,
      pol: polDisplay,
      polCode,
      pod: podDisplay,
      podCode,
      fpod: fpodDisplay,
      fpodCode: effectiveFpodCode,
      serviceType,
      serviceScope,
      containerType: primaryEq,
      containerCount: totalContainers,
      equipmentRows,
      commodity,
      hsCode,
      packagesText,
      targetRateUSD: targetRateUSD ? Number(targetRateUSD) : undefined,
      offeredRateUSD: offeredNum,
      marginINR: Number(marginINR) || fin.marginINR,
      validTill: formatDateStandard(validUntil),
      // B5: no invented "required by today + 10 days" — left blank (the form has no such field to type one).
      requiredByDate: '',
      salesPerson,
      stage: 'RFQ Received',
      ageDays: 0,
      createdAt: formatDateStandard(issueDate),
      paymentTerms,
      termsTemplate: TERMS_TEMPLATES[0].label,
      signatoryName: quoteSigner(null, currentUser).name,
      signatoryRole: quoteSigner(null, currentUser).designation,
      upiId: getPrimaryBankAccount(firmDetails)?.upiId || '',
      incoterm: rfqIncoterm,
      cargoWeightKg,
      volumeCbm: cargoVolumeCbm,
      isHazardous: rfqHazardous,
      dgClass: rfqHazardous ? rfqDgClass : undefined,
      unNumber: rfqHazardous ? rfqUnNumber : undefined,
      packingGroup: rfqHazardous ? rfqPackingGroup : undefined,
      flashPoint: rfqHazardous ? rfqFlashPoint : undefined,
      properShippingName: rfqHazardous ? rfqProperShippingName : undefined,
      originChargesINR,
      destinationChargesINR,
      termsConditions,
      // Fix 10 A5/D1: the company's own USD rate (Exchange Rates table, else latest invoice); 0 when none is set
      // so the quote shows "set FX rate" instead of a silent 84.25 default.
      fxRates: quoteFxRates,
      chargeLines: initialLines,
      // P2: a new company's quote starts with NO carrier, free days or carrier rows: they are typed on the rate builder
      selectedCarrier: rateInUse ? rateInUse.draft.carrier : isNewTenantWorkspace() ? '' : 'Maersk',
      ...(rateInUse?.draft.transitDays ? { transitDays: rateInUse.draft.transitDays } : {}),
      freeDaysPod: rateInUse ? rateInUse.draft.freeDaysPod ?? 0 : 0,
      carrierOptions: rateInUse || isNewTenantWorkspace() ? [] : [
        { carrier: 'Maersk', transitDays: 21, baseFreightUSD: Math.round(offeredNum * 0.82), surchargesUSD: Math.round(offeredNum * 0.08), totalUSD: Math.round(offeredNum * 0.9), validTill: validUntil, frequency: 'Weekly (ME2)' },
        { carrier: 'MSC', transitDays: 23, baseFreightUSD: Math.round(offeredNum * 0.8), surchargesUSD: Math.round(offeredNum * 0.07), totalUSD: Math.round(offeredNum * 0.87), validTill: validUntil, frequency: '2 sailings/week' },
        { carrier: 'CMA CGM', transitDays: 24, baseFreightUSD: Math.round(offeredNum * 0.84), surchargesUSD: Math.round(offeredNum * 0.09), totalUSD: Math.round(offeredNum * 0.93), validTill: validUntil, frequency: 'Weekly (EPIC)' },
      ],
    };

    addSalesQuotation(newQ);
    setRateQuote(null);
    if (isQuoteDiscountBlocked(newQ)) {
      showToast('warning', 'Approval Requested (Discount > 10%)', `${newQ.quoteNumber} logged in Approvals Queue — sending blocked until approved.`);
    }

    // Section 4: Auto-create DG shipment stub when Hazardous cargo is flagged
    if (rfqHazardous) {
      // Fix 9 (A3): only what was typed is copied; every other DG field stays blank until the DG desk fills it
      const stub = dgStubFromQuote({
        id: newRecordId('dg-q'),
        quoteNumber: allocatedQuoteNumber,
        unNumber: rfqUnNumber,
        dgClass: rfqDgClass,
        packingGroup: rfqPackingGroup,
        flashPoint: rfqFlashPoint,
        properShippingName: rfqProperShippingName,
        grossWeightKg: cargoWeightKg,
        packagesText,
        firmPhone: firmDetails?.phone,
      });
      addDgShipment(stub);
      showToast('warning', 'Needs DG details', dgStubToastText(stub));
    }

    setSelectedQuote(newQ);
    setViewParam(newQ.id);
    setActiveTab('funnel');
  };

  const isQuoteDiscountBlocked = (quote: SalesQuotation): boolean => {
    const isApproved = approvalRequests.some(
      r => r.entityType === 'QUOTE_DISCOUNT' && (r.entityId === quote.id || r.entityId === quote.quoteNumber) && r.status === 'Approved'
    );
    if (isApproved) return false;
    const canon = getCanonicalQuoteTotals(quote);
    const target = Number(quote.targetRateUSD || 0);
    const offered = Number(quote.offeredRateUSD || 0);
    const discountPct = target > 0 && offered < target ? ((target - offered) / target) * 100 : 0;
    if (discountPct <= 10 && canon.marginINR >= 0) return false;
    const alreadyPending = approvalRequests.some(
      r => r.entityType === 'QUOTE_DISCOUNT' && (r.entityId === quote.id || r.entityId === quote.quoteNumber) && r.status === 'Pending'
    );
    if (!alreadyPending) {
      createApprovalRequest({
        ruleId: 'rule-01',
        ruleTitle: 'Quote Discount > 10% (or Sub-Cost Rate)',
        entityType: 'QUOTE_DISCOUNT',
        entityId: quote.quoteNumber,
        entityReference: `Quote ${quote.quoteNumber} (${quote.customerName})`,
        requestedBy: `${currentUser.name} (${currentUser.role})`,
        requiredRole: 'finance',
        amountOrPercent: Math.round(discountPct * 10) / 10,
        reason: `Offered $${offered} vs Target $${target} (${discountPct.toFixed(1)}% discount). Sending blocked pending approval.`,
      });
    }
    return true;
  };

  const handleMoveStage = (id: string, newStage: SalesQuotation['stage']) => {
    const q = salesQuotations.find(item => item.id === id);
    if (q && (newStage === 'Sent to Customer' || newStage === 'Won') && isQuoteDiscountBlocked(q)) {
      showToast('error', 'Approval Required (Quote Discount > 10%)', `Sending ${q.quoteNumber} is blocked until Finance/Super Admin approves in Approvals.`);
      return;
    }
    updateSalesQuotation(id, { stage: newStage });
    showToast('info', 'Stage Updated', `Moved to ${newStage}`);
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-gradient-to-r from-[#0F1D33] to-[#13233E] border border-[#26395A] rounded-2xl p-4 sm:p-5 shadow-lg shadow-black/20">
        <div className="flex items-center gap-3 min-w-0">
          <span className="p-2.5 rounded-xl bg-[#E88B2A]/20 border border-[#E88B2A]/30 text-[#E88B2A] shrink-0">
            <TrendingUp className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-display font-black text-[#F4EFE6] tracking-tight truncate">
              Quotation Pipeline &amp; Commercial Rate Builder
            </h1>
            <p className="text-[11px] sm:text-xs text-[#A8A299] truncate">
              Every quote from first enquiry to won. A won quote becomes a booking in one click.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:flex items-center gap-1 p-1 bg-[#16263F] border border-[#26395A] rounded-xl w-full md:w-auto shrink-0">
          <button
            onClick={() => { setSelectedQuote(null); setViewParam(undefined); setActiveTab('funnel'); }}
            className={`px-2.5 sm:px-3.5 py-2 text-[11px] sm:text-xs font-bold rounded-lg transition-all whitespace-nowrap text-center ${
              activeTab === 'funnel' && !detailQuote ? 'bg-[#E88B2A] text-[#0A1628] shadow-sm' : 'text-[#A8A299] hover:text-[#F4EFE6]'
            }`}
          >
            Kanban Funnel
          </button>
          <button
            onClick={() => { setSelectedQuote(null); setViewParam(undefined); setActiveTab('analytics'); }}
            className={`px-2.5 sm:px-3.5 py-2 text-[11px] sm:text-xs font-bold rounded-lg transition-all whitespace-nowrap text-center ${
              activeTab === 'analytics' && !detailQuote ? 'bg-[#E88B2A] text-[#0A1628] shadow-sm' : 'text-[#A8A299] hover:text-[#F4EFE6]'
            }`}
          >
            Analytics
          </button>
          <button
            data-tab-rates
            onClick={() => { setSelectedQuote(null); setViewParam(undefined); setActiveTab('rates'); }}
            className={`px-2.5 sm:px-3.5 py-2 text-[11px] sm:text-xs font-bold rounded-lg transition-all whitespace-nowrap text-center ${
              activeTab === 'rates' && !detailQuote ? 'bg-[#E88B2A] text-[#0A1628] shadow-sm' : 'text-[#A8A299] hover:text-[#F4EFE6]'
            }`}
          >
            Rates
          </button>
          <button
            onClick={() => { setSelectedQuote(null); setViewParam(undefined); setActiveTab('intake'); }}
            className={`px-2.5 sm:px-3.5 py-2 text-[11px] sm:text-xs font-bold rounded-lg transition-all whitespace-nowrap text-center ${
              activeTab === 'intake' ? 'bg-[#E88B2A] text-[#0A1628] shadow-sm' : 'text-[#A8A299] hover:text-[#F4EFE6]'
            }`}
          >
            + Create RFQ
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className={`${activeTab === 'rates' && !detailQuote ? 'hidden sm:grid' : 'grid'} grid-cols-2 ${canViewMargin ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-3 sm:gap-4`}>
        {canViewMargin && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Active Pipeline</span>
            <span className="p-1.5 rounded-lg bg-sky-950/60 text-sky-400">
              <DollarSign className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-[#F4EFE6] font-mono">
            ₹{Math.round(totalPipelineValueINR).toLocaleString('en-IN')}
          </span>
          <span className="text-[11px] text-[#A8A299] block mt-1">Total active deal volume · USD {totalPipelineValueUSD.toLocaleString('en-US')} freight</span>
        </div>
        )}

        {kpiReady ? (
        <>
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Win Rate (30 Days)</span>
            <span className="p-1.5 rounded-lg bg-emerald-950/60 text-emerald-400">
              <TrendingUp className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-emerald-400 font-mono" data-win-rate-30>{win30.pct === null ? '—' : `${win30.pct}%`}</span>
          <span className="text-[11px] text-emerald-300/80 block mt-1">{win30.won} Won / {win30.lost} Lost in the last 30 days</span>
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Avg Quote-to-Close</span>
            <span className="p-1.5 rounded-lg bg-amber-950/60 text-amber-400">
              <Clock className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-[#F4EFE6] font-mono">{quoteToCloseDays === null ? '—' : `${quoteToCloseDays} Days`}</span>
          <span className="text-[11px] text-[#A8A299] block mt-1">{quoteToCloseDays === null ? 'No won quotes yet' : `Average over ${wonQuotes} won ${wonQuotes === 1 ? 'quote' : 'quotes'}`}</span>
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Top Trade Desk</span>
            <span className="p-1.5 rounded-lg bg-purple-950/60 text-purple-400">
              <User className="w-4 h-4" />
            </span>
          </div>
          <span className="text-base font-bold text-[#F4EFE6] truncate block">{salesStats[0]?.name || 'No data yet'}</span>
          <span className="text-[11px] text-purple-300/80 block mt-1">
            {totalQuotes} active RFQ / quote threads
          </span>
        </div>
        </>
        ) : (
        <div className="col-span-2 bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5 flex items-center" data-kpi-hidden>
          <span className="text-[11px] text-[#A8A299]">Win rate, quote-to-close time and top desk show once you have 5 quotes ({totalQuotes} so far).</span>
        </div>
        )}
      </div>

      {/* ══════════════════════════════════════════════════════════════════════
          QUOTE DETAIL VIEW & COMMERCIAL RATE BUILDER
         ══════════════════════════════════════════════════════════════════════ */}
      {detailQuote ? (() => {
        const pastShipperQuotes = salesQuotations
          .filter(q => q.id !== detailQuote.id && q.customerName.toLowerCase() === detailQuote.customerName.toLowerCase())
          .slice(0, 5);
        const linkedParty = parties.find(
          p => p.id === detailQuote.customerId || p.name.toLowerCase() === detailQuote.customerName.toLowerCase()
        );
        const expired = isQuoteExpired(detailQuote.validTill, todayIso);
        const displayStage = expired && detailQuote.stage !== 'Won' && detailQuote.stage !== 'Lost' ? 'Expired' : detailQuote.stage;

        return (
          <div className="space-y-4">
            {/* Quote Header + Actions */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-[#0F1D33] border border-[#26395A] rounded-2xl p-4">
              <div>
                <button
                  type="button"
                  onClick={() => { setSelectedQuote(null); setViewParam(undefined); }}
                  className="flex items-center gap-1.5 text-xs text-[#A8A299] hover:text-[#F4EFE6] mb-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Back to Quotation Pipeline
                </button>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl font-black font-mono text-[#E88B2A]">{detailQuote.quoteNumber}</h2>
                  <span className={`px-2 py-0.5 rounded border text-xs font-bold ${
                    expired ? 'bg-rose-950 border-rose-700 text-rose-300' : 'bg-[#16263F] border-[#26395A] text-[#F4EFE6]'
                  }`}>
                    {displayStage}
                  </span>
                  {detailQuote.incoterm && (
                    <span className="px-2 py-0.5 rounded bg-sky-950 text-sky-300 border border-sky-800 text-[10px] font-mono font-bold">
                      {detailQuote.incoterm} · {detailQuote.serviceType || 'FCL'} ({detailQuote.serviceScope || 'CY-to-CY'})
                    </span>
                  )}
                  {detailQuote.isHazardous && (
                    <span className="px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-800 text-[10px] font-bold flex items-center gap-1">
                      <ShieldAlert className="w-3 h-3" /> IMDG {detailQuote.unNumber || detailQuote.dgClass}
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#A8A299] mt-0.5">
                  {detailQuote.customerName} &bull; {getPortDisplayName(detailQuote.pol, detailQuote.polCode)} &rarr; {getPortDisplayName(detailQuote.pod, detailQuote.podCode)}
                  {detailQuote.fpod && detailQuote.fpod !== detailQuote.pod ? ` (FPOD: ${getPortDisplayName(detailQuote.fpod, detailQuote.fpodCode)})` : ''}
                </p>
              </div>

              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
                {linkedParty && (
                  <button
                    type="button"
                    onClick={() => { setViewParam(linkedParty.id); setActiveView('crm'); }}
                    className="justify-center px-3 py-2 rounded-xl bg-[#16263F] hover:bg-[#1E3860] border border-[#26395A] text-xs font-semibold text-sky-300 flex items-center gap-1.5 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" /> <span>Open in CRM</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowRateBuilder(prev => !prev)}
                  className={`justify-center px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                    showRateBuilder
                      ? 'bg-[#E88B2A]/20 border-[#E88B2A] text-[#E88B2A]'
                      : 'bg-[#16263F] border-[#26395A] text-[#F4EFE6]'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" /> <span>{showRateBuilder ? 'Hide Rate Builder' : 'Open Rate Builder'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => openWhatsAppDispatch(detailQuote)}
                  className="justify-center px-3 py-2 rounded-xl bg-emerald-950/70 hover:bg-emerald-900 border border-emerald-700 text-emerald-300 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                >
                  <MessageSquare className="w-3.5 h-3.5 shrink-0" /> <span>WhatsApp</span>
                </button>
                <button
                  type="button"
                  onClick={() => openEmailDispatch(detailQuote)}
                  className="justify-center px-3 py-2 rounded-xl bg-sky-950/70 hover:bg-sky-900 border border-sky-700 text-sky-300 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                >
                  <Mail className="w-3.5 h-3.5 shrink-0" /> <span>Email PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenQuotePdf(detailQuote)}
                  className="col-span-2 sm:col-span-1 justify-center px-3.5 py-2 rounded-xl bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs flex items-center gap-1.5 shadow-md shadow-[#E88B2A]/20 transition-all"
                >
                  <Printer className="w-3.5 h-3.5 shrink-0" /> <span>Generate Quote PDF</span>
                </button>
                {detailQuote.stage !== 'Lost' && (
                  <button
                    type="button"
                    data-quote-ask-hq
                    onClick={() => askHq(detailQuote)}
                    title={quoteBelow.length ? `Below ${quoteBelow[0].from}: ${quoteBelow.map(b => `${b.code} ${b.currency} ${b.quoted} vs ${b.reference}`).join(', ')}` : undefined}
                    className={`col-span-2 sm:col-span-1 justify-center px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors ${quoteBelow.length && !quoteRateRequest ? 'bg-amber-950/60 border-amber-600 text-amber-200' : 'bg-[#16263F] border-[#26395A] text-[#F4EFE6]'}`}
                  >
                    {quoteRateRequest && quoteRateRequest.status !== 'Rejected'
                      ? <span>Rate request {rrLabel(quoteRateRequest)}: {rateRequestView(quoteRateRequest, getSystemDateISO()).tab}</span>
                      : <span>{quoteBelow.length ? `Below tariff (${quoteBelow.length}) — Ask HQ for this rate` : 'Ask HQ for this rate'}</span>}
                  </button>
                )}
                {detailQuote.stage === 'Won' && !quoteHasBooking(detailQuote, shipments) && (
                  <button
                    type="button"
                    disabled={expired}
                    onClick={() => handleConvertToBooking(detailQuote)}
                    className="col-span-2 sm:col-span-1 justify-center px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-40 text-slate-950 font-bold text-xs flex items-center gap-1.5 shadow-md shadow-emerald-500/20 transition-all"
                  >
                    <Ship className="w-3.5 h-3.5 shrink-0" /> <span>+ Convert to Booking</span>
                  </button>
                )}
              </div>
            </div>

            {/* Stage Controls Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0F1D33] border border-[#26395A] rounded-xl px-4 py-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-[#A8A299]">
                <span>Issue: <strong className="font-mono text-[#F4EFE6]">{detailQuote.issueDate || detailQuote.createdAt || todayIso}</strong></span>
                <span>&bull;</span>
                <span>Valid Until: <strong className={`font-mono ${expired ? 'text-rose-400' : 'text-emerald-400'}`}>{formatDateStandard(detailQuote.validTill)}</strong></span>
                {editingValidityDays !== null ? (
                  <span className="inline-flex items-center gap-1.5 ml-1">
                    <input
                      type="number"
                      min={1}
                      max={180}
                      value={editingValidityDays}
                      onChange={e => {
                        setEditingValidityDays(Number(e.target.value));
                        setValidityEditError(null);
                      }}
                      className="w-14 bg-[#16263F] border border-[#26395A] rounded px-1.5 py-0.5 text-[11px] font-mono text-[#F4EFE6]"
                      title="Validity days from Issue Date"
                    />
                    <span className="text-[10px]">days</span>
                    <button
                      type="button"
                      onClick={() => {
                        const baseStr = detailQuote.issueDate || detailQuote.createdAt || todayIso;
                        const baseDate = parseStandardDate(baseStr);
                        const days = Math.round(editingValidityDays || 0);
                        if (isNaN(days) || days < 0) {
                          setValidityEditError('Validity days cannot be negative (Valid Until cannot precede Issue Date).');
                          return;
                        }
                        const computedValidTill = formatDateStandard(addDays(baseDate, days));
                        if (daysBetween(baseDate, parseStandardDate(computedValidTill)) < 0) {
                          setValidityEditError('Valid Until cannot be earlier than Issue Date.');
                          return;
                        }
                        updateSalesQuotation(detailQuote.id, { issueDate: formatDateStandard(baseDate), validTill: computedValidTill });
                        setEditingValidityDays(null);
                        setValidityEditError(null);
                        showToast('success', 'Quote Validity Saved', `Valid Until updated to ${computedValidTill} (${days}d from issue date).`);
                      }}
                      className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => { setEditingValidityDays(null); setValidityEditError(null); }}
                      className="px-1.5 py-0.5 rounded bg-[#16263F] text-[#A8A299] text-[10px]"
                    >
                      Cancel
                    </button>
                    {validityEditError && (
                      <span className="text-[10px] text-rose-400 font-semibold">{validityEditError}</span>
                    )}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      const base = parseStandardDate(detailQuote.issueDate || detailQuote.createdAt || todayIso);
                      const vt = parseStandardDate(detailQuote.validTill);
                      const curDays = !isNaN(vt.getTime()) ? Math.max(1, daysBetween(base, vt)) : 15;
                      setEditingValidityDays(curDays);
                      setValidityEditError(null);
                    }}
                    className="px-2 py-0.5 rounded bg-[#16263F] hover:bg-[#1E3558] border border-[#26395A] text-[10px] text-sky-400 font-semibold"
                  >
                    Edit Validity
                  </button>
                )}
                {detailQuote.bookingCreatedId && (
                  <>
                    <span>&bull;</span>
                    <span className="text-emerald-400 font-mono font-bold">Booked: {detailQuote.bookingCreatedId}</span>
                  </>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(['Quote Drafted', 'Sent to Customer', 'Negotiating', 'Won', 'Lost'] as SalesQuotation['stage'][]).map(st => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => handleMoveStage(detailQuote.id, st)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold border transition-colors ${
                      detailQuote.stage === st
                        ? 'bg-[#E88B2A] text-[#0A1628] border-[#E88B2A]'
                        : 'bg-[#16263F] text-[#A8A299] border-[#26395A] hover:text-[#F4EFE6]'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            {/* Sections 2, 3, 4 Structured Snapshot + Past Quotes */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="lg:col-span-2 space-y-4">
                <div className="bg-gradient-to-br from-[#0F1D33] to-[#0C182B] border border-[#26395A] rounded-2xl p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5 text-xs shadow-lg shadow-black/20">
                  <div>
                    <span className="text-[#A8A299] block text-[10px] uppercase">Equipment</span>
                    <strong className="font-mono text-[#F4EFE6]">{formatEquipmentSummary(detailQuote)}</strong>
                  </div>
                  <div>
                    <span className="text-[#A8A299] block text-[10px] uppercase">Total Quote Value</span>
                    {(() => {
                      const canon = getCanonicalQuoteTotals(detailQuote);
                      return (
                        <>
                          <strong className="font-mono text-emerald-400 block">
                            ₹{canon.totalSellINR.toLocaleString('en-IN')}
                          </strong>
                          <span className="font-mono text-[10px] text-[#A8A299]">
                            ${canon.totalUsdDisplay.toLocaleString()} freight (${canon.perContainerUsd.toLocaleString()}/unit)
                          </span>
                        </>
                      );
                    })()}
                  </div>
                  {canViewMargin && (
                    <div>
                      <span className="text-[#A8A299] block text-[10px] uppercase">Est. Gross Margin</span>
                      {(() => {
                        const canon = getCanonicalQuoteTotals(detailQuote);
                        // B5: with no buy rate typed the margin is unknown, not 100%.
                        if (canon.buyMissing) {
                          return <strong className="font-mono text-amber-400">Buy rate missing</strong>;
                        }
                        return (
                          <strong className="font-mono text-[#E88B2A]">
                            ₹{canon.marginINR.toLocaleString('en-IN')} ({canon.marginPct}%)
                          </strong>
                        );
                      })()}
                    </div>
                  )}
                  <div>
                    <span className="text-[#A8A299] block text-[10px] uppercase">Commodity / HS Code</span>
                    <strong className="text-[#F4EFE6] block">{detailQuote.commodity}</strong>
                    {detailQuote.hsCode && <span className="font-mono text-[10px] text-sky-400">HS {detailQuote.hsCode}</span>}
                  </div>
                  <div>
                    <span className="text-[#A8A299] block text-[10px] uppercase">Gross Wt &amp; Volume</span>
                    <strong className="font-mono text-[#F4EFE6]">
                      {detailQuote.cargoWeightKg ? `${detailQuote.cargoWeightKg.toLocaleString('en-IN')} KG` : '— KG'} · {detailQuote.volumeCbm ? `${detailQuote.volumeCbm} CBM` : '— CBM'}
                    </strong>
                    {detailQuote.packagesText && <span className="block text-[10px] text-[#A8A299]">{detailQuote.packagesText}</span>}
                  </div>
                  <div>
                    <span className="text-[#A8A299] block text-[10px] uppercase">Shipper Contact</span>
                    <strong className="text-[#F4EFE6] block">{detailQuote.shipperContact?.name || linkedParty?.primaryContactName || 'Export Desk'}</strong>
                    <span className="text-[10px] text-[#A8A299]">{detailQuote.shipperContact?.email || linkedParty?.email || '—'}</span>
                  </div>
                  <div>
                    <span className="text-[#A8A299] block text-[10px] uppercase">Consignee &amp; VAT/EORI</span>
                    <strong className="text-[#F4EFE6] block">{detailQuote.consigneeName || 'TO ORDER'}</strong>
                    {detailQuote.consigneeVatEori && <span className="font-mono text-[10px] text-[#A8A299]">{detailQuote.consigneeVatEori}</span>}
                  </div>
                  <div>
                    <span className="text-[#A8A299] block text-[10px] uppercase">POR &amp; Notify Party</span>
                    <strong className="text-[#F4EFE6] block">{detailQuote.placeOfReceipt || '—'}</strong>
                    <span className="text-[10px] text-[#A8A299]">Notify: {detailQuote.notifyParty || 'Same as Consignee'}</span>
                  </div>
                </div>

                {/* Multi-Carrier Rate Comparison Matrix */}
                <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2.5">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#E88B2A] block">
                    Multi-Carrier Buy vs Sell Rate Comparison
                  </span>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left font-mono text-xs">
                      <thead className="bg-[#16263F] text-[#A8A299] font-sans text-[10px] uppercase">
                        <tr>
                          <th className="p-2.5">Carrier Line</th>
                          <th className="p-2.5">Transit</th>
                          <th className="p-2.5">Frequency</th>
                          {canViewMargin && <th className="p-2.5 text-right">Buy Total (USD)</th>}
                          <th className="p-2.5 text-right">Sell Rate (USD)</th>
                          {canViewMargin && <th className="p-2.5 text-right">Est. Margin/Ctr</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1C2D4A]">
                        {!(detailQuote.carrierOptions || []).length && <tr><td colSpan={canViewMargin ? 6 : 4} className="p-4 text-center font-sans text-[#A8A299]">Save the rate card below and the line's rate shows here.</td></tr>}
                        {(detailQuote.carrierOptions || []).map((opt, idx) => {
                          const canon = getCanonicalQuoteTotals(detailQuote);
                          const hasChargeBuyLines = (canon.chargeLines || []).some(l => l.currency === 'USD' && typeof l.buyRate === 'number' && l.buyRate > 0);
                          const lineBuyPerCtrUsd = hasChargeBuyLines
                            ? Math.round(
                                (canon.chargeLines || [])
                                  .filter(l => l.currency === 'USD' && typeof l.buyRate === 'number' && l.buyRate > 0)
                                  .reduce((s, l) => s + Number(l.buyRate || 0), 0)
                              )
                            : opt.totalUSD;
                          const isSelectedCarrierRow =
                            !detailQuote.selectedCarrier ||
                            opt.carrier.toLowerCase() === detailQuote.selectedCarrier.toLowerCase() ||
                            idx === 0;
                          const effectiveBuyUsd = isSelectedCarrierRow ? lineBuyPerCtrUsd : opt.totalUSD;
                          const effectiveSellUsd = canon.perContainerUsd || detailQuote.offeredRateUSD;
                          const unitMarginUsd = effectiveSellUsd - effectiveBuyUsd;
                          return (
                            <tr key={idx} className="hover:bg-[#16263F]/40">
                              <td className="p-2.5 font-sans font-bold text-[#F4EFE6]">{opt.carrier}</td>
                              <td className="p-2.5 text-[#A8A299]">{Number(opt.transitDays) > 0 ? `${opt.transitDays} days` : '—'}</td>
                              <td className="p-2.5 font-sans text-[#A8A299]">{opt.frequency || '—'}</td>
                              {canViewMargin && <td className="p-2.5 text-right text-amber-300">${effectiveBuyUsd.toLocaleString()}</td>}
                              <td className="p-2.5 text-right text-sky-300 font-bold">${effectiveSellUsd.toLocaleString()}</td>
                              {canViewMargin && (
                                <td className={`p-2.5 text-right font-bold ${unitMarginUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                  {unitMarginUsd >= 0 ? '+' : ''}${unitMarginUsd.toLocaleString()} ({(() => { const r = quoteUsdRate(detailQuote.fxRates, companyUsd); return r === null ? 'set FX rate' : `₹${Math.round(unitMarginUsd * r).toLocaleString('en-IN')}`; })()})
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* Past Quotes Sidebar */}
              <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2.5">
                <span className="text-xs font-bold uppercase tracking-wider text-[#E88B2A] block">
                  Past Quotes to {detailQuote.customerName}
                </span>
                {pastShipperQuotes.length === 0 ? (
                  <p className="text-xs text-[#A8A299] py-4 text-center">No prior quotes on record for this shipper.</p>
                ) : (
                  <div className="space-y-2">
                    {pastShipperQuotes.map(pq => (
                      <div
                        key={pq.id}
                        onClick={() => { setSelectedQuote(pq); setViewParam(pq.id || pq.quoteNumber); }}
                        className="p-2.5 rounded-lg bg-[#16263F] border border-[#26395A] hover:border-[#E88B2A]/60 cursor-pointer flex justify-between items-center text-xs"
                      >
                        <div>
                          <span className="font-mono font-bold text-[#E88B2A] block">{pq.quoteNumber}</span>
                          <span className="text-[10px] text-[#A8A299]">{getPortDisplayName(pq.pod)} · {formatEquipmentSummary(pq)}</span>
                        </div>
                        <div className="text-right">
                          <span className="font-mono font-bold text-[#F4EFE6] block">${pq.offeredRateUSD}</span>
                          <span className={`text-[9px] font-bold uppercase ${pq.stage === 'Won' ? 'text-emerald-400' : 'text-[#A8A299]'}`}>{pq.stage}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Interactive Sections 5, 6, 7 Commercial Rate Builder */}
            {showRateBuilder && (
              <QuoteRateBuilder
                quote={detailQuote}
                sailings={exportSailingOptions(sailings, shipments)}
                users={users}
                currentUser={currentUser}
                firmDetails={firmDetails}
                onSave={updates => {
                  updateSalesQuotation(detailQuote.id, updates);
                  const merged = { ...detailQuote, ...updates };
                  if (isQuoteDiscountBlocked(merged)) {
                    showToast('warning', 'Approval Requested (Discount > 10%)', `${merged.quoteNumber} logged in Approvals Queue — sending blocked until approved.`);
                  }
                }}
                onShowToast={showToast}
              />
            )}
          </div>
        );
      })() : (
        <>
          {/* ══════════════════════════════════════════════════════════════════════
              SCREEN 1: KANBAN FUNNEL
             ══════════════════════════════════════════════════════════════════════ */}
          {activeTab === 'funnel' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#0F1D33] border border-[#26395A] rounded-xl p-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-[#A8A299] font-semibold">Filter Desk:</span>
                  <select
                    value={filterSalesPerson}
                    onChange={e => setFilterSalesPerson(e.target.value)}
                    className="bg-[#16263F] border border-[#26395A] text-xs text-[#F4EFE6] rounded-lg px-2.5 py-1"
                  >
                    <option value="ALL">All Desks</option>
                    {deskOptions.map(d => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#A8A299]" />
                  <input
                    type="text"
                    placeholder="Search quote #, customer, POD, HS..."
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    className="w-full sm:w-72 pl-9 pr-3 py-1.5 text-xs bg-[#16263F] border border-[#26395A] rounded-lg text-[#F4EFE6] placeholder-[#6E6A64] focus:outline-none focus:border-[#E88B2A]"
                  />
                </div>
              </div>

              {/* Mobile / Tablet Stage Filter Pills */}
              <div className="flex xl:hidden items-center gap-1.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setMobileStageFilter('ALL')}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-bold border shrink-0 transition-colors ${
                    mobileStageFilter === 'ALL'
                      ? 'bg-[#E88B2A] text-[#0A1628] border-[#E88B2A]'
                      : 'bg-[#0F1D33] text-[#A8A299] border-[#26395A]'
                  }`}
                >
                  All ({filteredQuotes.length})
                </button>
                {STAGES.map(st => {
                  const cnt = filteredQuotes.filter(q => q.stage === st).length;
                  return (
                    <button
                      key={`pill-${st}`}
                      type="button"
                      onClick={() => setMobileStageFilter(st)}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-bold border shrink-0 transition-colors ${
                        mobileStageFilter === st
                          ? 'bg-[#E88B2A] text-[#0A1628] border-[#E88B2A]'
                          : 'bg-[#0F1D33] text-[#A8A299] border-[#26395A]'
                      }`}
                    >
                      {st} ({cnt})
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 pb-4">
                {STAGES.filter(st => mobileStageFilter === 'ALL' || mobileStageFilter === st).map(stage => {
                  const stageQuotes = filteredQuotes.filter(q => q.stage === stage);
                  return (
                    <div key={stage} className="bg-[#0F1D33] border border-[#26395A] rounded-2xl flex flex-col min-w-0 shadow-sm">
                      <div className="p-3 border-b border-[#1C2D4A] flex justify-between items-center bg-[#16263F]/50">
                        <h3 className="text-xs font-bold text-[#F4EFE6] tracking-tight">{stage}</h3>
                        <span className="px-1.5 py-0.2 rounded text-[10px] font-mono font-bold bg-[#0A1628] text-amber-300 border border-[#26395A]">
                          {stageQuotes.length}
                        </span>
                      </div>

                      <div className="p-2 space-y-2 flex-1 overflow-y-auto max-h-[600px]">
                        {stageQuotes.map(quote => {
                          const cardExpired = isQuoteExpired(quote.validTill, todayIso) && stage !== 'Won' && stage !== 'Lost';
                          return (
                            <div
                              key={quote.id}
                              onClick={() => { setSelectedQuote(quote); setViewParam(quote.id || quote.quoteNumber); }}
                              className="bg-[#16263F] border border-[#26395A] hover:border-[#E88B2A]/50 rounded-lg p-3 text-xs space-y-2 transition-all shadow-sm group cursor-pointer"
                            >
                              <div className="flex justify-between items-start gap-1">
                                <span className="font-mono font-bold text-[#E88B2A] text-[11px] group-hover:underline truncate">
                                  {quote.quoteNumber}
                                </span>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={e => { e.stopPropagation(); handleOpenQuotePdf(quote); }}
                                    className="p-1 rounded bg-[#0A1628] text-[#A8A299] hover:text-[#E88B2A]"
                                    title="Generate Quote PDF"
                                  >
                                    <Printer className="w-3 h-3" />
                                  </button>
                                  {cardExpired ? (
                                    <span className="px-1 py-0.5 rounded bg-rose-950 text-rose-300 text-[9px] font-bold">EXP</span>
                                  ) : (
                                    <span className="text-[10px] text-[#A8A299] font-mono" data-quote-age>{(() => { const d = quote.bookingCreatedId ? quoteCloseDays(quote as any, shipments as any[]) : quoteAgeDays(quote as any, getToday()); return d === null ? '—' : `${d}d`; })()}</span>
                                  )}
                                </div>
                              </div>

                              <div>
                                <p title={quote.customerName} className="font-bold text-[#F4EFE6] text-xs leading-snug truncate">
                                  {quote.customerName}
                                </p>
                                <p className="text-[11px] text-[#A8A299] truncate">
                                  {getPortDisplayName(quote.pol)} &rarr; <span className="text-sky-400 font-semibold">{getPortDisplayName(quote.pod)}</span>
                                </p>
                              </div>

                              <div className="pt-2 border-t border-[#26395A] flex justify-between items-center text-[11px]">
                                <span className="font-mono text-[#F4EFE6] font-bold truncate max-w-[110px]">
                                  {formatEquipmentSummary(quote)}
                                </span>
                                <span className="font-mono font-bold text-emerald-400" title="Total Quote Value (INR Eqv.)">
                                  ₹{getCanonicalQuoteTotals(quote).totalSellINR.toLocaleString('en-IN')}
                                </span>
                              </div>

                              <div onClick={e => e.stopPropagation()} className="pt-1 flex items-center justify-between text-[10px] text-[#A8A299]">
                                <span className="truncate">{quote.salesPerson.split(' ')[0]}</span>
                                <div className="flex gap-1">
                                  {stage === 'RFQ Received' && (
                                    <button
                                      onClick={() => handleMoveStage(quote.id, 'Quote Drafted')}
                                      className="px-1.5 py-0.5 rounded bg-[#0A1628] text-[#E88B2A] hover:bg-[#E88B2A] hover:text-[#0A1628] font-bold"
                                    >
                                      Draft &rarr;
                                    </button>
                                  )}
                                  {stage === 'Quote Drafted' && (
                                    <button
                                      onClick={() => handleMoveStage(quote.id, 'Sent to Customer')}
                                      className="px-1.5 py-0.5 rounded bg-[#0A1628] text-sky-400 hover:bg-sky-600 hover:text-white font-bold"
                                    >
                                      Send &rarr;
                                    </button>
                                  )}
                                  {stage === 'Sent to Customer' && (
                                    <button
                                      onClick={() => handleMoveStage(quote.id, 'Negotiating')}
                                      className="px-1.5 py-0.5 rounded bg-[#0A1628] text-amber-400 hover:bg-amber-600 hover:text-white font-bold"
                                    >
                                      Neg &rarr;
                                    </button>
                                  )}
                                  {stage === 'Negotiating' && (
                                    <div className="flex gap-1">
                                      <button
                                        onClick={() => handleMoveStage(quote.id, 'Won')}
                                        className="px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-400 hover:bg-emerald-600 hover:text-white font-bold"
                                      >
                                        Won
                                      </button>
                                      <button
                                        onClick={() => handleMoveStage(quote.id, 'Lost')}
                                        className="px-1.5 py-0.5 rounded bg-rose-950 text-rose-400 hover:bg-rose-600 hover:text-white font-bold"
                                      >
                                        Lost
                                      </button>
                                    </div>
                                  )}
                                  {stage === 'Won' && !quoteHasBooking(quote, shipments) && (
                                    <button
                                      onClick={() => handleConvertToBooking(quote)}
                                      className="py-1 px-2 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-[10px] flex items-center gap-1 shadow-sm"
                                      title="Launch 7-Step Booking Wizard pre-filled with quote details"
                                    >
                                      <Ship className="w-3 h-3" />
                                      <span>+ Book</span>
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                        {stageQuotes.length === 0 && (
                          <div className="p-4 text-center text-[#6E6A64] text-[11px] italic">No quotes</div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ══════════════════════════════════════════════════════════════════════
              SCREEN 2: FULL SECTIONS 1–4 RFQ INTAKE FORM
             ══════════════════════════════════════════════════════════════════════ */}
          {activeTab === 'rates' && (
            <Suspense fallback={<div className="p-6 text-center text-xs text-[#A8A299]">Opening the rates…</div>}>
              <RateDesk onQuote={handleQuoteRate} validityDays={defaultValidityDays} />
            </Suspense>
          )}
          {activeTab === 'intake' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
              <div className="lg:col-span-2 bg-[#0F1D33] border border-[#26395A] rounded-2xl p-5 sm:p-6 space-y-5">
                <div className="flex justify-between items-center pb-3 border-b border-[#1C2D4A]">
                  <h2 className="text-base font-bold text-[#F4EFE6] flex items-center gap-2">
                    <Plus className="w-4 h-4 text-[#E88B2A]" />
                    <span>New enquiry (RFQ)</span>
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('funnel')}
                    className="px-3 py-1 text-xs text-[#A8A299] bg-[#16263F] rounded-lg"
                  >
                    Back to Funnel
                  </button>
                </div>

                {rateQuote && (
                  <div data-rate-draft={rateInUse ? 'used' : 'not-used'} className={`p-3 rounded-xl border text-xs space-y-1.5 ${rateInUse ? 'border-emerald-700/60 bg-emerald-950/30' : 'border-amber-700/60 bg-amber-950/30'}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong className="text-[#F4EFE6]">From the Rates tab: {rateQuote.draft.carrier}, {rateQuote.draft.polCode} → {rateQuote.draft.podCode}, {rateQuote.draft.equipment}</strong>
                      <button type="button" onClick={() => { setRateQuote(null); setOfferedRateUSD(''); }} className="min-h-9 px-2 underline text-[#A8A299]">Remove this rate</button>
                    </div>
                    {rateInUse ? (<>
                      {canViewMargin && <p className="text-[#A8A299]">{rateInUse.lines(1).map(l => `${l.code} ${l.currency} ${l.buyRate}${l.rate !== l.buyRate ? ` → ${l.rate}` : ''}`).join(' · ')}. {rateInUse.draft.marginNote || (rateInUse.draft.marginUsd ? `Margin USD ${rateInUse.draft.marginUsd} per container (${rateInUse.draft.marginSource} rule).` : 'No margin rule is set, so the quote starts at cost (Settings > Quotes).')}</p>}
                      <p className="text-[#A8A299]">The rate ends on {formatDateStandard(rateInUse.draft.rate.validTo)}.{!(rateInUse.draft.offeredUsd > 0) ? ' Set today\'s exchange rate in Settings > Exchange Rates, then press "Quote this" again.' : ''}</p>
                      {validUntil > rateInUse.draft.rate.validTo && <p className="text-amber-300">The quote is valid longer than the shipping line's rate.</p>}
                    </>) : <p className="text-amber-300">The ports or the container size changed, so this rate will not be used. Type the freight, or pick another rate.</p>}
                  </div>
                )}
                <form onSubmit={handleCreateRfq} className="space-y-5 text-xs">
                  {/* SECTION 1: QUOTE IDENTITY / HEADER BLOCK */}
                  <div className="p-4 rounded-xl bg-[#16263F]/60 border border-[#26395A] space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#E88B2A]">
                        Section 1 · Quote Identity &amp; Firm Letterhead
                      </span>
                      <span className="flex items-center gap-1 text-[10px] text-amber-300 font-mono">
                        <Lock className="w-3 h-3" /> Numbered when saved, new series each April
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="text-[#A8A299] block mb-1">Quote Number (Auto-Allocated)</label>
                        <input
                          type="text"
                          readOnly
                          value="Auto-issued from Settings Series"
                          className="w-full bg-[#0A1628] border border-[#26395A] rounded-lg p-2 text-[#E88B2A] font-mono opacity-80 cursor-not-allowed"
                        />
                      </div>
                      <div>
                        <label className="text-[#A8A299] flex items-center justify-between mb-1">
                          <span>Issue Date</span>
                          {!isSuperAdmin && <span className="text-[9px] text-amber-400">Super Admin for back-date</span>}
                        </label>
                        <input
                          type="date"
                          value={issueDate}
                          disabled={!isSuperAdmin}
                          onChange={e => handleIssueDateChange(e.target.value)}
                          className="w-full bg-[#0F1D33] border border-[#26395A] disabled:opacity-60 rounded-lg p-2 text-[#F4EFE6] font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-[#A8A299] block mb-1">Valid Until (Default +14 Days)</label>
                        <input
                          type="date"
                          required
                          value={validUntil}
                          onChange={e => { setValidUntil(e.target.value); setValidUntilEdited(true); }}
                          className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                        />
                      </div>
                    </div>

                    {/* Locked Firm Letterhead Preview */}
                    <div className="p-2.5 rounded-lg bg-[#0A1628] border border-[#26395A] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]">
                      <div>
                        <strong className="text-[#F4EFE6] uppercase">{firmDetails.legalName}</strong>
                        <p className="text-[#A8A299] text-[10px]">{firmDetails.registeredAddress}</p>
                        <p className="text-[#A8A299] font-mono text-[10px]">
                          {[firmDetails.gstin && `GSTIN: ${firmDetails.gstin}`, firmDetails.iec && `IEC: ${firmDetails.iec}`, firmDetails.phone].filter(Boolean).join(' • ')}
                        </p>
                      </div>
                      <span className="px-2 py-0.5 rounded bg-[#16263F] border border-[#26395A] text-[10px] font-mono text-emerald-400 shrink-0">
                        UPI: {getPrimaryBankAccount(firmDetails)?.upiId || 'Not Configured'}
                      </span>
                    </div>
                  </div>

                  {/* SECTION 2: TRADE PARTIES */}
                  <div className="p-4 rounded-xl bg-[#16263F]/60 border border-[#26395A] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#E88B2A]">
                        Section 2 · Trade Parties
                      </span>
                      <button
                        type="button"
                        onClick={() => { setPartyModalRole('Shipper'); setPartyModalOpen(true); }}
                        className="px-2.5 py-1 rounded-lg bg-[#E88B2A]/20 hover:bg-[#E88B2A] text-[#E88B2A] hover:text-[#0A1628] border border-[#E88B2A]/40 font-bold text-[11px] flex items-center gap-1 transition-colors"
                      >
                        <UserPlus className="w-3.5 h-3.5" /> Add Trade Party
                      </button>
                    </div>

                    {partyFill && <FilledNote text={partyFill.text} onUndo={partyFill.undo} onClose={() => setPartyFill(null)} />}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="text-[#A8A299] block mb-1">Filter CRM Shipper</label>
                        <input
                          type="text"
                          value={shipperSearch}
                          onChange={e => setShipperSearch(e.target.value)}
                          placeholder="Search name, city, GSTIN..."
                          className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="text-[#A8A299] block mb-1">Customer / Shipper (CRM Party Master) *</label>
                        <select
                          value={selectedShipperId}
                          onChange={e => {
                            const found = activeParties.find(p => p.id === e.target.value);
                            if (found) { handleSelectShipperParty(found); fillFromParty(found); }
                          }}
                          className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                        >
                          <option value="">-- Custom / Manual Shipper --</option>
                          {filteredShipperOptions.map(p => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({p.city}{p.gstin ? ` · ${p.gstin}` : ''})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* Shipper Contact */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                      <div>
                        <label className="text-[10px] text-[#A8A299] block mb-1">Contact Name *</label>
                        <input
                          type="text"
                          required
                          value={contactName}
                          onChange={e => setContactName(e.target.value)}
                          className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-[#A8A299] block mb-1">Role</label>
                        <input
                          type="text"
                          value={contactRole}
                          onChange={e => setContactRole(e.target.value)}
                          className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-[#A8A299] block mb-1">Email</label>
                        <input
                          type="email"
                          value={contactEmail}
                          onChange={e => setContactEmail(e.target.value)}
                          className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-[#A8A299] block mb-1">Phone / WhatsApp</label>
                        <input
                          type="text"
                          value={contactPhone}
                          onChange={e => setContactPhone(e.target.value)}
                          className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                        />
                      </div>
                    </div>

                    {/* Consignee & Notify Party */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                      <div>
                        <label className="text-[#A8A299] flex items-center justify-between mb-1">
                          <span>Consignee</span>
                          <button
                            type="button"
                            onClick={() => setConsigneeMode(prev => (prev === 'CRM' ? 'FREE_TEXT' : 'CRM'))}
                            className="text-[10px] text-sky-400 underline"
                          >
                            {consigneeMode === 'CRM' ? 'Type TO ORDER / Free-text' : 'Pick from CRM'}
                          </button>
                        </label>
                        {consigneeMode === 'CRM' ? (
                          <select
                            value={selectedConsigneeId}
                            onChange={e => {
                              const found = consigneeParties.find(p => p.id === e.target.value);
                              if (found) handleSelectConsigneeParty(found);
                            }}
                            className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                          >
                            <option value="">-- Select Consignee --</option>
                            {consigneeParties.map(p => (
                              <option key={p.id} value={p.id}>{p.name} ({p.country})</option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type="text"
                            value={consigneeName}
                            onChange={e => setConsigneeName(e.target.value)}
                            placeholder="TO ORDER OF BANK XYZ"
                            className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                          />
                        )}
                      </div>
                      <div>
                        <label className="text-[#A8A299] block mb-1">Overseas VAT / EORI</label>
                        <input
                          type="text"
                          value={consigneeVatEori}
                          onChange={e => setConsigneeVatEori(e.target.value.toUpperCase())}
                          placeholder="Overseas VAT / EORI / Tax ID, if the buyer has one"
                          className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-[#A8A299] flex items-center justify-between mb-1">
                          <span>Notify Party</span>
                          <label className="flex items-center gap-1 text-[10px] text-emerald-400 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={notifySameAsConsignee}
                              onChange={e => setNotifySameAsConsignee(e.target.checked)}
                            />
                            Same as Consignee
                          </label>
                        </label>
                        <input
                          type="text"
                          disabled={notifySameAsConsignee}
                          value={notifySameAsConsignee ? 'Same as Consignee' : notifyPartyCustom}
                          onChange={e => setNotifyPartyCustom(e.target.value)}
                          placeholder="Custom Notify Party..."
                          className="w-full bg-[#0F1D33] border border-[#26395A] disabled:opacity-60 rounded-lg p-2 text-[#F4EFE6]"
                        />
                      </div>
                    </div>
                  </div>

                  {/* SECTION 3: ROUTING, SERVICE & INCOTERM */}
                  <div className="p-4 rounded-xl bg-[#16263F]/60 border border-[#26395A] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#E88B2A]">
                        Section 3 · Routing, UN/LOCODE, Service &amp; Incoterm
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
                      <div>
                        <label className="text-[#A8A299] block mb-1">Place of Receipt</label>
                        <input
                          type="text"
                          list="por-city-hubs"
                          value={placeOfReceipt}
                          onChange={e => setPlaceOfReceipt(e.target.value)}
                          className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                        />
                        <datalist id="por-city-hubs">
                          {PLACE_OF_RECEIPT_SUGGESTIONS.map(hub => (
                            <option key={hub} value={hub} />
                          ))}
                        </datalist>
                      </div>

                      <div>
                        <label className="text-[#A8A299] block mb-1">POL · UN/LOCODE *</label>
                        <PortSelect
                          value={polCode}
                          onChange={pt => setPolCode(pt.code || pt.id)}
                          ariaLabel="Port of loading"
                        />
                      </div>

                      <div>
                        <label className="text-[#A8A299] block mb-1">POD · UN/LOCODE *</label>
                        <PortSelect
                          value={podCode}
                          onChange={pt => {
                            const key = pt.code || pt.id;
                            setPodCode(key);
                            if (fpodSameAsPod) setFpodCode(key);
                          }}
                          ariaLabel="Port of discharge"
                        />
                      </div>

                      <div>
                        <label className="text-[#A8A299] flex items-center justify-between mb-1">
                          <span>FPOD</span>
                          <label className="flex items-center gap-1 text-[10px] text-sky-400 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={fpodSameAsPod}
                              onChange={e => {
                                setFpodSameAsPod(e.target.checked);
                                if (e.target.checked) setFpodCode(podCode);
                              }}
                            />
                            = POD
                          </label>
                        </label>
                        <PortSelect
                          disabled={fpodSameAsPod}
                          value={fpodSameAsPod ? podCode : fpodCode}
                          onChange={pt => setFpodCode(pt.code || pt.id)}
                          ariaLabel="Final port of discharge"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div>
                        <label className="text-[#A8A299] block mb-1">Service Mode</label>
                        <select
                          value={serviceType}
                          onChange={e => setServiceType(e.target.value as QuotationServiceType)}
                          className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                        >
                          <option value="FCL">FCL</option>
                          <option value="LCL">LCL</option>
                          <option value="Air">Air Freight</option>
                          <option value="Multimodal">Multimodal</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-[#A8A299] block mb-1">Transport Scope</label>
                        <select
                          value={serviceScope}
                          onChange={e => setServiceScope(e.target.value as QuotationServiceScope)}
                          className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                        >
                          <option value="Door-to-CY">Door-to-CY</option>
                          <option value="Door-to-Door">Door-to-Door</option>
                          <option value="CY-to-CY">CY-to-CY</option>
                          <option value="CFS-to-CFS">CFS-to-CFS</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-[#A8A299] block mb-1">Incoterm (ICC 2020)</label>
                        <select
                          value={rfqIncoterm}
                          onChange={e => setRfqIncoterm(e.target.value)}
                          className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                        >
                          {ICC_2020_INCOTERMS.map(term => (
                            <option key={term} value={term}>{term}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-[#A8A299] block mb-1">Assigned Desk</label>
                        <select
                          value={salesPerson}
                          onChange={e => setSalesPerson(e.target.value)}
                          className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                        >
                          {deskOptions.map(d => (
                            <option key={d} value={d}>{d}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* SECTION 4: EQUIPMENT & CARGO */}
                  <div className="p-4 rounded-xl bg-[#16263F]/60 border border-[#26395A] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#E88B2A]">
                        Section 4 · Equipment Mix, ITC-HS Cargo &amp; DG Safety
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setEquipmentRows(prev => [
                            ...prev,
                            { id: `eq-${Date.now()}`, containerType: "20'GP", qty: 1 },
                          ])
                        }
                        className="px-2.5 py-1 rounded-lg bg-[#0F1D33] hover:bg-[#1E3860] border border-[#26395A] text-sky-300 font-semibold text-[11px] flex items-center gap-1"
                      >
                        <Plus className="w-3 h-3" /> Add Container Row
                      </button>
                    </div>

                    {/* Repeatable Equipment Rows */}
                    <div className="space-y-2">
                      {equipmentRows.map((row, idx) => (
                        <div key={row.id} className="grid grid-cols-12 gap-2 items-center">
                          <div className="col-span-6 sm:col-span-5">
                            <select
                              value={row.containerType}
                              onChange={e =>
                                setEquipmentRows(prev =>
                                  prev.map(r => (r.id === row.id ? { ...r, containerType: e.target.value } : r))
                                )
                              }
                              className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                            >
                              {QUOTATION_EQUIPMENT_TYPES.map(eq => (
                                <option key={eq} value={eq}>{eq}</option>
                              ))}
                            </select>
                          </div>
                          <div className="col-span-4 sm:col-span-3">
                            <input
                              type="number"
                              min={1}
                              value={row.qty}
                              onChange={e =>
                                setEquipmentRows(prev =>
                                  prev.map(r => (r.id === row.id ? { ...r, qty: Number(e.target.value) } : r))
                                )
                              }
                              className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                            />
                          </div>
                          <div className="col-span-2 flex justify-end">
                            {idx > 0 && (
                              <button
                                type="button"
                                onClick={() => setEquipmentRows(prev => prev.filter(r => r.id !== row.id))}
                                className="p-1.5 rounded text-rose-400 hover:bg-rose-950/50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Commodity & Searchable 8-digit HS Code */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="text-[#A8A299] block mb-1">Commodity (auto-suggests HS) *</label>
                        <input
                          type="text"
                          required
                          value={commodity}
                          onChange={e => handleCommodityChange(e.target.value)}
                          placeholder="e.g. ceramic tile, castor oil"
                          className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                        />
                      </div>
                      <div>
                        <label className="text-[#A8A299] block mb-1">Search ITC-HS Database</label>
                        <input
                          type="text"
                          value={hsSearch}
                          onFocus={() => { void loadHsList(); }}
                          onChange={e => setHsSearch(e.target.value)}
                          placeholder="Filter 8-digit code or desc..."
                          className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                        />
                        {filteredHsCodes.length > 0 && (
                          <ul className="mt-1 max-h-40 overflow-auto rounded-lg border border-[#26395A] bg-[#0F1D33] text-[11px]">
                            {filteredHsCodes.map(h => (
                              <li key={h.code}>
                                <button type="button" onClick={() => { setHsCode(h.code); setHsSearch(''); }} className="w-full text-left px-2 py-1 hover:bg-[#1e3252] text-[#D9D4C9] flex gap-2">
                                  <span className="font-mono text-[#E88B2A] shrink-0">{h.code}</span>
                                  <span className="truncate">{h.desc}</span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      <div>
                        <label className="text-[#A8A299] block mb-1">HS / ITC-HS Code (8-digit)</label>
                        <HsCodeInput
                          value={hsCode}
                          onChange={code => setHsCode(code)}
                          placeholder="Type any 8-digit HS code or words"
                          className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="text-[#A8A299] block mb-1">Gross Weight (KG)</label>
                        <input
                          type="number"
                          min={1}
                          value={cargoWeightKg}
                          onChange={e => setCargoWeightKg(Number(e.target.value))}
                          className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-[#A8A299] block mb-1">Volume (CBM) *</label>
                        <input
                          type="number"
                          step="0.1"
                          value={cargoVolumeCbm}
                          onChange={e => { setCargoVolumeCbm(Number(e.target.value)); setIntakeValidationError(null); }}
                          className={`w-full bg-[#0F1D33] border rounded-lg p-2 text-[#F4EFE6] font-mono ${
                            intakeValidationError ? 'border-rose-500' : 'border-[#26395A]'
                          }`}
                        />
                      </div>
                      <div>
                        <label className="text-[#A8A299] block mb-1">Packages</label>
                        <input
                          type="text"
                          value={packagesText}
                          onChange={e => setPackagesText(e.target.value)}
                          placeholder="e.g. 1,180 Bags on Pallets"
                          className="w-full bg-[#0F1D33] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                        />
                      </div>
                    </div>

                    {intakeValidationError && (
                      <div className="p-2.5 rounded-lg bg-rose-950/60 border border-rose-700 text-rose-200 flex items-center gap-2 text-xs font-semibold">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{intakeValidationError}</span>
                      </div>
                    )}

                    {/* Conditional DG Toggle */}
                    <div className="p-3 rounded-xl bg-[#0F1D33] border border-[#26395A] space-y-2">
                      <label className="flex items-center gap-2 cursor-pointer font-semibold text-[#F4EFE6]">
                        <input
                          type="checkbox"
                          checked={rfqHazardous}
                          onChange={e => setRfqHazardous(e.target.checked)}
                          className="rounded bg-[#0A1628] border-[#26395A] text-rose-500"
                        />
                        <span>Hazardous / IMDG Cargo? (Auto-creates Dangerous Goods check stub on save)</span>
                      </label>
                      {rfqHazardous && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-1">
                          <input
                            type="text"
                            value={rfqUnNumber}
                            onChange={e => setRfqUnNumber(e.target.value.toUpperCase())}
                            placeholder="UN Number (e.g. UN1993)"
                            className="bg-[#16263F] border border-rose-800/60 rounded-lg p-2 text-[#F4EFE6] font-mono"
                          />
                          <select
                            value={rfqDgClass}
                            onChange={e => setRfqDgClass(e.target.value)}
                            aria-label="IMDG Class"
                            className="bg-[#16263F] border border-rose-800/60 rounded-lg p-2 text-[#F4EFE6]"
                          >
                            <option value="">IMDG class / division…</option>
                            {rfqDgClass && !IMDG_CLASS_OPTIONS.some(o => imdgClassNumber(o.value) === rfqDgClass) && (
                              <option value={rfqDgClass}>{rfqDgClass}</option>
                            )}
                            {IMDG_CLASS_OPTIONS.map(o => (
                              <option key={o.value} value={imdgClassNumber(o.value)}>{o.label}</option>
                            ))}
                          </select>
                          <select
                            value={rfqPackingGroup}
                            onChange={e => setRfqPackingGroup(e.target.value as 'I' | 'II' | 'III')}
                            className="bg-[#16263F] border border-rose-800/60 rounded-lg p-2 text-[#F4EFE6]"
                          >
                            <option value="I">PG I</option>
                            <option value="II">PG II</option>
                            <option value="III">PG III</option>
                          </select>
                          <input
                            type="text"
                            value={rfqFlashPoint}
                            onChange={e => setRfqFlashPoint(e.target.value)}
                            placeholder="Flash Point"
                            className="bg-[#16263F] border border-rose-800/60 rounded-lg p-2 text-[#F4EFE6]"
                          />
                          <input
                            type="text"
                            value={rfqProperShippingName}
                            onChange={e => setRfqProperShippingName(e.target.value.toUpperCase())}
                            placeholder="Proper Shipping Name"
                            className="col-span-2 sm:col-span-1 bg-[#16263F] border border-rose-800/60 rounded-lg p-2 text-[#F4EFE6]"
                          />
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Baseline Pricing & Terms */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div>
                      <label className="text-[#A8A299] block mb-1">Target Rate (USD/ctr)</label>
                      <input
                        type="number"
                        value={targetRateUSD}
                        onChange={e => setTargetRateUSD(e.target.value)}
                        className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[#A8A299] block mb-1">Offered Freight (USD/ctr)</label>
                      <input
                        type="number"
                        required
                        readOnly={Boolean(rateInUse && rateInUse.draft.offeredUsd > 0)}
                        value={offeredRateUSD}
                        onChange={e => setOfferedRateUSD(e.target.value)}
                        className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-emerald-400 font-bold font-mono"
                      />
                      {rateInUse && rateInUse.draft.offeredUsd > 0 && <p className="text-[10px] text-[#A8A299] mt-0.5">All-in from the Rates tab. Change single lines after creating.</p>}
                      {!(Number(offeredRateUSD) > 0) && (
                        <p className="text-[10px] text-amber-300 mt-0.5" data-offered-freight-hint>Required: the USD freight per container you are offering (more than 0).</p>
                      )}
                    </div>
                    <div>
                      <label className="text-[#A8A299] block mb-1">Origin Local (INR)</label>
                      <input
                        type="number"
                        value={originChargesINR}
                        onChange={e => setOriginChargesINR(Number(e.target.value))}
                        className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                      />
                    </div>
                    {canViewMargin && (
                    <div>
                      <label className="text-[#A8A299] block mb-1">Est. Margin (INR)</label>
                      <input
                        type="number"
                        value={marginINR}
                        onChange={e => setMarginINR(e.target.value)}
                        className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-amber-400 font-mono"
                      />
                    </div>
                    )}
                  </div>

                  <div className="flex justify-end gap-2 pt-3 border-t border-[#1C2D4A]">
                    <button
                      type="button"
                      onClick={() => setActiveTab('funnel')}
                      className="px-4 py-2 rounded-xl bg-[#16263F] text-xs font-semibold text-[#A8A299]"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-2 rounded-xl bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs shadow-md shadow-[#E88B2A]/20"
                    >
                      Create RFQ &amp; Open Rate Builder
                    </button>
                  </div>
                </form>
              </div>

              {/* Live Multi-Carrier Benchmark Sidebar */}
              <div className="space-y-4">
                {/* Invented sample rates are shown to the demo company only */}
                {!isNewTenantWorkspace() && (
                <div className="bg-[#0F1D33] border border-[#26395A] rounded-2xl p-4 space-y-2.5 text-xs">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300 block">
                    Sample Multi-Carrier Rate Benchmark (Illustrative Only)
                  </span>
                  <p className="text-[11px] text-[#A8A299]">
                    Illustrative baseline vs offered ${offeredRateUSD || 0}/{equipmentRows[0]?.containerType || "40'HC"} (no live carrier API connected)
                  </p>
                  {[
                    { name: 'MSC', buy: Math.round((Number(offeredRateUSD) || 0) * 0.87), transit: '23d', rel: 'Sample est.' },
                    { name: 'Maersk', buy: Math.round((Number(offeredRateUSD) || 0) * 0.9), transit: '21d', rel: 'Sample est.' },
                    { name: 'CMA CGM', buy: Math.round((Number(offeredRateUSD) || 0) * 0.93), transit: '24d', rel: 'Sample est.' },
                  ].map(c => {
                    const unitMargin = (Number(offeredRateUSD) || 0) - c.buy;
                    return (
                      <div key={c.name} className="p-2.5 rounded-lg bg-[#16263F] border border-[#26395A] flex justify-between items-center">
                        <div>
                          <span className="font-bold text-[#F4EFE6] block">{c.name}</span>
                          <span className="text-[10px] text-[#A8A299]">{c.transit} · {c.rel}</span>
                        </div>
                        {canViewMargin && (
                        <div className="text-right font-mono">
                          <span className="text-amber-300 block">Sample Buy ${c.buy}</span>
                          <span className="text-emerald-400 font-bold text-[10px]">+${unitMargin}/box</span>
                        </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                )}

                <div className="bg-[#0F1D33] border border-[#26395A] rounded-2xl p-4 space-y-2 text-xs">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#E88B2A] block">
                    Recent Quotes for {customerName || 'Shipper'}
                  </span>
                  {/* Round 11c fix 2 (Part 3.3): stay empty until a shipper is picked. */}
                  {!customerName?.trim() ? (
                    <p className="text-[11px] text-[#6E6A64]">Pick a shipper to see their recent quotes.</p>
                  ) : (() => {
                    const matches = salesQuotations.filter(
                      q => q.customerName.toLowerCase().includes(customerName.toLowerCase())
                    ).slice(0, 5);
                    if (matches.length === 0) {
                      return <p className="text-[11px] text-[#6E6A64]">No quotes yet for this shipper.</p>;
                    }
                    return matches.map(q => (
                      <div key={q.id} className="p-2 rounded bg-[#16263F] border border-[#1C2D4A] flex justify-between">
                        <span className="font-mono text-[#E88B2A]">{q.quoteNumber}</span>
                        <span className="font-mono text-[#F4EFE6]">${q.offeredRateUSD} ({q.stage})</span>
                      </div>
                    ));
                  })()}
                </div>
              </div>
            </div>
          )}

          {/* ══════════════════════════════════════════════════════════════════════
              SCREEN 3: PIPELINE ANALYTICS (8 CHARTS / DEPTH CARDS)
             ══════════════════════════════════════════════════════════════════════ */}
          {activeTab === 'analytics' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-5 space-y-3">
                  <h3 className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider flex items-center gap-2">
                    <BarChart2 className="w-4 h-4 text-[#E88B2A]" />
                    <span>Stage Funnel Conversion</span>
                  </h3>
                  <div className="space-y-2.5 text-xs">
                    {STAGES.map(s => {
                      const count = salesQuotations.filter(q => q.stage === s).length;
                      const pct = totalQuotes > 0 ? Math.round((count / totalQuotes) * 100) : 0;
                      return (
                        <div key={s} className="space-y-1">
                          <div className="flex justify-between font-semibold">
                            <span className="text-[#F4EFE6]">{s}</span>
                            <span className="font-mono text-amber-300">{count} quotes ({pct}%)</span>
                          </div>
                          <div className="w-full h-2 rounded-full bg-[#16263F] overflow-hidden">
                            <div
                              className={`h-full rounded-full ${s === 'Won' ? 'bg-emerald-500' : s === 'Lost' ? 'bg-rose-500' : 'bg-[#E88B2A]'}`}
                              style={{ width: `${Math.max(5, pct)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-5 space-y-3">
                  <h3 className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider flex items-center gap-2">
                    <Layers className="w-4 h-4 text-sky-400" />
                    <span>Corridor Margin &amp; Demand</span>
                  </h3>
                  <div className="space-y-2 text-xs">
                    {corridors.length === 0 && <p className="text-[11px] text-[#6E6A64]">No data yet</p>}
                    {corridors.map(c => (
                      <div key={c.lane} className="p-2.5 rounded-lg bg-[#16263F] border border-[#26395A] flex justify-between items-center">
                        <div>
                          <span className="font-bold text-[#F4EFE6] block">{c.lane}</span>
                          <span className="text-[10px] text-[#A8A299]">{c.quotes} {c.quotes === 1 ? 'quote' : 'quotes'} · {c.containers} containers</span>
                        </div>
                        <span className="font-mono font-bold text-emerald-400">₹{c.avgMarginINR.toLocaleString('en-IN')} avg</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4">
                  <h3 className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider mb-3 flex items-center gap-2">
                    <User className="w-4 h-4 text-emerald-400" />
                    <span>Salesperson Win-Rate</span>
                  </h3>
                  <div className="space-y-2 text-xs font-mono">
                    {salesStats.length === 0 && <p className="font-sans text-[11px] text-[#6E6A64]">No data yet</p>}
                    {salesStats.map(r => (
                      <div key={r.name} className="flex justify-between p-2 rounded bg-[#16263F]"><span className="font-sans text-[#F4EFE6]">{r.name}</span><span className="text-emerald-400 font-bold">{r.winRatePct === null ? '—' : `${r.winRatePct}%`} (${r.wonValueUSD.toLocaleString()})</span></div>
                    ))}
                  </div>
                </div>

                <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4">
                  <h3 className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider mb-3 flex items-center gap-2">
                    <Clock className="w-4 h-4 text-purple-400" />
                    <span>Velocity Per Stage</span>
                  </h3>
                  <div className="space-y-2 text-xs font-mono">
                    {isNewTenantWorkspace() && <p className="font-sans text-[11px] text-[#6E6A64]">No data yet</p>}
                    {!isNewTenantWorkspace() && <>
                    <div className="p-2 bg-[#16263F] rounded-lg flex justify-between"><span className="font-sans text-[#A8A299]">RFQ → Drafted</span><span className="text-[#F4EFE6] font-bold">0.6 Days</span></div>
                    <div className="p-2 bg-[#16263F] rounded-lg flex justify-between"><span className="font-sans text-[#A8A299]">Sent → Negotiating</span><span className="text-[#F4EFE6] font-bold">1.8 Days</span></div>
                    <div className="p-2 bg-[#16263F] rounded-lg flex justify-between"><span className="font-sans text-[#A8A299]">Neg → Won</span><span className="text-emerald-400 font-bold">1.8 Days</span></div>
                    </>}
                  </div>
                </div>

                <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4">
                  <h3 className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider mb-3">
                    Lost Reasons Breakdown
                  </h3>
                  <div className="space-y-2 text-xs font-mono">
                    {lostReasons.length === 0 && <p className="font-sans text-[11px] text-[#6E6A64]">No data yet</p>}
                    {lostReasons.map(r => (
                      <div key={r.reason} className="flex justify-between p-2 rounded bg-[#16263F]"><span className="font-sans text-[#A8A299]">{r.reason}</span><span className="text-rose-400 font-bold">{r.pct}%</span></div>
                    ))}
                  </div>
                </div>

                <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4">
                  <h3 className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider mb-3">
                    Forecast Close This Month
                  </h3>
                  <div className="space-y-1.5 font-mono text-xs">
                    <span className="text-2xl font-black text-emerald-400 block">
                      {wonQuotes + lostQuotes > 0 ? `₹${Math.round(totalPipelineValueINR * (winRate / 100)).toLocaleString('en-IN')}` : '—'}
                    </span>
                    <p className="font-sans text-[11px] text-[#A8A299]">
                      {wonQuotes + lostQuotes > 0 ? `Weighted by your own ${winRate}% win rate` : 'No won or lost quotes yet to base a forecast on'}
                    </p>
                  </div>
                </div>

                <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4">
                  <h3 className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider mb-3">
                    Carrier Buy-Side Benchmark
                  </h3>
                  <div className="space-y-2 text-xs font-mono">
                    {carrierStats.length === 0 && <p className="font-sans text-[11px] text-[#6E6A64]">No data yet</p>}
                    {carrierStats.map(c => (
                      <div key={c.carrier} className="flex justify-between p-2 rounded bg-[#16263F]"><span className="font-sans text-[#F4EFE6]">{c.carrier} avg margin</span><span className="text-emerald-400 font-bold">₹{c.avgMarginINR.toLocaleString('en-IN')} ({c.quotes})</span></div>
                    ))}
                  </div>
                </div>

                <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4">
                  <h3 className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider mb-3">
                    Container Mix Profitability
                  </h3>
                  <div className="space-y-2 text-xs font-mono">
                    {mixStats.length === 0 && <p className="font-sans text-[11px] text-[#6E6A64]">No data yet</p>}
                    {mixStats.map(m => (
                      <div key={m.type} className="flex justify-between p-2 rounded bg-[#16263F]"><span className="font-sans text-[#F4EFE6]">{m.type}</span><span className="text-[#E88B2A] font-bold">₹{m.avgMarginINR.toLocaleString('en-IN')} avg</span></div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Inline Add Trade Party Modal */}
      <QuickTradePartyModal
        key={partyModalOpen ? partyModalRole : 'closed'}
        isOpen={partyModalOpen}
        onClose={() => setPartyModalOpen(false)}
        defaultType={partyModalRole}
        addParty={addParty}
        onPartyCreated={created => {
          if (created.type === 'Shipper') {
            handleSelectShipperParty(created);
          } else {
            handleSelectConsigneeParty(created);
          }
          showToast('success', 'Trade Party Created', `${created.name} added to CRM and selected on quote.`);
        }}
      />

      {/* Step 12: WhatsApp Dispatch Modal */}
      {waModalQuote && (
        <WhatsAppPreviewModal
          isOpen={Boolean(waModalQuote)}
          onClose={() => setWaModalQuote(null)}
          recipientName={waModalQuote.shipperContact?.name || waModalQuote.customerName}
          phoneNumber={waModalQuote.shipperContact?.phone || parties.find(p => p.id === waModalQuote.customerId)?.phone || ''}
          shipmentId={waModalQuote.quoteNumber}
          docTitle={`${waModalQuote.quoteNumber.replace(/\//g, '-')}.pdf`}
          defaultMessage={
            `Dear ${waModalQuote.shipperContact?.name || waModalQuote.customerName}, please find Quotation *${waModalQuote.quoteNumber}* ` +
            `(${getPortDisplayName(waModalQuote.pol)} -> ${getPortDisplayName(waModalQuote.pod)}, ${formatEquipmentSummary(waModalQuote)}). ` +
            `Offer Value: ₹${getCanonicalQuoteTotals(waModalQuote).totalSellINR.toLocaleString('en-IN')}. ` +
            `Valid Until: ${formatDateStandard(waModalQuote.validTill)}.${getPrimaryBankAccount(firmDetails)?.upiId ? ` Booking advance UPI: ${getPrimaryBankAccount(firmDetails)!.upiId}.` : ''}`
          }
        />
      )}

      {/* Step 12: Email Dispatch Modal */}
      {emailModalQuote && (
        <Modal isOpen={Boolean(emailModalQuote)} onClose={() => setEmailModalQuote(null)} title={`Email Quotation — ${emailModalQuote.quoteNumber}`} maxWidth="lg">
          <form onSubmit={handleOpenQuoteEmail} className="space-y-3 text-xs">
            <div className="rounded-lg border border-sky-800 bg-sky-950/30 text-sky-200 p-2 text-[11px]">Nothing is sent by the app. "Open in mail app" fills your email with this draft — attach the PDF and send it yourself.</div>
            <div>
              <label className="text-[#A8A299] block mb-1">Recipient Email *</label>
              <input
                type="email"
                required
                value={emailTo}
                onChange={e => setEmailTo(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
              />
            </div>
            <div>
              <label className="text-[#A8A299] block mb-1">Subject *</label>
              <input
                type="text"
                required
                value={emailSubject}
                onChange={e => setEmailSubject(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
              />
            </div>
            <div>
              <label className="text-[#A8A299] block mb-1">Offer Summary &amp; PDF Attachment Note</label>
              <textarea
                rows={8}
                value={emailBody}
                onChange={e => setEmailBody(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 font-mono text-[11px] text-[#F4EFE6]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#1C2D4A]">
              <button
                type="button"
                onClick={() => setEmailModalQuote(null)}
                className="px-4 py-2 rounded-lg bg-[#16263F] text-[#A8A299]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCopyQuoteEmail}
                className="px-4 py-2 rounded-lg bg-[#16263F] border border-[#26395A] text-[#F4EFE6] font-semibold"
              >
                Copy text
              </button>
              <button
                type="submit"
                disabled={!emailTo.trim()}
                className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-600 text-slate-950 font-bold flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Send className="w-3.5 h-3.5" /> Open in mail app
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};
