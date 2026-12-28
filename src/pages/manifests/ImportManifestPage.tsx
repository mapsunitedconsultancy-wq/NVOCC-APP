import { jobNumberOf } from '../../lib/jobNumber';
import { validateISO6346 } from '../../utils/formatters';
import { resolveHblHsCodes } from '../../lib/voyageReadiness';
import { isNewTenantWorkspace } from '../../lib/tenantWorkspace';
import { getIssueDoBlockReason, isArrivalNoticeSentForHbl } from '../../lib/arrivalNoticeRules';
import React, { useEffect, useState } from 'react';
import { FileUploadField } from '../../components/common/FileUploadField';
import { FilePreview } from '../../components/common/FilePreview';
import type { FileRef } from '../../lib/fileStore';
import { parseCsvRows } from '../../lib/fileText';
import { groupIgmFileLines, igmLinesFromRows, type IgmFileLine } from '../../lib/igmFile';
import { igmHblCount, ETA_PASSED_LABEL, IGM_CARGO_MOVEMENT, IGM_CODES_NOTE, IGM_NATURE_OF_CARGO, groupIgmByVessel, igmInboundState, igmLineNumbers, igmPackages } from '../../lib/igmLine';
import { buildIgmPrintModel, igmCsvRows } from '../../lib/manifestPrintModels';
import { jobArrivalDate } from '../../lib/trackingMilestones';
import { igmLineDoStatus, igmLineJob } from '../../lib/importJobStatus';
import { CreateDeliveryOrderModal } from '../delivery-orders/CreateDeliveryOrderModal';
import { useApp } from '../../context/AppContext';
import { IgmRecord, IgmConsignment } from '../../types/v4Types';
import { addDays, daysBetween, getToday } from '../../lib/time';
import { csnDueBadge } from '../../lib/csnPack';
import { formatDateStandard, getCurrentFinancialYear, getSystemDate, parseStandardDate } from '../../utils/systemClock';
import { moduleEditButtonProps } from '../../utils/rbac';
import { evaluateIgmConsignmentMatch, extractIgmDraftFromText, IgmParsedDraft } from '../../lib/siExtractor';
import { validateContainerLoadCapacity, validateContainerNo } from '../../lib/iso6346';
import { cleanIgmAgent, cleanIgmRecordText, resolveIgmHeader } from '../../lib/igmHeader';
import { companyHomePort, getAllPorts } from '../../lib/portList';
import { PortSelect } from '../../components/common/PortSelect';
import { igmConsignmentsFromJob, igmWeightProblems, shareOverBoxes, blankIgmLine, buildIgmRecordFromLine, igmLineFromJob, igmLineProblems, listIgmPickupJobs, lineToConsignment, sizeTypeFromText, type IgmLineInput } from '../../lib/igmLine';
import { arrivesWithinDays, checkIec, formatDocDate, igmEtaIso, isRealLodgmentRef, parseManifestDate, parseVesselLine, resolveDocPrefix } from '../../lib/manifestDocs';
import {
  Anchor,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Send,
  FileCheck,
  Search,
  Filter,
  MessageSquare,
  FileSpreadsheet,
  Clock,
  Loader2,
  ArrowLeft,
  ChevronRight,
  ShieldAlert,
  ShieldCheck,
  Plus
} from 'lucide-react';

/** An older record may hold the old "PENDING-IGM-NO" placeholder: that is the same as no number yet. */
const lineIgmShown = (n?: string) => (/^PENDING-IGM-NO$/i.test((n || '').trim()) ? '' : (n || '').trim());

export const ImportManifestPage: React.FC = () => {
  // Fix 11 E1: "Issue DO" opens the DO form on the line's job
  const [doForJobId, setDoForJobId] = useState<string | null>(null);
  const { parties, igmRecords, addIgmRecord, suggestedIgmJobs, addSuggestedIgmLine, currentUser, sendIgmArrivalNotices, mbls, hbls, shipments, arrivalNotices, showToast, setActiveView, setViewParam, setActivePrintDoc, firmDetails, customPorts, updateIgmConsignment, setIgmFile, numberingConfig, managedContainers, sailings, deliveryOrders } = useApp();
  // Fix 9 C5: the carrier's IGM file (Storage) and the lines read from a CSV / Excel file
  const [pendingIgmId, setPendingIgmId] = useState(() => `igm-${Date.now()}`);
  const [pendingIgmFile, setPendingIgmFile] = useState<FileRef | null>(null);
  const [fileLines, setFileLines] = useState<IgmFileLine[]>([]);
  const [fileNote, setFileNote] = useState('');
  const [openLineId, setOpenLineId] = useState<string | null>(null);
  const homePortName = companyHomePort(firmDetails as any, getAllPorts(customPorts))?.name || '';

  const [selectedIgm, setSelectedIgm] = useState<IgmRecord | null>(null);
  const [activeTab, setActiveTab] = useState<'vessels' | 'upload' | 'notices'>('vessels');
  const [searchQuery, setSearchQuery] = useState('');
  const [uploadText, setUploadText] = useState('');
  const [manualIgmNumber, setManualIgmNumber] = useState('');
  const [manualIgmDate, setManualIgmDate] = useState('');
  const [isAiParsing, setIsAiParsing] = useState(false);
  const [parsedDraft, setParsedDraft] = useState<IgmParsedDraft | null>(null);
  const [onlyNext30Days, setOnlyNext30Days] = useState(true);
  // Round 11c (C6): the typed line form, the saved import job it can be filled from, and the origin port of a pasted manifest.
  const [manualLine, setManualLine] = useState<IgmLineInput>(blankIgmLine());
  const [pastedOrigin, setPastedOrigin] = useState<{ code: string; name: string }>({ code: '', name: '' });
  // Fix 9 C5: the open IGM follows the saved record (line edits, the IGM number, the attached file)
  useEffect(() => {
    if (!selectedIgm) return;
    const fresh = igmRecords.find(r => r.id === selectedIgm.id);
    if (fresh && fresh !== selectedIgm) setSelectedIgm(fresh);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [igmRecords]);
  const importJobs = listIgmPickupJobs(shipments as any[]) as any[];

  const computeRecordMetrics = (r: IgmRecord) => {
    const items = r.consignments || [];
    const total = items.length;
    if (total === 0) {
      return { hblCount: 0, matchPercentage: 0, matchedCount: 0 };
    }
    const matchedCount = items.filter(c => evaluateIgmConsignmentMatch(c, mbls, hbls).matched).length;
    return {
      hblCount: igmHblCount(items),
      matchedCount,
      matchPercentage: Math.round((matchedCount / total) * 100),
    };
  };

  // Filtered IGM records (G1: Next 30 days filters eta between getToday() and getToday() + 30)
  const enrichedRecords = igmRecords.map(r => {
    const metrics = computeRecordMetrics(r);
    return {
      ...r,
      hblCount: metrics.hblCount,
      matchPercentage: metrics.matchPercentage,
      status: metrics.hblCount > 0 && metrics.matchPercentage === 100
        ? ('Reconciled' as const)
        : metrics.matchedCount > 0
        ? ('Partial' as const)
        : ('Pending Review' as const),
    };
  });

  // Round 11c (B3): the ETA is a real date (saved on the record, or read from the vessel line, or taken from the
  // company's own import job), so the inbound count and the 30-day list agree.
  const headerOf = (r: IgmRecord) => resolveIgmHeader(r, { mbls: mbls as any, shipments: shipments as any });
  // Fix 11 E1: the live job / vessel-line ETA first (a revised ETA moves the CSN due date), the record's own second
  const etaIsoOf = (r: IgmRecord): string => igmEtaIso({ eta: headerOf(r).eta }) || igmEtaIso(r);
  const etaTextOf = (r: IgmRecord): string => {
    const d = parseManifestDate(etaIsoOf(r));
    return d ? formatDocDate(d) : '';
  };
  const isWithinNext30Days = (r: IgmRecord) => arrivesWithinDays(etaIsoOf(r), getToday(), 30);
  // Fix 9 C5: a vessel whose ETA has passed and whose jobs have no real arrival date stays in the 30-day list, labelled
  const hasArrived = (r: IgmRecord): boolean => {
    const hblSet = new Set(r.consignments.map(c => (c.hblNumber || '').trim().toUpperCase()).filter(Boolean));
    const mblSet = new Set(r.consignments.map(c => (c.mblNumber || '').trim().toUpperCase()).filter(Boolean));
    const jobs = (shipments as any[]).filter(j => !j.deleted_at && (j.id === r.sourceJobId || hblSet.has(String(j.hblNo || '').toUpperCase()) || mblSet.has(String(j.mblNo || '').toUpperCase())));
    // Fix 11 C6: the same real-arrival rule as every screen (the job's own box records and its sailing)
    return jobs.some(j => Boolean(jobArrivalDate(j, { managedContainers: managedContainers as any[], sailings: sailings as any[] })));
  };
  const inboundStateOf = (r: IgmRecord) => igmInboundState(etaIsoOf(r), getToday(), hasArrived(r), 30);

  const next30DaysCount = enrichedRecords.filter(isWithinNext30Days).length;
  const etaPassedCount = enrichedRecords.filter(r => inboundStateOf(r) === 'eta-passed').length;

  const filteredRecords = enrichedRecords.filter(r => {
    const matchesSearch =
      cleanIgmRecordText(r).vesselVoyage.toLowerCase().includes(searchQuery.toLowerCase()) ||
      r.agentOrigin.toLowerCase().includes(searchQuery.toLowerCase()) ||
      r.lineIgmNumber.toLowerCase().includes(searchQuery.toLowerCase());
    if (!matchesSearch) return false;
    if (!onlyNext30Days) return true;
    return inboundStateOf(r) !== 'hidden';
  });

  // B16: one row per vessel/voyage, its filings (and their jobs) under it — a vessel is never listed twice.
  const vesselGroups = groupIgmByVessel(filteredRecords, r => cleanIgmRecordText(r).vesselVoyage);

  // Dynamic KPIs derived directly from consignments vs MBL/HBL/AN master
  const avgMatchPct = enrichedRecords.length > 0
    ? Number((enrichedRecords.reduce((s, r) => s + r.matchPercentage, 0) / enrichedRecords.length).toFixed(1))
    : 0;
  const iecRedFlagCount = enrichedRecords.reduce(
    (s, r) => s + (r.consignments || []).filter(c => checkIec(c.consigneeIec).flagged).length,
    0
  );
  const noticesDispatchedCount = enrichedRecords.reduce(
    (s, r) => s + (r.consignments || []).filter(c => isArrivalNoticeSentForHbl(c.hblNumber, arrivalNotices, c.arrivalNoticeSent)).length,
    0
  );

  // Step 1 (IGM2): Parse & preview ONLY — never auto-creates a record before operator verification
  const handleExtractPreview = () => {
    if (!uploadText.trim()) {
      showToast('error', 'Manifest Content Required', 'Paste the agent’s e-mail or manifest text.');
      return;
    }
    setIsAiParsing(true);
    const draft = extractIgmDraftFromText(uploadText);
    setParsedDraft(draft);
    setIsAiParsing(false);
    const badCntrs = draft.containers.filter(c => !c.isoValid);
    if (badCntrs.length > 0) {
      showToast(
        'warning',
        'Container Check-Digit Error Flagged',
        `${badCntrs[0].containerNumber}: ${badCntrs[0].isoMessage}. Fix before confirming.`
      );
    } else {
      showToast('info', 'Extraction Preview Ready', 'Verify extracted values & source spans below, then Confirm & Save.');
    }
  };

  // Step 2 (IGM2): Explicit operator Confirm creates & persists IGM record after ISO + duplicate checks
  const handleConfirmCreateIgm = async () => {
    if (!parsedDraft) return;

    const badCntrs = parsedDraft.containers.filter(c => !validateContainerNo(c.containerNumber).valid);
    if (badCntrs.length > 0) {
      showToast(
        'error',
        'Invalid ISO 6346 Container #',
        `${badCntrs[0].containerNumber}: ${badCntrs[0].isoMessage}. Correct container number in preview before saving.`
      );
      return;
    }

    const capCheck = validateContainerLoadCapacity(
      parsedDraft.weightCapacityCheck.equipmentType || "40'HC",
      Math.max(parsedDraft.weightCapacityCheck.containerCount, parsedDraft.containers.length, 1),
      Number(parsedDraft.grossWeightKg.value) || 0
    );
    if (!capCheck.valid && capCheck.error) {
      showToast('error', 'Container Capacity Exceeded (IGM2)', capCheck.error);
      return;
    }

    const igmNum = manualIgmNumber.trim();
    const igmDt = manualIgmDate.trim();
    if (igmNum) {
      const duplicate = igmRecords.find(
        r => r.lineIgmNumber.toUpperCase() === igmNum.toUpperCase() && (!igmDt || r.lineIgmDate === igmDt)
      );
      if (duplicate) {
        showToast('error', 'Duplicate IGM Number Blocked', `Line IGM #${igmNum} is already filed against vessel ${duplicate.vesselVoyage}.`);
        return;
      }
    }

    const mblParsed = parsedDraft.mblNumber.value;
    const hblParsed = parsedDraft.hblNumber.value;
    // Same line-by-line check as the screen: MBL + HBL + container number must all agree
    const lineCheck = evaluateIgmConsignmentMatch(
      { mblNumber: mblParsed, hblNumber: hblParsed, containerNumber: parsedDraft.containers[0]?.containerNumber || '' },
      mbls,
      hbls
    );
    const lineMatched = lineCheck.matched;
    const matchPct = lineMatched ? 100 : 0;

    // Round 11 fix 1 (B8): the vessel field may hold the whole pasted line; store vessel / voyage / ETA separately
    const pastedVessel = parseVesselLine(parsedDraft.vesselVoyage.value || parsedDraft.vesselName);
    const vesselOnly = pastedVessel.vessel || parseVesselLine(parsedDraft.vesselName).vessel || parsedDraft.vesselName;
    const voyageOnly = pastedVessel.voyage || String(parsedDraft.voyageNumber || '').replace(/^V\.?\s*/i, '');
    const etaOnly = parsedDraft.eta.value && parsedDraft.eta.value.toUpperCase() !== 'TBD' ? parsedDraft.eta.value : pastedVessel.eta;

    // Round 11c (C6): the line is built by the shared helper. A value the text did not have stays blank
    // (no "NOT FOUND IN TEXT", "REVIEW REQUIRED", "MUNDRA CFS", 40HC or "TBD").
    const matchedJob = (shipments as any[]).find(
      j => j.jobType === 'Import' && !j.deleted_at && (
        (hblParsed && j.hblNo === hblParsed) || (mblParsed && j.mblNo === mblParsed)
      )
    );
    const fromJob = matchedJob ? igmLineFromJob(matchedJob, hbls as any, parties) : blankIgmLine();
    const parsedSize = sizeTypeFromText(uploadText);
    const draftLine: IgmLineInput = {
      ...blankIgmLine(),
      jobId: matchedJob?.id || '',
      vesselName: vesselOnly || '',
      voyageNumber: voyageOnly || '',
      eta: etaOnly || fromJob.eta,
      originPortCode: pastedOrigin.code || fromJob.originPortCode,
      originPortName: pastedOrigin.name || fromJob.originPortName,
      agentOrigin: fromJob.agentOrigin,
      lineIgmNumber: igmNum,
      lineIgmDate: igmDt,
      mblNumber: mblParsed || '',
      hblNumber: hblParsed || '',
      shipper: parsedDraft.shipper.value || '',
      consignee: parsedDraft.consignee.value || '',
      consigneeGstin: parsedDraft.gstin.value || fromJob.consigneeGstin,
      consigneeIec: parsedDraft.iec.value || fromJob.consigneeIec,
      containerNumber: parsedDraft.containers[0]?.containerNumber || '',
      sealNumber: parsedDraft.sealNumber.value || '',
      sizeType: parsedSize || fromJob.sizeType,
      cargoDescription: parsedDraft.cargoDescription.value || fromJob.cargoDescription,
      grossWeightKg: Number(parsedDraft.grossWeightKg.value) || fromJob.grossWeightKg,
      packageCount: parsedDraft.packageCount.value || fromJob.packageCount,
      cfsName: fromJob.cfsName,
    };
    const newIgm: IgmRecord = {
      ...buildIgmRecordFromLine(draftLine, { id: 'igm-' + Date.now(), lineMatched }),
    };
    // Extra containers on the pasted manifest become their own lines under the same HBL.
    parsedDraft.containers.slice(1).forEach((c, i) => {
      newIgm.consignments.push(lineToConsignment({ ...draftLine, containerNumber: c.containerNumber }, `${Date.now()}-${i + 2}`, lineMatched));
    });
    newIgm.consignments = shareOverBoxes(newIgm.consignments, draftLine); // Fix 14 T3: never the whole weight on every box
    if (pendingIgmFile) newIgm.attachedFile = pendingIgmFile;
    const savedIgm = await addIgmRecord(newIgm);
    if (!savedIgm) return;
    setSelectedIgm(savedIgm);
    resetPendingFile();
    setParsedDraft(null);
    setActiveTab('vessels');
    setUploadText('');
    setManualIgmNumber('');
    setManualIgmDate('');
    setPastedOrigin({ code: '', name: '' });
    showToast(
      lineMatched ? 'success' : 'warning',
      'Confirmed Inward IGM Saved',
      lineMatched
        ? 'Matched against recorded MBL/HBL master register.'
        : `Saved for manual Customs IGM & IEC review: ${lineCheck.reason}.`
    );
  };

  // Round 11c (C6): save a line typed by hand (or filled from a saved import job). Same ISO 6346, capacity and
  // duplicate checks as the pasted manifest; nothing is saved until the operator presses the button.
  const pickJobForLine = (jobId: string) => {
    if (!jobId) { setManualLine(blankIgmLine()); return; }
    const job = importJobs.find(j => j.id === jobId);
    const first = job ? igmConsignmentsFromJob(job, hbls as any, 'x', false, parties)[0] : undefined; // this form saves ONE box
    setManualLine(prev => ({ ...igmLineFromJob(job, hbls as any, parties), ...(first ? { grossWeightKg: first.grossWeightKg, packageCount: first.packageCount } : {}), lineIgmNumber: prev.lineIgmNumber, lineIgmDate: prev.lineIgmDate }));
  };
  const setLine = (patch: Partial<IgmLineInput>) => setManualLine(prev => ({ ...prev, ...patch }));

  const handleSaveManualLine = async () => {
    const line: IgmLineInput = {
      ...manualLine,
      lineIgmNumber: manualIgmNumber.trim() || manualLine.lineIgmNumber,
      lineIgmDate: manualIgmDate.trim() || manualLine.lineIgmDate,
    };
    const problems = igmLineProblems(line);
    if (problems.length > 0) {
      showToast('error', 'IGM line incomplete', `Please fill: ${problems.join(', ')}.`);
      return;
    }
    const cn = line.containerNumber.trim().toUpperCase();
    if (cn) {
      const iso = validateContainerNo(cn);
      if (!iso.valid) {
        showToast('error', 'Invalid ISO 6346 Container #', `${cn}: ${iso.message}`);
        return;
      }
      if (line.sizeType.trim() && Number(line.grossWeightKg) > 0) {
        const cap = validateContainerLoadCapacity(line.sizeType.trim(), 1, Number(line.grossWeightKg));
        if (!cap.valid && cap.error) {
          showToast('error', 'Container Capacity Exceeded', cap.error);
          return;
        }
      }
    }
    const igmNum = line.lineIgmNumber.trim();
    if (igmNum) {
      const duplicate = igmRecords.find(
        r => r.lineIgmNumber.toUpperCase() === igmNum.toUpperCase() && (!line.lineIgmDate || r.lineIgmDate === line.lineIgmDate)
      );
      if (duplicate) {
        showToast('error', 'Duplicate IGM Number Blocked', `Line IGM #${igmNum} is already filed against vessel ${duplicate.vesselVoyage}.`);
        return;
      }
    }
    const lineCheck = evaluateIgmConsignmentMatch(
      { mblNumber: line.mblNumber, hblNumber: line.hblNumber, containerNumber: cn },
      mbls,
      hbls
    );
    const rec: IgmRecord = { ...buildIgmRecordFromLine(line, { id: 'igm-' + Date.now(), lineMatched: lineCheck.matched }), ...(pendingIgmFile ? { attachedFile: pendingIgmFile } : {}) };
    const savedRec = await addIgmRecord(rec);
    if (!savedRec) return;
    resetPendingFile();
    setSelectedIgm(savedRec);
    setManualLine(blankIgmLine());
    setManualIgmNumber('');
    setManualIgmDate('');
    setActiveTab('vessels');
    showToast(
      lineCheck.matched ? 'success' : 'warning',
      'Inward IGM line saved',
      lineCheck.matched ? 'Matched against the recorded MBL / HBL.' : `Saved for review: ${lineCheck.reason}.`
    );
  };

  const resetPendingFile = () => { setPendingIgmFile(null); setFileLines([]); setFileNote(''); setPendingIgmId(`igm-${Date.now()}`); };

  // Fix 9 C5: a CSV / Excel IGM file is read into lines by the same reader as the paste box; a PDF is attached only.
  const handleIgmFile = async (ref: FileRef, file: File) => {
    setPendingIgmFile(ref);
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    try {
      let rows: string[][] = [];
      if (ext === 'csv' || ext === 'txt') rows = parseCsvRows(await file.text());
      else if (ext === 'xlsx') {
        const { readSheet } = await import('read-excel-file/browser');
        rows = ((await readSheet(file)) as unknown as unknown[][]).map(r => r.map(c => (c === null || c === undefined ? '' : String(c))));
      } else {
        setFileLines([]);
        setFileNote(ext === 'xls' ? 'Old Excel (.xls) is attached but cannot be read here. Save it as .xlsx, or type / paste the lines.' : 'File attached. It opens in the preview; type or paste the lines.');
        return;
      }
      const lines = igmLinesFromRows(rows);
      setFileLines(lines);
      setFileNote(lines.length ? `${lines.length} line(s) read from ${file.name}. Check them, then save.` : `No table with HBL / MBL / container columns was found in ${file.name}. The file is attached; type or paste the lines.`);
    } catch (e: any) {
      setFileLines([]);
      setFileNote(`Could not read ${file.name} (${e?.message || 'unknown error'}). The file is attached; type or paste the lines.`);
    }
  };

  const saveFileLines = async () => {
    const usable = fileLines.filter(l => l.problems.length === 0);
    if (usable.length === 0) { showToast('error', 'No line can be saved', 'Every line read from the file is missing the vessel, HBL / MBL or consignee.'); return; }
    let first: IgmRecord | null = null;
    // Fix 11 B6: one at a time, so each IGM gets its own server number
    for (const [gi, group] of groupIgmFileLines(usable).entries()) {
      const seed = `${Date.now()}-${gi}`;
      const matchOf = (l: IgmFileLine) => evaluateIgmConsignmentMatch({ mblNumber: l.line.mblNumber, hblNumber: l.line.hblNumber, containerNumber: l.line.containerNumber }, mbls, hbls).matched;
      const head = { ...group[0].line, lineIgmNumber: manualIgmNumber.trim(), lineIgmDate: manualIgmDate.trim(), originPortCode: pastedOrigin.code, originPortName: pastedOrigin.name };
      const rec = buildIgmRecordFromLine(head, { id: `igm-${seed}`, lineMatched: matchOf(group[0]) });
      rec.consignments = group.map((l, i) => ({ ...lineToConsignment(l.line, `${seed}-${i + 1}`, matchOf(l)), ...l.extra }));
      rec.hblCount = new Set(group.map(l => l.line.hblNumber || l.line.mblNumber)).size;
      if (gi === 0 && pendingIgmFile) rec.attachedFile = pendingIgmFile;
      const savedRec = await addIgmRecord(rec);
      if (!savedRec) break;
      if (!first) first = savedRec;
    }
    const skipped = fileLines.length - usable.length;
    if (skipped > 0) showToast('warning', `${skipped} line(s) not saved`, 'They are missing the vessel, HBL / MBL or consignee. Add them by hand.');
    if (first) setSelectedIgm(first);
    resetPendingFile();
    setActiveTab('vessels');
  };

  const downloadIgmCsv = (data: any) => {
    // the same print context as the IGM print (prefix, financial year, series)
    const m = buildIgmPrintModel(data, {
      firm: firmDetails as any, logoUrl: '', docPrefix: resolveDocPrefix(numberingConfig as any, !isNewTenantWorkspace()),
      fy: getCurrentFinancialYear(), seqs: { IGM: (numberingConfig as any)?.igmNextSeq }, now: getSystemDate(),
    });
    const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const csv = igmCsvRows(m).map(r => r.map(c => esc(String(c ?? ''))).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `IGM_${(m.igmNumber || m.vesselName || 'lines').replace(/[^A-Za-z0-9-]+/g, '_')}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  // The IGM print and the IGM CSV are built from the same data (fix 9 C5)
  const igmPrintData = (selectedIgm: IgmRecord) => {
    // Round 11 fix 1 (B6/B7/B8): header from the import job / MBL, vessel name = vessel only,
    // "filed" only with a real lodgment reference, IEC judged on what is actually on the line.
    const header = resolveIgmHeader(selectedIgm, { mbls: mbls as any, shipments: shipments as any });
    const lines = selectedIgm.consignments.map(c => ({
      lineIgmNumber: selectedIgm.lineIgmNumber || '',
      mblNumber: c.mblNumber,
      hblNumber: c.hblNumber,
      shipperName: c.shipper,
      consigneeName: c.consignee,
      consigneeIec: c.consigneeIec || '',
      containerNumber: c.containerNumber,
      sealNumber: c.sealNumber,
      sizeType: c.sizeType,
      grossWeightKg: c.grossWeightKg,
      packageCount: c.packageCount,
      // P6: cargo description and HS code come from the HBL when the line has none of its own
      cargoDescription: c.cargoDescription || (hbls.find(h => h.hblNumber === c.hblNumber)?.cargoDescription || ''),
      hsCode: resolveHblHsCodes(hbls.find(h => h.hblNumber === c.hblNumber), shipments.find(sh => sh.hblNo === c.hblNumber || sh.id === hbls.find(h => h.hblNumber === c.hblNumber)?.shipmentId)).join(', '),
      lineMatched: evaluateIgmConsignmentMatch(c, mbls, hbls).matched,
      // Fix 9 C5: line particulars
      cargoMovement: c.cargoMovement || '',
      natureOfCargo: c.natureOfCargo || '',
      itemType: c.itemType || '',
      finalDestination: c.finalDestination || '',
      cfsCode: c.cfsCode || '',
      packagesNumber: c.packagesNumber,
      packageKind: c.packageKind || '',
      marks: c.marks || '',
    }));
    const realRef = isRealLodgmentRef(selectedIgm.lineIgmNumber);
    return {
      serial: 1,
      igmNumber: selectedIgm.igmNumber || '',
      carrierName: header.carrierName,
      vesselName: header.vesselName,
      voyageNumber: header.voyageNumber,
      eta: header.eta,
      polCode: header.polCode,
      polName: header.polName,
      originMissing: header.polMissing,
      podCode: header.podCode,
      podName: header.podName,
      overseasAgentName: header.overseasAgentName,
      lodgmentRef: realRef ? selectedIgm.lineIgmNumber : '',
      filedAt: realRef ? selectedIgm.lineIgmDate : '',
      arrivalNoticesSent: selectedIgm.consignments.filter(c => c.arrivalNoticeSent).length,
      lines,
    };
  };

  // Fix 11 I3: saves message drafts only; no line is marked "sent" by the app
  const handleSendNotices = (igm: IgmRecord) => {
    sendIgmArrivalNotices(igm.id);
  };

  return (
    <div className="space-y-6">
      {doForJobId && (
        <CreateDeliveryOrderModal isOpen onClose={() => setDoForJobId(null)} preSelectedShipmentId={doForJobId} />
      )}
      {/* Top Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#0F1D33] border border-[#26395A] rounded-2xl p-4 sm:p-5 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-xl bg-[#E88B2A]/20 text-[#E88B2A]">
              <Anchor className="w-5 h-5" />
            </span>
            <div>
              <h1 className="text-xl font-display font-black text-[#F4EFE6] tracking-tight">
                Import General Manifest (IGM)
              </h1>
              <p className="text-xs text-[#A8A299]">
                {homePortName ? `${homePortName} inbound` : 'Inbound'} &bull; Agent manifests, IGM lines and arrival notices
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setActiveView('arrival_notices')}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#16263F] hover:bg-[#1e3252] border border-[#26395A] text-[#F4EFE6] font-semibold text-xs transition-colors"
          >
            <FileCheck className="w-4 h-4 text-sky-400" />
            <span>Arrival Notices</span>
          </button>
          <button
            onClick={() => { setActiveTab('upload'); setTimeout(() => document.querySelector('[data-igm-manual-form]')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80); }}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#16263F] hover:bg-[#1e3252] border border-[#26395A] text-[#F4EFE6] font-semibold text-xs transition-colors"
          >
            <span>+ Add IGM Line (from import job or typed)</span>
          </button>
          <button
            onClick={() => setActiveTab('upload')}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs transition-colors shadow-sm"
          >
            <Upload className="w-4 h-4" />
            <span>Upload Agent Manifest</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Inbound Vessels (30d)</span>
            <span className="p-1.5 rounded-lg bg-sky-950/60 text-sky-400">
              <Anchor className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-[#F4EFE6] font-mono">
            {next30DaysCount}
          </span>
          <span className="text-[11px] text-[#A8A299] block mt-1">
            {etaPassedCount > 0 ? `+ ${etaPassedCount} with ETA passed (arrival not updated)` : onlyNext30Days ? 'Matches 30-day list below' : `Next 30d (${enrichedRecords.length} total)`}
          </span>
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Line IGM Match %</span>
            <span className="p-1.5 rounded-lg bg-emerald-950/60 text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-emerald-400 font-mono">{igmRecords.length ? `${avgMatchPct}%` : '—'}</span>
          <span className="text-[11px] text-emerald-300/80 block mt-1">Matched against MBL/HBL records</span>
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">IEC Review Needed</span>
            <span className="p-1.5 rounded-lg bg-rose-950/60 text-rose-400">
              <AlertTriangle className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-rose-400 font-mono">{iecRedFlagCount}</span>
          <span className="text-[11px] text-rose-300/80 block mt-1">Importer IEC missing or wrongly formatted</span>
        </div>

        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#A8A299] uppercase tracking-wider">Notices sent</span>
            <span className="p-1.5 rounded-lg bg-teal-950/60 text-teal-400">
              <Send className="w-4 h-4" />
            </span>
          </div>
          <span className="text-2xl font-black text-teal-400 font-mono">{noticesDispatchedCount}</span>
          <span className="text-[11px] text-[#A8A299] block mt-1">Arrival notices marked as sent</span>
        </div>
      </div>

      {/* Screen 2: Agent Manifest AI Upload */}
      {activeTab === 'upload' ? (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-2xl p-6 space-y-4">
          <div className="flex justify-between items-center pb-3 border-b border-[#1C2D4A]">
            <div>
              <h2 className="text-base font-bold text-[#F4EFE6] flex items-center gap-2">
                <span>Read the agent’s manifest</span>
              </h2>
              <p className="text-xs text-[#A8A299]">
                Paste overseas agent manifest email or upload Excel/CSV to extract HBLs, verify DGFT IEC codes, and match against shipping line IGM.
              </p>
            </div>
            <button
              onClick={() => setActiveTab('vessels')}
              className="px-3 py-1.5 text-xs text-[#A8A299] hover:text-[#F4EFE6] bg-[#16263F] rounded-lg"
            >
              Back to Inbound Vessels
            </button>
          </div>

          {/* Round 11c (C6): type an IGM line by hand, or pick up one of the company's saved import jobs. */}
          <div data-igm-manual-form className="bg-[#0A1628] border border-[#26395A] rounded-xl p-4 space-y-3">
            <div>
              <h3 className="text-sm font-bold text-[#F4EFE6]">Add IGM Line — from an import job or typed</h3>
              <p className="text-[11px] text-[#A8A299]">New import jobs are listed here automatically. Use this form to add another line: pick a saved import job to fill it, or type it. Nothing is saved until you press the button.</p>
            </div>
            <div>
              <label className="text-[11px] font-semibold text-[#A8A299] block mb-1">Saved import job (optional)</label>
              <select
                aria-label="Pick up a saved import job"
                value={manualLine.jobId || ''}
                onChange={e => pickJobForLine(e.target.value)}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6]"
              >
                <option value="">{importJobs.length === 0 ? '— No import jobs yet: type the line below —' : '— Select a saved import job —'}</option>
                {importJobs.map(j => (
                  <option key={j.id} value={j.id}>
                    {jobNumberOf(j)}{j.hblNo ? ` · ${j.hblNo}` : ''}{j.vesselName ? ` · ${j.vesselName}` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-[#A8A299] block mb-1">Vessel name *</label>
                <input type="text" value={manualLine.vesselName} onChange={e => setLine({ vesselName: e.target.value })} placeholder="Vessel name only" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A]" />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[#A8A299] block mb-1">Voyage</label>
                <input type="text" value={manualLine.voyageNumber} onChange={e => setLine({ voyageNumber: e.target.value })} placeholder="e.g. 650W" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A]" />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[#A8A299] block mb-1">ETA (date)</label>
                <input type="date" value={manualLine.eta} onChange={e => setLine({ eta: e.target.value })} placeholder="" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A]" />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[#A8A299] block mb-1">Port of loading (last foreign port)</label>
                <PortSelect
                  ariaLabel="Port of loading"
                  value={manualLine.originPortCode || manualLine.originPortName}
                  excludeCountries={['IN']}
                  onChange={pt => setLine({ originPortCode: pt.code || '', originPortName: pt.name })}
                  onClear={() => setLine({ originPortCode: '', originPortName: '' })}
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[#A8A299] block mb-1">Overseas agent</label>
                <input type="text" value={manualLine.agentOrigin} onChange={e => setLine({ agentOrigin: e.target.value })} placeholder="" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A]" />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[#A8A299] block mb-1">CFS / delivery location</label>
                <input type="text" value={manualLine.cfsName} onChange={e => setLine({ cfsName: e.target.value })} placeholder="" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A]" />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[#A8A299] block mb-1">MBL number</label>
                <input type="text" value={manualLine.mblNumber} onChange={e => setLine({ mblNumber: e.target.value })} placeholder="" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A] font-mono" />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[#A8A299] block mb-1">HBL number *</label>
                <input type="text" value={manualLine.hblNumber} onChange={e => setLine({ hblNumber: e.target.value })} placeholder="" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A] font-mono" />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[#A8A299] block mb-1">Container number</label>
                <input type="text" value={manualLine.containerNumber} onChange={e => setLine({ containerNumber: e.target.value })} placeholder="" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A] font-mono" />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[#A8A299] block mb-1">Seal number</label>
                <input type="text" value={manualLine.sealNumber} onChange={e => setLine({ sealNumber: e.target.value })} placeholder="" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A] font-mono" />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[#A8A299] block mb-1">Size / type</label>
                <input type="text" value={manualLine.sizeType} onChange={e => setLine({ sizeType: e.target.value })} placeholder="e.g. 40'HC" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A]" />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[#A8A299] block mb-1">Shipper</label>
                <input type="text" value={manualLine.shipper} onChange={e => setLine({ shipper: e.target.value })} placeholder="" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A]" />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[#A8A299] block mb-1">Consignee *</label>
                <input type="text" value={manualLine.consignee} onChange={e => setLine({ consignee: e.target.value })} placeholder="" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A]" />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[#A8A299] block mb-1">Consignee IEC</label>
                <input type="text" value={manualLine.consigneeIec} onChange={e => setLine({ consigneeIec: e.target.value })} placeholder="" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A] font-mono" />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[#A8A299] block mb-1">Cargo</label>
                <input type="text" value={manualLine.cargoDescription} onChange={e => setLine({ cargoDescription: e.target.value })} placeholder="" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A]" />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[#A8A299] block mb-1">Gross weight (KG)</label>
                <input type="number" value={manualLine.grossWeightKg} onChange={e => setLine({ grossWeightKg: Number(e.target.value) || 0 })} placeholder="" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A]" />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[#A8A299] block mb-1">Packages</label>
                <input type="text" value={manualLine.packageCount} onChange={e => setLine({ packageCount: e.target.value })} placeholder="e.g. 2,400 BAGS" className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs text-[#F4EFE6] focus:outline-none focus:border-[#E88B2A]" />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleSaveManualLine}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-bold text-xs"
              >
                Save IGM line
              </button>
            </div>
            <p className="text-[10px] text-[#A8A299]">The Line IGM number and date below (if Customs has allotted them) are saved with this line too.</p>
          </div>

          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-[#A8A299] block mb-1">Line IGM Number (Customs Filing — Optional)</label>
                <input
                  type="text"
                  value={manualIgmNumber}
                  onChange={e => setManualIgmNumber(e.target.value)}
                  placeholder="Enter unique IGM # if allotted by Customs"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs font-mono text-[#F4EFE6]"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-[#A8A299] block mb-1">Line IGM Date (Optional)</label>
                <input
                  type="date"
                  value={manualIgmDate}
                  onChange={e => setManualIgmDate(e.target.value)}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg px-3 py-2 text-xs font-mono text-[#F4EFE6]"
                />
              </div>
            </div>
            {/* Fix 9 C5: upload the carrier / agent IGM file. CSV and Excel are read into lines; a PDF is attached and previewed. */}
            <div className="bg-[#0A1628] border border-[#26395A] rounded-xl p-3 space-y-2" data-igm-upload>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <span className="text-xs font-semibold text-[#F4EFE6] block">Upload IGM file (CSV, Excel or PDF)</span>
                  <span className="text-[10px] text-[#A8A299]">CSV / Excel rows are read by the same reader as the paste box below. A PDF is attached to the IGM and opens in the preview.</span>
                </div>
                <FileUploadField
                  module="igm"
                  recordId={pendingIgmId}
                  label={pendingIgmFile ? 'Change file' : 'Upload file'}
                  allowed={['pdf', 'xlsx', 'xls', 'csv', 'txt']}
                  onUploaded={(ref, file) => { void handleIgmFile(ref, file); }}
                />
              </div>
              {fileNote && <p className="text-[11px] text-sky-300" data-igm-file-note>{fileNote}</p>}
              {pendingIgmFile && !fileLines.length && <FilePreview file={pendingIgmFile} height={260} compact />}
              {fileLines.length > 0 && (
                <div className="space-y-2">
                  <div className="overflow-x-auto max-h-64 border border-[#1C2D4A] rounded-lg">
                    <table className="w-full text-[11px]" data-igm-file-lines>
                      <thead className="text-[#A8A299] bg-[#0F1D33]">
                        <tr><th className="p-1.5 text-left">Item / Sub</th><th className="p-1.5 text-left">Vessel</th><th className="p-1.5 text-left">MBL / HBL</th><th className="p-1.5 text-left">Consignee</th><th className="p-1.5 text-left">Container</th><th className="p-1.5 text-left">Packages · Weight</th><th className="p-1.5 text-left">Problems</th></tr>
                      </thead>
                      <tbody className="divide-y divide-[#1C2D4A] text-[#F4EFE6]">
                        {fileLines.map((l, i) => {
                          const no = igmLineNumbers(fileLines.map(x => x.line))[i];
                          return (
                            <tr key={i}>
                              <td className="p-1.5 font-mono">{no.item} / {no.subLine}</td>
                              <td className="p-1.5">{[l.line.vesselName, l.line.voyageNumber].filter(Boolean).join(' / ') || '—'}</td>
                              <td className="p-1.5 font-mono">{l.line.mblNumber || '—'}<br />{l.line.hblNumber || '—'}</td>
                              <td className="p-1.5">{l.line.consignee || '—'}</td>
                              <td className="p-1.5 font-mono">{l.line.containerNumber || '—'} {l.line.sizeType}</td>
                              <td className="p-1.5">{l.line.packageCount || '—'} · {l.line.grossWeightKg ? `${l.line.grossWeightKg.toLocaleString('en-IN')} kg` : '—'}</td>
                              <td className="p-1.5 text-amber-300">{l.problems.join('; ') || '—'}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={resetPendingFile} className="px-3 py-1.5 rounded-lg text-xs text-[#A8A299] hover:text-[#F4EFE6]">Discard</button>
                    <button type="button" onClick={saveFileLines} data-igm-file-save className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-bold text-xs">
                      Save IGM from file ({fileLines.filter(l => l.problems.length === 0).length} line{fileLines.filter(l => l.problems.length === 0).length === 1 ? '' : 's'})
                    </button>
                  </div>
                </div>
              )}
            </div>
            <label className="text-xs font-semibold text-[#A8A299] block">
              Paste Agent Manifest Content or CSV Rows:
            </label>
            <textarea
              rows={8}
              value={uploadText}
              onChange={e => setUploadText(e.target.value)}
              placeholder={isNewTenantWorkspace()
                ? 'Paste the overseas agent manifest here: vessel and voyage, ETA, MBL, HBL, shipper, consignee, container, seal, packages, weight and cargo.'
                : `VESSEL: MSC JADE V.439W - ETA MUNDRA 30-OCT-2026
MBL: MEDUMUN991040
HBL: LCMUNHAM2600299 | SHPR: HENKEL AG | CNEE: KUTCH CHEMICAL INDUSTRIES LTD | 1x40HC MSCU7710926 | SEAL: MSC88192 | 80 DRUMS | 24,500 KG | ADHESIVES`}
              className="w-full bg-[#16263F] border border-[#26395A] rounded-xl p-3 text-xs text-[#F4EFE6] font-mono focus:outline-none focus:border-[#E88B2A]"
            />
            <div className="max-w-sm">
              <label className="text-[11px] font-semibold text-[#A8A299] block mb-1">Port of loading for the pasted manifest (last foreign port)</label>
              <PortSelect
                ariaLabel="Port of loading for the pasted manifest"
                value={pastedOrigin.code || pastedOrigin.name}
                excludeCountries={['IN']}
                onChange={pt => setPastedOrigin({ code: pt.code || '', name: pt.name })}
                onClear={() => setPastedOrigin({ code: '', name: '' })}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            {!isNewTenantWorkspace() && (
            <button
              onClick={() => {
                setUploadText(`VESSEL: MSC JADE V.439W - ETA MUNDRA 30-OCT-2026
MBL: MEDUMUN991040
HBL: LCMUNHAM2600299 | SHPR: HENKEL AG | CNEE: KUTCH CHEMICAL INDUSTRIES LTD | 1x40HC MSCU7710926 | SEAL: MSC88192 | 80 DRUMS | 24,500 KG | ADHESIVES`);
                setParsedDraft(null);
              }}
              className="px-3.5 py-2 rounded-xl bg-[#16263F] text-xs font-semibold text-[#A8A299] hover:text-[#F4EFE6]"
            >
              Load Sample Text
            </button>
            )}
            <button
              onClick={handleExtractPreview}
              disabled={isAiParsing}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs shadow-md shadow-[#E88B2A]/20 transition-all disabled:opacity-50"
            >
              {isAiParsing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Extracting Fields...</span>
                </>
              ) : (
                <span>1. Extract &amp; Preview Fields</span>
              )}
            </button>
          </div>

          {parsedDraft && (
            <div className="mt-4 bg-[#0A1628] border border-[#26395A] rounded-xl p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#1C2D4A]">
                <h3 className="font-bold text-[#E88B2A] uppercase tracking-wider">
                  2. Verify Extracted Fields Before Saving (Nothing Saved Yet)
                </h3>
                <span className="text-[11px] text-[#A8A299]">Provenance &amp; ISO 6346 Check</span>
              </div>

              {!parsedDraft.weightCapacityCheck.valid && parsedDraft.weightCapacityCheck.error && (
                <div className="p-2.5 rounded-lg bg-rose-950/60 border border-rose-700 text-rose-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <strong className="block">Per-Box Payload Overload Detected (IGM2):</strong>
                    <span className="font-mono text-[11px]">{parsedDraft.weightCapacityCheck.error}</span>
                  </div>
                </div>
              )}

              {parsedDraft.containers.some(c => !c.isoValid) && (
                <div className="p-2.5 rounded-lg bg-rose-950/60 border border-rose-700 text-rose-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <strong className="block">ISO 6346 Check-Digit Failure Detected:</strong>
                    {parsedDraft.containers.filter(c => !c.isoValid).map(c => (
                      <span key={c.containerNumber} className="block font-mono text-[11px]">
                        {c.containerNumber}: {c.isoMessage}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-left text-[11px]">
                  <thead className="text-[#A8A299] border-b border-[#1C2D4A]">
                    <tr>
                      <th className="p-2">Field</th>
                      <th className="p-2">Extracted Value</th>
                      <th className="p-2">Source Span</th>
                      <th className="p-2 text-right">Conf</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1C2D4A] font-mono">
                    {[
                      { label: 'Vessel / Voyage', item: parsedDraft.vesselVoyage, onChange: (v: string) => setParsedDraft({ ...parsedDraft, vesselVoyage: { ...parsedDraft.vesselVoyage, value: v } }) },
                      { label: 'MBL Number', item: parsedDraft.mblNumber, onChange: (v: string) => setParsedDraft({ ...parsedDraft, mblNumber: { ...parsedDraft.mblNumber, value: v } }) },
                      { label: 'HBL Number', item: parsedDraft.hblNumber, onChange: (v: string) => setParsedDraft({ ...parsedDraft, hblNumber: { ...parsedDraft.hblNumber, value: v } }) },
                      { label: 'Shipper', item: parsedDraft.shipper, onChange: (v: string) => setParsedDraft({ ...parsedDraft, shipper: { ...parsedDraft.shipper, value: v } }) },
                      { label: 'Consignee', item: parsedDraft.consignee, onChange: (v: string) => setParsedDraft({ ...parsedDraft, consignee: { ...parsedDraft.consignee, value: v } }) },
                      { label: 'Cargo', item: parsedDraft.cargoDescription, onChange: (v: string) => setParsedDraft({ ...parsedDraft, cargoDescription: { ...parsedDraft.cargoDescription, value: v } }) },
                    ].map(row => (
                      <tr key={row.label}>
                        <td className="p-2 font-sans text-[#A8A299] font-semibold">{row.label}</td>
                        <td className="p-2">
                          <input
                            type="text"
                            value={row.item.value}
                            onChange={e => row.onChange(e.target.value)}
                            className="w-full bg-[#16263F] border border-[#26395A] rounded px-2 py-1 text-[#F4EFE6]"
                          />
                        </td>
                        <td className="p-2 text-zinc-400 truncate max-w-[220px]">{row.item.sourceSpan || '—'}</td>
                        <td className="p-2 text-right text-emerald-400">{row.item.confidence}%</td>
                      </tr>
                    ))}
                    {parsedDraft.containers.map((c, idx) => (
                      <tr key={idx}>
                        <td className="p-2 font-sans text-[#A8A299] font-semibold">Container #{idx + 1}</td>
                        <td className="p-2">
                          <input
                            type="text"
                            value={c.containerNumber}
                            onChange={e => {
                              const nextVal = e.target.value.toUpperCase();
                              const iso = validateContainerNo(nextVal);
                              const updated = parsedDraft.containers.map((item, i) =>
                                i === idx
                                  ? {
                                      containerNumber: nextVal,
                                      isoValid: iso.valid,
                                      isoMessage: iso.message,
                                      expectedCheckDigit: iso.expectedCheckDigit,
                                    }
                                  : item
                              );
                              setParsedDraft({ ...parsedDraft, containers: updated });
                            }}
                            className={`w-full bg-[#16263F] border rounded px-2 py-1 ${
                              c.isoValid ? 'border-emerald-700 text-emerald-300' : 'border-rose-600 text-rose-300'
                            }`}
                          />
                        </td>
                        <td className="p-2 text-zinc-400">{c.isoValid ? 'ISO 6346 OK' : c.isoMessage}</td>
                        <td className="p-2 text-right text-sky-400">{c.isoValid ? '100%' : 'ERR'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#1C2D4A]">
                <button
                  type="button"
                  onClick={() => setParsedDraft(null)}
                  className="px-3.5 py-1.5 rounded-lg bg-[#16263F] text-[#A8A299] font-semibold"
                >
                  Discard Preview
                </button>
                <button
                  type="button"
                  onClick={handleConfirmCreateIgm}
                  disabled={parsedDraft.containers.some(c => !validateContainerNo(c.containerNumber).valid)}
                  className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-slate-950 font-bold"
                >
                  Confirm &amp; Save Inward IGM
                </button>
              </div>
            </div>
          )}
        </div>
      ) : selectedIgm ? (
        /* Screen 2/3: Selected Vessel Inward Detail & Arrival Notice Dispatch */
        <div className="space-y-4">
          <div className="flex items-center justify-between bg-[#16263F] border border-[#26395A] rounded-xl p-3 sm:p-4">
            <div className="flex items-center gap-3">
              <button
                onClick={() => setSelectedIgm(null)}
                className="p-1.5 rounded-lg bg-[#0F1D33] text-[#A8A299] hover:text-[#F4EFE6] border border-[#26395A]"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div>
                {(() => {
                  // Round 11c fix 2 (Part 1.9): the title shows vessel + voyage only; ETA has its own field below.
                  const header = resolveIgmHeader(selectedIgm, { mbls: mbls as any, shipments: shipments as any });
                  const vesselLabel = [header.vesselName, header.voyageNumber].filter(Boolean).join(' / ');
                  const etaValue = header.eta || etaTextOf(selectedIgm) || '';
                  return (
                    <>
                      <div className="flex items-center gap-2">
                        <h2 className="text-base font-bold text-[#F4EFE6] font-mono">
                          {vesselLabel || selectedIgm.vesselVoyage}
                        </h2>
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-teal-950 text-teal-300 border border-teal-800">
                          {lineIgmShown(selectedIgm.lineIgmNumber) ? `Line IGM: ${lineIgmShown(selectedIgm.lineIgmNumber)} / Item ${selectedIgm.itemNumber}` : 'Line IGM no. not received'}
                        </span>
                      </div>
                      <p className="text-xs text-[#A8A299]">
                        Agent Origin: <strong className="text-[#F4EFE6]">{cleanIgmAgent(selectedIgm.agentOrigin) || '—'}</strong> &bull; ETA: <strong className="text-sky-400">{etaValue || 'Not known yet'}</strong> &bull; Lines matched: <span className="text-emerald-400 font-bold">{computeRecordMetrics(selectedIgm).matchPercentage}% ({computeRecordMetrics(selectedIgm).matchedCount} of {selectedIgm.consignments.length} lines)</span>
                      </p>
                    </>
                  );
                })()}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => setActivePrintDoc({ type: 'IGM', data: igmPrintData(selectedIgm) })}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs shadow-sm"
              >
                <span>Print IGM</span>
              </button>
              <button
                type="button"
                onClick={() => downloadIgmCsv(igmPrintData(selectedIgm))}
                data-igm-csv
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] text-[#F4EFE6] font-bold text-xs"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Download IGM CSV</span>
              </button>
              <button
                onClick={() => handleSendNotices(selectedIgm)}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-sm"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Save arrival notice drafts (all lines)</span>
              </button>
            </div>
          </div>

          {/* Fix 9 C5: the carrier's IGM file, kept in Storage and opened in the preview */}
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-2" data-igm-file>
            <div className="flex items-center justify-between gap-3">
              <div>
                <span className="text-xs font-bold text-[#F4EFE6] block">Carrier IGM file{selectedIgm.igmNumber ? ` · IGM ${selectedIgm.igmNumber}` : ''}</span>
                <span className="text-[10px] text-[#A8A299]">{selectedIgm.attachedFile ? selectedIgm.attachedFile.fileName : 'No file attached yet (PDF, Excel or CSV).'}</span>
              </div>
              <FileUploadField
                module="igm"
                recordId={selectedIgm.id}
                label={selectedIgm.attachedFile ? 'Replace file' : 'Attach file'}
                allowed={['pdf', 'xlsx', 'xls', 'csv', 'png', 'jpg', 'jpeg']}
                onUploaded={ref => setIgmFile(selectedIgm.id, ref)}
              />
            </div>
            {selectedIgm.attachedFile && <FilePreview file={selectedIgm.attachedFile} height={320} compact />}
          </div>

          {/* Mismatch list: every line that does not agree with the MBL, HBL and container records */}
          {(() => {
            const mismatches = selectedIgm.consignments
              .map(c => ({ c, res: evaluateIgmConsignmentMatch(c, mbls, hbls) }))
              .filter(x => !x.res.matched);
            const weights = igmWeightProblems(selectedIgm.consignments, hbls as any); // Fix 14 T3
            if (mismatches.length === 0 && weights.length === 0) return null;
            return (
              <div className="bg-amber-950/30 border border-amber-800 rounded-xl p-4 space-y-1.5">
                <h3 className="text-xs font-bold text-amber-300 uppercase tracking-wider">
                  {mismatches.length > 0 ? `Mismatches (${mismatches.length} of ${selectedIgm.consignments.length} lines)` : 'Check the weights'}
                </h3>
                <ul className="text-[11px] text-amber-100/90 space-y-0.5 list-disc pl-4">
                  {weights.map(w => <li key={w} data-igm-weight>{w}</li>)}
                  {mismatches.map(({ c, res }) => (
                    <li key={c.id}>
                      <span className="font-mono font-bold">{c.hblNumber || '(no HBL)'}</span>
                      {c.containerNumber ? ` / ${c.containerNumber}` : ''}: {res.reason}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })()}

          {/* Consignments Table */}
          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden shadow-sm">
            <div className="px-4 py-3 border-b border-[#1C2D4A] flex justify-between items-center bg-[#16263F]/50">
              <h3 className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider">
                Inward Manifest Lines, one per box ({selectedIgm.consignments.length})
              </h3>
              <span className="text-[11px] text-[#A8A299]">
                Direct source for Delivery Order (DO) issuance
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0A1628] text-[#A8A299] border-b border-[#1C2D4A] font-semibold text-[11px]">
                  <tr>
                    <th className="p-3">Item / Sub-line</th>
                    <th className="p-3">HBL Number</th>
                    <th className="p-3">Consignee &amp; IEC Status</th>
                    <th className="p-3">Container &amp; Seal</th>
                    <th className="p-3">Cargo &amp; Weight</th>
                    <th className="p-3">Line Match</th>
                    <th className="p-3">Arrival Notice</th>
                    <th className="p-3 text-right">DO Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1C2D4A] text-[#F4EFE6]">
                  {selectedIgm.consignments.map((c, lineIdx) => {
                    const no = igmLineNumbers(selectedIgm.consignments)[lineIdx];
                    const pk = igmPackages(c);
                    return (
                    <React.Fragment key={c.id}>
                    <tr className="hover:bg-[#16263F]/50 transition-colors">
                      <td className="p-3 font-mono" data-igm-line-no>
                        <span className="font-bold text-[#F4EFE6]">{no.item} / {no.subLine}</span>
                        <button
                          type="button"
                          onClick={() => setOpenLineId(openLineId === c.id ? null : c.id)}
                          className="block mt-1 text-[10px] text-sky-300 hover:underline font-sans"
                          data-igm-line-edit
                        >
                          {openLineId === c.id ? 'Close particulars' : 'Line particulars'}
                        </button>
                      </td>
                      <td className="p-3 font-mono font-bold text-[#E88B2A]">
                        {c.hblNumber}
                        <span className="text-[10px] text-[#A8A299] block font-normal">MBL: {c.mblNumber}</span>
                      </td>

                      <td className="p-3">
                        <span className="font-semibold block">{c.consignee}</span>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          {/* Round 11 fix 1 (B7): flag only an empty or wrongly formatted IEC */}
                          {(() => {
                            const iec = checkIec(c.consigneeIec);
                            return !iec.flagged ? (
                              <span className="text-[10px] text-emerald-400 flex items-center gap-1">
                                <ShieldCheck className="w-3 h-3" /> IEC: {c.consigneeIec} (format OK)
                              </span>
                            ) : (
                              <span className="text-[10px] text-rose-400 font-bold flex items-center gap-1">
                                <ShieldAlert className="w-3 h-3" /> {iec.state === 'missing' ? 'IEC missing' : `IEC wrongly formatted (${c.consigneeIec})`}
                              </span>
                            );
                          })()}
                        </div>
                      </td>

                      <td className="p-3 font-mono">
                        <span className="font-bold">{c.containerNumber}</span> ({c.sizeType})
                        <span className="text-[10px] text-[#A8A299] block">Seal: {c.sealNumber}</span>
                      </td>

                      <td className="p-3">
                        <span className="block">{c.cargoDescription}</span>
                        <span className="text-[10px] font-mono text-[#A8A299]">
                          {c.grossWeightKg.toLocaleString()} KG &bull; {c.packageCount}
                        </span>
                      </td>

                      <td className="p-3">
                        {(() => {
                          const evalRes = evaluateIgmConsignmentMatch(c, mbls, hbls);
                          return evalRes.matched ? (
                            <span
                              title={evalRes.reason}
                              className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-950 text-emerald-300 border border-emerald-800 inline-block"
                            >
                              MATCHED
                            </span>
                          ) : (
                            <div className="space-y-0.5">
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-950 text-amber-300 border border-amber-800 inline-block">
                                DISCREPANCY
                              </span>
                              <span className="block text-[10px] text-amber-200/80">{evalRes.reason}</span>
                            </div>
                          );
                        })()}
                      </td>

                      <td className="p-3">
                        {isArrivalNoticeSentForHbl(c.hblNumber, arrivalNotices, c.arrivalNoticeSent) ? (
                          <span className="text-emerald-400 font-semibold text-[11px] flex items-center gap-1">
                            {/* Fix 11 I3: the notice was dispatched by a person (the channel is on the notice's own log) */}
                            <CheckCircle2 className="w-3.5 h-3.5" /> Notice sent
                          </span>
                        ) : (
                          <button
                            onClick={() => {
                              // Fix 11 I3: a message draft for this consignee only; nothing is sent from here
                              sendIgmArrivalNotices(selectedIgm.id, c.id);
                            }}
                            title="Saves a WhatsApp message draft for this consignee (no gateway is connected). Send the notice from the Arrival Notices screen."
                            className="px-2 py-1 rounded bg-[#16263F] hover:bg-[#1D3251] border border-[#26395A] text-xs font-semibold text-[#F4EFE6]"
                          >
                            Draft notice
                          </button>
                        )}
                      </td>

                      <td className="p-3 text-right">
                        {igmLineDoStatus(c, { shipments: shipments as any[], hbls: hbls as any[], deliveryOrders: deliveryOrders as any[] }) === 'Issued' ? (
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-teal-950 text-teal-300 border border-teal-800">
                            DO ISSUED
                          </span>
                        ) : (() => {
                          const doBlock = getIssueDoBlockReason(c, evaluateIgmConsignmentMatch(c, mbls, hbls));
                          return doBlock ? (
                            <span
                              title={doBlock}
                              className="inline-block max-w-[170px] text-[10px] leading-snug text-amber-300/90 text-right"
                            >
                              DO blocked: {doBlock}
                            </span>
                          ) : (
                          <button
                            onClick={() => {
                              // Fix 11 E1: open the DO form on this line's own job (its HBL is filled from the job)
                              const job = igmLineJob(c, shipments as any[], hbls as any[]);
                              if (!job) { showToast('error', 'No import job', `No import job has B/L ${c.hblNumber || c.mblNumber || '—'}. Create the import job first.`); return; }
                              setDoForJobId(String(job.id));
                            }}
                            className="px-2.5 py-1 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs shadow-sm"
                          >
                            Issue DO
                          </button>
                          );
                        })()}
                      </td>
                    </tr>
                    {openLineId === c.id && (
                      <tr className="bg-[#0A1628]" data-igm-particulars>
                        <td colSpan={8} className="p-3">
                          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-[11px]">
                            <label className="block">
                              <span className="text-[#A8A299] block mb-0.5">Cargo movement</span>
                              <select value={c.cargoMovement || ''} onChange={e => updateIgmConsignment(selectedIgm.id, c.id, { cargoMovement: e.target.value as any })} className="w-full bg-[#16263F] border border-[#26395A] rounded p-1.5 text-[#F4EFE6]">
                                <option value="">Not set</option>
                                {IGM_CARGO_MOVEMENT.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                              </select>
                              <span className="text-[9px] text-amber-300/80">{IGM_CODES_NOTE}</span>
                            </label>
                            <label className="block">
                              <span className="text-[#A8A299] block mb-0.5">Nature of cargo</span>
                              <select value={c.natureOfCargo || ''} onChange={e => updateIgmConsignment(selectedIgm.id, c.id, { natureOfCargo: e.target.value })} className="w-full bg-[#16263F] border border-[#26395A] rounded p-1.5 text-[#F4EFE6]">
                                <option value="">Not set</option>
                                {IGM_NATURE_OF_CARGO.map(o => <option key={o} value={o}>{o}</option>)}
                              </select>
                            </label>
                            {/* Fix 14 T3: what blocks the DO can be corrected here (it could only be typed when the line was first added) */}
                            {([
                              ['mblNumber', 'MBL number', c.mblNumber],
                              ['containerNumber', 'Container number', c.containerNumber],
                              ['sealNumber', 'Seal number', c.sealNumber],
                              ['consigneeIec', 'Consignee IEC', c.consigneeIec],
                              ['consigneeGstin', 'Consignee GSTIN', c.consigneeGstin],
                              ['grossWeightKg', 'Gross weight of this box (KG)', c.grossWeightKg ? String(c.grossWeightKg) : ''],
                            ] as const).map(([field, label, val]) => (
                              <label key={field} className="block">
                                <span className="text-[#A8A299] block mb-0.5">{label}</span>
                                <input
                                  type={field === 'grossWeightKg' ? 'number' : 'text'}
                                  min={0}
                                  defaultValue={val || ''}
                                  data-igm-field={field}
                                  onBlur={e => {
                                    const typed = e.target.value.trim().toUpperCase();
                                    if (typed === String(val || '')) return;
                                    const problem = field === 'containerNumber' && typed && !validateISO6346(typed).isValid ? `${typed} is not a valid container number (check digit).`
                                      : field === 'consigneeIec' && typed && checkIec(typed).flagged ? 'The IEC is 10 characters (the importer\'s PAN or its older 10-digit code).'
                                      : field === 'grossWeightKg' && typed && !(Number(typed) > 0) ? 'Type the weight in KG.' : '';
                                    if (problem) { showToast('error', `${label} not saved`, problem); e.target.value = String(val || ''); return; }
                                    updateIgmConsignment(selectedIgm.id, c.id, { [field]: field === 'grossWeightKg' ? Number(typed) || 0 : typed } as any);
                                  }}
                                  className="w-full bg-[#16263F] border border-[#26395A] rounded p-1.5 text-[#F4EFE6]"
                                />
                              </label>
                            ))}
                            {([
                              ['itemType', 'Item type', c.itemType],
                              ['finalDestination', 'Port of final destination', c.finalDestination],
                              ['cfsCode', 'CFS / ICD code', c.cfsCode],
                              ['packageKind', 'Kind of packages', pk.kind],
                            ] as const).map(([field, label, val]) => (
                              <label key={field} className="block">
                                <span className="text-[#A8A299] block mb-0.5">{label}</span>
                                <input
                                  type="text"
                                  defaultValue={val || ''}
                                  onBlur={e => { if (e.target.value.trim() !== String(val || '')) updateIgmConsignment(selectedIgm.id, c.id, { [field]: e.target.value.trim() } as any); }}
                                  className="w-full bg-[#16263F] border border-[#26395A] rounded p-1.5 text-[#F4EFE6]"
                                />
                              </label>
                            ))}
                            <label className="block">
                              <span className="text-[#A8A299] block mb-0.5">Number of packages</span>
                              <input
                                type="number"
                                min={0}
                                defaultValue={pk.number || ''}
                                onBlur={e => { const n = Number(e.target.value) || 0; if (n !== pk.number) updateIgmConsignment(selectedIgm.id, c.id, { packagesNumber: n || undefined }); }}
                                className="w-full bg-[#16263F] border border-[#26395A] rounded p-1.5 text-[#F4EFE6]"
                              />
                            </label>
                            <label className="block col-span-2 md:col-span-1">
                              <span className="text-[#A8A299] block mb-0.5">Marks and numbers</span>
                              <textarea
                                rows={2}
                                defaultValue={c.marks || ''}
                                onBlur={e => { if (e.target.value.trim() !== (c.marks || '')) updateIgmConsignment(selectedIgm.id, c.id, { marks: e.target.value.trim() }); }}
                                className="w-full bg-[#16263F] border border-[#26395A] rounded p-1.5 text-[#F4EFE6]"
                              />
                            </label>
                          </div>
                          <p className="text-[10px] text-[#6E6A64] mt-2">Saved as you leave each box. Printed on the IGM (DRAFT) and in the IGM CSV.</p>
                        </td>
                      </tr>
                    )}
                    </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        /* Screen 1: Inbound Vessels Grid */
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#0F1D33] border border-[#26395A] rounded-xl p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-[#F4EFE6] uppercase tracking-wider">
                {onlyNext30Days
                  ? `Expected inbound vessels${homePortName ? ' at ' + homePortName : ''} (next 30 days)`
                  : `All inbound vessels${homePortName ? ' at ' + homePortName : ''}`}
              </span>
              <button
                type="button"
                onClick={() => setOnlyNext30Days(v => !v)}
                className={`px-2 py-0.5 rounded text-[10px] font-bold border transition-colors ${
                  onlyNext30Days
                    ? 'bg-sky-950 text-sky-300 border-sky-700'
                    : 'bg-[#16263F] text-[#A8A299] border-[#26395A]'
                }`}
              >
                {onlyNext30Days ? 'Next 30d Active (Show All)' : 'Showing All (Filter Next 30d)'}
              </button>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#A8A299]" />
              <input
                type="text"
                placeholder="Search vessel or agent..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full sm:w-64 pl-9 pr-3 py-1.5 text-xs bg-[#16263F] border border-[#26395A] rounded-lg text-[#F4EFE6] placeholder-[#6E6A64] focus:outline-none focus:border-[#E88B2A]"
              />
            </div>
          </div>

          {/* Fix 11 B12: import jobs not yet on an IGM are SUGGESTED here; nothing is created until "Add" is clicked */}
          {suggestedIgmJobs.length > 0 && (
            <div data-igm-suggested className="bg-[#0F1D33] border border-dashed border-[#26395A] rounded-xl p-3 space-y-2">
              <p className="text-[11px] font-bold text-[#F4EFE6]">Suggested from import jobs ({suggestedIgmJobs.length}) <span className="font-normal text-[#A8A299]">— not on an IGM yet. Add puts every box of the job on the IGM of its vessel and voyage.</span></p>
              {suggestedIgmJobs.map(job => (
                <div key={job.id} className="flex flex-wrap items-center justify-between gap-2 text-xs border-t border-[#1C2D4A] pt-2">
                  <span className="text-[#F4EFE6]">
                    <span className="font-mono font-bold">{job.id}</span> · {job.vesselName || '—'} {job.voyageNumber || ''} · {(job.containers || []).length || 1} {(job.containers || []).length > 1 ? 'boxes' : 'box'} · ETA {job.eta ? formatDateStandard(job.eta) : '—'}
                    <span className="ml-2 px-1.5 py-0.5 rounded bg-[#1C2D4A] text-[10px] text-[#A8A299]">Suggested</span>
                  </span>
                  <button type="button" {...moduleEditButtonProps(currentUser, 'import_manifest', 'the import manifest (IGM)')} onClick={() => { void addSuggestedIgmLine(job.id); }}
                    className="px-2.5 py-1 rounded border border-[#E88B2A]/50 text-[#E88B2A] font-bold hover:bg-[#E88B2A]/10 disabled:opacity-40 disabled:cursor-not-allowed">Add</button>
                </div>
              ))}
            </div>
          )}

          <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0A1628] text-[#A8A299] border-b border-[#1C2D4A] font-semibold text-[11px]">
                  <tr>
                    <th className="p-3.5">Vessel / Voyage</th>
                    <th className="p-3.5">Origin Agent</th>
                    <th className="p-3.5">ETA{homePortName ? ` ${homePortName}` : ''}</th>
                    <th className="p-3.5">HBLs Received</th>
                    <th className="p-3.5">Line IGM No.</th>
                    <th className="p-3.5 text-center">Reconciliation</th>
                    <th className="p-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1C2D4A] text-[#F4EFE6]">
                  {filteredRecords.length === 0 && (
                    <tr data-igm-empty>
                      <td colSpan={7} className="p-8 text-center text-xs text-[#A8A299]">
                        {enrichedRecords.length === 0
                          ? 'No data yet. Add an inward manifest with "Upload Agent Manifest" (paste it, or add the line by hand from a saved import job).'
                          : 'No inbound vessels match this filter. Use "Show All" to see every inward manifest.'}
                      </td>
                    </tr>
                  )}
                  {vesselGroups.map(group => (
                    <React.Fragment key={group.key}>
                    {group.records.length > 1 && (
                      <tr className="bg-[#0A1628]/60" data-igm-vessel-group>
                        <td colSpan={7} className="px-3.5 py-2 text-[11px] text-[#A8A299]">
                          <span className="font-bold text-[#F4EFE6] font-mono">{group.label}</span>
                          <span className="ml-2">· {group.records.length} line-IGM filings on this vessel</span>
                        </td>
                      </tr>
                    )}
                    {group.records.map(record => (
                    <tr key={record.id} className="hover:bg-[#16263F]/50 transition-colors">
                      <td className={`p-3.5${group.records.length > 1 ? ' pl-6' : ''}`}>
                        <span className="font-bold text-[#F4EFE6] font-mono block">
                          {cleanIgmRecordText(record).vesselVoyage}
                        </span>
                        <span className="text-[10px] text-[#A8A299] block">{cleanIgmRecordText(record).vesselName}</span>
                      </td>

                      <td className="p-3.5 text-[#A8A299]">
                        <span className="font-medium text-[#F4EFE6] block">{cleanIgmRecordText(record).agentOrigin || '—'}</span>
                        {cleanIgmRecordText(record).agentMissing && <span className="text-[10px] text-amber-300 block" data-igm-agent-warning>Origin agent not entered</span>}
                      </td>

                      <td className="p-3.5 font-mono">
                        <span className="font-bold text-sky-400">{etaTextOf(record) || 'Not known yet'}</span>
                        {inboundStateOf(record) === 'eta-passed' && <span className="text-[10px] text-amber-300 block font-sans" data-igm-eta-passed>{ETA_PASSED_LABEL}</span>}
                        {/* D2: import CSN deadline (ETA − 72 h) */}
                        {(() => {
                          const badge = csnDueBadge(etaIsoOf(record), true, getToday());
                          if (!badge) return null;
                          return <span className={`text-[10px] block font-sans font-semibold ${badge.state === 'overdue' ? 'text-rose-300' : badge.state === 'soon' ? 'text-amber-300' : 'text-[#A8A299]'}`} data-igm-csn-due>{badge.text}</span>;
                        })()}
                      </td>

                      <td className="p-3.5 font-mono">
                        <span className="font-bold text-[#E88B2A]">{record.hblCount}</span> {record.hblCount === 1 ? 'HBL' : 'HBLs'}
                      </td>

                      <td className="p-3.5 font-mono">
                        <span className="text-[#F4EFE6] font-semibold">{lineIgmShown(record.lineIgmNumber) || 'Not received'}</span>
                        <span className="text-[10px] text-[#A8A299] block">{record.igmNumber ? `IGM ${record.igmNumber}` : `Item: ${record.itemNumber}`}</span>
                      </td>

                      <td className="p-3.5 text-center">
                        <div className="inline-flex items-center gap-1.5">
                          <span className={`font-mono font-bold text-xs ${
                            record.matchPercentage >= 90 ? 'text-emerald-400' : 'text-amber-400'
                          }`}>
                            {record.matchPercentage}%
                          </span>
                          <span className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase ${
                            record.status === 'Reconciled'
                              ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                              : 'bg-amber-950 text-amber-300 border border-amber-800'
                          }`}>
                            {record.status}
                          </span>
                        </div>
                      </td>

                      <td className="p-3.5 text-right">
                        <button
                          onClick={() => setSelectedIgm(record)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs transition-colors shadow-sm"
                        >
                          <span>Review &amp; Notices</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                    ))}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
