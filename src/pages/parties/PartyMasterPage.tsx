import { Shown } from '../../components/common/EmptyList';
import { isIndianParty, newPartyCode, partiesNamed, PARTY_TYPES, partyTypeOf, sameNameQuestion, stateToSave } from '../../lib/partyAdd';
import { askYesNo } from '../../lib/questionDialog';
import { parseCsv } from '../../lib/containerImport';
import { usePermission } from '../../utils/usePermission';
import { cleanCountryName, partyArchiveBlockReason, partyLinkCounts, ratingText } from '../../lib/partyForm';
import { demoSample } from '../../lib/tenantWorkspace';
import { badDsrEmails, DSR_FREQUENCY_LABEL, dsrEmailList, dsrFrequencyOf } from '../../lib/dsrSettings';
import { lastJobOfParty } from '../../lib/repeatJob';
import React, { Suspense, lazy, useState } from 'react';
// Fix 15b E2: loaded only when a party is opened
const UsualDetailsPanel = lazy(() => import('../../components/parties/UsualDetailsPanel'));
const SpecialRatesPanel = lazy(() => import('../../components/parties/SpecialRatesPanel')); // Fix 16 1.3
import { newRecordId } from '../../lib/recordIds';
import { isBillableInvoice } from '../../lib/moneyFacts';
import { partyOutstandingINR } from '../../lib/creditHold';
import { partyOutstanding } from '../../lib/customerStatement';
import { isOpenReceivable } from '../../lib/invoiceOverdue';
import { useApp } from '../../context/AppContext';
import { Party, Invoice } from '../../types';
import { Users, Plus, Star, Search, ShieldCheck, Mail, Phone, MapPin, Building2, CreditCard, ShieldAlert, Check, Trash2, Archive, RotateCcw, AlertTriangle, ArrowLeft, ExternalLink, Receipt, Ship, Edit3, GitMerge, Upload } from 'lucide-react';
import { formatINR } from '../../utils/formatters';
import { getSystemDate, parseStandardDate, formatDateStandard } from '../../utils/systemClock';
import { validateGSTIN, validatePAN, validateIEC, findPartyGstinIssues } from '../../utils/validators';
import { Modal } from '../../components/common/Modal';
import { PartyStatementPanel } from '../../components/common/PartyStatementPanel';

export const PartyMasterPage: React.FC = () => {
  const { parties, addParty, updateParty, mergeParties, getLinkedShipmentsForParty, softDeleteParty, restoreParty, showToast, viewParam, setViewParam, setActiveView, invoices, openingBalances, vendorBills, setActivePrintDoc, chaJobs, truckingTrips, agentTransactions, shipments, setJobToRepeat, customerRates } = useApp();
  const perm = usePermission();

  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [archiveFilter, setArchiveFilter] = useState<'active' | 'archived'>('active');
  const [selectedParty, setSelectedParty] = useState<Party | null>(null);
  const [detailTab, setDetailTab] = useState<'profile' | 'credit_terms' | 'current' | '0_30' | '31_60' | '61_90' | '90_plus' | 'statement' | 'special_rates'>('profile');
  const [partyToDelete, setPartyToDelete] = useState<Party | null>(null);
  const [editingParty, setEditingParty] = useState<Party | null>(null);
  const [editForm, setEditForm] = useState<Partial<Party>>({});
  const [editError, setEditError] = useState<string>('');
  const [showMergeModal, setShowMergeModal] = useState(false);
  const [mergeSurvivorId, setMergeSurvivorId] = useState('');
  const [mergeDuplicateId, setMergeDuplicateId] = useState('');
  const [showImportModal, setShowImportModal] = useState(false);
  const [csvImportText, setCsvImportText] = useState('Name,Type,City,Country,Address,GSTIN,Email,Phone\n');
  const [importErrors, setImportErrors] = useState<string[]>([]);

  const detailParty = viewParam && !viewParam.startsWith('filter:')
    ? parties.find(p => p.id === viewParam || p.code === viewParam)
    : selectedParty;

  const [showAddParty, setShowAddParty] = useState(false);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<Party['type']>('Shipper');
  const [newCountry, setNewCountry] = useState('India');
  const [newCity, setNewCity] = useState('');
  const [newState, setNewState] = useState(demoSample('Gujarat', ''));
  const [newAddress, setNewAddress] = useState('');
  const [newPincode, setNewPincode] = useState('');
  const [newGstin, setNewGstin] = useState('');
  const [newPan, setNewPan] = useState('');
  const [newIec, setNewIec] = useState('');
  const [newVatTaxId, setNewVatTaxId] = useState('');
  const [newContactName, setNewContactName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newCreditLimit, setNewCreditLimit] = useState<number>(0);
  const [newCreditDays, setNewCreditDays] = useState<number>(30);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const resetAddPartyForm = () => {
    setNewName('');
    setNewType('Shipper');
    setNewCountry('India');
    setNewCity('');
    setNewState(demoSample('Gujarat', ''));
    setNewAddress('');
    setNewPincode('');
    setNewGstin('');
    setNewPan('');
    setNewIec('');
    setNewVatTaxId('');
    setNewContactName('');
    setNewEmail('');
    setNewPhone('');
    setNewCreditLimit(0);
    setNewCreditDays(30);
    setFieldErrors({});
  };

  const gstinCheck = newGstin.trim() ? validateGSTIN(newGstin) : { isValid: true, message: '' };
  const panCheck = newPan.trim() ? validatePAN(newPan) : { isValid: true, message: '', entityType: '' };
  const iecCheck = newIec.trim() ? validateIEC(newIec) : { isValid: true, message: '' };

  const activePartiesCount = parties.filter(p => !p.deleted_at).length;
  const archivedPartiesCount = parties.filter(p => Boolean(p.deleted_at)).length;
  const { invalidGstinParties, duplicateGstinGroups } = React.useMemo(() => findPartyGstinIssues(parties), [parties]);
  const nearDuplicateNamePairs = React.useMemo(() => {
    const active = parties.filter(p => !p.deleted_at && !p.isSelf);
    const normalizeStem = (s: string) =>
      s
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter(Boolean)
        .map(w => (w.length > 4 && w.endsWith('s') ? w.slice(0, -1) : w))
        .join(' ');
    const pairs: Array<{ a: Party; b: Party }> = [];
    const seen = new Set<string>();
    for (let i = 0; i < active.length; i++) {
      const sA = normalizeStem(active[i].name);
      if (!sA) continue;
      for (let j = i + 1; j < active.length; j++) {
        const sB = normalizeStem(active[j].name);
        if (sA === sB) {
          const key = [active[i].id, active[j].id].sort().join('::');
          if (!seen.has(key)) {
            seen.add(key);
            pairs.push({ a: active[i], b: active[j] });
          }
        }
      }
    }
    return pairs;
  }, [parties]);

  const filteredParties = parties.filter(p => {
    const isArchived = Boolean(p.deleted_at);
    const matchArchive = archiveFilter === 'archived' ? isArchived : !isArchived;
    if (!matchArchive) return false;

    const matchSearch =
      p.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.city.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (p.gstin && p.gstin.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (p.pan && p.pan.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (p.iec && p.iec.toLowerCase().includes(searchTerm.toLowerCase()));
    const matchType = typeFilter === 'all' || p.type.toLowerCase().includes(typeFilter.toLowerCase());
    return matchSearch && matchType;
  });

  const pendingDeleteLinkedShipments = partyToDelete ? getLinkedShipmentsForParty(partyToDelete) : [];

  const handleCreateParty = async () => {
    const errors: Record<string, string> = {};
    if (!newName.trim()) {
      errors.name = 'Legal / Trade company name is required.';
    }
    if (!newCity.trim()) {
      errors.city = 'City is required.';
    }
    if (!newAddress.trim()) {
      errors.address = 'Registered address is required.';
    }

    const isDomestic = isIndianParty(newCountry, newType); // Fix 14 T3: by country (an Indian importer keeps its IEC and state)
    if (!isDomestic && !cleanCountryName(newCountry)) {
      errors.country = 'Country is required for an overseas party.';
    }
    if (newGstin.trim()) {
      if (!gstinCheck.isValid) {
        errors.gstin = gstinCheck.message || 'Invalid GSTIN checksum.';
      } else {
        const duplicate = parties.find(
          p => !p.deleted_at && (p.gstin || '').trim().toUpperCase() === newGstin.trim().toUpperCase()
        );
        if (duplicate) {
          errors.gstin = `Duplicate GSTIN: already registered under ${duplicate.name} (${duplicate.code}).`;
        }
      }
    }

    if (newPan.trim() && !panCheck.isValid) {
      errors.pan = panCheck.message || 'Invalid 10-character PAN format.';
    }

    if (isIndianParty(newCountry, newType) && newIec.trim() && !iecCheck.isValid) {
      errors.iec = iecCheck.message || 'Invalid 10-character DGFT IEC format.';
    }

    if (newEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail.trim())) {
      errors.email = 'Enter a valid email address.';
    }

    if (newCreditLimit < 0) {
      errors.creditLimit = 'Credit limit cannot be negative.';
    }
    if (newCreditDays < 0 || newCreditDays > 365) {
      errors.creditDays = 'Credit days must be between 0 and 365.';
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      showToast('error', 'Validation Failed', Object.values(errors)[0]);
      return;
    }

    const sameName = partiesNamed(parties, newName);
    if (sameName.length > 0 && !(await askYesNo(sameNameQuestion(newName.trim(), sameName)))) return;

    const newP: Party = {
      id: newRecordId('party'), // Fix 11 B6
      name: newName.trim(),
      code: newPartyCode(parties, newName, newCity),
      type: newType,
      country: cleanCountryName(newCountry) || 'India',
      city: newCity.trim(),
      state: stateToSave(newState, isDomestic),
      address: newAddress.trim(),
      pincode: newPincode.trim() || undefined,
      gstin: newGstin.trim().toUpperCase() || undefined,
      pan: (newPan.trim() || (newGstin.trim().length >= 12 ? newGstin.trim().substring(2, 12) : '')).toUpperCase() || undefined,
      iec: isDomestic ? newIec.trim().toUpperCase() || undefined : undefined,
      vatTaxId: !isDomestic ? newVatTaxId.trim().toUpperCase() || undefined : undefined,
      primaryContactName: newContactName.trim(),
      email: newEmail.trim(),
      phone: newPhone.trim(),
      creditTermsDays: Number(newCreditDays) || 0,
      creditLimitINR: Number(newCreditLimit) || 0,
      outstandingBalanceINR: 0,
      rating: 0,
      lastTransactionDate: '—',
      shipmentCount: 0,
    };
    if (addParty(newP) === false) return;
    resetAddPartyForm();
    setShowAddParty(false);
  };

  return (
    <div className="space-y-4 text-xs">
      {detailParty ? (() => {
        const linkedShipments = getLinkedShipmentsForParty(detailParty);
        const linkedInvoices = invoices.filter(
          inv =>
            inv.billToPartyId === detailParty.id ||
            inv.billToPartyName.toLowerCase() === detailParty.name.toLowerCase()
        );
        // Fix 15b E1: the party's newest live job, to repeat in the booking wizard
        const lastJob = detailParty.deleted_at ? null : lastJobOfParty(detailParty.id, shipments as any[]);
        const detailBlockReason = perm.why('party.archive') || partyArchiveBlockReason(partyLinkCounts(detailParty, linkedShipments, invoices, vendorBills));
        // Fix 11 C8 (found in self-review): the shared rules (billable invoices only; outstanding = open receivables),
        // the same figures as Invoicing, the Dashboard, credit hold and the portal
        const totalBilledINR = linkedInvoices.filter(inv => isBillableInvoice(inv as any)).reduce((s, inv) => s + (inv.grandTotal || 0), 0);
        const outstandingINR = partyOutstandingINR(detailParty as any, invoices as any, openingBalances);

        const today = getSystemDate();
        // Fix 14 S8: this page used to count the days itself, with its own date maths and its own idea of which
        // invoices belong to the customer. It now reads the ONE ageing rule, the same one the statement print, the
        // Outstanding report, credit hold, Ask and the dashboard card use, so the five tabs can never disagree with
        // them. The tabs, their names and their counts are exactly as before.
        const partyAgeing = partyOutstanding(invoices as any, { id: detailParty.id, name: detailParty.name }, today, openingBalances);
        const daysOverdueOf = new Map<string, number>();
        const asInvoices = (rows: typeof partyAgeing.groups.notDue): Invoice[] => rows.map(r => {
          daysOverdueOf.set(String((r.invoice as any).id), r.daysPastDue);
          return r.invoice as unknown as Invoice;
        });
        const agingBuckets = {
          current: asInvoices(partyAgeing.groups.notDue),
          '0_30': asInvoices(partyAgeing.groups.d1_30),
          '31_60': asInvoices(partyAgeing.groups.d31_60),
          '61_90': asInvoices(partyAgeing.groups.d61_90),
          '90_plus': asInvoices(partyAgeing.groups.d90plus),
        };
        /** Fix 14 S8: the days come from the one ageing rule, never counted again on this screen. */
        const getDaysOverdue = (invId?: string): number => daysOverdueOf.get(String(invId || '')) ?? 0;

        const sumBalance = (list: Invoice[]) => list.reduce((sum, inv) => sum + (Number(inv.balanceDue) || 0), 0);
        const creditUtilizationPct = detailParty.creditLimitINR > 0
          ? Math.min(100, Math.round((outstandingINR / detailParty.creditLimitINR) * 100))
          : 0;

        const specialRateCount = customerRates.filter(r => r.partyId === detailParty.id).length;
        const detailTabs: { id: typeof detailTab; label: string; count?: number }[] = [
          { id: 'profile', label: 'Profile' },
          { id: 'credit_terms', label: 'Credit & Terms' },
          { id: 'current', label: 'Current Not Due', count: agingBuckets.current.length },
          { id: '0_30', label: '0-30 Days', count: agingBuckets['0_30'].length },
          { id: '31_60', label: '31-60 Days', count: agingBuckets['31_60'].length },
          { id: '61_90', label: '61-90 Days', count: agingBuckets['61_90'].length },
          { id: '90_plus', label: '90+ Days', count: agingBuckets['90_plus'].length },
          // Fix 9 C12
          { id: 'statement', label: 'Statement' },
          // Fix 16 1.3: this customer's special rates (the same list as Tariff > Customer rates)
          { id: 'special_rates', label: 'Special rates', count: specialRateCount },
        ];

        const activeBucketInvoices =
          detailTab === 'current' || detailTab === '0_30' || detailTab === '31_60' || detailTab === '61_90' || detailTab === '90_plus'
            ? agingBuckets[detailTab]
            : [];

        return (
          <>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
              <div>
                <button
                  onClick={() => {
                    setSelectedParty(null);
                    setDetailTab('profile');
                    setViewParam(undefined);
                  }}
                  className="flex items-center gap-1.5 text-xs text-[#A8A299] hover:text-[#F4EFE6] transition-colors mb-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Back to CRM &amp; Trade Parties
                </button>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-[#F4EFE6]">
                    {detailParty.name}
                  </h1>
                  <span className="px-2 py-0.5 rounded bg-[#E88B2A]/20 text-[#E88B2A] border border-[#E88B2A]/40 font-bold text-[10px] uppercase">
                    {detailParty.type}
                  </span>
                  {detailParty.deleted_at && (
                    <span className="px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-800 font-mono text-[10px]">
                      ARCHIVED ({detailParty.deleted_at.slice(0, 10)})
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#A8A299] mt-0.5 font-mono">
                  Code: {detailParty.code} • {detailParty.city}, {detailParty.country}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {lastJob && (
                  <button
                    type="button"
                    data-repeat-last-job
                    title={`Last job: ${String(lastJob.jobNumber || lastJob.id)}${lastJob.podName ? ` to ${String(lastJob.podName).split(',')[0]}` : ''}`}
                    onClick={() => setJobToRepeat(String(lastJob.id))}
                    className="px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] border border-[#26395A] font-semibold flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-[#E88B2A]" />
                    Repeat last job
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setEditingParty(detailParty);
                    setEditForm({ ...detailParty });
                    setEditError('');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#E88B2A] border border-[#26395A] font-semibold flex items-center gap-1.5"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Edit Party
                </button>
                {detailParty.deleted_at ? (
                  <button
                    onClick={() => restoreParty(detailParty.id)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-950 hover:bg-emerald-900 text-emerald-300 border border-emerald-800 font-bold flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Restore Party
                  </button>
                ) : (
                  <button
                    onClick={() => setPartyToDelete(detailParty)}
                    disabled={Boolean(detailBlockReason)}
                    data-archive-disabled={detailBlockReason ? 'true' : undefined}
                    title={detailBlockReason || 'Archive this party'}
                    className="px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-rose-950/70 text-rose-300 border border-[#26395A] font-semibold flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-[#16263F]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Archive Party
                  </button>
                )}
              </div>
            </div>

            {/* 7-Tab Profile & Receivable Aging Navigation */}
            <div className="flex items-center gap-1.5 border-b border-[#1C2D4A] pb-1 overflow-x-auto">
              {detailTabs.map(tab => (
                <button
                  key={tab.id}
                  onClick={() => setDetailTab(tab.id)}
                  className={`px-3 py-1.5 rounded-t-lg text-xs font-semibold whitespace-nowrap transition-colors flex items-center gap-1.5 ${
                    detailTab === tab.id
                      ? 'bg-[#16263F] text-[#E88B2A] border-b-2 border-[#E88B2A]'
                      : 'text-[#A8A299] hover:text-[#F4EFE6]'
                  }`}
                >
                  <span>{tab.label}</span>
                  {typeof tab.count === 'number' && (
                    <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                      detailTab === tab.id ? 'bg-[#E88B2A]/20 text-[#E88B2A]' : 'bg-[#0F1D33] text-[#A8A299]'
                    }`}>
                      {tab.count}
                    </span>
                  )}
                </button>
              ))}
            </div>

            {detailTab === 'profile' && (
              <>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#E88B2A] block">Tax &amp; Regulatory Profile</span>
                    <div className="space-y-1 font-mono">
                      <div className="flex justify-between"><span className="font-sans text-[#A8A299]">GSTIN:</span><span className="text-[#F4EFE6] font-bold">{detailParty.gstin || '—'}</span></div>
                      <div className="flex justify-between"><span className="font-sans text-[#A8A299]">PAN:</span><span className="text-[#F4EFE6]">{detailParty.pan || '—'}</span></div>
                      <div className="flex justify-between"><span className="font-sans text-[#A8A299]">IEC:</span><span className="text-[#F4EFE6]">{detailParty.iec || '—'}</span></div>
                      <div className="flex justify-between"><span className="font-sans text-[#A8A299]">Credit Limit:</span><span className="text-emerald-400 font-bold">{formatINR(detailParty.creditLimitINR)} ({detailParty.creditTermsDays}d)</span></div>
                    </div>
                  </div>

                  <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#E88B2A] block">Primary Contact &amp; Address</span>
                    <p className="font-semibold text-[#F4EFE6]">{detailParty.primaryContactName || 'Trade Desk'}</p>
                    <p className="text-[#A8A299] flex items-center gap-1.5"><Mail className="w-3.5 h-3.5 text-[#E88B2A]" />{detailParty.email || '—'}</p>
                    <p className="text-[#A8A299] flex items-center gap-1.5"><Phone className="w-3.5 h-3.5 text-[#E88B2A]" />{detailParty.phone || '—'}</p>
                    <p className="text-[#A8A299]">DSR: {DSR_FREQUENCY_LABEL[dsrFrequencyOf(detailParty)]}{detailParty.dsrEmails ? `, to ${detailParty.dsrEmails}` : ''}</p>
                    <p className="text-[#A8A299] pt-1 border-t border-[#1C2D4A]">{detailParty.address || `${detailParty.city}, ${detailParty.country}`}</p>
                  </div>

                  <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2 font-mono">
                    <span className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#E88B2A] block">Account</span>
                    <div className="flex justify-between"><span className="font-sans text-[#A8A299]">Linked Shipments:</span><span className="text-[#F4EFE6] font-bold">{linkedShipments.length}</span></div>
                    <div className="flex justify-between"><span className="font-sans text-[#A8A299]">Total Billed:</span><span className="text-sky-400 font-bold">{formatINR(totalBilledINR)}</span></div>
                    <div className="flex justify-between"><span className="font-sans text-[#A8A299]">Outstanding Due:</span><span className="text-rose-400 font-bold">{formatINR(outstandingINR)}</span></div>
                    <div className="flex justify-between"><span className="font-sans text-[#A8A299]">Rating:</span><span className="text-amber-400 font-bold">{Number(detailParty.rating) > 0 ? ratingText(detailParty.rating) : 'Not rated'}</span></div>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2.5">
                    <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
                      <span className="font-bold text-sm text-[#F4EFE6] flex items-center gap-1.5"><Ship className="w-4 h-4 text-[#E88B2A]" /> Linked Shipments ({linkedShipments.length})</span>
                    </div>
                    {linkedShipments.length === 0 ? (
                      <p className="text-[#A8A299] py-4 text-center">No active shipments linked to this account.</p>
                    ) : (
                      <div className="space-y-2">
                        {linkedShipments.map(s => (
                          <button
                            key={s.id}
                            onClick={() => {
                              setViewParam(s.id);
                              setActiveView('shipments');
                            }}
                            className="w-full text-left p-2.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] flex items-center justify-between"
                          >
                            <div>
                              <span className="font-mono font-bold text-[#E88B2A]">{s.id}</span>
                              <span className="block text-[11px] text-[#A8A299]">{s.polCode} → {s.podCode} • {s.vesselName}</span>
                            </div>
                            <ExternalLink className="w-3.5 h-3.5 text-[#A8A299]" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2.5">
                    <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
                      <span className="font-bold text-sm text-[#F4EFE6] flex items-center gap-1.5"><Receipt className="w-4 h-4 text-emerald-400" /> Invoices &amp; Credit History ({linkedInvoices.length})</span>
                    </div>
                    {linkedInvoices.length === 0 ? (
                      <p className="text-[#A8A299] py-4 text-center">No invoices recorded for this trade party.</p>
                    ) : (
                      <div className="space-y-2">
                        {linkedInvoices.map(inv => (
                          <div key={inv.id} className="p-2.5 rounded-lg bg-[#16263F] border border-[#26395A] flex items-center justify-between gap-2">
                            <div>
                              <span className="font-mono font-bold text-[#F4EFE6]">{inv.invoiceNumber}</span>
                              <span className="block text-[11px] text-[#A8A299]">{formatINR(inv.grandTotal)} • {inv.status}</span>
                            </div>
                            <button
                              onClick={() => setActivePrintDoc({ type: 'INVOICE', data: inv })}
                              className="px-2.5 py-1 rounded bg-[#E88B2A] text-[#0A1628] font-bold text-[11px]"
                            >
                              View PDF
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                {/* Fix 15b E2 */}
                <Suspense fallback={null}>
                  <UsualDetailsPanel party={detailParty} parties={parties} shipments={shipments} canEdit={!detailParty.deleted_at}
                    onSave={d => updateParty(detailParty.id, { usualDetails: d })} />
                </Suspense>
              </>
            )}

            {detailTab === 'credit_terms' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#E88B2A]">Credit Facility &amp; Exposure</span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      creditUtilizationPct >= 85 ? 'bg-rose-950 text-rose-300' : 'bg-emerald-950 text-emerald-300'
                    }`}>
                      {creditUtilizationPct}% Utilized
                    </span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-[#16263F] overflow-hidden border border-[#26395A]">
                    <div
                      className={`h-full transition-all ${creditUtilizationPct >= 85 ? 'bg-rose-500' : 'bg-emerald-500'}`}
                      style={{ width: `${creditUtilizationPct}%` }}
                    />
                  </div>
                  <div className="space-y-1.5 font-mono text-xs pt-1">
                    <div className="flex justify-between"><span className="font-sans text-[#A8A299]">Approved Credit Limit:</span><span className="text-[#F4EFE6] font-bold">{formatINR(detailParty.creditLimitINR)}</span></div>
                    <div className="flex justify-between"><span className="font-sans text-[#A8A299]">Current Exposure:</span><span className="text-rose-400 font-bold">{formatINR(outstandingINR)}</span></div>
                    <div className="flex justify-between"><span className="font-sans text-[#A8A299]">Available Headroom:</span><span className="text-emerald-400 font-bold">{formatINR(Math.max(0, Math.round(detailParty.creditLimitINR - outstandingINR)))}</span></div>
                    <div className="flex justify-between"><span className="font-sans text-[#A8A299]">Credit Terms Window:</span><span className="text-sky-400 font-bold">{detailParty.creditTermsDays} Days Net</span></div>
                  </div>
                </div>

                <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#E88B2A] block">5-Bucket Aging Summary</span>
                  <div className="space-y-1.5 font-mono text-xs">
                    <div className="flex justify-between p-2 rounded bg-[#16263F]">
                      <span className="font-sans text-emerald-300">Current Not Due ({agingBuckets.current.length})</span>
                      <span className="font-bold text-[#F4EFE6]">{formatINR(sumBalance(agingBuckets.current))}</span>
                    </div>
                    <div className="flex justify-between p-2 rounded bg-[#16263F]">
                      <span className="font-sans text-sky-300">0-30 Days Overdue ({agingBuckets['0_30'].length})</span>
                      <span className="font-bold text-[#F4EFE6]">{formatINR(sumBalance(agingBuckets['0_30']))}</span>
                    </div>
                    <div className="flex justify-between p-2 rounded bg-[#16263F]">
                      <span className="font-sans text-amber-300">31-60 Days Overdue ({agingBuckets['31_60'].length})</span>
                      <span className="font-bold text-[#F4EFE6]">{formatINR(sumBalance(agingBuckets['31_60']))}</span>
                    </div>
                    <div className="flex justify-between p-2 rounded bg-[#16263F]">
                      <span className="font-sans text-orange-300">61-90 Days Overdue ({agingBuckets['61_90'].length})</span>
                      <span className="font-bold text-[#F4EFE6]">{formatINR(sumBalance(agingBuckets['61_90']))}</span>
                    </div>
                    <div className="flex justify-between p-2 rounded bg-[#16263F]">
                      <span className="font-sans text-rose-300">90+ Days Overdue ({agingBuckets['90_plus'].length})</span>
                      <span className="font-bold text-[#F4EFE6]">{formatINR(sumBalance(agingBuckets['90_plus']))}</span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {detailTab === 'statement' && (
              <PartyStatementPanel party={{ id: detailParty.id, name: detailParty.name }} />
            )}

            {detailTab === 'special_rates' && (
              <Suspense fallback={<div className="h-24 rounded-xl bg-[#0F1D33] border border-[#26395A] animate-pulse" />}>
                <SpecialRatesPanel partyId={detailParty.id} partyName={detailParty.name} archived={Boolean(detailParty.deleted_at)} />
              </Suspense>
            )}

            {(detailTab === 'current' || detailTab === '0_30' || detailTab === '31_60' || detailTab === '61_90' || detailTab === '90_plus') && (
              <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#1C2D4A]">
                  <div>
                    <span className="font-bold text-sm text-[#F4EFE6]">
                      {detailTabs.find(t => t.id === detailTab)?.label} Receivables ({activeBucketInvoices.length})
                    </span>
                    <p className="text-[11px] text-[#A8A299]">
                      Total Balance in Bucket: <strong className="text-[#E88B2A] font-mono">{formatINR(sumBalance(activeBucketInvoices))}</strong>
                    </p>
                  </div>
                </div>

                {activeBucketInvoices.length === 0 ? (
                  <p className="text-[#A8A299] py-6 text-center">No outstanding invoices in this aging bucket.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left font-mono text-xs">
                      <thead className="bg-[#16263F] text-[#A8A299] font-sans text-[10px] uppercase">
                        <tr>
                          <th className="p-2.5">Invoice #</th>
                          <th className="p-2.5">Invoice Date</th>
                          <th className="p-2.5">Due Date</th>
                          <th className="p-2.5">Overdue</th>
                          <th className="p-2.5 text-right">Billed Total</th>
                          <th className="p-2.5 text-right">Balance Due</th>
                          <th className="p-2.5 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1C2D4A]">
                        {activeBucketInvoices.map(inv => {
                          const overdue = getDaysOverdue(inv.id);
                          return (
                            <tr key={inv.id} className="hover:bg-[#16263F]/40">
                              <td className="p-2.5 font-bold text-[#F4EFE6]">{inv.invoiceNumber}</td>
                              <td className="p-2.5 text-[#A8A299]">{formatDateStandard(inv.invoiceDate)}</td>
                              <td className="p-2.5 text-[#A8A299]">{formatDateStandard(inv.dueDate)}</td>
                              <td className="p-2.5">
                                <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  overdue > 60 ? 'bg-rose-950 text-rose-300' : overdue > 0 ? 'bg-amber-950 text-amber-300' : 'bg-emerald-950 text-emerald-300'
                                }`}>
                                  {overdue > 0 ? `${overdue}d overdue` : 'Not due'}
                                </span>
                              </td>
                              <td className="p-2.5 text-right text-[#A8A299]">{formatINR(inv.grandTotal)}</td>
                              <td className="p-2.5 text-right font-bold text-[#E88B2A]">{formatINR(inv.balanceDue)}</td>
                              <td className="p-2.5 text-right">
                                <button
                                  onClick={() => setActivePrintDoc({ type: 'INVOICE', data: inv })}
                                  className="px-2.5 py-1 rounded bg-[#E88B2A] text-[#0A1628] font-bold text-[11px]"
                                >
                                  View PDF
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </>
        );
      })() : (
        <>
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-[#F4EFE6] flex items-center gap-2">
            <Users className="w-6 h-6 text-[#E88B2A]" />
            Party Master & CRM Registry
          </h1>
          <p className="text-xs text-[#A8A299] mt-0.5">
            {activePartiesCount} active trade accounts • {archivedPartiesCount} archived (Shippers, Consignees, Carriers, CHAs & Overseas Agents)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const activeList = parties.filter(p => !p.deleted_at && !p.isSelf);
              setMergeSurvivorId(activeList[0]?.id || '');
              setMergeDuplicateId(activeList[1]?.id || '');
              setShowMergeModal(true);
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] text-sky-300"
          >
            <GitMerge className="w-3.5 h-3.5" />
            Merge Parties
          </button>
          <button
            type="button"
            onClick={() => {
              setImportErrors([]);
              setShowImportModal(true);
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] text-emerald-300"
          >
            <Upload className="w-3.5 h-3.5" />
            Import CSV
          </button>
          <button
            onClick={() => setShowAddParty(true)}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] transition-all shadow-md shadow-[#E88B2A]/20"
          >
            <Plus className="w-4 h-4 stroke-[3]" />
            Add Trade Party
          </button>
        </div>
      </div>

      {/* Controls */}
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="relative flex-1 w-full sm:max-w-md">
          <Search className="w-4 h-4 text-[#A8A299] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            placeholder="Search party by name, city, GSTIN..."
            className="w-full bg-[#16263F] border border-[#26395A] rounded-lg pl-9 pr-3 py-1.5 text-xs text-[#F4EFE6] placeholder-[#6E6A64] focus:outline-none focus:border-[#E88B2A]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-[#16263F] border border-[#26395A] p-0.5">
            <button
              type="button"
              onClick={() => setArchiveFilter('active')}
              className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                archiveFilter === 'active'
                  ? 'bg-[#E88B2A] text-[#0A1628]'
                  : 'text-[#A8A299] hover:text-[#F4EFE6]'
              }`}
            >
              Active Parties ({activePartiesCount})
            </button>
            <button
              type="button"
              onClick={() => setArchiveFilter('archived')}
              className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors flex items-center gap-1 ${
                archiveFilter === 'archived'
                  ? 'bg-[#E88B2A] text-[#0A1628]'
                  : 'text-[#A8A299] hover:text-[#F4EFE6]'
              }`}
            >
              <Archive className="w-3 h-3" />
              Archived Parties ({archivedPartiesCount})
            </button>
          </div>

          <select
            value={typeFilter}
            onChange={e => setTypeFilter(e.target.value)}
            className="bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-1.5 text-xs text-[#F4EFE6]"
          >
            <option value="all">All Party Types</option>
            <option value="shipper">Shippers (Exporters)</option>
            <option value="consignee">Consignees (Importers)</option>
            <option value="carrier">Ocean Carriers</option>
            <option value="overseas agent">Overseas Agents</option>
            <option value="cha">Customs Brokers (CHA)</option>
            <option value="transporter">Transporters (Fleet)</option>
            <option value="cfs">CFS Operators</option>
          </select>
        </div>
      </div>

      {/* "Fix These" Panel for Invalid Mod-36 GSTINs, Duplicate GSTINs or Near-Duplicate Names */}
      {archiveFilter === 'active' && (invalidGstinParties.length > 0 || duplicateGstinGroups.length > 0 || nearDuplicateNamePairs.length > 0) && (
        <div className="p-3.5 rounded-xl bg-amber-950/35 border border-amber-500/50 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="text-xs font-bold text-amber-200">
                Fix These — Party Integrity Check ({invalidGstinParties.length} Invalid Checksum, {duplicateGstinGroups.length} Duplicate GSTIN{duplicateGstinGroups.length === 1 ? '' : 's'}, {nearDuplicateNamePairs.length} Near-Duplicate Name{nearDuplicateNamePairs.length === 1 ? '' : 's'})
              </span>
            </div>
            <span className="text-[10px] text-amber-300/80">
              Checked for typing mistakes and duplicates
            </span>
          </div>

          {invalidGstinParties.length > 0 && (
            <div className="space-y-1.5">
              {invalidGstinParties.map(({ party, reason }) => (
                <div key={party.id} className="flex flex-wrap items-center justify-between gap-2 bg-[#0F1D33]/90 border border-amber-800/40 rounded-lg px-2.5 py-1.5">
                  <div className="min-w-0">
                    <span className="font-bold text-[#F4EFE6]">{party.name}</span>
                    <span className="ml-2 font-mono text-rose-300">{party.gstin}</span>
                    <p className="text-[10px] text-amber-200/80 truncate">{reason}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingParty(party);
                      setEditForm({ ...party });
                      setEditError('');
                    }}
                    className="px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-200 text-[11px] font-bold shrink-0"
                  >
                    Fix GSTIN
                  </button>
                </div>
              ))}
            </div>
          )}

          {duplicateGstinGroups.length > 0 && (
            <div className="space-y-1.5">
              {duplicateGstinGroups.map(group => (
                <div key={group.gstin} className="flex flex-wrap items-center justify-between gap-2 bg-[#0F1D33]/90 border border-sky-800/50 rounded-lg px-2.5 py-1.5">
                  <div className="min-w-0">
                    <span className="font-mono font-bold text-sky-300">{group.gstin}</span>
                    <span className="ml-2 text-[#A8A299]">
                      shared by {group.parties.map(p => `${p.name} (${p.code})`).join(' · ')}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMergeSurvivorId(group.parties[0]?.id || '');
                      setMergeDuplicateId(group.parties[1]?.id || '');
                      setShowMergeModal(true);
                    }}
                    className="px-2.5 py-1 rounded bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/50 text-sky-200 text-[11px] font-bold shrink-0 flex items-center gap-1"
                  >
                    <GitMerge className="w-3 h-3" />
                    Merge Duplicate
                  </button>
                </div>
              ))}
            </div>
          )}

          {nearDuplicateNamePairs.length > 0 && (
            <div className="space-y-1.5">
              {nearDuplicateNamePairs.map(({ a, b }) => (
                <div key={`${a.id}-${b.id}`} className="flex flex-wrap items-center justify-between gap-2 bg-[#0F1D33]/90 border border-amber-700/50 rounded-lg px-2.5 py-1.5">
                  <div className="min-w-0 text-[11px]">
                    <span className="font-bold text-amber-300">Near-Duplicate Names:</span>
                    <span className="ml-2 text-[#F4EFE6]">{a.name} ({a.code})</span>
                    <span className="mx-1.5 text-[#A8A299]">vs</span>
                    <span className="text-[#F4EFE6]">{b.name} ({b.code})</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMergeSurvivorId(a.id);
                      setMergeDuplicateId(b.id);
                      setShowMergeModal(true);
                    }}
                    className="px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-200 text-[11px] font-bold shrink-0 flex items-center gap-1"
                  >
                    <GitMerge className="w-3 h-3" />
                    Merge Near-Duplicate
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Parties Grid */}
      {filteredParties.length === 0 ? (
        <div className="p-8 rounded-xl bg-[#0F1D33] border border-[#26395A] text-center space-y-2">
          <Archive className="w-7 h-7 text-[#6E6A64] mx-auto" />
          <p className="text-sm font-bold text-[#F4EFE6]">
            {archiveFilter === 'archived' ? 'No archived parties' : parties.length === 0 ? 'No parties yet' : 'No party matches'}
          </p>
          <p className="text-xs text-[#A8A299]">
            {archiveFilter === 'archived'
              ? 'Parties you archive show here and can be brought back at any time.'
              : parties.length === 0 ? 'Add your shippers, consignees, lines and agents here. Every form then offers them.' : 'Clear the search or choose another filter.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          <Shown list={filteredParties} step={60}>{party => {
            const linkedShipments = getLinkedShipmentsForParty(party);
            const cardBlockReason = perm.why('party.archive') || partyArchiveBlockReason(partyLinkCounts(party, linkedShipments, invoices, vendorBills));
            return (
              <div
                key={party.id}
                onClick={() => {
                  setSelectedParty(party);
                  setDetailTab('profile');
                  setViewParam(party.id || party.code);
                }}
                className="p-4 rounded-xl bg-[#0F1D33] border border-[#26395A] hover:border-[#E88B2A]/60 cursor-pointer transition-all flex flex-col justify-between group shadow-sm"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] font-bold text-[#E88B2A] uppercase tracking-wider">
                          {party.type}
                        </span>
                        {party.isSelf && (
                          <span className="px-1.5 py-0.5 rounded bg-sky-950/90 border border-sky-700 text-[9px] font-mono text-sky-300">
                            SELF ENTITY
                          </span>
                        )}
                        {party.deleted_at && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-950/80 border border-rose-800 text-[9px] font-mono text-rose-300">
                            ARCHIVED
                          </span>
                        )}
                      </div>
                      <h3 className="font-bold text-sm text-[#F4EFE6] mt-0.5 group-hover:text-[#E88B2A] transition-colors">
                        {party.name}
                      </h3>
                      <p className="text-[11px] text-[#A8A299] flex items-center gap-1 mt-0.5">
                        <MapPin className="w-3 h-3 text-[#6E6A64]" /> {party.city}, {party.country}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="flex items-center gap-0.5 text-amber-400">
                        <Star className="w-3.5 h-3.5 fill-current" />
                        <span className="text-[11px] font-bold">{Number(party.rating) > 0 ? ratingText(party.rating).replace(' / 5', '') : 'Not rated'}</span>
                      </div>

                      {!party.deleted_at ? (
                        <button
                          type="button"
                          disabled={Boolean(cardBlockReason)}
                          data-archive-disabled={cardBlockReason ? 'true' : undefined}
                          onClick={e => {
                            e.stopPropagation();
                            if (cardBlockReason) return;
                            setPartyToDelete(party);
                          }}
                          className="p-1.5 rounded-lg bg-[#16263F] hover:bg-rose-950/70 text-[#A8A299] hover:text-rose-300 border border-[#26395A] hover:border-rose-800/70 transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-[#16263F] disabled:hover:text-[#A8A299]"
                          title={cardBlockReason || 'Archive / Soft-delete Party'}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            restoreParty(party.id);
                          }}
                          className="px-2 py-1 rounded-lg bg-emerald-950/80 hover:bg-emerald-900 text-emerald-300 border border-emerald-800 flex items-center gap-1 text-[10px] font-bold"
                          title="Restore archived party"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Restore</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 p-2 bg-[#16263F] rounded border border-[#1C2D4A] space-y-1 font-mono text-[10px]">
                    {party.gstin && (
                      <div className="flex justify-between">
                        <span className="font-sans text-[#6E6A64]">GSTIN:</span>
                        <span className="text-[#F4EFE6] font-bold">{party.gstin}</span>
                      </div>
                    )}
                    {party.vatTaxId && (
                      <div className="flex justify-between">
                        <span className="font-sans text-[#6E6A64]">Tax ID:</span>
                        <span className="text-[#F4EFE6] font-bold">{party.vatTaxId}</span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="font-sans text-[#6E6A64]">Credit Limit:</span>
                      <span className="text-emerald-400 font-bold">{formatINR(party.creditLimitINR)}</span>
                    </div>
                    {party.deleted_at && (
                      <div className="flex justify-between text-rose-300">
                        <span className="font-sans">Archived At:</span>
                        <span>{party.deleted_at.slice(0, 10)}</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-3 pt-2 border-t border-[#1C2D4A] flex items-center justify-between text-[10px] text-[#6E6A64]">
                  {(() => {
                    const pKey = party.name.trim().toLowerCase();
                    const chaCount = (chaJobs || []).filter(j => (j.chaName || '').trim().toLowerCase() === pKey || (j.chaId && j.chaId === party.id)).length;
                    const tripCount = (truckingTrips || []).filter(t => (t.transporterName || '').trim().toLowerCase() === pKey).length;
                    const txCount = (agentTransactions || []).filter(tx => tx.agentId === party.id).length;
                    const parts: string[] = [];
                    if (linkedShipments.length > 0 || (chaCount === 0 && tripCount === 0 && txCount === 0)) {
                      parts.push(`${linkedShipments.length} Job${linkedShipments.length === 1 ? '' : 's'}`);
                    }
                    if (chaCount > 0) parts.push(`${chaCount} SB/CHA`);
                    if (tripCount > 0) parts.push(`${tripCount} Trip${tripCount === 1 ? '' : 's'}`);
                    if (txCount > 0) parts.push(`${txCount} Agent Tx`);
                    const hasAny = linkedShipments.length > 0 || chaCount > 0 || tripCount > 0 || txCount > 0;
                    return (
                      <>
                        <span>{parts.join(' · ')}</span>
                        <span>
                          {hasAny && party.lastTransactionDate
                            ? `Last: ${party.lastTransactionDate}`
                            : hasAny ? 'Active' : 'No jobs yet'}
                        </span>
                      </>
                    );
                  })()}
                </div>
              </div>
            );
          }}</Shown>
        </div>
      )}
        </>
      )}

      {/* Soft-Delete Confirmation & Linked Shipments Guard Modal */}
      {partyToDelete && (
        <Modal
          isOpen={true}
          onClose={() => setPartyToDelete(null)}
          title={pendingDeleteLinkedShipments.length > 0 ? 'Deletion Blocked — Linked Shipments Active' : 'Archive Trade Party'}
          subtitle={`${partyToDelete.name} (${partyToDelete.code})`}
          maxWidth="md"
        >
          <div className="space-y-4 text-xs">
            {pendingDeleteLinkedShipments.length > 0 ? (
              <>
                <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-800 text-rose-200 flex items-start gap-2.5">
                  <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-bold">Cannot Archive Party With Linked Shipments</p>
                    <p className="text-rose-200/90">
                      This party is currently referenced by <strong>{pendingDeleteLinkedShipments.length}</strong> shipment(s). Reassign or close those shipments before archiving.
                    </p>
                  </div>
                </div>

                <div className="max-h-36 overflow-y-auto bg-[#16263F] border border-[#26395A] rounded-lg p-2.5 space-y-1.5 font-mono">
                  {pendingDeleteLinkedShipments.map(s => (
                    <div key={s.id} className="flex items-center justify-between text-[11px]">
                      <span className="font-bold text-[#E88B2A]">{s.id}</span>
                      <span className="font-sans text-[#A8A299] truncate max-w-[210px]">{s.polCode} → {s.podCode} ({s.statusLabel})</span>
                    </div>
                  ))}
                </div>

                <div className="flex justify-end pt-2 border-t border-[#1C2D4A]">
                  <button
                    type="button"
                    onClick={() => setPartyToDelete(null)}
                    className="px-4 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] font-semibold"
                  >
                    Close
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="text-[#A8A299] leading-relaxed">
                  Are you sure you want to soft-delete <strong className="text-[#F4EFE6]">{partyToDelete.name}</strong>? This sets a <code className="font-mono text-[#E88B2A]">deleted_at</code> timestamp and moves the account into <strong>Archived Parties</strong> (preserving historical accounting &amp; audit trail).
                </p>

                <div className="flex justify-end gap-2 pt-2 border-t border-[#1C2D4A]">
                  <button
                    type="button"
                    onClick={() => setPartyToDelete(null)}
                    className="px-3.5 py-1.5 rounded-lg bg-[#16263F] text-[#A8A299] hover:text-[#F4EFE6]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const res = softDeleteParty(partyToDelete.id);
                      if (res.success) {
                        setPartyToDelete(null);
                      }
                    }}
                    className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Archive Party
                  </button>
                </div>
              </>
            )}
          </div>
        </Modal>
      )}

      {/* Add Party Modal */}
      {showAddParty && (
        <Modal
          isOpen={true}
          onClose={() => setShowAddParty(false)}
          title="Add a party"
          subtitle="GSTIN, credit limit and contacts. They fill in on bills and invoices."
          maxWidth="lg"
        >
          <div className="space-y-3 text-xs">
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Legal Company Name *</label>
              <input
                type="text"
                value={newName}
                onChange={e => { setNewName(e.target.value); setFieldErrors(prev => ({ ...prev, name: '' })); }}
                placeholder="e.g. Royal Vitrified Pvt Ltd"
                className={`w-full bg-[#16263F] border rounded-lg p-2 text-[#F4EFE6] ${fieldErrors.name ? 'border-rose-500' : 'border-[#26395A]'}`}
              />
              {fieldErrors.name && <p className="text-[10px] text-rose-400 mt-1">{fieldErrors.name}</p>}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">Party type *</label>
                <select
                  value={newType}
                  onChange={e => {
                    const nextType = e.target.value as Party['type'];
                    setNewType(nextType);
                    if (nextType === 'Consignee' || nextType === 'Overseas Agent') {
                      if (newCountry === 'India') setNewCountry('');
                    } else if (!newCountry) {
                      setNewCountry('India');
                    }
                  }}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                >
                  <option value="Shipper">Shipper (Exporter)</option>
                  <option value="Consignee">Consignee (Importer / Buyer)</option>
                  <option value="Overseas Agent">Overseas Destination Agent</option>
                  <option value="Carrier">Shipping Line (Carrier)</option>
                  <option value="CHA">Customs Broker (CHA)</option>
                  <option value="Transporter">Transporter / Drayage Fleet</option>
                  <option value="CFS Operator">CFS Operator / Terminal</option>
                  <option value="Slot Operator">Slot Operator</option>
                  <option value="Co-Loader">Co-Loader</option>
                </select>
              </div>
              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">City *</label>
                <input
                  type="text"
                  value={newCity}
                  onChange={e => { setNewCity(e.target.value); setFieldErrors(prev => ({ ...prev, city: '' })); }}
                  placeholder="City"
                  className={`w-full bg-[#16263F] border rounded-lg p-2 text-[#F4EFE6] ${fieldErrors.city ? 'border-rose-500' : 'border-[#26395A]'}`}
                />
                {fieldErrors.city && <p className="text-[10px] text-rose-400 mt-1">{fieldErrors.city}</p>}
              </div>
              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">Country</label>
                <input
                  type="text"
                  value={newCountry}
                  onChange={e => setNewCountry(e.target.value)}
                  onFocus={e => e.target.select()}
                  onBlur={() => setNewCountry(cleanCountryName(newCountry))}
                  placeholder="e.g. India"
                  data-party-country
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[#A8A299] mb-1 font-semibold">Registered Address *</label>
                <input
                  type="text"
                  value={newAddress}
                  onChange={e => { setNewAddress(e.target.value); setFieldErrors(prev => ({ ...prev, address: '' })); }}
                  placeholder="Plot / Survey No, Street, Industrial Zone"
                  className={`w-full bg-[#16263F] border rounded-lg p-2 text-[#F4EFE6] ${fieldErrors.address ? 'border-rose-500' : 'border-[#26395A]'}`}
                />
                {fieldErrors.address && <p className="text-[10px] text-rose-400 mt-1">{fieldErrors.address}</p>}
              </div>
              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">State / Province</label>
                <input
                  type="text"
                  value={newState}
                  onChange={e => setNewState(e.target.value)}
                  placeholder="Gujarat"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">PIN / Postal Code</label>
                <input
                  type="text"
                  value={newPincode}
                  onChange={e => setNewPincode(e.target.value)}
                  placeholder="370201"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">GSTIN (15 Chars)</label>
                <input
                  type="text"
                  value={newGstin}
                  onChange={e => {
                    const val = e.target.value.toUpperCase();
                    setNewGstin(val);
                    if (val.length >= 12) {
                      setNewPan(val.substring(2, 12));
                    }
                    setFieldErrors(prev => ({ ...prev, gstin: '' }));
                  }}
                  placeholder="24ABCDE1234F1Z6"
                  className={`w-full bg-[#16263F] border rounded-lg p-2 text-[#F4EFE6] font-mono ${
                    fieldErrors.gstin || (newGstin && !gstinCheck.isValid) ? 'border-rose-500' : newGstin && gstinCheck.isValid ? 'border-emerald-500/80' : 'border-[#26395A]'
                  }`}
                />
                {fieldErrors.gstin && <p className="text-[10px] text-rose-400 mt-1">{fieldErrors.gstin}</p>}
                {!fieldErrors.gstin && newGstin && (
                  <p className={`text-[10px] mt-1 ${gstinCheck.isValid ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {gstinCheck.isValid ? `Valid GSTIN (State ${gstinCheck.stateCode})` : gstinCheck.message}
                  </p>
                )}
              </div>
              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">Income Tax PAN</label>
                <input
                  type="text"
                  value={newPan}
                  onChange={e => { setNewPan(e.target.value.toUpperCase()); setFieldErrors(prev => ({ ...prev, pan: '' })); }}
                  placeholder="e.g. ABCDE1234F"
                  className={`w-full bg-[#16263F] border rounded-lg p-2 text-[#F4EFE6] font-mono uppercase ${
                    fieldErrors.pan || (newPan && !panCheck.isValid) ? 'border-rose-500' : 'border-[#26395A]'
                  }`}
                />
                {fieldErrors.pan && <p className="text-[10px] text-rose-400 mt-1">{fieldErrors.pan}</p>}
              </div>
              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">
                  {isIndianParty(newCountry, newType) ? 'IEC (import / export code)' : 'Overseas VAT / EORI'}
                </label>
                {!isIndianParty(newCountry, newType) ? (
                  <input
                    type="text"
                    value={newVatTaxId}
                    onChange={e => setNewVatTaxId(e.target.value.toUpperCase())}
                    placeholder="Overseas VAT / EORI / Tax ID, if the party has one"
                    className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                  />
                ) : (
                  <>
                    <input
                      type="text"
                      value={newIec}
                      onChange={e => { setNewIec(e.target.value.toUpperCase()); setFieldErrors(prev => ({ ...prev, iec: '' })); }}
                      placeholder="10-digit PAN/IEC"
                      className={`w-full bg-[#16263F] border rounded-lg p-2 text-[#F4EFE6] font-mono ${fieldErrors.iec ? 'border-rose-500' : 'border-[#26395A]'}`}
                    />
                    {fieldErrors.iec && <p className="text-[10px] text-rose-400 mt-1">{fieldErrors.iec}</p>}
                  </>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">Primary Contact Person</label>
                <input
                  type="text"
                  value={newContactName}
                  onChange={e => setNewContactName(e.target.value)}
                  placeholder="Contact Name"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">Email</label>
                <input
                  type="email"
                  value={newEmail}
                  onChange={e => { setNewEmail(e.target.value); setFieldErrors(prev => ({ ...prev, email: '' })); }}
                  placeholder="exports@company.in"
                  className={`w-full bg-[#16263F] border rounded-lg p-2 text-[#F4EFE6] ${fieldErrors.email ? 'border-rose-500' : 'border-[#26395A]'}`}
                />
                {fieldErrors.email && <p className="text-[10px] text-rose-400 mt-1">{fieldErrors.email}</p>}
              </div>
              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">Phone</label>
                <input
                  type="text"
                  value={newPhone}
                  onChange={e => setNewPhone(e.target.value)}
                  placeholder="+91 98250 00000"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">Approved Credit Limit (INR)</label>
                <input
                  type="number"
                  min={0}
                  value={newCreditLimit}
                  onChange={e => { setNewCreditLimit(Number(e.target.value)); setFieldErrors(prev => ({ ...prev, creditLimit: '' })); }}
                  className={`w-full bg-[#16263F] border rounded-lg p-2 text-[#F4EFE6] font-mono ${fieldErrors.creditLimit ? 'border-rose-500' : 'border-[#26395A]'}`}
                />
                {fieldErrors.creditLimit && <p className="text-[10px] text-rose-400 mt-1">{fieldErrors.creditLimit}</p>}
              </div>
              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">Credit Terms (Days)</label>
                <input
                  type="number"
                  min={0}
                  max={365}
                  value={newCreditDays}
                  onChange={e => { setNewCreditDays(Number(e.target.value)); setFieldErrors(prev => ({ ...prev, creditDays: '' })); }}
                  className={`w-full bg-[#16263F] border rounded-lg p-2 text-[#F4EFE6] font-mono ${fieldErrors.creditDays ? 'border-rose-500' : 'border-[#26395A]'}`}
                />
                {fieldErrors.creditDays && <p className="text-[10px] text-rose-400 mt-1">{fieldErrors.creditDays}</p>}
              </div>
            </div>

            <div className="pt-3 border-t border-[#1C2D4A] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => { resetAddPartyForm(); setShowAddParty(false); }}
                className="px-3 py-1.5 rounded bg-[#16263F] text-[#A8A299]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCreateParty}
                className="px-4 py-1.5 rounded font-bold bg-[#E88B2A] text-[#0A1628]"
              >
                Save Party
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Edit Party Modal (GSTIN Checksum & Uniqueness Enforced) */}
      {editingParty && (
        <Modal
          isOpen={true}
          onClose={() => setEditingParty(null)}
          title={`Edit Party — ${editingParty.name}`}
          subtitle="Checks the GSTIN and warns if another party already has it"
          maxWidth="lg"
        >
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">Legal / Trade Name *</label>
                <input
                  type="text"
                  value={editForm.name || ''}
                  onChange={e => setEditForm(prev => ({ ...prev, name: e.target.value }))}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">GSTIN (15-char Mod-36 Checksum)</label>
                <input
                  type="text"
                  maxLength={15}
                  value={editForm.gstin || ''}
                  onChange={e => { setEditForm(prev => ({ ...prev, gstin: e.target.value.toUpperCase() })); setEditError(''); }}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 font-mono text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">City</label>
                <input
                  type="text"
                  value={editForm.city || ''}
                  onChange={e => setEditForm(prev => ({ ...prev, city: e.target.value }))}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">Registered Address</label>
                <input
                  type="text"
                  value={editForm.address || ''}
                  onChange={e => setEditForm(prev => ({ ...prev, address: e.target.value }))}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                />
              </div>
              <div>
                <label htmlFor="party-dsr-emails" className="block text-[#A8A299] mb-1 font-semibold">DSR emails (comma between addresses)</label>
                <input
                  id="party-dsr-emails"
                  type="text"
                  value={editForm.dsrEmails || ''}
                  onChange={e => { setEditForm(prev => ({ ...prev, dsrEmails: e.target.value })); setEditError(''); }}
                  placeholder="shipping@company.in, owner@company.in"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                />
              </div>
              <div>
                <label htmlFor="party-dsr-frequency" className="block text-[#A8A299] mb-1 font-semibold">DSR (daily status report)</label>
                <select
                  id="party-dsr-frequency"
                  value={dsrFrequencyOf(editForm)}
                  onChange={e => setEditForm(prev => ({ ...prev, dsrFrequency: e.target.value as Party['dsrFrequency'] }))}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
                >
                  {(['daily', 'weekly', 'off'] as const).map(f => <option key={f} value={f}>{DSR_FREQUENCY_LABEL[f]}</option>)}
                </select>
              </div>
            </div>
            {editError && (
              <div className="p-2.5 rounded-lg bg-rose-950/60 border border-rose-700 text-rose-300 font-semibold">
                {editError}
              </div>
            )}
            <div className="pt-3 border-t border-[#1C2D4A] flex justify-end gap-2">
              <button type="button" onClick={() => setEditingParty(null)} className="px-3 py-1.5 rounded bg-[#16263F] text-[#A8A299]">
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const cleanName = (editForm.name || '').trim();
                  if (!cleanName) {
                    setEditError('Party name is required.');
                    return;
                  }
                  const wrongMail = badDsrEmails(editForm.dsrEmails);
                  if (wrongMail.length) { setEditError(`Check the DSR email: ${wrongMail.join(', ')}`); return; }
                  const cleanGstin = (editForm.gstin || '').trim().toUpperCase();
                  if (cleanGstin) {
                    const chk = validateGSTIN(cleanGstin);
                    if (!chk.isValid) {
                      setEditError(chk.message);
                      return;
                    }
                    const dup = parties.find(p => p.id !== editingParty.id && !p.deleted_at && (p.gstin || '').trim().toUpperCase() === cleanGstin);
                    if (dup) {
                      setEditError(`Duplicate GSTIN: already registered under ${dup.name} (${dup.code}).`);
                      return;
                    }
                  }
                  updateParty(editingParty.id, {
                    name: cleanName,
                    gstin: cleanGstin || undefined,
                    pan: cleanGstin ? cleanGstin.slice(2, 12) : editForm.pan,
                    city: (editForm.city || '').trim() || editingParty.city,
                    address: (editForm.address || '').trim() || editingParty.address,
                    dsrEmails: dsrEmailList(editForm.dsrEmails).join(', ') || undefined,
                    dsrFrequency: dsrFrequencyOf(editForm),
                  });
                  setSelectedParty(prev => prev && prev.id === editingParty.id ? { ...prev, name: cleanName, gstin: cleanGstin || undefined, city: (editForm.city || '').trim() || prev.city, address: (editForm.address || '').trim() || prev.address, dsrEmails: dsrEmailList(editForm.dsrEmails).join(', ') || undefined, dsrFrequency: dsrFrequencyOf(editForm) } : prev);
                  setEditingParty(null);
                }}
                className="px-4 py-1.5 rounded font-bold bg-[#E88B2A] text-[#0A1628]"
              >
                Save Changes
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Merge Duplicate Parties Modal */}
      {showMergeModal && (
        <Modal
          isOpen={true}
          onClose={() => setShowMergeModal(false)}
          title="Merge Duplicate Parties"
          subtitle="Move all linked Shipments, Invoices, HBLs & Quotations from Duplicate to Survivor and archive Duplicate"
          maxWidth="md"
        >
          <div className="space-y-3 text-xs">
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Survivor Party (Keep Active) *</label>
              <select
                value={mergeSurvivorId}
                onChange={e => setMergeSurvivorId(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
              >
                {parties.filter(p => !p.deleted_at && !p.isSelf).map(p => (
                  <option key={p.id} value={p.id}>{p.name} ({p.gstin || p.vatTaxId || p.code})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Duplicate Party (Merge &amp; Archive) *</label>
              <select
                value={mergeDuplicateId}
                onChange={e => setMergeDuplicateId(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
              >
                {parties.filter(p => !p.deleted_at && !p.isSelf).map(p => (
                  <option key={p.id} value={p.id}>{p.name} ({p.gstin || p.vatTaxId || p.code})</option>
                ))}
              </select>
            </div>
            <div className="pt-3 border-t border-[#1C2D4A] flex justify-end gap-2">
              <button type="button" onClick={() => setShowMergeModal(false)} className="px-3 py-1.5 rounded bg-[#16263F] text-[#A8A299]">
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!mergeSurvivorId || !mergeDuplicateId || mergeSurvivorId === mergeDuplicateId) {
                    showToast('error', 'Select Two Different Parties', 'Survivor and Duplicate must be distinct active parties.');
                    return;
                  }
                  mergeParties(mergeSurvivorId, mergeDuplicateId);
                  setShowMergeModal(false);
                }}
                className="px-4 py-1.5 rounded font-bold bg-[#E88B2A] text-[#0A1628]"
              >
                Merge &amp; Archive Duplicate
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Bulk CSV Import Modal with Mod-36 GSTIN & Uniqueness Enforcement */}
      {showImportModal && (
        <Modal
          isOpen={true}
          onClose={() => setShowImportModal(false)}
          title="Import Trade Parties (CSV)"
          subtitle="One party per line. Every GSTIN is checked, and a name or GSTIN you already have is not added twice"
          maxWidth="lg"
        >
          <div className="space-y-3 text-xs">
            <textarea
              rows={6}
              value={csvImportText}
              onChange={e => setCsvImportText(e.target.value)}
              className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2.5 font-mono text-[11px] text-[#F4EFE6]"
            />
            {importErrors.length > 0 && (
              <div className="p-2.5 rounded-lg bg-rose-950/60 border border-rose-700 text-rose-200 max-h-32 overflow-y-auto space-y-1 font-mono text-[11px]">
                {importErrors.map((err, i) => <div key={i}>{err}</div>)}
              </div>
            )}
            <div className="pt-2 border-t border-[#1C2D4A] flex justify-end gap-2">
              <button type="button" onClick={() => setShowImportModal(false)} className="px-3 py-1.5 rounded bg-[#16263F] text-[#A8A299]">
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  const lines = parseCsv(csvImportText);
                  const added: Party[] = [];
                  const errs: string[] = [];
                  const seenGstins = new Set(parties.filter(p => !p.deleted_at && p.gstin).map(p => p.gstin!.toUpperCase()));
                  let imported = 0;
                  lines.forEach((cols, idx) => {
                    if (idx === 0 && /^name$/i.test(cols[0] || '')) return;
                    const [name, pType, city, country, address, gstinVal, email, phone] = cols;
                    if (!name) { errs.push(`Row ${idx + 1}: Missing Name`); return; }
                    if (!city || !address) { errs.push(`Row ${idx + 1} (${name}): Missing ${!city ? 'City' : 'Address'}`); return; }
                    const type = partyTypeOf(pType);
                    if (!type) { errs.push(`Row ${idx + 1} (${name}): "${pType}" is not a party type. Use one of: ${PARTY_TYPES.join(', ')}`); return; }
                    if (partiesNamed([...parties, ...added], name).length > 0) { errs.push(`Row ${idx + 1} (${name}): already in the Party Master`); return; }
                    const cleanG = (gstinVal || '').toUpperCase();
                    if (cleanG) {
                      const chk = validateGSTIN(cleanG);
                      if (!chk.isValid) { errs.push(`Row ${idx + 1} (${name}): ${chk.message}`); return; }
                      if (seenGstins.has(cleanG)) { errs.push(`Row ${idx + 1} (${name}): Duplicate GSTIN ${cleanG}`); return; }
                      seenGstins.add(cleanG);
                    }
                    const row: Party = {
                      id: newRecordId('party'), // Fix 11 B6
                      name,
                      code: newPartyCode([...parties, ...added], name, city),
                      type,
                      city,
                      country: cleanCountryName(country || '') || (type === 'Consignee' || type === 'Overseas Agent' ? '' : 'India'),
                      address,
                      gstin: cleanG || undefined,
                      pan: cleanG ? cleanG.slice(2, 12) : undefined,
                      primaryContactName: '',
                      email: email || '',
                      phone: phone || '',
                      creditTermsDays: 0,
                      creditLimitINR: 0,
                      outstandingBalanceINR: 0,
                      rating: 0,
                      lastTransactionDate: '—',
                      shipmentCount: 0,
                    };
                    if (addParty(row, { quiet: true }) === false) { errs.push(`Row ${idx + 1} (${name}): not saved`); return; }
                    added.push(row);
                    imported++;
                  });
                  setImportErrors(errs);
                  if (imported > 0) showToast('success', `Imported ${imported} Part${imported === 1 ? 'y' : 'ies'}`, errs.length ? `${errs.length} row${errs.length === 1 ? '' : 's'} not added. The reasons are listed.` : 'All rows added.');
                  if (errs.length === 0 && imported > 0) setShowImportModal(false);
                }}
                className="px-4 py-1.5 rounded font-bold bg-[#E88B2A] text-[#0A1628]"
              >
                Validate &amp; Import
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
