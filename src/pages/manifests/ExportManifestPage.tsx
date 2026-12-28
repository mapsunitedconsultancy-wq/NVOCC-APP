import { getSystemDateISO } from '../../utils/systemClock';
import React from 'react';
import { useApp } from '../../context/AppContext';
import { EgmFilingModule } from '../../egm-filing';
import { EgmFiling, EgmConsignmentDetail } from '../../egm-filing/types';
import { isNewTenantWorkspace } from '../../lib/tenantWorkspace';
import { egmTotals, egmVgmCoverage, egmCompleteness, resolveEgmLines } from '../../egm-filing/utils/egmLines';
import { egmAuditEntries } from '../../lib/egmAudit';
import { exportSailingOptions } from '../../lib/sailingKind';

/**
 * Round 11b: wires the EGM module to the print modal. Every manifest line is
 * read from the company's own real HBLs / jobs — never from a hardcoded
 * demo row.
 *
 * Round 11 fix 1: the builder screen and the print use the SAME resolved lines
 * (egmLines.ts), so a line shows the same weight/container/seal in both, and the
 * "all containers SOLAS VGM certified" wording is only printed when every container
 * on the EGM has an accepted VGM.
 */
export const ExportManifestPage: React.FC = () => {
  const {
    egmFilings,
    setEgmFilings,
    addAuditLog,
    sailings,
    showToast,
    currentUser,
    hbls,
    shipments,
    vgmDeclarations,
    chaJobs,
    firmDetails,
    setActivePrintDoc,
    viewParam,
    requestDocNumber,
    recordEgmFiled,
  } = useApp();

  const lineSource = { hbls, shipments, vgmDeclarations, chaJobs };
  // B15: the EGM picker offers only export voyages from the company's load ports (no import / POL-missing sailings).
  const exportSailings = exportSailingOptions(sailings, shipments);
  // G6: the Sailing Hub opens this desk with "voyage:<sailing id>"
  const focusSailing = viewParam?.startsWith('voyage:') ? sailings.find(sl => sl.id === viewParam.slice('voyage:'.length)) : undefined;

  const handlePrintEgm = (filing: EgmFiling, consignments: Record<string, EgmConsignmentDetail>) => {
    const lines = resolveEgmLines(filing, consignments, lineSource);
    const coverage = egmVgmCoverage(lines, vgmDeclarations);
    const totals = egmTotals(lines);
    const norm = (v?: string) => (v || '').trim().toUpperCase();
    const sailing = sailings.find(sl => norm(sl.vesselName) === norm(filing.vesselName) && norm(sl.voyageNo) === norm(filing.voyageNumber));
    const polCode = (filing.pol.match(/\(([A-Z]{5})\)/) || [])[1] || '';
    const podCode = (filing.pod.match(/\(([A-Z]{5})\)/) || [])[1] || '';

    setActivePrintDoc({
      type: 'EGM',
      data: {
        // Fix 11 B6: the EGM number saved on the filing (never EGM/<id>, never serial 1 for every voyage)
        egmNumber: filing.egmNumber || undefined,
        carrierName: filing.carrierName,
        vesselName: filing.vesselName,
        voyageNumber: filing.voyageNumber,
        imoNumber: filing.imoNumber || sailing?.imoNumber || '',
        flag: filing.flag || sailing?.flag || '',
        berth: filing.berth || sailing?.berth || '',
        sailedDate: filing.sailedDate,
        filingDeadline: filing.filingDeadline,
        polCode,
        polName: filing.pol,
        podCode,
        podName: filing.pod,
        nextPort: filing.pod,
        chaLicense: (firmDetails as any)?.customsBrokerLicence || '',
        lines,
        totals,
        // Fix 9 D8: "ICEGATE Flat File Ready" only when every export job of the voyage is on the EGM and every line is complete
        fileReady: egmCompleteness(filing, lines, lineSource).ready,
        allVgmAccepted: coverage.allAccepted,
        vgmMissing: coverage.missing,
        iemNumber: filing.iemNumber,
        status: filing.status,
        filedAt: filing.filedAt,
      },
    });
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-150">
      <EgmFilingModule
        initialFilings={egmFilings}
        initialConsignments={isNewTenantWorkspace() ? {} : undefined}
        sailings={exportSailings}
        lineSource={lineSource}
        focusVoyage={focusSailing ? { vesselName: focusSailing.vesselName, voyageNo: focusSailing.voyageNo } : undefined}
        currentUser={currentUser ? { name: currentUser.name, title: currentUser.role } : undefined}
        onFilingsChange={updated => {
          // Every draft / filing / amendment is written to the audit log with the user and time
          egmAuditEntries(egmFilings, updated).forEach(e =>
            addAuditLog(e.action, 'EGM', e.entityId, e.details, undefined, undefined, e.eventId)
          );
          setEgmFilings(updated);
        }}
        onToast={(type, title, desc) => showToast(type, title, desc)}
        requestNumber={async dateIso => {
          const n = await requestDocNumber('EGM', dateIso);
          return n.ok ? { ok: true as const, number: n.number } : { ok: false as const, error: n.error, offline: n.offline };
        }}
        onPrintEgm={handlePrintEgm}
        onFiled={async (filing, overrideReason) => {
          // Fix 11 D12 / B6: an EGM made offline has no number yet: it gets its number from the server now
          let egmNumber = filing.egmNumber;
          if (!egmNumber) {
            const n = await requestDocNumber('EGM', getSystemDateISO());
            if (n.ok) {
              egmNumber = n.number;
              setEgmFilings(prev => prev.map(f => (f.id === filing.id ? { ...f, egmNumber } : f)));
            } else {
              showToast('warning', 'EGM number not given', `${n.error} The jobs get the EGM number once it is issued.`);
            }
          }
          recordEgmFiled({ ...filing, egmNumber }, overrideReason);
        }}
      />
    </div>
  );
};
