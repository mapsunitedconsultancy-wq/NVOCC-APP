import { useOpenRecord } from '../../utils/useOpenRecord';
import React, { useState } from 'react';
import { hblBoxesText, hblJob, sailingDepartureDate, sailingHblCandidates } from '../../lib/sailingHub';
import { DateTimeField } from '../../components/common/DateTimeField';
import { validateCutoffsBeforeEtd } from '../../lib/time';
import { useApp } from '../../context/AppContext';
import { Sailing } from '../../types';
import { Modal } from '../../components/common/Modal';
import { buildTdrRows, buildSailingPackZip } from '../../utils/sailingGenerators';
import { checkVoyage, getVoyageLinkedHbls } from '../../lib/voyageReadiness';
import { PortSelect } from '../../components/common/PortSelect';
import { findPort } from '../../lib/portList';
import { isSameLegSailing, visibleSailings } from '../../lib/importWizard';
import { samePortMessage } from '../../lib/importRoute';
import { triggerFileDownload } from '../../utils/xlsxExporter';
import { addDaysFormatted, getSystemDate, getSystemDateISO, parseStandardDate, formatDateStandard } from '../../utils/systemClock';
import { moduleEditButtonProps, can } from '../../utils/rbac';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { OverrideReasonDialog } from '../../components/common/OverrideReasonDialog';
import { statusRank, STATUS_RANK } from '../../lib/jobStatusRank';
import { exportLoadGateProblems, isImportJob } from '../../lib/jobStatusMove';
import { useJobTracking } from '../../lib/useJobTracking';
import { statusSnapshot, vesselJobs, type VesselPrompt } from '../../lib/autoStatus';
import { UndoNotice, VesselPromptList, useNotYet, useVesselPrompts } from '../../components/common/StatusPrompts';
import type { StatusUndo } from '../../context/AppContext';
import { bulkJobsText, noticeDraftsForJobs, paidDosForJobs } from '../../lib/vesselBulk';
import { askYesNo } from '../../lib/questionDialog';
import { newRecordId } from '../../lib/recordIds';
import { getPrimaryBankAccount } from '../../lib/tenantPrintGate';
import { daysBetween, getToday } from '../../lib/time';
import { isImportSailing, sailingOutputs } from '../../lib/sailingKind';
import { csnDueBadge } from '../../lib/csnPack';
import { useDocMatch } from '../../lib/useDocMatch';
import { useNextSteps } from '../../lib/useNextSteps';
import { findJobSailing } from '../../lib/sailingKey';
import { DocumentCheckModal } from '../../components/common/DocDiffBadge';
import {
  Ship,
  PackageCheck,
  FileSpreadsheet,
  Anchor,
  Plus,
  Download,
  Clock,
  CheckCircle2,
  AlertTriangle,
  ArrowRight
} from 'lucide-react';

const CutoffBoard = React.lazy(() => import('./CutoffBoard'));

export const SailingHubPage: React.FC = () => {
  const {
    sailings: allSailings,
    addSailing,
    updateSailing,
    reportVesselDelay,
    hbls,
    mbls,
    shipments,
    vgmDeclarations,
    dgShipments,
    chaJobs,
    approvalRequests,
    firmDetails,
    parties,
    salesQuotations,
    deliveryOrders,
    invoices,
    igmRecords,
    arrivalNotices,
    addArrivalNotice,
    updateDeliveryOrder,
    ddTariffs,
    selectedSailingId,
    setSelectedSailingId,
    setActiveView,
    setViewParam,
    viewParam,
    addAuditLog,
    showToast,
    updateShipment,
    currentUser,
    suggestedSailings,
    addSuggestedSailing,
    undoStatusChange
  } = useApp();
  // Fix 15b F1 / F3: the status the screens show, the sailed / arrived prompts, "Not yet" and the 10-second Undo
  const { trackingOf } = useJobTracking();
  const notYet = useNotYet();
  const { vessels: statusAsks } = useVesselPrompts(notYet.map);
  const [undo, setUndo] = useState<null | { text: string; u: StatusUndo }>(null);
  const [arriveAsk, setArriveAsk] = useState<null | { sailing: Sailing; date: string }>(null);

  // H7: a sailing that loads and discharges at the same port (Mundra to Mundra) is never listed
  const sailings = React.useMemo(() => visibleSailings(allSailings), [allSailings]);
  const [showCreateModal, setShowCreateModal] = useState(false);
  // Fix 13 C2: the Cut-off board tab; a card elsewhere can open it ("tab:cutoffs", "tab:cutoffs:<vessel>", "tab:cutoffs:due24")
  const [boardFor, setBoardFor] = useState<string | null>(() => (viewParam?.startsWith('tab:cutoffs') ? viewParam.slice('tab:cutoffs'.length + 1) : null));
  React.useEffect(() => { if (viewParam?.startsWith('tab:cutoffs')) setBoardFor(viewParam.slice('tab:cutoffs'.length + 1)); }, [viewParam]);
  // Fix 13 B3: jobs on a voyage whose documents differ
  const { match: docMatch } = useDocMatch();
  // Fix 15b S1: per sailing, the jobs whose next step is late (the one sailing rule: findJobSailing)
  const { steps: nextSteps } = useNextSteps();
  const lateBySailing = React.useMemo(() => {
    const out = new Map<string, string[]>();
    if (!nextSteps) return out;
    for (const j of shipments) {
      if (!nextSteps.get(j.id)?.late) continue;
      const sl = findJobSailing(j as any, allSailings as any[]);
      if (!sl) continue;
      const a = out.get(sl.id); if (a) a.push(j.id); else out.set(sl.id, [j.id]);
    }
    return out;
  }, [nextSteps, shipments, allSailings]);
  const [docCheckFor, setDocCheckFor] = useState<{ jobIds: string[]; title: string } | null>(null);
  // Fix 11 D11: Mark as Sailed asks for the real ATD, then lists the LEO / VGM / DG problems (override with a reason)
  const [sailAsk, setSailAsk] = useState<null | { sailing: Sailing; atd: string; issues?: string[] }>(null);
  const [carrierFilter, setCarrierFilter] = useState('ALL');
  const [editingScheduleSailing, setEditingScheduleSailing] = useState<Sailing | null>(null);
  const [editDocCutoff, setEditDocCutoff] = useState('');
  const [editVgmCutoff, setEditVgmCutoff] = useState('');
  const [editCyCutoff, setEditCyCutoff] = useState('');
  const [editCustomsCutoff, setEditCustomsCutoff] = useState('');
  const [editEtd, setEditEtd] = useState('');
  const [editEta, setEditEta] = useState('');
  const [delayDaysDelta, setDelayDaysDelta] = useState(0);
  // Round 11c fix 2 (Part 1.15): the New Vessel Sailing form opens empty for every company.
  const [vesselName, setVesselName] = useState('');
  const [voyageNo, setVoyageNo] = useState('');
  // Round 11 fix 1 (B12): vessel IMO / flag are kept on the sailing so the VGM and EGM prints can show them (blank when unknown)
  const [imoNumber, setImoNumber] = useState('');
  const [vesselFlag, setVesselFlag] = useState('');
  const [slotOperatorName, setSlotOperatorName] = useState('');
  const [polCode, setPolCode] = useState('');
  const [podCode, setPodCode] = useState('');
  const [selectedHblIds, setSelectedHblIds] = useState<string[]>([]);
  // Fix 9 D16: dates typed on the new sailing (blank when not typed: nothing is made up)
  const [newEtd, setNewEtd] = useState('');
  const [newEta, setNewEta] = useState('');
  const [newDocCutoff, setNewDocCutoff] = useState('');
  const [newVgmCutoff, setNewVgmCutoff] = useState('');
  const [newCyCutoff, setNewCyCutoff] = useState('');
  const [newCustomsCutoff, setNewCustomsCutoff] = useState('');
  const [showAllHbls, setShowAllHbls] = useState(false);

  const slotOperators = parties.filter(p => (p.type === 'Slot Operator' || p.type === 'Carrier') && !p.deleted_at && !p.isSelf);
  const carrierList = Array.from(new Set(sailings.map(s => s.slotOperatorName || s.carrierName).filter(Boolean)));
  useOpenRecord(id => { // Fix 14 N1: one sailing, from the search window or Today: selected and scrolled into view
    if (!sailings.some(x => x.id === id)) return false;
    setBoardFor(null); setCarrierFilter('ALL'); setSelectedSailingId(id);
    setTimeout(() => document.querySelector(`[data-sailing-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'center' }), 150);
    return true;
  });
  const filteredSailings = carrierFilter === 'ALL'
    ? sailings
    : sailings.filter(s => (s.slotOperatorName || s.carrierName) === carrierFilter);
  const activeSailing = filteredSailings.find(s => s.id === selectedSailingId) || filteredSailings[0] || sailings[0];

  const openScheduleEditor = (s: Sailing) => {
    setEditingScheduleSailing(s);
    setEditDocCutoff(s.docCutoff);
    setEditVgmCutoff(s.vgmCutoff);
    setEditCyCutoff(s.cyCutoff);
    setEditCustomsCutoff(s.customsCutoff || '');
    setEditEtd(s.etd);
    setEditEta(s.eta);
    setDelayDaysDelta(0);
  };

  const handleSaveScheduleCutoffs = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingScheduleSailing) return;
    updateSailing(editingScheduleSailing.id, {
      docCutoff: editDocCutoff,
      vgmCutoff: editVgmCutoff,
      cyCutoff: editCyCutoff,
      ...(editCustomsCutoff !== (editingScheduleSailing.customsCutoff || '') ? { customsCutoff: editCustomsCutoff } : {}),
      etd: editEtd,
      eta: editEta,
    });
    if (delayDaysDelta > 0) {
      reportVesselDelay(editingScheduleSailing.vesselName, delayDaysDelta, editEta, editingScheduleSailing);
    } else {
      showToast('success', 'Schedule & Cutoffs Updated', `${editingScheduleSailing.vesselName} / ${editingScheduleSailing.voyageNo} cutoffs and ETA updated.`);
    }
    setEditingScheduleSailing(null);
  };

  const getLinkedHbls = (s: Sailing) =>
    getVoyageLinkedHbls(s, { hbls, mbls, shipments });

  /**
   * Fix 11 D4 / D11: the jobs on this voyage that have not sailed yet (by the status the screens show).
   * Fix 15b F1: the jobs its HBLs name AND the jobs on it by the one sailing rule (a job with no HBL yet counts too).
   */
  const voyageJobs = (s: Sailing) => vesselJobs(s, { shipments: shipments as any[], sailings: allSailings as any[] }, getLinkedHbls(s).map(h => hblJob(h, shipments)?.id || '').filter(Boolean));
  const voyageJobsToSail = (s: Sailing) => voyageJobs(s).filter(j => statusRank(trackingOf(j).status) < STATUS_RANK.sailed) as any[];
  /** Fix 15b F3: the import jobs on this voyage not yet arrived */
  const voyageJobsToArrive = (s: Sailing) => voyageJobs(s).filter(j => isImportJob(j) && statusRank(trackingOf(j).status) < STATUS_RANK.discharged) as any[];

  /** Move the voyage and its jobs to Sailed with the real ATD; each job goes through the one status rule. */
  const finishMarkSailed = (sailing: Sailing, atd: string, overrideReason?: string) => {
    const sailingBefore: Partial<Sailing> = { status: sailing.status, atd: sailing.atd };
    if (sailing.status !== 'SAILED' && sailing.status !== 'MANIFESTED') updateSailing(sailing.id, { status: 'SAILED', atd });
    else if (!String(sailing.atd || '').trim()) updateSailing(sailing.id, { atd });
    let moved = 0;
    const movedBefore: StatusUndo['jobs'] = [];
    // React batches these into one render and the workspace into one save (X7)
    for (const j of voyageJobsToSail(sailing)) {
      const before = statusSnapshot(j);
      const ok = updateShipment(j.id, { status: 'sailed', statusLabel: 'Sailed', atd }, overrideReason ? { overrideReason } : undefined);
      if (ok !== false) { moved += 1; movedBefore.push({ id: j.id, before }); }
    }
    addAuditLog('MARK_AS_SAILED', 'Sailing Hub', sailing.id,
      `${currentUser.name} marked ${sailing.vesselName} / ${sailing.voyageNo} sailed (ATD ${formatDateStandard(atd)}); ${moved} job(s) moved to Sailed${movedBefore.length ? `: ${movedBefore.map(m => m.id).join(', ')}` : ''}.${overrideReason ? ` Override reason: ${overrideReason}` : ''}`);
    showToast('success', 'Voyage marked sailed', `${sailing.vesselName} / ${sailing.voyageNo}: ATD ${formatDateStandard(atd)}, ${moved} job(s) set to Sailed.`);
    setUndo({ text: `Done: ${moved} job${moved === 1 ? '' : 's'} on ${sailing.vesselName} ${sailing.voyageNo} marked sailed.`, u: { label: `Mark all sailed: ${sailing.vesselName} ${sailing.voyageNo}`, entityId: sailing.id, jobs: movedBefore, setStatus: 'sailed', sailing: { id: sailing.id, before: sailingBefore } } });
  };

  /** Fix 15b F3: every import job on this voyage to Arrived with the real arrival date (as the job page's Mark arrived). */
  const finishMarkArrived = (sailing: Sailing, iso: string) => {
    if (iso > getSystemDateISO()) { showToast('error', 'Arrival date', 'The arrival date cannot be in the future.'); return; }
    let moved = 0;
    const movedBefore: StatusUndo['jobs'] = [];
    for (const j of voyageJobsToArrive(sailing)) {
      const before = statusSnapshot(j);
      const ok = updateShipment(j.id, { status: 'discharged', statusLabel: 'Arrived', actualArrival: iso });
      if (ok !== false) { moved += 1; movedBefore.push({ id: j.id, before }); }
    }
    addAuditLog('Marked Arrived', 'Sailing Hub', sailing.id, `${currentUser.name} marked ${sailing.vesselName} / ${sailing.voyageNo} arrived on ${formatDateStandard(iso)}; ${moved} job(s) set to Arrived${movedBefore.length ? `: ${movedBefore.map(m => m.id).join(', ')}` : ''}.`);
    showToast('success', 'Voyage marked arrived', `${sailing.vesselName} / ${sailing.voyageNo}: ${moved} job(s) set to Arrived (${formatDateStandard(iso)}).`);
    setUndo({ text: `Done: ${moved} job${moved === 1 ? '' : 's'} on ${sailing.vesselName} ${sailing.voyageNo} marked arrived.`, u: { label: `Mark all arrived: ${sailing.vesselName} ${sailing.voyageNo}`, entityId: sailing.id, jobs: movedBefore, setStatus: 'discharged' } });
  };
  const markVoyageArrived = (s: Sailing) => {
    if (voyageJobsToArrive(s).length === 0) { showToast('info', 'Nothing to mark', 'Every import job on this voyage has already arrived.'); return; }
    setArriveAsk({ sailing: s, date: '' });
  };
  // Fix 15b F1: Today's "Mark all sailed / arrived" opens the same question here
  React.useEffect(() => {
    const m = /^ask:(sailed|arrived):(.+)$/.exec(String(viewParam || ''));
    if (!m) return;
    const sl = allSailings.find(x => x.id === m[2]);
    setViewParam(undefined);
    if (sl) { setSelectedSailingId(sl.id); if (m[1] === 'sailed') markVoyageSailed(sl); else markVoyageArrived(sl); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewParam]);
  // Fix 15b F3: arrival notice drafts for the voyage's HBLs (the IGM screen's builder; nothing is sent)
  const skippedText = (list: Array<{ jobId: string; reason: string }>) => (list.length ? ` Left out: ${list.slice(0, 6).map(x => `${x.jobId} (${x.reason})`).join('; ')}${list.length > 6 ? ` and ${list.length - 6} more` : ''}.` : '');
  const makeNoticeDrafts = async (sl: Sailing) => {
    const jobIds = voyageJobs(sl).filter(j => isImportJob(j)).map(j => String(j.id));
    const plan = noticeDraftsForJobs(jobIds, {
      igmRecords: igmRecords as any[], arrivalNotices: arrivalNotices as any[], hbls: hbls as any[], shipments: shipments as any[], parties: parties as any[], firm: firmDetails, ddTariffs,
      now: formatDateStandard(getSystemDate()), newId: () => newRecordId('an'), upiId: getPrimaryBankAccount(firmDetails)?.upiId,
    });
    if (!plan.notices.length) { showToast('info', 'No drafts to make', `${sl.vesselName} / ${sl.voyageNo}: nothing new.${skippedText(plan.skipped)}`); return; }
    const yes = await askYesNo({ title: 'Make arrival notice drafts', message: `${plan.notices.length} draft${plan.notices.length === 1 ? '' : 's'} for ${sl.vesselName} / ${sl.voyageNo}: HBL ${plan.notices.map(n => n.hblNumber).join(', ')}. Drafts only; nothing is sent.${skippedText(plan.skipped)}`, confirmLabel: 'Make drafts' });
    if (!yes) return;
    plan.notices.forEach(n => addArrivalNotice(n as any, { quiet: true }));
    addAuditLog('Made arrival notice drafts', 'Sailing Hub', sl.id, `${currentUser.name} made ${plan.notices.length} arrival notice draft(s) for ${sl.vesselName} / ${sl.voyageNo}: ${plan.notices.map(n => n.hblNumber).join(', ')}.`);
    showToast('success', 'Arrival notice drafts made', `${plan.notices.length} draft${plan.notices.length === 1 ? '' : 's'} on the Arrival Notices screen. Nothing was sent.`);
  };
  // Fix 15b F3: release the DOs of fully paid jobs (no waiver in a bulk release; the one DO rule still checks each)
  const releasePaidDos = async (sl: Sailing) => {
    const jobIds = voyageJobs(sl).filter(j => isImportJob(j)).map(j => String(j.id));
    const plan = paidDosForJobs(jobIds, { deliveryOrders: deliveryOrders as any[], invoices: invoices as any[], hbls: hbls as any[] });
    if (!plan.eligible.length) { showToast('info', 'No DO to release', `${sl.vesselName} / ${sl.voyageNo}: no DO is fully paid and ready.${skippedText(plan.skipped)}`); return; }
    const yes = await askYesNo({ title: 'Release paid DOs', message: `Release ${plan.eligible.length} DO${plan.eligible.length === 1 ? '' : 's'} (${plan.eligible.map(e => e.doNumber).join(', ')}) for ${bulkJobsText(plan.eligible.map(e => e.jobId))}.${skippedText(plan.skipped)}`, confirmLabel: 'Release' });
    if (!yes) return;
    const released: string[] = []; const refused: string[] = [];
    for (const e of plan.eligible) (updateDeliveryOrder(e.doId, { status: 'Issued', paymentCleared: true }, { noWaiver: true }) ? released : refused).push(e.doNumber);
    addAuditLog('Released paid DOs', 'Sailing Hub', sl.id, `${currentUser.name} released ${released.length} paid DO(s) for ${sl.vesselName} / ${sl.voyageNo}${released.length ? `: ${released.join(', ')}` : ''}.${refused.length ? ` Not released (a DO rule refused): ${refused.join(', ')}.` : ''}`);
    showToast(refused.length ? 'warning' : 'success', 'Paid DOs released', `${released.length} released.${refused.length ? ` Not released: ${refused.join(', ')} (open the DO to see why).` : ''}`);
  };
  const askFromPrompt = (v: VesselPrompt) => {
    const sl = allSailings.find(x => x.id === v.sailingId);
    if (!sl) return;
    if (v.kind === 'sailed') markVoyageSailed(sl); else markVoyageArrived(sl);
  };

  /** Step 2 of Mark as Sailed: check the voyage (LEO / VGM / DG / seals); problems need a reason to continue. */
  const confirmSailAsk = () => {
    if (!sailAsk) return;
    const atd = (sailAsk.atd || getSystemDateISO()).trim();
    if (atd > getSystemDateISO()) { showToast('error', 'ATD', 'The ATD cannot be in the future.'); return; }
    const val = checkVoyage(
      sailAsk.sailing,
      { hbls, mbls, shipments, vgmDeclarations, dgShipments, chaJobs, approvalRequests, parties },
      { requireVgm: true, requireCustomsClearance: true, requireSeal: true, requireCleanGoods: true }
    );
    // Fix 11 D4: each export job's own gates (box numbers, LEO, an accepted VGM per box) are listed too
    const jobIssues = voyageJobsToSail(sailAsk.sailing)
      .filter(j => String(j.jobType || '').toLowerCase() !== 'import')
      .flatMap(j => exportLoadGateProblems(j, vgmDeclarations as any[]).map(p => `${j.id}: ${p}`));
    const issues = [...(val.isValid ? [] : val.errors), ...jobIssues];
    if (issues.length > 0) { setSailAsk({ ...sailAsk, atd, issues }); return; }
    const sailing = sailAsk.sailing;
    setSailAsk(null);
    finishMarkSailed(sailing, atd);
  };

  // D7 / Fix 11 D11: mark the jobs on this voyage sailed with the voyage's real ATD (asked when it is not recorded)
  const markVoyageSailed = (s: Sailing) => {
    if (voyageJobsToSail(s).length === 0) { showToast('info', 'Nothing to mark', 'Every job on this voyage is already sailed or later.'); return; }
    setSailAsk({ sailing: s, atd: String(s.atd || '').slice(0, 10) });
  };

  const handleMarkAsSailed = (sailing: Sailing) => {
    if (sailing.status === 'SAILED' || sailing.status === 'CLOSED') {
      return;
    }
    setSailAsk({ sailing, atd: '' });
  };

  const handleGenerateSailingPack = (sailing: Sailing) => {
    const val = checkVoyage(
      sailing,
      { hbls, mbls, shipments, vgmDeclarations, dgShipments, chaJobs, approvalRequests, parties },
      { requireVgm: true, requireCustomsClearance: true, requireSeal: true, requireCleanGoods: true }
    );
    if (!val.isValid) {
      showToast('error', 'Sailing Pack Readiness Failed', val.errors[0]);
      return;
    }

    const zipBlob = buildSailingPackZip(sailing, val.linkedHbls, firmDetails.legalName, {
      dgItems: dgShipments,
      parties,
      shipments,
      mbls,
      salesQuotations,
      chaJobs,
    });
    const fname = `SAILING_PACK_${sailing.vesselName.replace(/\s+/g, '_')}_${sailing.voyageNo}.zip`;
    triggerFileDownload(zipBlob, fname);

    // SH1: Exporting Pre-Alert / Sailing Pack ZIP is strictly read-only — never regresses or mutates sailing status
    addAuditLog('Generated Sailing Pack', 'Sailing Hub', sailing.id, `Read-only export of TDR + Cargo Manifest + EGM + Pre-Alert ZIP (${val.linkedHbls.length} B/Ls)`);
    showToast('success', 'Sailing Pack Downloaded (.zip)', `Generated CHA EGM Handoff + TDR + Cargo Manifest + Pre-Alert Pack for ${sailing.vesselName} / ${sailing.voyageNo}`);
  };

  // Fix 9 D16: an HBL row opens its job; the new-sailing HBL picker is filtered
  const openJob = (id: string) => { setActiveView('shipments'); setViewParam(id); };
  const hblPick = sailingHblCandidates({ vesselName, voyageNo, polCode }, hbls, shipments, allSailings);

  const handleCreateSailing = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSameLegSailing({ polCode, podCode })) {
      showToast('error', 'Same Port of Loading and Discharge', samePortMessage(polCode));
      return;
    }
    const cutoffErrors = validateCutoffsBeforeEtd(newEtd, { cyCutoff: newCyCutoff, vgmCutoff: newVgmCutoff, docCutoff: newDocCutoff });
    if (cutoffErrors.length > 0) {
      showToast('error', 'Cut-off after ETD', cutoffErrors.join(' · '));
      return;
    }
    const newSailing: Sailing = {
      id: `SAIL-${vesselName.slice(0, 3).toUpperCase()}-${voyageNo.toUpperCase()}`,
      vesselName: vesselName.toUpperCase(),
      voyageNo: voyageNo.toUpperCase(),
      imoNumber: imoNumber.replace(/\D/g, '').slice(0, 7),
      flag: vesselFlag.trim(),
      carrierName: slotOperatorName,
      slotOperatorName: slotOperatorName.toUpperCase(),
      polCode: polCode.toUpperCase(),
      // Round 11c fix 2 (Part 1.15): name comes from the shared port list, no hard-coded ports.
      polName: (() => { const p = findPort(polCode); return p ? (p.country ? `${p.name}, ${p.country}` : p.name) : polCode; })(),
      podCode: podCode.toUpperCase(),
      podName: (() => { const p = findPort(podCode); return p ? (p.country ? `${p.name}, ${p.country}` : p.name) : podCode; })(),
      // Fix 9 D16: only what was typed; blank stays blank ("Not set")
      etd: newEtd,
      eta: newEta,
      docCutoff: newDocCutoff,
      vgmCutoff: newVgmCutoff,
      cyCutoff: newCyCutoff,
      customsCutoff: newCustomsCutoff,
      status: 'OPEN',
      hblIds: selectedHblIds
    };
    addSailing(newSailing);
    setSelectedSailingId(newSailing.id);
    setShowCreateModal(false);
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Fix 15b F1: "MSC ANNA 451W sailed? 6 jobs" for vessels whose ETD / ETA passed; nothing moves until a tap */}
      {undo && <UndoNotice text={undo.text} onUndo={() => undoStatusChange(undo.u)} onClose={() => setUndo(null)} />}
      <VesselPromptList vessels={statusAsks} onMark={askFromPrompt} onNotYet={v => notYet.say('vessel', v.sailingId)} />
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-[#F4EFE6] flex items-center gap-2">
              <Ship className="w-6 h-6 text-[#E88B2A]" />
              Sailing Hub
            </h1>
          </div>
          <p className="text-xs text-[#A8A299] mt-0.5">
            One record per vessel and voyage. From it you get the export manifest for the CHA, the TDR, the cargo manifest and the agent pre-alert.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={carrierFilter}
            onChange={e => setCarrierFilter(e.target.value)}
            className="bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6]"
          >
            <option value="ALL">All Carrier Schedules ({sailings.length})</option>
            {carrierList.map(c => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>

          <button
            onClick={() => setShowCreateModal(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] transition-all shadow-md"
          >
            <Plus className="w-4 h-4 stroke-[3]" />
            New Vessel Sailing
          </button>
        </div>
      </div>

      {/* Fix 13 C2 */}
      <div role="tablist" aria-label="Sailing Hub" className="flex gap-1 border-b border-[#1C2D4A]">
        {([['sailings', 'Sailings'], ['cutoffs', 'Cut-off board']] as const).map(([id, label]) => {
          const on = (id === 'cutoffs') === (boardFor !== null);
          return <button key={id} type="button" role="tab" aria-selected={on} data-hub-tab={id} onClick={() => { setBoardFor(id === 'cutoffs' ? '' : null); setViewParam(id === 'cutoffs' ? 'tab:cutoffs' : undefined); }} className={`px-4 py-2 min-h-9 text-xs font-semibold border-b-2 -mb-px ${on ? 'border-[#E88B2A] text-[#E88B2A]' : 'border-transparent text-[#A8A299] hover:text-[#F4EFE6]'}`}>{label}</button>;
        })}
      </div>
      {boardFor !== null && (
        <React.Suspense fallback={<p className="text-xs text-[#A8A299] p-4">Opening the cut-off board…</p>}>
          <CutoffBoard key={boardFor} start={boardFor} onEditSailing={id => { const x = allSailings.find(y => y.id === id); if (x) openScheduleEditor(x); }} onOpenSailings={() => { setBoardFor(null); setViewParam(undefined); }} />
        </React.Suspense>
      )}
      {boardFor === null && (<>
      {/* Fix 11 B12: voyages of booked jobs that have no sailing record are SUGGESTED; nothing is created until "Add" */}
      {suggestedSailings.length > 0 && (
        <div data-sailing-suggested className="bg-[#0F1D33] border border-dashed border-[#26395A] rounded-xl p-3 space-y-2">
          <p className="text-[11px] font-bold text-[#F4EFE6]">Suggested from jobs ({suggestedSailings.length}) <span className="font-normal text-[#A8A299]">— booked on a vessel and voyage that has no sailing record yet.</span></p>
          {suggestedSailings.map(sg => (
            <div key={sg.key} className="flex flex-wrap items-center justify-between gap-2 text-xs border-t border-[#1C2D4A] pt-2">
              <span className="text-[#F4EFE6]">
                <span className="font-bold">{sg.draft.vesselName || '—'}</span> {sg.draft.voyageNo || ''} · {sg.jobIds.length} job(s) · ETD {sg.draft.etd ? formatDateStandard(sg.draft.etd) : '—'}
                <span className="ml-2 px-1.5 py-0.5 rounded bg-[#1C2D4A] text-[10px] text-[#A8A299]">Suggested</span>
              </span>
              <button type="button" {...moduleEditButtonProps(currentUser, 'sailing_hub', 'the Sailing Hub')} onClick={() => { addSuggestedSailing(sg.key); }}
                className="px-2.5 py-1 rounded border border-[#E88B2A]/50 text-[#E88B2A] font-bold hover:bg-[#E88B2A]/10 disabled:opacity-40 disabled:cursor-not-allowed">Add</button>
            </div>
          ))}
        </div>
      )}

      {docCheckFor && <DocumentCheckModal jobIds={docCheckFor.jobIds} title={docCheckFor.title} onClose={() => setDocCheckFor(null)} />}

      {/* Sailings Cards */}
      {/* Round 11c fix 2 (Part 3.6): show a clean empty state when no sailings are saved. */}
      {filteredSailings.length === 0 && (
        <div className="p-10 rounded-xl bg-[#0F1D33] border border-dashed border-[#26395A] text-center">
          <p className="text-sm text-[#F4EFE6] font-semibold">No sailings yet</p>
          <p className="text-xs text-[#A8A299] mt-1 font-mono">
            Save a vessel sailing from the form above to see it appear here.
          </p>
        </div>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {filteredSailings.map(s => {
          const val = checkVoyage(
            s,
            { hbls, mbls, shipments, vgmDeclarations, dgShipments, chaJobs, approvalRequests, parties },
            { requireVgm: true, requireCustomsClearance: true, requireSeal: true, requireCleanGoods: true }
          );
          const linked = val.linkedHbls;
          const { rows, totalTeu, totalGrossKg } = buildTdrRows(s, linked, { sanitizeForAgent: true, dgItems: dgShipments, shipments, salesQuotations });
          const isSelected = activeSailing?.id === s.id;

          return (
            <div
              key={s.id}
              data-sailing-id={s.id}
              onClick={() => setSelectedSailingId(s.id)}
              className={`bg-[#0F1D33] border rounded-2xl p-4 space-y-3 cursor-pointer transition-all ${
                isSelected ? 'border-[#E88B2A] ring-1 ring-[#E88B2A]/40' : 'border-[#26395A] hover:border-[#3A5785]'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-base font-black text-[#F4EFE6]">
                      {s.vesselName} / {s.voyageNo}
                    </span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                      s.status === 'MANIFESTED'
                        ? 'bg-emerald-950 text-emerald-300 border-emerald-800'
                        : s.status === 'SAILED'
                        ? 'bg-sky-950 text-sky-300 border-sky-800'
                        : 'bg-amber-950 text-amber-300 border-amber-800'
                    }`}>
                      {s.status}
                    </span>
                    {(() => {
                      const depDate = sailingDepartureDate(s, shipments);
                      const depPassed = Boolean(depDate && !isNaN(parseStandardDate(depDate).getTime()) && daysBetween(getToday(), depDate) <= 0);
                      const isPreSail = s.status !== 'SAILED' && s.status !== 'CLOSED';
                      return depPassed && isPreSail ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-950 text-amber-300 border border-amber-700">
                          ATD passed — mark as sailed
                        </span>
                      ) : null;
                    })()}
                  </div>
                  <p className="text-[11px] text-[#A8A299] mt-0.5 break-words">
                    {(s.slotOperatorName || s.carrierName) && (
                      <>Slot Operator: <strong className="text-[#E88B2A]" data-slot-operator>{s.slotOperatorName || s.carrierName}</strong> • </>
                    )}
                    {s.polName} &rarr; {s.podName}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {s.status !== 'SAILED' && s.status !== 'CLOSED' && (
                    <button
                      type="button"
                      onClick={e => { e.stopPropagation(); handleMarkAsSailed(s); }}
                      className="flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-[11px] shadow-sm"
                    >
                      <Ship className="w-3.5 h-3.5 shrink-0" />
                      <span>Mark as Sailed</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={e => { e.stopPropagation(); handleGenerateSailingPack(s); }}
                    className="flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-bold text-[11px] shadow-md max-w-full"
                  >
                    <PackageCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>Generate Sailing Pack (.zip)</span>
                  </button>
                </div>
              </div>

              {/* Cutoffs & ETA Tracking */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 p-2.5 bg-[#16263F] rounded-xl border border-[#26395A] font-mono text-[10px]">
                <div><span className="text-[#A8A299] font-sans block">DOC Cutoff</span><strong className="text-[#F4EFE6]">{formatDateStandard(s.docCutoff)}</strong></div>
                <div><span className="text-[#A8A299] font-sans block">VGM Cutoff</span><strong className="text-[#F4EFE6]">{formatDateStandard(s.vgmCutoff)}</strong></div>
                <div><span className="text-[#A8A299] font-sans block">CY Gate-In</span><strong className="text-[#F4EFE6]">{formatDateStandard(s.cyCutoff)}</strong></div>
                <div><span className="text-[#A8A299] font-sans block">ETD / ATD</span><strong className="text-emerald-400">{sailingDepartureDate(s, shipments) ? formatDateStandard(sailingDepartureDate(s, shipments)) : 'Not set'}</strong></div>
                <div className="flex items-center justify-between gap-1">
                  <div>
                    <span className="text-[#A8A299] font-sans block">POD ETA</span>
                    <strong className="text-sky-400">{formatDateStandard(s.eta)}</strong>
                    {/* D2: import CSN deadline (ETA − 72 h) */}
                    {(() => {
                      const badge = csnDueBadge(s.eta, isImportSailing(s, shipments as any[]), getSystemDate());
                      if (!badge) return null;
                      return <span className={`block font-sans font-semibold text-[9px] ${badge.state === 'overdue' ? 'text-rose-300' : badge.state === 'soon' ? 'text-amber-300' : 'text-[#A8A299]'}`} data-sailing-csn-due>{badge.text}</span>;
                    })()}
                  </div>
                  <button
                    type="button"
                    onClick={e => { e.stopPropagation(); openScheduleEditor(s); }}
                    className="px-1.5 py-0.5 rounded bg-[#0F1D33] hover:bg-[#1D3251] border border-[#26395A] text-[9px] font-sans font-bold text-[#E88B2A]"
                    title="Manage cutoffs & ETA tracking"
                  >
                    Edit
                  </button>
                  {!isImportSailing(s, shipments as any[]) && s.status !== 'SAILED' && s.status !== 'CLOSED' && (
                    <button type="button" data-open-board onClick={e => { e.stopPropagation(); setBoardFor(s.id); setViewParam(`tab:cutoffs:${s.id}`); }} className="px-1.5 py-0.5 rounded bg-[#0F1D33] hover:bg-[#1D3251] border border-[#26395A] text-[9px] font-sans font-bold text-[#E88B2A]" title="What each job on this vessel still misses">Cut-offs</button>
                  )}
                </div>
              </div>

              {/* Aggregated Stats */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                <div className="flex items-center gap-3">
                  <span className="text-[#F4EFE6]"><strong>{linked.length}</strong> HBLs</span>
                  <span className="text-[#E88B2A]"><strong>{rows.length}</strong> Containers ({totalTeu} TEU)</span>
                  <span className="text-sky-400"><strong>{totalGrossKg.toLocaleString()}</strong> KG</span>
                </div>
                {(() => {
                  const ids = Array.from(new Set(linked.map(h => hblJob(h, shipments)?.id || '').filter(Boolean))).filter(id => (docMatch(id)?.differs || 0) > 0);
                  return ids.length === 0 ? null : (
                    <button type="button" data-sailing-doc-diffs onClick={e => { e.stopPropagation(); setDocCheckFor({ jobIds: ids, title: `Document check · ${s.vesselName} / ${s.voyageNo}` }); }}
                      className="px-1.5 py-0.5 rounded font-sans text-[10px] font-bold bg-rose-950 text-rose-300 border border-rose-800 hover:bg-rose-900">
                      Docs: {ids.length} job{ids.length === 1 ? '' : 's'} with differences
                    </button>
                  );
                })()}
                {(() => {
                  const late = lateBySailing.get(s.id) || [];
                  return late.length === 0 ? null : (
                    <button type="button" data-sailing-late onClick={e => { e.stopPropagation(); setActiveView('shipments'); setViewParam(`filter:ids:${late.join(',')}`); }}
                      title="Open these jobs: their next step is late"
                      className="px-1.5 py-0.5 rounded font-sans text-[10px] font-bold bg-rose-950 text-rose-300 border border-rose-800 hover:bg-rose-900">
                      {late.length} job{late.length === 1 ? '' : 's'} late
                    </button>
                  );
                })()}
                {val.isValid ? (
                  <span className="text-emerald-400 font-sans flex items-center gap-1 text-[10px] font-bold">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Ready for All 4 Outputs
                  </span>
                ) : (
                  <span
                    title={val.errors.join(' | ')}
                    className="text-amber-400 font-sans flex items-center gap-1 text-[10px] font-bold"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {val.errors.length} Check(s): {val.errors[0]}
                  </span>
                )}
              </div>

              {/* Output Action Strip: export voyages offer EGM / TDR / Manifest, import voyages IGM / Arrival Notice / DO (G6) */}
              <div className="pt-2 border-t border-[#1C2D4A] grid grid-cols-2 sm:grid-cols-4 gap-2">
                {sailingOutputs(isImportSailing(s, shipments as any[])).map(o => (
                  <button
                    key={o.key}
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      setSelectedSailingId(s.id);
                      // the EGM desk opens on this voyage
                      if (o.key === 'egm') setViewParam(`voyage:${s.id}`);
                      setActiveView(o.view);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] text-[#F4EFE6] font-semibold flex items-center justify-between text-[11px]"
                  >
                    <span>{o.label}</span><ArrowRight className="w-3 h-3 text-[#E88B2A]" />
                  </button>
                ))}
                {!isImportSailing(s, shipments as any[]) && (
                  <button
                    type="button"
                    onClick={e => { e.stopPropagation(); handleGenerateSailingPack(s); }}
                    className="px-2.5 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] text-emerald-400 font-bold flex items-center justify-between text-[11px]"
                  >
                    <span>4. Pre-Alert</span><Download className="w-3 h-3" />
                  </button>
                )}
                {/* Fix 15b F3: an import voyage: arrival notice drafts and the release of the DOs already paid */}
                {isImportSailing(s, shipments as any[]) && (
                  <>
                    <button type="button" data-voyage-notice-drafts onClick={e => { e.stopPropagation(); void makeNoticeDrafts(s); }}
                      className="px-2.5 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] text-[#F4EFE6] font-semibold flex items-center justify-between text-[11px]">
                      <span>Make arrival notice drafts</span><ArrowRight className="w-3 h-3 text-[#E88B2A]" />
                    </button>
                    <button type="button" data-voyage-release-dos onClick={e => { e.stopPropagation(); void releasePaidDos(s); }}
                      className="px-2.5 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] text-emerald-400 font-semibold flex items-center justify-between text-[11px]">
                      <span>Release paid DOs</span><ArrowRight className="w-3 h-3" />
                    </button>
                  </>
                )}
                {/* D7: mark every job on this voyage sailed in one click; Fix 15b F3: an import voyage marks them arrived */}
                {isImportSailing(s, shipments as any[]) ? (
                  <button
                    type="button"
                    data-mark-voyage-arrived
                    onClick={e => { e.stopPropagation(); markVoyageArrived(s); }}
                    className="px-2.5 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] text-sky-300 font-bold flex items-center justify-between text-[11px]"
                  >
                    <span>Mark all jobs arrived</span><ArrowRight className="w-3 h-3 text-sky-300" />
                  </button>
                ) : (
                  <button
                    type="button"
                    data-mark-voyage-sailed
                    onClick={e => { e.stopPropagation(); markVoyageSailed(s); }}
                    className="px-2.5 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] text-[#E88B2A] font-bold flex items-center justify-between text-[11px]"
                  >
                    <span>Mark all jobs sailed</span><ArrowRight className="w-3 h-3 text-[#E88B2A]" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Linked HBL Preview for Selected Sailing */}
      {activeSailing && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-[#1C2D4A] pb-2">
            <span className="font-bold text-sm text-[#F4EFE6]">
              Manifested B/Ls on {activeSailing.vesselName} — {activeSailing.voyageNo}
            </span>
            <span className="text-[11px] font-mono text-[#A8A299]">
              Destination Agent: {activeSailing.destinationAgentName || 'Appointed Overseas Agent'}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#16263F] text-[#A8A299] uppercase text-[10px]">
                <tr>
                  <th className="p-2.5">B/L Number</th>
                  <th className="p-2.5">Shipper</th>
                  <th className="p-2.5">Containers</th>
                  <th className="p-2.5">POL &rarr; POD &rarr; FPOD</th>
                  <th className="p-2.5 text-right">Gross Weight</th>
                  <th className="p-2.5">Free Days</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C2D4A] font-mono">
                {getLinkedHbls(activeSailing).map(h => (
                  <tr key={h.id} className="hover:bg-[#16263F]/40">
                    <td className="p-2.5 font-bold text-[#E88B2A]">
                      {hblJob(h, shipments) ? (
                        <button type="button" className="hover:underline" data-sailing-hbl-job={hblJob(h, shipments)!.id} title={`Open job ${hblJob(h, shipments)!.id}`} onClick={() => openJob(hblJob(h, shipments)!.id)}>
                          {h.hblNumber}
                        </button>
                      ) : h.hblNumber}
                    </td>
                    <td className="p-2.5 font-sans text-[#F4EFE6]">{h.shipperName}</td>
                    <td className="p-2.5 text-sky-400">
                      {hblBoxesText(h, shipments)}
                    </td>
                    <td className="p-2.5 font-sans text-[#A8A299]">
                      {h.portOfLoading} &rarr; {h.portOfDischarge} &rarr; <strong className="text-emerald-400">{h.fpodName || h.placeOfDelivery}</strong>
                    </td>
                    <td className="p-2.5 text-right text-[#F4EFE6]">{h.grossWeightKg.toLocaleString()} KG</td>
                    <td className="p-2.5 font-sans text-emerald-400">{h.freeDaysText || (h.freeDaysQty ? `${h.freeDaysQty} DAYS FREE` : '—')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Cutoff Management & ETA Tracking Modal */}
      </>)}

      {editingScheduleSailing && (
        <Modal
          isOpen={true}
          onClose={() => setEditingScheduleSailing(null)}
          title={`Manage Cutoffs & ETA — ${editingScheduleSailing.vesselName} / ${editingScheduleSailing.voyageNo}`}
          subtitle={`${editingScheduleSailing.slotOperatorName} • ${editingScheduleSailing.polName} → ${editingScheduleSailing.podName}`}
          maxWidth="md"
        >
          <form onSubmit={handleSaveScheduleCutoffs} className="space-y-3 text-xs">
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">DOC Cutoff</label>
                <input type="text" value={editDocCutoff} onChange={e => setEditDocCutoff(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 font-mono text-[#F4EFE6]" />
              </div>
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">VGM Cutoff</label>
                <input type="text" value={editVgmCutoff} onChange={e => setEditVgmCutoff(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 font-mono text-[#F4EFE6]" />
              </div>
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">CY Gate-In Cutoff</label>
                <input type="text" value={editCyCutoff} onChange={e => setEditCyCutoff(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 font-mono text-[#F4EFE6]" />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">Vessel ETD</label>
                <input type="text" value={editEtd} onChange={e => setEditEtd(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 font-mono text-emerald-400" />
              </div>
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">POD ETA</label>
                <input type="text" value={editEta} onChange={e => setEditEta(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 font-mono text-sky-400" />
              </div>
              <div>
                <label className="block text-[#A8A299] font-semibold mb-1">Report Delay (Days)</label>
                <input type="number" min={0} max={45} value={delayDaysDelta} onChange={e => setDelayDaysDelta(Number(e.target.value))} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 font-mono text-amber-300" />
              </div>
            </div>

            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Customs Cutoff (shipping bill + LEO)</label>
              <input type="text" data-edit-customs-cutoff value={editCustomsCutoff} onChange={e => setEditCustomsCutoff(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 font-mono text-[#F4EFE6]" />
              <p className="text-[10px] text-[#A8A299] mt-1">Write a cut-off as 29-Dec-2026 17:00 (India time). When you change one, the Cut-off board can tell the shippers on this vessel.</p>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-[#1C2D4A]">
              <button type="button" onClick={() => setEditingScheduleSailing(null)} className="px-3.5 py-1.5 rounded-lg bg-[#16263F] text-[#A8A299]">
                Cancel
              </button>
              <button type="submit" className="px-4 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold">
                Save Schedule &amp; Cutoffs
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* New Sailing Modal */}
      <Modal
        isOpen={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        title="Register New Vessel Sailing"
        subtitle="Create a sailing schedule and link House B/Ls for unified EGM, TDR, Manifest & Pre-Alert generation"
        maxWidth="2xl"
      >
        <form onSubmit={handleCreateSailing} className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Vessel Name *</label>
              <input type="text" required value={vesselName} onChange={e => setVesselName(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] uppercase" />
            </div>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Voyage No *</label>
              <input type="text" required value={voyageNo} onChange={e => setVoyageNo(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 font-mono text-[#F4EFE6] uppercase" />
            </div>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Vessel IMO No. (7 digits)</label>
              <input type="text" inputMode="numeric" maxLength={7} value={imoNumber} onChange={e => setImoNumber(e.target.value.replace(/\D/g, ''))} placeholder="Optional" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 font-mono text-[#F4EFE6]" />
            </div>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Vessel Flag</label>
              <input type="text" value={vesselFlag} onChange={e => setVesselFlag(e.target.value)} placeholder="Optional" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]" />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Slot Operator</label>
              <select value={slotOperatorName} onChange={e => setSlotOperatorName(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]">
                {slotOperators.map(so => <option key={so.id} value={so.name.toUpperCase()}>{so.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">POL LOCODE</label>
              {/* Round 11c fix 2 (Part 1.15): use the shared port search (Settings > Ports) instead of a free-text box. */}
              <PortSelect value={polCode} onChange={p => setPolCode(p.code)} placeholder="Type a port name or code…" />
            </div>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">POD LOCODE</label>
              <PortSelect value={podCode} onChange={p => setPodCode(p.code)} placeholder="Type a port name or code…" />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">ETD</label>
              <DateTimeField value={newEtd} onChange={setNewEtd} ariaLabel="New sailing ETD" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]" />
            </div>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">ETA</label>
              <DateTimeField value={newEta} onChange={setNewEta} ariaLabel="New sailing ETA" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]" />
            </div>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Doc cut-off</label>
              <DateTimeField withTime value={newDocCutoff} onChange={setNewDocCutoff} ariaLabel="New sailing doc cut-off" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]" />
            </div>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">VGM cut-off</label>
              <DateTimeField withTime value={newVgmCutoff} onChange={setNewVgmCutoff} ariaLabel="New sailing VGM cut-off" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]" />
            </div>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">CY cut-off</label>
              <DateTimeField withTime value={newCyCutoff} onChange={setNewCyCutoff} ariaLabel="New sailing CY cut-off" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]" />
            </div>
            <div>
              <label className="block text-[#A8A299] font-semibold mb-1">Customs cut-off</label>
              <DateTimeField withTime value={newCustomsCutoff} onChange={setNewCustomsCutoff} ariaLabel="New sailing customs cut-off" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]" />
            </div>
          </div>
          <div>
            <label className="block text-[#A8A299] font-semibold mb-1">Link HBLs to Sailing</label>
            <div className="max-h-40 overflow-y-auto p-2 bg-[#16263F] border border-[#26395A] rounded-lg space-y-1">
              {/* Fix 9 D16: only HBLs of this vessel / voyage, POL and direction that are not on another sailing */}
              {hblPick.fit.length === 0 && (
                <p className="text-[#A8A299]" data-sailing-hbl-empty>
                  {vesselName.trim() && voyageNo.trim() ? 'No HBLs of this vessel / voyage and POL that are not on another sailing.' : 'Type the vessel and voyage to list their HBLs.'}
                </p>
              )}
              {hblPick.fit.map(h => (
                <label key={h.id} className="flex items-center gap-2 cursor-pointer text-[#F4EFE6]" data-sailing-hbl-option={h.hblNumber}>
                  <input
                    type="checkbox"
                    checked={selectedHblIds.includes(h.id)}
                    onChange={e => setSelectedHblIds(prev => e.target.checked ? [...prev, h.id] : prev.filter(id => id !== h.id))}
                  />
                  <span className="font-mono text-[#E88B2A]">{h.hblNumber}</span>
                  <span className="text-[#A8A299] truncate">— {h.shipperName}</span>
                </label>
              ))}
              {showAllHbls && hblPick.other.map(({ hbl: h, reason }) => (
                <div key={h.id} className="flex items-center gap-2 text-[#6E6A64]" data-sailing-hbl-other={h.hblNumber}>
                  <span className="font-mono">{h.hblNumber}</span>
                  <span className="truncate">— {h.shipperName} · does not fit: {reason}</span>
                </div>
              ))}
            </div>
            {hblPick.other.length > 0 && (
              <button type="button" onClick={() => setShowAllHbls(v => !v)} className="mt-1 text-[10px] text-sky-400 hover:underline">
                {showAllHbls ? 'Hide the other HBLs' : `Show all (${hblPick.other.length} other HBLs that do not fit)`}
              </button>
            )}
          </div>
          <div className="flex justify-end">
            <button type="submit" className="px-4 py-2 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold">Create Sailing</button>
          </div>
        </form>
      </Modal>
      {/* Fix 11 D11: the real ATD (default today, editable), then the voyage checks */}
      <ConfirmDialog
        open={Boolean(sailAsk) && !sailAsk?.issues}
        title="Mark as Sailed"
        message={sailAsk ? `Record the departure of ${sailAsk.sailing.vesselName} / ${sailAsk.sailing.voyageNo}${(() => { const ids = voyageJobsToSail(sailAsk.sailing).map(j => j.id); return ids.length ? ` (${ids.length} job${ids.length === 1 ? '' : 's'}: ${ids.join(', ')})` : ''; })()}. Type the real ATD.` : ''}
        confirmLabel="Check and mark sailed"
        onCancel={() => setSailAsk(null)}
        onConfirm={confirmSailAsk}
      >
        <label className="block text-[11px] text-[#A8A299] mt-2">ATD (actual departure)
          <input
            type="date"
            data-sailing-atd
            value={sailAsk?.atd || getSystemDateISO()}
            onChange={e => sailAsk && setSailAsk({ ...sailAsk, atd: e.target.value })}
            className="mt-1 w-full bg-[#16263F] border border-[#26395A] rounded p-1.5 text-xs text-[#F4EFE6]"
          />
        </label>
      </ConfirmDialog>
      {/* Fix 15b F3: the real arrival date for every import job on the voyage (default today, editable) */}
      <ConfirmDialog
        open={Boolean(arriveAsk)}
        title="Mark all jobs arrived"
        message={arriveAsk ? `Record the arrival of ${arriveAsk.sailing.vesselName} / ${arriveAsk.sailing.voyageNo}: ${voyageJobsToArrive(arriveAsk.sailing).map(j => j.id).join(', ')}. Confirm the real arrival date.` : ''}
        confirmLabel="Mark arrived"
        onCancel={() => setArriveAsk(null)}
        onConfirm={() => { const a = arriveAsk; setArriveAsk(null); if (a) finishMarkArrived(a.sailing, (a.date || getSystemDateISO()).trim()); }}
      >
        <label className="block text-[11px] text-[#A8A299] mt-2">Arrival date
          <input
            type="date"
            data-sailing-arrival
            value={arriveAsk?.date || getSystemDateISO()}
            onChange={e => arriveAsk && setArriveAsk({ ...arriveAsk, date: e.target.value })}
            className="mt-1 w-full bg-[#16263F] border border-[#26395A] rounded p-1.5 text-xs text-[#F4EFE6]"
          />
        </label>
      </ConfirmDialog>
      <OverrideReasonDialog
        open={Boolean(sailAsk?.issues)}
        title="This voyage is not ready to sail"
        issues={sailAsk?.issues || []}
        actionLabel="Override and mark sailed"
        allowed={can(currentUser, 'job.status.override')}
        deniedText="Fix the items above first (LEO, VGM, DG approval, seals). Only a role with the override permission (Super Admin by default) can mark the voyage sailed without them."
        onCancel={() => setSailAsk(null)}
        onConfirm={reason => {
          const ask = sailAsk;
          setSailAsk(null);
          if (ask) finishMarkSailed(ask.sailing, (ask.atd || getSystemDateISO()).trim(), reason);
        }}
      />
    </div>
  );
};
