import { usePermission } from '../../utils/usePermission';
import { CargoParticularsEditor } from '../../components/common/CargoParticularsEditor';
import { cleanPackagesText } from '../../lib/packageKind';
import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { HBL } from '../../types';
import {
  FileText,
  Plus,
  Download,
  Eye,
  CheckCircle2,
  Search,
  ShieldCheck,
  MessageSquare,
  DollarSign,
  Boxes,
  ChevronDown,
  Ship,
  MapPin,
  ArrowLeft,
  ExternalLink,
  Loader2,
  BadgeCheck
} from 'lucide-react';
import { formatUSD } from '../../utils/formatters';
import { getPortDisplayName, sanitizePortText } from '../../utils/portUtils';
import { formatDateStandard, getSystemDate, getSystemDateISO } from '../../utils/systemClock';
import { canIssueFinalHblMto } from '../../lib/mtoRegistration';
import { CsnPanel } from '../../components/common/CsnPanel';
import { hblContainerRows, parentMblNumber, routeForHbl, vgmKgForContainer } from '../../lib/printFacts';
import { WhatsAppPreviewModal } from '../../components/common/WhatsAppPreviewModal';
import { partyWhatsAppNumber } from '../../lib/waNumber';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { hblIssueBlocks, hblIssueWarnings } from '../../lib/hblIssueChecks';
import { HBL_AMEND_FIELDS, hblAmendRule, hblChanges, hblCancelBlockers, revisionLabel } from '../../lib/hblAmend';
import { Modal } from '../../components/common/Modal';
import jsPDF from 'jspdf';
import { hblAmendmentNeeded } from '../../lib/jobVoyageChange';
import { useDocMatch } from '../../lib/useDocMatch';
import { DocDiffBadge } from '../../components/common/DocDiffBadge';
import { takeAmendment, withAmendPatch, type AmendDraft } from '../../lib/amendHandoff';
import { formatINRFull } from '../../utils/formatters';
import { can, cannotReason } from '../../utils/rbac';
import { defaultBillToPartyIds } from '../../lib/importBilling';
import { jobCreditProblem } from '../../lib/creditHold';
import { OverrideReasonDialog } from '../../components/common/OverrideReasonDialog';

interface HblPageProps {
  onOpenNewHbl: () => void;
}

export const HblPage: React.FC<HblPageProps> = ({ onOpenNewHbl }) => {
  const { hbls: storedHbls, mbls, shipments, vgmDeclarations, currentUser, addAuditLog, updateHBL, amendHBL, cancelHBL, deliveryOrders, invoices, openingBalances, setActivePrintDoc, showToast, firmDetails, viewParam, setViewParam, setActiveView, parties } = useApp();
  // Fix 11 D13: a credit hold on the job's bill-to stops issue / release; Finance (credit.release) can release it with a reason
  const creditProblemOf = (h: HBL | null | undefined): string => {
    const job = h ? shipments.find(j => j.id === h.shipmentId) : undefined;
    const billTo = job ? parties.find(p => p.id === defaultBillToPartyIds(job as any).billToId) : undefined;
    return jobCreditProblem(job as any, billTo as any, invoices, formatINRFull, openingBalances);
  };
  const [creditAsk, setCreditAsk] = useState<{ hblId: string; next: HBL['status']; problem: string } | null>(null);
  const [issueCreditReason, setIssueCreditReason] = useState('');
  // Fix 9 C14: amend / cancel dialogs
  const [amendForm, setAmendForm] = useState<{ id: string; values: Record<string, string>; reason: string } | null>(null);
  const [cancelForm, setCancelForm] = useState<{ id: string; reason: string } | null>(null);
  const fmtRevDate = (iso: string) => formatDateStandard(iso);

  // R13 / R32: the parent MBL and (on an import) the origin POL are worked out on display from the MBL list and the job.
  // Nothing is saved or deleted; older HBLs simply show what the MBL / job already hold.
  const hbls = useMemo(() => storedHbls.map(h => {
    const job = shipments.find(sh => sh.id === h.shipmentId);
    const mblNo = parentMblNumber(h, mbls, shipments);
    const mbl = mbls.find(m => m.mblNumber === mblNo);
    const route = routeForHbl(h, job, mbl);
    const next: HBL = { ...h };
    if (mblNo && !h.mblNumber) next.mblNumber = mblNo;
    if (route.isImport && !route.originMissing && route.polName) {
      next.portOfLoading = route.polName;
      if (route.polCode) next.polCode = route.polCode;
    }
    return next;
  }), [storedHbls, mbls, shipments]);

  // R5: the button shows a spinner at once; the heavy preview opens on the next frame so the page never looks frozen.
  const [openingId, setOpeningId] = useState<string | null>(null);
  const openHblPrint = (target: HBL) => {
    setOpeningId(target.id);
    window.setTimeout(() => {
      setActivePrintDoc({ type: 'HBL', data: target });
      window.setTimeout(() => setOpeningId(null), 400);
    }, 30);
  };

  // R30: a draft HBL becomes final only through this action (confirmed and written to the audit log).
  // H8: the app's own confirm dialog, which also warns (never blocks) when no MBL or VGM is linked yet.
  const [issueAsk, setIssueAsk] = useState<HBL | null>(null);
  const perm = usePermission();
  // D14: an expired MTO registration blocks issuing a final HBL (with reason).
  const mtoGate = canIssueFinalHblMto(firmDetails as any, getSystemDate());
  const issueHblFinal = (target: HBL) => {
    if (!perm.can('hbl.issueFinal')) { showToast('error', 'Not allowed for your role', `Issue HBL final: ${perm.why('hbl.issueFinal')}.`); return; }
    if (!mtoGate.ok) { showToast('error', 'MTO registration expired', mtoGate.reason); return; }
    const blocks = hblIssueBlocks(target);
    if (blocks.length > 0) {
      showToast('error', 'Cannot Issue Yet', blocks[0]);
      return;
    }
    setIssueAsk(target);
  };
  const confirmIssueHbl = () => {
    const target = issueAsk;
    setIssueAsk(null);
    if (!target) return;
    const creditProblem = creditProblemOf(target);
    const ok = updateHBL(target.id, { status: 'Issued', dateOfIssue: formatDateStandard(getSystemDate()), signatoryName: target.signatoryName || currentUser.name }, creditProblem ? { creditOverrideReason: issueCreditReason } : undefined);
    setIssueCreditReason('');
    if (!ok) return;
    addAuditLog('Issued HBL (final)', 'HBL', target.hblNumber, `${currentUser.name} issued ${target.hblNumber} as a final Bill of Lading (was ${target.status}).`);
    showToast('success', 'HBL Issued', `${target.hblNumber} is now a final Bill of Lading.`);
  };
  // Fix 13 B3: what the other documents say differently (a badge here, a warning when the HBL is issued)
  const { match: docMatch } = useDocMatch();
  const issueWarnings = issueAsk ? hblIssueWarnings(issueAsk, mbls, shipments, vgmDeclarations, docMatch(issueAsk.shipmentId)) : [];
  const issueCreditProblem = issueAsk ? creditProblemOf(issueAsk) : '';
  const canReleaseCredit = can(currentUser, 'credit.release');
  const issueDialog = (
    <ConfirmDialog
      open={Boolean(issueAsk)}
      title="Issue HBL (final)"
      message={issueAsk ? `Issue ${issueAsk.hblNumber} as a final Bill of Lading? The DRAFT mark will be removed and the company seal from Settings will print on it.` : ''}
      confirmLabel="Issue HBL"
      onConfirm={confirmIssueHbl}
      onCancel={() => { setIssueAsk(null); setIssueCreditReason(''); }}
      confirmDisabled={Boolean(issueCreditProblem) && (!canReleaseCredit || !issueCreditReason.trim())}
    >
      {issueCreditProblem && (
        <div className="rounded-lg border border-rose-700 bg-rose-950/50 p-2.5 space-y-1.5 text-rose-200" data-hbl-credit-hold>
          <p className="font-semibold">Credit hold: {issueCreditProblem}.</p>
          {canReleaseCredit ? (
            <>
              <label className="block text-[11px] text-rose-200/90">Reason to release the credit hold (saved in the Audit Log)</label>
              <input value={issueCreditReason} onChange={e => setIssueCreditReason(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded p-1.5 text-[#F4EFE6]" />
            </>
          ) : (
            <p>{cannotReason(currentUser, 'credit.release') || 'Ask Finance or a Super Admin to release the credit hold.'}</p>
          )}
        </div>
      )}
      {issueWarnings.length > 0 && (
        <ul className="rounded-lg border border-amber-700 bg-amber-950/50 p-2.5 space-y-1 text-amber-200" data-hbl-issue-warnings>
          {issueWarnings.map(w => <li key={w}>• {w}</li>)}
          <li className="text-amber-300/80">You can still issue it. Link the MBL or file the VGM later.</li>
        </ul>
      )}
    </ConfirmDialog>
  );

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [selectedHblForWa, setSelectedHblForWa] = useState<HBL | null>(null);
  const [selectedHblIds, setSelectedHblIds] = useState<string[]>([]);
  const [viewParticularsHbl, setViewParticularsHbl] = useState<HBL | null>(null);
  const [expandedHblId, setExpandedHblId] = useState<string | null>(null);

  // E2: "<B/L no>#uses-of-product" opens the B/L with the Uses of Product box focused
  const [viewKey, viewAnchor] = String(viewParam || '').split('#');
  const detailHbl = viewParam && !viewParam.startsWith('filter:')
    ? hbls.find(h => h.id === viewKey || h.hblNumber === viewKey)
    : null;

  // Fix 13 B2: the Document check opened this HBL to correct it: the amendment form opens with the right value filled in
  const [amendDraft, setAmendDraft] = useState<AmendDraft | null>(null);
  React.useEffect(() => {
    const stored = detailHbl ? storedHbls.find(h => h.id === detailHbl.id) : undefined;
    const draft = stored ? takeAmendment(stored.id) : null;
    if (!stored || !draft) return;
    const rule = hblAmendRule(stored, currentUser?.role);
    const why = perm.why('hbl.amend') || rule.blockReason;
    if (why) { showToast('error', 'HBL not amended', why); return; }
    setAmendDraft(draft);
    setAmendForm({ id: stored.id, reason: '', values: { ...Object.fromEntries(HBL_AMEND_FIELDS.map(f => [f.key, String((stored as any)[f.key] ?? '')])), ...draft.values } });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailHbl?.id]);

  const rawFilteredHbls = hbls.filter(h => {
    const matchSearch =
      h.hblNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
      h.shipperName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      h.oceanVessel.toLowerCase().includes(searchTerm.toLowerCase()) ||
      h.portOfDischarge.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (h.mblNumber && h.mblNumber.toLowerCase().includes(searchTerm.toLowerCase()));
    const matchStatus = statusFilter === 'all' || h.status.toLowerCase() === statusFilter.toLowerCase();
    return matchSearch && matchStatus;
  });

  const filteredHbls = rawFilteredHbls.filter((h, idx, self) =>
    idx === self.findIndex(t => (t.id && t.id === h.id) || (t.hblNumber && t.hblNumber === h.hblNumber))
  );

  // KPI Calculations
  // E2: "Total Bills Issued" counts only issued (final) HBLs; drafts are shown separately
  const draftHblsCount = hbls.filter(h => h.status === 'Draft').length;
  const totalHblsCount = hbls.filter(h => h.status !== 'Draft' && h.status !== 'Cancelled').length;
  const originalsReleasedCount = hbls.filter(h => h.status === 'Original Released' || h.status === 'Telex Released').length;
  const totalFreightUSD = hbls.reduce((sum, h) => sum + (h.totalFreightUSD || 0), 0);
  const surrenderedCount = hbls.filter(h => h.status === 'Surrendered' || h.status === 'Telex Released').length;

  const toggleHblSelection = (id: string) => {
    setSelectedHblIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const toggleSelectAllHbls = () => {
    if (selectedHblIds.length === filteredHbls.length && filteredHbls.length > 0) {
      setSelectedHblIds([]);
    } else {
      setSelectedHblIds(filteredHbls.map(h => h.id));
    }
  };

  const handleBulkDownloadHblPdf = () => {
    const selectedList = filteredHbls.filter(h => selectedHblIds.includes(h.id));
    if (selectedList.length === 0) return;

    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    selectedList.forEach((h, idx) => {
      if (idx > 0) doc.addPage();
      doc.setFontSize(14);
      doc.setFont('helvetica', 'bold');
      doc.text(firmDetails?.tradeName || firmDetails?.legalName || '', 15, 18);
      doc.setFontSize(10);
      doc.setFont('helvetica', 'normal');
      doc.text('COMBINED TRANSPORT HOUSE BILL OF LADING (SUMMARY SHEET)', 15, 25);
      doc.line(15, 28, 195, 28);

      let y = 36;
      const lines = [
        `HBL Number: ${h.hblNumber}`,
        `Parent MBL: ${h.mblNumber || '—'}   |   Status: ${h.status}`,
        `Shipper: ${h.shipperName}`,
        `Consignee: ${(h.consigneeText || '').replace(/\n/g, ', ')}`,
        `Vessel / Voyage: ${h.oceanVessel} / ${h.voyageNo}`,
        `Route: ${h.portOfLoading} -> ${h.portOfDischarge} (Delivery: ${h.placeOfDelivery})`,
        `Packages: ${cleanPackagesText(h.packageCountAndType)}   |   Gross Wt: ${h.grossWeightKg} KG   |   Volume: ${h.measurementCbm} CBM`,
        `Containers & Seals: ${(h.containerAndSeals || '').replace(/\n/g, '; ')}`,
        `Freight Term: ${h.freightTerm} (${formatUSD(h.totalFreightUSD || 0)})`,
      ];
      lines.forEach(line => {
        const wrapped = doc.splitTextToSize(line, 180);
        doc.text(wrapped, 15, y);
        y += wrapped.length * 6.5;
      });
    });

    doc.save(`Bulk_HBL_Print_${selectedList.length}_Bills_${getSystemDateISO()}.pdf`);
    showToast('success', 'Bulk HBL PDF Downloaded', `Compiled ${selectedList.length} selected House Bills of Lading into A4 PDF.`);
  };

  const handleStatusChange = (hblId: string, newStatus: HBL['status'], creditOverrideReason?: string) => {
    const target = hbls.find(h => h.id === hblId);
    const problem = creditOverrideReason ? '' : creditProblemOf(target);
    if (problem) { setCreditAsk({ hblId, next: newStatus, problem }); return; }
    if (!updateHBL(hblId, { status: newStatus }, creditOverrideReason ? { creditOverrideReason } : undefined)) return;
    showToast('success', 'HBL Status Updated', `Bill of Lading status changed to ${newStatus}.`);
  };
  const creditDialog = (
    <OverrideReasonDialog
      open={Boolean(creditAsk)}
      title="Credit hold"
      issues={creditAsk ? [`${creditAsk.problem}.`, `Moving the HBL to ${creditAsk.next} hands the cargo over.`] : []}
      actionLabel={creditAsk ? `Release hold and mark ${creditAsk.next}` : 'Release'}
      allowed={can(currentUser, 'credit.release')}
      deniedText={cannotReason(currentUser, 'credit.release') || 'Ask Finance or a Super Admin to release the credit hold.'}
      reasonLabel="Reason to release the credit hold (saved in the Audit Log)"
      onConfirm={reason => { const a = creditAsk; setCreditAsk(null); if (a) handleStatusChange(a.hblId, a.next, reason); }}
      onCancel={() => setCreditAsk(null)}
    />
  );

  const exportHblManifestCsv = () => {
    const headers = 'HBL Number,Parent MBL,Status,Shipper,Consignee,Vessel,Voyage,POL,POD,Place Of Delivery,Containers & Seals,Packages,Gross Weight (KG),Volume (CBM),Freight Term,Total Freight (USD)\n';
    const rows = filteredHbls.map(h => 
      `"${h.hblNumber}","${h.mblNumber || ''}","${h.status}","${h.shipperName.replace(/"/g, '""')}","${(h.consigneeText || '').replace(/"/g, '""').replace(/\n/g, ' ')}","${h.oceanVessel}","${h.voyageNo}","${h.portOfLoading}","${h.portOfDischarge}","${h.placeOfDelivery}","${h.containerAndSeals.replace(/\n/g, ' ')}","${cleanPackagesText(h.packageCountAndType)}","${h.grossWeightKg}","${h.measurementCbm}","${h.freightTerm}","${h.totalFreightUSD}"`
    ).join('\n');
    const blob = new Blob([headers + rows], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `HBL_Manifest_${getSystemDateISO()}.csv`;
    a.click();
    showToast('success', 'Manifest Exported', 'HBL Cargo Manifest CSV saved to your computer.');
  };

  if (viewParam && !viewParam.startsWith('filter:')) {
    if (!detailHbl) {
      return (
        <div className="p-8 text-center text-xs bg-[#0F1D33] border border-[#26395A] rounded-xl">
          <p className="text-rose-400 font-semibold">House Bill of Lading not found: {viewParam}</p>
          <button
            onClick={() => setViewParam(undefined)}
            className="mt-3 px-4 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] border border-[#26395A] font-semibold"
          >
            Back to HBL Register
          </button>
        </div>
      );
    }

    // R3: only what was entered. No default type, seal or computed VGM; boxes come from the HBL's own list,
    // else from the container numbers written on the HBL.
    const detailContainers: any[] = detailHbl.containers && detailHbl.containers.length > 0
      ? detailHbl.containers
      : (detailHbl.containerAndSeals || '').split('\n').map(l => l.trim()).filter(Boolean).map(line => {
          const no = (line.match(/[A-Z]{4}\d{7}/) || [''])[0];
          const seal = (line.match(/Seal:\s*([A-Za-z0-9-]+)/i) || ['', ''])[1];
          return no ? { containerNumber: no, containerType: '', sealNumber: seal } : null;
        }).filter(Boolean);

    return (
      <div className="space-y-4 text-xs">
        {issueDialog}
        {creditDialog}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
          <div>
            <button
              onClick={() => setViewParam(undefined)}
              className="flex items-center gap-1.5 text-xs text-[#A8A299] hover:text-[#F4EFE6] transition-colors mb-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to HBL Register
            </button>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl sm:text-2xl font-bold font-mono tracking-tight text-[#E88B2A]">
                {detailHbl.hblNumber}
              </h1>
              <span className={`px-2.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border ${detailHbl.status === 'Cancelled' ? 'bg-rose-950 text-rose-300 border-rose-800' : 'bg-blue-950 text-blue-300 border-blue-800'}`}>
                {detailHbl.status}
              </span>
              {revisionLabel(detailHbl, fmtRevDate) && (
                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-950 text-amber-300 border border-amber-800" data-hbl-rev>{revisionLabel(detailHbl, fmtRevDate)}</span>
              )}
              <span className="text-xs font-mono text-[#A8A299]">
                MBL: <strong className="text-[#F4EFE6]">{detailHbl.mblNumber || '—'}</strong>
              </span>
              {detailHbl.status !== 'Cancelled' && <DocDiffBadge jobIds={[detailHbl.shipmentId]} match={docMatch} title={`Document check · HBL ${detailHbl.hblNumber}`} />}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {detailHbl.shipmentId && (
              <button
                onClick={() => {
                  setViewParam(detailHbl.shipmentId);
                  setActiveView('shipments');
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-sky-300 border border-[#26395A] font-semibold"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open Shipment ({detailHbl.shipmentId})
              </button>
            )}
            {detailHbl.status === 'Draft' && (
              <button
                onClick={() => issueHblFinal(detailHbl)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-950/70 hover:bg-blue-900 text-blue-200 border border-blue-700 font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
                disabled={!perm.can('hbl.issueFinal') || !mtoGate.ok}
                title={!mtoGate.ok ? mtoGate.reason : (perm.why('hbl.issueFinal') || 'Remove the DRAFT mark and print the company seal')}
              >
                <BadgeCheck className="w-3.5 h-3.5" />
                Issue HBL (final)
              </button>
            )}
            {detailHbl.status === 'Issued' && (
              <button
                onClick={() => handleStatusChange(detailHbl.id, 'Original Released')}
                className="px-3 py-1.5 rounded-lg bg-emerald-950/70 hover:bg-emerald-900 text-emerald-300 border border-emerald-800 font-semibold"
              >
                Mark Original Released
              </button>
            )}
            {detailHbl.status === 'Original Released' && (
              <button
                onClick={() => handleStatusChange(detailHbl.id, 'Telex Released')}
                className="px-3 py-1.5 rounded-lg bg-purple-950/70 hover:bg-purple-900 text-purple-300 border border-purple-800 font-semibold"
              >
                Issue Telex Release
              </button>
            )}
            {detailHbl.status !== 'Draft' && detailHbl.status !== 'Cancelled' && (() => {
              const rule = hblAmendRule(detailHbl, currentUser?.role);
              const why = perm.why('hbl.amend') || rule.blockReason;
              return (
                <button
                  type="button"
                  data-hbl-amend
                  disabled={Boolean(why)}
                  title={why || (rule.needsSuperAdminOverride ? 'Amend after release: Super Admin, reason required' : 'Amend this issued HBL (reason required)')}
                  onClick={() => {
                    const stored = storedHbls.find(h => h.id === detailHbl.id) || detailHbl;
                    setAmendDraft(null);
                    setAmendForm({ id: stored.id, reason: '', values: Object.fromEntries(HBL_AMEND_FIELDS.map(f => [f.key, String((stored as any)[f.key] ?? '')])) });
                  }}
                  className="px-3 py-1.5 rounded-lg bg-amber-950/70 hover:bg-amber-900 text-amber-300 border border-amber-800 font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Amend HBL
                </button>
              );
            })()}
            {detailHbl.status !== 'Cancelled' && (() => {
              const blockers = hblCancelBlockers(detailHbl, { deliveryOrders: deliveryOrders as any[], invoices: invoices as any[] });
              const why = perm.why('hbl.cancel') || blockers.join(' ');
              return (
                <button
                  type="button"
                  data-hbl-cancel
                  disabled={Boolean(why)}
                  title={why || 'Cancel this HBL (reason required). The record is kept with a CANCELLED mark.'}
                  onClick={() => setCancelForm({ id: detailHbl.id, reason: '' })}
                  className="px-3 py-1.5 rounded-lg bg-rose-950/70 hover:bg-rose-900 text-rose-300 border border-rose-800 font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Cancel HBL
                </button>
              );
            })()}
            <button
              onClick={() => setSelectedHblForWa(detailHbl)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-950/80 hover:bg-emerald-900 text-emerald-300 border border-emerald-800/60 font-semibold"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              WhatsApp
            </button>
            <button
              onClick={() => openHblPrint(detailHbl)}
              disabled={openingId === detailHbl.id}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] disabled:opacity-70 text-[#0A1628] font-bold shadow-md"
            >
              {openingId === detailHbl.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              View &amp; Download HBL PDF
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#E88B2A] block">Shipper / Exporter</span>
            <p className="font-bold text-sm text-[#F4EFE6]">{detailHbl.shipperName}</p>
            <p className="text-[#A8A299] whitespace-pre-line">{detailHbl.shipperAddress}</p>
            <div className="pt-2 border-t border-[#1C2D4A]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#A8A299] block">Place of Receipt</span>
              <p className="text-[#F4EFE6] font-semibold">{detailHbl.placeOfReceipt}</p>
            </div>
          </div>

          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#E88B2A] block">Consignee &amp; Notify Party</span>
            <p className="font-semibold text-[#F4EFE6] whitespace-pre-line">{detailHbl.consigneeText}</p>
            <div className="pt-2 border-t border-[#1C2D4A]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#A8A299] block">Notify Party</span>
              <p className="text-[#A8A299] whitespace-pre-line">{detailHbl.notifyPartyText}</p>
            </div>
          </div>

          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2 font-mono">
            <span className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#E88B2A] block">Vessel, Voyage &amp; Routing</span>
            <div className="flex justify-between"><span className="text-[#A8A299] font-sans">Vessel / Voy:</span><span className="text-[#F4EFE6] font-bold">{detailHbl.oceanVessel} / {detailHbl.voyageNo}</span></div>
            <div className="flex justify-between"><span className="text-[#A8A299] font-sans">POL:</span><span className="text-emerald-400 font-bold">{getPortDisplayName(detailHbl.portOfLoading, detailHbl.polCode)}</span></div>
            <div className="flex justify-between"><span className="text-[#A8A299] font-sans">POD:</span><span className="text-sky-400 font-bold">{getPortDisplayName(detailHbl.portOfDischarge, detailHbl.podCode)}</span></div>
            <div className="flex justify-between"><span className="text-[#A8A299] font-sans">Place of Delivery:</span><span className="text-[#F4EFE6]">{sanitizePortText(detailHbl.fpodName || detailHbl.placeOfDelivery) || getPortDisplayName(detailHbl.portOfDischarge, detailHbl.podCode)}</span></div>
            <div className="flex justify-between"><span className="text-[#A8A299] font-sans">Originals / Issue:</span><span className="text-[#F4EFE6]">{detailHbl.numberOfOriginals || 3} Orig • {formatDateStandard(detailHbl.dateOfIssue)}</span></div>
          </div>
        </div>

        {detailHbl.shipmentId && (
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4">
            <CargoParticularsEditor shipmentId={detailHbl.shipmentId} focusUses={viewAnchor === 'uses-of-product'} />
          </div>
        )}

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#1C2D4A]">
            <span className="font-bold text-sm text-[#F4EFE6]">Container Breakdown ({detailContainers.length})</span>
            <div className="flex flex-wrap items-center gap-4 font-mono text-xs">
              <span>Packages: <strong className="text-[#F4EFE6]">{cleanPackagesText(detailHbl.packageCountAndType)}</strong></span>
              <span>Cargo gross: <strong className="text-[#F4EFE6]">{detailHbl.grossWeightKg.toLocaleString()} KG</strong></span>
              <span>Volume: <strong className="text-[#E88B2A]">{detailHbl.measurementCbm} CBM</strong></span>
              <span>Freight ({detailHbl.freightTerm}): <strong className="text-emerald-400">{formatUSD(detailHbl.totalFreightUSD)}</strong></span>
            </div>
          </div>

          <div className="border border-[#26395A] rounded-lg overflow-x-auto">
            <table className="w-full text-left min-w-[650px]">
              <thead className="bg-[#16263F] text-[#A8A299] border-b border-[#26395A]">
                <tr>
                  <th className="p-2.5">Container No</th>
                  <th className="p-2.5">Type</th>
                  <th className="p-2.5">Seal No</th>
                  <th className="p-2.5">Cargo gross (kg)</th>
                  <th className="p-2.5">VGM (KG)</th>
                  <th className="p-2.5 text-right">Volume (CBM)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C2D4A] font-mono">
                {detailContainers.map((c: any, idx: number) => (
                  <tr key={idx} className="hover:bg-[#16263F]/40">
                    <td className="p-2.5 font-bold text-[#E88B2A]">{c.containerNumber}</td>
                    <td className="p-2.5 text-[#F4EFE6] font-sans">{c.containerType || '—'}</td>
                    <td className="p-2.5 text-[#A8A299]">{c.sealNumber || '—'}</td>
                    <td className="p-2.5 text-[#F4EFE6]">{Number(c.grossWeightKg) > 0 ? Number(c.grossWeightKg).toLocaleString('en-IN') : '—'}</td>
                    <td className="p-2.5 text-emerald-400">{(() => { const v = vgmKgForContainer(vgmDeclarations, c.containerNumber, detailHbl.shipmentId); return v ? v.toLocaleString('en-IN') : '—'; })()}</td>
                    <td className="p-2.5 text-right text-sky-400">{Number(c.volumeCbm) > 0 ? Number(c.volumeCbm).toFixed(1) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="p-3 rounded-lg bg-[#16263F] border border-[#26395A] space-y-1">
            <span className="text-[10px] font-bold uppercase text-[#A8A299] block">Cargo Particulars &amp; Terms</span>
            <p className="text-[#F4EFE6] whitespace-pre-line">{detailHbl.cargoDescription}</p>
            {detailHbl.freeDaysText && (
              <p className="font-mono text-emerald-400 pt-1">Free Time: {detailHbl.freeDaysText}</p>
            )}
          </div>
        </div>

        {/* D2: SCMTR / CSN pack fields, checks and the ETA-72h deadline */}
        <CsnPanel
          hbl={detailHbl}
          job={shipments.find(s => s.id === detailHbl.shipmentId)}
          mbl={mbls.find(m => (m.mblNumber || '').toUpperCase() === (detailHbl.mblNumber || '').toUpperCase())}
          currentUser={currentUser}
          onPrint={() => setActivePrintDoc({ type: 'CSN', data: { hbls: [detailHbl], voyage: [detailHbl.oceanVessel, detailHbl.voyageNo].filter(Boolean).join(' '), isImport: shipments.find(s => s.id === detailHbl.shipmentId)?.jobType === 'Import' } })}
          onSave={csn => {
            updateHBL(detailHbl.id, { csn });
            addAuditLog('Updated CSN fields', 'HBL', detailHbl.hblNumber, `${currentUser.name} updated the SCMTR / CSN fields on ${detailHbl.hblNumber}.`);
          }}
        />

        {detailHbl.status === 'Cancelled' && (
          <div className="p-3 rounded-xl border-2 border-rose-700 bg-rose-950/40 text-rose-200 font-bold" data-hbl-cancelled>
            CANCELLED{detailHbl.cancelReason ? `: ${detailHbl.cancelReason}` : ''}{detailHbl.cancelledAt ? ` · ${formatDateStandard(detailHbl.cancelledAt)}` : ''}{detailHbl.cancelledBy ? ` · ${detailHbl.cancelledBy}` : ''}
          </div>
        )}

        {/* Fix 9 C14: revision history (old -> new for every amendment) */}
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2" data-hbl-history>
          <span className="font-bold text-sm text-[#F4EFE6] block pb-2 border-b border-[#1C2D4A]">Revision history</span>
          {(detailHbl.revisions || []).length === 0 ? (
            <p className="text-[#A8A299]">Rev 1 (as issued). Not amended.</p>
          ) : (
            <ul className="space-y-2">
              {[...(detailHbl.revisions || [])].reverse().map(r => (
                <li key={r.rev} className="p-2 rounded-lg bg-[#16263F] border border-[#26395A]" data-hbl-revision={r.rev}>
                  <div className="flex flex-wrap justify-between gap-2">
                    <span className="font-bold text-amber-300">Rev {r.rev}{r.afterRelease ? ' (after release, Super Admin)' : ''}</span>
                    <span className="text-[#A8A299] font-mono">{formatDateStandard(r.at)} · {r.by}</span>
                  </div>
                  <p className="text-[#F4EFE6]">Reason: {r.reason}</p>
                  <ul className="font-mono text-[11px] text-[#A8A299]">
                    {r.changes.map((c, i) => <li key={i}>{c.field}: <span className="text-rose-300">{c.from}</span> → <span className="text-emerald-300">{c.to}</span></li>)}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </div>

        {amendForm && amendForm.id === detailHbl.id && (() => {
          const rule = hblAmendRule(detailHbl, currentUser?.role);
          return (
            <Modal isOpen={true} onClose={() => { setAmendForm(null); setAmendDraft(null); }} title={`Amend HBL ${detailHbl.hblNumber}`} subtitle="Change the B/L text. A reason is required; the change is saved as a new revision." maxWidth="4xl">
              <div className="space-y-3 text-xs" data-hbl-amend-form>
                {rule.needsSuperAdminOverride && (
                  <p className="p-2 rounded-lg bg-rose-950/40 border border-rose-700 text-rose-200">The original is {detailHbl.status.toLowerCase()}. You are amending it as Super Admin; your reason is written to the audit log.</p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[55vh] overflow-y-auto pr-1">
                  {HBL_AMEND_FIELDS.map(f => (
                    <label key={String(f.key)} className={`block ${f.multiline ? 'sm:col-span-2' : ''}`}>
                      <span className="text-[#A8A299] font-semibold block mb-0.5">{f.label}</span>
                      {f.key === 'freightTerm' ? (
                        <select data-amend-field={String(f.key)} value={amendForm.values[f.key as string]} onChange={e => setAmendForm({ ...amendForm, values: { ...amendForm.values, [f.key]: e.target.value } })} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-1.5 text-[#F4EFE6]">
                          <option value="Prepaid">Prepaid</option>
                          <option value="Collect">Collect</option>
                        </select>
                      ) : f.multiline ? (
                        <textarea data-amend-field={String(f.key)} rows={3} value={amendForm.values[f.key as string]} onChange={e => setAmendForm({ ...amendForm, values: { ...amendForm.values, [f.key]: e.target.value } })} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-1.5 text-[#F4EFE6] font-mono" />
                      ) : (
                        <input data-amend-field={String(f.key)} type={f.numeric ? 'number' : 'text'} value={amendForm.values[f.key as string]} onChange={e => setAmendForm({ ...amendForm, values: { ...amendForm.values, [f.key]: e.target.value } })} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-1.5 text-[#F4EFE6]" />
                      )}
                    </label>
                  ))}
                </div>
                {amendDraft?.hblId === amendForm.id && (() => {
                  const stored = storedHbls.find(h => h.id === amendForm.id);
                  const changes = stored ? hblChanges(stored, amendDraft.patch as any) : [];
                  return changes.length === 0 ? null : (
                    <div className="p-2 rounded-lg bg-emerald-950/40 border border-emerald-800 text-emerald-200" data-amend-from-check>
                      <p className="font-semibold">Filled in from the Document check:</p>
                      {changes.map(c => <p key={c.field} className="break-words">{c.field}: {c.from} → <strong>{c.to}</strong></p>)}
                    </div>
                  );
                })()}
                <label className="block">
                  <span className="text-[#A8A299] font-semibold block mb-0.5">Reason for amendment (required)</span>
                  <input data-amend-reason value={amendForm.reason} onChange={e => setAmendForm({ ...amendForm, reason: e.target.value })} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-1.5 text-[#F4EFE6]" placeholder="e.g. consignee name corrected as per L/C" />
                </label>
                <div className="flex justify-end gap-2 pt-2 border-t border-[#1C2D4A]">
                  <button type="button" onClick={() => { setAmendForm(null); setAmendDraft(null); }} className="px-3 py-1.5 rounded bg-[#16263F] text-[#A8A299]">Cancel</button>
                  <button
                    type="button"
                    data-amend-save
                    disabled={!amendForm.reason.trim()}
                    onClick={() => {
                      const stored = storedHbls.find(h => h.id === amendForm.id);
                      if (!stored) return;
                      const updates: Record<string, any> = {};
                      for (const f of HBL_AMEND_FIELDS) {
                        const raw = amendForm.values[f.key as string];
                        const val = f.numeric ? (raw === '' ? 0 : Number(raw)) : raw;
                        if (String((stored as any)[f.key] ?? '') !== String(raw)) updates[f.key as string] = val;
                      }
                      if (amendHBL(amendForm.id, withAmendPatch(updates, amendDraft?.hblId === amendForm.id ? amendDraft : null, amendForm.values) as any, amendForm.reason)) { setAmendForm(null); setAmendDraft(null); }
                    }}
                    className="px-4 py-1.5 rounded font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 disabled:opacity-40"
                  >
                    Save as Rev {(detailHbl.revisions || []).length + 2}
                  </button>
                </div>
              </div>
            </Modal>
          );
        })()}

        {cancelForm && cancelForm.id === detailHbl.id && (
          <Modal isOpen={true} onClose={() => setCancelForm(null)} title={`Cancel HBL ${detailHbl.hblNumber}`} subtitle="The record is kept with a CANCELLED mark and leaves open counts, MBL reconciliation and the EGM line pickers." maxWidth="md">
            <div className="space-y-3 text-xs" data-hbl-cancel-form>
              <label className="block">
                <span className="text-[#A8A299] font-semibold block mb-0.5">Reason (required)</span>
                <input data-cancel-reason value={cancelForm.reason} onChange={e => setCancelForm({ ...cancelForm, reason: e.target.value })} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-1.5 text-[#F4EFE6]" />
              </label>
              <div className="flex justify-end gap-2 pt-2 border-t border-[#1C2D4A]">
                <button type="button" onClick={() => setCancelForm(null)} className="px-3 py-1.5 rounded bg-[#16263F] text-[#A8A299]">Keep HBL</button>
                <button type="button" data-cancel-confirm disabled={!cancelForm.reason.trim()} onClick={() => { if (cancelHBL(cancelForm.id, cancelForm.reason)) setCancelForm(null); }} className="px-4 py-1.5 rounded font-bold bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-40">Cancel HBL</button>
              </div>
            </div>
          </Modal>
        )}

        {selectedHblForWa && (
          <WhatsAppPreviewModal
            isOpen={!!selectedHblForWa}
            onClose={() => setSelectedHblForWa(null)}
            recipientName={selectedHblForWa.shipperName}
            phoneNumber={partyWhatsAppNumber(parties, selectedHblForWa.shipperName)}
            shipmentId={selectedHblForWa.shipmentId}
            docTitle={`House B/L ${selectedHblForWa.hblNumber}`}
            defaultMessage={`Dear ${selectedHblForWa.shipperName},\n\nYour House Bill of Lading *${selectedHblForWa.hblNumber}* has been issued by ${firmDetails?.legalName || firmDetails?.tradeName || ''}.\n\n🚢 *Vessel:* ${selectedHblForWa.oceanVessel} (${selectedHblForWa.voyageNo})\n📍 *Route:* ${getPortDisplayName(selectedHblForWa.portOfLoading, selectedHblForWa.polCode)} ➔ ${getPortDisplayName(selectedHblForWa.portOfDischarge, selectedHblForWa.podCode)}${selectedHblForWa.fpodName ? ` ➔ ${sanitizePortText(selectedHblForWa.fpodName)}` : ''}\n📦 *Containers & Seals:* ${selectedHblForWa.containerAndSeals}\n📄 *Status:* ${selectedHblForWa.status}\n\nWarm regards,\n*${firmDetails?.legalName || firmDetails?.tradeName || ''}*`}
          />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4 text-xs">
      {issueDialog}
      {creditDialog}
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-[#F4EFE6] flex items-center gap-2">
              <FileText className="w-6 h-6 text-[#E88B2A]" />
              House Bill of Lading (HBL) Register
            </h1>
            {/* Round 11c fix 2 (Part 1.14): the badge shows only when a real MTO licence number is saved in Settings. */}
            {(firmDetails as any)?.mtoLicenceNumber && (
              <span className="px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-400 font-mono text-[10px] font-bold border border-emerald-800 hidden sm:inline-block">
                MTO · {(firmDetails as any).mtoLicenceNumber}
              </span>
            )}
          </div>
          <p className="text-xs text-[#A8A299] mt-0.5">
            {filteredHbls.length} Active Bills of Lading{firmDetails?.legalName ? ` • Carrier: ${firmDetails.legalName}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={exportHblManifestCsv}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] border border-[#26395A] transition-colors"
            title="Export full HBL manifest data to CSV/Excel"
          >
            <Download className="w-3.5 h-3.5 text-[#E88B2A]" />
            Export Manifest (CSV)
          </button>

          <button
            onClick={onOpenNewHbl}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] transition-all shadow-md shadow-[#E88B2A]/20"
          >
            <Plus className="w-4 h-4 stroke-[3]" />
            + Issue New HBL
          </button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold text-[#A8A299] uppercase tracking-wider block">Total Bills Issued</span>
            <span className="text-xl font-bold font-mono text-[#F4EFE6]">{totalHblsCount} Documents</span>
            <span className="text-[10px] text-amber-300 block mt-0.5" data-hbl-drafts-count>{draftHblsCount} draft{draftHblsCount === 1 ? '' : 's'} (not issued)</span>
          </div>
          <FileText className="w-5 h-5 text-[#E88B2A]" />
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold text-[#A8A299] uppercase tracking-wider block">3-Originals Released</span>
            <span className="text-xl font-bold font-mono text-emerald-400">{originalsReleasedCount} Dispatched</span>
          </div>
          <CheckCircle2 className="w-5 h-5 text-emerald-400" />
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold text-[#A8A299] uppercase tracking-wider block">Ocean Freight Handled</span>
            <span className="text-xl font-bold font-mono text-sky-400">{formatUSD(totalFreightUSD)}</span>
          </div>
          <DollarSign className="w-5 h-5 text-sky-400" />
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold text-[#A8A299] uppercase tracking-wider block">Surrendered / Telex</span>
            <span className="text-xl font-bold font-mono text-purple-400">{surrenderedCount} Released</span>
          </div>
          <ShieldCheck className="w-5 h-5 text-purple-400" />
        </div>
      </div>

      {/* Controls */}
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs shadow-sm">
        <div className="relative flex-1 w-full sm:max-w-md">
          <Search className="w-4 h-4 text-[#A8A299] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            placeholder="Search B/L Number, shipper, consignee, vessel, destination, MBL..."
            className="w-full bg-[#16263F] border border-[#26395A] rounded-lg pl-9 pr-3 py-1.5 text-xs text-[#F4EFE6] placeholder-[#6E6A64] focus:outline-none focus:border-[#E88B2A]"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto flex-wrap">
          <button
            type="button"
            onClick={toggleSelectAllHbls}
            className="px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] text-xs font-semibold text-[#F4EFE6]"
          >
            {selectedHblIds.length === filteredHbls.length && filteredHbls.length > 0 ? 'Unselect All' : `Select All (${filteredHbls.length})`}
          </button>

          {selectedHblIds.length > 0 && (
            <button
              type="button"
              onClick={handleBulkDownloadHblPdf}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] text-xs font-bold shadow-sm"
            >
              <Download className="w-3.5 h-3.5" />
              Bulk Print / Download ({selectedHblIds.length})
            </button>
          )}

          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            className="bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-1.5 text-xs text-[#F4EFE6] font-semibold"
          >
            <option value="all">All HBL Statuses</option>
            <option value="issued">Issued</option>
            <option value="original released">Original Released</option>
            <option value="draft">Draft</option>
            <option value="surrendered">Surrendered</option>
            <option value="telex released">Telex Released</option>
          </select>
        </div>
      </div>

      {/* Stacked Full-Width HBL Rows (No Horizontal Scroll) */}
      <div className="space-y-3">
        {filteredHbls.length === 0 ? (
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-8 text-center text-[#A8A299]">
            No House Bills of Lading match your current search or filter.
          </div>
        ) : (
          filteredHbls.map((hbl, idx) => {
            const cntrCount = hbl.containers?.length || 1;
            const isExpanded = expandedHblId === hbl.id;
            return (
              <div
                key={`${hbl.id || hbl.hblNumber}-${idx}`}
                onClick={() => setViewParam(hbl.id || hbl.hblNumber)}
                className="bg-[#0F1D33] border border-[#26395A] hover:border-[#E88B2A]/60 rounded-xl p-4 shadow-sm transition-colors cursor-pointer"
              >
                {/* Row Top Strip: HBL ID + Status + Shipper + Uniform Right-Aligned Action Bar */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1 min-w-0">
                    {/* Col A: HBL Number & Parent MBL & Status */}
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="checkbox"
                          checked={selectedHblIds.includes(hbl.id)}
                          onClick={e => e.stopPropagation()}
                          onChange={() => toggleHblSelection(hbl.id)}
                          title="Select HBL for bulk print/download"
                          className="rounded bg-[#16263F] border-[#26395A] text-[#E88B2A] focus:ring-[#E88B2A] cursor-pointer"
                        />
                        <span className="font-mono font-bold text-sm text-[#E88B2A] break-all">
                          {hbl.hblNumber}
                        </span>
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border shrink-0 ${
                            hbl.status === 'Issued'
                              ? 'bg-blue-950 text-blue-300 border-blue-800'
                              : hbl.status === 'Original Released'
                              ? 'bg-emerald-950 text-emerald-300 border-emerald-800'
                              : hbl.status === 'Surrendered' || hbl.status === 'Telex Released'
                              ? 'bg-purple-950 text-purple-300 border-purple-800'
                              : hbl.status === 'Cancelled'
                              ? 'bg-rose-950 text-rose-300 border-rose-800'
                              : 'bg-zinc-800 text-zinc-400 border-zinc-700'
                          }`}
                        >
                          {hbl.status}
                        </span>
                        {hbl.status !== 'Cancelled' && <DocDiffBadge jobIds={[hbl.shipmentId]} match={docMatch} title={`Document check · HBL ${hbl.hblNumber}`} />}
                      </div>
                      <span className="block text-[11px] font-mono text-[#A8A299]">
                        Parent MBL: <strong className="text-[#F4EFE6]">{hbl.mblNumber || '—'}</strong>
                      </span>
                      {(() => {
                        // Fix 11 D8: an issued HBL that no longer matches its job (vessel / voyage / ports / boxes)
                        const amend = hblAmendmentNeeded(hbl as any, shipments.find(j => j.id === hbl.shipmentId) as any);
                        return amend ? <span data-hbl-amend-needed className="block mt-1 text-[11px] font-semibold text-amber-300">{amend}</span> : null;
                      })()}
                    </div>

                    {/* Col B: Shipper / Exporter */}
                    <div className="min-w-0">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#A8A299] block">
                        Shipper / Exporter
                      </span>
                      <span className="font-semibold text-xs text-[#F4EFE6] break-words block mt-0.5">
                        {hbl.shipperName}
                      </span>
                      <span className="text-[11px] text-[#A8A299] break-words block">
                        Receipt: {hbl.placeOfReceipt}
                      </span>
                    </div>
                  </div>

                  {/* Col C: Aligned Action Buttons */}
                  <div
                    onClick={e => e.stopPropagation()}
                    className="flex flex-wrap items-center justify-start lg:justify-end gap-2 shrink-0"
                  >
                    {hbl.status === 'Draft' && (
                      <button
                        onClick={() => issueHblFinal(hbl)}
                        className="h-8 px-2.5 text-[11px] font-semibold rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-blue-300 border border-[#26395A] whitespace-nowrap shrink-0 transition-colors"
                        title="Remove the DRAFT mark and print the company seal"
                      >
                        Issue final
                      </button>
                    )}
                    {hbl.status === 'Issued' && (
                      <button
                        onClick={() => handleStatusChange(hbl.id, 'Original Released')}
                        className="h-8 px-2.5 text-[11px] font-semibold rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-emerald-400 border border-[#26395A] whitespace-nowrap shrink-0 transition-colors"
                      >
                        Release
                      </button>
                    )}

                    {hbl.status === 'Original Released' && (
                      <button
                        onClick={() => handleStatusChange(hbl.id, 'Telex Released')}
                        className="h-8 px-2.5 text-[11px] font-semibold rounded-lg bg-[#16263F] hover:bg-[#1D3251] text-purple-400 border border-[#26395A] whitespace-nowrap shrink-0 transition-colors"
                      >
                        Telex
                      </button>
                    )}

                    <button
                      onClick={() => setViewParam(hbl.id || hbl.hblNumber)}
                      className="h-8 w-8 flex items-center justify-center rounded-lg bg-[#16263F] hover:bg-[#1E3558] text-[#A8A299] hover:text-[#F4EFE6] border border-[#26395A] transition-colors shrink-0"
                      title="Open House B/L Detail View"
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>

                    <button
                      onClick={() => setSelectedHblForWa(hbl)}
                      className="h-8 flex items-center justify-center gap-1.5 min-w-[104px] px-2.5 text-xs font-semibold rounded-lg bg-emerald-950/80 hover:bg-emerald-900 text-emerald-300 border border-emerald-800/60 transition-colors whitespace-nowrap shrink-0"
                      title="Preview & Send WhatsApp notification with HBL PDF"
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span>WhatsApp</span>
                    </button>

                    <button
                      onClick={() => openHblPrint(hbl)}
                      disabled={openingId === hbl.id}
                      className="h-8 flex items-center justify-center gap-1.5 min-w-[168px] px-3 text-xs font-bold rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] disabled:opacity-70 text-[#0A1628] transition-colors shadow-sm whitespace-nowrap shrink-0"
                      title="View and Download official House Bill of Lading PDF"
                    >
                      {openingId === hbl.id ? <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" /> : <Download className="w-3.5 h-3.5 shrink-0" />}
                      <span>View & Download HBL</span>
                    </button>
                  </div>
                </div>

                {/* Row Stacked Details Grid (Fits Inside Page Width) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3">
                  {/* Card Block 1: Containers (B-1) */}
                  <div className="bg-[#16263F]/65 border border-[#1C2D4A] rounded-lg p-2.5 flex flex-col justify-between gap-1.5 min-w-0">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#A8A299]">
                      Containers (B-1)
                    </span>
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          setExpandedHblId(isExpanded ? null : hbl.id);
                        }}
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#0F1D33] hover:bg-[#1D3251] border border-[#26395A] text-[11px] font-bold text-[#E88B2A] transition-colors"
                        title="Expand container breakdown"
                      >
                        <Boxes className="w-3.5 h-3.5 shrink-0" />
                        <span>{cntrCount} {cntrCount === 1 ? 'Box' : 'Boxes'}</span>
                        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                      </button>
                      <span className="font-mono text-[11px] text-[#F4EFE6]">
                        {hbl.grossWeightKg.toLocaleString()} KG
                      </span>
                    </div>
                  </div>

                  {/* Card Block 2: Vessel & Voyage */}
                  <div className="bg-[#16263F]/65 border border-[#1C2D4A] rounded-lg p-2.5 min-w-0">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#A8A299] flex items-center gap-1">
                      <Ship className="w-3 h-3 text-sky-400 shrink-0" />
                      <span>Vessel &amp; Voyage</span>
                    </span>
                    <span className="font-semibold text-xs text-[#F4EFE6] block mt-1 break-words">
                      {hbl.oceanVessel}
                    </span>
                    <span className="text-[11px] font-mono text-[#A8A299] block">
                      Voy: {hbl.voyageNo}
                    </span>
                  </div>

                  {/* Card Block 3: Routing */}
                  <div className="bg-[#16263F]/65 border border-[#1C2D4A] rounded-lg p-2.5 min-w-0">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#A8A299] flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-[#E88B2A] shrink-0" />
                      <span>Routing (POL → POD → FPOD)</span>
                    </span>
                    <div className="text-xs font-medium mt-1 break-words">
                      <span className="text-[#F4EFE6]">{getPortDisplayName(hbl.portOfLoading, hbl.polCode)}</span>{' '}
                      <span className="text-[#E88B2A] font-mono">→</span>{' '}
                      <span className="text-sky-400 font-bold">{getPortDisplayName(hbl.portOfDischarge, hbl.podCode)}</span>
                    </div>
                    <span className="text-[11px] text-emerald-400 block break-words">
                      FPOD: {sanitizePortText(hbl.fpodName || hbl.placeOfDelivery) || getPortDisplayName(hbl.portOfDischarge, hbl.podCode)}
                    </span>
                  </div>

                  {/* Card Block 4: Freight Term, Ocean Freight & Originals */}
                  <div className="bg-[#16263F]/65 border border-[#1C2D4A] rounded-lg p-2.5 min-w-0">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#A8A299] block">
                      Freight &amp; Originals
                    </span>
                    <div className="flex flex-wrap items-center justify-between gap-2 mt-1">
                      <span className="px-2 py-0.5 rounded bg-[#0F1D33] border border-[#26395A] text-[10px] font-semibold text-zinc-200">
                        {hbl.freightTerm}
                      </span>
                      <span className="font-mono font-bold text-sm text-emerald-400">
                        {formatUSD(hbl.totalFreightUSD)}
                      </span>
                    </div>
                    <span className="text-[11px] text-[#A8A299] block mt-0.5">
                      <strong className="font-mono text-[#F4EFE6]">3 Orig</strong> / 3 Copy • {hbl.measurementCbm} CBM
                    </span>
                  </div>
                </div>

                {/* Expandable Container Manifest Panel Below Row */}
                {isExpanded && (
                  <div className="mt-3 pt-3 border-t border-[#1C2D4A] grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
                    <div className="space-y-1.5">
                      <span className="text-[10px] font-bold uppercase text-[#E88B2A] block">
                        Container Manifest ({cntrCount})
                      </span>
                      {hblContainerRows(hbl).map((c: any, cIdx: number) => (
                        <div
                          key={cIdx}
                          className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg bg-[#16263F] border border-[#26395A] font-mono"
                        >
                          <span className="text-[#F4EFE6] font-bold">
                            {c.containerNumber}{c.containerType ? ` (${c.containerType})` : ''}
                          </span>
                          <span className="text-[#A8A299]">Seal: {c.sealNumber || '—'}</span>
                          <span className="text-emerald-400">
                            VGM: {(() => { const v = vgmKgForContainer(vgmDeclarations, c.containerNumber, hbl.shipmentId); return v ? `${v.toLocaleString('en-IN')} KG` : '—'; })()}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="p-2.5 rounded-lg bg-[#16263F] border border-[#26395A] space-y-1.5">
                      <span className="text-[10px] font-bold uppercase text-sky-400 block">
                        Structured Cargo &amp; Destination Terms
                      </span>
                      <p className="text-[#F4EFE6]">
                        <strong>HS Codes:</strong> {hbl.hsCodes?.join(', ') || '—'} •{' '}
                        <strong>Free Days:</strong> {hbl.freeDaysText || '—'}
                      </p>
                      <p className="text-[#A8A299]">
                        <strong>Shipping Bills:</strong>{' '}
                        {hbl.shippingBills?.map(s => s.sbNo).join(', ') || 'On File'} •{' '}
                        <strong>Slot Operator:</strong> {hbl.slotOperatorName || 'Carrier Direct'}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* B/L Particulars Drawer Modal */}
      {viewParticularsHbl && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 animate-fade-in">
          <div className="relative w-full max-w-2xl bg-[#0F1D33] border border-[#26395A] rounded-2xl shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#1C2D4A]">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-[#E88B2A]" />
                <h3 className="text-base font-bold text-[#F4EFE6]">
                  House B/L Particulars & Carrier Manifest
                </h3>
              </div>
              <button
                onClick={() => setViewParticularsHbl(null)}
                className="p-1.5 rounded-lg text-[#A8A299] hover:text-[#F4EFE6]"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A]">
                <span className="text-[10px] text-[#A8A299] font-bold uppercase block">HBL Number</span>
                <span className="font-mono text-base font-bold text-[#E88B2A]">{viewParticularsHbl.hblNumber}</span>
              </div>
              <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A]">
                <span className="text-[10px] text-[#A8A299] font-bold uppercase block">Parent MBL</span>
                <span className="font-mono text-base font-bold text-[#F4EFE6]">{viewParticularsHbl.mblNumber || '—'}</span>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A] space-y-1">
                <span className="text-[10px] text-[#A8A299] font-bold uppercase block">Shipper Details</span>
                <p className="font-bold text-[#F4EFE6]">{viewParticularsHbl.shipperName}</p>
                <p className="text-[#A8A299] whitespace-pre-line">{viewParticularsHbl.shipperAddress}</p>
              </div>

              <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A] space-y-1">
                <span className="text-[10px] text-[#A8A299] font-bold uppercase block">Consignee</span>
                <p className="font-bold text-[#F4EFE6]">{viewParticularsHbl.consigneeText}</p>
              </div>

              <div className="p-3 bg-[#16263F] rounded-lg border border-[#26395A] space-y-1">
                <span className="text-[10px] text-[#A8A299] font-bold uppercase block">Container & Seal Particulars ({viewParticularsHbl.containers?.length || 1} Container(s))</span>
                {viewParticularsHbl.containers && viewParticularsHbl.containers.length > 0 ? (
                  <div className="space-y-1 my-1">
                    {viewParticularsHbl.containers.map((c, idx) => (
                      <div key={idx} className="flex justify-between font-mono text-[11px] bg-[#0F1D33] px-2 py-1 rounded border border-[#26395A]">
                        <span className="text-[#E88B2A] font-bold">{c.containerNumber} ({c.containerType})</span>
                        <span className="text-[#A8A299]">Seal: {c.sealNumber}</span>
                        <span className="text-emerald-400">Gross: {Number(c.grossWeightKg) > 0 ? `${Number(c.grossWeightKg).toLocaleString('en-IN')} KG` : '—'} | VGM: {(() => { const v = vgmKgForContainer(vgmDeclarations, c.containerNumber, viewParticularsHbl.shipmentId); return v ? `${v.toLocaleString('en-IN')} KG` : '—'; })()}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="font-mono text-[#E88B2A] font-bold">{viewParticularsHbl.containerAndSeals}</p>
                )}
                <p className="text-[#F4EFE6]">{cleanPackagesText(viewParticularsHbl.packageCountAndType)} • {viewParticularsHbl.cargoDescription}</p>
                <p className="font-mono text-[#A8A299]">Gross Weight: {viewParticularsHbl.grossWeightKg.toLocaleString()} KG • Volume: {viewParticularsHbl.measurementCbm} CBM</p>
                {viewParticularsHbl.freeDaysText && (
                  <p className="font-mono text-emerald-400 text-[11px] pt-1">Free Time: {viewParticularsHbl.freeDaysText}</p>
                )}
              </div>
            </div>

            <div className="pt-3 border-t border-[#1C2D4A] flex justify-end gap-2">
              <button
                onClick={() => {
                  const target = viewParticularsHbl;
                  setViewParticularsHbl(null);
                  openHblPrint(target);
                }}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs"
              >
                <Download className="w-4 h-4" />
                View & Download HBL PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* WhatsApp Preview Modal for HBL */}
      {selectedHblForWa && (
        <WhatsAppPreviewModal
          isOpen={!!selectedHblForWa}
          onClose={() => setSelectedHblForWa(null)}
          recipientName={selectedHblForWa.shipperName}
          phoneNumber={partyWhatsAppNumber(parties, selectedHblForWa.shipperName)}
          shipmentId={selectedHblForWa.shipmentId}
          docTitle={`House B/L ${selectedHblForWa.hblNumber}`}
          defaultMessage={`Dear ${selectedHblForWa.shipperName},\n\nYour House Bill of Lading *${selectedHblForWa.hblNumber}* has been issued by ${firmDetails?.legalName || firmDetails?.tradeName || ''}.\n\n🚢 *Vessel:* ${selectedHblForWa.oceanVessel} (${selectedHblForWa.voyageNo})\n📍 *Route:* ${getPortDisplayName(selectedHblForWa.portOfLoading, selectedHblForWa.polCode)} ➔ ${getPortDisplayName(selectedHblForWa.portOfDischarge, selectedHblForWa.podCode)}${selectedHblForWa.fpodName ? ` ➔ ${sanitizePortText(selectedHblForWa.fpodName)}` : ''}\n📦 *Containers & Seals:* ${selectedHblForWa.containerAndSeals}\n📄 *Status:* ${selectedHblForWa.status}\n\nWarm regards,\n*${firmDetails?.legalName || firmDetails?.tradeName || ''}*`}
        />
      )}
    </div>
  );
};
