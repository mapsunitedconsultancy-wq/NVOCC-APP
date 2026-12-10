import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { SalesQuotation } from '../../types/v4Types';
import { getPortDisplayName } from '../../utils/portUtils';
import { Shipment } from '../../types';
import { addDays, formatDateDMY, getSystemDate } from '../../utils/systemClock';
import {
  TrendingUp,
  Plus,
  Search,
  Filter,
  DollarSign,
  Clock,
  CheckCircle2,
  XCircle,
  FileText,
  User,
  ArrowRight,
  Send,
  MessageSquare,
  BarChart2,
  Calendar,
  Layers,
  ChevronRight,
  Ship,
  Printer,
  ArrowLeft,
  ShieldAlert,
  ExternalLink
} from 'lucide-react';

const STAGES: Array<SalesQuotation['stage']> = [
  'RFQ Received',
  'Quote Drafted',
  'Sent to Customer',
  'Negotiating',
  'Won',
  'Lost'
];

export const QuotationPipelinePage: React.FC = () => {
  const { salesQuotations, addSalesQuotation, updateSalesQuotation, addShipment, setActiveView, setViewParam, viewParam, setActivePrintDoc, sendMessage, carrierRates, parties, showToast, currentUser } = useApp();

  const [activeTab, setActiveTab] = useState<'funnel' | 'analytics' | 'intake'>('funnel');
  const [filterSalesPerson, setFilterSalesPerson] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedQuote, setSelectedQuote] = useState<SalesQuotation | null>(null);

  const detailQuote = viewParam && !viewParam.startsWith('filter:')
    ? (salesQuotations.find(q => q.id === viewParam || q.quoteNumber === viewParam) || selectedQuote)
    : selectedQuote;

  const handleOpenQuotePdf = (quote: SalesQuotation) => {
    const matchedParty = parties.find(p => p.id === quote.customerId || p.name.toLowerCase() === quote.customerName.toLowerCase());
    const preferredCarrier = quote.carrierOptions?.[0];
    const baseUsd = preferredCarrier?.baseFreightUSD ?? Math.round(quote.offeredRateUSD * 0.88);
    const surchargesUsd = preferredCarrier?.surchargesUSD ?? Math.max(0, quote.offeredRateUSD - baseUsd);
    const originInr = quote.originChargesINR ?? 18500;
    const destInr = quote.destinationChargesINR ?? 0;
    const totalPriceInr = Math.round(quote.offeredRateUSD * quote.containerCount * 84.2) + originInr + destInr;

    setActivePrintDoc({
      type: 'QUOTE',
      data: {
        quoteNumber: quote.quoteNumber,
        validUntil: quote.validTill,
        customerName: quote.customerName,
        customerEmail: matchedParty?.email || 'exports@client.in',
        customerPhone: matchedParty?.phone || '+91 98250 88214',
        polName: getPortDisplayName(quote.pol),
        podName: getPortDisplayName(quote.pod),
        equipmentType: `${quote.containerCount}x${quote.containerType}`,
        carrierName: quote.selectedCarrier || preferredCarrier?.carrier || 'MSC / Maersk Line',
        baseFreightUSD: baseUsd * quote.containerCount,
        surchargesUSD: surchargesUsd * quote.containerCount,
        localChargesINR: originInr,
        destinationChargesINR: destInr,
        totalPriceINR: totalPriceInr,
        paymentTerms: quote.paymentTerms || 'Credit 30 Days',
        incoterm: quote.incoterm || 'CIF',
        commodity: quote.commodity,
        isHazardous: quote.isHazardous,
        unNumber: quote.unNumber,
        termsConditions: quote.termsConditions,
      },
    });
  };

  // Convert Won Quote to Live Ocean Booking
  const handleConvertToBooking = (quote: SalesQuotation) => {
    const nextSeq = Math.floor(1000 + Math.random() * 9000);
    const newShipmentId = `MAPS-24${nextSeq}`;
    const newShipment: Shipment = {
      id: newShipmentId,
      referenceNo: quote.quoteNumber,
      bookingNo: `BKG-Q-${nextSeq}`,
      mblNo: `MSKU${nextSeq}00`,
      hblNo: `MAPS-HBL-24${nextSeq}-01`,
      jobType: 'Export',
      mode: 'Ocean',
      serviceType: 'FCL',
      incoterm: 'CIF',
      status: 'booked',
      statusLabel: 'Booked from Won Quote',
      createdDate: '15 Oct 2026',
      assignedTo: quote.salesPerson,
      shipperId: 'p-krishna',
      shipperName: quote.customerName,
      shipperAddress: 'Plot 48, GIDC Phase II, Morbi, Gujarat 363641',
      shipperGstin: '24AABCK1234D1Z5',
      consigneeId: 'p-consignee',
      consigneeName: 'Global Importers AG',
      consigneeAddress: 'Port Free Zone, ' + quote.pod,
      consigneeCountry: 'Destination Country',
      agentId: 'agent-1',
      agentName: 'Hamburg Shipping Services GmbH',
      placeOfReceipt: 'Morbi, Gujarat',
      polCode: quote.pol.includes('INMUN') ? 'INMUN' : 'INIXY',
      polName: quote.pol,
      podCode: quote.pod.slice(0, 5),
      podName: quote.pod,
      placeOfDelivery: quote.pod,
      carrierId: 'c-msc',
      carrierName: quote.carrierOptions?.[0]?.carrier || 'MSC',
      carrierScac: 'MSCU',
      vesselName: 'MSC JADE',
      voyageNumber: '437W',
      etd: '24 Oct 2026',
      eta: '25 Nov 2026',
      transitDays: 32,
      cyCutoff: '22 Oct 2026 18:00',
      siCutoff: '21 Oct 2026 12:00',
      vgmCutoff: '22 Oct 2026 10:00',
      docCutoff: '21 Oct 2026 17:00',
      cargoDescription: quote.commodity,
      hsCode: '69072100',
      packagesCount: quote.containerCount * 450,
      packageType: 'Bags on Pallets',
      grossWeight: quote.containerCount * 24000,
      netWeight: quote.containerCount * 23500,
      volumeCbm: quote.containerCount * 58.0,
      marksAndNumbers: `MAPS / ${quote.pod.slice(0, 5)} / ${newShipmentId}`,
      isHazardous: false,
      isTempControlled: quote.containerType.includes('RF'),
      containers: [
        {
          id: 'cntr-' + Date.now(),
          containerNumber: 'MSKU' + Math.floor(2000000 + Math.random() * 8000000),
          equipmentType: quote.containerType.includes('40') ? "40'HC" : "20'GP",
          sealNumber: 'KL' + Math.floor(100000 + Math.random() * 900000),
          tareWeight: 3880,
          cargoWeight: 24000,
          grossWeight: 27880,
          vgmWeight: 27880,
          vgmMethod: 'SM1',
          vgmCertifier: 'Port Weighbridge',
          vgmDate: '15 Oct 2026',
          currentLocation: 'Morbi CFS Depot',
          status: 'Booking Created',
          freeTimeDays: 14,
          freeTimeExpiry: '08 Dec 2026',
          demurragePerDay: 4800
        }
      ],
      charges: [
        {
          id: 'chg-1',
          chargeCode: 'BAS',
          chargeName: 'Ocean Freight (Won Quote Rate)',
          category: 'Ocean Freight',
          currency: 'USD',
          amount: quote.offeredRateUSD * quote.containerCount,
          rate: 84.0,
          amountInINR: Math.round(quote.offeredRateUSD * quote.containerCount * 84.0),
          billedTo: 'shipper',
          paymentTerm: 'Prepaid',
          status: 'pending'
        }
      ],
      totalRevenueINR: Math.round(quote.offeredRateUSD * quote.containerCount * 84.0) + 15500,
      totalCostINR: Math.round(quote.offeredRateUSD * quote.containerCount * 84.0 * 0.85),
      marginINR: quote.marginINR || 35000,
      marginPercent: 18.0,
      events: [
        {
          id: 'ev-1',
          timestamp: '15 Oct 2026 14:00',
          title: 'Booking Converted from Won Quote',
          location: 'Gandhidham HQ Sales Desk',
          description: `Successfully converted won sales quote ${quote.quoteNumber} for ${quote.customerName} into live ocean job.`,
          category: 'booking',
          source: 'MANUAL',
          user: quote.salesPerson
        }
      ]
    };

    addShipment(newShipment);
    showToast('success', 'Quote Converted to Live Booking!', `Created ocean shipment ${newShipmentId} with contracted freight rates.`);
    setActiveView('shipments');
    setViewParam(newShipmentId);
  };

  // New RFQ State
  const [customerName, setCustomerName] = useState('Krishna Ceramics');
  const [pol, setPol] = useState('Mundra (INMUN)');
  const [pod, setPod] = useState('Jebel Ali (AEJEA)');
  const [containerType, setContainerType] = useState('20GP');
  const [containerCount, setContainerCount] = useState(5);
  const [commodity, setCommodity] = useState('Ceramic Vitrified Tiles');
  const [targetRateUSD, setTargetRateUSD] = useState('750');
  const [offeredRateUSD, setOfferedRateUSD] = useState('820');
  const [marginINR, setMarginINR] = useState('35000');
  const [requiredByDate, setRequiredByDate] = useState(() => formatDateDMY(addDays(getSystemDate(), 10)));
  const [validDays, setValidDays] = useState<number>(15);
  const [rfqIncoterm, setRfqIncoterm] = useState<string>('CIF');
  const [cargoWeightKg, setCargoWeightKg] = useState<number>(24000);
  const [cargoVolumeCbm, setCargoVolumeCbm] = useState<number>(58);
  const [rfqHazardous, setRfqHazardous] = useState<boolean>(false);
  const [rfqDgClass, setRfqDgClass] = useState<string>('Class 8');
  const [rfqUnNumber, setRfqUnNumber] = useState<string>('UN 1823');
  const [originChargesINR, setOriginChargesINR] = useState<number>(18500);
  const [destinationChargesINR, setDestinationChargesINR] = useState<number>(12000);
  const [paymentTerms, setPaymentTerms] = useState<string>('Credit 30 Days');
  const [termsConditions, setTermsConditions] = useState<string>('14 days free time at POD. BAF/CAF locked until quote expiry date.');
  const [salesPerson, setSalesPerson] = useState<string>('Commercial Desk');

  // Filtered quotes
  const filteredQuotes = salesQuotations.filter(q => {
    const matchSales = filterSalesPerson === 'ALL' || q.salesPerson === filterSalesPerson;
    const matchQuery = q.customerName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      q.quoteNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
      q.pod.toLowerCase().includes(searchQuery.toLowerCase());
    return matchSales && matchQuery;
  });

  // Calculate Pipeline Analytics
  const totalQuotes = salesQuotations.length;
  const wonQuotes = salesQuotations.filter(q => q.stage === 'Won').length;
  const lostQuotes = salesQuotations.filter(q => q.stage === 'Lost').length;
  const winRate = totalQuotes > 0 ? Math.round((wonQuotes / (wonQuotes + lostQuotes || 1)) * 100) : 0;
  const totalPipelineValueUSD = salesQuotations
    .filter(q => q.stage !== 'Lost' && q.stage !== 'Expired')
    .reduce((acc, q) => acc + (q.offeredRateUSD * q.containerCount), 0);

  const handleCreateRfq = (e: React.FormEvent) => {
    e.preventDefault();
    const offeredNum = Number(offeredRateUSD) || 820;
    const matchedParty = parties.find(p => p.name.toLowerCase() === customerName.toLowerCase());
    const newQ: SalesQuotation = {
      id: 'quote-pipe-' + Date.now(),
      quoteNumber: `Q-2026-${Math.floor(1000 + Math.random() * 9000)}`,
      customerId: matchedParty?.id || ('p-' + Date.now()),
      customerName,
      pol,
      pod,
      containerType,
      containerCount: Number(containerCount),
      commodity,
      targetRateUSD: targetRateUSD ? Number(targetRateUSD) : undefined,
      offeredRateUSD: offeredNum,
      marginINR: Number(marginINR) || 25000,
      validTill: formatDateDMY(addDays(getSystemDate(), Math.max(1, validDays))),
      requiredByDate,
      salesPerson,
      stage: 'RFQ Received',
      ageDays: 0,
      createdAt: 'Today',
      paymentTerms,
      incoterm: rfqIncoterm,
      cargoWeightKg,
      volumeCbm: cargoVolumeCbm,
      isHazardous: rfqHazardous,
      dgClass: rfqHazardous ? rfqDgClass : undefined,
      unNumber: rfqHazardous ? rfqUnNumber : undefined,
      originChargesINR,
      destinationChargesINR,
      termsConditions,
      carrierOptions: [
        { carrier: 'Maersk Line', transitDays: 21, baseFreightUSD: Math.round(offeredNum * 0.82), surchargesUSD: Math.round(offeredNum * 0.08), totalUSD: Math.round(offeredNum * 0.90), validTill: formatDateDMY(addDays(getSystemDate(), validDays)), frequency: 'Weekly (ME2)' },
        { carrier: 'MSC', transitDays: 23, baseFreightUSD: Math.round(offeredNum * 0.80), surchargesUSD: Math.round(offeredNum * 0.07), totalUSD: Math.round(offeredNum * 0.87), validTill: formatDateDMY(addDays(getSystemDate(), validDays)), frequency: '2 sailings/week' },
        { carrier: 'CMA CGM', transitDays: 24, baseFreightUSD: Math.round(offeredNum * 0.84), surchargesUSD: Math.round(offeredNum * 0.09), totalUSD: Math.round(offeredNum * 0.93), validTill: formatDateDMY(addDays(getSystemDate(), validDays)), frequency: 'Weekly (EPIC)' },
      ]
    };
    addSalesQuotation(newQ);
    setActiveTab('funnel');
  };

  const handleMoveStage = (id: string, newStage: SalesQuotation['stage']) => {
    updateSalesQuotation(id, { stage: newStage });
    showToast('info', 'Stage Updated', `Moved to ${newStage}`);
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#0F1D33] border border-[#26395A] rounded-2xl p-4 sm:p-5 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-xl bg-[#E88B2A]/20 text-[#E88B2A]">
              <TrendingUp className="w-5 h-5" />
            </span>
            <div>
              <h1 className="text-xl font-display font-black text-[#F4EFE6] tracking-tight">
                Quotation Pipeline &amp; Sales CRM
              </h1>
              <p className="text-xs text-[#A8A299]">
                Live Quotation Kanban Funnel &bull; Carrier Rate Multi-Option Builder &bull; Commercial Desk Analytics
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#16263F] rounded-lg">
            <button
              onClick={() => setActiveTab('funnel')}
              className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors ${
                activeTab === 'funnel' ? 'bg-[#E88B2A] text-[#0A1628]' : 'text-[#A8A299] hover:text-[#F4EFE6]'
              }`}
            >
              Kanban Funnel
            </button>
            <button
              onClick={() => setActiveTab('analytics')}
              className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors ${
                activeTab === 'analytics' ? 'bg-[#E88B2A] text-[#0A1628]' : 'text-[#A8A299] hover:text-[#F4EFE6]'
              }`}
            >
              Pipeline Analytics
            </button>
            <button
              onClick={() => setActiveTab('intake')}
              className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors ${
                activeTab === 'intake' ? 'bg-[#E88B2A] text-[#0A1628]' : 'text-[#A8A299] hover:text-[#F4EFE6]'
              }`}
            >
              + Create RFQ
            </button>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Active Pipeline</span>
            <span className="p-1.5 rounded-lg bg-sky-950/60 text-sky-400">
              <DollarSign className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-[#F4EFE6] font-mono">
            ${totalPipelineValueUSD.toLocaleString()}
          </span>
          <span className="text-[11px] text-[#A8A299] block mt-1">Total active deal volume</span>
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Win Rate (30 Days)</span>
            <span className="p-1.5 rounded-lg bg-emerald-950/60 text-emerald-400">
              <TrendingUp className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-emerald-400 font-mono">{winRate}%</span>
          <span className="text-[11px] text-emerald-300/80 block mt-1">{wonQuotes} Won / {lostQuotes} Lost deals</span>
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Avg Quote-to-Close</span>
            <span className="p-1.5 rounded-lg bg-amber-950/60 text-amber-400">
              <Clock className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-[#F4EFE6] font-mono">4.2 Days</span>
          <span className="text-[11px] text-[#A8A299] block mt-1">Faster than 7d industry average</span>
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Top Trade Desk</span>
            <span className="p-1.5 rounded-lg bg-purple-950/60 text-purple-400">
              <User className="w-4 h-4" />
            </span>
          </div>
          <span className="text-base font-bold text-[#F4EFE6] truncate block">Commercial Desk</span>
          <span className="text-[11px] text-purple-300/80 block mt-1">₹4.8L gross margin booked</span>
        </div>
      </div>

      {/* Screen 0: Quote Detail View (/quotes/:id - L22 & L30) */}
      {detailQuote ? (() => {
        const pastShipperQuotes = salesQuotations.filter(
          q => q.id !== detailQuote.id && q.customerName.toLowerCase() === detailQuote.customerName.toLowerCase()
        ).slice(0, 5);
        const linkedParty = parties.find(
          p => p.id === detailQuote.customerId || p.name.toLowerCase() === detailQuote.customerName.toLowerCase()
        );
        return (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#0F1D33] border border-[#26395A] rounded-2xl p-4">
              <div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedQuote(null);
                    setViewParam(undefined);
                  }}
                  className="flex items-center gap-1.5 text-xs text-[#A8A299] hover:text-[#F4EFE6] mb-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Back to Quotation Pipeline
                </button>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-xl font-black font-mono text-[#E88B2A]">{detailQuote.quoteNumber}</h2>
                  <span className="px-2 py-0.5 rounded bg-[#16263F] border border-[#26395A] text-xs font-bold text-[#F4EFE6]">
                    {detailQuote.stage}
                  </span>
                  {detailQuote.incoterm && (
                    <span className="px-2 py-0.5 rounded bg-sky-950 text-sky-300 border border-sky-800 text-[10px] font-mono font-bold">
                      {detailQuote.incoterm}
                    </span>
                  )}
                  {detailQuote.isHazardous && (
                    <span className="px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-800 text-[10px] font-bold flex items-center gap-1">
                      <ShieldAlert className="w-3 h-3" /> IMDG {detailQuote.unNumber || detailQuote.dgClass}
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#A8A299] mt-0.5">
                  {detailQuote.customerName} • {getPortDisplayName(detailQuote.pol)} &rarr; {getPortDisplayName(detailQuote.pod)}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {linkedParty && (
                  <button
                    type="button"
                    onClick={() => {
                      setViewParam(linkedParty.id);
                      setActiveView('crm');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1E3860] border border-[#26395A] text-xs font-semibold text-sky-300 flex items-center gap-1"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> Open in CRM
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    sendMessage({
                      partyName: detailQuote.customerName,
                      channel: 'WhatsApp',
                      recipient: `${detailQuote.customerName} (${linkedParty?.phone || '+91 98250 88214'})`,
                      shipmentId: detailQuote.quoteNumber,
                      direction: 'Outbound',
                      status: 'Delivered',
                      body: `Gentle follow-up on Quote ${detailQuote.quoteNumber} (${getPortDisplayName(detailQuote.pol)} -> ${getPortDisplayName(detailQuote.pod)}) at $${detailQuote.offeredRateUSD}/${detailQuote.containerType}. Valid till ${detailQuote.validTill}.`,
                    });
                  }}
                  className="px-3 py-1.5 rounded-lg bg-emerald-950/70 hover:bg-emerald-900 border border-emerald-700 text-emerald-300 text-xs font-semibold flex items-center gap-1"
                >
                  <MessageSquare className="w-3.5 h-3.5" /> Send Follow-Up
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenQuotePdf(detailQuote)}
                  className="px-3.5 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs flex items-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" /> Generate Quote PDF
                </button>
                {detailQuote.stage === 'Won' && (
                  <button
                    type="button"
                    onClick={() => handleConvertToBooking(detailQuote)}
                    className="px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-bold text-xs flex items-center gap-1.5"
                  >
                    <Ship className="w-3.5 h-3.5" /> Convert to Booking
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="lg:col-span-2 space-y-4">
                <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <span className="text-[#A8A299] block text-[10px] uppercase">Equipment</span>
                    <strong className="font-mono text-[#F4EFE6]">{detailQuote.containerCount} x {detailQuote.containerType}</strong>
                  </div>
                  <div>
                    <span className="text-[#A8A299] block text-[10px] uppercase">Offered Sell Rate</span>
                    <strong className="font-mono text-emerald-400">${detailQuote.offeredRateUSD.toLocaleString()} / unit</strong>
                  </div>
                  <div>
                    <span className="text-[#A8A299] block text-[10px] uppercase">Est. Gross Margin</span>
                    <strong className="font-mono text-[#E88B2A]">₹{(detailQuote.marginINR || 0).toLocaleString('en-IN')}</strong>
                  </div>
                  <div>
                    <span className="text-[#A8A299] block text-[10px] uppercase">Valid Until</span>
                    <strong className="font-mono text-[#F4EFE6]">{detailQuote.validTill}</strong>
                  </div>
                  <div>
                    <span className="text-[#A8A299] block text-[10px] uppercase">Commodity / Wt</span>
                    <strong className="text-[#F4EFE6]">{detailQuote.commodity} ({(detailQuote.cargoWeightKg || 24000).toLocaleString()} KG)</strong>
                  </div>
                  <div>
                    <span className="text-[#A8A299] block text-[10px] uppercase">Origin Charges</span>
                    <strong className="font-mono text-[#F4EFE6]">₹{(detailQuote.originChargesINR ?? 18500).toLocaleString('en-IN')}</strong>
                  </div>
                  <div>
                    <span className="text-[#A8A299] block text-[10px] uppercase">Dest. Charges</span>
                    <strong className="font-mono text-[#F4EFE6]">₹{(detailQuote.destinationChargesINR ?? 0).toLocaleString('en-IN')}</strong>
                  </div>
                  <div>
                    <span className="text-[#A8A299] block text-[10px] uppercase">Payment Terms</span>
                    <strong className="text-[#F4EFE6]">{detailQuote.paymentTerms}</strong>
                  </div>
                </div>

                {/* Multi-Carrier Rate Comparison Matrix (L23) */}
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
                          <th className="p-2.5 text-right">Buy Total (USD)</th>
                          <th className="p-2.5 text-right">Sell Rate (USD)</th>
                          <th className="p-2.5 text-right">Est. Margin/Ctr</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1C2D4A]">
                        {(detailQuote.carrierOptions || []).map((opt, idx) => {
                          const unitMarginUsd = detailQuote.offeredRateUSD - opt.totalUSD;
                          return (
                            <tr key={idx} className="hover:bg-[#16263F]/40">
                              <td className="p-2.5 font-sans font-bold text-[#F4EFE6]">{opt.carrier}</td>
                              <td className="p-2.5 text-[#A8A299]">{opt.transitDays} days</td>
                              <td className="p-2.5 font-sans text-[#A8A299]">{opt.frequency}</td>
                              <td className="p-2.5 text-right text-amber-300">${opt.totalUSD}</td>
                              <td className="p-2.5 text-right text-sky-300 font-bold">${detailQuote.offeredRateUSD}</td>
                              <td className={`p-2.5 text-right font-bold ${unitMarginUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                {unitMarginUsd >= 0 ? '+' : ''}${unitMarginUsd} (₹{Math.round(unitMarginUsd * 84.2).toLocaleString('en-IN')})
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* Shipper Past Quotes Sidebar */}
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
                        onClick={() => {
                          setSelectedQuote(pq);
                          setViewParam(pq.id || pq.quoteNumber);
                        }}
                        className="p-2.5 rounded-lg bg-[#16263F] border border-[#26395A] hover:border-[#E88B2A]/60 cursor-pointer flex justify-between items-center text-xs"
                      >
                        <div>
                          <span className="font-mono font-bold text-[#E88B2A] block">{pq.quoteNumber}</span>
                          <span className="text-[10px] text-[#A8A299]">{getPortDisplayName(pq.pod)} · {pq.containerCount}x{pq.containerType}</span>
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
          </div>
        );
      })() : (
      <>
      {/* Screen 1: Kanban Funnel */}
      {activeTab === 'funnel' && (
        <div className="space-y-4">
          {/* Filter Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#0F1D33] border border-[#26395A] rounded-xl p-3">
            <div className="flex items-center gap-2">
              <span className="text-xs text-[#A8A299] font-semibold">Filter Desk:</span>
              <select
                value={filterSalesPerson}
                onChange={e => setFilterSalesPerson(e.target.value)}
                className="bg-[#16263F] border border-[#26395A] text-xs text-[#F4EFE6] rounded-lg px-2.5 py-1"
              >
                <option value="ALL">All Desks</option>
                <option value="Commercial Desk">Commercial Desk</option>
                <option value="Mundra Export Desk">Mundra Export Desk</option>
                <option value="Company Owner">Company Owner</option>
              </select>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#A8A299]" />
              <input
                type="text"
                placeholder="Search quotes, customer, POD..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full sm:w-64 pl-9 pr-3 py-1.5 text-xs bg-[#16263F] border border-[#26395A] rounded-lg text-[#F4EFE6] placeholder-[#6E6A64] focus:outline-none focus:border-[#E88B2A]"
              />
            </div>
          </div>

          {/* Kanban Columns */}
          <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-6 gap-3 overflow-x-auto pb-4">
            {STAGES.map(stage => {
              const stageQuotes = filteredQuotes.filter(q => q.stage === stage);
              return (
                <div key={stage} className="bg-[#0F1D33] border border-[#26395A] rounded-xl flex flex-col min-w-[210px]">
                  <div className="p-3 border-b border-[#1C2D4A] flex justify-between items-center bg-[#16263F]/50">
                    <h3 className="text-xs font-bold text-[#F4EFE6] tracking-tight">{stage}</h3>
                    <span className="px-1.5 py-0.2 rounded text-[10px] font-mono font-bold bg-[#0A1628] text-amber-300 border border-[#26395A]">
                      {stageQuotes.length}
                    </span>
                  </div>

                  <div className="p-2 space-y-2 flex-1 overflow-y-auto max-h-[600px]">
                    {stageQuotes.map(quote => (
                      <div
                        key={quote.id}
                        onClick={() => {
                          setSelectedQuote(quote);
                          setViewParam(quote.id || quote.quoteNumber);
                        }}
                        className="bg-[#16263F] border border-[#26395A] hover:border-[#E88B2A]/50 rounded-lg p-3 text-xs space-y-2 transition-all shadow-sm group cursor-pointer"
                      >
                        <div className="flex justify-between items-start gap-1">
                          <span className="font-mono font-bold text-[#E88B2A] text-[11px] group-hover:underline">{quote.quoteNumber}</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                handleOpenQuotePdf(quote);
                              }}
                              className="p-1 rounded bg-[#0A1628] text-[#A8A299] hover:text-[#E88B2A]"
                              title="Generate Quote PDF"
                            >
                              <Printer className="w-3 h-3" />
                            </button>
                            <span className="text-[10px] text-[#A8A299] font-mono">{quote.ageDays}d old</span>
                          </div>
                        </div>

                        <div>
                          <p title={quote.customerName} className="font-bold text-[#F4EFE6] text-xs leading-snug truncate">{quote.customerName}</p>
                          <p title={`${getPortDisplayName(quote.pol)} -> ${getPortDisplayName(quote.pod)}`} className="text-[11px] text-[#A8A299] truncate">
                            {getPortDisplayName(quote.pol)} &rarr; <span className="text-sky-400 font-semibold">{getPortDisplayName(quote.pod)}</span>
                          </p>
                        </div>

                        <div className="pt-2 border-t border-[#26395A] flex justify-between items-center text-[11px]">
                          <span className="font-mono text-[#F4EFE6] font-bold">
                            {quote.containerCount}x{quote.containerType}
                          </span>
                          <span className="font-mono font-bold text-emerald-400">
                            ${(quote.offeredRateUSD * quote.containerCount).toLocaleString()}
                          </span>
                        </div>

                        {/* Move stage controls */}
                        <div onClick={e => e.stopPropagation()} className="pt-1 flex items-center justify-between text-[10px] text-[#A8A299]">
                          <span title={quote.salesPerson} className="truncate">{quote.salesPerson.split(' ')[0]}</span>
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
                            {stage === 'Won' && (
                              <button
                                onClick={() => handleConvertToBooking(quote)}
                                className="w-full mt-2 py-1 px-2 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-[10px] flex items-center justify-center gap-1 shadow-sm transition-colors cursor-pointer"
                                title="Create live ocean shipment from this won quote with contracted rates"
                              >
                                <Ship className="w-3 h-3" />
                                <span>+ Convert to Booking</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                    {stageQuotes.length === 0 && (
                      <div className="p-4 text-center text-[#6E6A64] text-[11px] italic">
                        No quotes
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Screen 2: Expanded RFQ Intake Form (L23) */}
      {activeTab === 'intake' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        <div className="lg:col-span-2 bg-[#0F1D33] border border-[#26395A] rounded-2xl p-6 space-y-4">
          <div className="flex justify-between items-center pb-3 border-b border-[#1C2D4A]">
            <h2 className="text-base font-bold text-[#F4EFE6] flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#E88B2A]" />
              <span>Intake New Freight RFQ &amp; Multi-Carrier Quote Builder</span>
            </h2>
            <button
              onClick={() => setActiveTab('funnel')}
              className="px-3 py-1 text-xs text-[#A8A299] bg-[#16263F] rounded-lg"
            >
              Back to Funnel
            </button>
          </div>

          <form onSubmit={handleCreateRfq} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[#A8A299] block mb-1">Customer / Shipper Name:</label>
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={e => setCustomerName(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-xl p-2.5 text-[#F4EFE6]"
                />
              </div>

              <div>
                <label className="text-[#A8A299] block mb-1">Incoterm:</label>
                <select
                  value={rfqIncoterm}
                  onChange={e => setRfqIncoterm(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-xl p-2.5 text-[#F4EFE6]"
                >
                  <option value="EXW">EXW — Ex Works</option>
                  <option value="FOB">FOB — Free On Board</option>
                  <option value="CIF">CIF — Cost Insurance Freight</option>
                  <option value="CFR">CFR — Cost &amp; Freight</option>
                  <option value="DAP">DAP — Delivered at Place</option>
                  <option value="DDP">DDP — Delivered Duty Paid</option>
                  <option value="DPU">DPU — Delivered Place Unloaded</option>
                </select>
              </div>

              <div>
                <label className="text-[#A8A299] block mb-1">Assigned Desk:</label>
                <select
                  value={salesPerson}
                  onChange={e => setSalesPerson(e.target.value as any)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-xl p-2.5 text-[#F4EFE6]"
                >
                  <option value="Commercial Desk">Commercial Desk</option>
                  <option value="Mundra Export Desk">Mundra Export Desk</option>
                  <option value="Kandla Trade Desk">Kandla Trade Desk</option>
                  <option value="Company Owner">Company Owner</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[#A8A299] block mb-1">Port of Loading (POL):</label>
                <input
                  type="text"
                  required
                  value={pol}
                  onChange={e => setPol(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-xl p-2.5 text-[#F4EFE6]"
                />
              </div>

              <div>
                <label className="text-[#A8A299] block mb-1">Port of Discharge (POD):</label>
                <input
                  type="text"
                  required
                  value={pod}
                  onChange={e => setPod(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-xl p-2.5 text-[#F4EFE6]"
                />
              </div>

              <div>
                <label className="text-[#A8A299] block mb-1">Quote Valid For (Days):</label>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={validDays}
                  onChange={e => setValidDays(Number(e.target.value))}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-xl p-2.5 text-[#F4EFE6] font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="text-[#A8A299] block mb-1">Container Type:</label>
                <select
                  value={containerType}
                  onChange={e => setContainerType(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-xl p-2.5 text-[#F4EFE6]"
                >
                  <option value="20GP">20' General Purpose</option>
                  <option value="40HC">40' High Cube</option>
                  <option value="40GP">40' General Purpose</option>
                  <option value="20RF">20' Reefer</option>
                </select>
              </div>

              <div>
                <label className="text-[#A8A299] block mb-1">Units (TEU/FEU):</label>
                <input
                  type="number"
                  required
                  min={1}
                  value={containerCount}
                  onChange={e => setContainerCount(Number(e.target.value))}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-xl p-2.5 text-[#F4EFE6] font-mono"
                />
              </div>

              <div>
                <label className="text-[#A8A299] block mb-1">Cargo Weight (KG):</label>
                <input
                  type="number"
                  value={cargoWeightKg}
                  onChange={e => setCargoWeightKg(Number(e.target.value))}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-xl p-2.5 text-[#F4EFE6] font-mono"
                />
              </div>

              <div>
                <label className="text-[#A8A299] block mb-1">Volume (CBM):</label>
                <input
                  type="number"
                  value={cargoVolumeCbm}
                  onChange={e => setCargoVolumeCbm(Number(e.target.value))}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-xl p-2.5 text-[#F4EFE6] font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[#A8A299] block mb-1">Commodity / Cargo:</label>
                <input
                  type="text"
                  required
                  value={commodity}
                  onChange={e => setCommodity(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-xl p-2.5 text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="text-[#A8A299] block mb-1">Payment Terms:</label>
                <select
                  value={paymentTerms}
                  onChange={e => setPaymentTerms(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-xl p-2.5 text-[#F4EFE6]"
                >
                  <option value="Prepaid (100% Advance)">Prepaid (100% Advance)</option>
                  <option value="Credit 15 Days">Credit 15 Days</option>
                  <option value="Credit 30 Days">Credit 30 Days</option>
                  <option value="Credit 45 Days">Credit 45 Days</option>
                </select>
              </div>
            </div>

            {/* DG / IMDG Flag */}
            <div className="p-3 rounded-xl bg-[#16263F] border border-[#26395A] space-y-2">
              <label className="flex items-center gap-2 cursor-pointer font-semibold text-[#F4EFE6]">
                <input
                  type="checkbox"
                  checked={rfqHazardous}
                  onChange={e => setRfqHazardous(e.target.checked)}
                  className="rounded bg-[#0F1D33] border-[#26395A] text-rose-500"
                />
                <span>Hazardous / IMDG Cargo Flag (requires carrier DG approval &amp; surcharge)</span>
              </label>
              {rfqHazardous && (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <input
                    type="text"
                    value={rfqDgClass}
                    onChange={e => setRfqDgClass(e.target.value)}
                    placeholder="IMDG Class (e.g. Class 8)"
                    className="bg-[#0F1D33] border border-rose-800/60 rounded-lg p-2 text-[#F4EFE6]"
                  />
                  <input
                    type="text"
                    value={rfqUnNumber}
                    onChange={e => setRfqUnNumber(e.target.value.toUpperCase())}
                    placeholder="UN Number (e.g. UN 1823)"
                    className="bg-[#0F1D33] border border-rose-800/60 rounded-lg p-2 text-[#F4EFE6] font-mono"
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div>
                <label className="text-[#A8A299] block mb-1">Target Rate (USD):</label>
                <input
                  type="number"
                  value={targetRateUSD}
                  onChange={e => setTargetRateUSD(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-xl p-2 text-[#F4EFE6] font-mono"
                />
              </div>

              <div>
                <label className="text-[#A8A299] block mb-1">Offered Rate (USD):</label>
                <input
                  type="number"
                  required
                  value={offeredRateUSD}
                  onChange={e => setOfferedRateUSD(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-xl p-2 text-[#F4EFE6] font-mono font-bold text-emerald-400"
                />
              </div>

              <div>
                <label className="text-[#A8A299] block mb-1">Origin Local (INR):</label>
                <input
                  type="number"
                  value={originChargesINR}
                  onChange={e => setOriginChargesINR(Number(e.target.value))}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-xl p-2 text-[#F4EFE6] font-mono"
                />
              </div>

              <div>
                <label className="text-[#A8A299] block mb-1">Dest. Local (INR):</label>
                <input
                  type="number"
                  value={destinationChargesINR}
                  onChange={e => setDestinationChargesINR(Number(e.target.value))}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-xl p-2 text-[#F4EFE6] font-mono"
                />
              </div>

              <div>
                <label className="text-[#A8A299] block mb-1">Est. Margin (INR):</label>
                <input
                  type="number"
                  required
                  value={marginINR}
                  onChange={e => setMarginINR(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-xl p-2 text-[#F4EFE6] font-mono text-amber-400"
                />
              </div>
            </div>

            <div>
              <label className="text-[#A8A299] block mb-1">Terms &amp; Conditions Clause:</label>
              <input
                type="text"
                value={termsConditions}
                onChange={e => setTermsConditions(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-xl p-2 text-[#F4EFE6]"
              />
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
                Create RFQ &amp; Enter Funnel
              </button>
            </div>
          </form>
        </div>

        {/* Multi-Carrier Rate Comparison & Past Quotes Sidebar (L23) */}
        <div className="space-y-4">
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-2xl p-4 space-y-2.5 text-xs">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#E88B2A] block">
              Live Multi-Carrier Rate Benchmark
            </span>
            <p className="text-[11px] text-[#A8A299]">
              Comparing Maersk, MSC &amp; CMA CGM buy rates vs. offered ${offeredRateUSD || 820}/{containerType}
            </p>
            {[
              { name: 'MSC', buy: Math.round((Number(offeredRateUSD) || 820) * 0.87), transit: '23d', rel: '92% on-time' },
              { name: 'Maersk Line', buy: Math.round((Number(offeredRateUSD) || 820) * 0.90), transit: '21d', rel: '95% on-time' },
              { name: 'CMA CGM', buy: Math.round((Number(offeredRateUSD) || 820) * 0.93), transit: '24d', rel: '89% on-time' },
            ].map(c => {
              const unitMargin = (Number(offeredRateUSD) || 820) - c.buy;
              return (
                <div key={c.name} className="p-2.5 rounded-lg bg-[#16263F] border border-[#26395A] flex justify-between items-center">
                  <div>
                    <span className="font-bold text-[#F4EFE6] block">{c.name}</span>
                    <span className="text-[10px] text-[#A8A299]">{c.transit} · {c.rel}</span>
                  </div>
                  <div className="text-right font-mono">
                    <span className="text-amber-300 block">Buy ${c.buy}</span>
                    <span className="text-emerald-400 font-bold text-[10px]">+${unitMargin}/box</span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="bg-[#0F1D33] border border-[#26395A] rounded-2xl p-4 space-y-2 text-xs">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#E88B2A] block">
              Recent Quotes for {customerName || 'Shipper'}
            </span>
            {salesQuotations
              .filter(q => q.customerName.toLowerCase().includes((customerName || '').toLowerCase()))
              .slice(0, 5)
              .map(q => (
                <div key={q.id} className="p-2 rounded bg-[#16263F] border border-[#1C2D4A] flex justify-between">
                  <span className="font-mono text-[#E88B2A]">{q.quoteNumber}</span>
                  <span className="font-mono text-[#F4EFE6]">${q.offeredRateUSD} ({q.stage})</span>
                </div>
              ))}
          </div>
        </div>
        </div>
      )}

      {/* Screen 4: Pipeline Analytics (8 Charts / Depth Cards - L24) */}
      {activeTab === 'analytics' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4">
              <h3 className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider mb-3 flex items-center gap-2">
                <BarChart2 className="w-4 h-4 text-emerald-400" />
                <span>Sales Desk Leaderboard</span>
              </h3>
              <div className="space-y-2 text-xs">
                <div className="p-2.5 bg-[#16263F] rounded-lg flex justify-between items-center">
                  <div>
                    <span className="font-bold text-[#F4EFE6] block">Mundra Commercial</span>
                    <span className="text-[10px] text-[#A8A299]">68% Win • 14 Quotes</span>
                  </div>
                  <span className="font-mono font-bold text-emerald-400">₹4.8L</span>
                </div>
                <div className="p-2.5 bg-[#16263F] rounded-lg flex justify-between items-center">
                  <div>
                    <span className="font-bold text-[#F4EFE6] block">Kandla Export Desk</span>
                    <span className="text-[10px] text-[#A8A299]">50% Win • 6 Quotes</span>
                  </div>
                  <span className="font-mono font-bold text-emerald-400">₹1.95L</span>
                </div>
              </div>
            </div>

            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4">
              <h3 className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider mb-3 flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-sky-400" />
                <span>Win Rate by Trade Lane</span>
              </h3>
              <div className="space-y-2 text-xs">
                <div className="p-2.5 bg-[#16263F] rounded-lg flex justify-between">
                  <span className="text-[#F4EFE6]">Mundra → Jebel Ali</span>
                  <span className="font-mono font-bold text-emerald-400">64% ($48.2K)</span>
                </div>
                <div className="p-2.5 bg-[#16263F] rounded-lg flex justify-between">
                  <span className="text-[#F4EFE6]">Mundra → Hamburg</span>
                  <span className="font-mono font-bold text-sky-400">52% ($34.5K)</span>
                </div>
              </div>
            </div>

            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4">
              <h3 className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider mb-3 flex items-center gap-2">
                <User className="w-4 h-4 text-amber-400" />
                <span>Win Rate by Shipper</span>
              </h3>
              <div className="space-y-2 text-xs">
                <div className="p-2.5 bg-[#16263F] rounded-lg flex justify-between">
                  <span className="text-[#F4EFE6]">Krishna Ceramics</span>
                  <span className="font-mono font-bold text-emerald-400">74% Win</span>
                </div>
                <div className="p-2.5 bg-[#16263F] rounded-lg flex justify-between">
                  <span className="text-[#F4EFE6]">Morbi Vitrified Hub</span>
                  <span className="font-mono font-bold text-sky-400">58% Win</span>
                </div>
              </div>
            </div>

            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4">
              <h3 className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider mb-3 flex items-center gap-2">
                <Clock className="w-4 h-4 text-purple-400" />
                <span>Velocity Per Stage</span>
              </h3>
              <div className="space-y-2 text-xs font-mono">
                <div className="p-2 bg-[#16263F] rounded-lg flex justify-between">
                  <span className="font-sans text-[#A8A299]">RFQ → Drafted</span>
                  <span className="text-[#F4EFE6] font-bold">0.6 Days</span>
                </div>
                <div className="p-2 bg-[#16263F] rounded-lg flex justify-between">
                  <span className="font-sans text-[#A8A299]">Sent → Negotiating</span>
                  <span className="text-[#F4EFE6] font-bold">1.8 Days</span>
                </div>
                <div className="p-2 bg-[#16263F] rounded-lg flex justify-between">
                  <span className="font-sans text-[#A8A299]">Neg → Won</span>
                  <span className="text-emerald-400 font-bold">1.8 Days</span>
                </div>
              </div>
            </div>

            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4">
              <h3 className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider mb-3">
                Lost Reasons Breakdown
              </h3>
              <div className="space-y-2 text-xs font-mono">
                <div className="flex justify-between p-2 rounded bg-[#16263F]"><span className="font-sans text-[#A8A299]">Rate Too High</span><span className="text-rose-400 font-bold">48%</span></div>
                <div className="flex justify-between p-2 rounded bg-[#16263F]"><span className="font-sans text-[#A8A299]">Space / Equipment</span><span className="text-amber-300 font-bold">31%</span></div>
                <div className="flex justify-between p-2 rounded bg-[#16263F]"><span className="font-sans text-[#A8A299]">Transit Time</span><span className="text-sky-300 font-bold">21%</span></div>
              </div>
            </div>

            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4">
              <h3 className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider mb-3">
                Forecast Close This Month
              </h3>
              <div className="space-y-1.5 font-mono text-xs">
                <span className="text-2xl font-black text-emerald-400 block">
                  ${Math.round(totalPipelineValueUSD * 0.62).toLocaleString()}
                </span>
                <p className="font-sans text-[11px] text-[#A8A299]">
                  Weighted 62% close probability on Negotiating + Sent quotes
                </p>
              </div>
            </div>

            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4">
              <h3 className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider mb-3">
                Carrier Buy-Side Benchmark
              </h3>
              <div className="space-y-2 text-xs font-mono">
                <div className="flex justify-between p-2 rounded bg-[#16263F]"><span className="font-sans text-[#F4EFE6]">MSC Avg Margin</span><span className="text-emerald-400 font-bold">+16.4%</span></div>
                <div className="flex justify-between p-2 rounded bg-[#16263F]"><span className="font-sans text-[#F4EFE6]">Maersk Avg Margin</span><span className="text-sky-300 font-bold">+14.1%</span></div>
              </div>
            </div>

            <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4">
              <h3 className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider mb-3">
                Container Mix Profitability
              </h3>
              <div className="space-y-2 text-xs font-mono">
                <div className="flex justify-between p-2 rounded bg-[#16263F]"><span className="font-sans text-[#F4EFE6]">40'HC Corridor</span><span className="text-[#E88B2A] font-bold">₹42,500 avg</span></div>
                <div className="flex justify-between p-2 rounded bg-[#16263F]"><span className="font-sans text-[#F4EFE6]">20'GP Heavy</span><span className="text-emerald-400 font-bold">₹24,800 avg</span></div>
              </div>
            </div>
          </div>
        </div>
      )}
      </>
      )}
    </div>
  );
};
