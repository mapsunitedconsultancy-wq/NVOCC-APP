import { jobTeu, jobTeuInfo, teuUnknownNote } from '../../utils/equipmentMaster';
import { portalCustomerName, portalViewAsParties, recordMatchesParty, recordMatchesPartyId, samePartyName, portalCargoText } from '../../lib/portalIdentity';
import { statusPillLabel } from '../../lib/trackingMilestones';
import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { isNewTenantWorkspace } from '../../lib/tenantWorkspace';
import { extractShippingInstructionFromText } from '../../lib/siExtractor';
import type { ShippingInstruction } from '../../types/v4Types';
import { Ship, FileText, MessageSquare, ExternalLink, Receipt, QrCode, Upload, CheckCircle2, Archive, Download, Map as MapIcon } from 'lucide-react';
import { JobTrackingMap } from '../shipments/JobTrackingMap';
import { UpiQr } from '../../components/common/UpiQr';
import { StatusPill } from '../../components/common/StatusPill';
import { formatEtaDisplay } from '../../lib/time';
import { getPrimaryBankAccount } from '../../lib/tenantPrintGate';
import { formatINR, formatINRFull } from '../../utils/formatters';
import { formatSystemTimestamp, formatDateStandard } from '../../utils/systemClock';
import { DocumentItem, Invoice } from '../../types';
import { Modal } from '../../components/common/Modal';
import { FileUploadField } from '../../components/common/FileUploadField';
import type { FileRef } from '../../lib/fileStore';
import { PORTAL_SOURCE } from '../../lib/vaultDocs';
import { deliveredThisFy, financialYearRange, portalInvoiceRows } from '../../lib/portalMoney';
import { useJobTracking } from '../../lib/useJobTracking';
import { getNow } from '../../lib/time';
import { isCustomerLogin, canAccessModule } from '../../utils/rbac';
import { submitPortalDocument, submitPortalShippingInstruction } from '../../services/customerPortalService';

export const CustomerPortalPage: React.FC = () => {
  const { shipments, hbls, invoices, documents, addDocument, addShippingInstruction, shippingInstructions, parties, currentUser, firmDetails, showToast, setActivePrintDoc, setActiveView, setViewParam, customerPartyLinks, portalPartyId, portalDsr, refreshWorkspace, mbls, sailings, managedContainers, deliveryOrders, arrivalNotices, vgmDeclarations, chaJobs, dgShipments, ddTariffs } = useApp();

  // The shipper this portal is for. The demo company shows its sample shipper; every other company uses the
  // signed-in customer's own name, so nothing from the demo company can appear.
  // F2: a Super Admin can preview the portal as any party that has at least one job (read-only)
  // Fix 11 G2: a staff login that can open the portal sees the company overview / "view as" preview (was Super Admin only by
  // role name, so a custom role with the portal ticked saw a customer screen with no party)
  const isSuperAdmin = !isCustomerLogin(currentUser) && canAccessModule(currentUser?.role, 'customer_portal');
  const [viewAsName, setViewAsName] = useState('');
  const [mapJobId, setMapJobId] = useState<string | null>(null);
  const ownName = portalCustomerName({
    isNewCompany: isNewTenantWorkspace(),
    demoName: 'Krishna Ceramics',
    userName: currentUser?.name,
    userRole: currentUser?.role,
    companyName: firmDetails?.tradeName || firmDetails?.legalName,
  }).trim();
  const viewAsOptions = isSuperAdmin ? portalViewAsParties(parties as any[], shipments as any[]) : [];
  const readOnlyPreview = isSuperAdmin && Boolean(viewAsName);
  const customerName = readOnlyPreview ? viewAsName : ownName;
  // Fix 10 A12: a real Customer login is tied to a party id (set in Settings > Users). Its records are scoped by
  // that id ONLY. A Super Admin preview ("view as") still resolves the chosen party by its exact name.
  // Fix 11 A7: a Customer login's party comes from the server slice (portalPartyId); it is matched by that id ONLY.
  const customerLogin = isCustomerLogin(currentUser);
  const linkedPartyId = String(portalPartyId || (customerPartyLinks || {})[String(currentUser?.email || '').toLowerCase()] || currentUser?.partyId || '').trim();
  const customerPartyId = !isSuperAdmin ? linkedPartyId : '';
  const customerParty = customerPartyId
    ? parties.find(p => !p.deleted_at && p.id === customerPartyId)
    : customerLogin ? undefined : parties.find(p => !p.deleted_at && samePartyName(p.name, customerName));
  const portalParty = { id: customerParty?.id, name: customerParty?.name || customerName };
  // A Customer login matches strictly by its party id (never by name); with no link it sees nothing.
  const matchByIdOnly = customerLogin || Boolean(customerPartyId && customerParty);
  // the company's own profile line (address and GSTIN) when the portal is the company's own and the party has no details
  const profileName = String(firmDetails?.tradeName || firmDetails?.legalName || '').trim();
  const companyProfileLine = profileName && !readOnlyPreview
    ? [firmDetails?.registeredAddress, firmDetails?.gstin ? `GSTIN: ${firmDetails.gstin}` : ''].map(x => String(x || '').trim()).filter(Boolean).join(' • ') || profileName
    : '';
  const isAdminCompanyOverview = isSuperAdmin && !viewAsName;
  const customerShipments = isAdminCompanyOverview
    ? shipments.filter(s => !(s as any).deleted_at)
    : shipments.filter(s => !(s as any).deleted_at && (matchByIdOnly
        ? recordMatchesPartyId([s.shipperId, s.consigneeId, (s as any).notifyPartyId, (s as any).billToPartyId], customerPartyId)
        : recordMatchesParty([s.shipperId, s.consigneeId], [s.shipperName, s.consigneeName], portalParty)));
  const customerInvoices = isAdminCompanyOverview
    ? invoices
    : invoices.filter(i => matchByIdOnly
        ? recordMatchesPartyId([i.billToPartyId], customerPartyId)
        : recordMatchesParty([i.billToPartyId], [i.billToPartyName], portalParty));
  const customerShipmentIds = new Set(customerShipments.map(s => s.id));
  const customerDocuments = documents.filter(d => !d.deleted && d.shipmentId && customerShipmentIds.has(d.shipmentId));

  // CP2: "YTD" = this financial year, by the delivered date the tracking shows
  const { trackingOf: portalTrackingOf } = useJobTracking();
  // Fix 9 D7: the status the register shows (trackingOf), here too
  const activeCount = customerShipments.filter(s => s.status !== 'cancelled' && portalTrackingOf(s).status !== 'delivered').length;
  const fyNow = financialYearRange(getNow());
  const deliveredFy = deliveredThisFy(customerShipments.map(s => portalTrackingOf(s)), getNow());
  const deliveredCount = deliveredFy.count;
  // CP2: no cancelled invoices or drafts; a credit note is "Credit Note" with a negative amount, never PAID
  const portalRows = portalInvoiceRows(customerInvoices, undefined, n => formatINRFull(n));
  const openBalanceTotal = portalRows.reduce((sum, r) => sum + r.balance, 0);

  // L29: Portal Document Upload & UPI Pay Modal state
  const [uploadShipmentId, setUploadShipmentId] = useState(customerShipments[0]?.id || '');
  const [uploadCategory, setUploadCategory] = useState<DocumentItem['category']>('Commercial Invoice');
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadFile, setUploadFile] = useState<FileRef | null>(null);
  const [showSiForm, setShowSiForm] = useState(false);
  const [siText, setSiText] = useState('');
  const [siContact, setSiContact] = useState('');
  const customerTeu = customerShipments.reduce((sum, s) => sum + jobTeu(s as any), 0); // Fix 11 C5
  const customerTeuUnknown = customerShipments.reduce((sum, s) => sum + jobTeuInfo(s as any).unknownBoxes, 0);
  const [upiPayInvoice, setUpiPayInvoice] = useState<Invoice | null>(null);

  const primaryBank = getPrimaryBankAccount(firmDetails);
  const rawUpi = (primaryBank?.upiId || '').trim();
  const isPlaceholderUpi = /^(mapsfreight@hdfcbank|mapsfreight@icici)$/i.test(rawUpi);
  const upiId = rawUpi && !isPlaceholderUpi ? rawUpi : '';
  const hasRealUpi = Boolean(upiId);
  const rawWaDigits = String((firmDetails as any)?.whatsappNumber || firmDetails?.mobile || '').replace(/\D/g, '');
  const hasRealWhatsapp = rawWaDigits.length >= 10 && rawWaDigits !== '919876543210' && rawWaDigits !== '9876543210';
  const waHref = hasRealWhatsapp
    ? `https://wa.me/${rawWaDigits.length === 10 ? `91${rawWaDigits}` : rawWaDigits}?text=${encodeURIComponent(`Hi ${firmDetails?.tradeName || firmDetails?.legalName || 'Operations'}, need assistance with our shipment.`)}`
    : '';

  // Fix 13 F4: the same report staff prepare, from this customer's own data; the pending items come from the server
  const [makingReport, setMakingReport] = useState(false);
  const downloadStatusReport = async () => {
    if (!customerParty?.id) return;
    setMakingReport(true);
    try {
      const [dsr, { triggerFileDownload }] = await Promise.all([import('../../lib/customerDsr'), import('../../utils/xlsxExporter')]);
      const now = getNow();
      const rows = dsr.buildDsrRows({ id: customerParty.id, name: customerParty.name }, {
        shipments, hbls, mbls, sailings, managedContainers, deliveryOrders, arrivalNotices, shippingInstructions, vgmDeclarations, chaJobs, dgShipments, ddTariffs, invoices,
        ...(customerLogin ? { facts: portalDsr || {} } : {}), forCustomer: true,
      }, now);
      if (!rows.length) { showToast('info', 'No live shipments', 'There is nothing to report today.'); return; }
      const bytes = dsr.buildDsrWorkbook(rows, { name: firmDetails?.tradeName || firmDetails?.legalName || '' }, { name: customerParty.name }, now, { forCustomer: true });
      triggerFileDownload(new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), dsr.dsrFileName(customerParty.name, now));
      showToast('success', 'Status report downloaded', `${rows.length} live shipment${rows.length === 1 ? '' : 's'}.`);
    } catch { showToast('error', 'Report not made', 'Refresh the page and try again.'); } finally { setMakingReport(false); }
  };

  const [portalSending, setPortalSending] = useState(false);
  const handlePortalDocUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadShipmentId) {
      showToast('error', 'Choose a shipment', 'Select the shipment this document belongs to.');
      return;
    }
    if (!uploadFile) {
      showToast('error', 'Choose a file', 'Pick the document file from your computer first.');
      return;
    }
    const newDoc: DocumentItem = {
      id: crypto.randomUUID(),
      shipmentId: uploadShipmentId,
      title: uploadTitle.trim() || `Shipper ${uploadCategory} (${uploadShipmentId})`,
      category: uploadCategory,
      fileName: uploadFile.fileName,
      fileSize: uploadFile.sizeBytes >= 1048576 ? `${(uploadFile.sizeBytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(uploadFile.sizeBytes / 1024))} KB`,
      mimeType: uploadFile.mimeType,
      // Fix 9 C11: the real file (Supabase Storage), tagged so the Vault shows "From customer portal"
      file: uploadFile,
      source: PORTAL_SOURCE,
      uploadedAt: new Date().toISOString(),
      uploadedBy: `${customerName || 'Customer'} (Portal)`,
      status: 'Pending',
    };
    // Fix 11 A8: a Customer login sends it to the company through the portal function; "Sent" only once it is saved
    if (customerLogin) {
      setPortalSending(true);
      const res = await submitPortalDocument(newDoc as any);
      setPortalSending(false);
      if (!res.ok) { showToast('error', 'Not sent', res.error); return; }
      await refreshWorkspace();
    } else {
      addDocument(newDoc);
    }
    setUploadTitle('');
    setUploadFile(null);
    showToast('success', 'Document sent', `${newDoc.fileName} is with the operations desk for ${uploadShipmentId}.`);
  };

  const handleSubmitSi = async () => {
    if (!siText.trim()) {
      showToast('error', 'Missing Information', 'Paste or type the shipping instruction details.');
      return;
    }
    const report = extractShippingInstructionFromText(siText);
    const parsedData: NonNullable<ShippingInstruction['parsedData']> = {
      shipperName: report.fields.shipperName.value || undefined,
      consigneeName: report.fields.consigneeName.value || undefined,
      notifyParty: report.fields.notifyParty.value || undefined,
      pol: report.fields.pol.value || undefined,
      pod: report.fields.pod.value || undefined,
      cargoDescription: report.fields.cargoDescription.value || undefined,
      hsCode: report.fields.hsCode.value || undefined,
      packageCount: report.fields.packageCount.value || undefined,
      equipmentSummary: report.fields.equipmentSummary.value || undefined,
      vesselVoyage: report.fields.vesselVoyage.value || undefined,
      grossWeightKg: report.fields.grossWeightKg.value > 0 ? report.fields.grossWeightKg.value : undefined,
      containers: report.containers.length > 0
        ? report.containers.map(c => ({ containerNumber: c.containerNumber, sealNumber: c.sealNumber, sizeType: c.sizeType }))
        : undefined,
    };
    const siBody = {
      senderName: customerName || 'Customer',
      senderContact: siContact.trim(),
      rawContent: siText,
      parsingConfidence: report.overallConfidence,
      parsedData,
    };
    // Fix 11 A8: a Customer login sends the SI through the portal function, which numbers it from the company's server
    // series and saves it; "Submitted" is shown only once it is saved there.
    if (customerLogin) {
      setPortalSending(true);
      const res = await submitPortalShippingInstruction(siBody);
      setPortalSending(false);
      if (!res.ok) { showToast('error', 'Not sent', res.error); return; }
      await refreshWorkspace();
      setSiText('');
      setSiContact('');
      setShowSiForm(false);
      showToast('success', 'Shipping Instruction Submitted', `${res.record?.siNumber || 'Your SI'} sent to the operations desk.`);
      return;
    }
    // Fix 11 B6: the SI number comes from the server (staff preview of the portal)
    const si: ShippingInstruction = {
      id: crypto.randomUUID(),
      siNumber: '',
      channel: 'Portal',
      ...siBody,
      receivedAt: new Date().toISOString(),
      status: report.overallConfidence >= 50 ? 'Parsed' : 'New',
    };
    const saved = await addShippingInstruction(si);
    if (!saved) return;
    setSiText('');
    setSiContact('');
    setShowSiForm(false);
    showToast('success', 'Shipping Instruction Submitted', `${saved.siNumber} sent to the operations desk.`);
  };

  return (
    <div className="space-y-5 text-xs">
      {/* Shipper Portal Header */}
      <div className="p-5 rounded-2xl bg-gradient-to-r from-[#0F1D33] via-[#16263F] to-[#0A1628] border border-[#26395A] shadow-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <span className="px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded bg-emerald-950 text-emerald-300 border border-emerald-800">
            Shipper Self-Service Portal
          </span>
          <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-[#F4EFE6] mt-1">
            {customerName ? `${customerName} Export Desk` : 'Export Desk'}
          </h1>
          <p className="text-xs text-[#A8A299] mt-0.5">
            {[customerParty?.address || (isNewTenantWorkspace() ? '' : 'Lalpar Ceramic Zone, Morbi, Gujarat'), (customerParty?.gstin || (isNewTenantWorkspace() ? '' : '24AAKCK4521P1Z7')) ? `GSTIN: ${customerParty?.gstin || '24AAKCK4521P1Z7'}` : ''].filter(Boolean).join(' • ') || companyProfileLine || 'Company details not added yet'}
          </p>
          {isSuperAdmin && (
            <div className="mt-2 flex items-center gap-2">
              <label htmlFor="portal-view-as" className="text-[10px] font-bold uppercase text-[#A8A299]">View as customer</label>
              <select
                id="portal-view-as"
                value={viewAsName}
                onChange={e => setViewAsName(e.target.value)}
                className="bg-[#0A1628] border border-[#26395A] rounded px-2 py-1 text-[11px] text-[#F4EFE6]"
              >
                <option value="">All company shipments (Admin overview)</option>
                {viewAsOptions.map(n => <option key={n} value={n}>{n}</option>)}
              </select>
              {readOnlyPreview && <span className="text-[10px] text-amber-300">Preview only — nothing here can be changed</span>}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!readOnlyPreview && <button
            onClick={() => setShowSiForm(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold transition-all shadow-md shadow-[#E88B2A]/20 cursor-pointer"
          >
            <FileText className="w-4 h-4 stroke-[2.5]" />
            Submit SI
          </button>}
          {customerParty?.id && !isAdminCompanyOverview && (
            <button
              type="button"
              data-portal-dsr
              disabled={makingReport}
              onClick={() => void downloadStatusReport()}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] text-[#F4EFE6] font-bold transition-all disabled:opacity-60"
            >
              <Download className="w-4 h-4" />
              {makingReport ? 'Making the report…' : 'Download my status report (Excel)'}
            </button>
          )}
          {hasRealWhatsapp && (
            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-bold transition-all shadow-md shadow-emerald-500/20"
            >
              <MessageSquare className="w-4 h-4" />
              WhatsApp Dedicated Ops
            </a>
          )}
        </div>
      </div>

      {/* Shipper Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl bg-[#0F1D33] border border-[#26395A]">
          <span className="text-[10px] font-bold text-[#A8A299] uppercase">Active Shipments</span>
          <p className="text-2xl font-bold font-mono text-[#F4EFE6] mt-1">{activeCount}</p>
          <p className="text-[10px] text-emerald-400 mt-0.5">Jobs not yet delivered</p>
        </div>
        <div className="p-3.5 rounded-xl bg-[#0F1D33] border border-[#26395A]">
          <span className="text-[10px] font-bold text-[#A8A299] uppercase">Delivered (YTD)</span>
          <p className="text-2xl font-bold font-mono text-[#F4EFE6] mt-1" data-portal-delivered-ytd>{deliveredCount}</p>
          <p className="text-[10px] text-zinc-400 mt-0.5">Jobs delivered in {fyNow.label}{deliveredFy.undated > 0 ? ` (+${deliveredFy.undated} delivered, no date)` : ''}</p>
        </div>
        <div className="p-3.5 rounded-xl bg-[#0F1D33] border border-[#26395A]">
          <span className="text-[10px] font-bold text-[#A8A299] uppercase">Total TEU</span>
          <p className="text-2xl font-bold font-mono text-[#E88B2A] mt-1">{customerTeu} TEU</p>
          <p className="text-[10px] text-zinc-400 mt-0.5">All your jobs with us</p>
          {customerTeuUnknown > 0 && <p className="text-[10px] text-amber-400 mt-0.5">{teuUnknownNote(customerTeuUnknown)}</p>}
        </div>
        <div className="p-3.5 rounded-xl bg-[#0F1D33] border border-[#26395A]">
          <span className="text-[10px] font-bold text-[#A8A299] uppercase">Open Invoices</span>
          <p className="text-2xl font-bold font-mono text-[#F4EFE6] mt-1">{formatINR(openBalanceTotal)}</p>
          <p className={`text-[10px] mt-0.5 ${openBalanceTotal > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
            {openBalanceTotal > 0 ? `${portalRows.filter(r => r.state === 'due').length} pending payment` : 'Account in good credit standing'}
          </p>
        </div>
      </div>

      {/* Active Shipper Shipments */}
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
          <span className="font-bold text-sm text-[#F4EFE6] flex items-center gap-1.5">
            <Ship className="w-4 h-4 text-[#E88B2A]" />
            Your live shipments
          </span>
          <span className="text-[#A8A299] font-mono">{customerShipments.length} Records</span>
        </div>

        <div className="space-y-3">
          {customerShipments.map(s => {
            const hbl = hbls.find(h => h.shipmentId === s.id);

            return (
              <div
                key={s.id}
                className="p-3.5 rounded-xl bg-[#16263F]/70 border border-[#26395A] space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-sm text-[#E88B2A]">{s.id}</span>
                      <StatusPill status={portalTrackingOf(s).status} label={statusPillLabel(portalTrackingOf(s))} size="xs" pulse={portalTrackingOf(s).status === 'on_vessel'} />
                      <span className="text-[11px] text-[#A8A299]">Ref: {s.referenceNo}</span>
                    </div>
                    <p className="text-xs font-semibold text-[#F4EFE6] mt-0.5">
                      Destination: {s.consigneeName} ({s.podName})
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {hbl && (
                      <button
                        onClick={() => setActivePrintDoc({ type: 'HBL', data: hbl })}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0F1D33] hover:bg-[#1D3251] text-[#E88B2A] border border-[#26395A] font-semibold text-xs"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        Download HBL
                      </button>
                    )}
                    <button
                      onClick={() => setMapJobId(prev => prev === s.id ? null : s.id)}
                      data-portal-map-toggle
                      className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0F1D33] hover:bg-[#1D3251] text-[#A8A299] border border-[#26395A] font-semibold text-xs"
                    >
                      <MapIcon className="w-3.5 h-3.5" />
                      {mapJobId === s.id ? 'Hide map' : 'Map'}
                    </button>
                    <button
                      onClick={() => {
                        setActiveView('public_tracking');
                        setViewParam(s.id);
                      }}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-950/60 hover:bg-sky-900/60 text-sky-400 border border-sky-800/60 font-semibold text-xs"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Live Container Tracking
                    </button>
                  </div>
                </div>

                {mapJobId === s.id && (
                  <div className="pt-2 border-t border-[#1C2D4A]" data-portal-map>
                    <JobTrackingMap job={s as any} providerConnected={false} />
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-[#1C2D4A] text-[11px] font-mono">
                  <div><span className="font-sans text-[#6E6A64]">Container:</span> <strong className="text-[#F4EFE6]">{s.containers[0]?.containerNumber || 'TBD'}</strong></div>
                  <div><span className="font-sans text-[#6E6A64]">Vessel:</span> {s.vesselName} ({s.voyageNumber})</div>
                  <div><span className="font-sans text-[#6E6A64]">Cargo:</span> {portalCargoText(s as any)}</div>
                  <div>
                    <span className="font-sans text-[#6E6A64]">ETA:</span>{' '}
                    {(() => {
                      const etaInfo = formatEtaDisplay(s.eta, portalTrackingOf(s).status, portalTrackingOf(s).arrivalDate);
                      return (
                        <strong className={etaInfo.passed ? 'text-amber-400' : 'text-emerald-400'}>
                          {etaInfo.text}
                        </strong>
                      );
                    })()}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* L29 Section A & B: Invoices + UPI Pay & Document Upload */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Invoices & UPI Payment Register */}
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
            <span className="font-bold text-sm text-[#F4EFE6] flex items-center gap-1.5">
              <Receipt className="w-4 h-4 text-emerald-400" />
              Your Invoices &amp; One-Tap UPI Pay ({portalRows.length})
            </span>
            <span className="text-[10px] font-mono text-[#A8A299]">
              {hasRealUpi ? `UPI: ${upiId}` : 'UPI Pay Not Configured'}
            </span>
          </div>

          {portalRows.length === 0 ? (
            <p className="text-[#A8A299] py-4 text-center">No invoices billed to this account yet.</p>
          ) : (
            <div className="space-y-2 max-h-[280px] overflow-y-auto pr-1">
              {portalRows.map(({ inv, kind, signedTotal, state, badge, balance }) => (
                <div key={inv.id} data-portal-invoice={inv.invoiceNumber} className="p-3 rounded-lg bg-[#16263F] border border-[#26395A] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-[#F4EFE6]">{inv.invoiceNumber}</span>
                      <span data-portal-invoice-badge className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                        state === 'credit' ? 'bg-sky-950 text-sky-300' : state === 'paid' ? 'bg-emerald-950 text-emerald-300' : 'bg-amber-950 text-amber-300'
                      }`}>
                        {badge}
                      </span>
                    </div>
                    <p className="text-[10px] text-[#A8A299] font-mono mt-0.5">
                      {kind !== 'Tax Invoice' ? `${kind} · ` : ''}Date: {formatDateStandard(inv.invoiceDate)} · {kind === 'Credit Note' ? 'Credit' : 'Total'}: <span data-portal-invoice-amount>{signedTotal < 0 ? `-${formatINR(Math.abs(signedTotal))}` : formatINR(signedTotal)}</span>
                      {state === 'credit' && inv.creditNoteForInvoiceId ? ` · against ${inv.creditNoteForInvoiceId}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setActivePrintDoc({ type: 'INVOICE', data: inv })}
                      className="px-2.5 py-1 rounded bg-[#0F1D33] hover:bg-[#1E3860] border border-[#26395A] text-[#F4EFE6] font-semibold"
                    >
                      PDF
                    </button>
                    {state === 'due' && balance > 0 && hasRealUpi && !readOnlyPreview && (
                      <button
                        type="button"
                        onClick={() => setUpiPayInvoice(inv)}
                        className="px-2.5 py-1 rounded bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-bold flex items-center gap-1"
                      >
                        <QrCode className="w-3.5 h-3.5" /> Pay UPI
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Shipper Document Upload & Portal Vault */}
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
            <span className="font-bold text-sm text-[#F4EFE6] flex items-center gap-1.5">
              <Upload className="w-4 h-4 text-[#E88B2A]" />
              Upload Trade Documents ({customerDocuments.length} on file)
            </span>
          </div>

          {readOnlyPreview ? null : <form onSubmit={handlePortalDocUpload} className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select
                value={uploadShipmentId}
                onChange={e => setUploadShipmentId(e.target.value)}
                className="bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-xs text-[#F4EFE6] font-mono"
              >
                {customerShipments.map(s => (
                  <option key={s.id} value={s.id}>{s.id} ({s.podCode})</option>
                ))}
              </select>

              <select
                value={uploadCategory}
                onChange={e => setUploadCategory(e.target.value as DocumentItem['category'])}
                className="bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-xs text-[#F4EFE6]"
              >
                <option value="Commercial Invoice">Commercial Invoice</option>
                <option value="Packing List">Packing List</option>
                <option value="Insurance Certificate">Marine Insurance</option>
                <option value="Certificate of Origin">Certificate of Origin</option>
                <option value="DG Compliance">DG Compliance / MSDS</option>
                <option value="Agreement">Letter of Credit (L/C)</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={uploadTitle}
                onChange={e => setUploadTitle(e.target.value)}
                placeholder="Document title (e.g. Final Invoice #118)"
                className="bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-xs text-[#F4EFE6]"
              />
              <div data-portal-upload-file>
                {uploadFile ? (
                  <div className="flex items-center justify-between gap-2 bg-[#16263F] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-xs text-[#F4EFE6]">
                    <span className="truncate">{uploadFile.fileName}</span>
                    <button type="button" onClick={() => setUploadFile(null)} className="text-[#A8A299] text-[10px] font-bold">Change</button>
                  </div>
                ) : (
                  <FileUploadField
                    module="portal"
                    recordId={uploadShipmentId || 'none'}
                    label="Choose file"
                    disabled={!uploadShipmentId}
                    disabledReason="Choose the shipment first"
                    onUploaded={ref => setUploadFile(ref)}
                  />
                )}
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-2 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold flex items-center justify-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" /> Upload Document to Operations Desk
            </button>
          </form>}

          <div className="space-y-1.5 max-h-[120px] overflow-y-auto pt-1 border-t border-[#1C2D4A]">
            {customerDocuments.map(doc => (
              <div key={doc.id} className="flex items-center justify-between text-[11px] p-1.5 rounded bg-[#16263F]/60">
                <span className="text-[#F4EFE6] truncate flex items-center gap-1.5">
                  <Archive className="w-3 h-3 text-[#E88B2A] shrink-0" />
                  {doc.title}
                </span>
                <span className="text-emerald-400 font-mono text-[10px] flex items-center gap-1 shrink-0">
                  <CheckCircle2 className="w-3 h-3" /> {doc.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Shipper's Shipping Instruction form */}
      {showSiForm && (
        <Modal isOpen={true} onClose={() => setShowSiForm(false)} title="Submit Shipping Instruction" subtitle="Goes straight to the operations desk SI Inbox" maxWidth="md">
          <div className="space-y-3 text-xs">
            <div>
              <label className="block text-[#A8A299] mb-1">Your contact (phone or email)</label>
              <input type="text" value={siContact} onChange={e => setSiContact(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]" />
            </div>
            <div>
              <label className="block text-[#A8A299] mb-1">Shipping instruction details *</label>
              <textarea rows={8} value={siText} onChange={e => setSiText(e.target.value)} placeholder="Shipper, consignee, notify party, POL, POD, cargo, weight, containers..." className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowSiForm(false)} className="px-4 py-2 rounded-lg bg-[#16263F] text-[#A8A299] font-semibold">Cancel</button>
              <button type="button" onClick={handleSubmitSi} className="px-4 py-2 rounded-lg bg-[#E88B2A] text-[#0A1628] font-bold">Submit SI</button>
            </div>
          </div>
        </Modal>
      )}

      {/* UPI Payment QR Modal */}
      {upiPayInvoice && (
        <Modal
          isOpen={true}
          onClose={() => setUpiPayInvoice(null)}
          title={`Pay Invoice ${upiPayInvoice.invoiceNumber} via UPI`}
          subtitle={`${firmDetails?.legalName || firmDetails?.tradeName || 'Tenant'} · Instant UTR Reconciliation`}
          maxWidth="md"
        >
          <div className="space-y-4 text-xs text-center p-2">
            {/* B22: a real, scannable UPI QR (same component the PDFs use) — never a decorative icon. */}
            <div className="mx-auto w-40 rounded-xl bg-white text-slate-950 flex flex-col items-center justify-center border-2 border-[#E88B2A] shadow-lg p-2">
              <UpiQr upiId={upiId} payeeName={firmDetails?.legalName || firmDetails?.tradeName || ''} amount={Math.round(Number(upiPayInvoice.balanceDue || 0) * 100) / 100} note={upiPayInvoice.invoiceNumber} size={128} />
              <span className="text-[9px] font-mono font-bold text-slate-700 mt-1">BHIM · GPay · PhonePe</span>
            </div>
            <div className="p-3 rounded-lg bg-[#16263F] border border-[#26395A] space-y-1 font-mono">
              <div className="text-[#A8A299] font-sans">Amount Payable</div>
              <div className="text-2xl font-black text-emerald-400">{formatINRFull(Number(upiPayInvoice.balanceDue || 0))}</div>
              <div className="text-[11px] text-[#E88B2A]">VPA: {upiId}</div>
            </div>
            <div className="flex justify-center gap-2">
              <a
                href={`upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(firmDetails?.legalName || firmDetails?.tradeName || '')}&am=${Number(upiPayInvoice.balanceDue || 0).toFixed(2)}&cu=INR&tn=${encodeURIComponent(upiPayInvoice.invoiceNumber)}`}
                onClick={() => showToast('info', 'UPI App Intent Triggered', `Payment intent opened for ${upiPayInvoice.invoiceNumber}.`)}
                className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-bold"
              >
                Open UPI App
              </a>
              <button
                type="button"
                onClick={() => setUpiPayInvoice(null)}
                className="px-4 py-2 rounded-lg bg-[#16263F] text-[#F4EFE6]"
              >
                Close
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
