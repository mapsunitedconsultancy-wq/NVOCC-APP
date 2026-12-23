import jsPdfDefault, { jsPDF as jsPdfNamed, type jsPDF as JsPDFInstance } from 'jspdf';
import type { DgdCargoRow, DgdPrintModel } from './dgdModel';

const JsPdfCtor = (
  typeof jsPdfNamed === 'function'
    ? jsPdfNamed
    : (jsPdfDefault as unknown as { jsPDF?: typeof jsPdfNamed })?.jsPDF || jsPdfDefault
) as typeof jsPdfNamed;

const NAVY: [number, number, number] = [11, 31, 58];       // #0B1F3A
const ORANGE: [number, number, number] = [232, 139, 42];   // #E88B2A
const SLATE_BG: [number, number, number] = [237, 242, 247]; // #EDF2F7
const BORDER: [number, number, number] = [148, 163, 184];  // #94A3B8
const DARK_INK: [number, number, number] = [15, 23, 42];   // #0F172A
const MUTED: [number, number, number] = [100, 116, 139];   // #64748B
const LIGHT_MUTED: [number, number, number] = [203, 213, 225];
const RED: [number, number, number] = [185, 28, 28];       // #B91C1C

async function resolveLogoDataUrl(url: string): Promise<{ dataUrl: string; format: 'PNG' | 'JPEG' } | null> {
  const src = String(url || '').trim();
  if (!src || typeof window === 'undefined' || typeof Image === 'undefined') return null;
  if (src.startsWith('data:image/png')) return { dataUrl: src, format: 'PNG' };
  if (src.startsWith('data:image/jpeg') || src.startsWith('data:image/jpg')) return { dataUrl: src, format: 'JPEG' };
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = img.naturalWidth || 200;
        c.height = img.naturalHeight || 200;
        const ctx = c.getContext('2d');
        if (!ctx) return resolve(null);
        ctx.drawImage(img, 0, 0);
        resolve({ dataUrl: c.toDataURL('image/png'), format: 'PNG' });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawBoxBadgeAndTitle(
  pdf: JsPDFInstance,
  x: number,
  y: number,
  no: number | string,
  title: string,
  titleColor: [number, number, number] = NAVY
) {
  pdf.setFillColor(...ORANGE);
  pdf.roundedRect(x, y, 3.6, 3.6, 0.5, 0.5, 'F');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(6.5);
  pdf.setTextColor(255, 255, 255);
  pdf.text(String(no), x + 1.8, y + 2.55, { align: 'center' });

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(6.6);
  pdf.setTextColor(...titleColor);
  pdf.text(title, x + 5.0, y + 2.55);
}

function fmtNum(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '';
  return Number.isInteger(n) ? n.toLocaleString('en-IN') : n.toFixed(1);
}

/**
 * Generates an A4 portrait PDF replicating MAPS-IMDG-DG-DECLARATION-FORMAT.pdf (Boxes 1–15).
 * Paginates Box 7 into 5 DG rows per page, adding continuation pages automatically.
 */
export async function buildDgdFormatPdfDoc(model: DgdPrintModel): Promise<JsPDFInstance> {
  const pdf = new JsPdfCtor({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = pdf.internal.pageSize.getWidth(); // 210
  const margin = 9;
  const contentW = pageW - margin * 2; // 192
  const logoImg = await resolveLogoDataUrl(model.logoUrl);

  const pageRowsList = model.pages.length > 0 ? model.pages : [[]];
  const totalPages = pageRowsList.length;

  pageRowsList.forEach((rows: DgdCargoRow[], pageIdx: number) => {
    if (pageIdx > 0) pdf.addPage();

    // 1. Navy Top Banner (full width edge-to-edge)
    const bannerH = 22.5;
    pdf.setFillColor(...NAVY);
    pdf.rect(0, 0, pageW, bannerH, 'F');

    // Logo box (left)
    const logoX = margin;
    const logoY = 3.8;
    const logoW = 16;
    const logoH = 14.5;
    pdf.setDrawColor(100, 125, 158);
    pdf.setLineWidth(0.35);
    pdf.roundedRect(logoX, logoY, logoW, logoH, 1.2, 1.2, 'S');
    if (logoImg) {
      try {
        pdf.setFillColor(255, 255, 255);
        pdf.roundedRect(logoX + 0.6, logoY + 0.6, logoW - 1.2, logoH - 1.2, 0.8, 0.8, 'F');
        pdf.addImage(logoImg.dataUrl, logoImg.format, logoX + 1.2, logoY + 1.2, logoW - 2.4, logoH - 2.4);
      } catch {
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7);
        pdf.setTextColor(...LIGHT_MUTED);
        pdf.text('LOGO', logoX + logoW / 2, logoY + logoH / 2 + 1, { align: 'center' });
      }
    } else if (model.isBlankTemplate) {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(7);
      pdf.setTextColor(...LIGHT_MUTED);
      pdf.text('LOGO', logoX + logoW / 2, logoY + logoH / 2 + 1, { align: 'center' });
    } else if (model.companyName) {
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8.5);
      pdf.setTextColor(255, 255, 255);
      const initials = model.companyName
        .split(/\s+/)
        .slice(0, 2)
        .map(w => w[0] || '')
        .join('')
        .toUpperCase();
      pdf.text(initials || 'DG', logoX + logoW / 2, logoY + logoH / 2 + 1.2, { align: 'center' });
    }

    // Left firm details
    const firmX = logoX + logoW + 3.5;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.6);
    pdf.setTextColor(255, 255, 255);
    if (model.companyName) {
      pdf.text(`Company name: ${model.companyName}`, firmX, 8.8, { maxWidth: 82 });
    } else {
      pdf.text('Company name: _____________________________', firmX, 8.8);
    }
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(6.8);
    pdf.setTextColor(...LIGHT_MUTED);
    if (model.companyAddressGstin) {
      const addrLines = pdf.splitTextToSize(`Address / GSTIN: ${model.companyAddressGstin}`, 82).slice(0, 2);
      pdf.text(addrLines, firmX, 13.4);
    } else {
      pdf.text('Address / GSTIN: __________________________________', firmX, 13.6);
    }

    // Right title block
    const rightX = pageW - margin;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.5);
    pdf.setTextColor(...ORANGE);
    pdf.text('IMDG CODE 5.4', rightX, 7.2, { align: 'right' });

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(14.5);
    pdf.setTextColor(255, 255, 255);
    pdf.text('DANGEROUS GOODS DECLARATION', rightX, 13.4, { align: 'right' });

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.4);
    pdf.setTextColor(...LIGHT_MUTED);
    pdf.text("Shipper's declaration and container packing certificate (sea)", rightX, 17.8, { align: 'right' });

    // 2. Document No / Date / Page X of Y strip
    let y = 27.5;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.5);
    pdf.setTextColor(...DARK_INK);
    pdf.text('Document no:', margin, y);
    pdf.setFont('helvetica', model.documentNo ? 'bold' : 'normal');
    pdf.text(model.documentNo || '________________________', margin + 19, y);

    pdf.setFont('helvetica', 'bold');
    pdf.text('Date:', margin + 74, y);
    pdf.setFont('helvetica', model.dateStr ? 'normal' : 'normal');
    pdf.text(model.dateStr || '_______________', margin + 82, y);

    pdf.setFont('helvetica', 'bold');
    const pageLabel = model.isBlankTemplate ? 'Page ____ of ____' : `Page ${pageIdx + 1} of ${totalPages}`;
    pdf.text(pageLabel, rightX, y, { align: 'right' });

    y = 30.5;
    pdf.setDrawColor(...BORDER);
    pdf.setLineWidth(0.3);

    // 3. Row 1: Box 1 (Shipper / Consignor) & Box 2 (Consignee)
    const r1H = 27;
    const halfW = contentW / 2;
    pdf.rect(margin, y, halfW, r1H, 'S');
    pdf.rect(margin + halfW, y, halfW, r1H, 'S');
    drawBoxBadgeAndTitle(pdf, margin + 2, y + 2, 1, 'SHIPPER / CONSIGNOR *');
    drawBoxBadgeAndTitle(pdf, margin + halfW + 2, y + 2, 2, 'CONSIGNEE *');

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.6);
    pdf.setTextColor(...DARK_INK);
    if (model.shipperText) {
      pdf.text(pdf.splitTextToSize(model.shipperText, halfW - 5).slice(0, 5), margin + 2.5, y + 9.2);
    } else {
      pdf.setFontSize(6.4);
      pdf.setTextColor(...MUTED);
      pdf.text('Name, address, phone', margin + 2.5, y + r1H - 2);
    }
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.6);
    pdf.setTextColor(...DARK_INK);
    if (model.consigneeText) {
      pdf.text(pdf.splitTextToSize(model.consigneeText, halfW - 5).slice(0, 5), margin + halfW + 2.5, y + 9.2);
    } else {
      pdf.setFontSize(6.4);
      pdf.setTextColor(...MUTED);
      pdf.text('Name, address', margin + halfW + 2.5, y + r1H - 2);
    }

    y += r1H;

    // 4. Row 2: Boxes 3, 4, 5, 6
    const r2H = 12.5;
    const col4W = contentW / 4;
    const row2Boxes: Array<{ no: number; label: string; value: string }> = [
      { no: 3, label: 'BOOKING / B/L NO. *', value: model.bookingOrBlNo },
      { no: 4, label: 'VESSEL AND VOYAGE *', value: model.vesselAndVoyage },
      { no: 5, label: 'PORT OF LOADING *', value: model.portOfLoading },
      { no: 6, label: 'PORT OF DISCHARGE *', value: model.portOfDischarge },
    ];
    row2Boxes.forEach((b, idx) => {
      const bx = margin + idx * col4W;
      pdf.rect(bx, y, col4W, r2H, 'S');
      drawBoxBadgeAndTitle(pdf, bx + 2, y + 1.8, b.no, b.label);
      if (b.value) {
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(7.3);
        pdf.setTextColor(...DARK_INK);
        pdf.text(pdf.splitTextToSize(b.value, col4W - 4).slice(0, 2), bx + 2.2, y + 8.3);
      }
    });
    y += r2H + 2.5;

    // 5. Box 7 Navy Bar + 11-column Table (5 rows per page)
    const b7H = 6.8;
    pdf.setFillColor(...NAVY);
    pdf.rect(margin, y, contentW, b7H, 'F');
    drawBoxBadgeAndTitle(
      pdf,
      margin + 2,
      y + 1.6,
      7,
      'DANGEROUS GOODS - in this order: UN no., proper shipping name, class (subsidiary risk), packing group',
      [255, 255, 255]
    );
    y += b7H;

    // Table column widths summing to 192mm
    const cols = [
      { header: 'UN No.', w: 13.5, align: 'left' as const },
      { header: 'Proper shipping name (technical name for N.O.S.)', w: 53.5, align: 'left' as const },
      { header: 'Class\n(sub)', w: 12, align: 'left' as const },
      { header: 'PG', w: 7, align: 'center' as const },
      { header: 'Flash pt\n°C c.c.', w: 13.5, align: 'center' as const },
      { header: 'Marine\npollutant', w: 13.5, align: 'center' as const },
      { header: 'LQ /\nEQ', w: 9, align: 'center' as const },
      { header: 'No. and kind of\npackages', w: 30, align: 'left' as const },
      { header: 'Gross\nkg', w: 13.5, align: 'right' as const },
      { header: 'Net\nkg', w: 13.5, align: 'right' as const },
      { header: 'EmS', w: 13, align: 'left' as const },
    ];

    const hdrH = 8.2;
    pdf.setFillColor(...SLATE_BG);
    pdf.rect(margin, y, contentW, hdrH, 'FD');
    let cx = margin;
    cols.forEach((col, i) => {
      if (i > 0) pdf.line(cx, y, cx, y + hdrH);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(6.2);
      pdf.setTextColor(...DARK_INK);
      const lines = col.header.split('\n');
      const tx = col.align === 'center' ? cx + col.w / 2 : col.align === 'right' ? cx + col.w - 1.2 : cx + 1.2;
      if (lines.length === 1) {
        pdf.text(lines[0], tx, y + 4.8, { align: col.align });
      } else {
        pdf.text(lines[0], tx, y + 3.4, { align: col.align });
        pdf.text(lines[1], tx, y + 6.4, { align: col.align });
      }
      cx += col.w;
    });
    y += hdrH;

    const dgRowH = 9.5;
    for (let rIdx = 0; rIdx < 5; rIdx++) {
      const row = rows[rIdx];
      pdf.rect(margin, y, contentW, dgRowH, 'S');
      let rx = margin;
      const cellVals = row
        ? [
            row.unNumber,
            row.properShippingName,
            row.classSub,
            row.packingGroup,
            row.flashPoint,
            row.marinePollutant,
            row.lqEq,
            row.packagesText,
            fmtNum(row.grossKg),
            fmtNum(row.netKg),
            row.emsNumber,
          ]
        : [];
      cols.forEach((col, cIdx) => {
        if (cIdx > 0) pdf.line(rx, y, rx, y + dgRowH);
        if (row && cellVals[cIdx]) {
          pdf.setFont('helvetica', cIdx === 0 || cIdx === 1 ? 'bold' : 'normal');
          pdf.setFontSize(6.5);
          pdf.setTextColor(...DARK_INK);
          const wrapped = pdf.splitTextToSize(cellVals[cIdx], col.w - 2).slice(0, 3);
          const tx = col.align === 'center' ? rx + col.w / 2 : col.align === 'right' ? rx + col.w - 1.2 : rx + 1.2;
          pdf.text(wrapped, tx, y + 3.6, { align: col.align });
        }
        rx += col.w;
      });
      y += dgRowH;
    }

    // Instruction line below Box 7 table
    pdf.setFont('helvetica', 'italic');
    pdf.setFontSize(6.1);
    pdf.setTextColor(...MUTED);
    pdf.text(
      'Flash point needed for class 3 (or subsidiary risk 3). EmS codes only (e.g. F-E, S-E). Write MARINE POLLUTANT after the name when yes. More lines: use a second sheet.',
      margin,
      y + 3.2
    );
    y += 4.8;

    // Fix 9 C7: per-line segregation group / control and emergency temperatures, only when entered
    const lineDetails: string[] = (model as any).lineDetails || [];
    if (pageIdx === 0 && lineDetails.length > 0) {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(6.3);
      pdf.setTextColor(...DARK_INK);
      lineDetails.slice(0, 5).forEach(t => {
        pdf.text(pdf.splitTextToSize(t, contentW)[0], margin, y + 2.8);
        y += 3.2;
      });
      y += 1.2;
    }

    // Totals row
    const totH = 9.2;
    const totW = contentW / 3;
    const totCells = [
      { label: 'TOTAL PACKAGES', val: model.isBlankTemplate ? '' : fmtNum(model.totalPackages) },
      { label: 'TOTAL GROSS KG', val: model.isBlankTemplate ? '' : fmtNum(model.totalGrossKg) },
      { label: 'TOTAL NET KG', val: model.isBlankTemplate ? '' : fmtNum(model.totalNetKg) },
    ];
    totCells.forEach((tc, idx) => {
      const tx = margin + idx * totW;
      pdf.rect(tx, y, totW, totH, 'S');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(6.3);
      pdf.setTextColor(...NAVY);
      pdf.text(tc.label, tx + 2, y + 3.4);
      if (tc.val) {
        pdf.setFontSize(8);
        pdf.setTextColor(...DARK_INK);
        pdf.text(tc.val, tx + 2, y + 7.4);
      }
    });
    y += totH + 2.5;

    // 6. Row 4: Boxes 8–12 (Container details)
    const r4H = 14.5;
    const cSpecs = [
      { no: 8, label: 'CONTAINER NO. *', w: 41, val: model.containerNo, hint: '4 letters + 7 digits' },
      { no: 9, label: 'SEAL NO. *', w: 32, val: model.sealNo, hint: '' },
      { no: 10, label: 'SIZE / TYPE *', w: 35, val: model.sizeType, hint: 'e.g. 22G1' },
      { no: 11, label: 'TARE KG *', w: 28, val: model.tareKg ? fmtNum(model.tareKg) : '', hint: '' },
      { no: 12, label: 'GROSS KG INCL. TARE *', w: 56, val: model.grossInclTareKg ? fmtNum(model.grossInclTareKg) : '', hint: 'Tare + ALL cargo = container VGM' },
    ];
    let cX = margin;
    cSpecs.forEach(cs => {
      pdf.rect(cX, y, cs.w, r4H, 'S');
      drawBoxBadgeAndTitle(pdf, cX + 1.8, y + 1.8, cs.no, cs.label);
      if (cs.val) {
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(7.6);
        pdf.setTextColor(...DARK_INK);
        pdf.text(cs.val, cX + 2, y + 9.2, { maxWidth: cs.w - 4 });
      } else if (cs.hint) {
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(5.9);
        pdf.setTextColor(...MUTED);
        pdf.text(cs.hint, cX + 2, y + r4H - 2);
      }
      cX += cs.w;
    });
    y += r4H;

    // 7. Box 13: 24-hour emergency contact
    const r5H = 12;
    pdf.rect(margin, y, contentW, r5H, 'S');
    drawBoxBadgeAndTitle(pdf, margin + 2, y + 1.8, 13, '24-HOUR EMERGENCY CONTACT (NAME AND PHONE) *');
    if (model.emergencyContact) {
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(7.8);
      pdf.setTextColor(...DARK_INK);
      pdf.text(model.emergencyContact, margin + 2.5, y + 9.0, { maxWidth: contentW - 5 });
    }
    y += r5H + 2.5;

    // 8. Box 14: Shipper's Declaration (IMDG 5.4.1.6)
    const declTopH = 18.5;
    const declSigH = 14.5;
    pdf.rect(margin, y, contentW, declTopH, 'S');
    drawBoxBadgeAndTitle(pdf, margin + 2, y + 2, 14, "SHIPPER'S DECLARATION (IMDG 5.4.1.6) *");
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(6.8);
    pdf.setTextColor(...DARK_INK);
    pdf.text(pdf.splitTextToSize(model.shipperDeclarationText, contentW - 5), margin + 2.2, y + 8.5);
    y += declTopH;

    const sigCols = [
      { label: 'NAME, COMPANY AND STATUS OF DECLARANT', val: model.declarantBlock },
      { label: 'PLACE AND DATE', val: model.declarantPlaceDate },
      { label: 'SIGNATURE', val: '' }, // Never auto-fill signature
    ];
    const sigW = contentW / 3;
    sigCols.forEach((sc, i) => {
      const sx = margin + i * sigW;
      pdf.rect(sx, y, sigW, declSigH, 'S');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(5.7);
      pdf.setTextColor(...MUTED);
      pdf.text(sc.label, sx + 2, y + 3.2);
      if (sc.val) {
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7.2);
        pdf.setTextColor(...DARK_INK);
        pdf.text(sc.val, sx + 2, y + 9.5, { maxWidth: sigW - 4 });
      }
    });
    y += declSigH + 2.5;

    // 9. Box 15: Container Packing Certificate (IMDG 5.4.2)
    const certTopH = 22.5;
    const certSigH = 14.5;
    pdf.rect(margin, y, contentW, certTopH, 'S');
    drawBoxBadgeAndTitle(pdf, margin + 2, y + 2, 15, 'CONTAINER PACKING CERTIFICATE (IMDG 5.4.2) *');
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(6.8);
    pdf.setTextColor(...DARK_INK);
    pdf.text(pdf.splitTextToSize(model.packingCertificateText, contentW - 5), margin + 2.2, y + 8.5);
    y += certTopH;

    const packCols = [
      { label: 'NAME, COMPANY AND STATUS OF PACKER', val: model.packerBlock },
      { label: 'PLACE AND DATE', val: model.packerPlaceDate },
      { label: 'SIGNATURE', val: '' }, // Never auto-fill signature
    ];
    packCols.forEach((pc, i) => {
      const px = margin + i * sigW;
      pdf.rect(px, y, sigW, certSigH, 'S');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(5.7);
      pdf.setTextColor(...MUTED);
      pdf.text(pc.label, px + 2, y + 3.2);
      if (pc.val) {
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7.2);
        pdf.setTextColor(...DARK_INK);
        pdf.text(pc.val, px + 2, y + 9.5, { maxWidth: sigW - 4 });
      }
    });

    // 10. Bottom Footer (Field Guide Corrections #5 & #6)
    const footerY = 285.5;
    pdf.setDrawColor(...BORDER);
    pdf.setLineWidth(0.25);
    pdf.line(margin, footerY - 3.5, pageW - margin, footerY - 3.5);

    if (model.isDraft) {
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(6.8);
      pdf.setTextColor(...RED);
      pdf.text('DRAFT - check this format with a customs broker / DG expert before using it for real shipments.', margin, footerY);
    } else if (model.companyName) {
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(6.8);
      pdf.setTextColor(...NAVY);
      pdf.text(`${model.companyName} — Multimodal Dangerous Goods Declaration`, margin, footerY);
    }

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(6.4);
    pdf.setTextColor(...MUTED);
    const firmFooter = model.companyName ? ` · Issued via ${model.companyName}` : '';
    pdf.text(
      `* = required. Layout based on the IMO Multimodal Dangerous Goods Form (IMDG Code 5.4.5). Signatures by hand only.${firmFooter}`,
      margin,
      footerY + 3.8
    );
  });

  return pdf;
}

export async function downloadDgdFormatPdf(model: DgdPrintModel, fileName?: string): Promise<string> {
  const pdf = await buildDgdFormatPdfDoc(model);
  const safeName = (
    fileName ||
    (model.isBlankTemplate
      ? 'IMDG_DGD_Declaration_Format.pdf'
      : `DGD_${(model.documentNo || model.bookingOrBlNo || 'IMO').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`)
  );
  pdf.save(safeName);
  return safeName;
}
