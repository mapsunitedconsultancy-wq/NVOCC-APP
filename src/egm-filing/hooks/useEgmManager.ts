import { sailingKey } from '../../lib/sailingKey';
import { newRecordId } from '../../lib/recordIds';
import { useState, useMemo, useEffect } from 'react';
import { EgmFiling, EgmAmendment, EgmConsignmentDetail, NewManifestPayload } from '../types';
import { Sailing } from '../../types';
import { formatDateDMY } from '../../utils/systemClock';
import { INITIAL_EGM_FILINGS, MOCK_EGM_CONSIGNMENTS } from '../data/mockEgmData';
import { downloadIcegateCsv, calculateDeadlineInfo, icegatePortWarnings } from '../utils/icegateExport';
import { sailedDateProblem } from '../../lib/manifestDocs';
import { EgmLine } from '../utils/egmLines';

export interface UseEgmManagerOptions {
  initialFilings?: EgmFiling[];
  initialConsignments?: Record<string, EgmConsignmentDetail>;
  sailings?: Sailing[];
  currentUser?: { name: string; title: string };
  onToast?: (type: 'success' | 'error' | 'warning' | 'info', title: string, desc?: string) => void;
  onFilingsChange?: (filings: EgmFiling[]) => void;
  /** Fix 11 B6: gets the EGM number from the server (never a browser counter). Without it no number is saved. */
  requestNumber?: (docDateIso: string) => Promise<{ ok: true; number: string } | { ok: false; error: string; offline?: boolean }>;
  /** Fix 11 D12: after an EGM is recorded as filed: the EGM number goes on its jobs and the sailing becomes MANIFESTED */
  onFiled?: (filing: EgmFiling, overrideReason?: string) => void;
}

export function useEgmManager(options: UseEgmManagerOptions = {}) {
  const {
    initialFilings = INITIAL_EGM_FILINGS,
    initialConsignments = MOCK_EGM_CONSIGNMENTS,
    sailings = [],
    currentUser = { name: 'Operations Officer', title: 'Senior Manifest Specialist' },
    onToast,
    onFilingsChange
  } = options;

  const [rawFilings, setRawFilings] = useState<EgmFiling[]>(initialFilings);

  useEffect(() => {
    if (options.initialFilings) {
      setRawFilings(options.initialFilings);
    }
  }, [options.initialFilings]);

  // G1: Always derive voyage ETD/ATD from vessel_voyages (`sailings`) when linked & evaluate deadline in IST
  const filings = useMemo(() => {
    const norm = (v?: string) => (v || '').trim().toUpperCase();
    return rawFilings.map(f => {
      const matchedSailing = sailings.find(
        s => norm(s.vesselName) === norm(f.vesselName) && norm(s.voyageNo) === norm(f.voyageNumber)
      );
      // A vessel that has not sailed yet (ETD in the future, no ATD) has no sailed date: keep the filing's own.
      const sailingDate = matchedSailing ? (matchedSailing.atd || matchedSailing.etd) : '';
      const sailingDateStr = sailingDate ? formatDateDMY(sailingDate) : '';
      const effectiveSailedDate =
        sailingDateStr && (matchedSailing?.atd || !sailedDateProblem(sailingDateStr))
          ? sailingDateStr
          : f.sailedDate;

      if (f.status !== 'Draft') {
        return { ...f, sailedDate: effectiveSailedDate, hoursRemaining: 0, isDeadlineUrgent: false, isOverdue: false };
      }
      const liveDeadline = calculateDeadlineInfo(effectiveSailedDate);
      return {
        ...f,
        sailedDate: effectiveSailedDate,
        filingDeadline: liveDeadline.deadlineStr,
        hoursRemaining: liveDeadline.hoursRemaining,
        isDeadlineUrgent: liveDeadline.isUrgent,
        isOverdue: liveDeadline.isOverdue,
      };
    });
  }, [rawFilings, sailings]);

  const setFilings = setRawFilings;
  const [consignments, setConsignments] = useState<Record<string, EgmConsignmentDetail>>(initialConsignments);
  const [selectedFilingId, setSelectedFilingId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'pending' | 'filed' | 'amendments'>('pending');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals state
  const [showIemModal, setShowIemModal] = useState(false);
  const [showAmendModal, setShowAmendModal] = useState(false);
  const [showNewManifestModal, setShowNewManifestModal] = useState(false);

  // Selected Filing
  const selectedFiling = useMemo(() => {
    return filings.find(f => f.id === selectedFilingId) || null;
  }, [filings, selectedFilingId]);

  // KPIs (Urgent <48h excludes already-overdue rows; Overdue tracked separately)
  const pendingCount = useMemo(() => filings.filter(f => f.status === 'Draft').length, [filings]);
  const overdueCount = useMemo(
    () => filings.filter(f => f.status === 'Draft' && f.isOverdue).length,
    [filings]
  );
  const urgentCount = useMemo(
    () => filings.filter(f => f.status === 'Draft' && !f.isOverdue && f.isDeadlineUrgent).length,
    [filings]
  );
  const filedCount = useMemo(() => filings.filter(f => f.status === 'Filed').length, [filings]);
  const amendedCount = useMemo(() => filings.filter(f => f.status === 'Amended').length, [filings]);

  // Filtered List
  const filteredFilings = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return filings.filter(f => {
      const matchSearch =
        f.vesselVoyage.toLowerCase().includes(q) ||
        f.pol.toLowerCase().includes(q) ||
        f.pod.toLowerCase().includes(q) ||
        f.carrierName.toLowerCase().includes(q) ||
        (f.iemNumber && f.iemNumber.toLowerCase().includes(q));

      if (!matchSearch) return false;
      if (activeTab === 'pending') return f.status === 'Draft';
      if (activeTab === 'filed') return f.status === 'Filed';
      if (activeTab === 'amendments') return f.status === 'Amended';
      return true;
    });
  }, [filings, activeTab, searchQuery]);

  // Action: Add new manifest
  const addNewManifest = async (payload: NewManifestPayload): Promise<EgmFiling | null> => {
    // Round 11 fix 1 (B5): a vessel cannot have sailed in the future.
    const dateProblem = sailedDateProblem(payload.sailedDate);
    if (dateProblem) {
      onToast?.('error', 'Sailed Date Refused', dateProblem);
      return null;
    }
    // Fix 11 D12: one EGM per vessel + voyage. A second one is not made; the existing one is opened instead.
    const key = sailingKey(payload.vesselName, payload.voyageNumber);
    const existing = rawFilings.find(f => !(f as any).deletedAt && sailingKey(f.vesselName, f.voyageNumber) === key);
    if (existing) {
      onToast?.('warning', 'EGM already exists', `${existing.egmNumber || existing.vesselVoyage} is already made for this voyage. It is opened for you.`);
      return existing;
    }
    let egmNumber: string | undefined;
    if (options.requestNumber) {
      const n = await options.requestNumber(new Date().toISOString().slice(0, 10));
      if (!n.ok) {
        onToast?.('error', 'EGM not made', n.offline ? "Couldn't get an EGM number from the server. Nothing was saved; try again when you're online." : n.error);
        return null;
      }
      egmNumber = n.number;
    }
    const deadline = calculateDeadlineInfo(payload.sailedDate);
    const newFiling: EgmFiling = {
      id: newRecordId('egm'),
      ...(egmNumber ? { egmNumber } : {}),
      vesselVoyage: `${payload.vesselName.toUpperCase()} / ${payload.voyageNumber.toUpperCase()}`,
      vesselName: payload.vesselName.toUpperCase(),
      voyageNumber: payload.voyageNumber.toUpperCase(),
      carrierName: payload.carrierName,
      pol: payload.pol,
      pod: payload.pod,
      sailedDate: payload.sailedDate,
      filingDeadline: deadline.deadlineStr,
      hblCount: payload.hblList.length,
      containerCount: payload.containerCount,
      totalGrossWtKg: payload.totalGrossWtKg,
      status: 'Draft',
      isDeadlineUrgent: deadline.isUrgent,
      hoursRemaining: deadline.hoursRemaining,
      hblList: payload.hblList,
      imoNumber: payload.imoNumber,
      flag: payload.flag,
      berth: payload.berth,
      amendments: []
    };

    setFilings(prev => {
      const updated = [newFiling, ...prev];
      onFilingsChange?.(updated);
      return updated;
    });
    onToast?.('success', 'New Vessel Manifest Created', `Manifest for ${newFiling.vesselVoyage} queued for ICEGATE filing.`);
    return newFiling;
  };

  // Action: File EGM with ICEGATE IEM acknowledgment number
  const fileWithIem = (filingId: string, iemNumber: string, overrideReason?: string) => {
    const now = new Date();
    const target = rawFilings.find(f => f.id === filingId);
    const formattedDate = `${String(now.getDate()).padStart(2, '0')}-${String(now.getMonth() + 1).padStart(2, '0')}-${now.getFullYear()} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    setFilings(prev => {
      const updated = prev.map(f => {
        if (f.id === filingId) {
          return {
            ...f,
            status: 'Filed' as const,
            iemNumber,
            filedAt: formattedDate,
            filedBy: `${currentUser.name} (${currentUser.title})`,
            isDeadlineUrgent: false,
            hoursRemaining: 0
          };
        }
        return f;
      });
      onFilingsChange?.(updated);
      return updated;
    });

    if (target) options.onFiled?.({ ...target, status: 'Filed', iemNumber, filedAt: formattedDate }, overrideReason);
    onToast?.('success', 'EGM recorded as filed', `IEM acknowledgement ${iemNumber} saved${overrideReason ? ' (filed with open problems; reason in the Audit Log)' : ''}.`);
  };

  // Action: File Supplementary Amendment
  const fileSupplementaryAmendment = (
    filingId: string,
    params: {
      reasonCode: string;
      reasonDescription: string;
      newTotalGrossWtKg?: number;
    }
  ) => {
    const now = new Date();
    const filedAt = `${String(now.getDate()).padStart(2, '0')}-${String(now.getMonth() + 1).padStart(2, '0')}-${now.getFullYear()}`;

    setFilings(prev => {
      const updated = prev.map(f => {
        if (f.id === filingId) {
          const priorWt = f.totalGrossWtKg;
          const newWt = params.newTotalGrossWtKg ?? priorWt;

          const amendment: EgmAmendment = {
            id: `amend-${Date.now()}`,
            filedAt,
            priorValues: { totalGrossWtKg: priorWt },
            newValues: { totalGrossWtKg: newWt },
            reasonCode: params.reasonCode,
            reasonDescription: params.reasonDescription,
            approvedBy: `${currentUser.name} (${currentUser.title})`
          };

          return {
            ...f,
            status: 'Amended' as const,
            totalGrossWtKg: newWt,
            amendments: [amendment, ...f.amendments]
          };
        }
        return f;
      });
      onFilingsChange?.(updated);
      return updated;
    });

    onToast?.('success', 'Supplementary EGM Generated', `Amendment under code ${params.reasonCode} queued for customs review.`);
  };

  // Action: Quick Export CSV
  const exportCsv = (filing: EgmFiling, lines?: EgmLine[]) => {
    try {
      const filename = downloadIcegateCsv(filing, consignments, lines);
      const warn = icegatePortWarnings(filing);
      if (warn.length > 0) onToast?.('warning', 'ICEGATE CSV Exported with blanks', `${filename}: ${warn.join(' ')}`);
      else onToast?.('success', 'ICEGATE CSV Exported', `Generated compliant flat file: ${filename}`);
    } catch (err: any) {
      onToast?.('error', 'Export Failed', err?.message || 'Could not generate CSV flat file');
    }
  };

  return {
    filings,
    consignments,
    selectedFiling,
    selectedFilingId,
    setSelectedFilingId,
    activeTab,
    setActiveTab,
    searchQuery,
    setSearchQuery,
    filteredFilings,
    pendingCount,
    overdueCount,
    urgentCount,
    filedCount,
    amendedCount,
    // Modals
    showIemModal,
    setShowIemModal,
    showAmendModal,
    setShowAmendModal,
    showNewManifestModal,
    setShowNewManifestModal,
    // Operations
    addNewManifest,
    fileWithIem,
    fileSupplementaryAmendment,
    exportCsv
  };
}
