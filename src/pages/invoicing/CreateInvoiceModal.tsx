import { mainHblOfJob } from '../../lib/jobHbl';
import { invoiceVgmWeightText } from '../../lib/invoicePrintView';
import React, { useState, useEffect, useMemo } from 'react';
import { quickAddRate } from '../../lib/invoiceQuickAdd';
import { creditDaysFor, creditTermsText, dueDateFor, invoiceDefaultTerms } from '../../lib/invoiceDue';
import { chargeMasterSac, linesMissingSac, resolveLineSac, SAC_MISSING } from '../../lib/sacCode';
import { useApp } from '../../context/AppContext';
import { usePermission } from '../../utils/usePermission';
import { Modal } from '../../components/common/Modal';
import { Invoice, InvoiceLineItem } from '../../types';
import { amountInWordsINR, formatINR } from '../../utils/formatters';
import { buildRouteChargeDescription, chargeMasterMissingText, invoiceChargeMasterProblems, jobChargeGst, lineAfterRegimeChange, lineChargeGst, validateInvoiceGstOverrides } from '../../utils/invoiceUtils';
import { INDIAN_STATES, formatPlaceOfSupply, extractStateCode, suggestTaxRegime, gstRegimeWarning } from '../../lib/gstCompliance';
import { validateGSTIN } from '../../utils/validators';
import { addDaysFormatted, formatDateStandard, getCurrentFinancialYear, getSystemDate, getSystemDateISO } from '../../utils/systemClock';
import { computeInvoiceVsPlannedRevenue, getEffectiveJobRoe } from '../../lib/jobPnl';
import { makeRateFor } from '../../lib/moneyFacts';
import { companyRateOn, noRateMessage, INVOICE_LINE_CURRENCIES } from '../../lib/exchangeRates';
import { isImportJob, isIndianCountry, isIndianParty, partyBillingProfile, defaultBillToPartyIds, taxIdLabel } from '../../lib/importBilling';
import { creditPosition } from '../../lib/creditHold';
import type { DdInvoiceDraft } from '../../lib/ddInvoice';
import { invoiceLineFromCharge, unitForBasis } from '../../lib/chargeBasis';
import { priceLinesFor, priceContextOfJob, fillableLines, fillText } from '../../lib/priceFinder';
import { FilledNote } from '../../components/common/FilledNote';
import { Plus, Trash2, Ship, Building2, Landmark, FileText, RefreshCw, AlertTriangle } from 'lucide-react';
import { chargeIsBilled, pullableJobCharges } from '../../lib/jobChargeBilling';
import { newRecordId } from '../../lib/recordIds';

interface CreateInvoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Fix 9 C15: a D&D invoice drafted from the D&D clock (job, bill-to and day x rate lines prefilled; all editable) */
  ddDraft?: DdInvoiceDraft | null;
  /** Fix 15b S1 / F2: open on this job (the job's own bill-to and its unbilled sell charges, as when the job is picked) */
  jobId?: string | null;
}


const QUICK_CHARGE_PRESETS: Array<{
  label: string;
  hsnSacCode: string;
  description: string;
  subDescription: string;
  currency: 'USD' | 'INR';
  rate: number;
  unit: string;
}> = [
  // Fix 11 F2: the SAC and GST % of a quick-add line come from the company's Charge Master (none is assumed here)
  { label: '+ Ocean Freight (USD)', hsnSacCode: '', description: 'Ocean Freight', subDescription: "FCL · Prepaid", currency: 'USD', rate: 0, unit: 'CNTR' },
  { label: '+ BAF Surcharge (USD)', hsnSacCode: '', description: 'Bunker Adjustment Factor (BAF)', subDescription: 'Carrier surcharge', currency: 'USD', rate: 0, unit: 'CNTR' },
  { label: '+ Origin THC (INR)', hsnSacCode: '', description: 'Terminal Handling Charge — Origin', subDescription: 'Port Terminal', currency: 'INR', rate: 0, unit: 'CNTR' },
  { label: '+ Doc / BL Fee (INR)', hsnSacCode: '', description: 'Documentation Charges', subDescription: 'House BL issuance, manifest filing, LEO coordination', currency: 'INR', rate: 0, unit: 'BL' },
  { label: '+ Seal Charges (INR)', hsnSacCode: '', description: 'Seal Charges', subDescription: 'Line seal + bolt seal', currency: 'INR', rate: 0, unit: 'SET' },
  { label: '+ Inland Transport (INR)', hsnSacCode: '', description: 'Container Transportation', subDescription: 'Factory to Port CFS trailer movement', currency: 'INR', rate: 0, unit: 'TRIP' },
  { label: '+ CFS Handling (INR)', hsnSacCode: '', description: 'CFS Handling & Stuffing', subDescription: 'CFS tariff handling charges', currency: 'INR', rate: 0, unit: 'CNTR' }
];

const buildInitialLine = (partial?: Partial<InvoiceLineItem>): InvoiceLineItem => {
  const qty = partial?.quantity ?? 1;
  const rate = partial?.rate ?? 0;
  const amount = Number((qty * rate).toFixed(2));
  // Fix 11 F2: a new line has no GST % until its charge is found in the Charge Master
  const gstRate = partial?.gstRate ?? 0;
  const gstAmount = Number(((amount * gstRate) / 100).toFixed(2));
  return {
    id: partial?.id || newRecordId('li'),
    // Fix 9 D11: no made-up SAC; a blank line stays blank until the Charge Master or the user gives one
    hsnSacCode: partial?.hsnSacCode ?? '',
    description: partial?.description || '',
    subDescription: partial?.subDescription || '',
    quantity: qty,
    unit: partial?.unit || 'Job',
    rate,
    currency: partial?.currency || 'INR',
    amount,
    gstRate,
    gstAmount,
    totalAmount: Number((amount + gstAmount).toFixed(2)),
    // Fix 10 D4: GST treatment carried from the Charge Master line (optional)
    sacCode: partial?.sacCode,
    rcm: partial?.rcm,
    itc: partial?.itc,
    taxTreatment: partial?.taxTreatment,
    // Fix 11 D13: the job charge this line came from
    ...(partial?.sourceChargeId ? { sourceChargeId: partial.sourceChargeId } : {}),
  };
};

export const CreateInvoiceModal: React.FC<CreateInvoiceModalProps> = ({ isOpen, onClose, ddDraft, jobId }) => {
  const { addInvoice, addAuditLog, parties, shipments, hbls, invoices, openingBalances, chargeMaster, numberingConfig, ensureNumberingPrefix, previewDocNumber, setActivePrintDoc, firmDetails, showToast, currentUser, exchangeRates, vgmDeclarations, salesQuotations, quoteLaneTemplates, tariffRates, customerRates, srrs } = useApp();
  const perm = usePermission();
  // Fix 11 D13: already-invoiced job charges are left out unless the user asks for them (a supplementary invoice)
  const [showBilledCharges, setShowBilledCharges] = useState(false);
  const lastJobRef = React.useRef('');

  const today = getSystemDate();
  const todayDisplay = formatDateStandard(today).replace(/-/g, ' ');
  const dueDisplay = addDaysFormatted(today, 14).replace(/-/g, ' ');

  const previewPrefix = (numberingConfig.invoicePrefix || 'DOC').replace(/\/+$/, '');
  const previewFy = getCurrentFinancialYear(today);
  // B1: no '24'/'Gujarat' fallback — the company's own GSTIN gives the state; blank when it has none (issuing is blocked).
  const firmGstinValid = validateGSTIN(firmDetails?.gstin || '').isValid;
  const firmStateCode = firmGstinValid ? firmDetails!.gstin!.slice(0, 2) : '';

  // 1. Invoice Metadata (Editable)
  const [invoiceType, setInvoiceType] = useState<Invoice['invoiceType']>('Tax Invoice');
  // B6: issuing needs Finance / Super Admin — show the save buttons disabled with the reason, never fail after the click.
  const issueBlockedReason = invoiceType === 'Credit Note' ? perm.why('creditNote.create') : perm.why('invoice.issue');
  const [copyLabel, setCopyLabel] = useState('ORIGINAL FOR RECIPIENT');
  const [invoiceDate, setInvoiceDate] = useState(todayDisplay);
  // C11: the series year follows the invoice date (same function that hands out the number on save; CNs have their own series)
  // Fix 11 B6 / F2: each document type has its own series; this is a hint only (the server gives the real number on save)
  const invoiceSeries = invoiceType === 'Credit Note' ? 'CREDIT_NOTE' : invoiceType === 'Debit Note' ? 'DEBIT_NOTE' : invoiceType === 'Proforma' ? 'PROFORMA' : 'INVOICE';
  const previewNumber = previewDocNumber(invoiceSeries, invoiceDate);
  const [invoiceNumber, setInvoiceNumber] = useState(previewNumber);
  const [numberTouched, setNumberTouched] = useState(false);
  const [gstOverrideError, setGstOverrideError] = useState<string | null>(null);
  // Fix 9 D19: due date = invoice date + credit days (party, else company default, else 0) until the user types one
  const [creditDays, setCreditDays] = useState<number>(() => creditDaysFor(null, firmDetails as any));
  const [dueTouched, setDueTouched] = useState(false);
  const [dueDate, setDueDate] = useState(() => dueDateFor(todayDisplay, creditDaysFor(null, firmDetails as any)) || dueDisplay);
  const [placeOfSupply, setPlaceOfSupply] = useState(firmStateCode ? formatPlaceOfSupply(firmStateCode, firmDetails?.state || '') : '');
  const [isReverseCharge, setIsReverseCharge] = useState(false);
  const [taxRegime, setTaxRegime] = useState<'INTRA' | 'INTER' | 'EXPORT_LUT'>('INTRA');
  // B1: the GST treatment is suggested from the place of supply until the user overrides it with the buttons.
  const [gstRegimeTouched, setGstRegimeTouched] = useState(false);
  const [gstWarnConfirmed, setGstWarnConfirmed] = useState(false);
  const [gstOverrideReason, setGstOverrideReason] = useState('');
  // A5 / D1: the USD rate comes from Settings > Exchange Rates (company rate for the invoice date).
  // No silent 84.25 default — when the table has no rate the box stays empty (0) and the save is blocked.
  const [exchangeRate, setExchangeRate] = useState<number>(() => companyRateOn(exchangeRates, 'USD', getSystemDateISO(today)) || 0);
  const [fxTouched, setFxTouched] = useState(false);
  const [exchangeRateRefDate, setExchangeRateRefDate] = useState(todayDisplay);
  // Keep the rate in step with the invoice date and the table until the user types over it.
  useEffect(() => {
    if (fxTouched) return;
    const rate = companyRateOn(exchangeRates, 'USD', getSystemDateISO(invoiceDate));
    if (rate && rate > 0) {
      setExchangeRate(rate);
      setExchangeRateRefDate(invoiceDate);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoiceDate, exchangeRates, fxTouched]);
  const [autoRoundOff, setAutoRoundOff] = useState(true);
  const [paymentTermsLabel, setPaymentTermsLabel] = useState(() => creditTermsText(creditDaysFor(null, firmDetails as any)));
  useEffect(() => {
    setPaymentTermsLabel(creditTermsText(creditDays));
    if (dueTouched) return;
    const next = dueDateFor(invoiceDate, creditDays);
    if (next) setDueDate(next);
  }, [invoiceDate, creditDays, dueTouched]);
  const [lutArn, setLutArn] = useState(firmDetails?.lutNumber || '');

  // 2. Bill To (Clean Empty Default — Select Party or Shipment Job)
  const [selectedPartyId, setSelectedPartyId] = useState('');
  // R1: once the user picks or types a Bill To, choosing a job never overwrites it
  const [billToTouched, setBillToTouched] = useState(false);
  const [shipToTouched, setShipToTouched] = useState(false);
  const [billToPartyName, setBillToPartyName] = useState('');
  const [billToAddress, setBillToAddress] = useState('');
  const [billToAttn, setBillToAttn] = useState('');
  const [billToGstin, setBillToGstin] = useState('');
  const [billToStateCode, setBillToStateCode] = useState('');
  const [billToState, setBillToState] = useState('');
  const [billToPan, setBillToPan] = useState('');
  // A1: the country of the billed party decides the place of supply (outside India = 96 Other Country, IGST / zero-rated)
  const [billToCountry, setBillToCountry] = useState('India');
  const [billToVatId, setBillToVatId] = useState('');
  const billToForeign = !isIndianCountry(billToCountry) && !/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(billToGstin.trim().toUpperCase());

  // B1: suggest the GST treatment from the place of supply (company state vs bill-to state/country) until the user
  // overrides it with the regime buttons. The buttons stay as the override; nothing is forced.
  useEffect(() => {
    if (gstRegimeTouched) return;
    const suggestion = suggestTaxRegime({ firmStateCode, foreign: billToForeign, billToStateCode });
    if (suggestion && suggestion !== taxRegime) setTaxRegime(suggestion);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [billToForeign, billToStateCode, firmStateCode, gstRegimeTouched]);
  // Re-arm the confirm when the treatment or the bill-to changes, so a new mismatch is re-checked.
  useEffect(() => { setGstWarnConfirmed(false); }, [taxRegime, billToForeign, billToStateCode]);

  // 3. Ship To / Consignee (Clean Empty Default)
  const [selectedShipToId, setSelectedShipToId] = useState('');
  const [shipToPartyName, setShipToPartyName] = useState('');
  const [shipToAddress, setShipToAddress] = useState('');
  const [shipToAttn, setShipToAttn] = useState('');
  const [shipToVatId, setShipToVatId] = useState('');
  const [shipToCountry, setShipToCountry] = useState('');
  const [shipToEori, setShipToEori] = useState('');

  // 4. Shipment & Voyage Particulars (Clean Empty Default)
  const [selectedShipmentId, setSelectedShipmentId] = useState('');
  const [shipmentJobNo, setShipmentJobNo] = useState('');
  const [houseBlNo, setHouseBlNo] = useState('');
  const [masterBlNo, setMasterBlNo] = useState('');
  const [containerInfo, setContainerInfo] = useState('');
  const [vesselVoyage, setVesselVoyage] = useState('');
  const [etdDate, setEtdDate] = useState('');
  const [polName, setPolName] = useState('');
  const [podName, setPodName] = useState('');
  const [etaDate, setEtaDate] = useState('');
  const [cargoDescription, setCargoDescription] = useState('');
  const [grossWeight, setGrossWeight] = useState('');
  const [referenceNo, setReferenceNo] = useState('');
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);
  const [overBillingReason, setOverBillingReason] = useState('');
  // Fix 9 D11: the first Issue with a line that has no SAC only warns; the second click issues
  const [sacWarned, setSacWarned] = useState(false);

  // 5. Line Items (100% Editable — Start with one clean row)
  const [lineItems, setLineItems] = useState<InvoiceLineItem[]>([
    buildInitialLine({
      hsnSacCode: '',
      description: '',
      subDescription: '',
      quantity: 1,
      unit: 'CNTR',
      rate: 0,
      currency: 'INR',
      gstRate: 0
    })
  ]);

  // 6. Bank Details & Payment Terms & IRN (Editable — Derived strictly from Firm Settings)
  const primaryBank = firmDetails?.bankAccounts?.find(b => b.isPrimary) || firmDetails?.bankAccounts?.[0];
  const [bankAccountName, setBankAccountName] = useState(firmDetails?.legalName || firmDetails?.tradeName || '');
  const [bankAccountNumber, setBankAccountNumber] = useState(primaryBank?.accountNumber || '');
  const [bankName, setBankName] = useState(primaryBank ? `${primaryBank.bankName}${primaryBank.branch ? `, ${primaryBank.branch}` : ''}` : '');
  const [bankIfsc, setBankIfsc] = useState(primaryBank?.ifsc || '');
  const [bankSwift, setBankSwift] = useState(primaryBank?.swift || '');
  const [bankUpi, setBankUpi] = useState(primaryBank?.upiId || '');
  // A5: the "freight in USD settled at RBI rate" term and exchange rate line appear only when a line is in foreign currency
  const defaultTermsText = (hasUsd: boolean) =>
    invoiceDefaultTerms({ creditDays, usdRate: hasUsd ? Number(exchangeRate) || 0 : 0, rateDate: exchangeRateRefDate }).join('\n');
  const [termsText, setTermsText] = useState(() => defaultTermsText(false));
  const [termsTouched, setTermsTouched] = useState(false);
  const [irnNumber, setIrnNumber] = useState('');
  const [ackNumber, setAckNumber] = useState('');

  // C11: keep the invoice number tracking the preview when the user hasn't typed their own (type / date changes update it).
  useEffect(() => {
    if (isOpen && !numberTouched) setInvoiceNumber(previewNumber);
  }, [previewNumber, isOpen, numberTouched]);

  useEffect(() => {
    if (isOpen) {
      setNumberTouched(false);
      setInvoiceNumber(previewNumber);
      setBankAccountName(firmDetails?.legalName || firmDetails?.tradeName || '');
      setBankAccountNumber(primaryBank?.accountNumber || '');
      setBankName(primaryBank ? `${primaryBank.bankName}${primaryBank.branch ? `, ${primaryBank.branch}` : ''}` : '');
      setBankIfsc(primaryBank?.ifsc || '');
      setBankSwift(primaryBank?.swift || '');
      setBankUpi(primaryBank?.upiId || '');
      setLutArn(firmDetails?.lutNumber || '');
      setConfirmDuplicate(false);
    }
    // C11: previewNumber is NOT a dependency here — a date change must not reset the bank/LUT fields; the number is synced by its own effect above.
  }, [isOpen, firmDetails?.legalName, firmDetails?.tradeName, firmDetails?.lutNumber, primaryBank?.accountNumber]);

  const applyCustomerParty = (partyId: string, fromJob = false) => {
    setSelectedPartyId(partyId);
    if (!fromJob) setBillToTouched(true);
    const found = parties.find(p => p.id === partyId);
    if (!found) return;
    // R1: state code, place of supply and CGST+SGST / IGST follow the bill-to party. A foreign party gets no Indian state code.
    const profile = partyBillingProfile(found, firmStateCode, firmDetails?.state || '');
    setBillToPartyName(found.name);
    setBillToAddress(found.address || '');
    setBillToAttn(found.primaryContactName ? found.primaryContactName : '');
    // A1: GSTIN only for an Indian party; a foreign party's tax id / VAT goes in its own field
    setBillToGstin(profile.indian ? (found.gstin || '') : '');
    setBillToVatId(profile.indian ? '' : (found.vatTaxId || ''));
    setBillToCountry(profile.indian ? 'India' : (found.country || ''));
    setBillToStateCode(profile.stateCode);
    setBillToState(profile.stateName);
    setBillToPan(profile.indian ? (found.pan || (found.gstin ? found.gstin.slice(2, 12) : '')) : '');
    setPlaceOfSupply(profile.placeOfSupply);
    setTaxRegime(profile.regime);
    setCreditDays(creditDaysFor(found, firmDetails as any));
  };

  const applyShipToParty = (partyId: string, fromJob = false) => {
    setSelectedShipToId(partyId);
    if (!fromJob) setShipToTouched(true);
    const found = parties.find(p => p.id === partyId);
    if (!found) return;
    const indian = isIndianParty(found);
    setShipToPartyName(found.name);
    setShipToAddress(found.address || '');
    setShipToAttn(found.primaryContactName || '');
    // R1: an Indian party's tax id is its GSTIN (no EORI); a foreign party keeps VAT ID / EORI
    setShipToVatId(indian ? (found.gstin || '') : (found.vatTaxId || ''));
    setShipToEori(indian ? '' : shipToEori);
    setShipToCountry(found.country || (indian ? 'India' : ''));
  };

  // A1: typing the country / GSTIN / state of the Bill To keeps place of supply and the tax split in step with it
  const refreshBillToProfile = (patch: { country?: string; gstin?: string; state?: string }) => {
    const country = patch.country ?? billToCountry;
    const gstin = patch.gstin ?? billToGstin;
    const state = patch.state ?? billToState;
    const profile = partyBillingProfile({ name: billToPartyName || 'x', country, gstin, state }, firmStateCode, firmDetails?.state || '');
    setBillToStateCode(profile.stateCode);
    if (profile.indian) setBillToState(patch.state !== undefined ? patch.state : profile.stateName);
    else setBillToState('');
    setPlaceOfSupply(profile.placeOfSupply);
    setTaxRegime(prev => (profile.indian ? (prev === 'EXPORT_LUT' && profile.regime !== 'EXPORT_LUT' ? prev : profile.regime) : 'EXPORT_LUT'));
  };

  const [laneFill, setLaneFill] = useState<{ text: string; undo: () => void } | null>(null);
  const applyShipmentDetails = (shipmentId: string, showBilledArg?: boolean) => {
    setSelectedShipmentId(shipmentId);
    setConfirmDuplicate(false);
    const found = shipments.find(s => s.id === shipmentId);
    if (!found) return;
    setShipmentJobNo(found.id);
    const linkedHbl = mainHblOfJob(hbls, found);
    setHouseBlNo(found.hblNo || linkedHbl?.hblNumber || '');
    setMasterBlNo(found.mblNo || linkedHbl?.mblNumber || '');
    setContainerInfo(
      found.containers?.length
        ? found.containers.map(c => `${c.containerNumber} / ${c.equipmentType}`).join(', ')
        : ''
    );
    setVesselVoyage(`${found.vesselName} / ${found.voyageNumber}`);
    setEtdDate(found.etd || todayDisplay);
    setPolName(`${found.polCode || ''} · ${found.polName.replace(/\s*\([^)]*\)/g, '')}`.replace(/^\s*·\s*/, ''));
    setPodName(`${found.podCode || ''} · ${found.podName.replace(/\s*\([^)]*\)/g, '')}`.replace(/^\s*·\s*/, ''));
    setEtaDate(found.eta || '');
    setCargoDescription(found.cargoDescription || '');
    setGrossWeight(found.grossWeight ? `${found.grossWeight.toLocaleString('en-IN')} KG` : '');
    setReferenceNo(found.referenceNo || found.id);
    // A saved job keeps its own rate (R-g); only then do we treat the rate as set by the user.
    if (found.roe || found.exchangeRate) {
      setExchangeRate(getEffectiveJobRoe(found, companyRateOn(exchangeRates, 'USD', getSystemDateISO(invoiceDate)) || 0));
      setFxTouched(true);
    }

    // R1: on an import job the Indian consignee is billed (never the overseas shipper); an export bills the shipper.
    // A Bill To the user already picked or typed is never overwritten by choosing a job.
    const defaults = defaultBillToPartyIds(found);
    if (defaults.billToId && !billToTouched && !billToPartyName.trim()) applyCustomerParty(defaults.billToId, true);
    if (defaults.shipToId && !shipToTouched && !shipToPartyName.trim()) applyShipToParty(defaults.shipToId, true);
    // Fix 14 T5: the tax treatment follows who is billed (applyCustomerParty), not the direction of the job: an Indian
    // shipper pays GST on an export job too. It used to be set to "LUT" here, so freight arrived at 0% and was then refused.

    // Pull sell charges directly from shipment job (I8) using Charge Master GST rules (I2, X1, INV3)
    lastJobRef.current = found.id;
    // Fix 11 D13: only the charges no live invoice has billed yet (all of them with "Show already-invoiced charges")
    const allSell = pullableJobCharges(found.charges, invoices as any[], showBilledArg ?? showBilledCharges).filter(c => (c.sellRate ?? c.amount ?? 0) > 0);
    const skippedBilled = (found.charges || []).filter(c => !c.isCost && chargeIsBilled(c, invoices as any[])).length;
    if (!ddDraft && !(showBilledArg ?? showBilledCharges) && skippedBilled > 0 && allSell.length === 0) {
      showToast('info', 'Nothing left to bill', `Every sell charge on ${found.id} is already on an invoice. Tick "Show already-invoiced charges" for a supplementary invoice.`);
    }
    // Fix 11 C8: a charge in a currency other than INR / USD is converted at the company rate for the invoice date (an
    // invoice line is INR or USD); with no rate it is not pulled, and the user is told which rate to add
    const chargeCcy = (c: any) => String(c.sellCurrency ?? c.currency ?? 'INR').toUpperCase();
    const otherRate = (ccy: string) => companyRateOn(exchangeRates, ccy, getSystemDateISO(invoiceDate)) || 0;
    const noRate = [...new Set(allSell.map(chargeCcy).filter(c => c !== 'INR' && c !== 'USD' && !(otherRate(c) > 0)))];
    if (noRate.length > 0) showToast('warning', 'Rate not set', `${noRate.join(', ')} charges were not pulled: add the ${noRate.join(' / ')} rate in Settings > Exchange Rates.`);
    const sellCharges = allSell.filter(c => !noRate.includes(chargeCcy(c)));
    if (sellCharges.length > 0) {
      const fx = getEffectiveJobRoe(found, Number(exchangeRate) || 0);
      const pulledLines: InvoiceLineItem[] = sellCharges.map((ch, idx) => {
        const resolved = jobChargeGst(ch as any, chargeMaster, taxRegime === 'EXPORT_LUT');
        const rawCcy = chargeCcy(ch);
        const ccy: 'USD' | 'INR' = rawCcy === 'USD' ? 'USD' : 'INR';
        const convRate = rawCcy !== 'INR' && rawCcy !== 'USD' ? otherRate(rawCcy) : 1;
        // Fix 9 C17: a line with a basis brings its own quantity and rate ("3 x 40' @ 1,200" -> qty 3, rate 1,200); old lines keep today's rule
        const fromCharge = invoiceLineFromCharge(ch, found.containerCount || found.containers?.length || 1);
        const chUnit = fromCharge.unit;
        const qty = fromCharge.quantity;
        const unitRate = Math.round(fromCharge.rate * convRate * 100) / 100;
        // P1: the route is printed once (in the voyage strip), so the line carries only the charge name
        const builtDesc = (ch.chargeName || ch.chargeCode || 'Freight Charge').trim();
        return buildInitialLine({
          id: newRecordId('li'),
          sourceChargeId: ch.id,
          // Fix 9 D11: the job charge's own SAC, else the Charge Master SAC, else blank ("SAC missing")
          hsnSacCode: String((ch as any).sacCode || '').trim() || resolved.sacCode || resolveLineSac({ chargeCode: ch.chargeCode, description: ch.chargeName }, chargeMaster),
          description: builtDesc,
          subDescription: `Job ${found.id}${ccy === 'USD' ? ` (ROE ₹${fx})` : ''}${convRate !== 1 ? ` (${rawCcy} ${fromCharge.rate} @ ₹${convRate})` : ''}`.trim(),
          quantity: qty,
          unit: chUnit,
          rate: unitRate,
          currency: ccy,
          gstRate: resolved.gstRate,
          rcm: resolved.rcm,
          itc: resolved.itc,
          taxTreatment: resolved.taxTreatment
        });
      });
      setLineItems(pulledLines);
    } else if (!ddDraft && skippedBilled === 0 && !(found.charges || []).some(c => !c.isCost)) {
      // Fix 15b E3 / Fix 16 1.5: a job with no sell charges at all, on an empty invoice: the one price finder fills the
      // lines (rate request, customer rate, tariff, then the lane's last jobs; sell only); Undo. Nothing without a price.
      const blank = lineItems.every(l => !String(l.description || '').trim() && !(Number(l.rate) > 0));
      const hblCount = hbls.filter(h => h.shipmentId === found.id && !(h as any).deletedAt).length;
      const ctx = priceContextOfJob(found, hblCount, getSystemDateISO());
      const lines = blank ? fillableLines(priceLinesFor(ctx, { tariffRates, customerRates, chargeMaster, srrs: srrs as any[], shipments: shipments.filter(j => j.id !== found.id) as any[], quotes: salesQuotations as any[], templates: quoteLaneTemplates as any[], today: getSystemDateISO() })).filter(l => !l.isCost) : [];
      const usable = lines.filter(l => l.currency === 'INR' || l.currency === 'USD' || otherRate(l.currency) > 0);
      const rows: InvoiceLineItem[] = usable.map(l => {
        const resolved = jobChargeGst({ chargeCode: l.chargeCode, chargeName: l.name } as any, chargeMaster, taxRegime === 'EXPORT_LUT');
        const convRate = l.currency !== 'INR' && l.currency !== 'USD' ? otherRate(l.currency) : 1;
        const unitRate = l.minApplied ? Number(l.amount) : Number(l.rate);
        return buildInitialLine({
          id: newRecordId('li'),
          hsnSacCode: resolved.sacCode || l.sacCode || resolveLineSac({ chargeCode: l.chargeCode, description: l.name }, chargeMaster),
          description: l.name || l.chargeCode, subDescription: `Job ${found.id} · ${l.sourceLabel}${convRate !== 1 ? ` (${l.currency} ${unitRate} @ ₹${convRate})` : ''}`,
          quantity: l.minApplied ? 1 : l.quantity, unit: l.minApplied ? 'SHPT' : unitForBasis(l.basis),
          rate: Math.round(unitRate * convRate * 100) / 100, currency: l.currency === 'USD' ? 'USD' : 'INR',
          gstRate: resolved.gstRate, rcm: resolved.rcm, itc: resolved.itc, taxTreatment: resolved.taxTreatment,
        });
      });
      if (rows.length) {
        const before = lineItems;
        setLineItems(rows);
        setLaneFill({ text: fillText(ctx, usable), undo: () => { setLineItems(prev => (prev === rows ? before : prev)); setLaneFill(null); } });
      }
    }
  };

  // Fix 9 C15: a D&D draft fills the job, the bill-to (consignee on an import, shipper on an export) and one line per tariff band.
  // The tax regime follows the billed party (D&D is a domestic service even on an export job). Everything stays editable.
  const ddApplied = React.useRef(false);
  useEffect(() => {
    if (!isOpen || !ddDraft || ddApplied.current) return;
    ddApplied.current = true;
    applyShipmentDetails(ddDraft.shipmentId);
    if (ddDraft.billToPartyId && parties.some(p => p.id === ddDraft.billToPartyId)) applyCustomerParty(ddDraft.billToPartyId, true);
    else if (ddDraft.billToName) setBillToPartyName(ddDraft.billToName);
    setContainerInfo(ddDraft.containerNumber);
    setLineItems(ddDraft.lines.map((l, idx) => {
      const built = buildInitialLine({ ...l, id: `dd-li-${idx}-${Date.now()}` });
      // buildInitialLine fills a blank SAC with a default code: a D&D line with no SAC in Charge Master stays blank ("SAC missing")
      return { ...built, hsnSacCode: l.hsnSacCode };
    }));
    setConfirmDuplicate(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, ddDraft]);

  // Fix 15b S1 / F2: opened on a job = the person picked that job in the form (nothing else is filled, nothing saved)
  const jobApplied = React.useRef(false);
  useEffect(() => {
    if (!isOpen || !jobId || ddDraft || jobApplied.current) return;
    jobApplied.current = true;
    applyShipmentDetails(jobId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, jobId]);

  const updateLineItem = (idx: number, field: keyof InvoiceLineItem, value: any) => {
    setLineItems(prev => {
      const copy = [...prev];
      const item = { ...copy[idx], [field]: value };
      // Fix 11 F2: a charge typed or picked is looked up in the Charge Master (its SAC and GST %); nothing is guessed
      if (field === 'description') {
        const cm = lineChargeGst({ description: String(value || ''), hsnSacCode: '' }, chargeMaster, taxRegime === 'EXPORT_LUT');
        if (cm.found) {
          item.gstRate = cm.gstRate;
          if (!String(copy[idx].hsnSacCode || '').trim()) item.hsnSacCode = cm.sacCode;
          item.rcm = cm.rcm; item.itc = cm.itc; item.taxTreatment = cm.taxTreatment;
        }
      }
      const qty = Math.max(0, Number(item.quantity) || 0);
      const rate = Math.max(0, Number(item.rate) || 0);
      const gstRate = Math.max(0, Number(item.gstRate) || 0);
      const amount = Number((qty * rate).toFixed(2));
      const gstAmount = Number(((amount * gstRate) / 100).toFixed(2));
      copy[idx] = {
        ...item,
        quantity: qty,
        rate,
        gstRate: Number(item.gstRate) || 0,
        amount,
        gstAmount,
        totalAmount: Number((amount + gstAmount).toFixed(2))
      };
      return copy;
    });
  };

  const addNewLineItem = (preset?: (typeof QUICK_CHARGE_PRESETS)[number]) => {
    const dynamicDesc = preset?.description || '';
    // Fix 9 E16: the rate comes from the job's charge, else the Charge Master, else it is left empty
    const quick = preset ? quickAddRate(dynamicDesc, shipments.find(s => s.id === shipmentJobNo.trim()), chargeMaster as any[]) : null;
    const cmGst = preset ? lineChargeGst({ description: dynamicDesc, hsnSacCode: '' }, chargeMaster, taxRegime === 'EXPORT_LUT') : null;
    setLineItems(prev => [
      ...prev,
      buildInitialLine(
        preset
          ? {
              hsnSacCode: cmGst?.found ? cmGst.sacCode : '',
              description: dynamicDesc,
              subDescription: preset.subDescription,
              currency: quick?.currency || preset.currency,
              rate: quick && quick.rate > 0 ? quick.rate : 0,
              gstRate: cmGst?.found ? cmGst.gstRate : 0,
              unit: preset.unit
            }
          : {
              hsnSacCode: '',
              description: '',
              subDescription: '',
              currency: 'INR',
              rate: 0,
              gstRate: 0,
              unit: 'Job'
            }
      )
    ]);
  };

  // Fix 14 T5: LUT on or off re-rates the lines that still carry their Charge Master rate
  const lutBefore = React.useRef(taxRegime === 'EXPORT_LUT');
  useEffect(() => {
    const was = lutBefore.current, is = taxRegime === 'EXPORT_LUT';
    lutBefore.current = is;
    if (was !== is) setLineItems(prev => prev.map(l => lineAfterRegimeChange(l, chargeMaster, was, is)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taxRegime]);

  const removeLineItem = (idx: number) => {
    if (lineItems.length <= 1) {
      showToast('warning', 'At Least One Item Required', 'Keep at least one charge line on the invoice.');
      return;
    }
    setLineItems(prev => prev.filter((_, i) => i !== idx));
  };

  // Live financial summary matching PDF calculations — line-by-line GST for Export LUT + Domestic (I2, INV3)
  const totals = useMemo(() => {
    // A5: no silent default. When no rate is set USD lines convert at 0 here (clearly incomplete) and the save is blocked.
    const safeFx = Number(exchangeRate) > 0 ? Number(exchangeRate) : 0;
    const usdSubtotal = Number(
      lineItems.filter(l => l.currency === 'USD').reduce((sum, l) => sum + (l.amount || 0), 0).toFixed(2)
    );
    const usdInInrSubtotal = Number((usdSubtotal * safeFx).toFixed(2));
    const inrSubtotal = Number(
      lineItems.filter(l => l.currency !== 'USD').reduce((sum, l) => sum + (l.amount || 0), 0).toFixed(2)
    );
    const taxableValueINR = Number((usdInInrSubtotal + inrSubtotal).toFixed(2));

    // Fix 11 F2: GST is always per line, at the line's Charge Master rate (the "flat 18% on everything" mode is removed)
    const totalTaxINR = Number(
      lineItems
        .reduce((sum, l) => {
          const lineInr = l.currency === 'USD' ? l.amount * safeFx : l.amount;
          return sum + (lineInr * (l.gstRate || 0)) / 100;
        }, 0)
        .toFixed(2)
    );

    // A1: a party outside India never gets CGST/SGST: its tax is IGST, or nothing where the lines are zero-rated
    const isInterStateSupply = billToForeign || taxRegime === 'INTER' || (taxRegime === 'EXPORT_LUT' && Boolean(billToStateCode) && billToStateCode !== firmStateCode);
    const cgstAmount = !isInterStateSupply ? Number((totalTaxINR / 2).toFixed(2)) : 0;
    const sgstAmount = !isInterStateSupply ? Number((totalTaxINR - cgstAmount).toFixed(2)) : 0;
    const igstAmount = isInterStateSupply ? Number(totalTaxINR.toFixed(2)) : 0;
    const effectiveTax = cgstAmount + sgstAmount + igstAmount;

    const rawTotal = taxableValueINR + effectiveTax;
    const finalTotal = autoRoundOff ? Math.round(rawTotal) : Number(rawTotal.toFixed(2));
    const roundOff = Number((finalTotal - rawTotal).toFixed(2));

    return {
      safeFx,
      usdSubtotal,
      usdInInrSubtotal,
      inrSubtotal,
      taxableValueINR,
      cgstAmount,
      sgstAmount,
      igstAmount,
      totalTax: effectiveTax,
      roundOff,
      grandTotal: finalTotal
    };
  }, [lineItems, exchangeRate, taxRegime, autoRoundOff, billToForeign, billToStateCode, firmStateCode]);

  // H4: a button looks selected only for the tax that is really charged ("LUT Export" only while no GST is charged)
  const shownRegime: 'INTRA' | 'INTER' | 'EXPORT_LUT' = totals.igstAmount > 0
    ? 'INTER'
    : totals.cgstAmount > 0 || totals.sgstAmount > 0
    ? 'INTRA'
    : taxRegime;

  useEffect(() => {
    if (!termsTouched) setTermsText(defaultTermsText(lineItems.some(l => l.currency === 'USD')));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lineItems, termsTouched, creditDays, exchangeRate, exchangeRateRefDate]);

  const currencyModeLabel = useMemo(() => {
    const hasUsd = lineItems.some(l => l.currency === 'USD');
    const hasInr = lineItems.some(l => l.currency === 'INR');
    if (hasUsd && hasInr) return 'USD / INR';
    if (hasUsd) return 'USD';
    return 'INR';
  }, [lineItems]);

  const existingActiveInvoicesForJob = useMemo(() => {
    if (!shipmentJobNo.trim()) return [];
    return invoices.filter(
      inv => inv.shipmentId === shipmentJobNo.trim() && inv.status !== 'Cancelled' && inv.invoiceType !== 'Credit Note'
    );
  }, [invoices, shipmentJobNo]);

  const ddAmountINR = ddDraft ? ddDraft.lines.reduce((s, l) => s + l.quantity * l.rate, 0) : 0;
  const linkedJobForCap = shipments.find(s => s.id === shipmentJobNo.trim());
  const revenueCheck = useMemo(() => {
    if (!linkedJobForCap) return null;
    return computeInvoiceVsPlannedRevenue(linkedJobForCap, invoices, {
      invoiceType,
      taxableINR: totals.taxableValueINR,
      ddINR: ddAmountINR,
    }, makeRateFor(invoices as any[], exchangeRates as any[]));
  }, [linkedJobForCap, invoices, invoiceType, totals.taxableValueINR, ddAmountINR, exchangeRates]);
  const exceedsJobPlannedCap = Boolean(revenueCheck?.exceeds105Pct);

  const handleSaveInvoice = async (shouldPrint = true) => {
    // B1: a company with no valid GSTIN cannot issue a tax invoice (it has no state and no GST identity).
    if (invoiceType !== 'Credit Note' && !firmGstinValid) {
      showToast('error', 'Add your GSTIN in Settings', 'Set a valid company GSTIN in Settings > Firm Identity before issuing a tax invoice.');
      return;
    }
    if (!billToPartyName.trim()) {
      showToast('error', 'Missing Customer Name', 'Please enter Bill To party name.');
      return;
    }
    // Fix 14 T5: the state decides CGST + SGST or IGST, so it is asked for, never guessed
    if (!billToForeign && (!placeOfSupply.trim() || !billToStateCode.trim())) {
      showToast('error', 'State needed', `Choose the Place of Supply (the state of ${billToPartyName.trim()}). It decides CGST + SGST or IGST.`);
      return;
    }
    if (!billToForeign && billToGstin.trim()) {
      const gstCheck = validateGSTIN(billToGstin);
      if (!gstCheck.isValid) {
        showToast('error', 'Invalid Buyer GSTIN Checksum', gstCheck.message);
        return;
      }
    }
    if (lineItems.some(li => !li.description.trim())) {
      showToast('error', 'Blank Description', 'Please enter a description for every line item.');
      return;
    }
    // A5: a USD line cannot be priced without a company USD rate — block the save until one is set (no silent 84.25).
    const hasUsdLine = lineItems.some(l => l.currency === 'USD' && Number(l.amount || 0) !== 0);
    if (hasUsdLine && !(Number(exchangeRate) > 0)) {
      showToast('error', 'USD Rate Not Set', noRateMessage('USD'));
      return;
    }
    if (totals.taxableValueINR <= 0) {
      showToast('error', 'Zero Invoice Amount', 'Please enter valid charge amounts greater than zero.');
      return;
    }
    if (invoiceType !== 'Credit Note') {
      // Fix 11 F2: every charge needs its SAC and GST rate in the Charge Master before the invoice is issued
      const cmProblems = invoiceChargeMasterProblems(lineItems, chargeMaster, taxRegime === 'EXPORT_LUT');
      if (cmProblems.length > 0) {
        setGstOverrideError(cmProblems[0]);
        showToast('error', 'Charge Master missing', `${cmProblems.join('; ')}.`);
        return;
      }
      const { missingReasons } = validateInvoiceGstOverrides(
        lineItems,
        chargeMaster,
        taxRegime === 'EXPORT_LUT',
        'PER_LINE'
      );
      if (missingReasons.length > 0) {
        const first = missingReasons[0];
        const msg = `"${first.description}" uses ${first.actualRate}% GST (Charge Master expects ${first.expectedRate}%). Enter an override reason on that line item to save.`;
        setGstOverrideError(msg);
        showToast('error', 'GST Rate Differs from Charge Master', msg);
        return;
      }
      setGstOverrideError(null);
    } else {
      setGstOverrideError(null);
    }
    // B1: warn (and require a confirm) when the chosen GST treatment does not match the place of supply.
    if (invoiceType !== 'Credit Note') {
      const warning = gstRegimeWarning({
        chosen: taxRegime,
        firmStateCode,
        foreign: billToForeign,
        billToStateCode,
        chargesGst: (totals.totalTax || 0) > 0,
        hasOverrideReason: gstOverrideReason.trim().length > 0,
      });
      if (warning && !gstWarnConfirmed) {
        setGstWarnConfirmed(true);
        showToast('warning', 'Check the GST treatment', `${warning} Click Save again to confirm.`);
        return;
      }
    }
    const noSac = linesMissingSac(lineItems, chargeMaster);
    if (noSac.length > 0 && !sacWarned) {
      setSacWarned(true);
      showToast('warning', 'SAC missing', `${noSac.join(', ')}: no SAC code on the line or in the Charge Master. Add it, or click again to issue with "SAC missing".`);
      return;
    }
    if (existingActiveInvoicesForJob.length > 0 && !confirmDuplicate) {
      showToast(
        'warning',
        'Duplicate Job Invoice Warning',
        `${existingActiveInvoicesForJob.length} active invoice(s) already exist for ${shipmentJobNo} (${existingActiveInvoicesForJob.map(i => i.invoiceNumber).join(', ')}). Tick "Confirm Supplementary / Additional Invoice" to proceed.`
      );
      return;
    }
    if (invoiceType !== 'Credit Note' && exceedsJobPlannedCap && (!overBillingReason.trim() || !perm.can('invoice.overbill'))) {
      showToast(
        'error',
        'Issuing Blocked (>105% Planned Revenue)',
        `Total active invoicing (${formatINR(revenueCheck?.netInvoicedINR || 0)}) exceeds 105% of planned revenue (${formatINR(revenueCheck?.plannedRevenueINR || 0)}). A Director must enter an override reason, or issue a Credit Note first.`
      );
      return;
    }

    // New company with no numbering prefix yet: ask for it now (nothing is saved until it is set)
    if ((invoiceNumber === previewNumber || !invoiceNumber.trim()) && !(await ensureNumberingPrefix())) return;
    // Fix 11 B6: the number is NOT taken here. The context runs every check first and only then asks the server
    // (a blocked save uses up no number). A number the person typed over the hint is kept and checked.
    const useServerNumber = !invoiceNumber.trim() || invoiceNumber === previewNumber;
    const finalInvNo = useServerNumber ? '' : invoiceNumber.trim();
    const parsedTerms = termsText
      .split(/\r?\n/)
      .map(t => t.trim())
      .filter(Boolean);

    const newInvoice: Invoice = {
      id: '',
      invoiceNumber: finalInvNo,
      invoiceType,
      copyLabel: copyLabel.trim() || 'ORIGINAL FOR RECIPIENT',
      invoiceDate: invoiceDate.trim() || todayDisplay,
      dueDate: dueDate.trim() || dueDisplay,
      shipmentId: shipmentJobNo.trim() || undefined,
      hblId: houseBlNo.trim() || undefined,
      houseBlNo: houseBlNo.trim() || undefined,
      masterBlNo: masterBlNo.trim() || undefined,
      containerInfo: containerInfo.trim() || undefined,
      vesselVoyage: vesselVoyage.trim() || undefined,
      etdDate: etdDate.trim() || undefined,
      etaDate: etaDate.trim() || undefined,
      polName: polName.trim() || undefined,
      podName: podName.trim() || undefined,
      cargoDescription: cargoDescription.trim() || undefined,
      grossWeight: grossWeight.trim() || undefined,
      referenceNo: referenceNo.trim() || undefined,

      billToPartyId: selectedPartyId || 'custom-party',
      billToPartyName: billToPartyName.trim(),
      billToAddress: billToAddress.trim(),
      billToAttn: billToAttn.trim(),
      billToGstin: billToForeign ? '' : billToGstin.trim(),
      billToVatId: billToForeign ? billToVatId.trim() : '',
      billToCountry: billToCountry.trim() || 'India',
      billToPan: billToForeign ? '' : billToPan.trim(),
      billToState: billToForeign ? '' : billToState.trim(),
      billToStateCode: billToForeign ? '' : billToStateCode.trim(),

      shipToPartyName: shipToPartyName.trim(),
      shipToAddress: shipToAddress.trim(),
      shipToAttn: shipToAttn.trim(),
      shipToVatId: shipToVatId.trim(),
      shipToCountry: shipToCountry.trim(),
      shipToEori: shipToEori.trim(),

      placeOfSupply: billToForeign ? '96 — Other Country' : placeOfSupply.trim(),
      isExport: taxRegime === 'EXPORT_LUT' || billToForeign,
      isReverseCharge,
      currencyMode: currencyModeLabel,
      exchangeRate: totals.safeFx,
      exchangeRateRefDate: exchangeRateRefDate.trim() || invoiceDate,
      lutArn: lutArn.trim(),

      lineItems,
      usdSubtotal: totals.usdSubtotal,
      usdInInrSubtotal: totals.usdInInrSubtotal,
      inrSubtotal: totals.inrSubtotal,
      subtotal: totals.taxableValueINR,
      cgstAmount: totals.cgstAmount,
      sgstAmount: totals.sgstAmount,
      igstAmount: totals.igstAmount,
      totalTax: totals.totalTax,
      roundOff: totals.roundOff,
      grandTotal: totals.grandTotal,
      amountInWords: amountInWordsINR(totals.grandTotal), // Fix 11 F2: paise kept

      bankAccountName: bankAccountName.trim(),
      bankAccountNumber: bankAccountNumber.trim(),
      bankName: bankName.trim(),
      bankIfsc: bankIfsc.trim(),
      bankSwift: bankSwift.trim(),
      bankUpi: bankUpi.trim(),
      termsConditions: parsedTerms,
      irnNumber: irnNumber.trim(),
      ackNumber: ackNumber.trim(),

      amountPaid: 0,
      balanceDue: totals.grandTotal,
      status: 'Issued',
      paymentTerms: paymentTermsLabel.trim() || creditTermsText(creditDays),
      ...(overBillingReason.trim() ? { overBillingReason: overBillingReason.trim() } : {}),
      ...(ddDraft ? { ddContainerNumber: ddDraft.containerNumber, ddFrom: ddDraft.fromIso, ddTo: ddDraft.toIso, ddClockTo: ddDraft.clockTo, ddAmountINR, ...(ddDraft.clockKind ? { ddClockKind: ddDraft.clockKind } : {}) } : {}),
    } as Invoice & { overBillingReason?: string };

    const saved = await addInvoice(newInvoice, { allocateNumber: useServerNumber });
    if (!saved) return;
    onClose();
    if (shouldPrint && saved.invoiceNumber) {
      setActivePrintDoc({ type: 'INVOICE', data: saved });
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Create GST Tax Invoice"
      subtitle="Editable invoice builder — multi-currency (USD/INR), GST, bank details & terms"
      maxWidth="6xl"
    >
      <div className="space-y-5 text-xs">
        {ddDraft && (
          <div className="p-3 rounded-xl border border-amber-700 bg-amber-950/30 text-amber-200 space-y-1" data-dd-draft-banner>
            <p className="font-bold">D&amp;D invoice for {ddDraft.containerNumber}: days {formatDateStandard(ddDraft.fromIso)} to {formatDateStandard(ddDraft.toIso)} (from the D&amp;D clock in Container Control).</p>
            <p>Check the bill-to party, the days and the rates before saving. These days count as billed once saved; cancelling the invoice frees them again.</p>
            {ddDraft.sacMissing && <p className="text-rose-300 font-semibold" data-dd-sac-missing>The Charge Master has no Detention / Demurrage charge yet, so its SAC and GST rate are not known. Add it once in Settings &gt; Charge Master, or type the SAC and choose the GST % on each line below.</p>}
          </div>
        )}
        {/* SECTION 1: Invoice Meta & Tax Controls */}
        <div className="bg-[#0A1628]/70 border border-[#26395A] rounded-xl p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1C2D4A] pb-2">
            <span className="font-bold text-[#E88B2A] uppercase tracking-wider flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5" />
              Invoice Header &amp; Tax Particulars
            </span>
            <span className="text-[10px] text-[#A8A299] font-mono">Currency Detected: {currencyModeLabel}</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] text-[#A8A299] font-semibold">
                  {invoiceType === 'Credit Note' ? 'Credit Note #' : 'Invoice #'} *
                </label>
                <span className="text-[9.5px] font-mono text-emerald-400" title="The number is given by the server when you save; this is the next one if nobody else issues first.">Next (given on save): {previewNumber || 'prefix asked on save'}</span>
              </div>
              <input
                type="text"
                value={invoiceNumber}
                placeholder="Assigned on save"
                onChange={e => { setInvoiceNumber(e.target.value); setNumberTouched(true); }}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 font-mono font-bold text-[#E88B2A] focus:border-[#E88B2A] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] text-[#A8A299] mb-1 font-semibold">Invoice Type</label>
              <select
                value={invoiceType}
                onChange={e => setInvoiceType(e.target.value as any)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-[#F4EFE6]"
              >
                <option value="Tax Invoice">Tax Invoice</option>
                <option value="Freight Invoice">Freight Invoice</option>
                <option value="Proforma">Proforma Invoice</option>
                <option value="Debit Note">Debit Note</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-[#A8A299] mb-1 font-semibold">Invoice Date</label>
              <input
                type="text"
                value={invoiceDate}
                onChange={e => setInvoiceDate(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 font-mono text-[#F4EFE6]"
              />
            </div>

            <div>
              <label className="block text-[11px] text-[#A8A299] mb-1 font-semibold">Due Date</label>
              <input
                type="text"
                value={dueDate}
                onChange={e => { setDueTouched(true); setDueDate(e.target.value); }}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 font-mono text-[#F4EFE6]"
                data-invoice-due
              />
              <div className="flex items-center gap-1.5 mt-1 text-[10px] text-[#A8A299]">
                <input
                  type="number"
                  min={0}
                  max={365}
                  value={creditDays}
                  onChange={e => { setDueTouched(false); setCreditDays(Math.min(365, Math.max(0, Math.floor(Number(e.target.value) || 0)))); }}
                  className="w-14 bg-[#16263F] border border-[#26395A] rounded px-1.5 py-0.5 font-mono text-[#F4EFE6]"
                  data-invoice-credit-days
                  aria-label="Credit days"
                />
                <span>{creditTermsText(creditDays)}{dueTouched ? ' · due date typed' : ''}</span>
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-[#A8A299] mb-1 font-semibold">Place of Supply *</label>
              <select
                value={formatPlaceOfSupply(placeOfSupply) || placeOfSupply}
                onChange={e => {
                  setPlaceOfSupply(e.target.value);
                  // an Indian customer with no state yet: the chosen state is the customer's state
                  if (!billToForeign && !billToStateCode.trim()) { const [code, name] = e.target.value.split(' — '); setBillToStateCode(code || ''); setBillToState(name || ''); }
                }}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-[#F4EFE6]"
              >
                {!INDIAN_STATES.some(s => `${s.code} — ${s.name}` === placeOfSupply) && placeOfSupply && (
                  <option value={placeOfSupply}>{placeOfSupply}</option>
                )}
                {!placeOfSupply && <option value="">Choose the state</option>}
                {INDIAN_STATES.map(s => (
                  <option key={s.code} value={`${s.code} — ${s.name}`}>
                    {s.code} — {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-[#A8A299] mb-1 font-semibold">Copy Header Tag</label>
              <select
                value={copyLabel}
                onChange={e => setCopyLabel(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-[#F4EFE6]"
              >
                <option value="ORIGINAL FOR RECIPIENT">ORIGINAL FOR RECIPIENT</option>
                <option value="DUPLICATE FOR TRANSPORTER">DUPLICATE FOR TRANSPORTER</option>
                <option value="TRIPLICATE FOR SUPPLIER">TRIPLICATE FOR SUPPLIER</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-[#A8A299] mb-1 font-semibold">USD → INR Exch Rate</label>
              <input
                type="number"
                step="0.01"
                value={exchangeRate || ''}
                placeholder="Not set"
                onChange={e => { setFxTouched(true); setExchangeRate(Number(e.target.value)); }}
                className={`w-full bg-[#16263F] border rounded-lg px-2.5 py-1.5 font-mono font-bold ${Number(exchangeRate) > 0 ? 'border-[#26395A] text-emerald-400' : 'border-rose-500/60 text-rose-300'}`}
              />
              {!(Number(exchangeRate) > 0) && (
                <p className="text-[10px] text-rose-300 mt-1">Not set. Type today's rate here, or save it for the company with your exchange rates.</p>
              )}
            </div>

            <div>
              <label className="block text-[11px] text-[#A8A299] mb-1 font-semibold">Reverse Charge</label>
              <select
                value={isReverseCharge ? 'Yes' : 'No'}
                onChange={e => setIsReverseCharge(e.target.value === 'Yes')}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-[#F4EFE6]"
              >
                <option value="No">No</option>
                <option value="Yes">Yes</option>
              </select>
            </div>
          </div>
        </div>

        {/* SECTION 2: Bill To & Ship To / Consignee (All Editable) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* BILL TO */}
          <div className="bg-[#0A1628]/70 border border-[#26395A] rounded-xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2 border-b border-[#1C2D4A] pb-2">
              <span className="font-bold text-[#E88B2A] uppercase tracking-wider flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5" />
                Bill To (Billed Party)
              </span>
              <select
                value={selectedPartyId}
                onChange={e => applyCustomerParty(e.target.value)}
                className="bg-[#16263F] border border-[#26395A] rounded px-2 py-1 text-[11px] text-[#F4EFE6] max-w-[200px]"
              >
                <option value="">-- Prefill from CRM --</option>
                {parties.filter(p => !p.deleted_at && !p.isSelf && (!firmDetails?.gstin || (p.gstin || '').toUpperCase() !== firmDetails.gstin.toUpperCase())).map(p => (
                  <option key={p.id} value={p.id}>{p.name} ({p.city})</option>
                ))}
              </select>
            </div>

            {/* G1: a bill-to party that is over its credit limit, or has overdue invoices, is flagged here (a warning; the credit hold itself is released on the job by Super Admin / Finance) */}
            {(() => {
              const billParty = parties.find(p => p.id === selectedPartyId) || parties.find(p => !p.deleted_at && p.name.trim().toLowerCase() === billToPartyName.trim().toLowerCase());
              if (!billParty) return null;
              const pos = creditPosition(billParty, invoices, 0, undefined, openingBalances);
              if (!pos.overLimit && pos.overdueCount === 0) return null;
              return (
                <div className="rounded border border-amber-700 bg-amber-950/40 px-2.5 py-1.5 text-[11px] text-amber-200" data-credit-hold-warning>
                  {pos.overLimit && <p><strong>Credit hold:</strong> {billParty.name} owes ₹{pos.outstanding.toLocaleString('en-IN')} against a limit of ₹{pos.limit.toLocaleString('en-IN')}. A Super Admin or Finance user releases the hold on the job.</p>}
                  {pos.overdueCount > 0 && <p>{pos.overdueCount} overdue invoice{pos.overdueCount === 1 ? '' : 's'} (up to {pos.overdueDays} days late).</p>}
                </div>
              );
            })()}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="sm:col-span-2">
                <label className="block text-[10px] text-[#A8A299] mb-0.5">Company Name *</label>
                <input
                  type="text"
                  value={billToPartyName}
                  onChange={e => { setBillToTouched(true); setBillToPartyName(e.target.value); }}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1.5 text-[#F4EFE6] font-semibold"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[10px] text-[#A8A299] mb-0.5">Registered Address</label>
                <textarea
                  rows={2}
                  value={billToAddress}
                  onChange={e => setBillToAddress(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1.5 text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="block text-[10px] text-[#A8A299] mb-0.5">Attn / Contact</label>
                <input
                  type="text"
                  value={billToAttn}
                  onChange={e => setBillToAttn(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1.5 text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="block text-[10px] text-[#A8A299] mb-0.5">{billToForeign ? 'Tax ID / VAT' : 'GSTIN'}</label>
                {billToForeign ? (
                  <input
                    type="text"
                    value={billToVatId}
                    onChange={e => setBillToVatId(e.target.value.toUpperCase())}
                    className="w-full bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1.5 font-mono text-[#F4EFE6]"
                  />
                ) : (
                  <input
                    type="text"
                    value={billToGstin}
                    onChange={e => { const v = e.target.value.toUpperCase(); setBillToGstin(v); refreshBillToProfile({ gstin: v }); }}
                    className="w-full bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1.5 font-mono text-[#F4EFE6]"
                  />
                )}
              </div>
              <div>
                <label className="block text-[10px] text-[#A8A299] mb-0.5">Country</label>
                <input
                  type="text"
                  value={billToCountry}
                  onChange={e => { setBillToTouched(true); setBillToCountry(e.target.value); refreshBillToProfile({ country: e.target.value }); }}
                  placeholder="India"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1.5 text-[#F4EFE6]"
                />
              </div>
              {billToForeign ? (
                <div>
                  <label className="block text-[10px] text-[#A8A299] mb-0.5">Place of Supply</label>
                  <div className="w-full bg-[#0F1D33] border border-[#26395A] rounded px-2.5 py-1.5 text-[#F4EFE6]">96 — Other Country</div>
                </div>
              ) : (
                <div>
                  <label className="block text-[10px] text-[#A8A299] mb-0.5">State Code &amp; State</label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={billToStateCode}
                      onChange={e => setBillToStateCode(e.target.value)}
                      placeholder="24"
                      className="w-14 bg-[#16263F] border border-[#26395A] rounded px-2 py-1.5 font-mono text-[#F4EFE6]"
                    />
                    <input
                      type="text"
                      value={billToState}
                      onChange={e => { setBillToState(e.target.value); refreshBillToProfile({ state: e.target.value }); }}
                      placeholder="Gujarat"
                      className="flex-1 bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1.5 text-[#F4EFE6]"
                    />
                  </div>
                </div>
              )}
              <div>
                <label className="block text-[10px] text-[#A8A299] mb-0.5">PAN</label>
                <input
                  type="text"
                  value={billToPan}
                  onChange={e => setBillToPan(e.target.value.toUpperCase())}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1.5 font-mono text-[#F4EFE6]"
                />
              </div>
            </div>
          </div>

          {/* SHIP TO / CONSIGNEE */}
          <div className="bg-[#0A1628]/70 border border-[#26395A] rounded-xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2 border-b border-[#1C2D4A] pb-2">
              <span className="font-bold text-[#E88B2A] uppercase tracking-wider flex items-center gap-1.5">
                <Ship className="w-3.5 h-3.5" />
                Ship To · Consignee
              </span>
              <select
                value={selectedShipToId}
                onChange={e => applyShipToParty(e.target.value)}
                className="bg-[#16263F] border border-[#26395A] rounded px-2 py-1 text-[11px] text-[#F4EFE6] max-w-[200px]"
              >
                <option value="">-- Prefill Consignee --</option>
                {parties.filter(p => !p.deleted_at && !p.isSelf && (!firmDetails?.gstin || (p.gstin || '').toUpperCase() !== firmDetails.gstin.toUpperCase())).map(p => (
                  <option key={p.id} value={p.id}>{p.name} ({p.country})</option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="sm:col-span-2">
                <label className="block text-[10px] text-[#A8A299] mb-0.5">Consignee Name</label>
                <input
                  type="text"
                  value={shipToPartyName}
                  onChange={e => { setShipToTouched(true); setShipToPartyName(e.target.value); }}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1.5 text-[#F4EFE6] font-semibold"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[10px] text-[#A8A299] mb-0.5">Destination Address</label>
                <textarea
                  rows={2}
                  value={shipToAddress}
                  onChange={e => setShipToAddress(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1.5 text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="block text-[10px] text-[#A8A299] mb-0.5">Attn / Desk</label>
                <input
                  type="text"
                  value={shipToAttn}
                  onChange={e => setShipToAttn(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1.5 text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="block text-[10px] text-[#A8A299] mb-0.5">{taxIdLabel(shipToCountry)}</label>
                <input
                  type="text"
                  value={shipToVatId}
                  onChange={e => setShipToVatId(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1.5 font-mono text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="block text-[10px] text-[#A8A299] mb-0.5">Country</label>
                <input
                  type="text"
                  value={shipToCountry}
                  onChange={e => setShipToCountry(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1.5 text-[#F4EFE6]"
                />
              </div>
              {!isIndianCountry(shipToCountry) && (
                <div>
                  <label className="block text-[10px] text-[#A8A299] mb-0.5">EORI / Tax Reg</label>
                  <input
                    type="text"
                    value={shipToEori}
                    onChange={e => setShipToEori(e.target.value)}
                    className="w-full bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1.5 font-mono text-[#F4EFE6]"
                  />
                </div>
              )}
            </div>
          </div>
        </div>

        {/* SECTION 3: Shipment & Voyage 12-Field Strip (All Editable) */}
        <div className="bg-[#0A1628]/70 border border-[#26395A] rounded-xl p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1C2D4A] pb-2">
            <span className="font-bold text-[#E88B2A] uppercase tracking-wider">
              Shipment &amp; Voyage Particulars
            </span>
            <select
              value={selectedShipmentId}
              onChange={e => applyShipmentDetails(e.target.value)}
              className="bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1 text-[11px] text-[#F4EFE6]"
            >
              <option value="">-- Custom / Unlinked --</option>
              {/* Fix 11 D13: cancelled and deleted jobs are not offered */}
              {shipments.filter(s => s.status !== 'cancelled' && !(s as any).deletedAt && !s.deleted_at).map(s => (
                <option key={s.id} value={s.id}>{s.id} — {(s.jobType === 'Import' ? s.consigneeName : s.shipperName) || '—'} ({s.podCode})</option>
              ))}
            </select>
            <label className="flex items-center gap-1.5 text-[11px] text-[#A8A299] cursor-pointer" data-show-billed-charges>
              <input
                type="checkbox"
                checked={showBilledCharges}
                onChange={e => { setShowBilledCharges(e.target.checked); if (selectedShipmentId) applyShipmentDetails(selectedShipmentId, e.target.checked); }}
                className="rounded accent-amber-500"
              />
              Show already-invoiced charges
            </label>
          </div>
          {laneFill && <FilledNote text={laneFill.text} onUndo={laneFill.undo} onClose={() => setLaneFill(null)} />}

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <div>
              <label className="block text-[10px] text-[#A8A299] mb-0.5">Shipment</label>
              <input type="text" value={shipmentJobNo} onChange={e => setShipmentJobNo(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded px-2 py-1 font-mono text-[#E88B2A] font-bold" />
            </div>
            <div>
              <label className="block text-[10px] text-[#A8A299] mb-0.5">House BL</label>
              <input type="text" value={houseBlNo} onChange={e => setHouseBlNo(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded px-2 py-1 font-mono text-[#F4EFE6]" />
            </div>
            <div>
              <label className="block text-[10px] text-[#A8A299] mb-0.5">Master BL</label>
              <input type="text" value={masterBlNo} onChange={e => setMasterBlNo(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded px-2 py-1 font-mono text-[#F4EFE6]" />
            </div>
            <div>
              <label className="block text-[10px] text-[#A8A299] mb-0.5">Container</label>
              <input type="text" value={containerInfo} onChange={e => setContainerInfo(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded px-2 py-1 font-mono text-[#F4EFE6]" />
            </div>
            <div>
              <label className="block text-[10px] text-[#A8A299] mb-0.5">Vessel / Voyage</label>
              <input type="text" value={vesselVoyage} onChange={e => setVesselVoyage(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded px-2 py-1 text-[#F4EFE6]" />
            </div>
            <div>
              <label className="block text-[10px] text-[#A8A299] mb-0.5">ETD</label>
              <input type="text" value={etdDate} onChange={e => setEtdDate(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded px-2 py-1 font-mono text-[#F4EFE6]" />
            </div>
            <div>
              <label className="block text-[10px] text-[#A8A299] mb-0.5">POL</label>
              <input type="text" value={polName} onChange={e => setPolName(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded px-2 py-1 text-[#F4EFE6]" />
            </div>
            <div>
              <label className="block text-[10px] text-[#A8A299] mb-0.5">POD</label>
              <input type="text" value={podName} onChange={e => setPodName(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded px-2 py-1 text-[#F4EFE6]" />
            </div>
            <div>
              <label className="block text-[10px] text-[#A8A299] mb-0.5">ETA</label>
              <input type="text" value={etaDate} onChange={e => setEtaDate(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded px-2 py-1 font-mono text-[#F4EFE6]" />
            </div>
            <div>
              <label className="block text-[10px] text-[#A8A299] mb-0.5">Cargo</label>
              <input type="text" value={cargoDescription} onChange={e => setCargoDescription(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded px-2 py-1 text-[#F4EFE6]" />
            </div>
            <div>
              <label className="block text-[10px] text-[#A8A299] mb-0.5">Weight (VGM)</label>
              <input type="text" readOnly value={selectedShipmentId ? invoiceVgmWeightText(shipments.find(j => j.id === selectedShipmentId), vgmDeclarations || []) : '—'} title="Taken from the job's VGM. The invoice prints this figure." className="w-full bg-[#16263F] border border-[#26395A] rounded px-2 py-1 font-mono text-[#F4EFE6]" />
            </div>
            <div>
              <label className="block text-[10px] text-[#A8A299] mb-0.5">PO / Reference</label>
              <input type="text" value={referenceNo} onChange={e => setReferenceNo(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded px-2 py-1 font-mono text-[#F4EFE6]" />
            </div>
          </div>
        </div>

        {/* SECTION 4: Editable Line Items Builder + Add / Remove */}
        <div className="bg-[#0A1628]/70 border border-[#26395A] rounded-xl p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-[#E88B2A] uppercase tracking-wider">
              Line Items &amp; Service Charges ({lineItems.length})
            </span>
            <button
              type="button"
              onClick={() => addNewLineItem()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs shadow-sm transition-colors"
            >
              <Plus className="w-3.5 h-3.5 stroke-[3]" />
              Add New Line Item
            </button>
          </div>

          {/* Quick Add Presets */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] text-[#A8A299] font-semibold mr-1">Quick Add:</span>
            {QUICK_CHARGE_PRESETS.map(p => (
              <button
                key={p.label}
                type="button"
                onClick={() => addNewLineItem(p)}
                className="px-2 py-1 rounded bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] text-[10px] text-[#F4EFE6] font-medium transition-colors"
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Editable Items List */}
          <div className="space-y-2">
            {lineItems.map((item, idx) => (
              <div
                key={item.id}
                className="p-2.5 bg-[#16263F]/80 border border-[#26395A] rounded-lg grid grid-cols-1 lg:grid-cols-12 gap-2 items-start"
              >
                <div className="lg:col-span-5 space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[10px] text-[#E88B2A] font-bold w-6 shrink-0">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <input
                      type="text"
                      value={item.description}
                      onChange={e => updateLineItem(idx, 'description', e.target.value)}
                      placeholder="Description of service (e.g. Ocean Freight)"
                      className="flex-1 bg-[#0F1D33] border border-[#26395A] rounded px-2 py-1 text-xs font-semibold text-[#F4EFE6]"
                    />
                  </div>
                  <div className="pl-7 space-y-1">
                    <input
                      type="text"
                      value={item.subDescription || ''}
                      onChange={e => updateLineItem(idx, 'subDescription', e.target.value)}
                      placeholder="Optional italic sub-note (e.g. 40'HC · Prepaid · Via Vessel)"
                      className="w-full bg-[#0F1D33] border border-[#26395A] rounded px-2 py-1 text-[11px] italic text-[#A8A299]"
                    />
                    {(() => {
                      if (!item.description.trim()) return null;
                      const expected = lineChargeGst(item, chargeMaster, taxRegime === 'EXPORT_LUT');
                      // Fix 11 F2: a charge missing from the Charge Master is named on the line (it blocks issue)
                      if (!expected.found) {
                        return (
                          <div className="bg-rose-950/50 border border-rose-500/40 rounded px-2 py-1 text-[10px] text-rose-300 font-semibold" data-cm-missing>
                            {chargeMasterMissingText(item.description)} before issuing.
                          </div>
                        );
                      }
                      const actualRate = item.gstRate;
                      if (actualRate === expected.gstRate) return null;
                      return (
                        <div className="flex flex-wrap items-center gap-1.5 bg-amber-950/50 border border-amber-500/40 rounded px-2 py-1">
                          <span className="text-[10px] text-amber-300 font-semibold">
                            Charge Master expects {expected.gstRate}% (SAC {expected.sacCode})
                          </span>
                          <input
                            type="text"
                            value={item.overrideReason || ''}
                            onChange={e => {
                              updateLineItem(idx, 'overrideReason', e.target.value);
                              if (gstOverrideError) setGstOverrideError(null);
                            }}
                            placeholder="Reason (kept in the history)..."
                            className={`flex-1 min-w-[160px] bg-[#0F1D33] border rounded px-2 py-0.5 text-[10px] text-[#F4EFE6] ${
                              gstOverrideError && !(item.overrideReason || '').trim()
                                ? 'border-rose-500 ring-1 ring-rose-500/40'
                                : 'border-amber-500/50'
                            }`}
                          />
                        </div>
                      );
                    })()}
                  </div>
                </div>

                <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-[1.1fr_0.9fr_0.7fr_1fr_0.9fr_1.9fr] gap-2 items-center">
                  <div>
                    <label className="block text-[9px] text-[#A8A299] mb-0.5">SAC</label>
                    <input
                      type="text"
                      value={item.hsnSacCode}
                      onChange={e => updateLineItem(idx, 'hsnSacCode', e.target.value)}
                      placeholder={chargeMasterSac(item.description, chargeMaster) || SAC_MISSING}
                      className="w-full bg-[#0F1D33] border border-[#26395A] rounded px-2 py-1 font-mono text-[#E88B2A]"
                    />
                    {!resolveLineSac(item, chargeMaster) && (
                      <span className="block text-[9px] text-amber-300 font-semibold mt-0.5" data-sac-missing>{SAC_MISSING}</span>
                    )}
                  </div>

                  <div>
                    <label className="block text-[9px] text-[#A8A299] mb-0.5">CCY</label>
                    <select
                      value={item.currency}
                      onChange={e => updateLineItem(idx, 'currency', e.target.value)}
                      className="w-full bg-[#0F1D33] border border-[#26395A] rounded px-1.5 py-1 font-mono text-[#F4EFE6]"
                    >
                      {INVOICE_LINE_CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[9px] text-[#A8A299] mb-0.5">Qty</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={item.quantity}
                      onChange={e => updateLineItem(idx, 'quantity', e.target.value)}
                      className="w-full bg-[#0F1D33] border border-[#26395A] rounded px-2 py-1 font-mono text-right text-[#F4EFE6]"
                    />
                  </div>

                  <div>
                    <label className="block text-[9px] text-[#A8A299] mb-0.5">Rate</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={item.rate || ''}
                      placeholder="Rate"
                      onChange={e => updateLineItem(idx, 'rate', e.target.value)}
                      className="w-full bg-[#0F1D33] border border-[#26395A] rounded px-2 py-1 font-mono text-right text-[#F4EFE6]"
                    />
                  </div>

                  <div>
                    <label className="block text-[9px] text-[#A8A299] mb-0.5">GST %</label>
                    <select
                      value={item.gstRate}
                      onChange={e => updateLineItem(idx, 'gstRate', Number(e.target.value))}
                      className="w-full bg-[#0F1D33] border border-[#26395A] rounded px-1.5 py-1 font-mono text-[#F4EFE6] disabled:opacity-50"
                    >
                      <option value={0}>0%</option>
                      <option value={5}>5%</option>
                      <option value={12}>12%</option>
                      <option value={18}>18%</option>
                    </select>
                  </div>

                  <div className="flex items-end justify-between gap-1 pt-3 sm:pt-0">
                    <div className="text-right flex-1 min-w-0">
                      <span className="block text-[9px] text-[#A8A299]">Amount ({item.currency})</span>
                      <span className="font-mono font-bold text-emerald-400 block whitespace-nowrap">
                        {item.amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeLineItem(idx)}
                      className="p-1.5 rounded bg-rose-950/70 hover:bg-rose-900 text-rose-300 border border-rose-800/60 shrink-0"
                      title="Remove Line Item"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* SECTION 5: Tax Regime, Exchange Summary & Live Breakdown */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-[#0A1628]/70 border border-[#26395A] rounded-xl p-3.5 space-y-3">
            <span className="font-bold text-[#E88B2A] uppercase tracking-wider block">
              GST Tax Regime &amp; Exchange Reference
            </span>
            {/* B1 (R-m): the place-of-supply suggestion is a draft default a CA signs off; the buttons stay as the override. */}
            <p className="text-[10px] text-amber-300/90 bg-amber-950/30 border border-amber-800/40 rounded px-2 py-1">
              DRAFT: GST treatment is suggested from the place of supply — check with your CA. Use the buttons to override.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => { setGstRegimeTouched(true); setTaxRegime('INTRA'); }}
                disabled={billToForeign}
                title={billToForeign ? 'A party outside India is never charged CGST + SGST' : undefined}
                className={`p-2 rounded-lg text-[11px] font-bold border text-left transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                  shownRegime === 'INTRA' ? 'bg-[#E88B2A] text-[#0A1628] border-[#E88B2A]' : 'bg-[#16263F] text-[#A8A299] border-[#26395A]'
                }`}
              >
                CGST + SGST
              </button>
              <button
                type="button"
                onClick={() => { setGstRegimeTouched(true); setTaxRegime('INTER'); }}
                className={`p-2 rounded-lg text-[11px] font-bold border text-left transition-colors ${
                  shownRegime === 'INTER' ? 'bg-sky-500 text-slate-950 border-sky-400' : 'bg-[#16263F] text-[#A8A299] border-[#26395A]'
                }`}
              >
                IGST
              </button>
              <button
                type="button"
                onClick={() => { setGstRegimeTouched(true); setTaxRegime('EXPORT_LUT'); }}
                className={`p-2 rounded-lg text-[11px] font-bold border text-left transition-colors ${
                  shownRegime === 'EXPORT_LUT' ? 'bg-emerald-500 text-slate-950 border-emerald-400' : 'bg-[#16263F] text-[#A8A299] border-[#26395A]'
                }`}
              >
                LUT Export (no GST)
              </button>
            </div>
            {/* B1: a reason box, used when GST is charged on an overseas bill-to (clears the place-of-supply warning). */}
            {billToForeign && (
              <div className="pt-1">
                <label className="block text-[10px] text-[#A8A299] mb-0.5">GST-on-export override reason (only if charging GST to an overseas party)</label>
                <input
                  type="text"
                  value={gstOverrideReason}
                  onChange={e => setGstOverrideReason(e.target.value)}
                  placeholder="e.g. intermediary service taxable in India"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded px-2 py-1 text-[11px] text-[#F4EFE6]"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              {/* Fix 11 F2: GST is per line at the Charge Master rate (the flat-18% basis is removed) */}
              <span className="text-[11px] text-[#A8A299]">Tax basis: per-line GST % from the Charge Master</span>

              <label className="flex items-center gap-1.5 text-[11px] text-[#F4EFE6] cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoRoundOff}
                  onChange={e => setAutoRoundOff(e.target.checked)}
                  className="rounded accent-[#E88B2A]"
                />
                Auto Round-off to ₹
              </label>
            </div>

            <div className="p-2.5 rounded-lg bg-[#16263F] border border-[#26395A]">
              <span className="text-[10px] text-[#A8A299] uppercase font-bold block">Amount in Words Preview:</span>
              <span className="text-xs italic text-[#F4EFE6] font-medium block mt-0.5">
                {amountInWordsINR(totals.grandTotal)}
              </span>
            </div>
          </div>

          <div className="bg-[#16263F] border border-[#26395A] rounded-xl p-3.5 font-mono text-xs space-y-1.5">
            {totals.usdSubtotal > 0 && (
              <div className="flex justify-between">
                <span className="font-sans text-[#A8A299]">
                  USD charges · ${totals.usdSubtotal.toLocaleString('en-US', { minimumFractionDigits: 2 })} @ ₹{totals.safeFx.toFixed(2)}
                </span>
                <span className="text-[#F4EFE6]">₹ {totals.usdInInrSubtotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="font-sans text-[#A8A299]">INR charges</span>
              <span className="text-[#F4EFE6]">₹ {totals.inrSubtotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
            </div>
            <div className="flex justify-between border-t border-[#26395A] pt-1 font-bold">
              <span className="font-sans text-[#F4EFE6]">Taxable Value</span>
              <span className="text-[#F4EFE6]">₹ {totals.taxableValueINR.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
            </div>
            {totals.cgstAmount > 0 && (
              <div className="flex justify-between">
                <span className="font-sans text-[#A8A299]">CGST</span>
                <span className="text-[#F4EFE6]">₹ {totals.cgstAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
              </div>
            )}
            {totals.sgstAmount > 0 && (
              <div className="flex justify-between">
                <span className="font-sans text-[#A8A299]">SGST</span>
                <span className="text-[#F4EFE6]">₹ {totals.sgstAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
              </div>
            )}
            {totals.igstAmount > 0 && (
              <div className="flex justify-between">
                <span className="font-sans text-[#A8A299]">IGST</span>
                <span className="text-[#F4EFE6]">₹ {totals.igstAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
              </div>
            )}
            {totals.roundOff !== 0 && (
              <div className="flex justify-between">
                <span className="font-sans text-[#A8A299]">Round-off</span>
                <span className="text-[#F4EFE6]">{totals.roundOff >= 0 ? '+ ' : '- '}₹ {Math.abs(totals.roundOff).toFixed(2)}</span>
              </div>
            )}
            <div className="flex justify-between items-center bg-[#0A1628] px-3 py-2 rounded-lg border border-[#E88B2A]/40 mt-2">
              <span className="font-sans font-bold text-[#F4EFE6] text-sm">Total Amount Due</span>
              <span className="text-lg font-bold text-[#E88B2A]">
                ₹ {totals.grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
          </div>
        </div>

        {/* SECTION 6: Bank Details, Payment Terms & IRN (Editable) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-[#0A1628]/70 border border-[#26395A] rounded-xl p-3.5 space-y-2">
            <span className="font-bold text-[#E88B2A] uppercase tracking-wider flex items-center gap-1.5 border-b border-[#1C2D4A] pb-1.5">
              <Landmark className="w-3.5 h-3.5" />
              Bank Details · For Payment
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] text-[#A8A299] mb-0.5">A/C Name</label>
                <input type="text" value={bankAccountName} onChange={e => setBankAccountName(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded px-2 py-1 text-[#F4EFE6]" />
              </div>
              <div>
                <label className="block text-[10px] text-[#A8A299] mb-0.5">A/C No.</label>
                <input type="text" value={bankAccountNumber} onChange={e => setBankAccountNumber(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded px-2 py-1 font-mono text-[#F4EFE6]" />
              </div>
              <div>
                <label className="block text-[10px] text-[#A8A299] mb-0.5">Bank Name &amp; Branch</label>
                <input type="text" value={bankName} onChange={e => setBankName(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded px-2 py-1 text-[#F4EFE6]" />
              </div>
              <div>
                <label className="block text-[10px] text-[#A8A299] mb-0.5">IFSC / SWIFT</label>
                <div className="flex gap-1.5">
                  <input type="text" value={bankIfsc} onChange={e => setBankIfsc(e.target.value)} placeholder="IFSC" className="w-1/2 bg-[#16263F] border border-[#26395A] rounded px-2 py-1 font-mono text-[#F4EFE6]" />
                  <input type="text" value={bankSwift} onChange={e => setBankSwift(e.target.value)} placeholder="SWIFT" className="w-1/2 bg-[#16263F] border border-[#26395A] rounded px-2 py-1 font-mono text-[#F4EFE6]" />
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[10px] text-[#A8A299] mb-0.5">UPI ID</label>
                <input type="text" value={bankUpi} onChange={e => setBankUpi(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded px-2 py-1 font-mono text-[#F4EFE6]" />
              </div>
            </div>
          </div>

          <div className="bg-[#0A1628]/70 border border-[#26395A] rounded-xl p-3.5 space-y-2">
            <span className="font-bold text-[#E88B2A] uppercase tracking-wider block border-b border-[#1C2D4A] pb-1.5">
              Payment Terms &amp; E-Invoice IRN
            </span>
            <textarea
              rows={4}
              value={termsText}
              onChange={e => { setTermsTouched(true); setTermsText(e.target.value); }}
              className="w-full bg-[#16263F] border border-[#26395A] rounded px-2.5 py-1.5 text-[11px] text-[#F4EFE6]"
            />
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] text-[#A8A299] mb-0.5">E-Invoice IRN</label>
                <input type="text" value={irnNumber} onChange={e => setIrnNumber(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded px-2 py-1 font-mono text-[11px] text-[#F4EFE6]" />
              </div>
              <div>
                <label className="block text-[10px] text-[#A8A299] mb-0.5">Ack No.</label>
                <input type="text" value={ackNumber} onChange={e => setAckNumber(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded px-2 py-1 font-mono text-[11px] text-[#F4EFE6]" />
              </div>
            </div>
          </div>
        </div>

        {/* GST Override Error Banner (Round 3 Item 3) */}
        {gstOverrideError && (
          <div className="p-3 rounded-xl bg-rose-950/70 border border-rose-500 text-rose-200 flex items-center gap-2 text-xs font-semibold">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{gstOverrideError}</span>
          </div>
        )}

        {/* Duplicate / Over-billing safeguard banner (I4) */}
        {(existingActiveInvoicesForJob.length > 0 || exceedsJobPlannedCap) && (
          <div className="p-3 rounded-xl bg-amber-950/60 border border-amber-500/40 text-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="text-[11px]">
                {existingActiveInvoicesForJob.length > 0 && (
                  <p>
                    <strong>Existing Active Invoice on {shipmentJobNo}:</strong>{' '}
                    {existingActiveInvoicesForJob.map(i => `${i.invoiceNumber} (${formatINR(i.grandTotal)})`).join(', ')}.
                  </p>
                )}
                {exceedsJobPlannedCap && revenueCheck && (
                  <div className="mt-1 space-y-1.5">
                    <p className="text-rose-300 font-semibold">
                      Issuing Blocked (&gt;105% of Planned Revenue): Active Invoiced Net{' '}
                      <span className="font-mono">{formatINR(revenueCheck.netInvoicedINR)}</span>
                      {revenueCheck.creditNotesINR > 0 ? ` (after -${formatINR(revenueCheck.creditNotesINR)} CN)` : ''} vs Planned Revenue{' '}
                      <span className="font-mono">{formatINR(revenueCheck.plannedRevenueINR)}</span> (105% cap: {formatINR(revenueCheck.limit105INR)}, +{revenueCheck.variancePct}%).
                    </p>
                    {invoiceType !== 'Credit Note' && (
                      <input
                        type="text"
                        value={overBillingReason}
                        onChange={e => setOverBillingReason(e.target.value)}
                        placeholder="Director Override Reason required to issue above 105% (or issue Credit Note first) *"
                        className="w-full bg-[#0F1D33] border border-rose-500/70 rounded px-2.5 py-1.5 text-[11px] text-[#F4EFE6] placeholder-rose-300/60"
                      />
                    )}
                  </div>
                )}
              </div>
            </div>
            {existingActiveInvoicesForJob.length > 0 && (
              <label className="flex items-center gap-1.5 text-[11px] font-semibold text-white cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={confirmDuplicate}
                  onChange={e => setConfirmDuplicate(e.target.checked)}
                  className="rounded accent-amber-500"
                />
                Confirm Supplementary / Additional Invoice
              </label>
            )}
          </div>
        )}

        {/* Actions */}
        <div className="pt-3 border-t border-[#1C2D4A] flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#A8A299] font-semibold"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => handleSaveInvoice(false)}
            disabled={Boolean(issueBlockedReason)}
            title={issueBlockedReason || undefined}
            className="px-4 py-2 rounded-lg bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] text-[#F4EFE6] font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Save Invoice
          </button>
          <button
            type="button"
            onClick={() => handleSaveInvoice(true)}
            disabled={Boolean(issueBlockedReason)}
            title={issueBlockedReason || undefined}
            className="px-5 py-2 rounded-lg font-bold bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] shadow-md shadow-[#E88B2A]/20 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Generate Tax Invoice PDF
          </button>
        </div>
      </div>
    </Modal>
  );
};
