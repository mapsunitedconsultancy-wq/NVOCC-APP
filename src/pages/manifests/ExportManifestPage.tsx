import React from 'react';
import { useApp } from '../../context/AppContext';
import { EgmFilingModule } from '../../egm-filing';
import { EgmFiling, EgmConsignmentDetail } from '../../egm-filing/types';

/**
 * Round 11b: wires the EGM module to the print modal. Every manifest line is
 * read from the company's own real HBLs / jobs — never from a hardcoded
 * demo row.
 */
export const ExportManifestPage: React.FC = () => {
  const {
    egmFilings,
    setEgmFilings,
    sailings,
    showToast,
    currentUser,
    hbls,
    shipments,
    vgmDeclarations,
    setActivePrintDoc,
  } = useApp();

  const handlePrintEgm = (filing: EgmFiling, consignments: Record<string, EgmConsignmentDetail>) => {
    const lines = filing.hblList.map((hblNo) => {
      const detail = consignments[hblNo];
      const hbl = hbls.find(h => h.hblNumber === hblNo);
      const ship = shipments.find(s => s.id === hbl?.shipmentId || s.hblNo === hblNo);
      const container = detail?.containers?.[0] || hbl?.containers?.[0] || ship?.containers?.[0];
      const sbNumber = (hbl as any)?.shippingBillNo || (hbl as any)?.shippingBill?.sbNo || (ship as any)?.shippingBillNo || '';
      const leoDate = (hbl as any)?.shippingBill?.leoDate || (hbl as any)?.leoDate || (ship as any)?.leoDate || '';
      const isDg = Boolean((hbl as any)?.isDg || (ship as any)?.isDg || (hbl as any)?.unNumber);
      const containerNumber = (container as any)?.containerNumber || '';
      const vgmForContainer = vgmDeclarations.find(v => v.containerNumber === containerNumber);
      const vgmOk = vgmForContainer?.status === 'Acknowledged' || vgmForContainer?.status === 'Verified' || vgmForContainer?.status === 'Submitted to Line';
      return {
        hblNumber: hblNo,
        shipperName: detail?.shipperName || hbl?.shipperName || ship?.shipperName || '',
        consigneeName: detail?.consigneeName || (hbl as any)?.consigneeName || ship?.consigneeName || '',
        containerNumber,
        sealNumber: (container as any)?.sealNumber || '',
        sizeType: (container as any)?.sizeType || (container as any)?.equipmentType || '',
        grossWeightKg: detail?.grossWeightKg ?? (hbl as any)?.grossWeightKg ?? (ship as any)?.grossWeight ?? 0,
        cargoDescription: detail?.cargoDescription || (hbl as any)?.cargoDescription || (ship as any)?.commodity || '',
        hsCode: (hbl as any)?.hsCode || (ship as any)?.hsCode || '',
        sbNumber,
        leoDate,
        isDg,
        vgmAccepted: Boolean(vgmOk),
      };
    });

    const allVgmAccepted = lines.length > 0 && lines.every(l => l.vgmAccepted);
    const polCode = (filing.pol.match(/\(([A-Z]{5})\)/) || [])[1] || '';
    const podCode = (filing.pod.match(/\(([A-Z]{5})\)/) || [])[1] || '';

    setActivePrintDoc({
      type: 'EGM',
      data: {
        egmNumber: filing.iemNumber ? `EGM/${filing.id}` : undefined,
        serial: 1,
        carrierName: filing.carrierName,
        vesselName: filing.vesselName,
        voyageNumber: filing.voyageNumber,
        sailedDate: filing.sailedDate,
        filingDeadline: filing.filingDeadline,
        polCode,
        polName: filing.pol,
        podCode,
        podName: filing.pod,
        nextPort: filing.pod,
        lines,
        allVgmAccepted,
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
        sailings={sailings}
        currentUser={currentUser ? { name: currentUser.name, title: currentUser.role } : undefined}
        onFilingsChange={updated => setEgmFilings(updated)}
        onToast={(type, title, desc) => showToast(type, title, desc)}
        onPrintEgm={handlePrintEgm}
      />
    </div>
  );
};
