import { quoteRatesText, quoteTotal } from '../../lib/quoteTotal';
import { realLineCode } from '../../lib/mblCarriers';
import { jobTrackingToken, trackingUrlOf } from '../../lib/useTrackingLink';
import { copyText, COPY_REFUSED } from '../../lib/copyText';
import { amendedPrintMark } from '../../lib/hblAmend';
import { SAC_MISSING } from '../../lib/sacCode';
import { basisText } from '../../lib/chargeBasis';
import { ReceiptPrint } from './prints/ReceiptPrint';
import { buildReceiptPrintModel } from '../../lib/invoicePayments';
import { LrPrint } from './prints/LrPrint';
import { buildLrPrintModel } from '../../lib/truckingTrips';
import { DocWatermark } from './prints/ManifestParts';
import { cleanPackagesText } from '../../lib/packageKind';
import { doMblNumber, buildDoPrintView, containerSummary } from '../../lib/doForm';
import { demoSample } from '../../lib/tenantWorkspace';
import { findIgmForNotice } from '../../lib/arrivalNoticeRules';
import { isImportJob } from '../../lib/importRoute';
import { dgdNumberFor } from '../../lib/dgdNumber';
import { DgdPrint } from './prints/DgdPrint';
import { buildBlankDgdModel, buildDgdPrintModel } from '../../lib/dgdModel';
import { buildDgdFormatPdfDoc } from '../../lib/dgdPdf';
import { stripRouteText } from '../../utils/invoiceUtils';
import React, { useState, useRef, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { UpiQr, TextQr } from './UpiQr';
import { Printer, Download, X, ShieldCheck, Check, Copy, ExternalLink, FileText, CheckCircle2, Loader2, Share2, Eye, ZoomIn, ZoomOut, RefreshCw, AlertTriangle } from 'lucide-react';
import { formatINR, formatINRFull, formatUSD, amountInWordsINR } from '../../utils/formatters';
import { processImageFile } from '../../utils/imageUtils';
import { firmImage } from '../../services/brandingService';
import { CUSTOMER_FACING_DOC_TYPES, getMissingFirmIdentityFields, getPrimaryBankAccount, missingFirmFieldsFor, settingsTabForMissing } from '../../lib/tenantPrintGate';
import { openSettingsTab } from '../../pages/settings/settingsTab';
import { resolveDgFlashPoint, resolveDgHandlingNote, validateDgdRequiredFields } from '../../lib/dgMaster';
import { getPortDisplayName, sanitizePortText } from '../../utils/portUtils';
import { addDays, formatDateDMY, formatDateStandard, getCurrentFinancialYear, getSystemDate } from '../../utils/systemClock';
import { formatContainerSummaryBySize, getEquipmentSpec } from '../../utils/equipmentMaster';
import { formatPortLabel } from '../../lib/manifestPorts';
import { VgmPrint } from './prints/VgmPrint';
import { EgmPrint } from './prints/EgmPrint';
import { IgmPrint } from './prints/IgmPrint';
import { buildEgmPrintModel, buildIgmPrintModel, buildVgmPrintModel, companyDisplayName, headerBand, type PrintCtx } from '../../lib/manifestPrintModels';
import { cleanDocPrefixInput, resolveDocPrefix, suggestDocPrefix } from '../../lib/manifestDocs';
import { measureSheet, planPdfPages, sliceHeightMm, type SheetMeasure } from '../../lib/pdfPaging';
import { canChangeCompanySettings } from '../../lib/userAdmin';
import { isNewTenantWorkspace } from '../../lib/tenantWorkspace';
import { invoiceDocHeading, invoiceDocWords, cleanAttn, invoiceHasForeignCurrencyLine, invoiceVgmWeightText, lineGstPercent, lutReference, showLutChip, taxRowRateText, termsWithoutFxLine, invoicePrintTotals } from '../../lib/invoicePrintView';
import { resolveInvoiceBillTo } from '../../lib/gstCompliance';
import { quoteSigner } from '../../lib/quoteSigner';
import { GST_EXTRA_LINE, quoteSaysTaxIncluded, quoteTermsText } from '../../lib/quoteTerms';
import { consigneeAddressFor, enrichArrivalNotice, findNoticeJob, firmAddressLine, noticeDate, noticeMissingFields, noticeVesselVoyage, packagesWithUnit, realContainerRows, weightWithKg } from '../../lib/arrivalNoticeView';
import { isIndianCountry } from '../../lib/importBilling';
import { UN_CATALOG } from '../../data/unCatalog';
import { annexureTotals, dgLine, mblContainerRows, mblParties, routeForMbl, enteredNetWeight, hblContainerRows, joinParts, orDash, parentMblNumber, printable, printableMarks, resolvePartyBlock, routeForHbl, vgmKgForContainer } from '../../lib/printFacts';
import { effectiveLawJurisdiction } from '../../lib/blLawJurisdiction';
import { personDisplayName } from '../../lib/userAdmin';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import { makeRateFor } from '../../lib/moneyFacts';

const unLookupForPrint = (un: string) => UN_CATALOG.find(u => u.unNumber.toUpperCase() === `UN${un}`.toUpperCase());

/** Fix 13 D: loaded only when one is opened; the preview waits for it (data-print-loading) */
const BookingConfirmationPrint = React.lazy(() => import('./prints/BookingConfirmationPrint'));
const BookingShareButtons = React.lazy(() => import('./BookingShareButtons'));
const CsnPrint = React.lazy(() => import('./prints/CsnPrint'));

// Fix 14 T5: one page capture at a time (each one swaps the browser's colour reader while it runs)
let lastCapture: Promise<unknown> = Promise.resolve();
const captureInTurn = <T,>(work: () => Promise<T>): Promise<T> => { const mine = lastCapture.then(work, work); lastCapture = mine.catch(() => null); return mine; };

export const PrintModal: React.FC = () => {
  const { activePrintDoc, setActivePrintDoc, setActiveView, setViewParam, firmDetails, showToast, companySeal, setCompanySeal, uploadCompanySeal, removeCompanySeal, arrivalNoticeClauses, shipments, hbls, mbls, parties, igmRecords, egmFilings, numberingConfig, updateNumberingConfig, currentUser, vgmDeclarations, chargeMaster, dgShipments, ddTariffs, managedContainers, sailings, exchangeRates, invoices: allInvoices } = useApp();

  const [activeTab, setActiveTab] = useState<'front' | 'annexure' | 'terms' | 'all'>('front');
  const [selectedCopy, setSelectedCopy] = useState<'ORIGINAL 1' | 'ORIGINAL 2' | 'ORIGINAL 3' | 'COPY NON-NEGOTIABLE' | 'TELEX RELEASED'>('ORIGINAL 1');
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [previewMode, setPreviewMode] = useState<'pdf' | 'document'>((activePrintDoc?.type === 'DO' || activePrintDoc?.type === 'HBL' || activePrintDoc?.type === 'ARRIVAL_NOTICE' || activePrintDoc?.type === 'INVOICE' || activePrintDoc?.type === 'DGD') ? 'pdf' : 'document');
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  /** the preview being made now; gives its address, or null when it failed or was stopped */
  const previewJobRef = useRef<Promise<string | null> | null>(null);
  // VGM / EGM / IGM: the exact A4 pages of the PDF as images, so the preview never depends on the browser's PDF plug-in.
  const [pdfPages, setPdfPages] = useState<string[]>([]);
  const [previewFailed, setPreviewFailed] = useState(false);
  const manifestPagesRef = useRef<string[]>([]);
  const [isGeneratingPreview, setIsGeneratingPreview] = useState(false);
  const [zoomLevel, setZoomLevel] = useState<number>((activePrintDoc?.type === 'DO' || activePrintDoc?.type === 'HBL' || activePrintDoc?.type === 'ARRIVAL_NOTICE' || activePrintDoc?.type === 'INVOICE' || activePrintDoc?.type === 'DGD') ? 82 : 100);

  const printDocRef = useRef<HTMLDivElement>(null);

  const type = activePrintDoc?.type;
  const data = activePrintDoc?.data || {};

  // Fix 11 B10 / H1: every print takes the company images through one helper (the company's saved paths first)
  const effectiveLogoUrl = firmImage(firmDetails as any, 'logo');
  const effectiveLetterheadUrl = firmImage(firmDetails as any, 'letterhead');
  const effectiveSignatureUrl = firmImage(firmDetails as any, 'signature');
  const effectiveSealUrl = firmImage(firmDetails as any, 'seal') || companySeal || '';
  // D17: a provenance line printed on HBL / DO / invoice / statement / quote.
  const digitallyGeneratedLine = `Digitally generated on ${formatDateStandard(getSystemDate())} by ${personDisplayName(currentUser?.name, currentUser?.email)}`;

  // Round 11 fix 1: VGM / EGM / IGM are rendered from view-models. Logo = the company's own uploaded logo
  // (none -> company name only); document prefix = the company's own setting (never MAPS for a non-demo company).
  const isManifestDoc = type === 'VGM' || type === 'EGM' || type === 'IGM' || type === 'BOOKING_CONFIRMATION' || type === 'CSN';
  // Round 11c (F9): the Arrival Notice preview is shown as the exact PDF page image too (same as the EGM preview fix)
  const showsPageImages = isManifestDoc || type === 'ARRIVAL_NOTICE';
  const isDemoCompany = !isNewTenantWorkspace();
  const docPrefix = resolveDocPrefix(numberingConfig as any, isDemoCompany);
  const manifestCompanyName = companyDisplayName(firmDetails as any);
  const printCtx: PrintCtx = {
    firm: firmDetails as any,
    logoUrl: effectiveLogoUrl,
    docPrefix,
    fy: getCurrentFinancialYear(),
    seqs: { VGM: numberingConfig?.vgmNextSeq, EGM: numberingConfig?.egmNextSeq, IGM: numberingConfig?.igmNextSeq },
    now: getSystemDate(),
  };
  const prefixSuggestion = suggestDocPrefix(manifestCompanyName);
  // Placeholder document number when a record has none yet: the company's own prefix, never MAPS (blank until set)
  const fallbackDocNo = (kind: string) => (docPrefix ? `${docPrefix}/${kind}/${getCurrentFinancialYear()}` : '—');
  const [prefixInput, setPrefixInput] = useState('');
  const needsDocPrefix = (type === 'VGM' || type === 'EGM' || type === 'IGM') && !isDemoCompany && !docPrefix;
  const saveDocPrefix = () => {
    const clean = cleanDocPrefixInput(prefixInput || prefixSuggestion, false);
    if (!clean) {
      showToast('error', 'Prefix Not Usable', 'Use 2 to 6 letters or numbers. MAPS and LANDO are reserved for the demo company.');
      return;
    }
    updateNumberingConfig({ docPrefix: clean });
  };

  useEffect(() => {
    if (!activePrintDoc) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActivePrintDoc(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePrintDoc, setActivePrintDoc]);

  // R3: container rows come only from the HBL's own list (or the numbers written on it). No sample boxes, no computed weights.
  const getHblContainerRows = () => hblContainerRows(data);

  // Check if string contains modern CSS color functions that html2canvas cannot parse
  const hasModernColor = (s: unknown): s is string => {
    return typeof s === 'string' && (s.includes('oklch') || s.includes('oklab') || s.includes('lab(') || s.includes('color-mix') || s.includes('color('));
  };

  // Convert modern CSS color notations (oklch, oklab, etc.) into standard sRGB rgb/rgba format for html2canvas
  const convertModernColorToRgb = (val: string): string => {
    if (typeof val !== 'string' || !hasModernColor(val)) return val;

    // 1. Convert oklch(...)
    let res = val.replace(/oklch\(\s*([^/,\s)]+)(?:[\s,]+)([^/,\s)]+)(?:[\s,]+)([^/,\s)]+)(?:\s*(?:\/|,)\s*([^/,\s)]+))?\s*\)/gi, (_match, lStr, cStr, hStr, aStr) => {
      let l = parseFloat(lStr) || 0;
      if (lStr.includes('%')) l = l / 100;
      const c = cStr === 'none' ? 0 : parseFloat(cStr) || 0;
      let h = 0;
      if (hStr && hStr !== 'none') {
        if (hStr.endsWith('deg')) h = parseFloat(hStr) || 0;
        else if (hStr.endsWith('rad')) h = (parseFloat(hStr) || 0) * (180 / Math.PI);
        else if (hStr.endsWith('turn')) h = (parseFloat(hStr) || 0) * 360;
        else h = parseFloat(hStr) || 0;
      }
      let alpha = 1;
      if (aStr) {
        if (aStr.includes('%')) alpha = (parseFloat(aStr) || 100) / 100;
        else if (aStr !== 'none') alpha = parseFloat(aStr) ?? 1;
      }

      const hRad = h * (Math.PI / 180);
      const a = c * Math.cos(hRad);
      const b = c * Math.sin(hRad);

      const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
      const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
      const s_ = l - 0.0894841775 * a - 1.2914855480 * b;

      const l3 = l_ * l_ * l_;
      const m3 = m_ * m_ * m_;
      const s3 = s_ * s_ * s_;

      const r = +4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3;
      const g = -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3;
      const bl = -0.0041960863 * l3 - 0.7034186147 * m3 + 1.7076147010 * s3;

      const toSrgb = (x: number) => {
        x = Math.max(0, Math.min(1, x));
        return Math.round((x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055) * 255);
      };

      if (alpha < 1) {
        return `rgba(${toSrgb(r)}, ${toSrgb(g)}, ${toSrgb(bl)}, ${Math.max(0, Math.min(1, alpha))})`;
      }
      return `rgb(${toSrgb(r)}, ${toSrgb(g)}, ${toSrgb(bl)})`;
    });

    // 2. Convert oklab(...)
    res = res.replace(/oklab\(\s*([^/,\s)]+)(?:[\s,]+)([^/,\s)]+)(?:[\s,]+)([^/,\s)]+)(?:\s*(?:\/|,)\s*([^/,\s)]+))?\s*\)/gi, (_match, lStr, aStr, bStr, alphaStr) => {
      let l = parseFloat(lStr) || 0;
      if (lStr.includes('%')) l = l / 100;
      const a = aStr === 'none' ? 0 : parseFloat(aStr) || 0;
      const b = bStr === 'none' ? 0 : parseFloat(bStr) || 0;
      let alpha = 1;
      if (alphaStr) {
        if (alphaStr.includes('%')) alpha = (parseFloat(alphaStr) || 100) / 100;
        else if (alphaStr !== 'none') alpha = parseFloat(alphaStr) ?? 1;
      }

      const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
      const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
      const s_ = l - 0.0894841775 * a - 1.2914855480 * b;

      const l3 = l_ * l_ * l_;
      const m3 = m_ * m_ * m_;
      const s3 = s_ * s_ * s_;

      const r = +4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3;
      const g = -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3;
      const bl = -0.0041960863 * l3 - 0.7034186147 * m3 + 1.7076147010 * s3;

      const toSrgb = (x: number) => {
        x = Math.max(0, Math.min(1, x));
        return Math.round((x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055) * 255);
      };

      if (alpha < 1) {
        return `rgba(${toSrgb(r)}, ${toSrgb(g)}, ${toSrgb(bl)}, ${Math.max(0, Math.min(1, alpha))})`;
      }
      return `rgb(${toSrgb(r)}, ${toSrgb(g)}, ${toSrgb(bl)})`;
    });

    // 3. Fallback for any other unsupported functions like color(...) or color-mix(...)
    if (res.includes('color(') || res.includes('color-mix(')) {
      res = res.replace(/color\([^)]+\)/gi, 'rgb(30, 41, 59)')
               .replace(/color-mix\([^)]+\)/gi, 'rgba(30, 41, 59, 0.5)');
    }

    return res;
  };

  const createSafeComputedStyle = (realStyle: CSSStyleDeclaration): CSSStyleDeclaration => {
    return new Proxy(realStyle, {
      get(target, prop) {
        if (prop === 'getPropertyValue') {
          return (propName: string) => {
            const raw = target.getPropertyValue(propName);
            return hasModernColor(raw) ? convertModernColorToRgb(raw) : raw;
          };
        }
        if (prop === 'item') {
          return (idx: number) => target.item(idx);
        }
        let val: any;
        try {
          val = Reflect.get(target, prop, target);
        } catch {
          val = '';
        }
        if (typeof val === 'function') {
          return val.bind(target);
        }
        if (hasModernColor(val)) {
          return convertModernColorToRgb(val);
        }
        return val;
      }
    });
  };

  const handlePrint = () => {
    if (previewMode === 'pdf') {
      setPreviewMode('document');
      setTimeout(() => {
        window.print();
      }, 80);
    } else {
      window.print();
    }
  };

  const prepareImagesForCapture = async (rootEl: HTMLElement): Promise<() => void> => {
    const imgs = Array.from(rootEl.querySelectorAll('img'));
    const restores: Array<{ img: HTMLImageElement; origSrc: string }> = [];

    const toDataUrl = (blob: Blob): Promise<string> =>
      new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result || ''));
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });

    await Promise.all(
      imgs.map(async (img) => {
        const src = img.getAttribute('src') || img.src || '';
        if (!src) return;

        // Inline http(s) remote storage URLs to eliminate Chrome CORS disk-cache rejections inside html2canvas
        if (/^https?:\/\//i.test(src)) {
          try {
            const resp = await fetch(src, { mode: 'cors', cache: 'reload' });
            if (resp.ok) {
              const dataUri = await toDataUrl(await resp.blob());
              if (dataUri) {
                restores.push({ img, origSrc: src });
                img.src = dataUri;
              }
            }
          } catch {
            // Best-effort fallback from localStorage if matching asset kind
            const alt = img.alt.toLowerCase();
            const fallback =
              alt.includes('letterhead') ? firmImage(firmDetails as any, 'letterhead') :
              alt.includes('logo') ? firmImage(firmDetails as any, 'logo') :
              alt.includes('signature') ? firmImage(firmDetails as any, 'signature') :
              alt.includes('seal') ? firmImage(firmDetails as any, 'seal') : '';
            if (fallback) {
              restores.push({ img, origSrc: src });
              img.src = fallback;
            }
          }
        }

        await new Promise<void>((resolve) => {
          if (img.complete && img.naturalWidth > 0) return resolve();
          const timer = setTimeout(resolve, 2500);
          img.addEventListener('load', () => { clearTimeout(timer); resolve(); }, { once: true });
          img.addEventListener('error', () => { clearTimeout(timer); resolve(); }, { once: true });
        });
      })
    );

    return () => {
      for (const item of restores) {
        item.img.src = item.origSrc;
      }
    };
  };

  /**
   * VGM / EGM / IGM -> real A4 pages: the sheet keeps its aspect ratio (scaled to page width), is cut into
   * pages on row boundaries, and every page gets the navy footer with the true "PAGE n / N".
   * The same page images are kept for the PDF Preview pane, so the preview always shows exactly the PDF.
   */
  const buildManifestPdf = (canvas: HTMLCanvasElement, targetEl: HTMLElement, sheet: SheetMeasure): jsPDF => {
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const footerMm = 8;

    const footerEl = targetEl.querySelector('[data-doc-footer]') as HTMLElement | null;
    // Clean break points: +4px keeps the bottom border of the row/card on its own page (cut lands in the gap below it).
    const breaks = sheet.rows.map(r => r * canvas.height + 4);

    const pages = planPdfPages({
      canvasHeightPx: canvas.height,
      canvasWidthPx: canvas.width,
      pageWidthMm: pageW,
      contentHeightMm: pageH - footerMm,
      breakCandidatesPx: breaks,
    });

    const docId = footerEl?.getAttribute('data-doc-id') || '';
    const middle = footerEl?.getAttribute('data-doc-middle') || '';
    const previews: string[] = [];

    pages.forEach((slice, i) => {
      if (i > 0) pdf.addPage();
      const sliceCanvas = document.createElement('canvas');
      sliceCanvas.width = canvas.width;
      sliceCanvas.height = Math.max(1, slice.endPx - slice.startPx);
      const ctx = sliceCanvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
        ctx.drawImage(canvas, 0, slice.startPx, canvas.width, sliceCanvas.height, 0, 0, canvas.width, sliceCanvas.height);
      }
      const data = sliceCanvas.toDataURL('image/jpeg', 0.95);
      pdf.addImage(data, 'JPEG', 0, 0, pageW, sliceHeightMm(slice, canvas.width, pageW));

      // Navy footer band on every page (matches the format PDFs).
      pdf.setFillColor(10, 22, 40);
      pdf.rect(0, pageH - footerMm, pageW, footerMm, 'F');
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(6.5);
      pdf.setTextColor(168, 162, 153);
      pdf.text('DOC ID', 8, pageH - 3.2);
      pdf.setFont('courier', 'bold');
      pdf.setTextColor(232, 139, 42);
      pdf.text(docId, 8 + pdf.getTextWidth('DOC ID  ') + 1, pageH - 3.2);
      pdf.setFont('helvetica', 'normal');
      pdf.setTextColor(168, 162, 153);
      if (middle) pdf.text(middle, pageW / 2, pageH - 3.2, { align: 'center' });
      pdf.text(`PAGE ${i + 1} / ${pages.length}`, pageW - 8, pageH - 3.2, { align: 'right' });

      // Preview image = exactly this PDF page (content + footer band), drawn on a real A4-ratio canvas.
      const pv = document.createElement('canvas');
      const pvScale = canvas.width / pageW; // canvas px per mm
      pv.width = canvas.width;
      pv.height = Math.round(pageH * pvScale);
      const pctx = pv.getContext('2d');
      if (pctx) {
        pctx.fillStyle = '#ffffff';
        pctx.fillRect(0, 0, pv.width, pv.height);
        pctx.drawImage(sliceCanvas, 0, 0);
        pctx.fillStyle = '#0A1628';
        pctx.fillRect(0, pv.height - footerMm * pvScale, pv.width, footerMm * pvScale);
        pctx.font = `${Math.round(2.6 * pvScale)}px monospace`;
        pctx.textBaseline = 'middle';
        const fy = pv.height - (footerMm * pvScale) / 2;
        pctx.fillStyle = '#A8A299';
        pctx.textAlign = 'left';
        pctx.fillText(`DOC ID  ${docId}`, 8 * pvScale, fy);
        pctx.textAlign = 'center';
        if (middle) pctx.fillText(middle, pv.width / 2, fy);
        pctx.textAlign = 'right';
        pctx.fillText(`PAGE ${i + 1} / ${pages.length}`, pv.width - 8 * pvScale, fy);
        previews.push(pv.toDataURL('image/jpeg', 0.85));
      }
    });

    manifestPagesRef.current = previews;
    return pdf;
  };

  /**
   * Fix 14 R1: a plain document keeps its own shape. It is scaled to the page width and, when it is longer than one page, cut
   * between rows with "Page n of N" at the foot. Before, every one of these prints (receipt, statement, quote, credit note,
   * MBL summary, ...) was pulled or squeezed to exactly one A4 page.
   */
  const addPagedSheet = (pdf: jsPDF, canvas: HTMLCanvasElement, sheet: SheetMeasure) => {
    const pageW = pdf.internal.pageSize.getWidth(); const pageH = pdf.internal.pageSize.getHeight();
    const fitsOne = (canvas.height * pageW) / canvas.width <= pageH; const foot = fitsOne ? 0 : 10; const topMm = 6;
    // a table that runs over a page shows its heading again on the next one, so room is kept for it on every page
    const heads = sheet.tables.map(t => ({ top: Math.round(t.headTop * canvas.height), h: Math.round((t.headBottom - t.headTop) * canvas.height), from: t.headBottom * canvas.height, to: t.bottom * canvas.height }));
    const headMm = fitsOne || !heads.length ? 0 : topMm + (Math.max(...heads.map(t => t.h)) * pageW) / canvas.width;
    const pages = planPdfPages({ canvasHeightPx: canvas.height, canvasWidthPx: canvas.width, pageWidthMm: pageW, contentHeightMm: pageH - foot - headMm, breakCandidatesPx: sheet.rows.map(r => r * canvas.height + 2) });
    pages.forEach((slice, i) => {
      if (i > 0) pdf.addPage();
      const head = i > 0 ? heads.find(t => slice.startPx > t.from && slice.startPx < t.to - 8) : undefined; const headH = head?.h || 0; const h = Math.max(1, slice.endPx - slice.startPx);
      const part = document.createElement('canvas'); part.width = canvas.width; part.height = h + headH;
      const ctx = part.getContext('2d'); if (!ctx) throw new Error('The browser could not draw the page');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, part.width, part.height);
      if (head) ctx.drawImage(canvas, 0, head.top, canvas.width, headH, 0, 0, canvas.width, headH);
      ctx.drawImage(canvas, 0, slice.startPx, canvas.width, h, 0, headH, canvas.width, h);
      pdf.addImage(part.toDataURL('image/jpeg', 0.96), 'JPEG', 0, i > 0 ? topMm : 0, pageW, (part.height * pageW) / canvas.width);
      if (pages.length > 1) { pdf.setFont('helvetica', 'normal'); pdf.setFontSize(7.5); pdf.setTextColor(110, 110, 110); pdf.text(`Page ${i + 1} of ${pages.length}`, pageW - 10, pageH - 4, { align: 'right' }); }
    });
  };

  const generatePdfObject = (targetEl: HTMLElement): Promise<jsPDF> => captureInTurn(() => drawPdfObject(targetEl));

  const drawPdfObject = async (targetEl: HTMLElement): Promise<jsPDF> => {
    if (type === 'DGD' && dgdModel) {
      return buildDgdFormatPdfDoc(dgdModel);
    }
    const origWindowGetComputedStyle = window.getComputedStyle;
    window.getComputedStyle = function(elt: Element, pseudoElt?: string | null) {
      const real = origWindowGetComputedStyle.call(window, elt, pseudoElt);
      return createSafeComputedStyle(real);
    };

    const restoreImages = await prepareImagesForCapture(targetEl);
    let measured: SheetMeasure = { rows: [], tables: [] };

    try {
      // High-DPI canvas capture with modern color translation in clone
      // Fix 14 T6: the HBL draws its pages one by one below; drawing the whole set first as well only doubled the wait
      const canvas = type === 'HBL' ? document.createElement('canvas') : await html2canvas(targetEl, {
        scale: 2.4,
        useCORS: true,
        logging: false,
        backgroundColor: '#ffffff',
        scrollX: 0,
        scrollY: 0,
        windowWidth: targetEl.scrollWidth,
        windowHeight: targetEl.scrollHeight,
        onclone: (clonedDoc: Document) => {
          const win = clonedDoc.defaultView || window;
          const origCloned = win.getComputedStyle;
          win.getComputedStyle = function(elt: Element, pseudoElt?: string | null) {
            const real = origCloned.call(win, elt, pseudoElt);
            return createSafeComputedStyle(real);
          };

          // Remove scroll/overflow clipping on all parents in the clone
          let curr: HTMLElement | null = clonedDoc.getElementById(targetEl.id) || clonedDoc.body;
          while (curr && curr !== clonedDoc.body) {
            curr.style.overflow = 'visible';
            curr.style.maxHeight = 'none';
            curr.style.height = 'auto';
            curr = curr.parentElement;
          }
          if (clonedDoc.body) {
            clonedDoc.body.style.overflow = 'visible';
            clonedDoc.body.style.maxHeight = 'none';
            clonedDoc.body.style.height = 'auto';
          }

          // Sanitize inline styles in clonedDoc
          const allEls = clonedDoc.querySelectorAll('*');
          allEls.forEach((el) => {
              const node = el as HTMLElement;
            if (node.style && node.style.cssText && hasModernColor(node.style.cssText)) {
              node.style.cssText = convertModernColorToRgb(node.style.cssText);
            }
          });

          // The sheet's screen outline is not part of the document
          const sheet = clonedDoc.getElementById('printable-document'); if (sheet) { sheet.style.border = 'none'; sheet.style.borderRadius = '0'; sheet.style.boxShadow = 'none'; }
          // VGM / EGM / IGM: the PDF draws its own navy footer on every A4 page.
          if (isManifestDoc) {
            clonedDoc.querySelectorAll('[data-doc-footer]').forEach((node) => {
              (node as HTMLElement).style.display = 'none'; // the clone lives in another window, so instanceof HTMLElement is always false here
            });
          }
          // where a page may be cut is read from the copy that is drawn: the sheet on screen wraps its lines differently
          measured = measureSheet((targetEl.id ? clonedDoc.getElementById(targetEl.id) : null) || sheet);
        }
      });

      if (isManifestDoc) {
        return buildManifestPdf(canvas, targetEl, measured);
      }

      const imgData = canvas.toDataURL('image/jpeg', 0.98);
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4'
      });

      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = pdf.internal.pageSize.getHeight();

      if (type === 'HBL') {
        const page1El = document.getElementById('hbl-page-1');
        const page2El = document.getElementById('hbl-page-2');

        const pagesToRender: HTMLElement[] = [];
        if (page1El) pagesToRender.push(page1El);
        if (page2El) pagesToRender.push(page2El);

        if (pagesToRender.length === 0 && targetEl) {
          pagesToRender.push(targetEl);
        }

        const marginX = 6;
        const marginY = 6;
        const maxWidth = pdfWidth - (marginX * 2); // 198 mm
        const maxHeight = pdfHeight - (marginY * 2); // 285 mm

        for (let i = 0; i < pagesToRender.length; i++) {
          const el = pagesToRender[i];
          const pageCanvas = await html2canvas(el, {
            scale: 2.4,
            useCORS: true,
            logging: false,
            backgroundColor: '#ffffff',
            scrollX: 0,
            scrollY: 0,
            windowWidth: el.scrollWidth,
            windowHeight: el.scrollHeight,
            onclone: (clonedDoc: Document) => {
              const win = clonedDoc.defaultView || window;
              const origCloned = win.getComputedStyle;
              win.getComputedStyle = function(elt: Element, pseudoElt?: string | null) {
                const real = origCloned.call(win, elt, pseudoElt);
                return createSafeComputedStyle(real);
              };

              let curr: HTMLElement | null = clonedDoc.getElementById(el.id) || clonedDoc.body;
              while (curr && curr !== clonedDoc.body) {
                curr.style.overflow = 'visible';
                curr.style.maxHeight = 'none';
                curr.style.height = 'auto';
                curr = curr.parentElement;
              }
              if (clonedDoc.body) {
                clonedDoc.body.style.overflow = 'visible';
                clonedDoc.body.style.maxHeight = 'none';
                clonedDoc.body.style.height = 'auto';
              }

              const allEls = clonedDoc.querySelectorAll('*');
              allEls.forEach((el) => {
              const node = el as HTMLElement;
                if (node.style && node.style.cssText && hasModernColor(node.style.cssText)) {
                  node.style.cssText = convertModernColorToRgb(node.style.cssText);
                }
              });
            }
          });

          const pImgData = pageCanvas.toDataURL('image/jpeg', 0.98);
          const pImgRatio = pageCanvas.width / pageCanvas.height;
          let renderWidth = maxWidth;
          let renderHeight = renderWidth / pImgRatio;

          if (renderHeight > maxHeight) {
            renderHeight = maxHeight;
            renderWidth = renderHeight * pImgRatio;
          }

          const posX = marginX + ((maxWidth - renderWidth) / 2);
          const posY = marginY;

          if (i > 0) {
            pdf.addPage();
          }
          pdf.addImage(pImgData, 'JPEG', posX, posY, renderWidth, renderHeight);
        }

        return pdf;
      }

      if (type === 'DO' || type === 'ARRIVAL_NOTICE' || type === 'INVOICE') {
        // Proportionally scale to guarantee 100% of the document fits inside A4 with clean margins
        const marginX = 8;
        const marginY = 8;
        const maxWidth = pdfWidth - (marginX * 2); // 194 mm
        const maxHeight = pdfHeight - (marginY * 2); // 281 mm

        const imgRatio = canvas.width / canvas.height;
        let renderWidth = maxWidth;
        let renderHeight = renderWidth / imgRatio;

        // Fix 14 R1: a long invoice / DO goes over several pages instead of being shrunk until nobody can read it
        if (renderHeight > maxHeight * 1.3 && type !== 'ARRIVAL_NOTICE') {
          addPagedSheet(pdf, canvas, measured);
          return pdf;
        }

        if (renderHeight > maxHeight) {
          renderHeight = maxHeight;
          renderWidth = renderHeight * imgRatio;
        }

        const posX = marginX + ((maxWidth - renderWidth) / 2);
        const posY = marginY;

        pdf.addImage(imgData, 'JPEG', posX, posY, renderWidth, renderHeight);

        if (type === 'ARRIVAL_NOTICE') {
          // Preview image = exactly this PDF page: an A4-ratio sheet with the notice at the same position and size
          const pvScale = canvas.width / renderWidth; // canvas px per mm
          const pv = document.createElement('canvas');
          pv.width = Math.round(pdfWidth * pvScale);
          pv.height = Math.round(pdfHeight * pvScale);
          const pctx = pv.getContext('2d');
          if (pctx) {
            pctx.fillStyle = '#ffffff';
            pctx.fillRect(0, 0, pv.width, pv.height);
            pctx.drawImage(canvas, Math.round(posX * pvScale), Math.round(posY * pvScale), Math.round(renderWidth * pvScale), Math.round(renderHeight * pvScale));
            manifestPagesRef.current = [pv.toDataURL('image/jpeg', 0.85)];
          }
        }
      } else {
        addPagedSheet(pdf, canvas, measured);
      }

      return pdf;
    } finally {
      restoreImages();
      window.getComputedStyle = origWindowGetComputedStyle;
    }
  };

  // Auto-generate high-res PDF preview stream whenever active document changes
  useEffect(() => {
    let isCancelled = false;

    // Reset previous blob
    if (pdfBlobUrl) {
      URL.revokeObjectURL(pdfBlobUrl);
      setPdfBlobUrl(null);
    }
    setPdfPages([]);
    previewJobRef.current = null;
    setPreviewFailed(false);
    manifestPagesRef.current = [];

    if (!activePrintDoc) return;

    if (type === 'DO' || type === 'HBL' || type === 'ARRIVAL_NOTICE' || type === 'INVOICE' || type === 'DGD' || type === 'BOOKING_CONFIRMATION' || type === 'CSN') {
      setPreviewMode('pdf');
      setZoomLevel(82);
    }

    let previewDone: (url: string | null) => void = () => {};
    const job = new Promise<string | null>(resolve => { previewDone = resolve; });
    previewJobRef.current = job;
    const timer = setTimeout(async () => {
      if (isCancelled) return;
      const targetEl = (
        type === 'DO' ? document.getElementById('delivery-order-doc') :
        type === 'ARRIVAL_NOTICE' ? document.getElementById('arrival-notice-doc') :
        type === 'INVOICE' ? document.getElementById('tax-invoice-doc') :
        type === 'HBL' ? (document.getElementById('hbl-document-set') || document.getElementById('hbl-page-1') || printDocRef.current) :
        printDocRef.current
      ) || printDocRef.current;
      if (!targetEl) { previewDone(null); return; }

      setIsGeneratingPreview(true);
      try {
        for (let i = 0; i < 100 && !isCancelled && targetEl.querySelector('[data-print-loading]'); i++) await new Promise(r => setTimeout(r, 100));
        const pdf = await generatePdfObject(targetEl);
        if (!isCancelled && pdf) {
          const blob = pdf.output('blob');
          const url = URL.createObjectURL(blob);
          setPdfBlobUrl(url);
          previewDone(url);
          if (showsPageImages) setPdfPages([...manifestPagesRef.current]);
        }
      } catch (err) {
        // Fix 9 E11: a build stopped because the preview was closed (or the page changed) is not an error
        if (isCancelled || !targetEl.isConnected) return;
        console.error('Auto preview PDF generation failed:', err);
        setPreviewFailed(true);
      } finally {
        previewDone(null);
        if (!isCancelled) {
          setIsGeneratingPreview(false);
        }
      }
    }, 220);

    return () => {
      isCancelled = true;
      clearTimeout(timer);
      previewDone(null);
    };
  }, [activePrintDoc?.type, activePrintDoc?.data, docPrefix, activePrintDoc?.data?.id, activePrintDoc?.data?.doNumber, activePrintDoc?.data?.hblNumber, activePrintDoc?.data?.invoiceNumber, activeTab, companySeal, effectiveLogoUrl, effectiveLetterheadUrl, effectiveSignatureUrl, firmDetails?.letterheadTagline, firmDetails?.tradeName, firmDetails?.legalName, firmDetails?.registeredAddress, firmDetails?.gstin, firmDetails?.pan, (firmDetails as any)?.cin, firmDetails?.iec, firmDetails?.website]);

  const handleDownloadFullHbl = () => captureInTurn(saveFullHbl);
  const saveFullHbl = async () => {
    setIsGeneratingPdf(true);
    showToast('info', 'Compiling Full HBL', 'Rendering all 3 pages (Face, Annexure & Terms)...');

    // If not already in 'all' view, switch so all 3 pages are mounted in DOM
    if (activeTab !== 'all') {
      setActiveTab('all');
      await new Promise(resolve => setTimeout(resolve, 250));
    }

    const origWindowGetComputedStyle = window.getComputedStyle;
    window.getComputedStyle = function(elt: Element, pseudoElt?: string | null) {
      const real = origWindowGetComputedStyle.call(window, elt, pseudoElt);
      return createSafeComputedStyle(real);
    };

    try {
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4'
      });

      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = pdf.internal.pageSize.getHeight();

      const pageIds = ['hbl-page-1', 'hbl-page-2', 'hbl-page-3'];
      let addedCount = 0;

      for (let i = 0; i < pageIds.length; i++) {
        let pageEl = document.getElementById(pageIds[i]);
        if (!pageEl) {
          pageEl = document.getElementById(`hbl-export-page-${i + 1}`);
        }
        if (!pageEl) continue;

        const restorePageImgs = await prepareImagesForCapture(pageEl);
        let canvas: HTMLCanvasElement;
        try {
          canvas = await html2canvas(pageEl, {
            scale: 2.2,
            useCORS: true,
            logging: false,
            backgroundColor: '#ffffff',
            onclone: (clonedDoc: Document) => {
              const win = clonedDoc.defaultView || window;
              const origCloned = win.getComputedStyle;
              win.getComputedStyle = function(elt: Element, pseudoElt?: string | null) {
                const real = origCloned.call(win, elt, pseudoElt);
                return createSafeComputedStyle(real);
              };

              const allEls = clonedDoc.querySelectorAll('*');
              allEls.forEach((el) => {
              const node = el as HTMLElement;
                if (node.style && node.style.cssText && hasModernColor(node.style.cssText)) {
                  node.style.cssText = convertModernColorToRgb(node.style.cssText);
                }
              });
            }
          });
        } finally {
          restorePageImgs();
        }

        const imgData = canvas.toDataURL('image/jpeg', 0.95);
        const imgH = (canvas.height * pdfWidth) / canvas.width;

        if (addedCount > 0) {
          pdf.addPage();
        }
        pdf.addImage(imgData, 'JPEG', 0, 0, pdfWidth, Math.min(pdfHeight, imgH));
        addedCount++;
      }

      const cleanDocNumber = (data.hblNumber || 'HBL').replace(/[^a-zA-Z0-9_-]/g, '_');
      const fileName = `HBL_${cleanDocNumber}_COMPLETE_SET.pdf`;
      pdf.save(fileName);

      showToast('success', 'Complete HBL Downloaded', `${fileName} (All 3 Pages) saved.`);
    } catch (err: any) {
      console.error('PDF compilation error:', err);
      showToast('warning', 'Direct Print Fallback', 'Opening print preview for all pages.');
      window.print();
    } finally {
      window.getComputedStyle = origWindowGetComputedStyle;
      setIsGeneratingPdf(false);
    }
  };

  const handleDownloadPdf = async () => {
    const cleanDocNumber = (
      type === 'HBL' ? data.hblNumber :
      type === 'MBL' ? data.mblNumber :
      type === 'DO' ? (data.doNumber || data.id) :
      type === 'INVOICE' ? data.invoiceNumber :
      type === 'QUOTE' ? data.quoteNumber :
      type === 'DGD' ? (data.isBlankTemplate ? 'FORMAT_SAMPLE' : `${dgdNumberFor(data, dgShipments || [], docPrefix)}_${data.unNumber || 'UN'}`) :
      type === 'ARRIVAL_NOTICE' ? (data.hblNumber || data.lineIgmNumber || 'ARRIVAL') :
      type === 'VGM' ? (buildVgmPrintModel(data, printCtx).vgmNumber || data.containerNumber || 'VGM') :
      type === 'EGM' ? (buildEgmPrintModel(data, printCtx).egmNumber || 'EGM') :
      type === 'IGM' ? (buildIgmPrintModel(data, printCtx).igmNumber || 'IGM') :
      type === 'COVER_NOTE' ? (data.policyNumber || data.id || 'COVER_NOTE') :
      type === 'CREDIT_NOTE' ? (data.creditNoteNumber || 'CREDIT_NOTE') :
      type === 'DEBIT_NOTE' ? (data.debitNoteNumber || 'DEBIT_NOTE') :
      type === 'LR' ? (data.lrNumber || data.tripNumber || 'LR') :
      type === 'BOOKING_CONFIRMATION' ? (data.bookingNo || data.jobId) :
      type === 'CSN' ? (data.voyage || data.hbls?.[0]?.hblNumber || 'CSN') :
      type === 'RECEIPT' ? (data.payment?.receiptNo || 'Receipt') :
      type === 'STATEMENT' && data?.kind === 'customer' ? `Statement-${data.statement?.party?.name || 'Customer'}` :
      'Document'
    ).replace(/[^a-zA-Z0-9_-]/g, '_');

    // R26: files are named <TYPE>_<number>.pdf, with the type shown once (EGM_<number>.pdf, not EGM_EGM_<number>.pdf)
    const fileName = new RegExp(`^${type}[_-]`, 'i').test(cleanDocNumber) ? `${cleanDocNumber}.pdf` : `${type}_${cleanDocNumber}.pdf`;

    // Fast path: if preview PDF blob is already generated, download directly!
    // Fix 14 T5: Download pressed while the preview is still being made waits for it. Two at once spoiled each other's
    // colours and the download failed.
    if (!pdfBlobUrl) setIsGeneratingPdf(true);
    const readyUrl = pdfBlobUrl || (await previewJobRef.current);
    if (readyUrl) {
      setIsGeneratingPdf(false);
      const a = document.createElement('a');
      a.href = readyUrl;
      a.download = fileName;
      a.click();
      showToast('success', 'Download Complete', `${fileName} saved to your computer.`);
      return;
    }

    const element = (
      type === 'DO' ? document.getElementById('delivery-order-doc') :
      type === 'ARRIVAL_NOTICE' ? document.getElementById('arrival-notice-doc') :
      type === 'INVOICE' ? document.getElementById('tax-invoice-doc') :
      type === 'HBL' ? (document.getElementById('hbl-document-set') || document.getElementById('hbl-page-1') || printDocRef.current) :
      printDocRef.current
    ) || printDocRef.current;
    if (!element) return;

    setIsGeneratingPdf(true);
    showToast('info', 'Generating PDF', 'Rendering high-resolution vector document...');

    try {
      const pdf = await generatePdfObject(element);
      pdf.save(fileName);
      showToast('success', 'Download Complete', `${fileName} saved to your computer.`);
    } catch (err) {
      console.error('PDF generation error:', err);
      showToast('warning', 'Opening Print Dialog', 'Direct PDF render fallback initiated.');
      window.print();
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  // Fix 14 S1: the customer link of the job this document belongs to (a link made from the job number opened nothing)
  const linkJobId = shipments.find((s: any) => s.id === data.shipmentId || s.id === data.jobId || (data.hblNumber && s.hblNo === data.hblNumber) || (data.mblNumber && s.mblNo === data.mblNumber))?.id || '';
  const handleCopyLink = async () => {
    const made = await jobTrackingToken(linkJobId);
    if (!made.token) { showToast('error', 'Could not make a tracking link', made.error || 'Try again.'); return; }
    const url = trackingUrlOf(made.token);
    if (!(await copyText(url))) { showToast('error', 'Not copied', `${COPY_REFUSED} The link: ${url}`); return; }
    setCopiedLink(true);
    showToast('success', 'Link Copied', 'The tracking link of this job is copied. It shows milestones only, no prices or documents.');
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const getWatermarkText = () => {
    if (type === 'HBL') {
      if (data.status === 'Cancelled') return 'CANCELLED';
      if (data.status === 'Draft' || !data.status) return 'DRAFT - NOT NEGOTIABLE';
      if (selectedCopy === 'COPY NON-NEGOTIABLE') return 'NON-NEGOTIABLE COPY';
      if (selectedCopy === 'TELEX RELEASED') return 'SURRENDERED / TELEX RELEASE';
      return selectedCopy;
    }
    if (type === 'MBL') {
      if (data.status === 'Telex Released' || data.status === 'Surrendered') return 'SURRENDERED / TELEX RELEASE';
      return 'CARRIER MASTER B/L';
    }
    if (type === 'DO') {
      if (data.status === 'Pending Charges' || data.paymentCleared === false) {
        return 'UNAUTHORIZED - CHARGES PENDING';
      }
      return 'OFFICIAL DELIVERY ORDER';
    }
    if (type === 'INVOICE') return 'ORIGINAL FOR RECIPIENT';
    if (type === 'QUOTE') return 'OFFICIAL QUOTATION';
    if (type === 'DGD') return 'IMO DANGEROUS GOODS DECLARATION';
    if (type === 'ARRIVAL_NOTICE') return 'CARGO ARRIVAL ADVICE';
    if (type === 'VGM') return 'SOLAS VGM VERIFIED GROSS MASS';
    if (type === 'EGM') return 'EXPORT GENERAL MANIFEST';
    if (type === 'IGM') return 'IMPORT GENERAL MANIFEST';
    if (type === 'COVER_NOTE') return 'MARINE INSURANCE COVER NOTE';
    if (type === 'CREDIT_NOTE') return 'GST CREDIT NOTE';
    if (type === 'DEBIT_NOTE') return 'GST DEBIT NOTE';
    if (type === 'LR') return 'LORRY RECEIPT';
    if (type === 'BOOKING_CONFIRMATION') return 'BOOKING CONFIRMATION';
    if (type === 'CSN') return '';
    if (type === 'RECEIPT') return 'PAYMENT RECEIPT';
    return 'ORIGINAL';
  };

  if (!activePrintDoc) return null;

  // Fix 11 H3: receipts, statements and LRs are gated too (missingFirmFieldsFor)
  const missingFirmFields = !data?.isBlankTemplate ? missingFirmFieldsFor(type || '', firmDetails as any) : [];
  const isPrintBlocked = missingFirmFields.length > 0;
  const dgdModel = type === 'DGD'
    ? (data?.isBlankTemplate
        ? buildBlankDgdModel({
            firmDetails,
            logoUrl: effectiveLogoUrl,
            nextDocNo: '',
          })
        : buildDgdPrintModel({
            item: { ...data, declarationNumber: data.declarationNumber || dgdNumberFor(data, dgShipments || [], docPrefix) },
            dgShipments,
            shipments,
            hbls,
            mbls,
            managedContainers,
            parties,
            vgmDeclarations,
            firmDetails,
            logoUrl: effectiveLogoUrl,
            docPrefix,
          }))
    : null;
  const dgdMissingFields = (type === 'DGD' && !data?.isBlankTemplate && dgdModel)
    ? validateDgdRequiredFields({
        shipperName: dgdModel.shipperText.split('\n')[0] || '',
        consigneeName: dgdModel.consigneeText.split('\n')[0] || '',
        pol: dgdModel.portOfLoading,
        pod: dgdModel.portOfDischarge,
        vesselName: dgdModel.vesselAndVoyage.split('/')[0]?.trim() || '',
        voyageNumber: dgdModel.vesselAndVoyage.split('/')[1]?.trim() || '',
        containerNumber: dgdModel.containerNo,
        sealNumber: dgdModel.sealNo,
        carrierName: data.carrierName || 'LINE',
      })
    : [];
  const isDgdBlocked = type === 'DGD' && !data?.isBlankTemplate && Boolean(dgdModel?.vgmMismatch || dgdMissingFields.length > 0);
  // E6: an arrival notice with a placeholder (REVIEW, TBD, VERIFIED ENTRY, blank) cannot be downloaded or printed
  const noticeMissing = type === 'ARRIVAL_NOTICE'
    ? noticeMissingFields(enrichArrivalNotice(data || {}, { shipments: shipments as any[], hbls: hbls as any[], mbls: mbls as any[], chargeMaster: chargeMaster as any[], ddTariffs, managedContainers: managedContainers as any[], sailings: sailings as any[], rateFor: makeRateFor(allInvoices as any[], exchangeRates as any[]) }))
    : [];
  const noticeHbl = type === 'ARRIVAL_NOTICE' ? (hbls as any[]).find(h => String(h.hblNumber || '').toUpperCase() === String(data.hblNumber || '').toUpperCase()) : undefined;
  const noticeJob = type === 'ARRIVAL_NOTICE' ? findNoticeJob(data || {}, shipments as any[], hbls as any[]) : null;
  const isNoticeBlocked = noticeMissing.length > 0;

  return (
    <div
      onClick={() => setActivePrintDoc(null)}
      className="print-modal-overlay fixed inset-0 z-50 overflow-y-auto bg-black/85 backdrop-blur-md flex items-center justify-center p-2 sm:p-4"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="print-modal-container relative w-full max-w-5xl bg-[#0F1D33] border border-[#26395A] rounded-2xl shadow-2xl flex flex-col max-h-[96vh] overflow-hidden"
      >
        
        {/* Top Control Bar with Pinned Top-Right Close (X) */}
        <div className="px-4 sm:px-6 py-3 border-b border-[#1C2D4A] flex items-start justify-between gap-3 bg-[#16263F] shrink-0 no-print">
          <div className="flex flex-wrap items-center justify-between gap-3 flex-1 min-w-0">
          <div className="flex items-center gap-2.5">
            <span className="px-2.5 py-1 text-xs font-bold rounded-lg bg-[#E88B2A]/20 text-[#E88B2A] border border-[#E88B2A]/30 uppercase tracking-wider flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5" />
              {type === 'DO' ? 'DELIVERY ORDER' :
               type === 'HBL' ? 'HOUSE BILL OF LADING' :
               type === 'DGD' ? 'IMO DANGEROUS GOODS' :
               type === 'ARRIVAL_NOTICE' ? 'ARRIVAL NOTICE' :
               type === 'VGM' ? 'SOLAS VGM CERTIFICATE' :
               type === 'EGM' ? 'EXPORT GENERAL MANIFEST' :
               type === 'IGM' ? 'IMPORT GENERAL MANIFEST' :
               type === 'COVER_NOTE' ? 'MARINE INSURANCE' :
               type === 'CREDIT_NOTE' ? 'CREDIT NOTE' :
               type === 'DEBIT_NOTE' ? 'DEBIT NOTE' :
               type === 'LR' ? 'LORRY RECEIPT' :
               type === 'BOOKING_CONFIRMATION' ? 'BOOKING CONFIRMATION' :
               type === 'RECEIPT' ? 'PAYMENT RECEIPT' :
               type} Document Suite
            </span>
            <div>
              <span className="text-sm font-bold text-[#F4EFE6] font-mono block">
                {type === 'HBL' ? `House B/L ${data.hblNumber}` :
                 type === 'MBL' ? data.mblNumber :
                 type === 'DO' ? `Delivery Order ${data.doNumber}` :
                 type === 'INVOICE' ? data.invoiceNumber :
                 type === 'QUOTE' ? data.quoteNumber :
                 type === 'DGD' ? `IMO DGD ${data.unNumber} (${data.hblNumber || 'Hazmat'})` :
                 type === 'ARRIVAL_NOTICE' ? `Arrival Notice ${data.hblNumber || data.vesselVoyage || ''}` :
                 type === 'VGM' ? `VGM Declaration ${data.containerNumber || ''}` :
                 type === 'EGM' ? `EGM ${data.egmNumber || ''}` :
                 type === 'IGM' ? `IGM ${data.igmNumber || ''}` :
                 type === 'COVER_NOTE' ? `Marine Policy ${data.policyNumber || fallbackDocNo('MCI')}` :
                 type === 'CREDIT_NOTE' ? `Credit Note ${data.creditNoteNumber || fallbackDocNo('CN')}` :
                 type === 'DEBIT_NOTE' ? `Debit Note ${data.debitNoteNumber || fallbackDocNo('DN')}` :
                 type === 'BOOKING_CONFIRMATION' ? `Booking ${data.bookingNo || data.jobId}` :
                 type === 'CSN' ? `CSN reference copy · ${data.voyage || ''}` :
                 type === 'LR' ? `LR ${data.lrNumber || '—'} · ${data.containerNumber || ''}` :
                 type === 'RECEIPT' ? `Receipt ${data.payment?.receiptNo || '—'} · ${data.invoice?.invoiceNumber || ''}` :
                 type === 'STATEMENT' && data?.kind === 'customer' ? `Statement · ${data.statement?.party?.name || ''}` :
                 type === 'MANIFEST' ? `Cargo manifest · ${data.containerNumber || '—'}` :
                 type === 'STATEMENT' ? `Agent statement · ${data.agentName || ''}` :
                 'Document'}
              </span>
              <span className="text-[10px] text-[#A8A299]">
                {firmDetails?.tradeName || firmDetails?.legalName || 'Document'} • {data.status || 'Document Suite'}
              </span>
            </div>
          </div>

          {/* Quick Actions */}
          <div className="flex items-center flex-wrap gap-2">
            {/* Copy Selector for HBL (Only for Issued HBLs) */}
            {!isPrintBlocked && type === 'HBL' && (
              data.status === 'Draft' || !data.status ? (
                <span className="px-2.5 py-1 text-xs font-bold rounded-lg bg-amber-950 text-amber-300 border border-amber-800">
                  DRAFT WATERMARK
                </span>
              ) : (
                <select
                  value={selectedCopy}
                  onChange={e => setSelectedCopy(e.target.value as any)}
                  className="bg-[#0F1D33] border border-[#26395A] rounded-lg px-2.5 py-1.5 text-xs text-[#F4EFE6] font-semibold focus:outline-none focus:border-[#E88B2A]"
                  title="Select Bill of Lading watermark copy"
                >
                  <option value="ORIGINAL 1">Original 1 of 3 (First Original)</option>
                  <option value="ORIGINAL 2">Original 2 of 3 (Second Original)</option>
                  <option value="ORIGINAL 3">Original 3 of 3 (Third Original)</option>
                  <option value="COPY NON-NEGOTIABLE">Non-Negotiable Copy</option>
                  <option value="TELEX RELEASED">Telex Released / Surrendered</option>
                </select>
              )
            )}

            {type === 'BOOKING_CONFIRMATION' && !isPrintBlocked && <React.Suspense fallback={null}><BookingShareButtons jobId={data.jobId} onDownloadPdf={handleDownloadPdf} /></React.Suspense>}

            {/* Download PDF Button */}
            {!isPrintBlocked && (
            <button
              onClick={handleDownloadPdf}
              disabled={isGeneratingPdf || isNoticeBlocked || isDgdBlocked}
              className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-all shadow-md shadow-emerald-600/20 disabled:opacity-50"
              title={isDgdBlocked ? (dgdModel?.vgmMismatchMessage || 'Complete required DGD/VGM fields first') : `Download official ${type === 'DO' ? 'Delivery Order' : type === 'HBL' ? 'Combined Transport B/L' : type} PDF`}
            >
              {isGeneratingPdf ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Generating PDF...</span>
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  <span>
                    {type === 'HBL' ? 'Download HBL (PDF)' :
                     type === 'DO' ? 'Download Delivery Order (PDF)' :
                     type === 'DGD' ? 'Download DGD (PDF)' :
                     type === 'ARRIVAL_NOTICE' ? 'Download Arrival Notice (PDF)' :
                     type === 'VGM' ? 'Download VGM Certificate (PDF)' :
                     type === 'EGM' ? 'Download EGM (PDF)' :
                     type === 'IGM' ? 'Download IGM (PDF)' :
                     type === 'COVER_NOTE' ? 'Download Cover Note (PDF)' :
                     type === 'CREDIT_NOTE' ? 'Download Credit Note (PDF)' :
                     type === 'DEBIT_NOTE' ? 'Download Debit Note (PDF)' :
                     type === 'LR' ? 'Download LR (PDF)' :
                     type === 'BOOKING_CONFIRMATION' ? 'Download booking confirmation (PDF)' :
                     type === 'CSN' ? 'Download CSN copy (PDF)' :
                     type === 'RECEIPT' ? 'Download Receipt (PDF)' :
                     'Download PDF'}
                  </span>
                </>
              )}
            </button>
            )}

            {/* Print / Save as PDF Button */}
            {!isPrintBlocked && (
            <button
              onClick={handlePrint}
              disabled={isNoticeBlocked || isDgdBlocked}
              className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] transition-all shadow-md shadow-[#E88B2A]/20 disabled:opacity-50 disabled:cursor-not-allowed"
              title={isDgdBlocked ? (dgdModel?.vgmMismatchMessage || 'Complete required DGD/VGM fields first') : isNoticeBlocked ? 'Fill the missing arrival notice fields first' : 'Open browser print dialog for A4 printing'}
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print A4</span>
            </button>
            )}

            {/* B23: the public tracking link is hidden until the server-side portal lookup (D12) exists — a copied
                link only resolves inside the same browser today, so it would mislead an outside recipient. */}
          </div>
          </div>

          {/* Pinned Top-Right Close (X) Button */}
          <button
            type="button"
            onClick={() => setActivePrintDoc(null)}
            aria-label="Close Print Preview"
            title="Close Print Preview (ESC)"
            className="p-1.5 rounded-lg bg-[#0F1D33] hover:bg-rose-950/70 text-[#F4EFE6] hover:text-rose-300 border border-[#26395A] hover:border-rose-700/70 transition-colors shrink-0 self-start"
          >
            <X className="w-5 h-5 stroke-[2.5]" />
          </button>
        </div>

        {/* Blocking Gate when Firm Identity is Incomplete (TS1) */}
        {/* Round 11c fix 2 (Part 1.16): the block message is a clear checklist with links to the two settings pages. */}
        {isPrintBlocked ? (
          <div className="p-8 text-center space-y-4 bg-[#0A1628]">
            <div className="w-14 h-14 mx-auto rounded-full bg-rose-950/60 border border-rose-700 flex items-center justify-center text-rose-300">
              <AlertTriangle className="w-7 h-7" />
            </div>
            <h3 className="text-lg font-bold text-[#F4EFE6]">A few things to finish before this document can print</h3>
            <p className="text-xs text-[#A8A299] max-w-md mx-auto">
              This document ({String(type || "").replace(/_/g, " ")}) needs the company details below on file. Fill them in and it prints at once.
            </p>
            <div className="max-w-sm mx-auto bg-[#0F1D33] border border-rose-800/60 rounded-xl p-3 text-left text-xs space-y-2">
              <div className="text-[10px] font-bold uppercase text-rose-300 mb-1">Checklist:</div>
              {missingFirmFields.map(f => {
                // Fix 15b A9: each missing item opens the exact Settings tab that holds it
                const tab = settingsTabForMissing(f);
                const isBank = tab === 'bank';
                return (
                  <div key={f} className="flex items-start justify-between gap-2" data-print-missing={tab}>
                    <span className="text-[#F4EFE6] font-mono">☐ {f}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setActivePrintDoc(null);
                        openSettingsTab(tab, setActiveView);
                      }}
                      className="text-[10px] text-[#E88B2A] underline hover:text-[#F4EFE6]"
                      title={isBank ? 'Open Settings > Bank Accounts' : 'Open Settings > Firm Identity'}
                    >
                      {isBank ? 'Open Bank Accounts' : 'Open Firm Identity'}
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setActivePrintDoc(null);
                  openSettingsTab(settingsTabForMissing(missingFirmFields[0] || ''), setActiveView);
                }}
                className="px-4 py-2 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs"
              >
                Open Settings
              </button>
            </div>
          </div>
        ) : (
        <>
        {/* DGD VGM Mismatch Block Banner (Field Guide Fix 2) */}
        {type === 'DGD' && !data?.isBlankTemplate && dgdModel?.vgmMismatch && (
          <div className="px-6 py-3 bg-rose-950/50 border-b border-rose-800 text-xs no-print" data-testid="dgd-vgm-mismatch">
            <div className="font-bold text-rose-200 mb-1">DGD Print &amp; Download Stopped — Container VGM Mismatch (Box 12)</div>
            <p className="text-rose-100">{dgdModel.vgmMismatchMessage}</p>
          </div>
        )}
        {/* E6: an arrival notice with placeholders is not printable; say what is missing and where to fix it */}
        {isNoticeBlocked && (
          <div className="px-6 py-3 bg-rose-950/50 border-b border-rose-800 text-xs no-print" data-testid="notice-missing">
            <div className="font-bold text-rose-200 mb-1">This arrival notice can't be printed yet. Fill in:</div>
            <ul className="space-y-1">
              {noticeMissing.map(f => {
                const canFix = f.fixAt === 'hbl' ? !!noticeHbl : !!noticeJob;
                return (
                  <li key={f.key} className="flex items-center gap-3">
                    <span className="text-[#F4EFE6]">☐ {f.label}</span>
                    {canFix && (
                      <button
                        type="button"
                        className="text-[10px] text-[#E88B2A] underline hover:text-[#F4EFE6]"
                        onClick={() => {
                          if (f.fixAt === 'hbl' && noticeHbl) {
                            setViewParam(noticeHbl.hblNumber);
                            setActiveView('hbl');
                          } else if (noticeJob) {
                            setViewParam(noticeJob.id);
                            setActiveView('shipments');
                          }
                          setActivePrintDoc(null);
                        }}
                      >
                        {f.fixAt === 'hbl' ? 'Open the HBL' : 'Open the job'}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {/* Sub-bar for HBL: Page 1 (Face) vs Page 2 (Annexure) vs All Pages */}
        {type === 'HBL' && (
          <div className="px-6 py-1.5 bg-[#0A1628] border-b border-[#1C2D4A] flex items-center justify-between text-xs no-print">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                onClick={() => setActiveTab('front')}
                className={`px-3 py-1 rounded-md font-semibold transition-colors text-xs flex items-center gap-1.5 ${
                  activeTab === 'front'
                    ? 'bg-[#E88B2A] text-[#0A1628]'
                    : 'text-[#A8A299] hover:text-[#F4EFE6]'
                }`}
              >
                <span>Page 1: Combined Transport B/L</span>
              </button>
              <button
                onClick={() => setActiveTab('annexure')}
                className={`px-3 py-1 rounded-md font-semibold transition-colors text-xs flex items-center gap-1.5 ${
                  activeTab === 'annexure'
                    ? 'bg-[#E88B2A] text-[#0A1628]'
                    : 'text-[#A8A299] hover:text-[#F4EFE6]'
                }`}
              >
                <span>Page 2: Container Annexure</span>
              </button>
              <button
                onClick={() => setActiveTab('all')}
                className={`px-3 py-1 rounded-md font-semibold transition-colors text-xs flex items-center gap-1.5 ${
                  activeTab === 'all'
                    ? 'bg-[#E88B2A] text-[#0A1628]'
                    : 'text-[#A8A299] hover:text-[#F4EFE6]'
                }`}
                title="View both pages together"
              >
                <span>All Pages (Whole HBL)</span>
              </button>
            </div>

            <div className="hidden sm:flex items-center gap-3 text-[11px] text-[#A8A299]">
              <span>B/L No: <strong className="text-[#F4EFE6] font-mono">{data.hblNumber || '—'}</strong></span>
            </div>
          </div>
        )}

        {/* Round 11 fix 1 (B11): a company without its own document prefix is asked for one (never MAPS) */}
        {needsDocPrefix && (
          <div data-doc="prefix-banner" className="px-4 sm:px-6 py-2 bg-amber-950/60 border-b border-amber-800 flex flex-wrap items-center gap-2 text-xs no-print shrink-0">
            <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
            <span className="text-amber-100">
              Your document number needs your own prefix (for example {prefixSuggestion || 'ACME'}). It is used for VGM, EGM, IGM and your other documents.
            </span>
            {canChangeCompanySettings(currentUser?.role) ? (
              <>
                <input
                  value={prefixInput}
                  onChange={e => setPrefixInput(e.target.value.toUpperCase())}
                  placeholder={prefixSuggestion || 'PREFIX'}
                  maxLength={6}
                  className="w-24 bg-[#16263F] border border-[#26395A] rounded px-2 py-1 text-[#F4EFE6] font-mono uppercase"
                />
                <button onClick={saveDocPrefix} className="px-3 py-1 rounded bg-[#E88B2A] text-[#0A1628] font-bold">Save prefix</button>
              </>
            ) : (
              <span className="text-amber-200 font-semibold">Ask a Super Admin to set it in Settings &gt; Document Numbering Series.</span>
            )}
          </div>
        )}

        {/* Preview View Mode & Scaling Bar */}
        <div className="px-4 sm:px-6 py-2 bg-[#0C1524] border-b border-[#1C2D4A] flex flex-wrap items-center justify-between gap-3 text-xs no-print shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold text-[#A8A299]">Preview Mode:</span>
            <div className="flex items-center bg-[#16263F] p-0.5 rounded-lg border border-[#26395A]">
              <button
                onClick={() => setPreviewMode('pdf')}
                className={`px-3 py-1 rounded-md text-xs font-bold transition-all flex items-center gap-1.5 ${
                  previewMode === 'pdf'
                    ? 'bg-[#E88B2A] text-[#0A1628] shadow-sm'
                    : 'text-[#A8A299] hover:text-[#F4EFE6]'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>PDF Preview</span>
                <span className={`text-[9px] px-1.5 py-0.2 rounded font-mono font-bold ${
                  previewMode === 'pdf' ? 'bg-black/20 text-[#0A1628]' : 'bg-emerald-950 text-emerald-400 border border-emerald-800'
                }`}>
                  Exact PDF
                </span>
              </button>

              <button
                onClick={() => setPreviewMode('document')}
                className={`px-3 py-1 rounded-md text-xs font-bold transition-all flex items-center gap-1.5 ${
                  previewMode === 'document'
                    ? 'bg-[#E88B2A] text-[#0A1628] shadow-sm'
                    : 'text-[#A8A299] hover:text-[#F4EFE6]'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Document Sheet</span>
              </button>
            </div>
          </div>

          {/* Right-hand controls */}
          <div className="flex items-center gap-3">
            {previewMode === 'document' && (
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-[#A8A299]">Zoom:</span>
                <button
                  onClick={() => setZoomLevel(prev => Math.max(50, prev - 10))}
                  className="p-1 rounded bg-[#16263F] hover:bg-[#1E3860] text-[#F4EFE6] border border-[#26395A]"
                  title="Zoom Out"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="text-[11px] font-mono font-bold text-[#F4EFE6] w-10 text-center">
                  {zoomLevel}%
                </span>
                <button
                  onClick={() => setZoomLevel(prev => Math.min(150, prev + 10))}
                  className="p-1 rounded bg-[#16263F] hover:bg-[#1E3860] text-[#F4EFE6] border border-[#26395A]"
                  title="Zoom In"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => setZoomLevel(100)}
                  className={`px-2 py-0.5 rounded text-[10px] border ${
                    zoomLevel === 100
                      ? 'bg-[#E88B2A]/20 text-[#E88B2A] border-[#E88B2A]/40'
                      : 'bg-[#16263F] hover:bg-[#1E3860] text-[#A8A299] border-[#26395A]'
                  }`}
                >
                  100%
                </button>
                <button
                  onClick={() => setZoomLevel(type === 'DO' ? 80 : 75)}
                  className={`px-2 py-0.5 rounded text-[10px] border ${
                    zoomLevel === (type === 'DO' ? 80 : 75)
                      ? 'bg-[#E88B2A]/20 text-[#E88B2A] border-[#E88B2A]/40'
                      : 'bg-[#16263F] hover:bg-[#1E3860] text-[#A8A299] border-[#26395A]'
                  }`}
                  title="Fit whole A4 page to screen"
                >
                  Fit Page
                </button>
              </div>
            )}

            {previewMode === 'pdf' && (
              <div className="flex items-center gap-2 text-[11px] text-[#A8A299]">
                {isGeneratingPreview ? (
                  <span className="flex items-center gap-1.5 text-amber-300">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Generating high-res PDF...
                  </span>
                ) : (
                  <span className="flex items-center gap-1.5 text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Official A4 PDF Ready
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Printable Paper / PDF Area */}
        <div
          className={`preview-viewport relative flex-1 h-[calc(92vh-165px)] min-h-[540px] max-h-[calc(96vh-140px)] bg-[#131b26] flex justify-center ${
            previewMode === 'pdf' ? 'items-center overflow-hidden' : 'items-stretch overflow-y-auto overflow-x-auto'
          }`}
        >
          {/* 1. PDF Preview View (Embedded Native Chrome PDF Viewer) */}
          {previewMode === 'pdf' && (
            <div className="w-full h-full p-2 sm:p-4 flex flex-col items-center justify-center no-print">
              {pdfBlobUrl && showsPageImages && pdfPages.length > 0 ? (
                // VGM / EGM / IGM: show the exact A4 pages of the PDF as images. This renders in every
                // browser (an embedded PDF viewer is blank in many setups) and cannot differ from the file.
                <div
                  data-testid="pdf-preview-pages"
                  className="w-full max-w-4xl max-h-[calc(100vh-15rem)] min-h-[420px] overflow-y-auto rounded-xl border border-[#26395A] shadow-2xl bg-[#525659] p-4 space-y-4"
                >
                  {pdfPages.map((src, i) => (
                    <img
                      key={i}
                      data-testid="pdf-preview-page"
                      src={src}
                      alt={`${type} PDF page ${i + 1} of ${pdfPages.length}`}
                      className="block mx-auto w-full max-w-[794px] bg-white shadow-xl"
                    />
                  ))}
                </div>
              ) : pdfBlobUrl && !showsPageImages ? (
                <iframe
                  src={`${pdfBlobUrl}#toolbar=1&navpanes=0&view=FitH`}
                  className="w-full h-full max-w-4xl min-h-[560px] rounded-xl border border-[#26395A] shadow-2xl bg-[#525659]"
                  title="Official PDF Preview"
                />
              ) : previewFailed ? (
                <div className="flex flex-col items-center justify-center p-12 text-center text-[#A8A299]">
                  <AlertTriangle className="w-10 h-10 text-[#E88B2A] mb-3" />
                  <p className="text-base font-bold text-[#F4EFE6]">The PDF preview could not be rendered</p>
                  <p className="text-xs mt-1 max-w-md">Switch to Document Sheet to check the document, or use Print A4.</p>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center p-12 text-center text-[#A8A299]">
                  <Loader2 className="w-10 h-10 text-[#E88B2A] animate-spin mb-3" />
                  <p className="text-base font-bold text-[#F4EFE6]">
                    Rendering Official {type === 'DO' ? 'Delivery Order' : type === 'HBL' ? 'Combined Transport B/L' : type} PDF...
                  </p>
                  <p className="text-xs text-[#A8A299] mt-1 max-w-md">
                    Building high-resolution vector PDF in exact {type === 'HBL' ? 'Combined Transport B/L & Container Annexure' : 'official'} format
                  </p>
                </div>
              )}
            </div>
          )}

          {/* 2. Document Sheet View (and always mounted for capture) */}
          <div
            className={`print-area-wrapper w-full p-4 sm:p-8 flex justify-center items-start ${
              previewMode === 'pdf' ? 'absolute -left-[99999px] -top-[99999px] pointer-events-none opacity-0' : 'min-h-full'
            }`}
          >
            <div
              style={previewMode === 'document' ? { transform: `scale(${zoomLevel / 100})`, transformOrigin: 'top center' } : undefined}
              className="w-full max-w-[850px] flex justify-center"
            >
              <div
                id="printable-document"
                ref={printDocRef}
                className={`printable-area w-full bg-white text-zinc-900 shadow-2xl rounded-sm border border-zinc-300 text-xs leading-relaxed font-sans relative overflow-visible ${
                  type === 'BOOKING_CONFIRMATION' || type === 'CSN' ? 'manifest-doc min-w-[780px]' : isManifestDoc || type === 'DGD' ? 'manifest-doc' : (type === 'DO' || type === 'HBL' || type === 'ARRIVAL_NOTICE') ? 'p-2 sm:p-3' : 'p-8 sm:p-10'
                }`}
              >
            
            {/* Background Watermark — B3: a statement of account carries no "ORIGINAL" watermark */}
            {type !== 'DO' && type !== 'HBL' && type !== 'ARRIVAL_NOTICE' && type !== 'DGD' && type !== 'STATEMENT' && !(type === 'MANIFEST' && data.isDraft) && (
              <div className="absolute inset-0 overflow-hidden flex items-center justify-center pointer-events-none select-none opacity-[0.035] z-0">
                <span style={{ transform: 'rotate(-35deg)' }} className="text-6xl font-black tracking-widest text-black uppercase text-center whitespace-nowrap">
                  {getWatermarkText()}
                </span>
              </div>
            )}

            {/* ══════════════════════════════════════════════════════════════════════════
               1. HOUSE BILL OF LADING (HBL) — EXACT OFFICIAL TEMPLATE FORMAT
               ══════════════════════════════════════════════════════════════════════════ */}
            {type === 'HBL' && (() => {
              const blNumber = data.hblNumber || '';
              const isDraft = data.status === 'Draft' || !data.status || blNumber.includes('DRAFT');
              const blNumberDisplay = !blNumber ? '—' : blNumber.includes('(DRAFT)') ? blNumber : (isDraft ? `${blNumber} (DRAFT)` : blNumber);

              const linkedHblShp = shipments.find((s) => s.id === data.shipmentId || (data.hblNumber && s.hblNo === data.hblNumber));
              const linkedDestAgent = parties.find((p) => p.id === linkedHblShp?.overseasAgentId || (linkedHblShp?.overseasAgentName && p.name === linkedHblShp.overseasAgentName));
              const linkedHblMbl = mbls.find((m) => m.mblNumber === parentMblNumber(data, mbls, shipments));
              // R12 / R32: an import runs the overseas origin port -> the Indian discharge port, worked out from the job when the HBL has it missing
              const hblRoute = routeForHbl(data, linkedHblShp, linkedHblMbl);

              const shipperName = data.shipperName || linkedHblShp?.shipperName || '';
              const shipperAddress = data.shipperAddress || linkedHblShp?.shipperAddress || '';

              // P3 / R11: consignee and notify print the name AND the full address
              const consigneeFull = data.consigneeText || (linkedHblShp ? `${linkedHblShp.consigneeName}${linkedHblShp.consigneeAddress ? `\n${linkedHblShp.consigneeAddress}` : ''}` : '');
              const consigneeBlock = resolvePartyBlock(consigneeFull, linkedHblShp, parties, 'consignee');
              const consigneeName = consigneeBlock.name;
              const consigneeRest = consigneeBlock.address;

              const notifyRaw = data.notifyPartyText || data.notifyParty || (linkedHblShp?.notifyPartyName ? `${linkedHblShp.notifyPartyName}${linkedHblShp.notifyPartyAddress ? `\n${linkedHblShp.notifyPartyAddress}` : ''}` : '');
              const notifyResolved = resolvePartyBlock(notifyRaw, linkedHblShp, parties, 'notify');
              // "SAME AS CONSIGNEE" (or nothing entered) prints the consignee's own name and address
              const notifyName = notifyResolved.name || consigneeBlock.name;
              const notifyRest = notifyResolved.name ? notifyResolved.address : consigneeBlock.address;

              const placeOfAcceptance = data.placeOfReceipt || data.placeOfAcceptance || linkedHblShp?.placeOfReceipt || '';
              const preCarriageBy = printable(data.preCarriageBy || linkedHblShp?.preCarriageBy || '');
              const portOfLoading = (hblRoute.isImport && !hblRoute.originMissing ? hblRoute.polName : getPortDisplayName(data.portOfLoading || linkedHblShp?.polName, data.polCode || linkedHblShp?.polCode)) || '—';
              const portOfDischarge = getPortDisplayName(data.portOfDischarge || linkedHblShp?.podName, data.podCode || linkedHblShp?.podCode) || '—';

              // R24: a destination agent prints only when the user chose or typed one; no placeholder text
              const rawDelivery = data.deliveryContact || data.destinationAgent || '';
              const agentDeliveryFallback = linkedDestAgent
                ? `${linkedDestAgent.name.toUpperCase()}\n${(linkedDestAgent.address || '').toUpperCase()}${linkedDestAgent.email ? `\nEMAIL: ${linkedDestAgent.email.toUpperCase()}` : ''}${linkedDestAgent.phone ? `\nTEL: ${linkedDestAgent.phone}` : ''}`
                : '';
              // E6: a placeholder such as "Jebel Ali Destination Agent (United Arab Emirates)" is never printed (first line is checked as typed)
              const rawDeliveryName = String(rawDelivery).split('\n')[0].replace(/\s*\(DESTINATION AGENT\)\s*$/i, '').trim();
              const deliveryContact = (rawDelivery && printable(rawDeliveryName) && !/nomination pending|to be nominated|lancia|lancer|mapsai\.in|destination agent\)?$/i.test(rawDelivery.trim()))
                ? rawDelivery
                : agentDeliveryFallback;
              const deliveryLines = deliveryContact.split('\n').filter(Boolean);

              const oceanVesselVoyage = joinParts([data.oceanVessel || linkedHblShp?.vesselName, data.voyageNo || linkedHblShp?.voyageNumber]) || '—';
              const placeOfDelivery = sanitizePortText(data.placeOfDelivery || data.fpodName) || portOfDischarge;
              const hblModes = printable(data.modesMeansOfTransport || data.modesOfTransport || linkedHblShp?.modeOfTransport) || (linkedHblShp?.mode === 'Ocean' ? 'SEA' : '');
              const hblRouteText = printable(data.routePlaceOfTransport) || (portOfLoading !== '—' && portOfDischarge !== '—' ? `${portOfLoading} - ${portOfDischarge}` : '');
              const hblService = (linkedHblShp?.serviceType || '').toUpperCase();
              const hblMarks = printableMarks(data.marksAndNumbers, linkedHblShp?.id || data.shipmentId);
              const hblDg = dgLine({
                ...(linkedHblShp || {}),
                ...(data.commodityClass === 'HAZARDOUS' ? { commodityClass: 'HAZARDOUS' } : {}),
                unNumber: data.unNumber || linkedHblShp?.unNumber,
                dgClass: data.dgClass || linkedHblShp?.dgClass,
                packingGroup: data.packingGroup,
                properShippingName: data.properShippingName,
              }, unLookupForPrint);

              const containersList = getHblContainerRows();
              const summedContainerPkgs = containersList.reduce((sum: number, c: any) => sum + (Number(c.packageCount) || 0), 0);
              const totalPackages = summedContainerPkgs > 0
                ? String(summedContainerPkgs)
                : (data.packageCountAndType?.split(' ')[0] || data.packageCount || '—');

              const cargoDescription = data.cargoDescription || '';
              // E1: the package count prints with its kind ("80 DRUMS"); an old record with no kind prints "80 PACKAGES"
              const hblPkgKind = cleanPackagesText(containersList.find((c: any) => c.packageDescription)?.packageDescription || String(data.packageCountAndType || '').replace(/^[\d,.\s]+/, '') || 'PACKAGES').toUpperCase();

              const numericGross = typeof data.grossWeightKg === 'number'
                ? data.grossWeightKg
                : containersList.reduce((s: number, c: any) => s + (Number(c.grossWeightKg) || 0), 0);
              const rawNumericNet = typeof data.netWeightKg === 'number'
                ? enteredNetWeight(numericGross, data.netWeightKg)
                : containersList.reduce((s: number, c: any) => s + enteredNetWeight(c.grossWeightKg, c.netWeightKg), 0);
              const numericNet = numericGross > 0 && rawNumericNet > numericGross ? numericGross : rawNumericNet;

              const grossWtFormatted = numericGross > 0
                ? `${numericGross.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} KGS`
                : '—';

              const netWtFormatted = numericNet > 0
                ? `${numericNet.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} KGS`
                : '—';

              const isOnBoardRecorded = !isDraft && Boolean(linkedHblShp?.atd || data.shippedOnBoardDate);
              const onBoardDateLabel = formatDateStandard(linkedHblShp?.atd || data.shippedOnBoardDate || '');

              const freightTerm = data.freightTerm ? `*FREIGHT ${data.freightTerm.toUpperCase()}*` : '';
              const freightPayableAt = data.freightPayableAt || portOfLoading;
              const numberOfOriginals = data.numberOfOriginals ? `${data.numberOfOriginals} (${data.numberOfOriginals === 3 ? 'THREE' : data.numberOfOriginals})` : '3 (THREE)';
              const placeAndDateOfIssue = joinParts([data.placeOfIssue || firmDetails?.city, formatDateStandard(data.dateOfIssue || getSystemDate()).toUpperCase()], ', ') || '—';

              // H3: NVOCC signs its own House B/L as Carrier using Tenant Legal Name — NEVER a shipping line's name
              const carrierName = (firmDetails?.legalName || firmDetails?.tradeName || '').toUpperCase();
              const asAgentsCarrier = carrierName;

              const showPage1 = previewMode === 'pdf' || activeTab === 'front' || activeTab === 'all';
              const showPage2 = previewMode === 'pdf' || activeTab === 'annexure' || activeTab === 'all';

              return (
                <div id="hbl-document-set" className="w-full max-w-[760px] mx-auto space-y-6">
                  {/* ─────────────────────────────────────────────────────────────
                      PAGE 1: COMBINED TRANSPORT BILL OF LADING
                      ───────────────────────────────────────────────────────────── */}
                  {showPage1 && (
                    <div
                      id="hbl-page-1"
                      className="relative z-10 bg-white text-black font-sans text-[8px] leading-tight select-text w-full p-2"
                    >
                      {/* Fix 9 C14: a cancelled HBL prints CANCELLED; an amended one prints AMENDED - Rev n with the date */}
                      {data.status === 'Cancelled' && (
                        <div className="mb-1.5 p-1.5 border-4 border-rose-600 text-rose-700 text-center font-black tracking-[0.3em] text-base" data-hbl-print-cancelled>
                          CANCELLED{data.cancelReason ? <span className="block text-[9px] tracking-normal font-bold">Reason: {data.cancelReason}{data.cancelledAt ? ` · ${formatDateStandard(data.cancelledAt)}` : ''}</span> : null}
                        </div>
                      )}
                      {amendedPrintMark(data, (iso: string) => formatDateStandard(iso)) && (
                        <div className="mb-1.5 p-1 border-2 border-amber-600 text-amber-800 text-center font-black tracking-widest text-[10px]" data-hbl-print-amended>
                          {amendedPrintMark(data, (iso: string) => formatDateStandard(iso))}
                        </div>
                      )}
                      {/* Document Title Header with Dynamic Firm Letterhead / Logo */}
                      {effectiveLetterheadUrl && (
                        <div className="mb-1.5 border-b border-black pb-1 flex justify-center bg-white">
                          <img
                            src={effectiveLetterheadUrl}
                            alt="Firm Letterhead Banner"
                            className="max-h-16 w-full object-contain"
                            crossOrigin="anonymous"
                          />
                        </div>
                      )}
                      <div className="flex items-center justify-between py-1 mb-1">
                        <div className="w-28 flex items-center">
                          {effectiveLogoUrl && (
                            <img
                              src={effectiveLogoUrl}
                              alt="Firm Logo"
                              className="max-h-8 max-w-[110px] object-contain"
                              crossOrigin="anonymous"
                            />
                          )}
                        </div>
                        <h1 className="text-[13px] font-bold tracking-wider uppercase text-black font-sans text-center">
                          COMBINED TRANSPORT BILL OF LADING
                        </h1>
                        <div className="w-40 text-right text-[7px] font-bold uppercase text-black leading-tight break-words" data-hbl-firm-name>
                          {firmDetails?.tradeName || firmDetails?.legalName || ''}
                        </div>
                      </div>

                      {/* Main Boxed Layout */}
                      <div className="border border-black divide-y divide-black bg-white">
                        {/* Row 1: Left (Shipper, Consignee, Notify) & Right (BL Number + Barcode, Image, Terms) */}
                        <div className="grid grid-cols-2 divide-x divide-black">
                          {/* Left Column: Stacked Shipper, Consignee, Notify */}
                          <div className="divide-y divide-black flex flex-col justify-between">
                            {/* SHIPPER */}
                            <div className="p-2 min-h-[72px]">
                              <div className="font-bold uppercase text-[7.5px] text-black mb-0.5">SHIPPER</div>
                              <div className="font-bold text-[8.5px] leading-snug">{shipperName}</div>
                              <div className="whitespace-pre-line text-[8px] leading-snug text-black mt-0.5">
                                {shipperAddress}
                              </div>
                            </div>

                            {/* CONSIGNEE */}
                            <div className="p-2 min-h-[88px]">
                              <div className="font-bold uppercase text-[7.5px] text-black mb-0.5">CONSIGNEE</div>
                              <div className="font-bold text-[8.5px] leading-snug">{consigneeName}</div>
                              <div className="whitespace-pre-line text-[8px] leading-snug text-black mt-0.5">
                                {consigneeRest}
                              </div>
                            </div>

                            {/* NOTIFY PARTY */}
                            <div className="p-2 min-h-[72px]">
                              <div className="font-bold uppercase text-[7.5px] text-black mb-0.5">NOTIFY PARTY</div>
                              <div className="font-bold text-[8.5px] leading-snug">{notifyName}</div>
                              <div className="whitespace-pre-line text-[8px] leading-snug text-black mt-0.5">
                                {notifyRest}
                              </div>
                            </div>
                          </div>

                          {/* Right Column: Stacked (1) B/L Number + Barcode, (2) Image, (3) Terms */}
                          <div className="divide-y divide-black flex flex-col justify-between">
                            {/* 1. B/L Number & Barcode */}
                            <div className="flex flex-col">
                              {/* Top row of B/L block: B/L NUMBER | Number */}
                              <div className="flex border-b border-black text-[8px]">
                                <div className="w-[110px] p-1.5 font-bold uppercase text-[7.5px] text-black border-r border-black shrink-0">
                                  B/L NUMBER
                                </div>
                                <div className="p-1.5 font-bold font-mono text-[8.5px] text-black tracking-wide truncate">
                                  {blNumberDisplay}
                                </div>
                              </div>

                              {/* Barcode Graphic centered cleanly below B/L Number */}
                              <div className="py-2 px-4 flex justify-center items-center">
                                <svg className="w-[75%] max-w-[240px] h-7" viewBox="0 0 160 30" preserveAspectRatio="none">
                                  <rect x="0" y="0" width="3" height="30" fill="black" />
                                  <rect x="5" y="0" width="1" height="30" fill="black" />
                                  <rect x="8" y="0" width="4" height="30" fill="black" />
                                  <rect x="14" y="0" width="2" height="30" fill="black" />
                                  <rect x="18" y="0" width="1" height="30" fill="black" />
                                  <rect x="21" y="0" width="3" height="30" fill="black" />
                                  <rect x="26" y="0" width="2" height="30" fill="black" />
                                  <rect x="30" y="0" width="5" height="30" fill="black" />
                                  <rect x="37" y="0" width="2" height="30" fill="black" />
                                  <rect x="41" y="0" width="1" height="30" fill="black" />
                                  <rect x="44" y="0" width="3" height="30" fill="black" />
                                  <rect x="49" y="0" width="4" height="30" fill="black" />
                                  <rect x="55" y="0" width="1" height="30" fill="black" />
                                  <rect x="58" y="0" width="2" height="30" fill="black" />
                                  <rect x="62" y="0" width="4" height="30" fill="black" />
                                  <rect x="68" y="0" width="2" height="30" fill="black" />
                                  <rect x="72" y="0" width="1" height="30" fill="black" />
                                  <rect x="75" y="0" width="3" height="30" fill="black" />
                                  <rect x="80" y="0" width="5" height="30" fill="black" />
                                  <rect x="87" y="0" width="2" height="30" fill="black" />
                                  <rect x="91" y="0" width="1" height="30" fill="black" />
                                  <rect x="94" y="0" width="4" height="30" fill="black" />
                                  <rect x="100" y="0" width="2" height="30" fill="black" />
                                  <rect x="104" y="0" width="3" height="30" fill="black" />
                                  <rect x="109" y="0" width="1" height="30" fill="black" />
                                  <rect x="112" y="0" width="4" height="30" fill="black" />
                                  <rect x="118" y="0" width="2" height="30" fill="black" />
                                  <rect x="122" y="0" width="5" height="30" fill="black" />
                                  <rect x="129" y="0" width="2" height="30" fill="black" />
                                  <rect x="133" y="0" width="1" height="30" fill="black" />
                                  <rect x="136" y="0" width="3" height="30" fill="black" />
                                  <rect x="141" y="0" width="4" height="30" fill="black" />
                                  <rect x="147" y="0" width="2" height="30" fill="black" />
                                  <rect x="151" y="0" width="1" height="30" fill="black" />
                                  <rect x="154" y="0" width="4" height="30" fill="black" />
                                </svg>
                              </div>
                            </div>

                            {/* 2. Official Company Seal Box (Only renders on Released B/Ls with a tenant-uploaded seal — TS4) */}
                            <div className="relative bg-white flex items-center justify-center p-1.5 h-[92px] border-t border-b border-black overflow-hidden group select-none">
                              {isDraft ? (
                                <span className="text-[8px] font-mono text-amber-700 font-bold uppercase text-center px-2">
                                  DRAFT B/L — SEAL WITHHELD
                                </span>
                              ) : effectiveSealUrl ? (
                                <img
                                  src={effectiveSealUrl}
                                  alt="Official Company Seal"
                                  className="max-h-full max-w-full object-contain mx-auto"
                                  crossOrigin="anonymous"
                                />
                              ) : (
                                <span className="no-print text-[8px] font-mono text-zinc-400 uppercase text-center px-2" data-html2canvas-ignore="true">
                                  Upload Official Carrier Seal in Settings
                                </span>
                              )}

                              {/* On-Screen Upload / Change Seal Quick Button (Hidden from Print) */}
                              <div className="no-print absolute top-1 right-1 opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1 z-20">
                                <label className="px-1.5 py-0.5 rounded text-[8px] font-bold bg-[#E88B2A] text-slate-950 shadow hover:bg-[#d47b1c] cursor-pointer flex items-center gap-1">
                                  <span>{companySeal ? 'Change Seal' : 'Upload Seal'}</span>
                                  <input
                                    type="file"
                                    accept="image/*"
                                    className="hidden"
                                    onChange={async e => {
                                      const file = e.target.files?.[0];
                                      if (file) {
                                        try {
                                          // Fix 11 B10: saved for the whole company (by path), not only in this browser
                                          if (await uploadCompanySeal(file)) showToast('success', 'Company Seal Updated', 'Saved for your company: it prints on HBLs for every login.');
                                        } catch {
                                          showToast('error', 'Upload Failed', 'Could not process the selected image.');
                                        }
                                      }
                                    }}
                                  />
                                </label>
                                {companySeal && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      removeCompanySeal().then(ok => { if (ok) showToast('info', 'Seal Removed', 'The company seal was removed for every login.'); });
                                    }}
                                    className="px-1.5 py-0.5 rounded text-[8px] font-bold bg-rose-600 text-white shadow hover:bg-rose-500 cursor-pointer"
                                    title="Reset to default carrier seal"
                                  >
                                    Reset
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* 3. Legal Terms Block */}
                            <div className="p-2 text-[6.5px] leading-[1.25] text-justify text-black space-y-1">
                              <p>
                                Received by the Carrier the Goods as specified below in apparent good order and condition unless otherwise stated to be transported to such place as agreed, authorised or permitted herein and subject to all terms and conditions appearing on the front and reverse of this Bill of Lading which the Merchant agrees by accepting this Bill of Lading, any local privileges and customs notwithstanding.
                              </p>
                              <p>
                                The particulars given below as stated by the shipper and the weight, measure, quantity, condition, contents and the value of goods are unknown to the carrier. In WITNESS whereof one (1) original Bill of Lading has been signed if not otherwise stated hereafter, the same being accomplished, the other(s), if any, to be void. If required by the Carrier one (1) original Bill of Lading must be surrendered duly endorsed in exchange for the Goods or Delivery Order.
                              </p>
                              <p>
                                One of the MTD(s) must be surrendered duly endorsed in exchange for the goods. In witness whereof the original MTD all of this tenor and date have been signed in the number indicated below, one of which being accomplished the other(s) to be void.
                              </p>
                            </div>
                          </div>
                        </div>

                        {/* Row 2: Acceptance, Pre-Carriage, POL, POD & Delivery Contact */}
                        <div className="grid grid-cols-12 divide-x divide-black">
                          {/* Left 7 cols: 2x2 grid */}
                          <div className="col-span-7 divide-y divide-black">
                            <div className="grid grid-cols-2 divide-x divide-black">
                              <div className="p-1.5 min-h-[36px]">
                                <div className="font-bold uppercase text-[7px] text-black">PLACE OF ACCEPTANCE</div>
                                <div className="font-bold text-[8.5px] uppercase mt-0.5">{placeOfAcceptance}</div>
                              </div>
                              <div className="p-1.5 min-h-[36px]">
                                <div className="font-bold uppercase text-[7px] text-black">PRE-CARRIAGE BY</div>
                                <div className="font-bold text-[8.5px] uppercase mt-0.5">{preCarriageBy}</div>
                              </div>
                            </div>
                            <div className="grid grid-cols-2 divide-x divide-black">
                              <div className="p-1.5 min-h-[36px]">
                                <div className="font-bold uppercase text-[7px] text-black">PORT OF LOADING</div>
                                <div className="font-bold text-[8.5px] uppercase mt-0.5">{portOfLoading}</div>
                              </div>
                              <div className="p-1.5 min-h-[36px]">
                                <div className="font-bold uppercase text-[7px] text-black">PORT OF DISCHARGE</div>
                                <div className="font-bold text-[8.5px] uppercase mt-0.5">{portOfDischarge}</div>
                              </div>
                            </div>
                          </div>

                          {/* Right 5 cols: TO OBTAIN DELIVERY CONTACT */}
                          <div className="col-span-5 p-1.5 min-h-[72px] flex flex-col justify-between">
                            <div>
                              <div className="font-bold uppercase text-[7px] text-black mb-0.5">TO OBTAIN DELIVERY CONTACT</div>
                              <div className="font-bold text-[8px] leading-tight uppercase">
                                {deliveryLines[0]}
                              </div>
                              <div className="text-[7px] leading-tight whitespace-pre-line uppercase mt-0.5">
                                {deliveryLines.slice(1).join('\n')}
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Row 3: Vessel / Place of Delivery / Modes of Transport */}
                        <div className="grid grid-cols-4 divide-x divide-black text-[7.5px]">
                          <div className="p-1.5 min-h-[34px]">
                            <div className="font-bold uppercase text-[7px] text-black">OCEAN VESSEL / VOYAGE</div>
                            <div className="font-bold text-[8.5px] uppercase mt-0.5">{oceanVesselVoyage}</div>
                          </div>
                          <div className="p-1.5 min-h-[34px]">
                            <div className="font-bold uppercase text-[7px] text-black">PLACE OF DELIVERY</div>
                            <div className="font-bold text-[8.5px] uppercase mt-0.5">{placeOfDelivery}</div>
                          </div>
                          <div className="p-1.5 min-h-[34px]">
                            <div className="font-bold uppercase text-[7px] text-black">MODES/MEANS OF TRANSPORT</div>
                            <div className="font-bold text-[8.5px] uppercase mt-0.5">{hblModes}</div>
                          </div>
                          <div className="p-1.5 min-h-[34px]">
                            <div className="font-bold uppercase text-[7px] text-black">ROUTE/PLACE OF TRANSPORT</div>
                            <div className="font-bold text-[8.5px] uppercase mt-0.5">{hblRouteText}</div>
                          </div>
                        </div>

                        {/* Row 4: Cargo Particulars Header Table */}
                        <div>
                          <div className="grid grid-cols-12 divide-x divide-black text-[7px] font-bold uppercase text-black text-center bg-white border-b border-black">
                            <div className="col-span-2 py-1 px-1 text-left">
                              <div>CONTAINER NO</div>
                              <div>MARKS & NUMBERS</div>
                            </div>
                            <div className="col-span-1 py-1 px-1 flex items-center justify-center">
                              NO OF PKGS
                            </div>
                            <div className="col-span-5 py-1 px-1 flex items-center justify-center">
                              DESCRIPTION OF GOODS & PACKAGES
                            </div>
                            <div className="col-span-3 py-1 px-1 flex items-center justify-center">
                              TOTAL GR. WT. (KGS)
                            </div>
                            <div className="col-span-1 py-1 px-1 flex items-center justify-center">
                              VOL (CBM)
                            </div>
                          </div>

                          {/* Cargo Particulars Body */}
                          <div className="grid grid-cols-12 divide-x divide-black min-h-[320px] text-[8px] leading-tight bg-white">
                            {/* Col 1: Container / Marks */}
                            <div className="col-span-2 p-1.5 text-black font-mono text-[7.5px] whitespace-pre-line" data-hbl-containers>
                              {/* H8: the containers (and seals, only when entered) print here on a draft exactly as on the final */}
                              {containersList.filter((c: any) => (c.containerNumber || '').trim()).map((c: any, ci: number) => (
                                <div key={`${c.containerNumber}-${ci}`} className="mb-1">
                                  <div className="font-bold">{c.containerNumber}</div>
                                  {(c.sealNumber || '').trim() && <div>SEAL: {c.sealNumber}</div>}
                                </div>
                              ))}
                              {hblMarks}
                            </div>

                            {/* Col 2: No of Pkgs */}
                            <div className="col-span-1 p-1.5 text-center font-bold text-black text-[8.5px]">
                              {totalPackages}{totalPackages !== '—' ? ` ${hblPkgKind}` : ''}
                            </div>

                            {/* Col 3: Description of Goods & Packages */}
                            <div className="col-span-5 p-1.5 flex flex-col justify-between">
                              <div className="space-y-1">
                                <div className="font-bold uppercase text-[8px] text-black">
                                  SAID TO CONTAIN / WEIGH & MEASURE
                                </div>
                                <div className="whitespace-pre-line text-[7.5px] leading-snug text-black">
                                  {cargoDescription}
                                </div>
                                {hblDg && (
                                  <div className="font-bold text-[7.5px] leading-snug text-black uppercase mt-1">{hblDg}</div>
                                )}
                              </div>
                            </div>

                            {/* Col 4: Total Gr. Wt & Floating Stamps */}
                            <div className="col-span-3 p-1.5 flex flex-col justify-between">
                              <div className="text-left font-bold text-black">
                                <div className="text-[8.5px]">{grossWtFormatted}</div>
                                <div className="text-[7.5px] mt-1 text-black font-semibold">NET WT</div>
                                <div className="text-[8.5px]">{netWtFormatted}</div>
                              </div>

                              {/* Stamps: Received for Shipment vs Shipped on Board (only when ATD recorded), Freight Term, Draft */}
                              <div className="my-2 space-y-2 text-center">
                                <div className="font-bold text-[9px] uppercase tracking-wider text-black">
                                  {isOnBoardRecorded ? (
                                    <>
                                      SHIPPED ON BOARD
                                      <span className="block text-[7.5px] font-mono font-normal">DATE: {onBoardDateLabel}</span>
                                    </>
                                  ) : (
                                    'RECEIVED FOR SHIPMENT'
                                  )}
                                </div>
                                <div className="font-bold text-[10px] uppercase tracking-wide text-black">
                                  {freightTerm}
                                </div>
                                {(hblService === 'FCL' || hblService === 'LCL') && (
                                  <div className="text-right text-[7.5px] font-bold text-black pr-2">
                                    <div>{hblService}/{hblService}</div>
                                    <div>{hblService === 'FCL' ? 'CY/CY' : 'CFS/CFS'}</div>
                                  </div>
                                )}
                                {isDraft && (
                                  <div className="font-black text-[13px] tracking-widest text-black uppercase">
                                    DRAFT
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Col 5: Volume CBM */}
                            <div className="col-span-1 p-1.5 text-center font-bold text-black text-[8px]">
                              {data.measurementCbm ? `${data.measurementCbm}` : ''}
                            </div>
                          </div>

                          {/* Particulars above furnished by consignor/consignee */}
                          <div className="border-t border-black py-0.5 text-center font-bold text-[7px] uppercase tracking-wider text-black">
                            PARTICULAR ABOVE FURNISHED BY CONSIGNOR/CONSIGNEE
                          </div>
                        </div>

                        {/* Row 5: Freight Terms & Issue Particulars */}
                        <div className="grid grid-cols-4 divide-x divide-black text-[7.5px]">
                          <div className="p-1.5">
                            <div className="font-bold uppercase text-[7px] text-black">PREPAID / COLLECT</div>
                            <div className="font-bold text-[8.5px] uppercase mt-0.5">{freightTerm}</div>
                          </div>
                          <div className="p-1.5">
                            <div className="font-bold uppercase text-[7px] text-black">FREIGHT PAYABLE AT</div>
                            <div className="font-bold text-[8.5px] uppercase mt-0.5">{freightPayableAt}</div>
                          </div>
                          <div className="p-1.5">
                            <div className="font-bold uppercase text-[7px] text-black">NO.OF ORIGINAL B/L(S)</div>
                            <div className="font-bold text-[8.5px] uppercase mt-0.5">{numberOfOriginals}</div>
                          </div>
                          <div className="p-1.5">
                            <div className="font-bold uppercase text-[7px] text-black">PLACE AND DATE OF ISSUE</div>
                            <div className="font-bold text-[8.5px] uppercase mt-0.5">{placeAndDateOfIssue}</div>
                          </div>
                        </div>

                        {/* Row 6: Jurisdiction Clause & Carrier Signature */}
                        <div className="grid grid-cols-12 divide-x divide-black">
                          {/* Jurisdiction and Law Clause (H3: Tenant Settings, zero UAE default, fixed typos) */}
                          <div className="col-span-8 p-1.5 text-[6px] leading-[1.2] text-justify space-y-0.5 text-black">
                            <p>
                              <strong className="font-bold">Jurisdiction and Law Clause: </strong>
                              {effectiveLawJurisdiction(firmDetails as any)}
                            </p>
                            <p>
                              <strong className="font-bold">Excess Value Description (Clause 6(4)): </strong>
                              The Merchant is responsible for returning any container, with interior clean, free of any dangerous goods placards, labels or markings, at the designated place, and within the free period following release, failing which the container may be treated as held under Carrier custody.
                            </p>
                            <p>
                              The carrier is entitled to collect a deposit from the Merchant at the time of release of the container which shall be remitted as security for payment of any sums due to the carrier, in particular for payment of all detention and demurrage and/or container indemnity as referred above. Carrier will not be liable for any misdeclaration of H.S. Code and all costs and consequences arising of misdeclaration will be on account of Shipper.
                            </p>
                          </div>

                          {/* Carrier Signature Box */}
                          <div className="col-span-4 p-1.5 flex flex-col justify-between text-[7.5px] min-h-[92px]">
                            <div>
                              <div className="font-bold uppercase text-black">
                                FOR: <span className="text-[8px]">{carrierName} as Carrier</span>
                              </div>
                            </div>

                            {isDraft ? (
                              <div className="my-2 p-1.5 border border-dashed border-amber-700 bg-amber-50 text-center">
                                <span className="font-mono font-bold text-[8px] text-amber-800 uppercase">
                                  DRAFT B/L — NOT NEGOTIABLE · NO CARRIER SEAL OR SIGNATURE
                                </span>
                              </div>
                            ) : (
                              <div className="my-1 relative">
                                {effectiveSealUrl ? (
                                  <div className="absolute -top-3 right-0 opacity-40 pointer-events-none">
                                    <img src={effectiveSealUrl} alt="Carrier Endorsement Stamp" className="h-10 max-w-[80px] object-contain" crossOrigin="anonymous" />
                                  </div>
                                ) : null}
                                {effectiveSignatureUrl ? (
                                  <img
                                    src={effectiveSignatureUrl}
                                    alt="Authorized Signature"
                                    className="h-7 max-w-[120px] object-contain mb-0.5"
                                    crossOrigin="anonymous"
                                  />
                                ) : (
                                  <div className="h-6"></div>
                                )}
                                <div className="font-bold uppercase text-[7px] text-black">
                                  AS AGENTS/CARRIER
                                </div>
                                <div className="font-bold uppercase text-[7.5px] text-black">
                                  {asAgentsCarrier}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* D14: DG Shipping MTO registration line (printed on every HBL when set) */}
                      {(firmDetails as any)?.mtoRegistrationNumber && (
                        <div className="pt-0.5 text-[7px] font-bold uppercase text-black" data-hbl-mto>
                          DG SHIPPING MTO REGN. NO: {(firmDetails as any).mtoRegistrationNumber}{(firmDetails as any)?.mtoExpiryDate ? ` (VALID TILL ${formatDateStandard((firmDetails as any).mtoExpiryDate)})` : ''}
                        </div>
                      )}

                      {/* D17: provenance line */}
                      <div className="pt-0.5 text-[6px] text-zinc-500" data-digitally-generated>{digitallyGeneratedLine}</div>

                      {/* Bottom Disclaimer & Page Number */}
                      <div className="pt-1 flex items-center justify-between text-[7px] font-bold uppercase text-black">
                        <div>
                          THE GOODS AND INSTRUCTIONS ARE ACCEPTED AND DEALT WITH SUBJECT TO THE STANDARD CONDITION PRINTED OVERLEAF/
                        </div>
                        <div>
                          PAGE 1
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Document Sheet Divider when viewing All Pages */}
                  {previewMode === 'document' && activeTab === 'all' && (
                    <div className="page-break my-6 border-t-2 border-dashed border-zinc-300 text-center relative no-print">
                      <span className="absolute -top-3 left-1/2 -translate-x-1/2 bg-white px-3 text-[10px] font-bold text-zinc-400 uppercase tracking-widest font-mono">
                        ▼ PAGE BREAK — ANNEXURE (PAGE 2) BELOW ▼
                      </span>
                    </div>
                  )}

                  {/* ─────────────────────────────────────────────────────────────
                      PAGE 2: CONTAINER ANNEXURE
                      ───────────────────────────────────────────────────────────── */}
                  {showPage2 && (
                    <div
                      id="hbl-page-2"
                      className="relative z-10 bg-white text-black font-sans text-[8.5px] leading-tight select-text w-full p-4 sm:p-6 min-h-[900px] flex flex-col justify-between"
                    >
                      <div>
                        {effectiveLetterheadUrl && (
                          <div className="mb-2 border-b border-black pb-1.5 flex justify-center bg-white">
                            <img
                              src={effectiveLetterheadUrl}
                              alt="Firm Letterhead Banner"
                              className="max-h-14 w-full object-contain"
                              crossOrigin="anonymous"
                            />
                          </div>
                        )}
                        {/* Centered Heading */}
                        <div className="text-center my-3 pb-1">
                          <h2 className="text-[12px] font-bold text-black uppercase tracking-normal">
                            Annexure for BL {blNumber}
                          </h2>
                        </div>

                        {/* Annexure Table */}
                        <div className="w-full border-t border-b border-black">
                          <table className="w-full text-left border-collapse text-[8px]">
                            <thead>
                              <tr className="border-b border-black text-black font-bold">
                                <th className="py-1 px-1">Container No</th>
                                <th className="py-1 px-1">Container Type</th>
                                <th className="py-1 px-1">Agent Seal No</th>
                                <th className="py-1 px-1">Pkg Cnt</th>
                                <th className="py-1 px-1">Pkg Description</th>
                                <th className="py-1 px-1 text-right">Gross Wt</th>
                                <th className="py-1 px-1 text-right">Net Wt</th>
                                <th className="py-1 px-1 text-right">VGM (KGS)</th>
                                <th className="py-1 px-1 text-right">CBM</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-zinc-200">
                              {containersList.map((cntr: any, idx: number) => {
                                const vgmKg = vgmKgForContainer(vgmDeclarations, cntr.containerNumber, data.shipmentId);
                                const fmt3 = (n: any) => Number(n) > 0 ? Number(n).toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 }) : '—';
                                return (
                                <tr key={idx} className="leading-snug">
                                  <td className="py-1 px-1 font-mono font-medium">{cntr.containerNumber}</td>
                                  <td className="py-1 px-1 font-mono">{cntr.containerType || '—'}</td>
                                  <td className="py-1 px-1 font-mono">{cntr.sealNumber || '—'}</td>
                                  <td className="py-1 px-1">{cntr.packageCount || '—'}</td>
                                  <td className="py-1 px-1 uppercase">{cleanPackagesText(cntr.packageDescription) || '—'}</td>
                                  <td className="py-1 px-1 text-right font-mono">{fmt3(cntr.grossWeightKg)}</td>
                                  <td className="py-1 px-1 text-right font-mono">{fmt3(enteredNetWeight(cntr.grossWeightKg, cntr.netWeightKg) > 0 ? Math.min(cntr.netWeightKg, Number(cntr.grossWeightKg) || cntr.netWeightKg) : 0)}</td>
                                  <td className="py-1 px-1 text-right font-mono">{vgmKg ? `${vgmKg.toLocaleString('en-US')}.000` : ''}</td>
                                  <td className="py-1 px-1 text-right font-mono">{Number(cntr.volumeCbm) > 0 ? cntr.volumeCbm : '—'}</td>
                                </tr>
                                );
                              })}
                              {(() => {
                                const tot = annexureTotals(containersList);
                                const f3 = (n: number | null) => n ? n.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 }) : '—';
                                return (
                                  <tr className="border-t-2 border-black font-bold">
                                    <td className="py-1 px-1 uppercase" colSpan={3}>Total ({containersList.length} container{containersList.length === 1 ? '' : 's'})</td>
                                    <td className="py-1 px-1">{tot.packages ? tot.packages.toLocaleString('en-US') : '—'}</td>
                                    <td className="py-1 px-1"></td>
                                    <td className="py-1 px-1 text-right font-mono">{f3(tot.gross)}</td>
                                    <td className="py-1 px-1 text-right font-mono">{f3(tot.net)}</td>
                                    <td className="py-1 px-1"></td>
                                    <td className="py-1 px-1 text-right font-mono">{tot.cbm ? Number(tot.cbm.toFixed(3)) : '—'}</td>
                                  </tr>
                                );
                              })()}
                            </tbody>
                          </table>
                        </div>
                      </div>

                      {/* Page 2 Bottom Footer */}
                      <div className="pt-4 flex justify-end text-[8px] font-bold uppercase text-black">
                        PAGE 2
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* ══════════════════════════════════════════════════════════════════════════
               1D. DELIVERY ORDER (DO) — CLASSIC LETTERHEAD FORMAT
               ══════════════════════════════════════════════════════════════════════════ */}
            {type === 'DO' && (() => {
              // Round 11c (C5): everything printed comes from the DO record; blank when unknown, never a sample value
              const doView = buildDoPrintView(data);
              // E1/E3: seal and signature stamp only on an issued (final) delivery order
              const doSigned = ['Issued', 'Delivered', 'Expired'].includes(String(data.status || ''));
              const consigneeName = doView.consigneeName;
              const deliverToText = doView.deliverTo;
              const cfsLine1 = doView.cfsLine1;
              const cfsLine2 = doView.cfsLine2;
              const containersList = doView.containers;
              const fallbackDoValidTill = doView.validTill;

              return (
                <div id="delivery-order-doc" className="relative z-10 font-sans bg-white text-black border border-black text-[9.5px] leading-normal select-text w-full max-w-[760px] mx-auto">
                  {effectiveLetterheadUrl && (
                    <div className="border-b border-black px-4 py-1.5 bg-white flex justify-center">
                      <img
                        src={effectiveLetterheadUrl}
                        alt="Firm Letterhead"
                        className="max-h-14 w-full object-contain"
                        crossOrigin="anonymous"
                      />
                    </div>
                  )}
                  {/* Header: Same Company Seal Logo as HBL/Settings + Firm Name + Address */}
                  <div className="border-b border-black py-2.5 px-4 flex items-center justify-between gap-3 bg-white">
                    {/* Brand Logo (Same as Company Seal) */}
                    <div className="w-36 shrink-0 flex items-center justify-start">
                      {effectiveLogoUrl && (
                        <img
                          src={effectiveLogoUrl}
                          alt="Firm Logo"
                          className="max-h-14 max-w-[140px] object-contain"
                          crossOrigin="anonymous"
                        />
                      )}
                    </div>

                    {/* Centered Company Details */}
                    <div className="flex-1 text-center min-w-0 px-2">
                      <h1 className={`${(firmDetails?.tradeName || firmDetails?.legalName || '').length > 42 ? 'text-[13px]' : 'text-[16px]'} font-bold text-black tracking-normal leading-snug break-words`}>
                        {firmDetails?.tradeName || firmDetails?.legalName || '—'}
                      </h1>
                      {firmDetails?.legalName && firmDetails?.tradeName && firmDetails.legalName.trim() !== firmDetails.tradeName.trim() && (
                        <div className="text-[9.5px] font-semibold text-black leading-snug">
                          {firmDetails.legalName}
                        </div>
                      )}
                      <div className="text-[9px] text-black mt-0.5 leading-relaxed">
                        <div>{firmDetails?.registeredAddress || '—'}</div>
                        <div>
                          GST NO: {firmDetails?.gstin || '—'} &nbsp;&nbsp;&nbsp;&nbsp; PAN: {firmDetails?.pan || '—'}
                        </div>
                      </div>
                    </div>

                    <div className="w-36 shrink-0" />
                  </div>

                  {/* Title Bar */}
                  <div className="border-b border-black py-1.5 text-center bg-white">
                    <h2 className="text-[11.5px] font-bold uppercase tracking-wider text-black leading-normal">
                      DELIVERY ORDER
                    </h2>
                  </div>

                  {/* TO Section */}
                  <div className="border-b border-black px-4 py-2.5 text-[9.5px] leading-relaxed text-black bg-white">
                    <div>TO,</div>
                    <div>THE MANAGER{(cfsLine1 || cfsLine2) ? ',' : ''}</div>
                    {cfsLine1 && <div className="uppercase">{cfsLine1}{cfsLine2 ? ',' : ''}</div>}
                    {cfsLine2 && <div className="uppercase">{cfsLine2}</div>}
                  </div>

                  {/* 2-Column Info Grid */}
                  <div className="border-b border-black px-4 py-2.5 text-[9.5px] leading-relaxed bg-white">
                    <div className="grid grid-cols-2 gap-x-8">
                      {/* Left Column */}
                      <div className="space-y-1">
                        <div className="flex items-baseline">
                          <span className="w-[145px] shrink-0 text-black">DO Number:</span>
                          <span className="font-bold text-black uppercase">{data.doNumber}</span>
                        </div>
                        <div className="flex items-baseline">
                          <span className="w-[145px] shrink-0 text-black">Vessel/Voyage:</span>
                          <span className="font-bold text-black uppercase">{data.vesselVoyage}</span>
                        </div>
                        <div className="flex items-baseline">
                          <span className="w-[145px] shrink-0 text-black">Load Port:</span>
                          <span className="font-bold text-black uppercase">{data.loadPort}</span>
                        </div>
                        <div className="flex items-baseline">
                          <span className="w-[145px] shrink-0 text-black">Final Place of Delivery:</span>
                          <span className="font-bold text-black uppercase">{data.finalPlaceOfDelivery || data.dischargePort}</span>
                        </div>
                        <div className="flex items-baseline">
                          <span className="w-[145px] shrink-0 text-black">BL Number:</span>
                          <span className="font-bold text-black uppercase">{data.blNumber}</span>
                        </div>
                        <div className="flex items-baseline" data-do-mbl>
                          <span className="w-[145px] shrink-0 text-black">MBL No.:</span>
                          <span className="font-bold text-black uppercase">{doMblNumber(data, shipments as any[], mbls as any[])}</span>
                        </div>
                        <div className="flex items-baseline">
                          <span className="w-[145px] shrink-0 text-black">Cargo Description:</span>
                          <span className="font-bold text-black uppercase">{data.cargoDescription}</span>
                        </div>
                        <div className="flex items-baseline">
                          <span className="w-[145px] shrink-0 text-black">HS CODE :</span>
                          <span className="font-bold text-black uppercase">{doView.hsCode}</span>
                        </div>
                      </div>

                      {/* Right Column */}
                      <div className="space-y-1">
                        <div className="flex items-baseline">
                          <span className="w-[120px] shrink-0 text-black">DO Date:</span>
                          <span className="font-bold text-black uppercase">{formatDateStandard(data.doDate) || data.doDate}</span>
                        </div>
                        <div className="flex items-baseline">
                          <span className="w-[120px] shrink-0 text-black">Arrival Date:</span>
                          <span className="font-bold text-black uppercase">{formatDateStandard(data.arrivalDate) || data.arrivalDate}</span>
                        </div>
                        <div className="flex items-baseline">
                          <span className="w-[120px] shrink-0 text-black">Discharge Port:</span>
                          <span className="font-bold text-black uppercase">{data.dischargePort}</span>
                        </div>
                        <div className="flex items-baseline">
                          <span className="w-[120px] shrink-0 text-black">Destuffing Type:</span>
                          <span className="font-bold text-black uppercase">{doView.destuffing}</span>
                        </div>
                        <div className="flex items-baseline">
                          <span className="w-[120px] shrink-0 text-black">BL Date:</span>
                          <span className="font-bold text-black uppercase">{formatDateStandard(data.blDate) || data.blDate}</span>
                        </div>
                        <div className="flex items-baseline">
                          <span className="w-[120px] shrink-0 text-black">No. of Packages:</span>
                          <span className="font-bold text-black uppercase">{cleanPackagesText(doView.packages)}</span>
                        </div>
                        <div className="flex items-baseline">
                          <span className="w-[120px] shrink-0 text-black">Total Gross WT:</span>
                          <span className="font-bold text-black uppercase">{doView.grossWt}</span>
                        </div>
                        {doView.netWt && (
                          <div className="flex items-baseline">
                            <span className="w-[120px] shrink-0 text-black">Total Net WT:</span>
                            <span className="font-bold text-black uppercase">{doView.netWt}</span>
                          </div>
                        )}
                        {doView.validTill && (
                          <div className="flex items-baseline" data-do-validity>
                            <span className="w-[120px] shrink-0 text-black">DO Valid Till:</span>
                            <span className="font-bold text-black uppercase">{formatDateStandard(doView.validTill) || doView.validTill}</span>
                          </div>
                        )}
                        {doView.depositText && (
                          <div className="flex items-baseline" data-do-deposit>
                            <span className="w-[120px] shrink-0 text-black">Security Deposit:</span>
                            <span className="font-bold text-black uppercase">{doView.depositText}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Consignee & Notify Party Box */}
                  <div className="border-b border-black grid grid-cols-2 text-[9.5px] leading-relaxed bg-white">
                    {/* Consignee Column */}
                    <div className="px-4 py-2.5 border-r border-black min-h-[75px]">
                      <div className="font-bold uppercase mb-0.5">CONSIGNEE:</div>
                      <div className="font-bold uppercase text-[10px] leading-snug">{consigneeName}</div>
                      <div className="text-black uppercase mt-0.5 leading-snug whitespace-pre-line text-[9px]">
                        {doView.consigneeAddress}
                      </div>
                    </div>

                    {/* Notify Party Column */}
                    <div className="px-4 py-2.5 min-h-[75px]">
                      <div className="font-bold uppercase mb-0.5">NOTIFY PARTY:</div>
                      <div className="font-bold uppercase text-[10px]">{doView.notifyParty}</div>
                    </div>
                  </div>

                  {/* Letter Directive + Containers Table */}
                  <div className="border-b border-black px-4 py-2.5 text-[9.5px] leading-relaxed bg-white">
                    <p className="mb-0.5">Dear Sir/Madam,</p>
                    <p className="leading-snug">
                      Please deliver to <span className="font-bold">{deliverToText}</span> the following containers.
                    </p>
                    <p className="mt-0.5 mb-2.5">
                      It is required to take proper receipt for the same.
                    </p>

                    {/* Centered Containers Table with Non-Collapsing Separated Borders */}
                    <div className="my-2.5 flex justify-center">
                      <table className="w-full max-w-[530px] border-separate border-spacing-0 border-t border-l border-black text-center text-[9px]">
                        <thead>
                          <tr className="bg-white">
                            <th className="border-r border-b border-black py-1.5 px-3 uppercase font-bold text-black text-center tracking-normal leading-normal">
                              CONTAINER NUMBER
                            </th>
                            <th className="border-r border-b border-black py-1.5 px-3 uppercase font-bold text-black text-center tracking-normal leading-normal">
                              SEAL NUMBER
                            </th>
                            <th className="border-r border-b border-black py-1.5 px-3 uppercase font-bold text-black text-center tracking-normal leading-normal">
                              SIZE/TYPE
                            </th>
                            <th className="border-r border-b border-black py-1.5 px-3 uppercase font-bold text-black text-center tracking-normal leading-normal">
                              DO VALID TILL
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {containersList.map((c: any, idx: number) => (
                            <tr key={idx} className="bg-white">
                              <td className="border-r border-b border-black py-1.5 px-3 text-black uppercase text-center font-normal leading-normal">
                                {c.containerNumber}
                              </td>
                              <td className="border-r border-b border-black py-1.5 px-3 text-black uppercase text-center font-normal leading-normal">
                                {c.sealNumber}
                              </td>
                              <td className="border-r border-b border-black py-1.5 px-3 text-black uppercase text-center font-normal leading-normal">
                                {c.sizeType}
                              </td>
                              <td className="border-r border-b border-black py-1.5 px-3 text-black uppercase text-center font-normal leading-normal">
                                {formatDateStandard(c.doValidTill || fallbackDoValidTill) || (c.doValidTill || fallbackDoValidTill)}
                              </td>
                            </tr>
                          ))}
                          <tr className="bg-white">
                            <td
                              colSpan={4}
                              className="border-r border-b border-black py-1.5 px-3 font-bold text-center text-black uppercase leading-normal"
                            >
                              TOTAL CONTAINERS: {data.totalContainersSummary || containerSummary(containersList)}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Empty Containers Return Section */}
                  <div className="border-b border-black px-4 py-2.5 text-[9.5px] leading-relaxed bg-white">
                    <p className="text-black mb-0.5">
                      Empty Containers to be returned at below mentioned location within DO validity only.
                    </p>
                    <p className="font-bold text-black uppercase text-[10px]">
                      {doView.depot.name}
                    </p>
                    <p className="text-black uppercase mt-0.5 leading-snug whitespace-pre-line text-[9px]">
                      {doView.depot.address}
                    </p>
                    <p className="font-bold text-black mt-1 text-[9.5px]">
                      {doView.depot.contact || doView.depot.email ? `CONT: ${doView.depot.contact}${doView.depot.contact && doView.depot.email ? ' / ' : ''}${doView.depot.email ? `MAIL ID : ${doView.depot.email}` : ''}` : ''}
                    </p>
                  </div>

                  {/* P12: the company's own primary bank (for the security deposit / payments), only when one is set up */}
                  {(() => {
                    const doBank = getPrimaryBankAccount(firmDetails);
                    if (!doBank?.accountNumber) return null;
                    return (
                      <div className="border-b border-black px-4 py-2 text-[9px] leading-snug text-black bg-white" data-do-bank>
                        <span className="font-bold uppercase">Bank details: </span>
                        {[doBank.accountName || firmDetails?.legalName, doBank.bankName, `A/C ${doBank.accountNumber}`, doBank.ifsc ? `IFSC ${doBank.ifsc}` : '', doBank.upiId ? `UPI ${doBank.upiId}` : ''].filter(Boolean).join(' · ')}
                      </div>
                    );
                  })()}

                  {/* Footer / Sign-off */}
                  <div className="px-4 py-3 text-[9.5px] leading-relaxed min-h-[110px] flex flex-col justify-between bg-white">
                    <div>
                      <p className="font-bold text-black">
                        For {firmDetails?.tradeName || firmDetails?.legalName || ''}
                        {firmDetails?.legalName && firmDetails?.tradeName && firmDetails.legalName.trim() !== firmDetails.tradeName.trim() ? ` (${firmDetails.legalName})` : ''},
                      </p>
                      {/* E1/E3: the signature stamp and the seal print only on an ISSUED delivery order, and only when the company uploaded them.
                          The "computer-generated" line is the other choice: it prints only when neither is printed. */}
                      {doSigned && effectiveSignatureUrl ? (
                        <img
                          src={effectiveSignatureUrl}
                          alt="Authorized Signature"
                          className="h-10 max-w-[140px] object-contain my-1"
                          crossOrigin="anonymous"
                        />
                      ) : (
                        <div className="h-10"></div>
                      )}
                      {doSigned && effectiveSealUrl && (
                        <img
                          src={effectiveSealUrl}
                          alt="Company Seal"
                          data-do-seal
                          className="h-14 max-w-[160px] object-contain my-1"
                          crossOrigin="anonymous"
                        />
                      )}
                      <p className="font-bold text-black">As Agents.</p>
                      {/* D17: authorised signatory name + designation */}
                      {(firmDetails as any)?.signatoryName && (
                        <p className="text-black">{(firmDetails as any).signatoryName}{(firmDetails as any)?.signatoryDesignation ? `, ${(firmDetails as any).signatoryDesignation}` : ''}</p>
                      )}
                    </div>
                    {!(doSigned && (effectiveSealUrl || effectiveSignatureUrl)) && (
                      <p className="font-bold text-black mt-2" data-do-computer-generated>
                        Please note this is a computer-generated document, hence no signature and stamp required.
                      </p>
                    )}
                    {/* D17: provenance line */}
                    <p className="text-[7px] text-zinc-500 mt-1" data-digitally-generated>{digitallyGeneratedLine}</p>
                  </div>
                </div>
              );
            })()}

            {/* ══════════════════════════════════════════════════════════════════════════
               2. MASTER BILL OF LADING (MBL)
               ══════════════════════════════════════════════════════════════════════════ */}
            {type === 'MBL' && (() => {
              const mblJob = shipments.find((s) => s.id === data.shipmentId) || shipments.find((s) => s.mblNo === data.mblNumber);
              const mblRows = mblContainerRows(data, mblJob, hbls, vgmDeclarations || []);
              // R12 / P4: an import MBL prints the overseas origin POL -> the Indian POD, never the same port twice
              const mblRoute = routeForMbl(data, mblJob);
              const mblPol = mblRoute.isImport ? (mblRoute.originMissing ? '—' : mblRoute.polName) : (data.pol || '—');
              const mblPod = (mblRoute.isImport ? mblRoute.podName : data.pod) || '—';
              const mblTotalKg = Number(data.totalWeightKg) > 0 ? Number(data.totalWeightKg) : 0;
              const mblParty = mblParties(data, mblJob, firmDetails, parties as any[]);
              // Fix 9 C4: typed consignee address and notify party print; a cancelled MBL carries a CANCELLED mark
              const mblConsigneeAddress = String(data.consigneeAddress || '').trim() || mblParty.consignee.address;
              const mblNotifyName = String(data.notifyParty || '').trim();
              const mblNotifyAddress = String(data.notifyAddress || '').trim();
              return (
              <div className="relative z-10">
                {data.status === 'Cancelled' && (
                  <div className="mb-2 p-2 border-4 border-rose-600 text-rose-700 text-center font-black tracking-[0.3em] text-lg" data-mbl-print-cancelled>
                    CANCELLED{data.cancelReason ? <span className="block text-[10px] tracking-normal font-bold">Reason: {data.cancelReason}{data.cancelledAt ? ` · ${formatDateStandard(data.cancelledAt)}` : ''}</span> : null}
                  </div>
                )}
                {/* Internal Carrier MBL Record Summary Header (MBL3: Not carrier-issued B/L) */}
                <div className="border-2 border-zinc-900 pb-3 mb-0 bg-zinc-900 text-white p-4 rounded-t-sm flex justify-between items-center">
                  <div>
                    <span className="text-[10px] font-mono tracking-widest text-[#E88B2A] uppercase block">
                      CARRIER MBL SUMMARY / INTERNAL RECORD COPY (NON-NEGOTIABLE)
                    </span>
                    <h1 className="text-xl font-black tracking-wider uppercase font-serif">
                      {data.carrierName}
                    </h1>
                    <p className="text-[10px] text-zinc-400 font-mono">
                      SCAC Code: <strong className="text-white">{realLineCode(data.carrierName, data.carrierScac) || '—'}</strong> • Carrier Record Only
                    </p>
                  </div>

                  <div className="text-right">
                    <span className="text-[10px] text-zinc-400 uppercase block">Carrier MBL Number:</span>
                    <span className="font-mono text-xl font-black text-[#E88B2A] tracking-wider block">
                      {data.mblNumber}
                    </span>
                    <span className="text-[10px] font-mono text-zinc-300">
                      Booking Ref: {data.carrierBookingRef}
                    </span>
                  </div>
                </div>

                {/* MBL Particulars Box (C2: import = overseas agent -> the company; export = the company -> destination agent) */}
                <div className="border-x-2 border-b-2 border-zinc-900 grid grid-cols-2 text-xs">
                  <div className="p-3 border-r-2 border-zinc-900 min-h-[95px]" data-mbl-shipper>
                    <span className="text-[8.5px] font-bold text-zinc-500 uppercase tracking-wider block mb-1">
                      {mblParty.isImport ? 'Shipper (Origin Agent / Forwarder):' : 'Shipper (Freight Forwarder / Consolidator):'}
                    </span>
                    <p className="font-bold text-zinc-950 text-[11px] uppercase">
                      {mblParty.shipper.name || '—'}
                    </p>
                    <p className="text-zinc-600 text-[10px] whitespace-pre-line mt-0.5">
                      {mblParty.shipper.address}
                      {mblParty.shipper.gstin ? <><br />GSTIN: {mblParty.shipper.gstin}</> : null}
                    </p>
                  </div>

                  <div className="p-3 min-h-[95px]" data-mbl-consignee>
                    <span className="text-[8.5px] font-bold text-zinc-500 uppercase tracking-wider block mb-1">
                      {mblParty.isImport ? 'Consignee:' : 'Consignee / Destination Agent:'}
                    </span>
                    <p className="font-bold text-zinc-950 text-[11px] uppercase">
                      {mblParty.consignee.name || '—'}
                    </p>
                    <p className="text-zinc-600 text-[10px] whitespace-pre-line mt-0.5">
                      {mblConsigneeAddress}
                      {mblParty.consignee.gstin ? <><br />GSTIN: {mblParty.consignee.gstin}</> : null}
                      {data.uploadedCopyName ? <><br />Attached Carrier PDF: {data.uploadedCopyName}</> : null}
                    </p>
                  </div>
                </div>

                <div className="border-x-2 border-b-2 border-zinc-900 p-3 text-xs" data-mbl-print-notify>
                  <span className="text-[8.5px] font-bold text-zinc-500 uppercase tracking-wider block mb-1">Notify Party:</span>
                  <p className="font-bold text-zinc-950 text-[11px] uppercase">{mblNotifyName || '—'}</p>
                  {mblNotifyAddress && <p className="text-zinc-600 text-[10px] whitespace-pre-line mt-0.5">{mblNotifyAddress}</p>}
                </div>

                {/* Routing & Vessel Row */}
                <div className="border-x-2 border-b-2 border-zinc-900 grid grid-cols-4 text-xs">
                  <div className="p-2.5 border-r-2 border-zinc-900">
                    <span className="text-[8.5px] font-bold text-zinc-500 uppercase block">Ocean Vessel / Voy:</span>
                    <span className="font-bold text-zinc-950 text-[11px] font-mono">{data.vesselVoyage}</span>
                  </div>
                  <div className="p-2.5 border-r-2 border-zinc-900">
                    <span className="text-[8.5px] font-bold text-zinc-500 uppercase block">Port of Loading:</span>
                    <span className="font-bold text-zinc-950 text-[11px]">{mblPol}</span>
                  </div>
                  <div className="p-2.5 border-r-2 border-zinc-900">
                    <span className="text-[8.5px] font-bold text-zinc-500 uppercase block">Port of Discharge:</span>
                    <span className="font-bold text-zinc-950 text-[11px] text-sky-700">{mblPod}</span>
                  </div>
                  <div className="p-2.5">
                    <span className="text-[8.5px] font-bold text-zinc-500 uppercase block">Transit ETD / ETA:</span>
                    <span className="font-bold text-zinc-950 text-[10px] font-mono">{formatDateStandard(data.etd) || '—'} &rarr; {formatDateStandard(data.eta) || '—'}</span>
                  </div>
                </div>

                {/* Container Manifest Table */}
                <div className="border-x-2 border-b-2 border-zinc-900 p-3 bg-zinc-50">
                  <div className="flex justify-between items-center mb-2">
                    <span className="text-[8.5px] font-bold text-zinc-600 uppercase tracking-wider">
                      Master Container Manifest & VGM Certification:
                    </span>
                    <span className="font-mono text-[10px] font-bold text-emerald-700">
                      Totals: {mblRows.length || data.totalContainers || 0} Box{Number(data.totalTeu) > 0 ? ` (${data.totalTeu} TEU)` : ''}{mblTotalKg > 0 ? ` • ${mblTotalKg.toLocaleString('en-IN')} KG Gross` : ''}
                    </span>
                  </div>

                  <div className="border border-zinc-300 rounded overflow-hidden">
                    <table className="w-full text-left text-[10px]">
                      <thead className="bg-zinc-200 text-zinc-700 font-bold border-b border-zinc-300">
                        <tr>
                          <th className="p-1.5">Container Number</th>
                          <th className="p-1.5">Seal Number</th>
                          <th className="p-1.5">Size/Type</th>
                          <th className="p-1.5">Status</th>
                          <th className="p-1.5 text-right">VGM Weight (KG)</th>
                          <th className="p-1.5">Manifested Linked HBLs</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-200 font-mono">
                        {mblRows.map((row, idx) => (
                          <tr key={idx}>
                            <td className="p-1.5 font-bold text-zinc-950">{row.containerNumber}</td>
                            <td className="p-1.5 font-bold text-zinc-700">{row.sealNumber || '—'}</td>
                            <td className="p-1.5">{row.sizeType || '—'}</td>
                            <td className="p-1.5 font-sans">
                              {mblJob?.serviceType ? (
                                <span className="px-1.5 py-0.2 rounded text-[8.5px] bg-emerald-100 text-emerald-800 font-semibold">
                                  {mblJob.serviceType} / {mblJob.serviceType}
                                </span>
                              ) : '—'}
                            </td>
                            <td className="p-1.5 text-right font-bold text-zinc-900">
                              {row.vgmKg ? `${row.vgmKg.toLocaleString('en-IN')} KG` : ''}
                            </td>
                            <td className="p-1.5 font-sans">
                              {row.hblNumbers.map((h: string, hIdx: number) => (
                                <span key={`${h}-${idx}-${hIdx}`} className="inline-block px-1.5 py-0.2 rounded bg-zinc-100 border border-zinc-300 text-zinc-800 font-mono text-[9px] mr-1">
                                  {h}
                                </span>
                              ))}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Ocean Freight Details */}
                <div className="border-x-2 border-b-2 border-zinc-900 p-3 grid grid-cols-3 text-xs bg-white">
                  <div>
                    <span className="text-[8.5px] font-bold text-zinc-500 uppercase block">Total Ocean Freight:</span>
                    <span className="font-mono text-base font-black text-emerald-700">{Number(data.freightAmountUSD) > 0 ? formatUSD(data.freightAmountUSD) : '—'}</span>
                  </div>
                  <div>
                    <span className="text-[8.5px] font-bold text-zinc-500 uppercase block">Payment Status:</span>
                    <span className="font-sans font-bold text-zinc-950 uppercase">{data.paymentStatus || '—'}</span>
                  </div>
                  <div>
                    <span className="text-[8.5px] font-bold text-zinc-500 uppercase block">Carrier BL Status:</span>
                    <span className="font-sans font-bold text-purple-700 uppercase">{data.status}</span>
                  </div>
                </div>

                {/* Internal Record Audit Note (MBL3: Remove fake carrier seal/EDI/signature) */}
                <div className="border-x-2 border-b-2 border-zinc-900 p-3.5 grid grid-cols-2 rounded-b-sm bg-zinc-50">
                  <div className="text-[9px] text-zinc-600 flex flex-col justify-between">
                    <div>
                      <span className="font-bold text-zinc-900 uppercase block">Internal Consolidation &amp; Release Control:</span>
                      <p className="mt-1">
                        INTERNAL RECORD SHEET ONLY — NOT AN OCEAN CARRIER BILL OF LADING. CARGO RELEASE REQUIRES VERIFICATION AGAINST THE SHIPPING LINE ISSUED MASTER B/L OR TELEX RELEASE.
                      </p>
                    </div>
                    <div className="mt-3 font-mono text-[8.5px] text-zinc-500">
                      RECORD REF: {data.mblNumber} • STATUS: {data.status}
                    </div>
                  </div>

                  <div className="flex flex-col justify-between items-end text-right">
                    <p className="text-[10px] font-bold text-zinc-950">
                      Logged By: {firmDetails?.legalName || firmDetails?.tradeName || 'NVOCC Operations'}<br />
                      <span className="text-[8.5px] text-zinc-500">Port of Loading: {mblPol}</span>
                    </p>
                    <div className="mt-3 px-2.5 py-1 border border-zinc-400 rounded text-[8.5px] font-mono font-bold text-zinc-700 bg-white">
                      {data.uploadedCopyUrl ? `CARRIER COPY ATTACHED: ${data.uploadedCopyName}` : 'INTERNAL SUMMARY COPY'}
                    </div>
                  </div>
                </div>
              </div>
              );
            })()}

            {/* ══════════════════════════════════════════════════════════════════════════
               3. TAX INVOICE TEMPLATE (MAPS-Tax-Invoice-Template.pdf Standard)
               ══════════════════════════════════════════════════════════════════════════ */}
            {type === 'INVOICE' && (() => {
              const linkedInvShipment = shipments.find((s) => s.id === data.shipmentId || (data.houseBlNo && s.hblNo === data.houseBlNo));
              const linkedInvHbl = hbls.find((h) => h.hblNumber === (data.houseBlNo || data.hblId) || (data.shipmentId && h.shipmentId === data.shipmentId));
              const linkedConsigneeParty = parties.find((p) => p.id === linkedInvShipment?.consigneeId || p.name === (data.shipToPartyName || linkedInvShipment?.consigneeName));

              const effHouseBl = data.houseBlNo || data.hblId || linkedInvHbl?.hblNumber || linkedInvShipment?.hblNo || '—';
              const effMasterBl = data.masterBlNo || linkedInvHbl?.mblNumber || linkedInvShipment?.mblNo || '—';
              const effContainers = data.containerInfo
                || (linkedInvShipment?.containers?.length
                  ? linkedInvShipment.containers.map((c: any) => `${c.containerNumber} / ${c.equipmentType}`).join(', ')
                  : (linkedInvHbl?.containers?.length ? linkedInvHbl.containers.map((c: any) => `${c.containerNumber} / ${c.equipmentType}`).join(', ') : '—'));
              const effVesselVoyage = data.vesselVoyage
                || (linkedInvShipment ? `${linkedInvShipment.vesselName} / ${linkedInvShipment.voyageNumber}` : '')
                || (linkedInvHbl ? `${linkedInvHbl.oceanVessel} / ${linkedInvHbl.voyageNo}` : '—');
              const effEtd = formatDateStandard(data.etdDate || linkedInvShipment?.etd || '') || '—';
              const effPol = data.polName || (linkedInvShipment ? `${linkedInvShipment.polCode || ''} · ${linkedInvShipment.polName}`.replace(/^\s*·\s*/, '') : '') || linkedInvHbl?.portOfLoading || '—';
              const effPod = data.podName || (linkedInvShipment ? `${linkedInvShipment.podCode || ''} · ${linkedInvShipment.podName}`.replace(/^\s*·\s*/, '') : '') || linkedInvHbl?.portOfDischarge || '—';
              const effEta = formatDateStandard(data.etaDate || linkedInvShipment?.eta || '') || '—';
              const effCargo = data.cargoDescription || linkedInvShipment?.cargoDescription || linkedInvHbl?.cargoDescription || '—';
              // "Weight (VGM)" is the VGM, never the cargo gross weight
              const effWeight = invoiceVgmWeightText(linkedInvShipment || (data.shipmentId ? { id: data.shipmentId } : null), vgmDeclarations || []);
              // R26: an import job has no VGM and its voyage ETD is not the buyer's concern, so both cells are left out
              const effIsImportInv = Boolean(linkedInvShipment && isImportJob(linkedInvShipment));
              const effRef = data.referenceNo || linkedInvShipment?.referenceNo || linkedInvShipment?.id || '—';

              const effShipToName = data.shipToPartyName || linkedInvShipment?.consigneeName || linkedInvHbl?.consigneeText?.split('\n')[0] || '—';
              const effShipToAddress = data.shipToAddress || linkedConsigneeParty?.address || linkedInvHbl?.consigneeText || '—';
              const effShipToVat = data.shipToVatId || linkedConsigneeParty?.vatTaxId || linkedConsigneeParty?.gstin || '—';
              const effShipToCountry = data.shipToCountry || linkedConsigneeParty?.country || '—';
              const shipToIsIndian = effShipToCountry === '—' ? /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(String(effShipToVat).trim().toUpperCase()) : isIndianCountry(effShipToCountry);

              const items: any[] = Array.isArray(data.lineItems) ? data.lineItems : [];
              // A5: a saved invoice keeps its own rate (B2); no silent 84.25 fallback for a rate that was never set.
              const fxRate = Number(data.exchangeRate) || 0;
              const invDateLabel = data.invoiceDate ? formatDateStandard(data.invoiceDate) : '—';
              // Fix 9 (A6): Credit Note / Debit Note print their own title and the invoice they are against
              const docHead = invoiceDocHeading(data, (allInvoices || []) as any[], d => formatDateStandard(d));
              const docWords = invoiceDocWords(data, docHead.againstLine);
              const dueDateLabel = data.dueDate ? formatDateStandard(data.dueDate) : '—';
              const fxRefDateLabel = data.exchangeRateRefDate ? formatDateStandard(data.exchangeRateRefDate) : invDateLabel;

              // Fix 11 F2 / H4: the figures saved at issue (one shared function, the same ones the screens show)
              const pt = invoicePrintTotals(data);
              const { usdSubtotal, usdInInrSubtotal, inrSubtotal, taxableTotal } = pt;
              const cgstVal = pt.cgst;
              const sgstVal = pt.sgst;
              const igstVal = pt.igst;
              const grandTotalVal = pt.grandTotal;
              const roundOffVal = pt.roundOff;

              const hasUsd = usdSubtotal > 0;
              const hasInr = inrSubtotal > 0;
              const currencyBadge = data.currencyMode || (hasUsd && hasInr ? 'USD / INR' : hasUsd ? 'USD' : 'INR');
              const copyTitle = (data.copyLabel || 'ORIGINAL FOR RECIPIENT').toUpperCase();
              const isInvoiceDraft = data.status === 'Draft';

              // Fix 11 F2: the bank saved on the invoice when it was issued; an old invoice saved without one uses the
              // company's primary bank
              const savedBank = String(data.bankAccountNumber || '').trim() ? data : null;
              const primaryBank = getPrimaryBankAccount(firmDetails);
              const bankAcName = (savedBank ? String(data.bankAccountName || '').trim() : '') || primaryBank?.accountName || firmDetails?.legalName || firmDetails?.tradeName || '—';
              const bankAcNo = savedBank ? String(data.bankAccountNumber).trim() : primaryBank?.accountNumber || '—';
              const bankNameLabel = savedBank ? (String(data.bankName || '').trim() || '—') : primaryBank ? `${primaryBank.bankName}${primaryBank.branch ? `, ${primaryBank.branch}` : ''}` : '—';
              const bankIfsc = savedBank ? (String(data.bankIfsc || '').trim() || '—') : primaryBank?.ifsc || '—';
              const bankSwift = savedBank ? (String(data.bankSwift || '').trim() || '—') : primaryBank?.swift || '—';
              const rawBankUpi = (savedBank ? String(data.bankUpi || '') : primaryBank?.upiId || '').trim();
              const bankUpi = rawBankUpi && !/^(mapsfreight@hdfcbank|mapsfreight@icici)$/i.test(rawBankUpi) ? rawBankUpi : '';

              const hasValidIrn = Boolean(data.irnNumber && !String(data.irnNumber).startsWith('a7f3c21e'));

              // Fix 11 F2: words from the saved grand total, paise kept
              const amountInWords = amountInWordsINR(grandTotalVal);

              // P1: saved terms are a list of lines. They are joined by new lines (never String(array), which glued them with ".,")
              const savedTerms = Array.isArray(data.termsConditions)
                ? data.termsConditions.map((t: any) => String(t || '').trim()).filter(Boolean).join('\n')
                : String(data.termsConditions || '');
              const termsList = String(
                savedTerms ||
                [
                  '1. Payment is due by the due date shown on this invoice.',
                  firmDetails?.city ? `2. All disputes subject to ${firmDetails.city} jurisdiction only.` : '2. All disputes subject to the jurisdiction of the seller\'s registered office.',
                  // Fix 11 F2: the rate used is the company rate shown on the invoice, not an RBI reference rate
                  '3. USD amounts converted at the exchange rate shown on this invoice.',
                  '4. Cargo released only upon full payment and valid BL.',
                  ...(hasValidIrn ? ['5. E-invoice IRN & QR generated as per CBIC notification.'] : []),
                ].join('\n')
              )
                .split('\n')
                .map((l) => l.trim())
                .filter(Boolean);
              // A5: an all-INR invoice never prints the "freight in USD settled at RBI rate" term
              const termsListShown = termsWithoutFxLine(termsList, invoiceHasForeignCurrencyLine(items));

              const shortBrandName = (firmDetails?.tradeName || firmDetails?.legalName || '—').trim();
              // A1: a party outside India prints "Country: Belgium" and place of supply 96 - never an Indian state code
              const billToInfo = resolveInvoiceBillTo(data, parties);
              const placeOfSupplyText = billToInfo.foreign
                ? '96 — Other Country'
                : (billToInfo.posCode
                  ? `${billToInfo.posCode} — ${billToInfo.stateName}`
                  : (data.placeOfSupply || '—'));
              const stateCodeText = billToInfo.foreign
                ? ''
                : (billToInfo.stateCode ? `${billToInfo.stateCode} — ${billToInfo.stateName}` : (data.billToState || '—'));
              const billToTaxId = billToInfo.foreign ? (data.billToVatId || data.billToGstin || '—') : (data.billToGstin || '—');
              const derivedPan = billToInfo.foreign ? '—' : (data.billToPan || (data.billToGstin && data.billToGstin.length >= 12 ? data.billToGstin.slice(2, 12) : '—'));
              const fmt2 = (val: number) => Number(val || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
              const fmtUsd2 = (val: number) => Number(val || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

              return (
                <div
                  id="tax-invoice-doc"
                  className="bg-white text-[#111111] mx-auto select-text relative"
                  style={{ width: '760px', padding: '10px 14px', fontFamily: 'Inter, system-ui, -apple-system, sans-serif' }}
                >
                  {data.status === 'Cancelled' && (
                    <>
                      <div data-cancelled-banner className="mb-2 border-2 border-[#B91C1C] text-[#B91C1C] text-center font-bold tracking-[0.3em] text-[13px] py-1">
                        CANCELLED{data.cancellationReason ? ` — ${data.cancellationReason}` : ''}
                      </div>
                      <div
                        data-cancelled-watermark
                        style={{ position: 'absolute', top: '38%', left: '12%', transform: 'rotate(-24deg)', fontSize: '110px', fontWeight: 800, color: 'rgba(185,28,28,0.14)', letterSpacing: '0.12em', pointerEvents: 'none', zIndex: 2 }}
                      >
                        CANCELLED
                      </div>
                    </>
                  )}
                  {effectiveLetterheadUrl && (
                    <div className="mb-3 pb-2 border-b border-[#E5E0D8] flex justify-center">
                      <img
                        src={effectiveLetterheadUrl}
                        alt="Firm Letterhead"
                        className="max-h-16 w-full object-contain"
                        crossOrigin="anonymous"
                      />
                    </div>
                  )}
                  {/* ── TOP BRAND & TAX INVOICE METADATA HEADER ── */}
                  <div className="flex justify-between items-start pb-4 mb-4 border-b border-[#E5E0D8]">
                    <div className="max-w-[390px]">
                      <div className="flex items-center gap-3">
                        {effectiveLogoUrl ? (
                          <img
                            src={effectiveLogoUrl}
                            alt="Firm Logo"
                            className="max-h-11 max-w-[140px] object-contain shrink-0"
                            crossOrigin="anonymous"
                          />
                        ) : null}
                        <div className="min-w-0">
                          <h1 className={`${shortBrandName.length > 42 ? 'text-[14px]' : shortBrandName.length > 26 ? 'text-[17px]' : 'text-[20px]'} font-bold text-[#111111] tracking-tight leading-tight break-words`}>
                            {shortBrandName}
                          </h1>
                          <p className="text-[8.5px] font-bold tracking-[0.22em] text-[#C2640A] uppercase mt-1">
                            {firmDetails?.letterheadTagline || 'NVOCC · FREIGHT FORWARDER · LOGISTICS'}
                          </p>
                        </div>
                      </div>

                      <p className="text-[9.5px] text-[#52525B] leading-[1.45] mt-2.5">
                        {[firmDetails?.legalName, firmDetails?.registeredAddress].filter(Boolean).join(' · ')}
                      </p>

                      <div className="mt-1.5 text-[9px] text-[#3F3F46] space-y-0.5">
                        <div className="flex items-center gap-4">
                          <span><span className="text-[#71717A]">GSTIN:</span> <strong className="font-mono text-[#111111]">{firmDetails?.gstin || '—'}</strong></span>
                          <span><span className="text-[#71717A]">CIN:</span> <strong className="font-mono text-[#111111]">{(firmDetails as any)?.cin || '—'}</strong></span>
                        </div>
                        <div className="flex items-center gap-4">
                          <span><span className="text-[#71717A]">PAN:</span> <strong className="font-mono text-[#111111]">{firmDetails?.pan || '—'}</strong></span>
                          <span><span className="text-[#71717A]">IEC:</span> <strong className="font-mono text-[#111111]">{firmDetails?.iec || '—'}</strong></span>
                        </div>
                      </div>
                    </div>

                    <div className="text-right min-w-[235px]">
                      <h2 className="text-[27px] font-serif font-normal text-[#111111] leading-none tracking-tight">
                        {docHead.title}
                      </h2>
                      <p className="text-[9px] font-bold tracking-[0.24em] text-[#C2640A] uppercase mt-1.5">
                        {copyTitle}
                      </p>

                      <div className="mt-3.5 text-[9.5px] space-y-1">
                        <div className="flex justify-between gap-5">
                          <span className="text-[8.5px] tracking-[0.14em] text-[#71717A] uppercase">{docHead.numberLabel}</span>
                          <span className="font-mono font-bold text-[#C2640A]">{data.invoiceNumber}</span>
                        </div>
                        <div className="flex justify-between gap-5">
                          <span className="text-[8.5px] tracking-[0.14em] text-[#71717A] uppercase">{docHead.dateLabel}</span>
                          <span className="font-mono font-semibold text-[#111111]">{invDateLabel}</span>
                        </div>
                        {docHead.againstLine && (
                          <div className="text-[9px] font-semibold text-[#111111] text-right" data-doc-against>{docHead.againstLine}</div>
                        )}
                        {docHead.reason && (
                          <div className="text-[9px] text-[#52525B] text-right">Reason: {docHead.reason}</div>
                        )}
                        {docWords.asksForPayment && (
                          <div className="flex justify-between gap-5">
                            <span className="text-[8.5px] tracking-[0.14em] text-[#71717A] uppercase">DUE DATE</span>
                            <span className="font-mono font-semibold text-[#111111]">{dueDateLabel}</span>
                          </div>
                        )}
                        <div className="flex justify-between gap-5">
                          <span className="text-[8.5px] tracking-[0.14em] text-[#71717A] uppercase">PLACE OF SUPPLY</span>
                          <span className="font-semibold text-[#111111]">{placeOfSupplyText}</span>
                        </div>
                        <div className="flex justify-between gap-5">
                          <span className="text-[8.5px] tracking-[0.14em] text-[#71717A] uppercase">REVERSE CHARGE</span>
                          <span className="font-semibold text-[#111111]">{data.reverseChargeApplicable ? 'Yes' : 'No'}</span>
                        </div>
                        <div className="flex justify-between gap-5">
                          <span className="text-[8.5px] tracking-[0.14em] text-[#71717A] uppercase">CURRENCY</span>
                          <span className="font-mono font-semibold text-[#111111]">{currencyBadge}</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* ── BILL TO & SHIP TO · CONSIGNEE TWO-CARD ROW ── */}
                  <div className="grid grid-cols-2 gap-3.5 mb-3.5">
                    <div className="bg-[#FAF8F5] border border-[#EBE6DE] rounded-[6px] px-4 py-3 flex flex-col justify-between">
                      <div>
                        <p className="text-[8.5px] font-bold tracking-[0.16em] text-[#C2640A] uppercase mb-1.5">BILL TO</p>
                        <h3 className="text-[13px] font-bold text-[#111111] leading-snug">{data.billToPartyName || '—'}</h3>
                        <p className="text-[9.5px] text-[#52525B] whitespace-pre-line leading-[1.45] mt-1">
                          {data.billToAddress || '—'}
                        </p>
                        {cleanAttn(data.billToAttn) && (
                          <p className="text-[9px] text-[#71717A] mt-0.5">Attn: {cleanAttn(data.billToAttn)}</p>
                        )}
                      </div>
                      <div className="mt-2.5 pt-2 border-t border-[#EBE6DE] grid grid-cols-[78px_1fr] gap-y-0.5 text-[9px]">
                        <span className="text-[#71717A] tracking-[0.12em] uppercase">{billToInfo.foreign ? 'TAX ID / VAT' : 'GSTIN'}</span>
                        <span className="font-mono font-bold text-[#111111]">{billToTaxId}</span>
                        {billToInfo.foreign ? (
                          <>
                            <span className="text-[#71717A] tracking-[0.12em] uppercase">COUNTRY</span>
                            <span className="font-semibold text-[#111111]">{billToInfo.country || '—'}</span>
                          </>
                        ) : (
                          <>
                            <span className="text-[#71717A] tracking-[0.12em] uppercase">STATE CODE</span>
                            <span className="font-semibold text-[#111111]">{stateCodeText}</span>
                          </>
                        )}
                        {derivedPan !== '—' && (
                          <>
                            <span className="text-[#71717A] tracking-[0.12em] uppercase">PAN</span>
                            <span className="font-mono font-bold text-[#111111]">{derivedPan}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="bg-[#FAF8F5] border border-[#EBE6DE] rounded-[6px] px-4 py-3 flex flex-col justify-between">
                      <div>
                        <p className="text-[8.5px] font-bold tracking-[0.16em] text-[#C2640A] uppercase mb-1.5">SHIP TO · CONSIGNEE</p>
                        <h3 className="text-[13px] font-bold text-[#111111] leading-snug">{effShipToName}</h3>
                        <p className="text-[9.5px] text-[#52525B] whitespace-pre-line leading-[1.45] mt-1">
                          {effShipToAddress}
                        </p>
                        {cleanAttn(data.shipToAttn) && (
                          <p className="text-[9px] text-[#71717A] mt-0.5">Attn: {cleanAttn(data.shipToAttn)}</p>
                        )}
                      </div>
                      <div className="mt-2.5 pt-2 border-t border-[#EBE6DE] grid grid-cols-[78px_1fr] gap-y-0.5 text-[9px]">
                        <span className="text-[#71717A] tracking-[0.12em] uppercase">{shipToIsIndian ? 'GSTIN' : 'TAX ID / VAT'}</span>
                        <span className="font-mono font-bold text-[#111111]">{effShipToVat}</span>
                        <span className="text-[#71717A] tracking-[0.12em] uppercase">COUNTRY</span>
                        <span className="font-semibold text-[#111111]">{effShipToCountry}</span>
                        {!shipToIsIndian && (
                          <>
                            <span className="text-[#71717A] tracking-[0.12em] uppercase">EORI</span>
                            <span className="font-mono font-bold text-[#111111]">{data.shipToEori || '—'}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* ── 6x2 SHIPMENT & VOYAGE PARTICULARS STRIP ── */}
                  <div className="bg-[#FAF8F5] border border-[#EBE6DE] rounded-[6px] px-4 py-2.5 mb-4">
                    <div className="grid grid-cols-6 gap-x-3 gap-y-2.5 text-[9px]">
                      <div>
                        <p className="text-[7.5px] tracking-[0.14em] text-[#71717A] uppercase">SHIPMENT</p>
                        <p className="font-mono font-bold text-[#C2640A] mt-0.5">{data.shipmentId || '—'}</p>
                      </div>
                      <div>
                        <p className="text-[7.5px] tracking-[0.14em] text-[#71717A] uppercase">HOUSE BL</p>
                        <p className="font-mono font-semibold text-[#111111] mt-0.5 break-words">{effHouseBl}</p>
                      </div>
                      <div>
                        <p className="text-[7.5px] tracking-[0.14em] text-[#71717A] uppercase">MASTER BL</p>
                        <p className="font-mono font-semibold text-[#111111] mt-0.5 break-words">{effMasterBl}</p>
                      </div>
                      <div>
                        <p className="text-[7.5px] tracking-[0.14em] text-[#71717A] uppercase">CONTAINER</p>
                        <p className="font-mono font-semibold text-[#111111] mt-0.5">{effContainers}</p>
                      </div>
                      <div>
                        <p className="text-[7.5px] tracking-[0.14em] text-[#71717A] uppercase">VESSEL / VOYAGE</p>
                        <p className="font-semibold text-[#111111] mt-0.5">{effVesselVoyage}</p>
                      </div>
                      {!effIsImportInv && (
                      <div>
                        <p className="text-[7.5px] tracking-[0.14em] text-[#71717A] uppercase">ETD POL</p>
                        <p className="font-semibold text-[#111111] mt-0.5">{effEtd}</p>
                      </div>
                      )}

                      <div>
                        <p className="text-[7.5px] tracking-[0.14em] text-[#71717A] uppercase">POL</p>
                        <p className="font-semibold text-[#111111] mt-0.5">{effPol}</p>
                      </div>
                      <div>
                        <p className="text-[7.5px] tracking-[0.14em] text-[#71717A] uppercase">POD</p>
                        <p className="font-semibold text-[#111111] mt-0.5">{effPod}</p>
                      </div>
                      <div>
                        <p className="text-[7.5px] tracking-[0.14em] text-[#71717A] uppercase">ETA</p>
                        <p className="font-semibold text-[#111111] mt-0.5">{effEta}</p>
                      </div>
                      <div>
                        <p className="text-[7.5px] tracking-[0.14em] text-[#71717A] uppercase">CARGO</p>
                        <p className="font-semibold text-[#111111] mt-0.5">{effCargo}</p>
                      </div>
                      {!effIsImportInv && (
                      <div>
                        <p className="text-[7.5px] tracking-[0.14em] text-[#71717A] uppercase">WEIGHT (VGM)</p>
                        <p className="font-mono font-semibold text-[#111111] mt-0.5">{effWeight}</p>
                      </div>
                      )}
                      <div>
                        <p className="text-[7.5px] tracking-[0.14em] text-[#71717A] uppercase">PO / REFERENCE</p>
                        <p className="font-mono font-semibold text-[#111111] mt-0.5 break-words">{effRef}</p>
                      </div>
                    </div>
                  </div>

                  {/* ── LINE ITEMS TABLE WITH DARK HEADER ── */}
                  <div className="mb-4 rounded-[6px] overflow-hidden border-b border-[#E5E0D8]">
                    <table className="w-full border-collapse">
                      <thead>
                        <tr className="bg-[#111111] text-white text-[8px] font-bold tracking-[0.12em] uppercase">
                          <th className="py-2.5 pl-3 pr-2 text-left w-[38px]">S.NO</th>
                          <th className="py-2.5 px-2 text-left">DESCRIPTION OF SERVICE</th>
                          <th className="py-2.5 px-2 text-center w-[64px]">SAC</th>
                          <th className="py-2.5 px-2 text-center w-[46px]">CCY</th>
                          <th className="py-2.5 px-2 text-right w-[40px]">QTY</th>
                          <th className="py-2.5 px-2 text-right w-[86px]">RATE</th>
                          <th className="py-2.5 pl-2 pr-3 text-right w-[90px]">AMOUNT</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#ECE7DF] text-[9.5px]">
                        {items.map((item: any, idx: number) => {
                          const ccy = (item.currency || 'INR').toUpperCase();
                          const qty = Number(item.quantity ?? 1);
                          const rate = Number(item.rate ?? 0);
                          const amt = Number(item.amount ?? (qty * rate));
                          const formatAmt = ccy === 'USD' ? fmtUsd2 : fmt2;
                          return (
                            <tr key={item.id || idx} className="align-top">
                              <td className="py-2.5 pl-3 pr-2 font-mono text-[#71717A]">
                                {String(idx + 1).padStart(2, '0')}
                              </td>
                              <td className="py-2.5 px-2 text-[#111111]">
                                <span className="font-semibold">{stripRouteText(item.description) || item.description}</span>
                                {stripRouteText(item.subDescription) && (
                                  <span className="italic text-[#71717A] font-normal"> · {stripRouteText(item.subDescription)}</span>
                                )}
                              </td>
                              <td className="py-2.5 px-2 text-center font-mono text-[#52525B]">
                                {String(item.hsnSacCode || '').trim() || SAC_MISSING}
                                <div className="text-[7.5px] font-normal text-[#71717A]" data-line-gst>GST {lineGstPercent(item)}%</div>
                              </td>
                              <td className="py-2.5 px-2 text-center font-mono text-[#52525B]">
                                {ccy}
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono text-[#111111]">
                                {qty}
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono text-[#3F3F46]">
                                {formatAmt(rate)}
                              </td>
                              <td className="py-2.5 pl-2 pr-3 text-right font-mono font-bold text-[#111111]">
                                <div>{formatAmt(amt)}</div>
                                {ccy === 'USD' && (
                                  <div className="text-[7.5px] font-normal text-[#71717A]">
                                    ₹ {fmt2(amt * fxRate)}
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* ── AMOUNT IN WORDS / FX & TAX TOTAL BREAKDOWN ── */}
                  <div className="grid grid-cols-[1.06fr_0.94fr] gap-4 mb-4 items-start">
                    <div className="bg-[#FAF8F5] border border-[#EBE6DE] rounded-[6px] px-4 py-3 space-y-3">
                      <div>
                        <p className="text-[8px] font-bold tracking-[0.16em] text-[#C2640A] uppercase mb-1">
                          AMOUNT IN WORDS
                        </p>
                        <p className="font-serif italic text-[11.5px] text-[#111111] leading-snug">
                          {amountInWords}
                        </p>
                      </div>
                      {hasUsd && (
                        <div>
                          <p className="text-[8px] font-bold tracking-[0.16em] text-[#C2640A] uppercase mb-1">
                            EXCHANGE RATE
                          </p>
                          <p className="font-mono text-[10px] text-[#3F3F46]">
                            {/* Fix 11 F2 / H6: the company rate saved on the invoice (it is not an RBI reference rate) */}
                            1 USD = ₹{fxRate.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · company rate of {fxRefDateLabel}
                          </p>
                        </div>
                      )}
                      {showLutChip(data) && (
                        <p data-lut-chip className="text-[8.5px] font-mono font-semibold text-[#92400E] bg-[#FEF3C7] px-2 py-1 rounded">
                          Export of Services under LUT{lutReference(data, firmDetails) ? ` (ARN: ${lutReference(data, firmDetails)})` : ''} · 0% IGST
                        </p>
                      )}
                    </div>

                    <div>
                      <div className="px-2 space-y-1.5 text-[9.5px] mb-2.5">
                        {hasUsd && (
                          <div className="flex justify-between items-center text-[#52525B]">
                            <span>USD charges · $ {fmtUsd2(usdSubtotal)} @ ₹{fxRate.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                            <span className="font-mono text-[#111111]">₹ {fmt2(usdInInrSubtotal)}</span>
                          </div>
                        )}
                        {hasInr && (
                          <div className="flex justify-between items-center text-[#52525B]">
                            <span>INR charges</span>
                            <span className="font-mono text-[#111111]">₹ {fmt2(inrSubtotal)}</span>
                          </div>
                        )}
                        <div className="flex justify-between items-center pt-1.5 border-t border-[#E5E0D8] font-semibold text-[#111111]">
                          <span>Taxable Value</span>
                          <span className="font-mono">₹ {fmt2(taxableTotal)}</span>
                        </div>
                        {showLutChip(data) ? (
                          <div className="flex justify-between items-center text-[#52525B]">
                            <span>IGST (Zero-Rated under LUT {lutReference(data, firmDetails)})</span>
                            <span className="font-mono text-[#111111]">₹ 0.00 (0%)</span>
                          </div>
                        ) : igstVal > 0 ? (
                          <div className="flex justify-between items-center text-[#52525B]">
                            <span>IGST{taxRowRateText(items, 'IGST') ? ` @ ${taxRowRateText(items, 'IGST')}` : ''}</span>
                            <span className="font-mono text-[#111111]">₹ {fmt2(igstVal)}</span>
                          </div>
                        ) : (
                          <>
                            <div className="flex justify-between items-center text-[#52525B]">
                              <span>CGST{taxRowRateText(items, 'CGST') ? ` @ ${taxRowRateText(items, 'CGST')}` : ''}</span>
                              <span className="font-mono text-[#111111]">₹ {fmt2(cgstVal)}</span>
                            </div>
                            <div className="flex justify-between items-center text-[#52525B]">
                              <span>SGST{taxRowRateText(items, 'SGST') ? ` @ ${taxRowRateText(items, 'SGST')}` : ''}</span>
                              <span className="font-mono text-[#111111]">₹ {fmt2(sgstVal)}</span>
                            </div>
                          </>
                        )}
                        {Math.abs(roundOffVal) > 0.001 && (
                          <div className="flex justify-between items-center text-[#52525B]">
                            <span>Round-off</span>
                            <span className="font-mono text-[#111111]">
                              {roundOffVal >= 0 ? '+ ₹ ' : '- ₹ '}{Math.abs(roundOffVal).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="bg-[#111111] text-white rounded-[6px] px-4 py-2.5 flex justify-between items-center">
                        <span className="text-[11.5px] font-semibold tracking-tight">{docWords.totalLabel}</span>
                        <span className="font-mono text-[15px] font-bold text-[#F59E0B]">
                          ₹ {fmt2(grandTotalVal)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* ── BANK DETAILS & PAYMENT TERMS TWO-CARD ROW ── */}
                  {!docWords.asksForPayment ? (
                    <div data-credit-note-words className="bg-[#FAF8F5] border border-[#EBE6DE] rounded-[6px] px-4 py-3 mb-4 text-[9.5px] text-[#3F3F46]">{docWords.note}</div>
                  ) : (
                  <div className="grid grid-cols-2 gap-3.5 mb-4">
                    <div className="bg-[#FAF8F5] border border-[#EBE6DE] rounded-[6px] px-4 py-3">
                      <p className="text-[8.5px] font-bold tracking-[0.16em] text-[#C2640A] uppercase mb-2">
                        BANK DETAILS · FOR PAYMENT
                      </p>
                      <div className="grid grid-cols-[72px_1fr] gap-y-1 text-[9px]">
                        <span className="text-[#71717A] tracking-[0.1em] uppercase">A/C NAME</span>
                        <span className="font-bold text-[#111111]">{bankAcName}</span>
                        <span className="text-[#71717A] tracking-[0.1em] uppercase">A/C NO.</span>
                        <span className="font-mono font-bold text-[#111111]">{bankAcNo}</span>
                        <span className="text-[#71717A] tracking-[0.1em] uppercase">BANK</span>
                        <span className="font-semibold text-[#111111]">{bankNameLabel}</span>
                        <span className="text-[#71717A] tracking-[0.1em] uppercase">IFSC</span>
                        <span className="font-mono font-bold text-[#111111]">{bankIfsc}</span>
                        <span className="text-[#71717A] tracking-[0.1em] uppercase">SWIFT</span>
                        <span className="font-mono font-bold text-[#111111]">{bankSwift}</span>
                        {bankUpi && (
                          <>
                            <span className="text-[#71717A] tracking-[0.1em] uppercase">UPI</span>
                            <span className="font-mono font-semibold text-[#111111]">{bankUpi}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="bg-[#FAF8F5] border border-[#EBE6DE] rounded-[6px] px-4 py-3">
                      <p className="text-[8.5px] font-bold tracking-[0.16em] text-[#C2640A] uppercase mb-2">
                        PAYMENT TERMS &amp; CONDITIONS
                      </p>
                      <div className="space-y-1 text-[8.8px] text-[#52525B] leading-[1.38]">
                        {termsListShown.map((line, idx) => {
                          const match = line.match(/^(\d+\.)\s*(.*)$/);
                          if (match) {
                            return (
                              <p key={idx}>
                                <span className="font-bold text-[#111111] mr-1">{match[1]}</span>
                                {match[2]}
                              </p>
                            );
                          }
                          return <p key={idx}>{line}</p>;
                        })}
                      </div>
                    </div>
                  </div>
                  )}

                  {/* ── FOOTER: E-INVOICE IRN / QR & AUTHORISED SIGNATORY ── */}
                  <div className="border-t border-[#E5E0D8] pt-3 flex justify-between items-end">
                    <div className="flex items-center gap-2.5">
                      {/* Fix 10 D9: the IRP signed-invoice QR, when the user has pasted it */}
                      {data.signedInvoiceQr && (
                        <div className="w-14 h-14 border border-[#111111] p-0.5 rounded-[2px] bg-white shrink-0" data-einvoice-qr>
                          <TextQr text={data.signedInvoiceQr} size={50} label="E-invoice signed QR" />
                        </div>
                      )}
                      {docWords.asksForPayment && bankUpi && (
                        <div className="w-14 h-14 border border-[#111111] p-0.5 rounded-[2px] bg-white shrink-0" data-upi-qr>
                          <UpiQr upiId={bankUpi} payeeName={bankAcName} size={50} note={data.invoiceNumber} />
                        </div>
                      )}
                      <div className="text-[8.5px] leading-[1.45]">
                        {hasValidIrn ? (
                          <p className="text-[#3F3F46]">
                            <strong className="text-[#111111]">E-Invoice IRN:</strong>{' '}
                            <span className="font-mono text-[#71717A]">{data.irnNumber}</span>{' '}
                            {data.ackNumber && <span className="text-[#71717A]">· Ack {data.ackNumber}</span>}
                          </p>
                        ) : (
                          <p className="text-[#52525B]">
                            <strong className="text-[#111111]">{docWords.statusLabel}</strong>{' '}
                            {docWords.statusText}
                          </p>
                        )}
                        <p className="italic text-[#71717A]">
                          Thank you for your business.{firmDetails?.website ? ` · ${firmDetails.website}` : ''} · {docWords.closing}
                        </p>
                      </div>
                    </div>

                    <div className="text-right min-w-[180px]">
                      <p className="text-[8.5px] text-[#71717A] mb-0.5">For</p>
                      {!isInvoiceDraft && effectiveSignatureUrl && (
                        <div className="flex justify-end mb-1">
                          <img
                            src={effectiveSignatureUrl}
                            alt="Authorized Signature"
                            className="h-9 max-w-[130px] object-contain"
                            crossOrigin="anonymous"
                          />
                        </div>
                      )}
                      <p className="text-[10.5px] font-bold text-[#111111] pb-1.5 border-b border-[#52525B]">
                        {firmDetails?.legalName || firmDetails?.tradeName || '—'}
                      </p>
                      <p className="text-[7.5px] font-semibold tracking-[0.14em] text-[#71717A] uppercase mt-1">
                        {isInvoiceDraft ? 'DRAFT RECORD — NOT ISSUED' : 'AUTHORISED SIGNATORY'}
                      </p>
                      {/* D17: authorised signatory name + designation */}
                      {(firmDetails as any)?.signatoryName && (
                        <p className="text-[8px] text-[#111111] mt-0.5">{(firmDetails as any).signatoryName}{(firmDetails as any)?.signatoryDesignation ? `, ${(firmDetails as any).signatoryDesignation}` : ''}</p>
                      )}
                    </div>
                  </div>
                  {/* D17: provenance line */}
                  <div className="px-1 pt-1 text-[7px] text-[#A1A1AA]" data-digitally-generated>{digitallyGeneratedLine}</div>
                </div>
              );
            })()}

            {/* ══════════════════════════════════════════════════════════════════════════
               4. QUOTATION TEMPLATE
               ══════════════════════════════════════════════════════════════════════════ */}
            {type === 'QUOTE' && (
              <div>
                {effectiveLetterheadUrl && (
                  <div className="mb-3 pb-2 border-b border-zinc-300 flex justify-center">
                    <img src={effectiveLetterheadUrl} alt="Firm Letterhead" className="max-h-16 w-full object-contain" crossOrigin="anonymous" />
                  </div>
                )}
                <div className="border-b-2 border-zinc-900 pb-4 mb-4 flex justify-between items-start gap-4">
                  <div className="flex items-center gap-3">
                    {effectiveLogoUrl && (
                      <img src={effectiveLogoUrl} alt="Firm Logo" className="max-h-11 max-w-[130px] object-contain shrink-0" crossOrigin="anonymous" />
                    )}
                    <div>
                      <h1 className="font-bold text-lg text-zinc-900 uppercase">{firmDetails.legalName}</h1>
                      <p className="text-zinc-600 text-[10px]">{firmDetails.registeredAddress}</p>
                      <p className="text-zinc-600 text-[9.5px] font-mono">
                        {[firmDetails.gstin && `GSTIN: ${firmDetails.gstin}`, firmDetails.iec && `IEC: ${firmDetails.iec}`, firmDetails.phone, firmDetails.email].filter(Boolean).join(' • ')}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <h2 className="text-xl font-bold font-serif text-zinc-950 uppercase" data-quote-title>
                      {(!data.stage || data.stage === 'Quote Drafted' || data.stage === 'RFQ Received') ? 'DRAFT QUOTATION' : 'QUOTATION'}
                    </h2>
                    <p className="font-mono font-bold text-xs mt-1">{data.quoteNumber}</p>
                    {data.issueDate && <p className="text-zinc-600 text-[10px]">Issued: {formatDateStandard(data.issueDate)}</p>}
                    <p className="text-zinc-700 font-semibold text-[10px]">Valid Until: {formatDateStandard(data.validUntil) || '—'}</p>
                  </div>
                </div>

                {/* Section 2: Trade Parties */}
                <div className="bg-zinc-100 p-3 rounded mb-3 text-[10.5px] grid grid-cols-1 sm:grid-cols-3 gap-3 border border-zinc-300">
                  <div>
                    <span className="text-[9px] font-bold text-zinc-500 uppercase">Customer / Shipper:</span>
                    <p className="font-bold text-zinc-900">{data.customerName}</p>
                    {data.shipperAddress && <p className="text-zinc-600 text-[9.5px]">{data.shipperAddress}</p>}
                    {(data.shipperGstin || data.shipperIec) && (
                      <p className="font-mono text-[9px] text-zinc-600">
                        {data.shipperGstin ? `GSTIN: ${data.shipperGstin}` : ''} {data.shipperIec ? `· IEC: ${data.shipperIec}` : ''}
                      </p>
                    )}
                    {data.shipperContactName && (
                      <p className="text-zinc-700 mt-1">
                        <strong>Attn:</strong> {data.shipperContactName}{data.shipperContactRole ? ` (${data.shipperContactRole})` : ''}
                      </p>
                    )}
                    <p className="text-zinc-600">{data.customerEmail || '—'}{data.customerPhone ? ` • ${data.customerPhone}` : ''}</p>
                  </div>
                  <div>
                    <span className="text-[9px] font-bold text-zinc-500 uppercase">Consignee:</span>
                    <p className="font-bold text-zinc-900">{data.consigneeName || '—'}</p>
                    {data.consigneeAddress && <p className="text-zinc-600 text-[9.5px]">{data.consigneeAddress}</p>}
                    {data.consigneeVatEori && <p className="font-mono text-[9.5px] text-zinc-700">VAT / EORI: {data.consigneeVatEori}</p>}
                    <p className="text-zinc-600 mt-1"><strong>Notify Party:</strong> {data.notifyParty || '—'}</p>
                  </div>
                  <div>
                    <span className="text-[9px] font-bold text-zinc-500 uppercase">Routing, Service &amp; Schedule:</span>
                    {data.placeOfReceipt && <p className="text-zinc-700"><strong>POR:</strong> {data.placeOfReceipt}</p>}
                    <p className="font-bold text-zinc-900">{data.polName} &rarr; {data.podName}</p>
                    {data.fpodName && data.fpodName !== data.podName && (
                      <p className="text-zinc-700"><strong>FPOD:</strong> {data.fpodName}</p>
                    )}
                    {(data.incoterm || data.serviceType) && (
                      <p className="text-zinc-700 mt-0.5">
                        <strong>Terms:</strong> {[data.incoterm, data.serviceType ? `${data.serviceType}${data.serviceScope ? ` (${data.serviceScope})` : ''}` : ''].filter(Boolean).join(' • ')}
                      </p>
                    )}
                    {/* The carrier is printed only when one was chosen on the quote */}
                    {(data.carrierName || data.vesselName) && (
                      <p className="text-zinc-700" data-quote-carrier>
                        <strong>Carrier:</strong> {[data.carrierName, data.vesselName ? `${data.vesselName} ${data.voyageNo || ''}`.trim() : ''].filter(Boolean).join(' · ')}
                      </p>
                    )}
                    {(data.etd || data.eta) && (
                      <p className="font-mono text-[9.5px] text-zinc-600">
                        ETD {formatDateStandard(data.etd) || '—'} &rarr; ETA {formatDateStandard(data.eta) || '—'}{Number(data.transitDays) > 0 ? ` (${data.transitDays}d)` : ''}
                      </p>
                    )}
                    {/* The one and only free-time line of the quote */}
                    {Number(data.freeDaysPod) > 0 && (
                      <p className="text-emerald-800 font-semibold" data-quote-free-time>Free Time at POD: {data.freeDaysPod} Calendar Days</p>
                    )}
                  </div>
                </div>

                {/* Section 4: Equipment, Commodity & Cargo Snapshot */}
                <div className="border border-zinc-300 rounded px-3 py-2 mb-3 bg-white text-[10.5px] flex flex-wrap justify-between gap-2">
                  <div>
                    <span className="text-[9px] font-bold text-zinc-500 uppercase block">Equipment &amp; Commodity</span>
                    <span className="font-bold text-zinc-900 font-mono">{data.equipmentType}</span> &bull;{' '}
                    <span className="font-semibold text-zinc-900">{data.commodity}</span>
                    {data.hsCode && <span className="font-mono text-zinc-700"> (ITC-HS: {data.hsCode})</span>}
                  </div>
                  <div className="font-mono text-zinc-800">
                    Gross Wt: <strong>{data.cargoWeightKg ? `${Number(data.cargoWeightKg).toLocaleString('en-IN')} KG` : '— KG'}</strong> &bull; Vol: <strong>{data.volumeCbm ? `${data.volumeCbm} CBM` : '— CBM'}</strong>
                    {data.packagesText ? ` · ${data.packagesText}` : ''}
                  </div>
                  {data.isHazardous && (
                    <div className="w-full pt-1 border-t border-rose-200 text-rose-800 font-semibold text-[10px]">
                      HAZMAT / IMDG CARGO: {data.unNumber || 'UN'} &bull; {data.dgClass || 'Class'} {data.packingGroup ? <> &bull; PG {data.packingGroup}</> : null} &bull; Flash Point: {data.flashPoint || 'N/A'} {data.properShippingName ? `· PSN: ${data.properShippingName}` : ''}
                    </div>
                  )}
                </div>

                {/* Section 6: Multi-Currency Charge Lines (No Internal Buy/Margin Rendered) */}
                {Array.isArray(data.chargeLines) && data.chargeLines.filter((l: any) => Number(l.amount) > 0).length > 0 ? (
                  <div className="border border-zinc-300 rounded overflow-hidden mb-3">
                    <div className="overflow-x-auto">
                    <table className="w-full text-left text-[10.5px] min-w-[540px]">
                      <thead className="bg-zinc-200 text-zinc-800 uppercase text-[9px] font-bold">
                        <tr>
                          <th className="p-2">Code</th>
                          <th className="p-2">Charge Description</th>
                          <th className="p-2">Basis</th>
                          <th className="p-2 text-right">Qty</th>
                          <th className="p-2 text-center">Ccy</th>
                          <th className="p-2 text-right">Unit Rate</th>
                          <th className="p-2 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-200 font-mono">
                        {data.chargeLines.filter((l: any) => Number(l.amount) > 0).map((line: any, idx: number) => (
                          <tr key={line.id || idx} className="bg-white">
                            <td className="p-1.5 font-bold text-zinc-900">{line.code}</td>
                            <td className="p-1.5 font-sans text-zinc-800">{line.description}</td>
                            <td className="p-1.5 font-sans text-zinc-600" data-quote-basis>{basisText(line.basis, line.qty, line.currency, line.rate)}</td>
                            <td className="p-1.5 text-right">{line.qty}</td>
                            <td className="p-1.5 text-center font-bold">{line.currency}</td>
                            <td className="p-1.5 text-right">{Number(line.rate || 0).toLocaleString('en-IN')}</td>
                            <td className="p-1.5 text-right font-bold text-zinc-900">{line.currency} {Number(line.amount || 0).toLocaleString('en-IN')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    </div>
                    <div className="bg-zinc-50 border-t border-zinc-300 p-2.5 flex flex-wrap justify-between items-center gap-2 text-[10.5px]">
                      <div className="font-mono text-zinc-600" data-quote-fx>
                        {/* A5: the quote's own saved rates. Fix 14 R1: a rate nobody set is left out, not printed as "not set" on the customer's copy */}
                        {quoteRatesText(data.fxRates)}
                      </div>
                      <div className="font-bold text-zinc-950 font-mono text-sm">
                        {quoteTotal(data).inINR ? 'Total Estimated Offer (INR Eqv.)' : 'Total Offer'}: <span className="text-amber-700">{quoteTotal(data).text}</span>
                      </div>
                    </div>
                    {!quoteSaysTaxIncluded(data.termsConditions, data.paymentTerms, data.notes) && (
                      <div className="px-2.5 pb-2 text-[9.5px] font-semibold text-zinc-700 text-right" data-quote-gst-extra>{GST_EXTRA_LINE}</div>
                    )}
                  </div>
                ) : (
                  <div className="border border-zinc-300 rounded p-4 mb-3 bg-zinc-50 space-y-2 font-mono text-[11px]">
                    <div className="flex justify-between">
                      <span className="font-sans font-medium text-zinc-700">Base Ocean Freight:</span>
                      <span className="font-bold text-zinc-900">{formatUSD(data.baseFreightUSD)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-sans font-medium text-zinc-700">Surcharges (BAF/CAF/ISPS):</span>
                      <span className="font-bold text-zinc-900">{formatUSD(data.surchargesUSD)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-sans font-medium text-zinc-700">Origin Local Charges (THC, DOC, Seal, VGM):</span>
                      <span className="font-bold text-zinc-900">{formatINR(data.localChargesINR || 0)}</span>
                    </div>
                    <div className="flex justify-between border-t border-zinc-300 pt-2 font-sans text-sm font-bold text-zinc-950">
                      <span>Total Estimated Quote Value (INR Eqv.):</span>
                      <span className="font-mono text-base text-amber-700">{Number(data.totalPriceINR) > 0 ? formatINR(data.totalPriceINR) : "—"}</span>
                    </div>
                    {!quoteSaysTaxIncluded(data.termsConditions, data.paymentTerms, data.notes) && (
                      <div className="text-right font-sans text-[9.5px] font-semibold text-zinc-700" data-quote-gst-extra>{GST_EXTRA_LINE}</div>
                    )}
                  </div>
                )}

                {/* Section 7: Bank Remittance, UPI QR & Signatory */}
                {(() => {
                  const qPrimaryBank = getPrimaryBankAccount(firmDetails);
                  const qRawUpi = (qPrimaryBank?.upiId || '').trim();
                  const qUpi = qRawUpi && !/^(mapsfreight@hdfcbank|mapsfreight@icici)$/i.test(qRawUpi) ? qRawUpi : '';
                  const isQuoteDraft = !data.stage || data.stage === 'Quote Drafted' || data.stage === 'RFQ Received';
                  // P2: one credit value everywhere — the quote's own payment term sets the number printed in the T&C text too
                  const qCreditDays = (String(data.paymentTerms || '').match(/(\d{1,3})\s*days?/i) || [])[1];
                  const qTermsBody = quoteTermsText(String(data.termsConditions || '')
                    .replace(/(credit[^.\n]*?)\b\d{1,3}\s*days?\b/gi, (m: string, pre: string) => (qCreditDays ? `${pre}${qCreditDays} Days` : m)), data.freeDaysPod);
                  // E4: the logged-in person's real name and designation; a role label or an invented designation is never printed
                  const qSignerName = quoteSigner(data, currentUser).name;
                  const qSignerRole = quoteSigner(data, currentUser).designation;
                  return (
                    <>
                {(qPrimaryBank || qUpi) && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3 items-center p-3 rounded border border-zinc-300 bg-white text-[10px]">
                  <div className={`${qUpi ? 'sm:col-span-2' : 'sm:col-span-3'} space-y-1 text-zinc-700`}>
                    <p className="font-bold text-zinc-900 uppercase text-[9.5px]">Remittance Details</p>
                    <p><strong>Beneficiary:</strong> {qPrimaryBank?.accountName || firmDetails.legalName}</p>
                    <p><strong>Bank:</strong> {qPrimaryBank?.bankName || '—'} · A/C {qPrimaryBank?.accountNumber || '—'}</p>
                    <p><strong>IFSC{qPrimaryBank?.swift ? ' / SWIFT' : ''}{qUpi ? ' / UPI' : ''}:</strong> {[qPrimaryBank?.ifsc || '—', qPrimaryBank?.swift, qUpi].filter(Boolean).join(' · ')}</p>
                  </div>
                  {qUpi && (
                    <div className="flex flex-col items-center justify-center border-l border-zinc-200 pl-3 text-center" data-upi-qr>
                      <UpiQr upiId={qUpi} payeeName={qPrimaryBank?.accountName || firmDetails.legalName} size={64} note={data.quoteNumber} />
                      <span className="text-[8.5px] font-mono font-bold text-zinc-600 mt-1">UPI: {qUpi}</span>
                    </div>
                  )}
                </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                  <div className="sm:col-span-2 text-[9.5px] text-zinc-600 space-y-1 whitespace-pre-line">
                    <p className="font-bold text-zinc-800">Terms &amp; Conditions{data.paymentTerms ? ` (${data.paymentTerms})` : ''}:</p>
                    {qTermsBody && <p>{qTermsBody}</p>}
                  </div>
                  <div className="border-t sm:border-t-0 sm:border-l border-zinc-300 pl-3 text-right text-[10px]">
                    {!isQuoteDraft && effectiveSignatureUrl && (
                      <img src={effectiveSignatureUrl} alt="Authorized Signatory" className="h-9 ml-auto mb-1 object-contain" crossOrigin="anonymous" />
                    )}
                    <p className="font-bold text-zinc-900">{isQuoteDraft ? 'DRAFT — NOT YET SENT' : (qSignerName || firmDetails.legalName)}</p>
                    <p className="text-zinc-600 text-[9px]">{[isQuoteDraft ? qSignerName : '', qSignerRole].filter(Boolean).join(' • ')}{(isQuoteDraft ? qSignerName || qSignerRole : qSignerRole) ? ' • ' : ''}{formatDateStandard(data.issueDate || data.validUntil)}</p>
                  </div>
                </div>
                {/* D17: provenance line */}
                <p className="text-[7.5px] text-zinc-400 mt-1" data-digitally-generated>{digitallyGeneratedLine}</p>
                    </>
                  );
                })()}
              </div>
            )}

            {/* ══════════════════════════════════════════════════════════════════════════
               5. CONSOLIDATED MANIFEST
               ══════════════════════════════════════════════════════════════════════════ */}
            {type === 'MANIFEST' && (
              <div className="relative">
                {data.isDraft && <DocWatermark text="DRAFT — CHECK BEFORE FILING" />}
                <div className="border-b-2 border-zinc-900 pb-3 mb-3 text-center">
                  <h1 className="font-black text-base uppercase tracking-wider">{firmDetails.legalName}</h1>
                  <h2 className="text-lg font-serif font-black uppercase text-zinc-900">
                    CONSOLIDATED CARGO MANIFEST ({data.isDraft ? 'DRAFT' : 'ORIGINAL'})
                  </h2>
                  <p className="text-[10px] text-zinc-600 font-mono">
                    Port of Loading: {data.portOfLoading || '—'} | Port of Discharge: {data.portOfDischarge || '—'}
                  </p>
                </div>
                <div className="border border-zinc-300 rounded p-3 mb-3 text-[11px] grid grid-cols-3 gap-2 bg-zinc-50 font-mono">
                  <div><strong>Container No:</strong> {data.containerNumber || '—'}</div>
                  <div><strong>Vessel/Voy:</strong> {data.vessel || '—'}</div>
                  <div><strong>Seal No:</strong> {data.seal || '—'}</div>
                  <div><strong>Capacity Utilized:</strong> {data.utilization || '—'}</div>
                  <div><strong>Total Weight:</strong> {data.totalWeight || '0 KG'}</div>
                  <div><strong>Total CBM:</strong> {data.totalCbm || '0 CBM'}</div>
                </div>
                <p className="text-[10px] text-zinc-500 font-semibold uppercase mb-1">Manifested Consignments / Linked HBLs:</p>
                <div className="border border-zinc-300 rounded overflow-hidden">
                  <table className="w-full text-[10px] text-left">
                    <thead className="bg-zinc-200 font-bold border-b border-zinc-300">
                      <tr>
                        <th className="p-1.5">HBL Number</th>
                        <th className="p-1.5">Shipper</th>
                        <th className="p-1.5">Consignee Name &amp; Address</th>
                        <th className="p-1.5">Packages</th>
                        <th className="p-1.5 text-right">Weight (KG)</th>
                        <th className="p-1.5 text-right">CBM</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-200">
                      {!(Array.isArray(data.hbls) && data.hbls.length) && <tr><td colSpan={6} className="p-3 text-center text-zinc-500">No House B/L in this box yet</td></tr>}
                      {(Array.isArray(data.hbls) ? data.hbls : []).map((h: any, i: number) => {
                        const isObj = Boolean(h && typeof h === 'object');
                        const hblLabel = isObj ? String(h.hblNumber || h.hbl || '—') : String(h || '—');
                        const shipperLabel = isObj ? String(h.shipper || '—') : '—';
                        const consigneeLabel = isObj
                          ? String(h.consigneeName || h.consignee || h.dest || '—')
                          : '—';
                        const consigneeAddr = isObj && h.consigneeAddress ? String(h.consigneeAddress) : '';
                        const pkgsLabel = isObj ? String(h.pkgs || '—') : '—';
                        const weightVal = isObj && h.weight !== undefined ? Number(h.weight).toLocaleString('en-IN') : '0';
                        const cbmVal = isObj && h.cbm !== undefined ? Number(h.cbm).toFixed(1) : '0.0';
                        return (
                          <tr key={i}>
                            <td className="p-1.5 font-mono font-bold">
                              <div>{hblLabel}</div>
                              {isObj && (h.sbNo || h.leoDate) && (
                                <div className="text-[8.5px] font-normal text-zinc-500">
                                  {h.sbNo ? `SB: ${h.sbNo}` : ''}
                                  {h.sbNo && h.leoDate ? ' · ' : ''}
                                  {h.leoDate ? `LEO: ${formatDateStandard(h.leoDate) || h.leoDate}` : ''}
                                </div>
                              )}
                            </td>
                            <td className="p-1.5">{shipperLabel}</td>
                            <td className="p-1.5">
                              <div className="font-semibold">{consigneeLabel}</div>
                              {consigneeAddr && <div className="text-[9px] text-zinc-600">{consigneeAddr}</div>}
                            </td>
                            <td className="p-1.5">{pkgsLabel}</td>
                            <td className="p-1.5 text-right font-mono">{weightVal}</td>
                            <td className="p-1.5 text-right font-mono">{cbmVal}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* ══════════════════════════════════════════════════════════════════════════
               6. AGENT STATEMENT
               ══════════════════════════════════════════════════════════════════════════ */}
            {/* Fix 9 C12: customer statement of account, same STATEMENT OF ACCOUNT layout */}
            {type === 'STATEMENT' && data?.kind === 'customer' && data.statement && ((st: any) => (
              <div data-doc="customer-statement" className="[&_td.text-right]:whitespace-nowrap [&_th]:whitespace-nowrap [&_tbody_td:first-child]:whitespace-nowrap">
                <div className="border-b-2 border-zinc-900 pb-3 mb-3 flex justify-between items-start">
                  <div className="flex items-start gap-3">
                    {/* B3: company logo on the statement header */}
                    {effectiveLogoUrl && (
                      <img src={effectiveLogoUrl} alt={firmDetails.tradeName || 'Company'} className="h-10 object-contain" crossOrigin="anonymous" />
                    )}
                    <div>
                      <h1 className="font-bold text-base uppercase text-zinc-900">{firmDetails.legalName || firmDetails.tradeName}</h1>
                      <p className="text-zinc-600 text-[10px]">{[firmDetails.registeredAddress, firmDetails.gstin ? `GSTIN ${firmDetails.gstin}` : ''].filter(Boolean).join(' · ')}</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <h2 className="text-lg font-serif font-black uppercase text-zinc-950">STATEMENT OF ACCOUNT</h2>
                    <p className="text-[10px] font-mono text-zinc-600">Statement Date: {formatDateStandard(getSystemDate())}</p>
                    <p className="text-[10px] font-mono text-zinc-600">Period: {data.periodLabel || '—'}</p>
                  </div>
                </div>
                <div className="bg-zinc-100 p-3 rounded mb-3 text-[11px]">
                  <strong>Customer:</strong> {st.party?.name || '—'}<br />
                  <span className="text-zinc-600">Opening balance: {formatINRFull(Number(st.opening || 0))} | Closing balance: {formatINRFull(Number(st.closing || 0))}</span>
                </div>
                <table className="w-full border border-zinc-300 text-[10px] text-left">
                  <thead className="bg-zinc-200 font-bold border-b border-zinc-300">
                    <tr>
                      <th className="p-1.5">Date</th>
                      <th className="p-1.5">Type</th>
                      <th className="p-1.5">Ref</th>
                      <th className="p-1.5">Details</th>
                      <th className="p-1.5 text-right">Debit (INR)</th>
                      <th className="p-1.5 text-right">Credit (INR)</th>
                      <th className="p-1.5 text-right">Balance (INR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 font-mono">
                    {/* B3: every money cell in the Indian format with ₹ (₹1,02,965.00), never a bare 102965.00 */}
                    <tr><td className="p-1.5 font-sans" colSpan={6}>Opening balance</td><td className="p-1.5 text-right font-bold">{formatINRFull(Number(st.opening || 0))}</td></tr>
                    {(st.rows || []).map((r: any, i: number) => (
                      <tr key={i}>
                        <td className="p-1.5 font-sans">{r.date}</td>
                        <td className="p-1.5 font-sans">{r.kind}</td>
                        <td className="p-1.5">{r.ref}</td>
                        <td className="p-1.5 font-sans">{r.detail || '—'}</td>
                        <td className="p-1.5 text-right text-rose-700">{r.debit ? formatINRFull(Number(r.debit)) : '-'}</td>
                        <td className="p-1.5 text-right text-emerald-700">{r.credit ? formatINRFull(Number(r.credit)) : '-'}</td>
                        <td className="p-1.5 text-right font-bold">{formatINRFull(Number(r.balance))}</td>
                      </tr>
                    ))}
                    {(st.rows || []).length === 0 && (
                      <tr><td colSpan={7} className="p-3 text-center font-sans text-zinc-500">No invoice, credit note or receipt in this period.</td></tr>
                    )}
                    <tr className="bg-zinc-100 font-bold">
                      <td className="p-1.5 font-sans" colSpan={4}>Closing balance</td>
                      <td className="p-1.5 text-right">{formatINRFull(Number(st.totalDebit || 0))}</td>
                      <td className="p-1.5 text-right">{formatINRFull(Number(st.totalCredit || 0))}</td>
                      <td className="p-1.5 text-right">{formatINRFull(Number(st.closing || 0))}</td>
                    </tr>
                  </tbody>
                </table>
                <table className="w-full border border-zinc-300 text-[10px] text-left mt-3">
                  <thead className="bg-zinc-200 font-bold"><tr><th className="p-1.5">Ageing (open today)</th><th className="p-1.5 text-right">0-30 days</th><th className="p-1.5 text-right">31-60 days</th><th className="p-1.5 text-right">61-90 days</th><th className="p-1.5 text-right">90+ days</th><th className="p-1.5 text-right">Total open</th></tr></thead>
                  <tbody className="font-mono"><tr>
                    <td className="p-1.5 font-sans">Days past due date</td>
                    <td className="p-1.5 text-right">{formatINRFull(Number(st.ageing?.b0_30 || 0))}</td>
                    <td className="p-1.5 text-right">{formatINRFull(Number(st.ageing?.b31_60 || 0))}</td>
                    <td className="p-1.5 text-right">{formatINRFull(Number(st.ageing?.b61_90 || 0))}</td>
                    <td className="p-1.5 text-right">{formatINRFull(Number(st.ageing?.b90 || 0))}</td>
                    <td className="p-1.5 text-right font-bold">{formatINRFull(Number(st.ageing?.total || 0))}</td>
                  </tr></tbody>
                </table>
                <div className="mt-3 p-2 border border-zinc-300 rounded text-[10px]" data-statement-bank>
                  <strong>Pay to:</strong>{' '}
                  {data.bank && (data.bank.accountNumber || data.bank.upiId)
                    ? [data.bank.bankName, data.bank.accountName ? `A/c ${data.bank.accountName}` : '', data.bank.accountNumber ? `No. ${data.bank.accountNumber}` : '', data.bank.ifsc ? `IFSC ${data.bank.ifsc}` : '', data.bank.upiId ? `UPI ${data.bank.upiId}` : ''].filter(Boolean).join(' · ')
                    : 'Bank details not set (Settings > Bank Accounts)'}
                </div>
                <p className="text-[9px] text-zinc-500 mt-2">Receipts include TDS deducted by you.</p>
                {/* B3: signatory block (name, designation, signature + seal) for the company */}
                <div className="mt-6 flex justify-end">
                  <div className="text-right text-[10px]">
                    <p className="font-semibold text-zinc-800">For {firmDetails.legalName || firmDetails.tradeName || '—'}</p>
                    <div className="h-10 flex items-end justify-end gap-2">
                      {effectiveSignatureUrl && <img src={effectiveSignatureUrl} alt="Authorised Signatory" className="h-9 object-contain" crossOrigin="anonymous" />}
                      {effectiveSealUrl && <img src={effectiveSealUrl} alt="Company Seal" className="h-10 object-contain" crossOrigin="anonymous" />}
                    </div>
                    <p className="border-t border-zinc-400 pt-1 mt-1 font-semibold text-zinc-900">{(firmDetails as any).signatoryName || 'Authorised Signatory'}</p>
                    {(firmDetails as any).signatoryDesignation && <p className="text-zinc-600">{(firmDetails as any).signatoryDesignation}</p>}
                  </div>
                </div>
                {/* D17: provenance line */}
                <p className="text-[8px] text-zinc-400 mt-2" data-digitally-generated>{digitallyGeneratedLine}</p>
              </div>
            ))(data.statement)}

            {type === 'STATEMENT' && data?.kind !== 'customer' && (
              <div>
                <div className="border-b-2 border-zinc-900 pb-3 mb-3 flex justify-between items-start">
                  <div>
                    <h1 className="font-bold text-base uppercase text-zinc-900">{firmDetails.legalName}</h1>
                    <p className="text-zinc-600 text-[10px]">Overseas Agency Accounting Desk</p>
                  </div>
                  <div className="text-right">
                    <h2 className="text-lg font-serif font-black uppercase text-zinc-950">STATEMENT OF ACCOUNT</h2>
                    <p className="text-[10px] font-mono text-zinc-600">Statement Date: {formatDateStandard(getSystemDate())}</p>
                  </div>
                </div>
                <div className="bg-zinc-100 p-3 rounded mb-3 text-[11px]">
                  <strong>Agent:</strong> {data.agentName || '—'}<br />
                  <span className="text-zinc-600">Ledger Currency: {data.currency || '—'} | Net Balance: {data.balance || '—'}</span>
                </div>
                <table className="w-full border border-zinc-300 text-[10px] text-left">
                  <thead className="bg-zinc-200 font-bold border-b border-zinc-300">
                    <tr>
                      <th className="p-1.5">Date</th>
                      <th className="p-1.5">Description</th>
                      <th className="p-1.5">HBL / Ref</th>
                      <th className="p-1.5 text-right">Debit (owed) ({data.currency})</th>
                      <th className="p-1.5 text-right">Credit (received) ({data.currency})</th>
                      <th className="p-1.5 text-right">Balance</th>
                      <th className="p-1.5 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 font-mono">
                    {(Array.isArray(data.transactions) ? data.transactions : []).map((tx: any, txI: number) => (
                      <tr key={tx.id}>
                        <td className="p-1.5 font-sans whitespace-nowrap">{formatDateStandard(tx.date) || '—'}</td>
                        <td className="p-1.5 font-sans">{tx.description || '—'}</td>
                        <td className="p-1.5">{tx.hblNo || '—'}</td>
                        <td className="p-1.5 text-right font-bold text-rose-700">{tx.type === 'Debit' ? Number(tx.amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'}</td>
                        <td className="p-1.5 text-right font-bold text-emerald-700">{tx.type === 'Credit' ? Number(tx.amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'}</td>
                        <td className="p-1.5 text-right">{Array.isArray(data.runningBalances) && Number.isFinite(data.runningBalances[txI]) ? Number(data.runningBalances[txI]).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'}</td>
                        <td className="p-1.5 text-center font-sans font-bold">{tx.status || '—'}</td>
                      </tr>
                    ))}
                    {(!Array.isArray(data.transactions) || data.transactions.length === 0) && (
                      <tr><td colSpan={7} className="p-3 text-center font-sans text-zinc-500">No ledger entries for this agent yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* ══════════════════════════════════════════════════════════════════════════
               7. IMO DANGEROUS GOODS DECLARATION (DGD — MAPS-IMDG-DG-DECLARATION-FORMAT)
               ══════════════════════════════════════════════════════════════════════════ */}
            {type === 'DGD' && dgdModel && (
              dgdMissingFields.length > 0 ? (
                <div className="p-6 bg-rose-50 border-2 border-rose-700 rounded-xl text-rose-950 space-y-2">
                  <div className="font-bold text-sm uppercase tracking-wider">DGD Generation Blocked — Missing Linked Shipment Fields</div>
                  <p className="text-xs">
                    Link this DG declaration to an active Job / HBL / MBL with complete booking details before printing or downloading:
                  </p>
                  <ul className="list-disc pl-5 text-xs font-mono font-bold">
                    {dgdMissingFields.map(f => <li key={f}>{f}</li>)}
                  </ul>
                </div>
              ) : (
                <DgdPrint m={dgdModel} />
              )
            )}

            {/* ══════════════════════════════════════════════════════════════════════════
               8. CARGO ARRIVAL NOTICE & FREIGHT ADVICE
               ══════════════════════════════════════════════════════════════════════════ */}
            {type === 'ARRIVAL_NOTICE' && ((rawNotice: any) => {
              // R9 / P5: blanks on the notice are read from the import job, HBL, MBL and IGM; nothing is invented
              const data = enrichArrivalNotice(rawNotice, { shipments: shipments as any[], hbls: hbls as any[], mbls: mbls as any[], chargeMaster: chargeMaster as any[], ddTariffs, managedContainers: managedContainers as any[], sailings: sailings as any[], rateFor: makeRateFor(allInvoices as any[], exchangeRates as any[]) });
              const noticeBank: any = getPrimaryBankAccount(firmDetails as any);
              const consigneeName = (data.consigneeName || data.consignee || '').trim();
              // Round 11c (C10/F9): the consignee's address comes from the Party Master (the notice's own is the fallback)
              const consigneeAddress = consigneeAddressFor({ consigneeName, consigneeAddress: data.consigneeAddress }, parties as any[], shipments.find(sh => sh.hblNo === data.hblNumber) as any);
              const notifyRaw = (data.notifyPartyName || data.notifyParty || '').trim();
              const isNotifySameAsConsignee =
                !notifyRaw ||
                notifyRaw.toUpperCase() === 'SAME AS CONSIGNEE' ||
                (consigneeName && notifyRaw.toUpperCase() === consigneeName.toUpperCase());
              const notifyDisplay = isNotifySameAsConsignee ? 'SAME AS CONSIGNEE' : notifyRaw;

              // vessel name once: "MSC ALPHA / 650W", never the raw pasted line twice
              const vesselVoy = noticeVesselVoyage(data.vesselName || data.vesselVoyage, data.voyageNo) || '—';
              const linkedIgmRecord = findIgmForNotice(igmRecords, { hblNumber: data.hblNumber, vesselName: data.vesselName, voyageNo: data.voyageNo });
              const liveIgmNumber = linkedIgmRecord?.lineIgmNumber || data.lineIgmNumber || '—';
              const liveIgmDate = noticeDate(linkedIgmRecord?.lineIgmDate || data.lineIgmDate) || '—';

              const formatPdfContainerSize = (raw: string): string => {
                const s = (raw || '').trim().toUpperCase();
                if (!s) return '';
                if (s.includes("'")) return s;
                if (s === '20GP' || s === '20DV') return "20'DV";
                if (s === '40GP' || s === '40DV') return "40'DV";
                if (s === '40HC' || s === '40HQ') return "40'HC";
                if (s === '20RF') return "20'RF";
                if (s === '40RF') return "40'RF";
                if (s === '20OT') return "20'OT";
                if (s === '40OT') return "40'OT";
                return s;
              };

              const containers = Array.isArray(data.containers) && data.containers.length > 0
                ? data.containers
                : data.containerNumber
                ? [{
                    containerNumber: data.containerNumber,
                    sizeType: data.sizeType || '',
                    sealNumber: data.sealNumber || '—',
                    packagesText: data.packageCount || '',
                    grossWeightKg: Number(data.grossWeightKg || 0),
                  }]
                : [];
              // an empty container row is never printed
              const noticeRows = realContainerRows(containers);

              const totalGrossWeightKg = containers.reduce((sum: number, c: any) => sum + Number(c.grossWeightKg || 0), 0);
              const sizeSummary = formatContainerSummaryBySize(noticeRows.filter((c: any) => c.sizeType).map((c: any) => ({ sizeType: c.sizeType })));

              const totalPackagesSummary = (() => {
                if (containers.length === 1) {
                  return packagesWithUnit(containers[0].packagesText);
                }
                let totalCount = 0;
                let commonUnit = '';
                for (const c of containers) {
                  const m = /^\s*(\d+(?:\.\d+)?)\s*(.*)$/.exec(String(c.packagesText || ''));
                  if (m) {
                    totalCount += Number(m[1]);
                    if (!commonUnit && m[2]) commonUnit = m[2].trim().toUpperCase();
                  }
                }
                if (totalCount > 0) {
                  return packagesWithUnit(`${totalCount} ${commonUnit || 'PACKAGES'}`);
                }
                return `${containers.length} CONTAINER${containers.length === 1 ? '' : 'S'}`;
              })();

              const hsCodeText = Array.isArray(data.hsCodes) && data.hsCodes.length > 0
                ? data.hsCodes.join(', ')
                : (data.hsCode || '—');

              const etaLabel = data.eta ? formatDateStandard(data.eta) : 'the scheduled ETA';
              const activeClauses: string[] = (
                Array.isArray(data.customBodyClauses) && data.customBodyClauses.length > 0
                  ? data.customBodyClauses
                  : (arrivalNoticeClauses && arrivalNoticeClauses.length > 0
                      ? arrivalNoticeClauses
                      : [
                          'This is to inform you that your consignment is expected to arrive on {ETA_DATE} as per details mentioned above.',
                          'Kindly arrange to present Original Bills of Lading / Sea Way / Surrendered / Telex Release duly discharged and obtain Delivery Order to clear the goods from the Port / CFS / ICD premises on payment of all relative charges as applicable within normal / granted free days from time of landing of container / cargo at Port / CFS / ICD or else detention charges will be applicable as per prevailing tariff.',
                          'If after 30 calendar days from the date of arrival the goods have not been collected, {TENANT_LEGAL_NAME} may notify you of your Uncleared and Abandoned Cargo Notice.',
                          'You are also requested to note that if you fail to take delivery of cargo within 60 days of landing at Port / CFS / ICD then your cargo may be auctioned / de-stuffed under the Major Port Authorities Act, 2021 or TAMP or Section 48 of the Customs Act, 1962.'
                        ])
              ).map((c: string) =>
                c
                  .replace(/\{TENANT_LEGAL_NAME\}/g, firmDetails.legalName)
                  .replace(/,\s*([^.\s])/g, ', $1')
                  .replace(/(\w+)\.\s+may notify/g, '$1 may notify')
                  .replace(/Major Port Trusts?\s+Act,\s*1963/gi, 'Major Port Authorities Act, 2021')
                  .replace(/\{ETA_DATE\}/g, etaLabel)
                  .replace(/arrive on as per details/gi, `arrive on ${etaLabel} as per details`)
              );

              const clause1 = activeClauses[0] || '';
              const clause2 = activeClauses[1] || '';
              const extraClauses = activeClauses.slice(2);

              const shortBrandMark = (firmDetails.tradeName || firmDetails.legalName || 'NVOCC')
                .trim()
                .split(/\s+/)[0]
                .toUpperCase();

              const topLeftLogo = effectiveLogoUrl || null;

              return (
                <div
                  id="arrival-notice-doc"
                  className="relative z-10 font-sans bg-white text-black border border-black text-[9.5px] leading-[1.45] select-text"
                >
                  {effectiveLetterheadUrl && (
                    <div className="border-b border-black px-4 py-1.5 bg-white flex justify-center">
                      <img src={effectiveLetterheadUrl} alt="Firm Letterhead" className="max-h-14 w-full object-contain" crossOrigin="anonymous" />
                    </div>
                  )}
                  {/* Block 1: Top-Left Logo + Centered Registered Firm Letterhead */}
                  <div className="border-b border-black px-4 py-3 bg-white flex items-center justify-between gap-3">
                    <div className="w-28 shrink-0 flex flex-col items-start justify-center">
                      {topLeftLogo ? (
                        <img
                          src={topLeftLogo}
                          alt={firmDetails.legalName}
                          className="max-h-14 max-w-[105px] object-contain"
                          crossOrigin="anonymous"
                        />
                      ) : (
                        <div className="flex flex-col items-center">
                          <span className="text-[11px] font-black tracking-wider uppercase text-black leading-none">
                            {shortBrandMark}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="flex-1 text-center px-1">
                      <h1 className="text-[15.5px] font-bold uppercase text-black tracking-normal leading-[1.3]">
                        {firmDetails.legalName}
                      </h1>
                      <div className="text-[8.5px] uppercase text-black mt-1 leading-[1.4] max-w-[440px] mx-auto">
                        {firmAddressLine(firmDetails as any)}
                      </div>
                      <div className="text-[9px] uppercase text-black mt-0.5 leading-[1.4]">
                        {[firmDetails.gstin && `GST NO: ${firmDetails.gstin}`, firmDetails.pan && `PAN: ${firmDetails.pan}`].filter(Boolean).join(' · ')}
                      </div>
                    </div>

                    <div className="w-28 shrink-0" />
                  </div>

                  {/* Block 2: Centered Title Row */}
                  <div className="border-b border-black py-1.5 text-center bg-white">
                    <h2 className="text-[11px] font-bold uppercase text-black tracking-normal leading-normal">
                      IMPORT ARRIVAL NOTICE
                    </h2>
                  </div>

                  {/* Block 3 & 4: Addressee + Right-aligned DATE + Subject */}
                  <div className="border-b border-black px-3.5 py-2.5 bg-white">
                    <table className="w-full border-separate border-spacing-0">
                      <tbody>
                        <tr>
                          <td className="align-top text-[9.5px] leading-[1.45] uppercase pr-4">
                            <div>TO,</div>
                            <div>IMPORT DEPARTMENT,</div>
                            <div className="font-bold text-black">{consigneeName}</div>
                            <div className="whitespace-pre-line max-w-[480px]">
                              {consigneeAddress}
                            </div>
                          </td>
                          <td className="align-top text-right text-[9.5px] leading-[1.45] whitespace-nowrap w-[150px]">
                            <span>DATE:</span>
                            <span className="ml-4">{data.noticeDate || formatDateStandard(getSystemDate())}</span>
                          </td>
                        </tr>
                      </tbody>
                    </table>

                    <div className="mt-3 mb-0.5 text-center font-bold uppercase text-[9.5px] leading-normal text-black">
                      SUB: CARGO ARRIVAL NOTICE FOR IMPORT SHIPMENT
                    </div>
                  </div>

                  {/* Block 5: Two-Column Structured Shipment Particulars (Real Tables + Non-Collapsing Borders) */}
                  <table className="w-full table-fixed border-separate border-spacing-0 border-b border-black text-[9px] leading-[1.45] bg-white">
                    <tbody>
                      <tr>
                        <td className="w-1/2 border-r border-black px-3 py-2 align-top">
                          <table className="w-full table-fixed border-separate border-spacing-0">
                            <tbody>
                              <tr>
                                <td className="w-[46%] py-[2px] pr-2 align-top uppercase">BILL OF LADING NUMBER:</td>
                                <td className="w-[54%] py-[2px] align-top font-bold uppercase break-words">{data.hblNumber || '—'}</td>
                              </tr>
                              <tr>
                                <td className="w-[46%] py-[2px] pr-2 align-top uppercase">BILL OF LADING DATE:</td>
                                <td className="w-[54%] py-[2px] align-top font-bold uppercase break-words">{noticeDate(data.blDate) || '—'}</td>
                              </tr>
                              <tr>
                                <td className="w-[46%] py-[2px] pr-2 align-top uppercase">PORT OF LOADING:</td>
                                <td className="w-[54%] py-[2px] align-top font-bold uppercase break-words">{data.polName || '—'}</td>
                              </tr>
                              <tr>
                                <td className="w-[46%] py-[2px] pr-2 align-top uppercase">PORT OF DISCHARGE:</td>
                                <td className="w-[54%] py-[2px] align-top font-bold uppercase break-words">{data.podName || '—'}</td>
                              </tr>
                              <tr>
                                <td className="w-[46%] py-[2px] pr-2 align-top uppercase">PLACE OF DELIVERY:</td>
                                <td className="w-[54%] py-[2px] align-top font-bold uppercase break-words">{data.placeOfDelivery || data.podName || '—'}</td>
                              </tr>
                              <tr>
                                <td className="w-[46%] py-[2px] pr-2 align-top uppercase">VESSEL/VOYAGE:</td>
                                <td className="w-[54%] py-[2px] align-top font-bold uppercase break-words">{vesselVoy}</td>
                              </tr>
                              <tr>
                                <td className="w-[46%] py-[2px] pr-2 align-top uppercase">IGM NO. / DATE:</td>
                                <td className="w-[54%] py-[2px] align-top font-bold uppercase break-words">{liveIgmNumber}{liveIgmDate && liveIgmDate !== '—' ? ` / ${liveIgmDate}` : ''}</td>
                              </tr>
                              <tr>
                                <td className="w-[46%] py-[2px] pr-2 align-top uppercase">ESTIMATED TIME OF ARRIVAL:</td>
                                <td className="w-[54%] py-[2px] align-top font-bold uppercase break-words">{noticeDate(data.eta) || '—'}</td>
                              </tr>
                            </tbody>
                          </table>
                        </td>

                        <td className="w-1/2 px-3 py-2 align-top">
                          <table className="w-full table-fixed border-separate border-spacing-0">
                            <tbody>
                              <tr>
                                <td className="w-[40%] py-[2px] pr-2 align-top uppercase">SHIPPER:</td>
                                <td className="w-[60%] py-[2px] align-top font-bold uppercase break-words">{data.shipperName || '—'}</td>
                              </tr>
                              <tr>
                                <td className="w-[40%] py-[2px] pr-2 align-top uppercase">CONSIGNEE:</td>
                                <td className="w-[60%] py-[2px] align-top font-bold uppercase break-words">{consigneeName}</td>
                              </tr>
                              <tr>
                                <td className="w-[40%] py-[2px] pr-2 align-top uppercase">NOTIFY PARTY:</td>
                                <td className="w-[60%] py-[2px] align-top font-bold uppercase break-words">{notifyDisplay}</td>
                              </tr>
                              <tr>
                                <td className="w-[40%] py-[2px] pr-2 align-top uppercase">DESCRIPTION OF GOODS:</td>
                                <td className="w-[60%] py-[2px] align-top font-bold uppercase break-words">
                                  <div>{data.goodsDescription || '—'}</div>
                                  {hsCodeText && <div className="mt-1">HS CODE: {hsCodeText}</div>}
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </td>
                      </tr>
                    </tbody>
                  </table>

                  {/* Block 6: Centered 5-Column Container Schedule Table (Non-Collapsing Separated Borders) */}
                  <div className="border-b border-black px-4 py-4 bg-white">
                    <table className="w-[82%] max-w-[580px] mx-auto border-separate border-spacing-0 border-t border-l border-black text-[9px] leading-[1.45] text-center bg-white">
                      <thead>
                        <tr>
                          <th className="border-r border-b border-black py-1.5 px-2.5 font-bold uppercase text-black align-middle">CONTAINER NO.</th>
                          <th className="border-r border-b border-black py-1.5 px-2.5 font-bold uppercase text-black align-middle">SIZE</th>
                          <th className="border-r border-b border-black py-1.5 px-2.5 font-bold uppercase text-black align-middle">SEAL NO.</th>
                          <th className="border-r border-b border-black py-1.5 px-2.5 font-bold uppercase text-black align-middle">PACKAGES</th>
                          <th className="border-r border-b border-black py-1.5 px-2.5 font-bold uppercase text-black align-middle">GROSS WEIGHT</th>
                        </tr>
                      </thead>
                      <tbody>
                        {noticeRows.length === 0 && (
                          <tr>
                            <td colSpan={5} className="border-r border-b border-black py-2 px-2.5 text-center">—</td>
                          </tr>
                        )}
                        {noticeRows.map((c: any, idx: number) => (
                          <tr key={idx} className="uppercase text-black">
                            <td className="border-r border-b border-black py-1.5 px-2.5 align-middle">{c.containerNumber}</td>
                            <td className="border-r border-b border-black py-1.5 px-2.5 align-middle">{formatPdfContainerSize(c.sizeType)}</td>
                            <td className="border-r border-b border-black py-1.5 px-2.5 align-middle">{c.sealNumber || ''}</td>
                            <td className="border-r border-b border-black py-1.5 px-2.5 align-middle">{packagesWithUnit(c.packagesText)}</td>
                            <td className="border-r border-b border-black py-1.5 px-2.5 align-middle">{weightWithKg(c.grossWeightKg)}</td>
                          </tr>
                        ))}
                        <tr className="font-bold uppercase text-black">
                          <td className="border-r border-b border-black py-1.5 px-2.5 align-middle">TOTAL</td>
                          <td className="border-r border-b border-black py-1.5 px-2.5 align-middle">{sizeSummary}</td>
                          <td className="border-r border-b border-black py-1.5 px-2.5 align-middle">&nbsp;</td>
                          <td className="border-r border-b border-black py-1.5 px-2.5 align-middle">{totalPackagesSummary}</td>
                          <td className="border-r border-b border-black py-1.5 px-2.5 align-middle">{weightWithKg(totalGrossWeightKg)}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  {/* R9 / P5 / C1: charges payable at destination (the editable Charges block), free days and bank details */}
                  {(Array.isArray(data.charges) && data.charges.length > 0) && (() => {
                    const lines: any[] = data.charges;
                    const sub = lines.reduce((a: number, c: any) => a + (Number(c.amountINR) || 0), 0);
                    const gstSum = lines.reduce((a: number, c: any) => a + (Number(c.gstAmountINR) || 0), 0);
                    const grand = lines.reduce((a: number, c: any) => a + (Number(c.totalINR) || 0), 0);
                    const cell = 'border-r border-b border-black py-1 px-2';
                    return (
                      <div className="border-b border-black px-4 py-3 bg-white" data-notice-charges-table>
                        <div className="font-bold uppercase text-[9.5px] mb-1">CHARGES PAYABLE AT DESTINATION</div>
                        <table className="w-full border-separate border-spacing-0 border-t border-l border-black text-[9px] leading-[1.45] bg-white">
                          <thead>
                            <tr>
                              <th className={`${cell} text-left font-bold uppercase`}>CHARGE</th>
                              <th className={`${cell} text-left font-bold uppercase`}>CCY</th>
                              <th className={`${cell} text-right font-bold uppercase`}>RATE</th>
                              <th className={`${cell} text-right font-bold uppercase`}>QTY</th>
                              <th className={`${cell} text-right font-bold uppercase`}>AMOUNT (INR)</th>
                              <th className={`${cell} text-right font-bold uppercase`}>GST %</th>
                              <th className={`${cell} text-right font-bold uppercase`}>GST</th>
                              <th className={`${cell} text-right font-bold uppercase`}>TOTAL</th>
                            </tr>
                          </thead>
                          <tbody>
                            {lines.map((c: any, i: number) => (
                              <tr key={i} className="uppercase">
                                <td className={cell}>{c.description}</td>
                                <td className={cell}>{c.currency || 'INR'}</td>
                                <td className={`${cell} text-right`}>{c.rate !== undefined && c.rate !== null ? Number(c.rate).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}</td>
                                <td className={`${cell} text-right`}>{c.quantity ?? 1}</td>
                                <td className={`${cell} text-right`}>{formatINRFull(c.amountINR)}</td>
                                <td className={`${cell} text-right`}>{c.gstRate}%</td>
                                <td className={`${cell} text-right`}>{formatINRFull(c.gstAmountINR)}</td>
                                <td className={`${cell} text-right`}>{formatINRFull(c.totalINR)}</td>
                              </tr>
                            ))}
                            <tr className="uppercase">
                              <td className={cell} colSpan={7}>SUB TOTAL</td>
                              <td className={`${cell} text-right`}>{formatINRFull(sub)}</td>
                            </tr>
                            <tr className="uppercase">
                              <td className={cell} colSpan={7}>GST</td>
                              <td className={`${cell} text-right`}>{formatINRFull(gstSum)}</td>
                            </tr>
                            <tr className="font-bold uppercase">
                              <td className={cell} colSpan={7}>GRAND TOTAL PAYABLE</td>
                              <td className={`${cell} text-right`}>{formatINRFull(grand)}</td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    );
                  })()}
                  <div className="border-b border-black px-4 py-2 bg-white uppercase text-[9px]">
                    FREE DAYS: <strong>{Number(data.grantedFreeDays) > 0 ? `${data.grantedFreeDays} DAYS` : '—'}</strong>
                    {data.freeDaysExpiryDate && !/on\s+arrival/i.test(String(data.freeDaysExpiryDate)) ? <> &nbsp;·&nbsp; FREE TIME ENDS: <strong>{noticeDate(data.freeDaysExpiryDate)}</strong></> : Number(data.grantedFreeDays) > 0 ? <> &nbsp;·&nbsp; FREE TIME: <strong>FROM ARRIVAL DATE</strong></> : null}
                  </div>
                  {noticeBank && (noticeBank.accountNumber || noticeBank.upiId) && (
                    <div className="border-b border-black px-4 py-2 bg-white text-[9px] leading-[1.5]">
                      <div className="font-bold uppercase mb-0.5">BANK DETAILS FOR PAYMENT</div>
                      {noticeBank.accountName && <div>A/C NAME: <strong>{noticeBank.accountName}</strong></div>}
                      {noticeBank.bankName && <div>BANK: <strong>{noticeBank.bankName}{noticeBank.branch ? `, ${noticeBank.branch}` : ''}</strong></div>}
                      {noticeBank.accountNumber && <div>A/C NO: <strong>{noticeBank.accountNumber}</strong>{noticeBank.ifsc ? <> &nbsp;·&nbsp; IFSC: <strong>{noticeBank.ifsc}</strong></> : null}</div>}
                      {noticeBank.upiId && <div>UPI: <strong>{noticeBank.upiId}</strong></div>}
                      {noticeBank.upiId && Number(data.totalPayableINR) > 0 && (
                        <div className="mt-1" data-notice-upi-qr>
                          <UpiQr upiId={noticeBank.upiId} payeeName={noticeBank.accountName || firmDetails.legalName} amount={Number(data.totalPayableINR)} note={data.hblNumber} size={56} />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Block 7, 8 & 9: Letter Salutation, Clauses, Sign-Off with User Seal & Centered Bold Note/Disclaimer */}
                  <div className="px-4 pt-3 pb-4 text-[9.5px] leading-[1.45] text-black bg-white">
                    <div>Dear Sir / Madam,</div>

                    <div className="mt-3">
                      {clause1 && <div>{clause1}</div>}
                      {clause2 && <div>{clause2}</div>}
                    </div>

                    {extraClauses.map((clause: string, idx: number) => (
                      <div key={idx} className="mt-3">
                        {clause}
                      </div>
                    ))}

                    <div className="mt-3">
                      <div>Thanking you,</div>
                      <div className="mt-2.5">For {firmDetails.legalName}</div>
                      <div className="my-2 flex items-center">
                        {effectiveSealUrl && data.status !== 'DRAFT' ? (
                          <img
                            src={effectiveSealUrl}
                            alt="Official Company Seal"
                            className="h-14 max-w-[180px] object-contain"
                            crossOrigin="anonymous"
                          />
                        ) : (
                          <span className="text-[8.5px] font-mono text-zinc-400">
                            {data.status === 'DRAFT' ? '[DRAFT — SEAL WITHHELD]' : ''}
                          </span>
                        )}
                      </div>
                      <div>Import Desk.</div>
                    </div>

                    <div className="mt-4 text-center font-bold text-[9px] leading-[1.45] text-black space-y-2.5">
                      <p>Important Note: Import Delivery of the Cargo is subject to complete discharge of the containers.</p>
                      <p className="max-w-[540px] mx-auto">
                        Disclaimer: The Carrier or his Agents shall not in any circumstances whatsoever be under any liability for failure to notify the Consignee of the arrival of the Goods.
                      </p>
                    </div>
                  </div>
                </div>
              );
            })(data)}

            {/* ══════════════════════════════════════════════════════════════════════════
               9. SOLAS VGM / 9b. EGM / 9c. IGM — Round 11 fix 1
               The three manifest documents are rendered from pure view-models
               (src/lib/manifestPrintModels.ts) by dedicated components, so every rule
               (exact VGM sum, ISO limits, filed/not-filed wording, own prefix, own logo)
               is testable and the same everywhere.
               ══════════════════════════════════════════════════════════════════════════ */}
            {(type === 'BOOKING_CONFIRMATION' || type === 'CSN') && (
              <React.Suspense fallback={<p data-print-loading className="p-6">Preparing the document…</p>}>
                {type === 'CSN'
                  ? <CsnPrint hbls={data.hbls || []} mbls={mbls} voyage={data.voyage} isImport={data.isImport} header={headerBand(printCtx, 'NVOCC')} />
                  : <BookingConfirmationPrint
                      jobId={data.jobId}
                      header={headerBand(printCtx, 'NVOCC · FREIGHT FORWARDING')}
                      firm={{ companyName: manifestCompanyName, registeredAddress: firmDetails?.registeredAddress, gstin: firmDetails?.gstin, mtoRegistrationNumber: (firmDetails as any)?.mtoRegistrationNumber, letterheadUrl: effectiveLetterheadUrl, signatureUrl: effectiveSignatureUrl, sealUrl: effectiveSealUrl }}
                    />}
              </React.Suspense>
            )}

            {type === 'LR' && (
              <LrPrint
                m={buildLrPrintModel(data, data.job)}
                header={headerBand(printCtx, 'TRANSPORT · LOGISTICS')}
                firm={{ registeredAddress: firmDetails?.registeredAddress, gstin: firmDetails?.gstin }}
              />
            )}

            {type === 'RECEIPT' && data?.invoice && data?.payment && (
              <ReceiptPrint
                m={buildReceiptPrintModel(data.invoice, data.payment, data.all || [])}
                header={headerBand(printCtx, 'ACCOUNTS')}
                firm={{ registeredAddress: firmDetails?.registeredAddress, gstin: firmDetails?.gstin }}
              />
            )}

            {type === 'VGM' && (
              <VgmPrint
                m={buildVgmPrintModel(data, printCtx)}
                firm={{ companyName: manifestCompanyName, registeredAddress: firmDetails?.registeredAddress, iec: firmDetails?.iec, gstin: firmDetails?.gstin }}
              />
            )}

            {type === 'EGM' && (
              <EgmPrint
                m={buildEgmPrintModel(data, printCtx)}
                firm={{ companyName: manifestCompanyName, registeredAddress: firmDetails?.registeredAddress, iec: firmDetails?.iec }}
              />
            )}

            {type === 'IGM' && (
              <IgmPrint
                m={buildIgmPrintModel(data, printCtx)}
                arrivalNoticesSent={Number(data.arrivalNoticesSent || 0)}
                firm={{ companyName: manifestCompanyName, registeredAddress: firmDetails?.registeredAddress, iec: firmDetails?.iec, customsBrokerLicence: (firmDetails as any)?.customsBrokerLicence }}
              />
            )}

            {/* ══════════════════════════════════════════════════════════════════════════
               10. MARINE TRANSIT INSURANCE COVER NOTE
               ══════════════════════════════════════════════════════════════════════════ */}
            {type === 'COVER_NOTE' && (
              <div className="font-sans text-xs bg-white text-zinc-950">
                <div className="border-2 border-zinc-900 p-4 pb-3 flex justify-between items-start bg-zinc-50">
                  <div>
                    <h1 className="font-bold text-base uppercase text-zinc-950 tracking-wider">{firmDetails.legalName}</h1>
                    <p className="text-[10px] text-zinc-600">Marine Insurance Transit Brokerage & Port Agency</p>
                    <p className="text-[9px] text-zinc-600">{firmDetails.registeredAddress} • GSTIN: {firmDetails.gstin}</p>
                  </div>
                  <div className="text-right">
                    <span className="inline-block px-2.5 py-0.5 bg-amber-900 text-white font-bold text-[9px] rounded uppercase tracking-wider mb-1">
                      OPEN CARGO COVER
                    </span>
                    <h2 className="text-base font-black font-serif text-zinc-950 uppercase">MARINE CARGO INSURANCE COVER NOTE</h2>
                    <p className="text-[9.5px] font-mono text-zinc-600">Policy Ref: <strong>{data.policyNo || data.coverNoteNumber || '—'}</strong></p>
                  </div>
                </div>

                <div className="border-x-2 border-b-2 border-zinc-900 grid grid-cols-2 p-3 text-[10px]">
                  <div className="pr-3 border-r-2 border-zinc-900">
                    <span className="text-[8.5px] font-bold text-zinc-500 uppercase block mb-0.5">Underwriting Insurer:</span>
                    <p className="font-bold text-zinc-950 text-xs">{data.insurer || '—'}</p>
                    {data.insurerOffice && <p className="text-zinc-700 text-[10px]">{data.insurerOffice}</p>}
                    <p className="font-mono text-[9px] text-zinc-600 mt-1">Open Cover Policy No: {data.openCoverNo || data.policyNo || '—'}</p>
                  </div>
                  <div className="pl-3">
                    <span className="text-[8.5px] font-bold text-zinc-500 uppercase block mb-0.5">Insured Exporter / Consignee:</span>
                    <p className="font-bold text-zinc-950 text-xs">{data.shipperName || '—'}</p>
                    <p className="text-zinc-700 text-[10px]">Destination Consignee: {data.consigneeName || '—'}</p>
                  </div>
                </div>

                <div className="border-x-2 border-b-2 border-zinc-900 p-3 text-[10px] space-y-2">
                  <div className="grid grid-cols-3 gap-2 bg-zinc-50 p-2.5 rounded border border-zinc-300 font-mono">
                    <div><span className="text-zinc-500 font-sans block text-[9px]">Sum Insured:</span> <strong className="text-emerald-800 text-xs">{data.sumInsured ? `₹${Number(data.sumInsured).toLocaleString('en-IN')}` : '—'}</strong></div>
                    <div><span className="text-zinc-500 font-sans block text-[9px]">Voyage:</span> <strong className="text-zinc-900 text-xs">{data.polName || data.polCode || '—'} &rarr; {data.podName || data.podCode || '—'}</strong></div>
                    <div><span className="text-zinc-500 font-sans block text-[9px]">Vessel:</span> <strong className="text-zinc-900 text-xs">{data.vesselName ? `${data.vesselName}${data.voyageNumber ? ` ${data.voyageNumber}` : ''}` : '—'}</strong></div>
                  </div>

                  <div className="space-y-1">
                    <span className="font-bold text-zinc-900 block">Scope of Coverage:</span>
                    <p className="text-[9.5px] text-zinc-800 leading-tight">
                      &bull; <strong>Institute Cargo Clauses (A) 2009:</strong> All Risks of loss or damage to subject matter.<br />
                      &bull; <strong>Institute War Clauses (Cargo) & Institute Strikes Clauses (Cargo)</strong> included.<br />
                      &bull; <strong>Both-to-Blame Collision & General Average:</strong> Covered as per York-Antwerp Rules.
                    </p>
                    <p className="text-[9px] text-zinc-500">Deductible / Excess: 0.25% of consignment value each incident.</p>
                  </div>
                </div>

                <div className="border-x-2 border-b-2 border-zinc-900 p-3 flex justify-between items-end text-[9px] text-zinc-600 bg-white">
                  <div>
                    <span>Survey & Claims Settling Agent: <strong>{data.surveyAgent || 'As per open policy endorsement'}</strong></span><br />
                    <span>Certificate Validity: <strong>From Port Gate-in until Final Delivery</strong></span>
                  </div>
                  <div className="text-right">
                    <p className="font-bold text-zinc-950 uppercase">{firmDetails.legalName}</p>
                    <p className="font-serif italic text-xs text-zinc-800">Authorized Insurance Operations Signatory</p>
                  </div>
                </div>
              </div>
            )}

            {/* Fix 10 C7: the standalone GST Credit/Debit Note print layout was dead code (credit notes print
               through the INVOICE layout) and carried hardcoded demo values — removed. */}

          </div>
            </div>
          </div>
        </div>
        </>
        )}
      </div>
    </div>
  );
};
