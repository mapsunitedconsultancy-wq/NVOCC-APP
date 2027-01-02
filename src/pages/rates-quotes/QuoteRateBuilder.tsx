import { CURRENCIES } from '../../lib/exchangeRates';
import React, { useEffect, useState } from 'react';
import { newRecordId } from '../../lib/recordIds';
import { quoteLineOptions, quoteSignerOptions, sailingForQuote, tariffFreeDays } from '../../lib/quoteSchedule';
import { useApp } from '../../context/AppContext';
import { CHARGE_BASES, quantityForBasis, quoteChargeFacts, type ChargeBasis } from '../../lib/chargeBasis';
import { resolveChargeGstRate } from '../../utils/invoiceUtils';
import {
  QuotationChargeBasis,
  QuotationChargeLine,
  QuotationCurrency,
  SalesQuotation,
} from '../../types/v4Types';
import { Sailing, User } from '../../types';
import {
  calculateTransitDays,
  computeChargeFinancials,
  UNSET_FX_RATES,
  hydrateQuoteChargeLines,
  LaneChargeTemplate,
  TERMS_TEMPLATES,
} from '../../utils/quotationHelpers';
import { addDays, formatDateStandard, getSystemDate, getSystemDateISO } from '../../utils/systemClock';
import { findMatchingSailing } from '../../lib/voyageReadiness';
import { checkCarrierVesselMatch } from '../../lib/iso6346';
import { canViewFinancialMetrics, isCustomerLogin } from '../../utils/rbac';
import { getPrimaryBankAccount } from '../../lib/tenantPrintGate';
import { quoteSigner, realSignerText } from '../../lib/quoteSigner';
import { priceLinesFor, priceContextOfQuote, fillableLines, fillEmptyLines, fillText, lineForHead, quickHeads, toQuoteLine, type PriceState } from '../../lib/priceFinder';
import { FilledNote } from '../../components/common/FilledNote';
import {
  BookmarkPlus,
  Calculator,
  Check,
  DollarSign,
  FileSignature,
  Plus,
  QrCode,
  Save,
  Ship,
  Trash2,
} from 'lucide-react';

const CUSTOM_TPL_STORAGE_KEY = 'maps_quote_lane_templates_v1';

interface QuoteRateBuilderProps {
  quote: SalesQuotation;
  sailings: Sailing[];
  users: User[];
  currentUser: User;
  firmDetails: {
    legalName: string;
    signatureUrl?: string;
    bankAccounts?: Array<{
      isPrimary?: boolean;
      bankName: string;
      accountNumber: string;
      ifsc: string;
      swift?: string;
      upiId?: string;
    }>;
  };
  onSave: (updates: Partial<SalesQuotation>) => void;
  onShowToast: (type: 'success' | 'error' | 'warning' | 'info', title: string, desc?: string) => void;
}

export const QuoteRateBuilder: React.FC<QuoteRateBuilderProps> = ({
  quote,
  sailings,
  users,
  currentUser,
  firmDetails,
  onSave,
  onShowToast,
}) => {
  const canViewMargin = canViewFinancialMetrics(currentUser.role);
  const primaryBank = getPrimaryBankAccount(firmDetails);

  // Fix 10 A3: custom lane templates are a company list in AppContext (synced to a second browser). The built-in
  // templates are prepended for display only.
  const { quoteLaneTemplates, setQuoteLaneTemplates, chargeMaster, parties, ddTariffs, shipments, salesQuotations, tariffRates, customerRates, srrs } = useApp();
  const signers = quoteSignerOptions(users, isCustomerLogin);
  // Fix 14 T2: free days come from the quote, else the company's own D&D tariff; never a figure made up for a line
  const tariffDays = (line?: string) => tariffFreeDays({ line, podCode: quote.podCode, pod: quote.pod, equipment: quote.containerType, parties, tariffs: ddTariffs });
  const freeDaysOf = (line?: string, saved?: number) => saved || (tariffDays(line) ?? 0);
  // Fix 10 D4: a quote line picks up SAC / GST / RCM / ITC / treatment from the Charge Master by its code or description
  const gstForCharge = (codeOrDesc: string) => resolveChargeGstRate(codeOrDesc, chargeMaster, (quote as any).jobType === 'Export' || (quote as any).direction === 'Export');
  // Fix 16 1.5: only the company's own saved lane sets (the built-in sets with made-up prices are gone)
  const savedTemplates: LaneChargeTemplate[] = quoteLaneTemplates as LaneChargeTemplate[];
  // Fix 16 1.5: the one price finder (rate request > customer rate > tariff > last jobs); the quote's own facts
  const priceState = (): PriceState => ({ tariffRates, customerRates, chargeMaster, srrs: srrs as any[], shipments: shipments as any[], quotes: (salesQuotations || []).filter(q => q.id !== quote.id) as any[], templates: quoteLaneTemplates as any[], today: getSystemDateISO() });
  const quoteContext = () => priceContextOfQuote({ ...quote, selectedCarrier: selectedCarrier || quote.selectedCarrier, etd: etd || quote.etd }, getSystemDateISO(), { withBuy: canViewMargin });
  const withGst = (l: QuotationChargeLine): QuotationChargeLine => {
    if (l.sacCode || l.gstRate !== undefined) return l;
    const g = gstForCharge(`${l.code} ${l.description}`);
    return { ...l, sacCode: g.sacCode, gstRate: g.gstRate, rcm: g.rcm, itc: g.itc, taxTreatment: g.taxTreatment };
  };

  const resolvedInitialSailing = sailingForQuote(quote, sailings, getSystemDateISO());

  const [selectedCarrier, setSelectedCarrier] = useState(
    // Fix 9 D18: no carrier is picked for the user (not the first option)
    quote.selectedCarrier || resolvedInitialSailing?.carrierName || ''
  );
  const [vesselName, setVesselName] = useState(quote.vesselName || resolvedInitialSailing?.vesselName || '');
  const [voyageNo, setVoyageNo] = useState(quote.voyageNo || resolvedInitialSailing?.voyageNo || '');
  const [etd, setEtd] = useState(
    resolvedInitialSailing && quote.vesselName ? resolvedInitialSailing.etd : quote.etd || resolvedInitialSailing?.etd || ''
  );
  const [eta, setEta] = useState(
    resolvedInitialSailing && quote.vesselName ? resolvedInitialSailing.eta : quote.eta || resolvedInitialSailing?.eta || ''
  );
  const [freeDaysPod, setFreeDaysPod] = useState<number>(
    freeDaysOf(quote.selectedCarrier || resolvedInitialSailing?.carrierName, quote.freeDaysPod)
  );

  // Fix 15b A7: an older quote saved 4 currencies; the others start as "rate not set"
  const [fxRates, setFxRates] = useState<Record<QuotationCurrency, number>>(() => ({ ...UNSET_FX_RATES, ...(quote.fxRates || {}) } as Record<QuotationCurrency, number>));
  const [chargeLines, setChargeLines] = useState<QuotationChargeLine[]>(() =>
    hydrateQuoteChargeLines(quote)
  );
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [customTplName, setCustomTplName] = useState('');

  const [termsTemplate, setTermsTemplate] = useState(
    quote.termsTemplate || TERMS_TEMPLATES[0].label
  );
  const [paymentTerms, setPaymentTerms] = useState(
    quote.paymentTerms || TERMS_TEMPLATES[0].paymentTerms
  );
  const [termsConditions, setTermsConditions] = useState(
    quote.termsConditions || TERMS_TEMPLATES[0].body
  );
  // E4: the signer is the logged-in person (real name and designation), not the first user in the list
  const [signatoryName, setSignatoryName] = useState(
    quoteSigner(quote, currentUser).name
  );
  const [signatoryRole, setSignatoryRole] = useState(
    quoteSigner(quote, currentUser).designation
  );

  // Sync local builder when switching between quote cards (match corridor/carrier/vessel, never unrelated lane)
  useEffect(() => {
    const matched = sailingForQuote(quote, sailings, getSystemDateISO());

    const carrier = quote.selectedCarrier || matched?.carrierName || '';
    setSelectedCarrier(carrier);
    setVesselName(quote.vesselName || matched?.vesselName || '');
    setVoyageNo(quote.voyageNo || matched?.voyageNo || '');
    setEtd(matched && (quote.vesselName || !quote.etd) ? matched.etd : quote.etd || '');
    setEta(matched && (quote.vesselName || !quote.eta) ? matched.eta : quote.eta || '');
    setFreeDaysPod(freeDaysOf(carrier, quote.freeDaysPod));
    setFxRates({ ...UNSET_FX_RATES, ...(quote.fxRates || {}) } as Record<QuotationCurrency, number>);
    setChargeLines(hydrateQuoteChargeLines(quote));
    setTermsTemplate(quote.termsTemplate || TERMS_TEMPLATES[0].label);
    setPaymentTerms(quote.paymentTerms || TERMS_TEMPLATES[0].paymentTerms);
    setTermsConditions(quote.termsConditions || TERMS_TEMPLATES[0].body);
    setSignatoryName(quoteSigner(quote, currentUser).name);
    setSignatoryRole(quoteSigner(quote, currentUser).designation);
  }, [quote.id]);

  const transitDays = calculateTransitDays(etd, eta);
  const financials = computeChargeFinancials(chargeLines, fxRates);

  const handleCarrierChange = (nextCarrier: string) => {
    setSelectedCarrier(nextCarrier);
    setFreeDaysPod(now => tariffDays(nextCarrier) ?? now);
  };

  const handlePickSailing = (sailingId: string) => {
    const sailing = sailings.find(s => s.id === sailingId);
    if (!sailing) return;
    setSelectedCarrier(sailing.carrierName);
    setVesselName(sailing.vesselName);
    setVoyageNo(sailing.voyageNo);
    setEtd(sailing.etd);
    setEta(sailing.eta);
    setFreeDaysPod(now => tariffDays(sailing.carrierName) ?? now);
    onShowToast('info', 'Vessel Schedule Linked', `${sailing.vesselName} / ${sailing.voyageNo} populated.`);
  };

  // Fix 15b E3 / Fix 16 1.5: an empty charge table fills from the price finder (rate request, customer rate, tariff,
  // then the lane's last jobs and saved sets); one Undo. Nothing is filled without a price; a typed line is never replaced.
  const [laneFill, setLaneFill] = useState<{ text: string; undo: () => void } | null>(null);
  useEffect(() => {
    setLaneFill(null);
    const current = hydrateQuoteChargeLines(quote);
    if (current.some(l => String(l.code || '').trim() || Number(l.rate) > 0)) return;
    const c = quoteContext();
    const lines = fillableLines(priceLinesFor(c, priceState()));
    if (!lines.length) return;
    const rows: QuotationChargeLine[] = lines.map((l, i) => withGst(toQuoteLine(l, `qlane-${Date.now()}-${i}`)));
    setChargeLines(rows);
    setLaneFill({ text: fillText(c, lines), undo: () => { setChargeLines(prev => (prev === rows ? current : prev)); setLaneFill(null); } });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quote.id]);

  // Fix 16 1.5: "Fill from tariff" adds the heads the quote does not have yet (never changes a line already there)
  const handleFillFromTariff = () => {
    const c = quoteContext();
    const lines = fillableLines(priceLinesFor(c, priceState()));
    const before = chargeLines;
    const res = fillEmptyLines(before, lines.map((l, i) => withGst(toQuoteLine(l, `qfill-${Date.now()}-${i}`))), x => x.code);
    if (!res.added) { onShowToast('info', lines.length ? 'Nothing to add' : 'No tariff price for this lane', lines.length ? 'Every priced head is already on the quote.' : 'Add rows in Commercial > Tariff, or type the price.'); return; }
    setChargeLines(res.lines);
    setLaneFill({ text: `${fillText(c, lines)}${res.kept ? ` (${res.kept} already on the quote, kept as typed)` : ''}`, undo: () => { setChargeLines(before); setLaneFill(null); } });
  };

  const handleApplyLaneTemplate = (tplId: string) => {
    setSelectedTemplateId(tplId);
    const tpl = savedTemplates.find(t => t.id === tplId);
    if (!tpl) return;
    const ctrCount = Math.max(1, quote.containerCount || 1);
    const rows: QuotationChargeLine[] = tpl.lines.map((l, i) => {
      const q = l.basis === 'Per Container' ? ctrCount : l.qty;
      const g = gstForCharge(`${l.code} ${l.description}`);
      return {
        ...l,
        id: `qline-${Date.now()}-${i}`,
        qty: q,
        amount: Math.round(q * l.rate * 100) / 100,
        sacCode: g.sacCode, gstRate: g.gstRate, rcm: g.rcm, itc: g.itc, taxTreatment: g.taxTreatment,
      };
    });
    setChargeLines(rows);
    onShowToast('success', 'Lane Template Applied', `${tpl.name} (${rows.length} charge lines)`);
  };

  const handleSaveAsTemplate = () => {
    const label = customTplName.trim() || `${quote.pol.split('(')[0].trim()} → ${quote.pod.split('(')[0].trim()} · Custom`;
    const newTpl: LaneChargeTemplate = {
      id: `custom-tpl-${Date.now()}`,
      name: label,
      // Fix 15b E3: the template remembers its lane, so the next quote on it fills from it
      ...(quote.polCode && quote.podCode ? { polCode: quote.polCode, podCode: quote.podCode, ...(quote.containerType ? { equipment: quote.containerType } : {}) } : {}),
      lines: chargeLines.map(({ code, description, basis, qty, currency, buyRate, rate, paymentTerm }) => ({
        code,
        description,
        basis,
        qty,
        currency,
        buyRate,
        rate,
        paymentTerm,
      })),
    };
    setQuoteLaneTemplates(prev => [...(prev as LaneChargeTemplate[]), newTpl]);
    setSelectedTemplateId(newTpl.id);
    setCustomTplName('');
    onShowToast('success', 'Template Saved', `"${label}" added to Lane Templates.`);
  };

  // Fix 16 1.5: a quick chip is a Charge Master head; its price comes from the finder ("—" = type it)
  const quickChips = quickHeads(chargeMaster as any[], quoteContext().direction, fillableLines(priceLinesFor(quoteContext(), priceState())).map(l => l.chargeCode));
  const handleQuickAddChip = (chipCode: string) => {
    const l = lineForHead(chipCode, quoteContext(), priceState());
    const head = (chargeMaster || []).find(h => h.code === chipCode);
    const qty = l?.quantity || 1;
    const newLine: QuotationChargeLine = l && l.rate !== null
      ? withGst(toQuoteLine(l, newRecordId('qline')))
      : withGst({
        id: newRecordId('qline'), // Fix 11 B6 / R6
        code: chipCode, description: head?.name || chipCode, basis: (l?.basis || head?.defaultBasis || 'Per Container') as QuotationChargeBasis, qty,
        currency: ((head?.defaultCurrency as QuotationCurrency) || 'INR'),
        buyRate: 0, // Fix 9 E15: a new line's buy rate is typed (starts empty) unless the tariff has the company's own buy rate
        rate: 0, amount: 0, paymentTerm: 'Prepaid',
      });
    setChargeLines(prev => [...prev, newLine]);
    if (!l || l.rate === null) onShowToast('info', `${chipCode}: no price in the tariff`, 'Type the rate on the line.');
  };

  const updateLine = (id: string, patch: Partial<QuotationChargeLine>) => {
    setChargeLines(prev =>
      prev.map(line => {
        if (line.id !== id) return line;
        const merged = { ...line, ...patch };
        // D4: re-resolve GST treatment when the charge code/description changes
        if (patch.code !== undefined || patch.description !== undefined) {
          const g = gstForCharge(`${merged.code} ${merged.description}`);
          merged.sacCode = g.sacCode; merged.gstRate = g.gstRate; merged.rcm = g.rcm; merged.itc = g.itc; merged.taxTreatment = g.taxTreatment;
        }
        return {
          ...merged,
          amount: Math.round((Number(merged.qty) || 0) * (Number(merged.rate) || 0) * 100) / 100,
        };
      })
    );
  };

  // Fix 9 C17: a basis from the shared list fills the quantity from the quote's equipment (20' / 40' boxes, CBM, weight); editable
  const setLineBasis = (id: string, basis: QuotationChargeBasis) => {
    const shared = (CHARGE_BASES as readonly string[]).includes(basis);
    updateLine(id, shared ? { basis, qty: quantityForBasis(basis as ChargeBasis, quoteChargeFacts(quote)) } : { basis });
  };

  const handleTermsTemplateSelect = (tplLabel: string) => {
    setTermsTemplate(tplLabel);
    const tpl = TERMS_TEMPLATES.find(t => t.label === tplLabel);
    if (tpl) {
      setPaymentTerms(tpl.paymentTerms);
      setTermsConditions(tpl.body);
    }
  };

  const handleSignatoryChange = (name: string) => {
    setSignatoryName(name);
    const usr = users.find(u => u.name === name);
    if (usr) setSignatoryRole(realSignerText(usr.title));
  };

  const handleSaveRateBuilder = () => {
    // Q1: Refuse saving if selected carrier conflicts with chosen sailing/vessel corridor
    const chosenSailing = findMatchingSailing(sailings, vesselName, voyageNo);
    if (chosenSailing) {
      const qPod = quote.podCode || (quote.pod.match(/\(([A-Z]{5})\)/)?.[1] || '');
      if (qPod && chosenSailing.podCode && qPod.toUpperCase() !== chosenSailing.podCode.toUpperCase()) {
        onShowToast(
          'error',
          'Sailing Route Mismatch',
          `Vessel ${chosenSailing.vesselName} / ${chosenSailing.voyageNo} calls ${chosenSailing.podName} (${chosenSailing.podCode}), which does not match quote POD ${quote.pod}.`
        );
        return;
      }
    }
    if (selectedCarrier && vesselName.trim()) {
      const scacGuess =
        /maersk/i.test(selectedCarrier) ? 'MAEU' :
        /msc/i.test(selectedCarrier) ? 'MSCU' :
        /hapag/i.test(selectedCarrier) ? 'HLCU' :
        /cma/i.test(selectedCarrier) ? 'CMDU' :
        /one/i.test(selectedCarrier) ? 'ONEY' : '';
      if (scacGuess) {
        const vesselChk = checkCarrierVesselMatch(scacGuess, `${vesselName}/${voyageNo}`, '', selectedCarrier);
        if (!vesselChk.ok) {
          onShowToast('error', 'Carrier / Vessel Mismatch', vesselChk.warnings[0]);
          return;
        }
      }
    }

    const containerQty = Math.max(1, quote.containerCount || 1);
    const originInr = Math.round(
      chargeLines
        .filter(l => l.currency === 'INR')
        .reduce((sum, l) => sum + l.amount, 0)
    );
    const perUnitOfferUsd = Math.round(financials.offeredRateUSD / containerQty);
    const freightBuyUsdPerCtr = Math.round(
      chargeLines
        .filter(l => l.currency === 'USD' && typeof l.buyRate === 'number' && l.buyRate > 0)
        .reduce((s, l) => s + Number(l.buyRate || 0), 0)
    );
    const nextCarrierOptions =
      quote.carrierOptions && quote.carrierOptions.length > 0
        ? quote.carrierOptions.map((opt, idx) =>
            idx === 0 || (selectedCarrier && opt.carrier.toLowerCase() === selectedCarrier.toLowerCase())
              ? {
                  ...opt,
                  carrier: selectedCarrier || opt.carrier,
                  totalUSD: freightBuyUsdPerCtr > 0 ? freightBuyUsdPerCtr : opt.totalUSD,
                }
              : opt
          )
        : selectedCarrier && freightBuyUsdPerCtr > 0
        ? [{ carrier: selectedCarrier, transitDays: transitDays || quote.transitDays || 0, baseFreightUSD: freightBuyUsdPerCtr, surchargesUSD: 0, totalUSD: freightBuyUsdPerCtr, validTill: quote.validTill, frequency: '' }]
        : quote.carrierOptions;

    onSave({
      selectedCarrier,
      vesselName,
      voyageNo,
      etd,
      eta,
      transitDays: transitDays || quote.transitDays || 0,
      freeDaysPod,
      fxRates,
      chargeLines,
      carrierOptions: nextCarrierOptions,
      offeredRateUSD: perUnitOfferUsd || quote.offeredRateUSD,
      marginINR: financials.marginINR,
      originChargesINR: originInr || quote.originChargesINR,
      termsTemplate,
      paymentTerms,
      termsConditions,
      signatoryName,
      signatoryRole,
      upiId: primaryBank?.upiId || '',
    });
    onShowToast('success', 'Rate Card & Terms Saved', `Quote ${quote.quoteNumber} updated with ${chargeLines.length} multi-currency charge lines.`);
  };

  const inputCls =
    'w-full bg-[#0F1D33] border border-[#26395A] rounded-lg px-2.5 py-2 text-[#F4EFE6] text-xs transition-colors focus:outline-none focus:border-[#E88B2A] focus:ring-1 focus:ring-[#E88B2A]/40';

  return (
    <div className="space-y-5">
      {/* Section 5: Proposed Vessel Schedule */}
      <div className="bg-gradient-to-br from-[#0F1D33] to-[#0C182B] border border-[#26395A] rounded-2xl p-4 sm:p-5 space-y-3.5 shadow-lg shadow-black/20">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-2.5 border-b border-[#1C2D4A]">
          <span className="text-xs font-bold uppercase tracking-wider text-[#E88B2A] flex items-center gap-2">
            <span className="w-5 h-5 rounded-full bg-[#E88B2A]/20 border border-[#E88B2A]/50 text-[#E88B2A] flex items-center justify-center text-[10px] font-mono">5</span>
            <Ship className="w-4 h-4" />
            <span>Proposed Vessel Schedule</span>
          </span>
          {sailings.length > 0 && (
            <select
              value=""
              onChange={e => handlePickSailing(e.target.value)}
              className="w-full sm:w-auto sm:max-w-xs bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-1.5 text-[11px] text-sky-300 focus:outline-none focus:border-[#E88B2A]"
            >
              <option value="">Pull Next Sailing from Sailing Hub...</option>
              {sailings.map(s => (
                <option key={s.id} value={s.id}>
                  {s.carrierName} · {s.vesselName} ({s.voyageNo}) · ETD {formatDateStandard(s.etd)} · {s.polCode}→{s.podCode}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 text-xs">
          <div>
            <label className="text-[10px] font-semibold uppercase tracking-wide text-[#A8A299] block mb-1">Carrier Line</label>
            <select
              value={selectedCarrier}
              onChange={e => handleCarrierChange(e.target.value)}
              className={inputCls}
            >
              <option value="">Choose the line</option>
              {quoteLineOptions(parties, selectedCarrier).map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[10px] font-semibold uppercase tracking-wide text-[#A8A299] block mb-1">Vessel Name</label>
            <input
              type="text"
              value={vesselName}
              onChange={e => setVesselName(e.target.value)}
              className={inputCls}
            />
          </div>
          <div>
            <label className="text-[10px] font-semibold uppercase tracking-wide text-[#A8A299] block mb-1">Voyage</label>
            <input
              type="text"
              value={voyageNo}
              onChange={e => setVoyageNo(e.target.value.toUpperCase())}
              className={`${inputCls} font-mono`}
            />
          </div>
          <div>
            <label className="text-[10px] font-semibold uppercase tracking-wide text-[#A8A299] block mb-1">ETD POL</label>
            <input
              type="date"
              value={etd}
              onChange={e => setEtd(e.target.value)}
              className={`${inputCls} font-mono`}
            />
          </div>
          <div>
            <label className="text-[10px] font-semibold uppercase tracking-wide text-[#A8A299] block mb-1">ETA POD</label>
            <input
              type="date"
              value={eta}
              onChange={e => setEta(e.target.value)}
              className={`${inputCls} font-mono`}
            />
          </div>
          <div>
            <label className="text-[10px] font-semibold uppercase tracking-wide text-[#A8A299] flex items-center justify-between mb-1">
              <span>Free Days POD</span>
              {transitDays > 0 && (
                <span className="px-1.5 py-0.2 rounded bg-sky-950 text-sky-300 border border-sky-800/60 font-mono text-[9.5px]">
                  {transitDays}d TT
                </span>
              )}
            </label>
            <input
              type="number"
              min={0}
              max={45}
              value={freeDaysPod}
              onChange={e => setFreeDaysPod(Number(e.target.value))}
              className={`${inputCls} font-mono`}
            />
          </div>
        </div>
      </div>

      {/* Section 6: Charge Breakdown · Multi-Currency */}
      <div className="bg-gradient-to-br from-[#0F1D33] to-[#0C182B] border border-[#26395A] rounded-2xl p-4 sm:p-5 space-y-4 shadow-lg shadow-black/20">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-2.5 border-b border-[#1C2D4A]">
          <span className="text-xs font-bold uppercase tracking-wider text-[#E88B2A] flex items-center gap-2">
            <span className="w-5 h-5 rounded-full bg-[#E88B2A]/20 border border-[#E88B2A]/50 text-[#E88B2A] flex items-center justify-center text-[10px] font-mono">6</span>
            <Calculator className="w-4 h-4" />
            <span>Charge Breakdown (Multi-Currency)</span>
          </span>

          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 text-[11px]">
            <select
              value={selectedTemplateId}
              onChange={e => handleApplyLaneTemplate(e.target.value)}
              className="bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A]"
            >
              <option value="">Load Lane Charge Template...</option>
              {savedTemplates.map(t => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={customTplName}
                onChange={e => setCustomTplName(e.target.value)}
                placeholder="Custom template name..."
                className="flex-1 sm:w-40 bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A]"
              />
              <button
                type="button"
                onClick={handleSaveAsTemplate}
                className="px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1E3860] border border-[#26395A] text-amber-300 font-semibold flex items-center gap-1 shrink-0 transition-colors"
              >
                <BookmarkPlus className="w-3.5 h-3.5" /> Save
              </button>
            </div>
          </div>
        </div>

        {laneFill && <FilledNote text={laneFill.text} onUndo={laneFill.undo} onClose={() => setLaneFill(null)} />}

        {/* FX Reference Rates */}
        <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2.5 sm:gap-4 p-3 rounded-xl bg-[#16263F]/75 border border-[#26395A] text-[11px]">
          <span className="font-bold text-[#A8A299] uppercase text-[10px] tracking-wider">FX Reference Rates (to INR):</span>
          <div className="grid grid-cols-3 sm:flex items-center gap-2 sm:gap-3">
            {/* Fix 15b A7: USD, EUR and AED as before, plus any other currency a line uses */}
            {([...new Set(['USD', 'EUR', 'AED', ...chargeLines.map(l => l.currency).filter(c => c && c !== 'INR')])] as QuotationCurrency[]).map(ccy => (
              <label key={ccy} className="flex items-center justify-between sm:justify-start gap-1.5 bg-[#0A1628] border border-[#26395A] rounded-lg px-2 py-1 font-mono text-[#F4EFE6]">
                <span className="text-[#E88B2A] font-bold text-[10.5px]">{ccy}</span>
                <input
                  type="number"
                  step="0.05"
                  value={fxRates[ccy] ?? 0}
                  onChange={e => setFxRates(prev => ({ ...prev, [ccy]: Number(e.target.value) || 1 }))}
                  className="w-14 bg-transparent text-right focus:outline-none text-[#F4EFE6]"
                />
              </label>
            ))}
          </div>
        </div>

        {/* Quick-Add Chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] text-[#A8A299] uppercase font-bold mr-1">
            Quick-Add:
          </span>
          <button
            type="button"
            data-fill-from-tariff
            onClick={handleFillFromTariff}
            className="px-2.5 py-1 rounded-full bg-[#E88B2A] text-[#0A1628] border border-[#E88B2A] text-[11px] font-bold transition-all active:scale-95"
          >
            Fill from tariff
          </button>
          {quickChips.length === 0 && <span className="text-[10.5px] text-[#A8A299]">No charge heads yet: add them in Settings &gt; Charge Master.</span>}
          {quickChips.map(chip => (
            <button
              key={chip.code}
              type="button"
              title={chip.name}
              onClick={() => handleQuickAddChip(chip.code)}
              className="px-2.5 py-1 rounded-full bg-[#16263F] hover:bg-[#E88B2A] text-[#F4EFE6] hover:text-[#0A1628] border border-[#26395A] text-[11px] font-semibold transition-all active:scale-95"
            >
              + {chip.code}
            </button>
          ))}
        </div>

        {/* Mobile Stacked Cards (< md) */}
        <div className="space-y-2.5 md:hidden">
          {chargeLines.map(line => (
            <div key={line.id} className="p-3 rounded-xl bg-[#16263F]/80 border border-[#26395A] space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-1">
                  <input
                    type="text"
                    value={line.code}
                    onChange={e => updateLine(line.id, { code: e.target.value.toUpperCase() })}
                    className="w-16 bg-[#0A1628] border border-[#26395A] rounded-lg px-2 py-1 font-mono text-[#E88B2A] font-bold focus:outline-none focus:border-[#E88B2A]"
                  />
                  <span className="font-mono font-bold text-[#F4EFE6] ml-auto">
                    {line.currency} {line.amount.toLocaleString('en-IN')}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setChargeLines(prev => prev.filter(l => l.id !== line.id))}
                  className="p-1.5 text-rose-400 hover:bg-rose-950/50 rounded-lg"
                  title="Remove line"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <input
                type="text"
                value={line.description}
                onChange={e => updateLine(line.id, { description: e.target.value })}
                className={inputCls}
                placeholder="Charge Description"
              />
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-[9.5px] text-[#A8A299] block mb-0.5">Basis</label>
                  <select
                    value={line.basis}
                    onChange={e => setLineBasis(line.id, e.target.value as QuotationChargeBasis)}
                    className={inputCls}
                  >
                    <option value="Per Container">Per Ctr</option>
                    <option value="Per BL">Per BL</option>
                    <option value="Per CBM">Per CBM</option>
                    <option value="Per Lot">Per Lot</option>
                    {CHARGE_BASES.filter(b => b !== 'Per CBM').map(b => <option key={b} value={b}>{b}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-[9.5px] text-[#A8A299] block mb-0.5">Qty</label>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={line.qty}
                    onChange={e => updateLine(line.id, { qty: Number(e.target.value) })}
                    className={`${inputCls} font-mono text-right`}
                  />
                </div>
                <div>
                  <label className="text-[9.5px] text-[#A8A299] block mb-0.5">Currency</label>
                  <select
                    value={line.currency}
                    onChange={e => updateLine(line.id, { currency: e.target.value as QuotationCurrency })}
                    className={`${inputCls} font-mono`}
                  >
                    {CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
              </div>
              <div className={`grid ${canViewMargin ? 'grid-cols-2' : 'grid-cols-1'} gap-2`}>
                {canViewMargin && (
                  <div>
                    <label className="text-[9.5px] text-amber-300/90 block mb-0.5">Buy Rate (Internal)</label>
                    <input
                      type="number"
                      min={0}
                      value={line.buyRate || ''}
                      placeholder="Buy rate"
                      onFocus={e => e.currentTarget.select()}
                    onChange={e => updateLine(line.id, { buyRate: Number(e.target.value) })}
                      className={`${inputCls} font-mono text-amber-300 text-right`}
                    />
                  </div>
                )}
                <div>
                  <label className="text-[9.5px] text-emerald-400 block mb-0.5">Sell Rate</label>
                  <input
                    type="number"
                    min={0}
                    value={line.rate}
                    onFocus={e => e.currentTarget.select()}
                    onChange={e => updateLine(line.id, { rate: Number(e.target.value) })}
                    className={`${inputCls} font-mono text-emerald-400 font-bold text-right`}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Table (md+) */}
        <div className="hidden md:block overflow-x-auto rounded-xl border border-[#1C2D4A]">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#16263F] text-[#A8A299] text-[10px] uppercase">
              <tr>
                <th className="p-2.5">Code</th>
                <th className="p-2.5">Description</th>
                <th className="p-2.5">Basis</th>
                <th className="p-2.5 text-right">Qty</th>
                <th className="p-2.5">Ccy</th>
                {canViewMargin && <th className="p-2.5 text-right">Buy (Int)</th>}
                <th className="p-2.5 text-right">Sell Rate</th>
                <th className="p-2.5 text-right">Amount</th>
                <th className="p-2.5 text-center">Del</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1C2D4A]">
              {chargeLines.map(line => (
                <tr key={line.id} className="hover:bg-[#16263F]/40 transition-colors">
                  <td className="p-1.5">
                    <input
                      type="text"
                      value={line.code}
                      onChange={e => updateLine(line.id, { code: e.target.value.toUpperCase() })}
                      className="w-16 bg-[#16263F] border border-[#26395A] rounded-lg px-2 py-1 font-mono text-[#E88B2A] font-bold focus:outline-none focus:border-[#E88B2A]"
                    />
                  </td>
                  <td className="p-1.5">
                    <input
                      type="text"
                      value={line.description}
                      onChange={e => updateLine(line.id, { description: e.target.value })}
                      className="w-full min-w-[170px] bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1 text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A]"
                    />
                  </td>
                  <td className="p-1.5">
                    <select
                      value={line.basis}
                      onChange={e => setLineBasis(line.id, e.target.value as QuotationChargeBasis)}
                      data-quote-line-basis
                      className="bg-[#16263F] border border-[#26395A] rounded-lg px-2 py-1 text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A]"
                    >
                      <option value="Per Container">Per Container</option>
                      <option value="Per BL">Per BL</option>
                      <option value="Per CBM">Per CBM</option>
                      <option value="Per Lot">Per Lot</option>
                      {CHARGE_BASES.filter(b => b !== 'Per CBM').map(b => <option key={b} value={b}>{b}</option>)}
                    </select>
                  </td>
                  <td className="p-1.5">
                    <input
                      type="number"
                      min={0}
                      step="0.5"
                      value={line.qty}
                      onChange={e => updateLine(line.id, { qty: Number(e.target.value) })}
                      className="w-16 bg-[#16263F] border border-[#26395A] rounded-lg px-2 py-1 text-right font-mono text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A]"
                    />
                  </td>
                  <td className="p-1.5">
                    <select
                      value={line.currency}
                      onChange={e => updateLine(line.id, { currency: e.target.value as QuotationCurrency })}
                      className="bg-[#16263F] border border-[#26395A] rounded-lg px-2 py-1 font-mono text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A]"
                    >
                      {CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </td>
                  {canViewMargin && (
                    <td className="p-1.5">
                      <input
                        type="number"
                        min={0}
                        value={line.buyRate || ''}
                        onFocus={e => e.currentTarget.select()}
                    onChange={e => updateLine(line.id, { buyRate: Number(e.target.value) })}
                        className="w-20 bg-[#0A1628] border border-[#26395A] rounded-lg px-2 py-1 text-right font-mono text-amber-300 focus:outline-none focus:border-[#E88B2A]"
                      />
                    </td>
                  )}
                  <td className="p-1.5">
                    <input
                      type="number"
                      min={0}
                      value={line.rate}
                      onFocus={e => e.currentTarget.select()}
                    onChange={e => updateLine(line.id, { rate: Number(e.target.value) })}
                      className="w-20 bg-[#16263F] border border-[#26395A] rounded-lg px-2 py-1 text-right font-mono text-emerald-400 font-bold focus:outline-none focus:border-[#E88B2A]"
                    />
                  </td>
                  <td className="p-1.5 text-right font-mono font-bold text-[#F4EFE6] whitespace-nowrap">
                    {line.currency} {line.amount.toLocaleString('en-IN')}
                  </td>
                  <td className="p-1.5 text-center">
                    <button
                      type="button"
                      onClick={() => setChargeLines(prev => prev.filter(l => l.id !== line.id))}
                      className="p-1 text-rose-400 hover:bg-rose-950/50 rounded-lg"
                      title="Remove line"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Summary & Internal Gross Margin Strip */}
        <div className={`grid grid-cols-1 ${canViewMargin ? 'md:grid-cols-3' : 'md:grid-cols-2'} gap-3 pt-2 border-t border-[#1C2D4A] text-xs`}>
          <div className="p-3.5 rounded-xl bg-[#16263F] border border-[#26395A] space-y-1.5">
            <span className="text-[10px] uppercase font-bold text-[#A8A299]">Totals by Currency</span>
            <div className="flex flex-wrap gap-2 font-mono font-bold text-[#F4EFE6]">
              {(['USD', ...CURRENCIES.filter(c => c !== 'USD')] as QuotationCurrency[])
                .filter(c => financials.currencyTotals[c] > 0)
                .map(c => (
                  <span key={c} className="px-2.5 py-0.5 rounded-md bg-[#0A1628] border border-[#26395A] text-sky-300">
                    {c} {financials.currencyTotals[c].toLocaleString('en-IN')}
                  </span>
                ))}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#16263F] border border-[#26395A] flex justify-between items-center">
            <div>
              <span className="text-[10px] uppercase font-bold text-[#A8A299] block">Customer Quote Total (INR Eqv.)</span>
              <strong className="font-mono text-lg text-[#E88B2A]">
                ₹{financials.sellTotalINR.toLocaleString('en-IN')}
              </strong>
            </div>
            <span className="p-2 rounded-lg bg-[#E88B2A]/15 text-[#E88B2A]">
              <DollarSign className="w-5 h-5" />
            </span>
          </div>

          {canViewMargin && (
            <div className="p-3.5 rounded-xl bg-emerald-950/30 border border-emerald-700/50 flex justify-between items-center gap-2">
              <div>
                <span className="text-[10px] uppercase font-bold text-emerald-300 block">
                  Projected Gross Margin (Internal Only)
                </span>
                <strong className="font-mono text-lg text-emerald-400">
                  {financials.buyMissing
                    ? <span className="text-amber-400">Buy rate missing</span>
                    : <>₹{financials.marginINR.toLocaleString('en-IN')} ({financials.marginPct}%)</>}
                </strong>
              </div>
              <span className="text-[10px] text-[#A8A299] font-mono text-right shrink-0">
                Buy ₹{financials.buyTotalINR.toLocaleString('en-IN')}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Section 7: Terms, Payment, Bank & Sign-Off */}
      <div className="bg-gradient-to-br from-[#0F1D33] to-[#0C182B] border border-[#26395A] rounded-2xl p-4 sm:p-5 space-y-3.5 shadow-lg shadow-black/20">
        <span className="text-xs font-bold uppercase tracking-wider text-[#E88B2A] flex items-center gap-2 pb-2.5 border-b border-[#1C2D4A]">
          <span className="w-5 h-5 rounded-full bg-[#E88B2A]/20 border border-[#E88B2A]/50 text-[#E88B2A] flex items-center justify-center text-[10px] font-mono">7</span>
          <FileSignature className="w-4 h-4" />
          <span>Terms, Bank/UPI &amp; Signatory</span>
        </span>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="text-[10px] font-semibold uppercase tracking-wide text-[#A8A299] block mb-1">Terms Template</label>
            <select
              value={termsTemplate}
              onChange={e => handleTermsTemplateSelect(e.target.value)}
              className={inputCls}
            >
              {TERMS_TEMPLATES.map(t => (
                <option key={t.label} value={t.label}>{t.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[10px] font-semibold uppercase tracking-wide text-[#A8A299] block mb-1">Payment Terms</label>
            <input
              type="text"
              value={paymentTerms}
              onChange={e => setPaymentTerms(e.target.value)}
              className={inputCls}
            />
          </div>
          <div>
            <label className="text-[10px] font-semibold uppercase tracking-wide text-[#A8A299] block mb-1">Authorized Signatory</label>
            <select
              value={signatoryName}
              onChange={e => handleSignatoryChange(e.target.value)}
              className={inputCls}
            >
              {!signers.some(u => u.name === signatoryName) && <option value={signatoryName}>{signatoryName || 'Choose who signs'}</option>}
              {signers.map(u => (
                <option key={u.id} value={u.name}>
                  {[u.name, realSignerText(u.title)].filter(Boolean).join(' — ')}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="text-[10px] font-semibold uppercase tracking-wide text-[#A8A299] block mb-1">Terms &amp; Conditions Clause (Editable per Quote)</label>
          <textarea
            rows={3}
            value={termsConditions}
            onChange={e => setTermsConditions(e.target.value)}
            className={`${inputCls} leading-relaxed`}
          />
        </div>

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-3.5 rounded-xl bg-[#16263F] border border-[#26395A] text-[11px]">
          <div className="space-y-0.5 min-w-0">
            <span className="font-bold text-[#E88B2A] uppercase text-[10px] flex items-center gap-1">
              <QrCode className="w-3.5 h-3.5" /> Auto-Linked Bank &amp; Booking Advance UPI
            </span>
            <p className="text-[#F4EFE6] break-words">
              {primaryBank?.bankName || '—'} · A/C {primaryBank?.accountNumber || '—'} · IFSC {primaryBank?.ifsc || '—'} · SWIFT {primaryBank?.swift || '—'}
            </p>
            <p className="font-mono text-emerald-400 break-all">
              UPI: {primaryBank?.upiId || '—'} · Signatory: {[signatoryName, signatoryRole].filter(Boolean).join(', ') || '—'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleSaveRateBuilder}
            className="w-full md:w-auto justify-center px-5 py-2.5 rounded-xl bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs flex items-center gap-2 shrink-0 shadow-md shadow-[#E88B2A]/20 transition-all active:scale-95"
          >
            <Save className="w-4 h-4" /> Save Quote Rate Card &amp; Terms
          </button>
        </div>
      </div>
    </div>
  );
};
