import { demoSample } from '../../lib/tenantWorkspace';
import { findIgmForNotice } from '../../lib/arrivalNoticeRules';
import React, { useState, useRef, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { Printer, Download, X, ShieldCheck, Check, Copy, ExternalLink, QrCode, FileText, CheckCircle2, Loader2, Share2, Eye, ZoomIn, ZoomOut, RefreshCw, AlertTriangle } from 'lucide-react';
import { formatINR, formatUSD, numberToWordsINR } from '../../utils/formatters';
import { processImageFile } from '../../utils/imageUtils';
import { readCachedBrandingAsset } from '../../services/brandingService';
import { buildTrackingUrl, CUSTOMER_FACING_DOC_TYPES, getMissingFirmIdentityFields, getPrimaryBankAccount } from '../../lib/tenantPrintGate';
import { resolveDgFlashPoint, resolveDgHandlingNote, validateDgdRequiredFields } from '../../lib/dgMaster';
import { getPortDisplayName, sanitizePortText } from '../../utils/portUtils';
import { addDays, formatDateDMY, formatDateStandard, getSystemDate } from '../../utils/systemClock';
import { formatContainerSummaryBySize, getEquipmentSpec } from '../../utils/equipmentMaster';
import { DEFAULT_FX_RATES, DEFAULT_SYSTEM_ROE } from '../../lib/jobPnl';
import { buildManifestNumber, cleanPrefix } from '../../lib/manifestNumbering';
import { formatPortLabel } from '../../lib/manifestPorts';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';

export const PrintModal: React.FC = () => {
  const { activePrintDoc, setActivePrintDoc, setActiveView, firmDetails, showToast, companySeal, setCompanySeal, arrivalNoticeClauses, shipments, hbls, mbls, parties, igmRecords, egmFilings, numberingConfig, vgmDeclarations } = useApp();

  const [activeTab, setActiveTab] = useState<'front' | 'annexure' | 'terms' | 'all'>('front');
  const [selectedCopy, setSelectedCopy] = useState<'ORIGINAL 1' | 'ORIGINAL 2' | 'ORIGINAL 3' | 'COPY NON-NEGOTIABLE' | 'TELEX RELEASED'>('ORIGINAL 1');
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [previewMode, setPreviewMode] = useState<'pdf' | 'document'>((activePrintDoc?.type === 'DO' || activePrintDoc?.type === 'HBL' || activePrintDoc?.type === 'ARRIVAL_NOTICE' || activePrintDoc?.type === 'INVOICE') ? 'pdf' : 'document');
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [isGeneratingPreview, setIsGeneratingPreview] = useState(false);
  const [zoomLevel, setZoomLevel] = useState<number>((activePrintDoc?.type === 'DO' || activePrintDoc?.type === 'HBL' || activePrintDoc?.type === 'ARRIVAL_NOTICE' || activePrintDoc?.type === 'INVOICE') ? 82 : 100);

  const printDocRef = useRef<HTMLDivElement>(null);

  const type = activePrintDoc?.type;
  const data = activePrintDoc?.data || {};

  const effectiveLogoUrl = firmDetails?.logoUrl || readCachedBrandingAsset('logo') || '';
  const effectiveLetterheadUrl = firmDetails?.letterheadUrl || readCachedBrandingAsset('letterhead') || '';
  const effectiveSignatureUrl = firmDetails?.signatureUrl || readCachedBrandingAsset('signature') || '';
  const effectiveSealUrl = companySeal || readCachedBrandingAsset('seal') || '';

  useEffect(() => {
    if (!activePrintDoc) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActivePrintDoc(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePrintDoc, setActivePrintDoc]);

  const getHblContainerRows = () => {
    if (data.containers && Array.isArray(data.containers) && data.containers.length > 0) {
      return data.containers;
    }

    const defaultContainers = [
      { containerNumber: 'CBHU5692536', containerType: '20GP', sealNumber: '262547', packageCount: '992', packageDescription: 'BOXES', grossWeightKg: 27800.0, netWeightKg: 27400.0, volumeCbm: 0 },
      { containerNumber: 'CNCU1526300', containerType: '20GP', sealNumber: '262615', packageCount: '900', packageDescription: 'BOXES', grossWeightKg: 27800.0, netWeightKg: 27400.0, volumeCbm: 0 },
      { containerNumber: 'FCIU2348783', containerType: '20GP', sealNumber: '262619', packageCount: '900', packageDescription: 'BOXES', grossWeightKg: 27800.0, netWeightKg: 27400.0, volumeCbm: 0 },
      { containerNumber: 'LCUU0190645', containerType: '20GP', sealNumber: '262527', packageCount: '992', packageDescription: 'BOXES', grossWeightKg: 27800.0, netWeightKg: 27400.0, volumeCbm: 0 },
      { containerNumber: 'LCUU0193686', containerType: '20GP', sealNumber: '262624', packageCount: '900', packageDescription: 'BOXES', grossWeightKg: 27800.0, netWeightKg: 27400.0, volumeCbm: 0 },
      { containerNumber: 'MSCU1387966', containerType: '20GP', sealNumber: '262621', packageCount: '900', packageDescription: 'BOXES', grossWeightKg: 27800.0, netWeightKg: 27400.0, volumeCbm: 0 },
      { containerNumber: 'PMLU2036516', containerType: '20GP', sealNumber: '262535', packageCount: '992', packageDescription: 'BOXES', grossWeightKg: 27800.0, netWeightKg: 27400.0, volumeCbm: 0 },
      { containerNumber: 'RFCU2220078', containerType: '20GP', sealNumber: '262526', packageCount: '895', packageDescription: 'BOXES', grossWeightKg: 27800.0, netWeightKg: 27400.0, volumeCbm: 0 },
      { containerNumber: 'TCKU2294610', containerType: '20GP', sealNumber: '262549', packageCount: '992', packageDescription: 'BOXES', grossWeightKg: 27800.0, netWeightKg: 27400.0, volumeCbm: 0 },
      { containerNumber: 'YMLU2830171', containerType: '20GP', sealNumber: '262608', packageCount: '900', packageDescription: 'BOXES', grossWeightKg: 27800.0, netWeightKg: 27400.0, volumeCbm: 0 }
    ];

    const text = data.containerAndSeals || '';
    const containerMatches = text.match(/[A-Z]{4}\d{7}/g);
    if (!containerMatches || containerMatches.length === 0) {
      return defaultContainers;
    }
    const sealMatches = text.match(/KL\d+|SEAL[-:\s]*[A-Z0-9]+/gi) || ['KL789412'];
    
    return containerMatches.map((cntr: string, idx: number) => {
      const gross = Math.round((data.grossWeightKg || 24000) / containerMatches.length);
      const net = Math.round(gross * 0.92);
      const cbm = Number(((data.measurementCbm || 65) / containerMatches.length).toFixed(1));
      const seal = sealMatches[idx] ? sealMatches[idx].replace(/seal[-:\s]*/i, '') : `KL${789412 + idx}`;
      return {
        containerNumber: cntr,
        containerType: cntr.includes('40') || cntr.startsWith('MSK') ? "40' HIGH CUBE DRY" : "20' STANDARD DRY",
        sealNumber: seal,
        packageCount: data.packageCountAndType || '1,100 BAGS ON PALLETS',
        packageDescription: data.cargoDescription ? data.cargoDescription.split('\n')[0] : 'GENERAL CARGO (FCL/FCL)',
        grossWeightKg: gross,
        netWeightKg: net,
        volumeCbm: cbm
      };
    });
  };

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
              alt.includes('letterhead') ? readCachedBrandingAsset('letterhead') :
              alt.includes('logo') ? readCachedBrandingAsset('logo') :
              alt.includes('signature') ? readCachedBrandingAsset('signature') :
              alt.includes('seal') ? readCachedBrandingAsset('seal') : '';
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

  const generatePdfObject = async (targetEl: HTMLElement): Promise<jsPDF> => {
    const origWindowGetComputedStyle = window.getComputedStyle;
    window.getComputedStyle = function(elt: Element, pseudoElt?: string | null) {
      const real = origWindowGetComputedStyle.call(window, elt, pseudoElt);
      return createSafeComputedStyle(real);
    };

    const restoreImages = await prepareImagesForCapture(targetEl);

    try {
      // High-DPI canvas capture with modern color translation in clone
      const canvas = await html2canvas(targetEl, {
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
          allEls.forEach((node) => {
            if (node instanceof HTMLElement && node.style && node.style.cssText && hasModernColor(node.style.cssText)) {
              node.style.cssText = convertModernColorToRgb(node.style.cssText);
            }
          });
        }
      });

      const imgData = canvas.toDataURL('image/jpeg', 0.98);
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4'
      });

      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = pdf.internal.pageSize.getHeight();
      const pageHeight = 295;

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
              allEls.forEach((node) => {
                if (node instanceof HTMLElement && node.style && node.style.cssText && hasModernColor(node.style.cssText)) {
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

        if (renderHeight > maxHeight) {
          renderHeight = maxHeight;
          renderWidth = renderHeight * imgRatio;
        }

        const posX = marginX + ((maxWidth - renderWidth) / 2);
        const posY = marginY;

        pdf.addImage(imgData, 'JPEG', posX, posY, renderWidth, renderHeight);
      } else if (pdfHeight <= pageHeight) {
        pdf.addImage(imgData, 'JPEG', 0, 0, pdfWidth, pdfHeight);
      } else {
        let position = 0;
        let heightLeft = pdfHeight;

        pdf.addImage(imgData, 'JPEG', 0, position, pdfWidth, pdfHeight);
        heightLeft -= pageHeight;

        while (heightLeft > 5) {
          position -= pageHeight;
          pdf.addPage();
          pdf.addImage(imgData, 'JPEG', 0, position, pdfWidth, pdfHeight);
          heightLeft -= pageHeight;
        }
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

    if (!activePrintDoc) return;

    if (type === 'DO' || type === 'HBL' || type === 'ARRIVAL_NOTICE' || type === 'INVOICE') {
      setPreviewMode('pdf');
      setZoomLevel(82);
    }

    const timer = setTimeout(async () => {
      const targetEl = (
        type === 'DO' ? document.getElementById('delivery-order-doc') :
        type === 'ARRIVAL_NOTICE' ? document.getElementById('arrival-notice-doc') :
        type === 'INVOICE' ? document.getElementById('tax-invoice-doc') :
        type === 'HBL' ? (document.getElementById('hbl-document-set') || document.getElementById('hbl-page-1') || printDocRef.current) :
        printDocRef.current
      ) || printDocRef.current;
      if (!targetEl) return;

      setIsGeneratingPreview(true);
      try {
        const pdf = await generatePdfObject(targetEl);
        if (!isCancelled && pdf) {
          const blob = pdf.output('blob');
          const url = URL.createObjectURL(blob);
          setPdfBlobUrl(url);
        }
      } catch (err) {
        console.error('Auto preview PDF generation failed:', err);
      } finally {
        if (!isCancelled) {
          setIsGeneratingPreview(false);
        }
      }
    }, 220);

    return () => {
      isCancelled = true;
      clearTimeout(timer);
    };
  }, [activePrintDoc?.type, activePrintDoc?.data?.id, activePrintDoc?.data?.doNumber, activePrintDoc?.data?.hblNumber, activePrintDoc?.data?.invoiceNumber, activeTab, companySeal, effectiveLogoUrl, effectiveLetterheadUrl, effectiveSignatureUrl, firmDetails?.letterheadTagline, firmDetails?.tradeName, firmDetails?.legalName, firmDetails?.registeredAddress, firmDetails?.gstin, firmDetails?.pan, (firmDetails as any)?.cin, firmDetails?.iec, firmDetails?.website]);

  const handleDownloadFullHbl = async () => {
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
              allEls.forEach((node) => {
                if (node instanceof HTMLElement && node.style && node.style.cssText && hasModernColor(node.style.cssText)) {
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
      type === 'DGD' ? `${data.unNumber || 'UN'}_${data.hblNumber || 'DGD'}` :
      type === 'ARRIVAL_NOTICE' ? (data.hblNumber || data.lineIgmNumber || 'ARRIVAL') :
      type === 'VGM' ? (data.containerNumber || data.id || 'VGM') :
      type === 'EGM' ? (data.egmNumber || data.vesselVoyage || data.id || 'EGM') :
      type === 'IGM' ? (data.igmNumber || data.vesselVoyage || data.id || 'IGM') :
      type === 'COVER_NOTE' ? (data.policyNumber || data.id || 'COVER_NOTE') :
      type === 'CREDIT_NOTE' ? (data.creditNoteNumber || 'CREDIT_NOTE') :
      type === 'DEBIT_NOTE' ? (data.debitNoteNumber || 'DEBIT_NOTE') :
      'Document'
    ).replace(/[^a-zA-Z0-9_-]/g, '_');

    const fileName = `${type}_${cleanDocNumber}.pdf`;

    // Fast path: if preview PDF blob is already generated, download directly!
    if (pdfBlobUrl) {
      const a = document.createElement('a');
      a.href = pdfBlobUrl;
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

  const trackingUrl = buildTrackingUrl(firmDetails, String(data.shipmentId || data.hblNumber || data.mblNumber || data.doNumber || ''));

  const handleCopyLink = () => {
    navigator.clipboard.writeText(trackingUrl);
    setCopiedLink(true);
    showToast('success', 'Link Copied', 'Direct document verification link copied to clipboard.');
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const getWatermarkText = () => {
    if (type === 'HBL') {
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
    return 'ORIGINAL';
  };

  if (!activePrintDoc) return null;

  const missingFirmFields = CUSTOMER_FACING_DOC_TYPES.has(type || '')
    ? getMissingFirmIdentityFields(firmDetails)
    : [];
  const isPrintBlocked = missingFirmFields.length > 0;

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
                 type === 'COVER_NOTE' ? `Marine Policy ${data.policyNumber || 'MAPS/MCI/2026'}` :
                 type === 'CREDIT_NOTE' ? `Credit Note ${data.creditNoteNumber || 'MAPS/CN/24-25'}` :
                 type === 'DEBIT_NOTE' ? `Debit Note ${data.debitNoteNumber || 'MAPS/DN/24-25'}` :
                 'Document'}
              </span>
              <span className="text-[10px] text-[#A8A299]">
                {firmDetails?.tradeName || firmDetails?.legalName || 'Tenant Document'} • {data.status || 'Document Suite'}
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

            {/* Download PDF Button */}
            {!isPrintBlocked && (
            <button
              onClick={handleDownloadPdf}
              disabled={isGeneratingPdf}
              className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-all shadow-md shadow-emerald-600/20 disabled:opacity-50"
              title={`Download official ${type === 'DO' ? 'Delivery Order' : type === 'HBL' ? 'Combined Transport B/L' : type} PDF`}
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
              className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] transition-all shadow-md shadow-[#E88B2A]/20"
              title="Open browser print dialog for A4 printing"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print A4</span>
            </button>
            )}

            {/* Share / Copy Verification Link */}
            <button
              onClick={handleCopyLink}
              className="p-1.5 rounded-lg bg-[#0F1D33] hover:bg-[#1D3251] text-[#A8A299] hover:text-[#F4EFE6] border border-[#26395A] transition-colors"
              title="Copy verified online tracking link"
            >
              {copiedLink ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            </button>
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
        {isPrintBlocked ? (
          <div className="p-8 text-center space-y-4 bg-[#0A1628]">
            <div className="w-14 h-14 mx-auto rounded-full bg-rose-950/60 border border-rose-700 flex items-center justify-center text-rose-300">
              <AlertTriangle className="w-7 h-7" />
            </div>
            <h3 className="text-lg font-bold text-[#F4EFE6]">Complete Firm Identity in Settings first</h3>
            <p className="text-xs text-[#A8A299] max-w-md mx-auto">
              Customer-facing documents ({type}) cannot be printed or exported until your tenant firm profile, tax GSTIN, registered office address, and primary bank account are saved.
            </p>
            <div className="max-w-sm mx-auto bg-[#0F1D33] border border-rose-800/60 rounded-xl p-3 text-left text-xs space-y-1">
              <div className="text-[10px] font-bold uppercase text-rose-300 mb-1">Missing Required Tenant Fields:</div>
              {missingFirmFields.map(f => (
                <div key={f} className="text-[#F4EFE6] font-mono">• {f}</div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                setActivePrintDoc(null);
                setActiveView('settings');
              }}
              className="px-4 py-2 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs"
            >
              Open Tenant Firm Settings
            </button>
          </div>
        ) : (
        <>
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
              <span>B/L No: <strong className="text-[#F4EFE6] font-mono">{data.hblNumber || 'LCMUNJEALMU2600407'}</strong></span>
            </div>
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
              {pdfBlobUrl ? (
                <iframe
                  src={`${pdfBlobUrl}#toolbar=1&navpanes=0&view=FitH`}
                  className="w-full h-full max-w-4xl min-h-[560px] rounded-xl border border-[#26395A] shadow-2xl bg-[#525659]"
                  title="Official PDF Preview"
                />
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
                  (type === 'DO' || type === 'HBL' || type === 'ARRIVAL_NOTICE') ? 'p-2 sm:p-3' : 'p-8 sm:p-10'
                }`}
              >
            
            {/* Background Watermark */}
            {type !== 'DO' && type !== 'HBL' && type !== 'ARRIVAL_NOTICE' && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none select-none opacity-[0.035] z-0">
                <span className="text-8xl font-black rotate-[-35deg] tracking-widest text-black uppercase text-center">
                  {getWatermarkText()}
                </span>
              </div>
            )}

            {/* ══════════════════════════════════════════════════════════════════════════
               1. HOUSE BILL OF LADING (HBL) — EXACT OFFICIAL TEMPLATE FORMAT
               ══════════════════════════════════════════════════════════════════════════ */}
            {type === 'HBL' && (() => {
              const blNumber = data.hblNumber || 'LCMUNJEALMU2600407';
              const isDraft = data.status === 'Draft' || !data.status || blNumber.includes('DRAFT');
              const blNumberDisplay = blNumber.includes('(DRAFT)') ? blNumber : (isDraft ? `${blNumber} (DRAFT)` : blNumber);

              const linkedHblShp = shipments.find((s) => s.id === data.shipmentId || (data.hblNumber && s.hblNo === data.hblNumber));
              const linkedDestAgent = parties.find((p) => p.id === linkedHblShp?.overseasAgentId || (linkedHblShp?.overseasAgentName && p.name === linkedHblShp.overseasAgentName));

              const shipperName = data.shipperName || linkedHblShp?.shipperName || '';
              const shipperAddress = data.shipperAddress || linkedHblShp?.shipperAddress || '';

              const consigneeFull = data.consigneeText || (linkedHblShp ? `${linkedHblShp.consigneeName}${linkedHblShp.consigneeAddress ? `\n${linkedHblShp.consigneeAddress}` : ''}` : '');
              const consigneeLines = consigneeFull.split('\n').filter(Boolean);
              const consigneeName = consigneeLines[0] || '';
              const consigneeRest = consigneeLines.slice(1).join('\n');

              const notifyFull = data.notifyPartyText || data.notifyParty || data.consigneeText || (linkedHblShp?.notifyPartyName ? `${linkedHblShp.notifyPartyName}${linkedHblShp.notifyPartyAddress ? `\n${linkedHblShp.notifyPartyAddress}` : ''}` : consigneeFull);
              const notifyLines = notifyFull.split('\n').filter(Boolean);
              const notifyName = notifyLines[0] || '';
              const notifyRest = notifyLines.slice(1).join('\n');

              const placeOfAcceptance = data.placeOfReceipt || data.placeOfAcceptance || linkedHblShp?.placeOfReceipt || '';
              const preCarriageBy = data.preCarriageBy || linkedHblShp?.preCarriageBy || '';
              const portOfLoading = getPortDisplayName(data.portOfLoading || linkedHblShp?.polName, data.polCode || linkedHblShp?.polCode) || '—';
              const portOfDischarge = getPortDisplayName(data.portOfDischarge || linkedHblShp?.podName, data.podCode || linkedHblShp?.podCode) || '—';

              const rawDelivery = data.deliveryContact || data.destinationAgent || '';
              const agentDeliveryFallback = linkedDestAgent
                ? `${linkedDestAgent.name.toUpperCase()} (DESTINATION AGENT)\n${(linkedDestAgent.address || '').toUpperCase()}${linkedDestAgent.email ? `\nEMAIL: ${linkedDestAgent.email.toUpperCase()}` : ''}${linkedDestAgent.phone ? `\nTEL: ${linkedDestAgent.phone}` : ''}`
                : 'DESTINATION AGENT TO BE NOMINATED IN PARTY MASTER PRIOR TO RELEASE';
              const deliveryContact = (rawDelivery && !/nomination pending|lancia|lancer|mapsai\.in/i.test(rawDelivery))
                ? rawDelivery
                : agentDeliveryFallback;
              const deliveryLines = deliveryContact.split('\n').filter(Boolean);

              const oceanVesselVoyage = `${data.oceanVessel || linkedHblShp?.vesselName || '—'} / ${data.voyageNo || linkedHblShp?.voyageNumber || '—'}`;
              const placeOfDelivery = sanitizePortText(data.placeOfDelivery || data.fpodName) || portOfDischarge;

              const containersList = getHblContainerRows();
              const summedContainerPkgs = containersList.reduce((sum: number, c: any) => sum + (Number(c.packageCount) || 0), 0);
              const totalPackages = summedContainerPkgs > 0
                ? String(summedContainerPkgs)
                : (data.packageCountAndType?.split(' ')[0] || data.packageCount || '—');

              const defaultCargoDesc = `SAID TO CONTAIN / WEIGH & MEASURE`;
              const cargoDescription = data.cargoDescription || defaultCargoDesc;

              const numericGross = typeof data.grossWeightKg === 'number'
                ? data.grossWeightKg
                : containersList.reduce((s: number, c: any) => s + (Number(c.grossWeightKg) || 0), 0);
              const rawNumericNet = typeof data.netWeightKg === 'number'
                ? data.netWeightKg
                : containersList.reduce((s: number, c: any) => s + (Number(c.netWeightKg) || 0), 0);
              const numericNet = numericGross > 0 && rawNumericNet > numericGross ? numericGross : rawNumericNet;

              const grossWtFormatted = numericGross > 0
                ? `${numericGross.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} KGS`
                : '—';

              const netWtFormatted = numericNet > 0
                ? `${numericNet.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} KGS`
                : '—';

              const isOnBoardRecorded = !isDraft && Boolean(linkedHblShp?.atd || data.shippedOnBoardDate);
              const onBoardDateLabel = linkedHblShp?.atd || data.shippedOnBoardDate || '';

              const freightTerm = data.freightTerm ? `*FREIGHT ${data.freightTerm.toUpperCase()}*` : '*FREIGHT PREPAID*';
              const freightPayableAt = data.freightPayableAt || portOfLoading;
              const numberOfOriginals = data.numberOfOriginals ? `${data.numberOfOriginals} (${data.numberOfOriginals === 3 ? 'THREE' : data.numberOfOriginals})` : '3 (THREE)';
              const placeAndDateOfIssue = `${data.placeOfIssue || firmDetails?.city || '—'}, ${data.dateOfIssue || formatDateStandard(getSystemDate()).toUpperCase()}`;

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
                        <div className="w-28 text-right text-[7px] font-bold uppercase text-black truncate">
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
                                <span className="text-[8px] font-mono text-zinc-400 uppercase text-center px-2">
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
                                          const dataUrl = await processImageFile(file);
                                          setCompanySeal(dataUrl);
                                          showToast('success', 'Company Seal Updated', 'New seal printed on HBL document.');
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
                                      setCompanySeal(null);
                                      showToast('info', 'Seal Reset', 'Default official carrier seal restored.');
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
                            <div className="font-bold text-[8.5px] uppercase mt-0.5">{data.modesOfTransport || ''}</div>
                          </div>
                          <div className="p-1.5 min-h-[34px]">
                            <div className="font-bold uppercase text-[7px] text-black">ROUTE/PLACE OF TRANSPORT</div>
                            <div className="font-bold text-[8.5px] uppercase mt-0.5">{data.routePlaceOfTransport || ''}</div>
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
                            <div className="col-span-2 p-1.5 text-black font-mono text-[7.5px] whitespace-pre-line">
                              {data.marksAndNumbers || ''}
                            </div>

                            {/* Col 2: No of Pkgs */}
                            <div className="col-span-1 p-1.5 text-center font-bold text-black text-[8.5px]">
                              {totalPackages}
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
                                <div className="text-right text-[7.5px] font-bold text-black pr-2">
                                  <div>FCL/FCL</div>
                                  <div>CY/CY</div>
                                </div>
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
                              {(firmDetails as any)?.lawJurisdiction ||
                                'The Contract evidenced by or contained in this Bill of Lading shall be governed by the laws of India and any claim or dispute arising hereunder shall be subject to the exclusive jurisdiction of the Courts in Gujarat, India.'}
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
                                <th className="py-1 px-1 text-right">CBM</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-zinc-200">
                              {containersList.map((cntr: any, idx: number) => (
                                <tr key={idx} className="leading-snug">
                                  <td className="py-1 px-1 font-mono font-medium">{cntr.containerNumber}</td>
                                  <td className="py-1 px-1 font-mono">{cntr.containerType || '20GP'}</td>
                                  <td className="py-1 px-1 font-mono">{cntr.sealNumber}</td>
                                  <td className="py-1 px-1">{cntr.packageCount}</td>
                                  <td className="py-1 px-1 uppercase">{cntr.packageDescription || 'BOXES'}</td>
                                  <td className="py-1 px-1 text-right font-mono">
                                    {typeof cntr.grossWeightKg === 'number'
                                      ? cntr.grossWeightKg.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 })
                                      : (cntr.grossWeightKg || '—')}
                                  </td>
                                  <td className="py-1 px-1 text-right font-mono">
                                    {typeof cntr.netWeightKg === 'number'
                                      ? (typeof cntr.grossWeightKg === 'number' ? Math.min(cntr.netWeightKg, cntr.grossWeightKg) : cntr.netWeightKg).toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 })
                                      : (cntr.netWeightKg || '—')}
                                  </td>
                                  <td className="py-1 px-1 text-right font-mono">
                                    {cntr.volumeCbm !== undefined ? cntr.volumeCbm : '0'}
                                  </td>
                                </tr>
                              ))}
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
              // Format deliverToParty text
              const rawDeliverTo = data.deliverToParty || '';
              const consigneeName = data.consigneeName || 'ANANTA METAL RECYCLING PRIVATE LIMITED';
              let deliverToText = rawDeliverTo;
              if (!deliverToText) {
                deliverToText = `UNIQUE SPEDITORER PVT LTD or bearer ${consigneeName}`;
              } else if (!deliverToText.toLowerCase().includes('or bearer') && deliverToText !== consigneeName) {
                deliverToText = `${deliverToText} or bearer ${consigneeName}`;
              }

              // CFS lines
              const cfsParts = (data.cfsName || 'MUNDRA CFS, MUNDRA').split(',').map((s: string) => s.trim()).filter(Boolean);
              const cfsLine1 = cfsParts[0] || 'MUNDRA CFS';
              const cfsLine2 = cfsParts.slice(1).join(', ') || data.dischargePort || 'MUNDRA';

              // Containers list
              const fallbackDoValidTill = data.validTillDate || formatDateDMY(addDays(getSystemDate(), 10));
              const containersList = (data.containers && data.containers.length > 0) ? data.containers : [
                {
                  containerNumber: 'FCIU2316385',
                  sealNumber: '1132934',
                  sizeType: '20GP',
                  doValidTill: fallbackDoValidTill
                }
              ];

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
                      <img
                        src={effectiveLogoUrl || effectiveSealUrl || ''}
                        alt=""
                        className={`max-h-14 max-w-[140px] object-contain ${!effectiveLogoUrl && !effectiveSealUrl ? 'hidden' : ''}`}
                        crossOrigin="anonymous"
                      />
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
                    <div>THE MANAGER,</div>
                    <div className="uppercase">{cfsLine1},</div>
                    <div className="uppercase">{cfsLine2}</div>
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
                        <div className="flex items-baseline">
                          <span className="w-[145px] shrink-0 text-black">Cargo Description:</span>
                          <span className="font-bold text-black uppercase">{data.cargoDescription}</span>
                        </div>
                        <div className="flex items-baseline">
                          <span className="w-[145px] shrink-0 text-black">HS CODE :</span>
                          <span className="font-bold text-black uppercase">{data.hsCode || '76020010'}</span>
                        </div>
                      </div>

                      {/* Right Column */}
                      <div className="space-y-1">
                        <div className="flex items-baseline">
                          <span className="w-[120px] shrink-0 text-black">DO Date:</span>
                          <span className="font-bold text-black uppercase">{data.doDate}</span>
                        </div>
                        <div className="flex items-baseline">
                          <span className="w-[120px] shrink-0 text-black">Arrival Date:</span>
                          <span className="font-bold text-black uppercase">{data.arrivalDate}</span>
                        </div>
                        <div className="flex items-baseline">
                          <span className="w-[120px] shrink-0 text-black">Discharge Port:</span>
                          <span className="font-bold text-black uppercase">{data.dischargePort}</span>
                        </div>
                        <div className="flex items-baseline">
                          <span className="w-[120px] shrink-0 text-black">Destuffing Type:</span>
                          <span className="font-bold text-black uppercase">{data.destuffingType || 'FACTORY DE-STUFF'}</span>
                        </div>
                        <div className="flex items-baseline">
                          <span className="w-[120px] shrink-0 text-black">BL Date:</span>
                          <span className="font-bold text-black uppercase">{data.blDate}</span>
                        </div>
                        <div className="flex items-baseline">
                          <span className="w-[120px] shrink-0 text-black">No. of Packages:</span>
                          <span className="font-bold text-black uppercase">{data.packageCount || '1 LOT'}</span>
                        </div>
                        <div className="flex items-baseline">
                          <span className="w-[120px] shrink-0 text-black">Total Gross WT:</span>
                          <span className="font-bold text-black uppercase">{data.totalGrossWt || '25.730 MT'}</span>
                        </div>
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
                        {data.consigneeAddress || 'SURVEY NO. 112, 114 AND 115, PLOT NO. 5,\nPORT BIZ INDUSTRIAL PARK, MUNDRA GANDHIDHAM\nROAD, VILL. HATDI MUNDRA INDIA 370410'}
                      </div>
                    </div>

                    {/* Notify Party Column */}
                    <div className="px-4 py-2.5 min-h-[75px]">
                      <div className="font-bold uppercase mb-0.5">NOTIFY PARTY:</div>
                      <div className="font-bold uppercase text-[10px]">{data.notifyParty || 'SAME AS CONSIGNEE'}</div>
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
                                {c.sizeType || '20GP'}
                              </td>
                              <td className="border-r border-b border-black py-1.5 px-3 text-black uppercase text-center font-normal leading-normal">
                                {c.doValidTill || fallbackDoValidTill}
                              </td>
                            </tr>
                          ))}
                          <tr className="bg-white">
                            <td
                              colSpan={4}
                              className="border-r border-b border-black py-1.5 px-3 font-bold text-center text-black uppercase leading-normal"
                            >
                              TOTAL CONTAINERS: {data.totalContainersSummary || `${String(containersList.length).padStart(2, '0')}X20'`}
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
                      {data.emptyReturnDepot || demoSample('KDPP TERMINALS', '')}
                    </p>
                    <p className="text-black uppercase mt-0.5 leading-snug whitespace-pre-line text-[9px]">
                      {data.emptyReturnAddress || demoSample('Samagoga Survey no.120/1,- Near Borana yash\nwater plant ,Pragpar-,Vill - Nana Kapaya Kutch - 370421', '')}
                    </p>
                    <p className="font-bold text-black mt-1 text-[9.5px]">
                      CONT: {data.emptyReturnContact || demoSample('8488006739', '')}/ MAIL ID : {data.emptyReturnEmail || demoSample('docs.mundra@kdppcontainer.com', '')}
                    </p>
                  </div>

                  {/* Footer / Sign-off */}
                  <div className="px-4 py-3 text-[9.5px] leading-relaxed min-h-[110px] flex flex-col justify-between bg-white">
                    <div>
                      <p className="font-bold text-black">
                        For {firmDetails?.tradeName || firmDetails?.legalName || ''}
                        {firmDetails?.legalName && firmDetails?.tradeName && firmDetails.legalName.trim() !== firmDetails.tradeName.trim() ? ` (${firmDetails.legalName})` : ''},
                      </p>
                      {effectiveSignatureUrl ? (
                        <img
                          src={effectiveSignatureUrl}
                          alt="Authorized Signature"
                          className="h-10 max-w-[140px] object-contain my-1"
                          crossOrigin="anonymous"
                        />
                      ) : (
                        <div className="h-10"></div>
                      )}
                      <p className="font-bold text-black">As Agents.</p>
                    </div>
                    <p className="font-bold text-black mt-2">
                      Please note this is a computer-generated document, hence no signature and stamp required.
                    </p>
                  </div>
                </div>
              );
            })()}

            {/* ══════════════════════════════════════════════════════════════════════════
               2. MASTER BILL OF LADING (MBL)
               ══════════════════════════════════════════════════════════════════════════ */}
            {type === 'MBL' && (
              <div className="relative z-10">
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
                      SCAC Code: <strong className="text-white">{data.carrierScac || '—'}</strong> • Carrier Record Only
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

                {/* MBL Particulars Box */}
                <div className="border-x-2 border-b-2 border-zinc-900 grid grid-cols-2 text-xs">
                  <div className="p-3 border-r-2 border-zinc-900 min-h-[95px]">
                    <span className="text-[8.5px] font-bold text-zinc-500 uppercase tracking-wider block mb-1">
                      Shipper (Freight Forwarder / Consolidator):
                    </span>
                    <p className="font-bold text-zinc-950 text-[11px] uppercase">
                      {firmDetails.legalName}
                    </p>
                    <p className="text-zinc-600 text-[10px] whitespace-pre-line mt-0.5">
                      {firmDetails.registeredAddress || '—'}<br />
                      GSTIN: {firmDetails.gstin || '—'}
                    </p>
                  </div>

                  <div className="p-3 min-h-[95px]">
                    <span className="text-[8.5px] font-bold text-zinc-500 uppercase tracking-wider block mb-1">
                      Consignee / Destination Agent:
                    </span>
                    <p className="font-bold text-zinc-950 text-[11px] uppercase">
                      {data.consigneeName || 'DESTINATION AGENT (PER OVERSEAS PARTNER MASTER)'}
                    </p>
                    <p className="text-zinc-600 text-[10px] mt-0.5">
                      {data.uploadedCopyName ? `Attached Carrier PDF: ${data.uploadedCopyName}` : 'Verify against uploaded shipping line original MBL'}
                    </p>
                  </div>
                </div>

                {/* Routing & Vessel Row */}
                <div className="border-x-2 border-b-2 border-zinc-900 grid grid-cols-4 text-xs">
                  <div className="p-2.5 border-r-2 border-zinc-900">
                    <span className="text-[8.5px] font-bold text-zinc-500 uppercase block">Ocean Vessel / Voy:</span>
                    <span className="font-bold text-zinc-950 text-[11px] font-mono">{data.vesselVoyage}</span>
                  </div>
                  <div className="p-2.5 border-r-2 border-zinc-900">
                    <span className="text-[8.5px] font-bold text-zinc-500 uppercase block">Port of Loading:</span>
                    <span className="font-bold text-zinc-950 text-[11px]">{data.pol}</span>
                  </div>
                  <div className="p-2.5 border-r-2 border-zinc-900">
                    <span className="text-[8.5px] font-bold text-zinc-500 uppercase block">Port of Discharge:</span>
                    <span className="font-bold text-zinc-950 text-[11px] text-sky-700">{data.pod}</span>
                  </div>
                  <div className="p-2.5">
                    <span className="text-[8.5px] font-bold text-zinc-500 uppercase block">Transit ETD / ETA:</span>
                    <span className="font-bold text-zinc-950 text-[10px] font-mono">{data.etd} &rarr; {data.eta}</span>
                  </div>
                </div>

                {/* Container Manifest Table */}
                <div className="border-x-2 border-b-2 border-zinc-900 p-3 bg-zinc-50">
                  <div className="flex justify-between items-center mb-2">
                    <span className="text-[8.5px] font-bold text-zinc-600 uppercase tracking-wider">
                      Master Container Manifest & VGM Certification:
                    </span>
                    <span className="font-mono text-[10px] font-bold text-emerald-700">
                      Totals: {data.totalContainers || data.containerNumbers.length} Box ({data.totalTeu} TEU) • {data.totalWeightKg?.toLocaleString()} KG Gross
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
                        {data.containerNumbers.map((c: string, idx: number) => (
                          <tr key={idx}>
                            <td className="p-1.5 font-bold text-zinc-950">{c}</td>
                            <td className="p-1.5 font-bold text-zinc-700">KL{789410 + idx}</td>
                            <td className="p-1.5">40' HIGH CUBE DRY</td>
                            <td className="p-1.5 font-sans">
                              <span className="px-1.5 py-0.2 rounded text-[8.5px] bg-emerald-100 text-emerald-800 font-semibold">
                                FCL / FCL
                              </span>
                            </td>
                            <td className="p-1.5 text-right font-bold text-zinc-900">
                              {(data.totalWeightKg / data.containerNumbers.length).toLocaleString('en-IN')} KG
                            </td>
                            <td className="p-1.5 font-sans">
                              {(data.linkedHbls || []).map((h: string, hIdx: number) => (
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
                    <span className="font-mono text-base font-black text-emerald-700">{formatUSD(data.freightAmountUSD)}</span>
                  </div>
                  <div>
                    <span className="text-[8.5px] font-bold text-zinc-500 uppercase block">Payment Status:</span>
                    <span className="font-sans font-bold text-zinc-950 uppercase">{data.paymentStatus} at Origin (Mundra)</span>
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
                      <span className="text-[8.5px] text-zinc-500">Port of Loading: {data.pol}</span>
                    </p>
                    <div className="mt-3 px-2.5 py-1 border border-zinc-400 rounded text-[8.5px] font-mono font-bold text-zinc-700 bg-white">
                      {data.uploadedCopyUrl ? `CARRIER COPY ATTACHED: ${data.uploadedCopyName}` : 'INTERNAL SUMMARY COPY'}
                    </div>
                  </div>
                </div>
              </div>
            )}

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
              const effEtd = data.etdDate || linkedInvShipment?.etd || '—';
              const effPol = data.polName || (linkedInvShipment ? `${linkedInvShipment.polCode || ''} · ${linkedInvShipment.polName}`.replace(/^\s*·\s*/, '') : '') || linkedInvHbl?.portOfLoading || '—';
              const effPod = data.podName || (linkedInvShipment ? `${linkedInvShipment.podCode || ''} · ${linkedInvShipment.podName}`.replace(/^\s*·\s*/, '') : '') || linkedInvHbl?.portOfDischarge || '—';
              const effEta = data.etaDate || linkedInvShipment?.eta || '—';
              const effCargo = data.cargoDescription || linkedInvShipment?.cargoDescription || linkedInvHbl?.cargoDescription || '—';
              const effWeight = data.grossWeight || (linkedInvShipment?.grossWeight ? `${Number(linkedInvShipment.grossWeight).toLocaleString('en-IN')} KG` : '') || (linkedInvHbl?.grossWeightKg ? `${Number(linkedInvHbl.grossWeightKg).toLocaleString('en-IN')} KG` : '—');
              const effRef = data.referenceNo || linkedInvShipment?.referenceNo || linkedInvShipment?.id || '—';

              const effShipToName = data.shipToPartyName || linkedInvShipment?.consigneeName || linkedInvHbl?.consigneeText?.split('\n')[0] || '—';
              const effShipToAddress = data.shipToAddress || linkedConsigneeParty?.address || linkedInvHbl?.consigneeText || '—';
              const effShipToVat = data.shipToVatId || linkedConsigneeParty?.vatTaxId || linkedConsigneeParty?.gstin || '—';
              const effShipToCountry = data.shipToCountry || linkedConsigneeParty?.country || '—';

              const items: any[] = Array.isArray(data.lineItems) ? data.lineItems : [];
              const fxRate = Number(data.exchangeRate || DEFAULT_SYSTEM_ROE);
              const invDateLabel = data.invoiceDate ? formatDateStandard(data.invoiceDate) : '—';
              const dueDateLabel = data.dueDate ? formatDateStandard(data.dueDate) : '—';
              const fxRefDateLabel = data.exchangeRateRefDate ? formatDateStandard(data.exchangeRateRefDate) : invDateLabel;

              const computedUsdSub = items
                .filter((it) => (it.currency || 'INR').toUpperCase() === 'USD')
                .reduce((acc, it) => acc + Number(it.amount ?? (Number(it.quantity || 0) * Number(it.rate || 0))), 0);
              const computedInrSub = items
                .filter((it) => (it.currency || 'INR').toUpperCase() !== 'USD')
                .reduce((acc, it) => acc + Number(it.amount ?? (Number(it.quantity || 0) * Number(it.rate || 0))), 0);

              // TS3: Taxable Value MUST strictly equal sum of rendered charge lines (no unexplained residual amounts)
              const usdSubtotal = Math.round(computedUsdSub * 100) / 100;
              const usdInInrSubtotal = Math.round(computedUsdSub * fxRate * 100) / 100;
              const inrSubtotal = Math.round(computedInrSub * 100) / 100;

              const taxableTotal = Math.round((usdInInrSubtotal + inrSubtotal) * 100) / 100;
              const cgstVal = Number(data.cgstAmount ?? data.cgstTotal ?? 0);
              const sgstVal = Number(data.sgstAmount ?? data.sgstTotal ?? 0);
              const igstVal = Number(data.igstAmount ?? data.igstTotal ?? 0);
              const preRoundTotal = taxableTotal + cgstVal + sgstVal + igstVal;
              const grandTotalVal = Number(Math.round(preRoundTotal));
              const roundOffVal = Math.round((grandTotalVal - preRoundTotal) * 100) / 100;

              const hasUsd = usdSubtotal > 0;
              const hasInr = inrSubtotal > 0;
              const currencyBadge = data.currencyMode || (hasUsd && hasInr ? 'USD / INR' : hasUsd ? 'USD' : 'INR');
              const copyTitle = (data.copyLabel || 'ORIGINAL FOR RECIPIENT').toUpperCase();
              const isInvoiceDraft = data.status === 'Draft';

              const primaryBank = getPrimaryBankAccount(firmDetails);
              const bankAcName = primaryBank?.accountName || firmDetails?.legalName || firmDetails?.tradeName || '—';
              const bankAcNo = primaryBank?.accountNumber || '— (Configure in Tenant Settings)';
              const bankNameLabel = primaryBank ? `${primaryBank.bankName}${primaryBank.branch ? `, ${primaryBank.branch}` : ''}` : '—';
              const bankIfsc = primaryBank?.ifsc || '—';
              const bankSwift = primaryBank?.swift || '—';
              const rawBankUpi = (primaryBank?.upiId || '').trim();
              const bankUpi = rawBankUpi && !/^(mapsfreight@hdfcbank|mapsfreight@icici)$/i.test(rawBankUpi) ? rawBankUpi : '—';

              const hasValidIrn = Boolean(data.irnNumber && !String(data.irnNumber).startsWith('a7f3c21e'));

              const rawWords = numberToWordsINR(Math.round(grandTotalVal));
              const amountInWords = rawWords.startsWith('Indian ')
                ? rawWords
                : rawWords.replace(/^Rupees\s+/i, 'Indian Rupees ');

              const termsList = String(
                data.termsConditions ||
                [
                  '1. Payment due within 14 days. Late payment attracts interest @ 18% p.a.',
                  `2. All disputes subject to ${firmDetails?.city || 'Gandhidham'} jurisdiction only.`,
                  '3. Freight in USD settled at RBI reference rate on invoice date.',
                  '4. Cargo released only upon full payment and valid BL.',
                  ...(hasValidIrn ? ['5. E-invoice IRN & QR generated as per CBIC notification.'] : []),
                ].join('\n')
              )
                .split('\n')
                .map((l) => l.trim())
                .filter(Boolean);

              const shortBrandName = (firmDetails?.tradeName || firmDetails?.legalName || '—').trim();
              const placeOfSupplyText = data.placeOfSupply
                ? data.placeOfSupply
                : (data.billToStateCode && data.billToState ? `${data.billToStateCode} — ${data.billToState}` : (data.billToState || '24 — Gujarat'));
              const stateCodeText = data.billToStateCode
                ? (data.billToState ? `${data.billToStateCode} — ${data.billToState}` : data.billToStateCode)
                : (data.billToState || '—');
              const derivedPan = data.billToPan || (data.billToGstin && data.billToGstin.length >= 12 ? data.billToGstin.slice(2, 12) : '—');
              const fmt2 = (val: number) => Number(val || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
              const fmtUsd2 = (val: number) => Number(val || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

              return (
                <div
                  id="tax-invoice-doc"
                  className="bg-white text-[#111111] mx-auto select-text"
                  style={{ width: '760px', padding: '10px 14px', fontFamily: 'Inter, system-ui, -apple-system, sans-serif' }}
                >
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
                        ) : (
                          <div className="w-9 h-9 rounded-[6px] bg-[#D96B0C] flex items-center justify-center shrink-0">
                            <svg viewBox="0 0 24 24" className="w-5 h-5 text-white" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                              <line x1="8" y1="4" x2="8" y2="20" />
                              <line x1="16" y1="4" x2="16" y2="20" />
                              <line x1="4" y1="8" x2="20" y2="8" />
                              <line x1="4" y1="16" x2="20" y2="16" />
                            </svg>
                          </div>
                        )}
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
                        {firmDetails?.legalName || 'Firm Legal Name Not Configured'} · {firmDetails?.registeredAddress || 'Registered Address Not Configured'}
                      </p>

                      <div className="mt-1.5 text-[9px] text-[#3F3F46] space-y-0.5">
                        <div className="flex items-center gap-4">
                          <span><span className="text-[#71717A]">GSTIN:</span> <strong className="font-mono text-[#111111]">{firmDetails?.gstin || '— (Not Set)'}</strong></span>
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
                        Tax Invoice
                      </h2>
                      <p className="text-[9px] font-bold tracking-[0.24em] text-[#C2640A] uppercase mt-1.5">
                        {copyTitle}
                      </p>

                      <div className="mt-3.5 text-[9.5px] space-y-1">
                        <div className="flex justify-between gap-5">
                          <span className="text-[8.5px] tracking-[0.14em] text-[#71717A] uppercase">INVOICE NO</span>
                          <span className="font-mono font-bold text-[#C2640A]">{data.invoiceNumber}</span>
                        </div>
                        <div className="flex justify-between gap-5">
                          <span className="text-[8.5px] tracking-[0.14em] text-[#71717A] uppercase">INVOICE DATE</span>
                          <span className="font-mono font-semibold text-[#111111]">{invDateLabel}</span>
                        </div>
                        <div className="flex justify-between gap-5">
                          <span className="text-[8.5px] tracking-[0.14em] text-[#71717A] uppercase">DUE DATE</span>
                          <span className="font-mono font-semibold text-[#111111]">{dueDateLabel}</span>
                        </div>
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
                        {data.billToAttn && (
                          <p className="text-[9px] text-[#71717A] mt-0.5">Attn: {data.billToAttn}</p>
                        )}
                      </div>
                      <div className="mt-2.5 pt-2 border-t border-[#EBE6DE] grid grid-cols-[78px_1fr] gap-y-0.5 text-[9px]">
                        <span className="text-[#71717A] tracking-[0.12em] uppercase">GSTIN</span>
                        <span className="font-mono font-bold text-[#111111]">{data.billToGstin || '—'}</span>
                        <span className="text-[#71717A] tracking-[0.12em] uppercase">STATE CODE</span>
                        <span className="font-semibold text-[#111111]">{stateCodeText}</span>
                        <span className="text-[#71717A] tracking-[0.12em] uppercase">PAN</span>
                        <span className="font-mono font-bold text-[#111111]">{derivedPan}</span>
                      </div>
                    </div>

                    <div className="bg-[#FAF8F5] border border-[#EBE6DE] rounded-[6px] px-4 py-3 flex flex-col justify-between">
                      <div>
                        <p className="text-[8.5px] font-bold tracking-[0.16em] text-[#C2640A] uppercase mb-1.5">SHIP TO · CONSIGNEE</p>
                        <h3 className="text-[13px] font-bold text-[#111111] leading-snug">{effShipToName}</h3>
                        <p className="text-[9.5px] text-[#52525B] whitespace-pre-line leading-[1.45] mt-1">
                          {effShipToAddress}
                        </p>
                        {data.shipToAttn && (
                          <p className="text-[9px] text-[#71717A] mt-0.5">Attn: {data.shipToAttn}</p>
                        )}
                      </div>
                      <div className="mt-2.5 pt-2 border-t border-[#EBE6DE] grid grid-cols-[78px_1fr] gap-y-0.5 text-[9px]">
                        <span className="text-[#71717A] tracking-[0.12em] uppercase">VAT ID</span>
                        <span className="font-mono font-bold text-[#111111]">{effShipToVat}</span>
                        <span className="text-[#71717A] tracking-[0.12em] uppercase">COUNTRY</span>
                        <span className="font-semibold text-[#111111]">{effShipToCountry}</span>
                        <span className="text-[#71717A] tracking-[0.12em] uppercase">EORI</span>
                        <span className="font-mono font-bold text-[#111111]">{data.shipToEori || '—'}</span>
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
                      <div>
                        <p className="text-[7.5px] tracking-[0.14em] text-[#71717A] uppercase">ETD POL</p>
                        <p className="font-semibold text-[#111111] mt-0.5">{effEtd}</p>
                      </div>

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
                      <div>
                        <p className="text-[7.5px] tracking-[0.14em] text-[#71717A] uppercase">WEIGHT (VGM)</p>
                        <p className="font-mono font-semibold text-[#111111] mt-0.5">{effWeight}</p>
                      </div>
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
                                <span className="font-semibold">{item.description}</span>
                                {item.subDescription && (
                                  <span className="italic text-[#71717A] font-normal"> · {item.subDescription}</span>
                                )}
                              </td>
                              <td className="py-2.5 px-2 text-center font-mono text-[#52525B]">
                                {item.hsnSacCode || '996521'}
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
                      {(hasUsd || data.exchangeRate) && (
                        <div>
                          <p className="text-[8px] font-bold tracking-[0.16em] text-[#C2640A] uppercase mb-1">
                            EXCHANGE RATE
                          </p>
                          <p className="font-mono text-[10px] text-[#3F3F46]">
                            1 USD = ₹{fxRate.toFixed(2)} · RBI ref. {fxRefDateLabel}
                          </p>
                        </div>
                      )}
                      {data.isExportZeroRated && (
                        <p className="text-[8.5px] font-mono font-semibold text-[#92400E] bg-[#FEF3C7] px-2 py-1 rounded">
                          Export of Services under LUT (ARN: {data.lutArn || 'AD240326001928K'}) · 0% IGST
                        </p>
                      )}
                    </div>

                    <div>
                      <div className="px-2 space-y-1.5 text-[9.5px] mb-2.5">
                        {hasUsd && (
                          <div className="flex justify-between items-center text-[#52525B]">
                            <span>USD charges · $ {fmtUsd2(usdSubtotal)} @ ₹{fxRate.toFixed(2)}</span>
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
                        {data.isExportZeroRated ? (
                          <div className="flex justify-between items-center text-[#52525B]">
                            <span>IGST (Zero-Rated under LUT {data.lutArn || firmDetails?.lutNumber || ''})</span>
                            <span className="font-mono text-[#111111]">₹ 0.00 (0%)</span>
                          </div>
                        ) : igstVal > 0 ? (
                          <div className="flex justify-between items-center text-[#52525B]">
                            <span>IGST</span>
                            <span className="font-mono text-[#111111]">₹ {fmt2(igstVal)}</span>
                          </div>
                        ) : (
                          <>
                            <div className="flex justify-between items-center text-[#52525B]">
                              <span>CGST</span>
                              <span className="font-mono text-[#111111]">₹ {fmt2(cgstVal)}</span>
                            </div>
                            <div className="flex justify-between items-center text-[#52525B]">
                              <span>SGST</span>
                              <span className="font-mono text-[#111111]">₹ {fmt2(sgstVal)}</span>
                            </div>
                          </>
                        )}
                        {Math.abs(roundOffVal) > 0.001 && (
                          <div className="flex justify-between items-center text-[#52525B]">
                            <span>Round-off</span>
                            <span className="font-mono text-[#111111]">
                              {roundOffVal >= 0 ? '+ ₹ ' : '- ₹ '}{Math.abs(roundOffVal).toFixed(2)}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="bg-[#111111] text-white rounded-[6px] px-4 py-2.5 flex justify-between items-center">
                        <span className="text-[11.5px] font-semibold tracking-tight">Total Amount Due</span>
                        <span className="font-mono text-[15px] font-bold text-[#F59E0B]">
                          ₹ {fmt2(grandTotalVal)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* ── BANK DETAILS & PAYMENT TERMS TWO-CARD ROW ── */}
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
                        <span className="text-[#71717A] tracking-[0.1em] uppercase">UPI</span>
                        <span className="font-mono font-semibold text-[#111111]">{bankUpi}</span>
                      </div>
                    </div>

                    <div className="bg-[#FAF8F5] border border-[#EBE6DE] rounded-[6px] px-4 py-3">
                      <p className="text-[8.5px] font-bold tracking-[0.16em] text-[#C2640A] uppercase mb-2">
                        PAYMENT TERMS &amp; CONDITIONS
                      </p>
                      <div className="space-y-1 text-[8.8px] text-[#52525B] leading-[1.38]">
                        {termsList.map((line, idx) => {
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

                  {/* ── FOOTER: E-INVOICE IRN / QR & AUTHORISED SIGNATORY ── */}
                  <div className="border-t border-[#E5E0D8] pt-3 flex justify-between items-end">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 border border-[#111111] p-0.5 rounded-[2px] bg-white shrink-0">
                        <QrCode className="w-full h-full text-[#111111]" />
                      </div>
                      <div className="text-[8.5px] leading-[1.45]">
                        {hasValidIrn ? (
                          <p className="text-[#3F3F46]">
                            <strong className="text-[#111111]">E-Invoice IRN:</strong>{' '}
                            <span className="font-mono text-[#71717A]">{data.irnNumber}</span>{' '}
                            {data.ackNumber && <span className="text-[#71717A]">· Ack {data.ackNumber}</span>}
                          </p>
                        ) : (
                          <p className="text-[#52525B]">
                            <strong className="text-[#111111]">Tax Invoice Status:</strong>{' '}
                            Standard Tax Invoice (IRP e-Invoice Not Generated / Manual Record)
                          </p>
                        )}
                        <p className="italic text-[#71717A]">
                          Thank you for your business.{firmDetails?.website ? ` · ${firmDetails.website}` : ''} · Invoice {data.invoiceNumber}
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
                    </div>
                  </div>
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
                    <h2 className="text-xl font-bold font-serif text-zinc-950 uppercase">FREIGHT QUOTATION</h2>
                    <p className="font-mono font-bold text-xs mt-1">{data.quoteNumber}</p>
                    {data.issueDate && <p className="text-zinc-600 text-[10px]">Issued: {data.issueDate}</p>}
                    <p className="text-zinc-700 font-semibold text-[10px]">Valid Until: {data.validUntil}</p>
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
                    <p className="text-zinc-700 mt-1">
                      <strong>Attn:</strong> {data.shipperContactName || 'Export Desk'}{data.shipperContactRole ? ` (${data.shipperContactRole})` : ''}
                    </p>
                    <p className="text-zinc-600">{data.customerEmail || '—'}{data.customerPhone ? ` • ${data.customerPhone}` : ''}</p>
                  </div>
                  <div>
                    <span className="text-[9px] font-bold text-zinc-500 uppercase">Consignee:</span>
                    <p className="font-bold text-zinc-900">{data.consigneeName || 'TO ORDER'}</p>
                    {data.consigneeAddress && <p className="text-zinc-600 text-[9.5px]">{data.consigneeAddress}</p>}
                    {data.consigneeVatEori && <p className="font-mono text-[9.5px] text-zinc-700">VAT / EORI: {data.consigneeVatEori}</p>}
                    <p className="text-zinc-600 mt-1"><strong>Notify Party:</strong> {data.notifyParty || 'Same as Consignee'}</p>
                  </div>
                  <div>
                    <span className="text-[9px] font-bold text-zinc-500 uppercase">Routing, Service &amp; Schedule:</span>
                    {data.placeOfReceipt && <p className="text-zinc-700"><strong>POR:</strong> {data.placeOfReceipt}</p>}
                    <p className="font-bold text-zinc-900">{data.polName} &rarr; {data.podName}</p>
                    {data.fpodName && data.fpodName !== data.podName && (
                      <p className="text-zinc-700"><strong>FPOD:</strong> {data.fpodName}</p>
                    )}
                    <p className="text-zinc-700 mt-0.5">
                      <strong>Terms:</strong> {data.incoterm || 'CIF'} &bull; {data.serviceType || 'FCL'} ({data.serviceScope || 'CY-to-CY'})
                    </p>
                    <p className="text-zinc-700">
                      <strong>Carrier:</strong> {data.carrierName}{data.vesselName ? ` · ${data.vesselName} ${data.voyageNo || ''}` : ''}
                    </p>
                    {(data.etd || data.eta) && (
                      <p className="font-mono text-[9.5px] text-zinc-600">
                        ETD {data.etd || '—'} &rarr; ETA {data.eta || '—'} ({data.transitDays || 21}d)
                      </p>
                    )}
                    <p className="text-emerald-800 font-semibold">Free Time at POD: {data.freeDaysPod ?? 14} Calendar Days</p>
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
                    Gross Wt: <strong>{(data.cargoWeightKg || 24000).toLocaleString()} KG</strong> &bull; Vol: <strong>{data.volumeCbm || 58} CBM</strong>
                    {data.packagesText ? ` · ${data.packagesText}` : ''}
                  </div>
                  {data.isHazardous && (
                    <div className="w-full pt-1 border-t border-rose-200 text-rose-800 font-semibold text-[10px]">
                      HAZMAT / IMDG CARGO: {data.unNumber || 'UN'} &bull; {data.dgClass || 'Class'} &bull; PG {data.packingGroup || 'II'} &bull; Flash Point: {data.flashPoint || 'N/A'} {data.properShippingName ? `· PSN: ${data.properShippingName}` : ''}
                    </div>
                  )}
                </div>

                {/* Section 6: Multi-Currency Charge Lines (No Internal Buy/Margin Rendered) */}
                {Array.isArray(data.chargeLines) && data.chargeLines.length > 0 ? (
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
                        {data.chargeLines.map((line: any, idx: number) => (
                          <tr key={line.id || idx} className="bg-white">
                            <td className="p-1.5 font-bold text-zinc-900">{line.code}</td>
                            <td className="p-1.5 font-sans text-zinc-800">{line.description}</td>
                            <td className="p-1.5 font-sans text-zinc-600">{line.basis}</td>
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
                      <div className="font-mono text-zinc-600">
                        FX Ref: USD=₹{data.fxRates?.USD || DEFAULT_FX_RATES.USD} &bull; EUR=₹{data.fxRates?.EUR || DEFAULT_FX_RATES.EUR} &bull; AED=₹{data.fxRates?.AED || DEFAULT_FX_RATES.AED}
                      </div>
                      <div className="font-bold text-zinc-950 font-mono text-sm">
                        Total Estimated Offer (INR Eqv.): <span className="text-amber-700">{formatINR(data.totalPriceINR)}</span>
                      </div>
                    </div>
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
                      <span className="font-mono text-base text-amber-700">{formatINR(data.totalPriceINR)}</span>
                    </div>
                  </div>
                )}

                {/* Section 7: Bank Remittance, UPI QR & Signatory */}
                {(() => {
                  const qPrimaryBank = getPrimaryBankAccount(firmDetails);
                  const qRawUpi = (qPrimaryBank?.upiId || '').trim();
                  const qUpi = qRawUpi && !/^(mapsfreight@hdfcbank|mapsfreight@icici)$/i.test(qRawUpi) ? qRawUpi : '—';
                  const isQuoteDraft = !data.stage || data.stage === 'Quote Drafted' || data.stage === 'RFQ Received';
                  return (
                    <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3 items-center p-3 rounded border border-zinc-300 bg-white text-[10px]">
                  <div className="sm:col-span-2 space-y-1 text-zinc-700">
                    <p className="font-bold text-zinc-900 uppercase text-[9.5px]">Remittance &amp; Advance Booking UPI</p>
                    <p><strong>Beneficiary:</strong> {qPrimaryBank?.accountName || firmDetails.legalName}</p>
                    <p><strong>Bank:</strong> {qPrimaryBank?.bankName || '—'} · A/C {qPrimaryBank?.accountNumber || '—'}</p>
                    <p><strong>IFSC / SWIFT / UPI:</strong> {qPrimaryBank?.ifsc || '—'} · {qPrimaryBank?.swift || '—'} · <span className="font-mono font-bold text-zinc-900">{qUpi}</span></p>
                  </div>
                  <div className="flex flex-col items-center justify-center border-l border-zinc-200 pl-3 text-center">
                    <QrCode className="w-12 h-12 text-zinc-900" />
                    <span className="text-[8.5px] font-mono font-bold text-zinc-600 mt-1">UPI: {qUpi}</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                  <div className="sm:col-span-2 text-[9.5px] text-zinc-600 space-y-1 whitespace-pre-line">
                    <p className="font-bold text-zinc-800">Terms &amp; Conditions ({data.paymentTerms || 'Credit 15 Days'}):</p>
                    <p>{data.termsConditions || 'Rate subject to carrier space & equipment availability at Port of Loading.'}</p>
                  </div>
                  <div className="border-t sm:border-t-0 sm:border-l border-zinc-300 pl-3 text-right text-[10px]">
                    {!isQuoteDraft && effectiveSignatureUrl && (
                      <img src={effectiveSignatureUrl} alt="Authorized Signatory" className="h-9 ml-auto mb-1 object-contain" crossOrigin="anonymous" />
                    )}
                    <p className="font-bold text-zinc-900">{isQuoteDraft ? 'DRAFT QUOTATION' : (data.signatoryName || firmDetails.legalName)}</p>
                    <p className="text-zinc-600 text-[9px]">{data.signatoryRole || 'Commercial Desk'} &bull; {data.issueDate || data.validUntil}</p>
                  </div>
                </div>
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
                {data.isDraft && (
                  <div className="pointer-events-none fixed inset-0 flex items-center justify-center opacity-15 z-20">
                    <span className="text-6xl font-black tracking-widest text-rose-700 border-8 border-rose-700 px-8 py-4 -rotate-12 uppercase">
                      DRAFT — NOT ISSUED
                    </span>
                  </div>
                )}
                <div className="border-b-2 border-zinc-900 pb-3 mb-3 text-center">
                  <h1 className="font-black text-base uppercase tracking-wider">{firmDetails.legalName}</h1>
                  <h2 className="text-lg font-serif font-black uppercase text-zinc-900">
                    CONSOLIDATED CARGO MANIFEST ({data.isDraft ? 'DRAFT' : 'ORIGINAL'})
                  </h2>
                  <p className="text-[10px] text-zinc-600 font-mono">
                    Port of Loading: {data.portOfLoading || 'Mundra (INMUN)'} | Port of Discharge: {data.portOfDischarge || 'Hamburg (DEHAM)'}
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
                                  {h.leoDate ? `LEO: ${h.leoDate}` : ''}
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
            {type === 'STATEMENT' && (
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
                  <strong>Agent:</strong> {data.agentName || 'Hamburg Shipping Services GmbH'}<br />
                  <span className="text-zinc-600">Ledger Currency: {data.currency || 'EUR'} | Net Balance: {data.balance || 'EUR 4,280 (Credit)'}</span>
                </div>
                <table className="w-full border border-zinc-300 text-[10px] text-left">
                  <thead className="bg-zinc-200 font-bold border-b border-zinc-300">
                    <tr>
                      <th className="p-1.5">Date</th>
                      <th className="p-1.5">Description</th>
                      <th className="p-1.5">HBL / Ref</th>
                      <th className="p-1.5 text-right">Debit ({data.currency})</th>
                      <th className="p-1.5 text-right">Credit ({data.currency})</th>
                      <th className="p-1.5 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 font-mono">
                    <tr>
                      <td className="p-1.5 font-sans">{formatDateStandard(addDays(getSystemDate(), -2)).replace(/-/g, ' ')}</td>
                      <td className="p-1.5 font-sans">Destination THC & DO Fee</td>
                      <td className="p-1.5">HBL-240342-01</td>
                      <td className="p-1.5 text-right font-bold text-rose-700">140.00</td>
                      <td className="p-1.5 text-right">-</td>
                      <td className="p-1.5 text-center font-sans text-emerald-700 font-bold">Matched</td>
                    </tr>
                    <tr>
                      <td className="p-1.5 font-sans">{formatDateStandard(addDays(getSystemDate(), -6)).replace(/-/g, ' ')}</td>
                      <td className="p-1.5 font-sans">Profit Share Split Mundra-Hamburg</td>
                      <td className="p-1.5">HBL-240310-01</td>
                      <td className="p-1.5 text-right">-</td>
                      <td className="p-1.5 text-right font-bold text-emerald-700">350.00</td>
                      <td className="p-1.5 text-center font-sans text-emerald-700 font-bold">Matched</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}

            {/* ══════════════════════════════════════════════════════════════════════════
               7. IMO DANGEROUS GOODS DECLARATION (DGD)
               ══════════════════════════════════════════════════════════════════════════ */}
            {type === 'DGD' && (() => {
              const linkedHbl = hbls.find(
                h =>
                  (data.hblNumber && h.hblNumber.toUpperCase() === String(data.hblNumber).toUpperCase()) ||
                  (data.shipmentId && h.shipmentId === data.shipmentId)
              );
              const linkedShip = shipments.find(
                s =>
                  s.id === (data.shipmentId || linkedHbl?.shipmentId) ||
                  (data.hblNumber && s.hblNo === data.hblNumber)
              );
              const linkedMbl = mbls.find(
                m => m.mblNumber === (linkedHbl?.mblNumber || linkedShip?.mblNo)
              );
              const shipperParty = parties.find(
                p =>
                  p.id === linkedShip?.shipperId ||
                  p.name.toUpperCase() === (data.shipperName || linkedHbl?.shipperName || linkedShip?.shipperName || '').toUpperCase()
              );
              const consigneeParty = parties.find(
                p =>
                  p.id === linkedShip?.consigneeId ||
                  p.name.toUpperCase() === (data.consigneeName || linkedShip?.consigneeName || '').toUpperCase()
              );

              const dgdShipperName = data.shipperName || linkedHbl?.shipperName || linkedShip?.shipperName || shipperParty?.name || '';
              const dgdShipperAddr = data.shipperAddress || linkedHbl?.shipperAddress || linkedShip?.shipperAddress || shipperParty?.address || '';
              const dgdConsigneeName = data.consigneeName || linkedShip?.consigneeName || linkedHbl?.consigneeText?.split('\n')[0] || consigneeParty?.name || '';
              const dgdConsigneeAddr = data.consigneeAddress || linkedShip?.consigneeAddress || linkedHbl?.consigneeText || consigneeParty?.address || '';
              const dgdCarrier =
                linkedMbl?.carrierName ||
                data.carrierName ||
                linkedShip?.carrierName ||
                linkedHbl?.carrierName ||
                '';
              const dgdPol =
                data.pol ||
                (linkedHbl ? getPortDisplayName(linkedHbl.portOfLoading, linkedHbl.polCode) : linkedShip ? getPortDisplayName(linkedShip.polName, linkedShip.polCode) : '');
              const dgdPod =
                data.pod ||
                (linkedHbl ? getPortDisplayName(linkedHbl.portOfDischarge, linkedHbl.podCode) : linkedShip ? getPortDisplayName(linkedShip.podName, linkedShip.podCode) : '');
              const mblVslParts = (linkedMbl?.vesselVoyage || '').split('/').map(s => s.trim());
              const dgdVessel = data.vesselName || linkedHbl?.oceanVessel || linkedShip?.vesselName || mblVslParts[0] || '';
              const dgdVoyage = data.voyageNumber || linkedHbl?.voyageNo || linkedShip?.voyageNumber || mblVslParts[1] || '';
              const dgdCntrs = [...(linkedHbl?.containers || []), ...(linkedShip?.containers || [])];
              const matchedCntr = (data.containerNumber
                ? dgdCntrs.find(c => c.containerNumber.toUpperCase() === String(data.containerNumber).toUpperCase())
                : undefined) || dgdCntrs[0];
              const dgdCntrNo = data.containerNumber || matchedCntr?.containerNumber || '';
              const dgdCntrType = data.containerType || (matchedCntr as any)?.containerType || (matchedCntr as any)?.equipmentType || (matchedCntr as any)?.size || '';
              const dgdSealNo = data.sealNumber || (matchedCntr as any)?.sealNumber || '';
              const dgdFlashPoint = resolveDgFlashPoint(data.unNumber, data.flashPoint, data.imdgClass);
              const dgdHandling = resolveDgHandlingNote(data.unNumber, data.imdgClass, data.marinePollutant);
              const dgdAmendment = firmDetails?.imdgAmendment || '42-24';
              const missingDgdFields = validateDgdRequiredFields({
                shipperName: dgdShipperName,
                consigneeName: dgdConsigneeName,
                pol: dgdPol,
                pod: dgdPod,
                vesselName: dgdVessel,
                voyageNumber: dgdVoyage,
                containerNumber: dgdCntrNo,
                sealNumber: dgdSealNo,
                carrierName: dgdCarrier,
              });

              if (missingDgdFields.length > 0) {
                return (
                  <div className="p-6 bg-rose-50 border-2 border-rose-700 rounded-xl text-rose-950 space-y-2">
                    <div className="font-bold text-sm uppercase tracking-wider">DGD Generation Blocked — Missing Linked Shipment Fields</div>
                    <p className="text-xs">
                      Link this DG declaration to an active Job / HBL / MBL with complete booking details before printing or downloading:
                    </p>
                    <ul className="list-disc pl-5 text-xs font-mono font-bold">
                      {missingDgdFields.map(f => <li key={f}>{f}</li>)}
                    </ul>
                  </div>
                );
              }

              return (
              <div className="font-sans text-xs bg-white text-zinc-950">
                <div className="border-2 border-zinc-900 grid grid-cols-12 bg-white">
                  <div className="col-span-8 p-3 border-r-2 border-zinc-900">
                    <span className="text-[8.5px] font-bold text-zinc-500 uppercase tracking-wider block mb-0.5">1. Shipper / Consignor (Full Name, Address, Contact):</span>
                    <p className="font-bold text-zinc-950 text-xs">{dgdShipperName}</p>
                    <p className="text-[10px] text-zinc-700 whitespace-pre-line leading-tight">{dgdShipperAddr}</p>
                    <p className="text-[9px] font-mono text-zinc-600 mt-1">Emergency 24h: {data.emergencyContact || '—'}</p>
                  </div>
                  <div className="col-span-4 p-3 flex flex-col justify-between bg-rose-50/60">
                    <div>
                      <span className="text-[8px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-rose-700 text-white tracking-widest inline-block mb-1">
                        SOLAS / IMDG CODE
                      </span>
                      <h2 className="text-base font-black text-rose-950 font-serif leading-tight">
                        MULTIMODAL DANGEROUS GOODS DECLARATION
                      </h2>
                      <p className="text-[8.5px] text-zinc-600 font-mono mt-1">Ref No: <strong>{data.id || 'DGD-REF-PENDING'}</strong></p>
                    </div>
                    <div className="text-[9px] text-zinc-600 pt-1 border-t border-rose-200">
                      <span>IMDG Amendment: <strong>{dgdAmendment}</strong></span>
                    </div>
                  </div>
                </div>

                <div className="border-x-2 border-b-2 border-zinc-900 grid grid-cols-12 text-[10px]">
                  <div className="col-span-8 p-3 border-r-2 border-zinc-900">
                    <span className="text-[8.5px] font-bold text-zinc-500 uppercase tracking-wider block mb-0.5">2. Consignee / Importer:</span>
                    <p className="font-bold text-zinc-950 text-xs">{dgdConsigneeName}</p>
                    <p className="text-[10px] text-zinc-700 whitespace-pre-line">{dgdConsigneeAddr}</p>
                  </div>
                  <div className="col-span-4 p-3 bg-zinc-50">
                    <span className="text-[8.5px] font-bold text-zinc-500 uppercase tracking-wider block mb-0.5">3. Carrier / Shipping Line:</span>
                    <p className="font-bold text-zinc-950 text-xs uppercase">{dgdCarrier}</p>
                    <p className="text-[9px] text-zinc-600 leading-tight mt-0.5">Booking Agent / NVOCC: {firmDetails.legalName}</p>
                  </div>
                </div>

                <div className="border-x-2 border-b-2 border-zinc-900 grid grid-cols-4 text-[10px] bg-zinc-50">
                  <div className="p-2 border-r-2 border-zinc-900">
                    <span className="text-[8px] font-bold text-zinc-500 uppercase block">Port of Loading:</span>
                    <p className="font-bold text-zinc-950 text-xs">{dgdPol}</p>
                  </div>
                  <div className="p-2 border-r-2 border-zinc-900">
                    <span className="text-[8px] font-bold text-zinc-500 uppercase block">Port of Discharge:</span>
                    <p className="font-bold text-zinc-950 text-xs">{dgdPod}</p>
                  </div>
                  <div className="p-2 border-r-2 border-zinc-900">
                    <span className="text-[8px] font-bold text-zinc-500 uppercase block">Ocean Vessel & Voyage:</span>
                    <p className="font-bold text-zinc-950 text-xs font-mono">{dgdVessel} / {dgdVoyage}</p>
                  </div>
                  <div className="p-2">
                    <span className="text-[8px] font-bold text-zinc-500 uppercase block">Linked HBL No:</span>
                    <p className="font-mono font-bold text-amber-700 text-xs">{data.hblNumber || '—'}</p>
                  </div>
                </div>

                <div className="border-x-2 border-b-2 border-zinc-900 p-2.5 bg-rose-50/40">
                  <span className="text-[8.5px] font-extrabold text-rose-950 uppercase tracking-wider block mb-1">
                    DANGEROUS GOODS DESCRIPTION & CLASSIFICATION (IMDG CODE CHAPTER 5.4):
                  </span>
                  <div className="border border-rose-300 rounded overflow-hidden bg-white">
                    <table className="w-full text-[10px] text-left">
                      <thead className="bg-rose-100/70 text-rose-950 font-bold border-b border-rose-300">
                        <tr>
                          <th className="p-2">UN Number</th>
                          <th className="p-2">Proper Shipping Name</th>
                          <th className="p-2">Class / Div</th>
                          <th className="p-2">Packing Group</th>
                          <th className="p-2">Flash Point</th>
                          <th className="p-2">Marine Pollutant</th>
                          <th className="p-2">EmS Code</th>
                          <th className="p-2 text-right">Net Qty</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-rose-200 font-mono">
                        <tr>
                          <td className="p-2 font-bold text-rose-800">{data.unNumber || '—'}</td>
                          <td className="p-2 font-sans font-bold text-zinc-950">{data.properShippingName || '—'}</td>
                          <td className="p-2 font-bold">{data.imdgClass || '—'}</td>
                          <td className="p-2 font-bold text-amber-800">PG {data.packingGroup || 'III'}</td>
                          <td className="p-2">{dgdFlashPoint}</td>
                          <td className="p-2">{data.marinePollutant ? 'YES (P)' : 'NO'}</td>
                          <td className="p-2 text-sky-800 font-bold">{data.emsNumber || '—'}</td>
                          <td className="p-2 text-right font-bold text-zinc-950">{Number(data.netQuantityKg || 0).toLocaleString()} KG</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="border-x-2 border-b-2 border-zinc-900 grid grid-cols-12 p-3 text-[10px]">
                  <div className="col-span-6 pr-3 border-r-2 border-zinc-900">
                    <span className="text-[8.5px] font-bold text-zinc-500 uppercase block mb-1">Package Particulars & Container:</span>
                    <p className="font-bold text-zinc-950 text-[11px]">{data.packageType || '—'}</p>
                    <p className="font-mono text-zinc-700 mt-1">Container: <strong>{dgdCntrNo}</strong> ({dgdCntrType}) &bull; Seal: <strong>{dgdSealNo}</strong></p>
                    <p className="text-[9px] text-zinc-600 mt-1">Gross Mass: {(Number(data.grossWeightKg || 0)).toLocaleString()} KG</p>
                  </div>
                  <div className="col-span-6 pl-3">
                    <span className="text-[8.5px] font-bold text-zinc-500 uppercase block mb-1">24-Hour Emergency Contact Phone:</span>
                    <p className="font-mono font-bold text-rose-900 text-xs bg-rose-50 p-1.5 rounded border border-rose-200">
                      {data.emergencyContact || '—'}
                    </p>
                    <p className="text-[8.5px] text-zinc-600 mt-1">Special Handling: {dgdHandling} Segregation Group: {data.segregationGroup || 'None'}.</p>
                  </div>
                </div>

                <div className="border-x-2 border-b-2 border-zinc-900 grid grid-cols-2 text-[9.5px]">
                  <div className="p-3 border-r-2 border-zinc-900 flex flex-col justify-between">
                    <div>
                      <span className="font-bold text-zinc-900 uppercase block mb-1">Shipper's Declaration:</span>
                      <p className="text-[8.5px] leading-tight text-zinc-600 italic">
                        I hereby declare that the contents of this consignment are fully and accurately described above by the Proper Shipping Name, and are classified, packaged, marked and labelled/placarded, and are in all respects in proper condition for transport according to the applicable international and national government regulations.
                      </p>
                    </div>
                    <div className="pt-4 border-t border-zinc-300 mt-4 flex justify-between items-end">
                      <div>
                        <span className="text-zinc-500 block text-[8px]">Authorized Shipper Signature &amp; Stamp:</span>
                        <div className="h-6 border-b border-zinc-500 w-44 mt-1"></div>
                        <span className="text-[8px] text-zinc-600 block mt-0.5">Name / Designation: ________________________</span>
                      </div>
                      <span className="font-mono text-[9px] text-zinc-500">Date: ____/____/______</span>
                    </div>
                  </div>

                  <div className="p-3 flex flex-col justify-between bg-zinc-50">
                    <div>
                      <span className="font-bold text-zinc-900 uppercase block mb-1">Container Packing Certificate:</span>
                      <p className="text-[8.5px] leading-tight text-zinc-600 italic">
                        The undersigned hereby certifies that the cargo has been loaded into a clean, sound container; properly segregated in accordance with Chapter 7.2 of the IMDG Code; properly braced and secured; and correctly placarded with Class placards on all 4 sides.
                      </p>
                    </div>
                    <div className="pt-4 border-t border-zinc-300 mt-4 flex justify-between items-end">
                      <div>
                        <span className="text-zinc-500 block text-[8px]">Packer / Marine Surveyor Signature:</span>
                        <div className="h-6 border-b border-zinc-500 w-44 mt-1"></div>
                        <span className="text-[8px] text-zinc-600 block mt-0.5">Name / Org: ________________________________</span>
                      </div>
                      <span className="font-mono text-[9px] text-zinc-500">Place &amp; Date: ______________</span>
                    </div>
                  </div>
                </div>
              </div>
              );
            })()}

            {/* ══════════════════════════════════════════════════════════════════════════
               8. CARGO ARRIVAL NOTICE & FREIGHT ADVICE
               ══════════════════════════════════════════════════════════════════════════ */}
            {type === 'ARRIVAL_NOTICE' && (() => {
              const consigneeName = (data.consigneeName || data.consignee || '').trim();
              const consigneeAddress = (data.consigneeAddress || '').trim();
              const notifyRaw = (data.notifyPartyName || data.notifyParty || '').trim();
              const isNotifySameAsConsignee =
                !notifyRaw ||
                notifyRaw.toUpperCase() === 'SAME AS CONSIGNEE' ||
                (consigneeName && notifyRaw.toUpperCase() === consigneeName.toUpperCase());
              const notifyDisplay = isNotifySameAsConsignee ? 'SAME AS CONSIGNEE' : notifyRaw;

              const vesselVoy = data.vesselName && data.voyageNo
                ? `${data.vesselName} / ${data.voyageNo}`
                : (data.vesselVoyage || '—');
              const linkedIgmRecord = findIgmForNotice(igmRecords, { hblNumber: data.hblNumber, vesselName: data.vesselName, voyageNo: data.voyageNo });
              const liveIgmNumber = linkedIgmRecord?.lineIgmNumber || data.lineIgmNumber || '—';
              const liveIgmDate = linkedIgmRecord?.lineIgmDate || data.lineIgmDate || '—';

              const formatPdfContainerSize = (raw: string): string => {
                const s = (raw || '20GP').trim().toUpperCase();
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
                    sizeType: data.sizeType || '40HC',
                    sealNumber: data.sealNumber || '—',
                    packagesText: data.packageCount || '',
                    grossWeightKg: Number(data.grossWeightKg || 0),
                  }]
                : [];

              const totalGrossWeightKg = containers.reduce((sum: number, c: any) => sum + Number(c.grossWeightKg || 0), 0);
              const sizeSummary = formatContainerSummaryBySize(containers.map((c: any) => ({ sizeType: c.sizeType || '20GP' })));

              const totalPackagesSummary = (() => {
                if (containers.length === 1) {
                  return (containers[0].packagesText || '').toUpperCase();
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
                  return `${totalCount}${commonUnit ? ` ${commonUnit}` : ' PACKAGES'}`;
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

              const topLeftLogo = effectiveLogoUrl || effectiveSealUrl || null;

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
                          <svg className="w-16 h-9" viewBox="0 0 120 65" fill="none" xmlns="http://www.w3.org/2000/svg">
                            <path d="M10 48 C28 48, 52 38, 76 20 C56 30, 38 35, 18 37 Z" fill="#E8611E" />
                            <path d="M16 39 C40 39, 68 26, 94 8 C74 18, 54 25, 30 29 Z" fill="#F07C1C" />
                            <path d="M24 30 C52 28, 84 16, 114 3 C90 13, 68 18, 44 21 Z" fill="#F7941D" />
                          </svg>
                          <span className="text-[11px] font-black tracking-wider uppercase text-black leading-none mt-1">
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
                        {firmDetails.registeredAddress}
                      </div>
                      <div className="text-[9px] uppercase text-black mt-0.5 leading-[1.4]">
                        <span>GST NO:{firmDetails.gstin}</span>
                        <span className="ml-6">PAN: {firmDetails.pan}</span>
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
                                <td className="w-[54%] py-[2px] align-top font-bold uppercase break-words">{data.hblNumber || 'LOTKACSND2601005'}</td>
                              </tr>
                              <tr>
                                <td className="w-[46%] py-[2px] pr-2 align-top uppercase">BILL OF LADING DATE:</td>
                                <td className="w-[54%] py-[2px] align-top font-bold uppercase break-words">{data.blDate || data.noticeDate || '06-10-2026'}</td>
                              </tr>
                              <tr>
                                <td className="w-[46%] py-[2px] pr-2 align-top uppercase">PORT OF LOADING:</td>
                                <td className="w-[54%] py-[2px] align-top font-bold uppercase break-words">{data.polName || 'JEDDAH'}</td>
                              </tr>
                              <tr>
                                <td className="w-[46%] py-[2px] pr-2 align-top uppercase">PORT OF DISCHARGE:</td>
                                <td className="w-[54%] py-[2px] align-top font-bold uppercase break-words">{data.podName || 'MUNDRA, INDIA'}</td>
                              </tr>
                              <tr>
                                <td className="w-[46%] py-[2px] pr-2 align-top uppercase">PLACE OF DELIVERY:</td>
                                <td className="w-[54%] py-[2px] align-top font-bold uppercase break-words">{data.placeOfDelivery || data.podName || 'ICD SANAND, INDIA'}</td>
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
                                <td className="w-[54%] py-[2px] align-top font-bold uppercase break-words">{data.eta || '16-10-2026'}</td>
                              </tr>
                            </tbody>
                          </table>
                        </td>

                        <td className="w-1/2 px-3 py-2 align-top">
                          <table className="w-full table-fixed border-separate border-spacing-0">
                            <tbody>
                              <tr>
                                <td className="w-[40%] py-[2px] pr-2 align-top uppercase">SHIPPER:</td>
                                <td className="w-[60%] py-[2px] align-top font-bold uppercase break-words">{data.shipperName || 'RKG INTERNATIONAL FZC'}</td>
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
                                  <div>{data.goodsDescription || 'ALUMINIUM SCRAP TAINT TABOR AS PER ISRI'}</div>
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
                        <tr>
                          <td className="border-r border-b border-black h-4 py-1 px-2">&nbsp;</td>
                          <td className="border-r border-b border-black h-4 py-1 px-2">&nbsp;</td>
                          <td className="border-r border-b border-black h-4 py-1 px-2">&nbsp;</td>
                          <td className="border-r border-b border-black h-4 py-1 px-2">&nbsp;</td>
                          <td className="border-r border-b border-black h-4 py-1 px-2">&nbsp;</td>
                        </tr>
                        {containers.map((c: any, idx: number) => (
                          <tr key={idx} className="uppercase text-black">
                            <td className="border-r border-b border-black py-1.5 px-2.5 align-middle">{c.containerNumber}</td>
                            <td className="border-r border-b border-black py-1.5 px-2.5 align-middle">{formatPdfContainerSize(c.sizeType)}</td>
                            <td className="border-r border-b border-black py-1.5 px-2.5 align-middle">{c.sealNumber || ''}</td>
                            <td className="border-r border-b border-black py-1.5 px-2.5 align-middle">{c.packagesText}</td>
                            <td className="border-r border-b border-black py-1.5 px-2.5 align-middle">{Number(c.grossWeightKg || 0).toFixed(3)}</td>
                          </tr>
                        ))}
                        <tr className="font-bold uppercase text-black">
                          <td className="border-r border-b border-black py-1.5 px-2.5 align-middle">TOTAL</td>
                          <td className="border-r border-b border-black py-1.5 px-2.5 align-middle">{sizeSummary}</td>
                          <td className="border-r border-b border-black py-1.5 px-2.5 align-middle">&nbsp;</td>
                          <td className="border-r border-b border-black py-1.5 px-2.5 align-middle">{totalPackagesSummary}</td>
                          <td className="border-r border-b border-black py-1.5 px-2.5 align-middle">{totalGrossWeightKg.toFixed(3)}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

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
                      <div className="mt-2.5">For , {firmDetails.legalName}</div>
                      <div className="my-2 flex items-center">
                        {companySeal && data.status !== 'DRAFT' ? (
                          <img
                            src={companySeal}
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
            })()}

            {/* ══════════════════════════════════════════════════════════════════════════
               9. SOLAS VERIFIED GROSS MASS (VGM) DECLARATION  — Round 11b format
               ══════════════════════════════════════════════════════════════════════════ */}
            {type === 'VGM' && (() => {
              const companyName = (firmDetails?.tradeName || firmDetails?.legalName || '').trim();
              const regLine = (firmDetails as any)?.letterheadTagline || 'NVOCC · SOLAS AUTHORISED SHIPPER';
              const vgmSerial = Number(data.vgmSerial ?? data.serial ?? numberingConfig?.vgmNextSeq ?? 1);
              const vgmNumber = data.vgmNumber || buildManifestNumber('VGM', numberingConfig?.hblPrefix, vgmSerial);
              const cntrNo = (data.containerNumber || data.containers?.[0]?.containerNumber || '').trim();
              const equipmentType = data.equipmentType || data.containers?.[0]?.equipmentType || "40'HC";
              const eqSpec = getEquipmentSpec(equipmentType as any);
              const tareKg = data.tareWeightKg ?? data.containers?.[0]?.tareWeight ?? eqSpec.tareKg;
              const cargoKg = Number(data.cargoWeightKg ?? data.containers?.[0]?.grossWeight ?? 0);
              const packingKg = Number(data.packingWeightKg || 0);
              const dunnageKg = Number(data.dunnageWeightKg || 0);
              const totalVgmKg = Number(data.vgmWeightKg || (cargoKg + packingKg + dunnageKg + tareKg));
              const maxGrossKg = Number(data.maxGrossKg || eqSpec.maxGrossKg);
              const maxPayloadKg = Number(eqSpec.maxPayloadKg);
              const exceedsMax = totalVgmKg > maxGrossKg;
              const kgToLb = (kg: number) => Math.round(kg * 2.20462);
              const isM2 = data.method === 'METHOD_2' || data.containers?.[0]?.vgmMethod === 'SM2' || data.containers?.[0]?.vgmMethod === 'Method 2';
              const sealNo = (data.sealNumber || data.containers?.[0]?.sealNumber || '').trim();
              const isoCode = (data.isoCode || eqSpec.isoCode || '').trim();
              const shipperName = (data.shipperName || '').trim();
              const shipperAddress = (data.shipperAddress || '').trim();
              const shipperIec = (data.shipperIec || '').trim();
              const shipperGstin = (data.shipperGstin || '').trim();
              const rawAuthPerson = (data.shipperAuthorizedPerson || data.signatoryName || '').trim();
              const isDemoName = /maps\s*nvocc|utsav\s*panchal/i.test(rawAuthPerson);
              const authPerson = rawAuthPerson && !isDemoName ? rawAuthPerson : 'Authorised Shipper Representative';
              const weighbridgeName = (data.weighbridgeName || '').trim();
              const weighbridgeSlipNo = (data.weighbridgeSlipNo || '').trim();
              const weighbridgeDate = data.weighbridgeDate || data.signedAt || formatDateStandard(getSystemDate());
              const vgmCutoff = (data.vgmCutoff || '').trim();
              const vesselName = (data.vesselName || '').trim();
              const voyageNumber = (data.voyageNumber || '').trim();
              const imo = (data.imoNumber || '').trim();
              const bookingRef = (data.bookingRef || data.shipmentId || '').trim();
              const hblNumber = (data.hblNumber || data.hblNo || '').trim();
              const formatsApproved = Boolean((firmDetails as any)?.manifestFormatsApproved);
              const isAcknowledged = data.status === 'Acknowledged' && Boolean(data.lineAckRef);
              const showDraft = !formatsApproved || !isAcknowledged;

              return (
              <div className="relative font-sans text-[9.5px] bg-white text-zinc-950">
                {/* Diagonal draft watermark until Manifest formats approved + VERMAS acknowledged */}
                {showDraft && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-[0.12] z-10">
                    <span className="text-5xl font-black tracking-widest text-rose-700 border-8 border-rose-700 px-6 py-3 -rotate-[28deg] uppercase text-center">
                      DRAFT — CHECK BEFORE FILING
                    </span>
                  </div>
                )}

                {/* Top navy band */}
                <div className="relative z-20 bg-[#0A1628] text-[#F4EFE6] px-4 py-3 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    {effectiveLogoUrl ? (
                      <img src={effectiveLogoUrl} alt="Company logo" className="max-h-10 max-w-[70px] object-contain bg-white/10 rounded p-0.5" crossOrigin="anonymous" />
                    ) : null}
                    <div className="min-w-0">
                      <div className="text-[13px] font-bold tracking-wide truncate">{companyName || '—'}</div>
                      <div className="text-[8.5px] uppercase tracking-widest text-[#A8A299] mt-0.5">{regLine}</div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-[8.5px] uppercase tracking-widest text-[#A8A299]">SOLAS COMPLIANCE CERTIFICATE</div>
                    <div className="text-[18px] font-black font-serif leading-tight">VERIFIED GROSS MASS</div>
                    <div className="text-[8px] text-[#A8A299]">SOLAS Ch.VI Reg.2 · 2016 Amendment · DGS Order 02/2016</div>
                  </div>
                </div>

                {/* Compliance strip */}
                <div className="relative z-20 border-b border-zinc-300 px-4 py-1 bg-white flex justify-between items-center text-[8.5px] uppercase tracking-wider">
                  <span>COMPLIANCE · <strong className="text-[#E88B2A]">SOLAS MANDATORY</strong></span>
                  <span>VGM NO · <strong className="font-mono">{vgmNumber}</strong></span>
                  <span>PAGE · 1 / 1</span>
                  <span>ISSUED · <strong>{weighbridgeDate}</strong></span>
                </div>

                {/* Status banner: cut-off / exceeded */}
                <div className={`relative z-20 border border-zinc-300 mx-4 mt-3 p-2 rounded flex items-start justify-between gap-2 ${exceedsMax ? 'bg-rose-50 border-rose-300' : isAcknowledged ? 'bg-emerald-50 border-emerald-300' : 'bg-amber-50 border-amber-300'}`}>
                  <div className="text-[9.5px]">
                    {exceedsMax ? (
                      <>
                        <div className="font-bold uppercase text-rose-900">BLOCKED · VGM exceeds container max gross</div>
                        <div className="text-rose-800">
                          VGM {totalVgmKg.toLocaleString('en-IN')} KG &gt; Max Gross {maxGrossKg.toLocaleString('en-IN')} KG — container cannot be loaded.
                        </div>
                      </>
                    ) : isAcknowledged ? (
                      <>
                        <div className="font-bold uppercase text-emerald-900">✓ VGM TRANSMITTED — LOADING AUTHORISED</div>
                        <div className="text-emerald-800">VERMAS Ack: <strong className="font-mono">{data.lineAckRef}</strong>{vgmCutoff && <> · Cut-off: {vgmCutoff}</>}</div>
                      </>
                    ) : (
                      <>
                        <div className="font-bold uppercase text-amber-900">⚠ CUT-OFF PENDING · VGM NOT YET TRANSMITTED</div>
                        <div className="text-amber-800">{vgmCutoff ? `Carrier VGM cut-off: ${vgmCutoff}` : 'Transmit to carrier before vessel VGM cut-off.'}</div>
                      </>
                    )}
                  </div>
                </div>

                {/* Dark container identity panel */}
                <div className="relative z-20 bg-[#0A1628] text-[#F4EFE6] mx-4 mt-3 rounded p-3 grid grid-cols-3 gap-3">
                  <div>
                    <div className="text-[8px] uppercase tracking-widest text-[#A8A299]">CONTAINER NUMBER (ISO 6346)</div>
                    <div className="font-mono text-[18px] font-black tracking-wider mt-0.5">{cntrNo || '—'}</div>
                  </div>
                  <div className="text-center border-l border-[#1C2D4A] pl-3">
                    <div className="text-[8px] uppercase tracking-widest text-[#A8A299]">SIZE · TYPE</div>
                    <div className="font-bold text-[14px] mt-0.5">{equipmentType}</div>
                    <div className="text-[8.5px] text-[#A8A299] font-mono">ISO {isoCode}</div>
                  </div>
                  <div className="text-right border-l border-[#1C2D4A] pl-3">
                    <div className="text-[8px] uppercase tracking-widest text-[#A8A299]">SEAL NO.</div>
                    <div className="font-mono text-[14px] font-black mt-0.5">{sealNo || '—'}</div>
                    <div className="text-[8px] text-[#A8A299]">ISO 17712:2013 Class H Bolt Seal</div>
                  </div>
                </div>

                {/* BOX 1 – Method of weighing */}
                <div className="relative z-20 mx-4 mt-3 border border-zinc-300 rounded">
                  <div className="flex items-center justify-between px-2.5 py-1 bg-zinc-50 border-b border-zinc-200">
                    <span className="text-[8.5px] font-bold uppercase tracking-wider text-zinc-700">BOX 1 · METHOD OF WEIGHING (SOLAS CH VI REG 2.4)</span>
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-[#E88B2A] text-[#0A1628]">1</span>
                  </div>
                  <div className="p-3 grid grid-cols-2 gap-3 text-[9.5px]">
                    <div className={`rounded border p-2 ${!isM2 ? 'bg-emerald-50 border-emerald-300' : 'bg-white border-zinc-200 opacity-60'}`}>
                      <div className="text-[9px] font-bold uppercase text-emerald-800">{!isM2 ? '✓ ' : '○ '}METHOD 1 — WEIGHBRIDGE</div>
                      <div className="font-semibold text-zinc-900 mt-0.5">Weighing packed container on a calibrated road weighbridge</div>
                      {!isM2 && (
                        <>
                          <div className="text-[9px] text-zinc-700 mt-1">Weighbridge: <strong>{weighbridgeName || '—'}</strong></div>
                          <div className="text-[9px] text-zinc-700">Ticket No: <strong className="font-mono">{weighbridgeSlipNo || '—'}</strong></div>
                        </>
                      )}
                    </div>
                    <div className={`rounded border p-2 ${isM2 ? 'bg-emerald-50 border-emerald-300' : 'bg-white border-zinc-200 opacity-60'}`}>
                      <div className="text-[9px] font-bold uppercase text-emerald-800">{isM2 ? '✓ ' : '○ '}METHOD 2 — CALCULATED</div>
                      <div className="font-semibold text-zinc-900 mt-0.5">Sum of individual cargo items + dunnage + tare</div>
                      <div className="text-[9px] text-zinc-600 mt-1">Requires SOLAS Method 2 certification by Directorate General of Shipping (DGS). Permissible only for shippers with M2 certification.</div>
                    </div>
                  </div>
                </div>

                {/* BOX 2 — Weight breakdown */}
                <div className="relative z-20 mx-4 mt-3 border border-zinc-300 rounded">
                  <div className="flex items-center justify-between px-2.5 py-1 bg-zinc-50 border-b border-zinc-200">
                    <span className="text-[8.5px] font-bold uppercase tracking-wider text-zinc-700">BOX 2 · VERIFIED GROSS MASS CALCULATION</span>
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-[#E88B2A] text-[#0A1628]">2</span>
                  </div>
                  <table className="w-full text-[9.5px]">
                    <thead className="bg-zinc-50 text-[8.5px] uppercase tracking-wider text-zinc-600">
                      <tr>
                        <th className="p-2 text-left">Weight Component</th>
                        <th className="p-2 text-right">Weight (KG)</th>
                        <th className="p-2 text-right">Weight (LB)</th>
                        <th className="p-2 text-left">Source · Verification</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-200">
                      <tr>
                        <td className="p-2"><strong>Cargo Gross Weight</strong><div className="text-[8.5px] text-zinc-500">All cargo items inside the container</div></td>
                        <td className="p-2 text-right font-mono">{cargoKg.toLocaleString('en-IN')}</td>
                        <td className="p-2 text-right font-mono">{kgToLb(cargoKg).toLocaleString('en-IN')}</td>
                        <td className="p-2 text-[8.5px]">Packing list / stuffing report</td>
                      </tr>
                      {(isM2 || packingKg > 0 || dunnageKg > 0) && (
                        <tr>
                          <td className="p-2"><strong>Dunnage, Lashing & Securing</strong><div className="text-[8.5px] text-zinc-500">Wooden planks, airbags, straps, blocks</div></td>
                          <td className="p-2 text-right font-mono">{(packingKg + dunnageKg).toLocaleString('en-IN')}</td>
                          <td className="p-2 text-right font-mono">{kgToLb(packingKg + dunnageKg).toLocaleString('en-IN')}</td>
                          <td className="p-2 text-[8.5px]">Standard pattern — stuffing report</td>
                        </tr>
                      )}
                      <tr>
                        <td className="p-2"><strong>Container Tare Weight</strong><div className="text-[8.5px] text-zinc-500">ISO plate declared empty weight</div></td>
                        <td className="p-2 text-right font-mono">{tareKg.toLocaleString('en-IN')}</td>
                        <td className="p-2 text-right font-mono">{kgToLb(tareKg).toLocaleString('en-IN')}</td>
                        <td className="p-2 text-[8.5px]">ISO plate · Container master</td>
                      </tr>
                      <tr className="bg-[#0A1628] text-[#F4EFE6]">
                        <td className="p-2 font-bold uppercase">VERIFIED GROSS MASS (VGM)</td>
                        <td className="p-2 text-right font-mono font-black text-[12px]">{totalVgmKg.toLocaleString('en-IN')}</td>
                        <td className="p-2 text-right font-mono font-black text-[12px]">{kgToLb(totalVgmKg).toLocaleString('en-IN')}</td>
                        <td className="p-2 text-[9px]">{isM2 ? 'Method 2 · Calculated' : 'Method 1 · Weighbridge'}</td>
                      </tr>
                      <tr>
                        <td className="p-2">Container Max Gross Mass — reference</td>
                        <td className="p-2 text-right font-mono">{maxGrossKg.toLocaleString('en-IN')}</td>
                        <td className="p-2 text-right font-mono">{kgToLb(maxGrossKg).toLocaleString('en-IN')}</td>
                        <td className={`p-2 text-[9px] font-bold ${exceedsMax ? 'text-rose-700' : 'text-emerald-700'}`}>
                          {exceedsMax ? 'EXCEEDED' : `Not exceeded ✓ · Headroom ${(maxGrossKg - totalVgmKg).toLocaleString('en-IN')} KG`}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* BOX 3,4,5 row */}
                <div className="relative z-20 mx-4 mt-3 grid grid-cols-3 gap-3 text-[9.5px]">
                  <div className="border border-zinc-300 rounded p-2">
                    <div className="text-[8.5px] font-bold uppercase text-zinc-500">BOX 3 · Weighing timestamp</div>
                    <div className="font-mono mt-0.5">{weighbridgeDate}</div>
                    {weighbridgeSlipNo && !isM2 && <div className="text-[8.5px] text-zinc-600">Ticket No: <strong>{weighbridgeSlipNo}</strong></div>}
                  </div>
                  <div className="border border-zinc-300 rounded p-2">
                    <div className="text-[8.5px] font-bold uppercase text-zinc-500">BOX 4 · Vessel · voyage · booking · HBL</div>
                    <div className="font-bold">{vesselName || '—'}</div>
                    <div className="text-[9px]">Voy {voyageNumber || '—'}{imo && <> · IMO {imo}</>}</div>
                    <div className="text-[8.5px] font-mono text-zinc-700">Booking: {bookingRef || '—'}{hblNumber && <> · HBL: {hblNumber}</>}</div>
                  </div>
                  <div className="border border-zinc-300 rounded p-2">
                    <div className="text-[8.5px] font-bold uppercase text-zinc-500">BOX 5 · VGM cut-off vs transmit</div>
                    <div className="font-semibold">{isAcknowledged ? 'Transmitted' : 'Pending transmission'}</div>
                    <div className="text-[8.5px] text-zinc-700">Cut-off: <strong>{vgmCutoff || '—'}</strong></div>
                  </div>
                </div>

                {/* BOX 6,7 row */}
                <div className="relative z-20 mx-4 mt-3 grid grid-cols-2 gap-3 text-[9.5px]">
                  <div className="border border-zinc-300 rounded p-2">
                    <div className="text-[8.5px] font-bold uppercase text-zinc-500">BOX 6 · SOLAS Shipper (party responsible for VGM)</div>
                    <div className="font-bold">{shipperName || '—'}</div>
                    {shipperAddress && <div className="text-[9px] whitespace-pre-line text-zinc-700">{shipperAddress}</div>}
                    <div className="text-[8.5px] font-mono text-zinc-700 mt-1">
                      {shipperIec && <>IEC: <strong>{shipperIec}</strong> · </>}
                      {shipperGstin && <>GSTIN: <strong>{shipperGstin}</strong></>}
                    </div>
                    <div className="text-[8.5px] mt-1">Representative: <strong>{authPerson}</strong></div>
                  </div>
                  <div className="border border-zinc-300 rounded p-2">
                    <div className="text-[8.5px] font-bold uppercase text-zinc-500">BOX 7 · Carrier acknowledgement (VERMAS)</div>
                    <div className="font-mono text-[9.5px]">{data.lineAckRef || '— PENDING TRANSMISSION —'}</div>
                    <div className="text-[8.5px] text-zinc-700 mt-0.5">No ICEGATE/VERMAS transmission in this round.</div>
                  </div>
                </div>

                {/* BOX 8: Fixed SOLAS declaration */}
                <div className="relative z-20 mx-4 mt-3 border border-zinc-300 rounded p-2 text-[9px] leading-snug text-zinc-800">
                  <div className="text-[8.5px] font-bold uppercase text-zinc-500 mb-0.5">BOX 8 · Shipper's SOLAS declaration</div>
                  <p>
                    I hereby certify that the above Verified Gross Mass (VGM) of the packed container has been obtained by the method indicated,
                    that the weighing equipment used meets the accuracy requirements of SOLAS Chapter VI, Regulation 2 as amended in 2016 and
                    the Directorate General of Shipping Order No. 02 of 2016, and that this VGM has been determined prior to the carrier's VGM
                    cut-off time. I accept liability under the SOLAS Convention for any error in this declaration, and I understand that the
                    container will not be loaded onto any seagoing vessel without a verified VGM certificate.
                  </p>
                </div>

                {/* BOX 9 & 10: Signatures */}
                <div className="relative z-20 mx-4 mt-3 mb-4 grid grid-cols-2 gap-3 text-[9px]">
                  <div className="border border-zinc-300 rounded p-2">
                    <div className="text-[8.5px] font-bold uppercase text-zinc-500">BOX 9 · Shipper / authorised representative</div>
                    <div className="font-bold mt-0.5">{authPerson}</div>
                    <div>For: {shipperName || '—'}</div>
                    {data.dgApprovalNo && <div className="text-[8.5px] font-mono">DG Approval: {data.dgApprovalNo}{data.dgApprovalValidTill ? ` · Valid: ${data.dgApprovalValidTill}` : ''}</div>}
                    <div className="h-6 border-b border-zinc-300 mt-3" />
                    <div className="text-[8.5px] mt-1">Signature & Firm Stamp</div>
                  </div>
                  <div className="border border-zinc-300 rounded p-2">
                    <div className="text-[8.5px] font-bold uppercase text-zinc-500">BOX 10 · Issued by</div>
                    <div className="font-bold mt-0.5">{companyName || '—'}</div>
                    {firmDetails?.registeredAddress && <div className="text-[8.5px] text-zinc-700">{firmDetails.registeredAddress}</div>}
                    <div className="text-[8.5px] font-mono text-zinc-700 mt-0.5">
                      {firmDetails?.iec && <>IEC: {firmDetails.iec}</>}
                      {firmDetails?.gstin && <> · GSTIN: {firmDetails.gstin}</>}
                    </div>
                    <div className="text-[8.5px] mt-1">Date: {weighbridgeDate}</div>
                  </div>
                </div>

                {/* Bottom DOC ID strip */}
                <div className="relative z-20 bg-[#0A1628] text-[#F4EFE6] px-4 py-1.5 text-[8.5px] flex justify-between">
                  <span>DOC ID <strong className="font-mono">{vgmNumber}</strong></span>
                  <span>Max Payload (reference): {maxPayloadKg.toLocaleString('en-IN')} KG</span>
                  <span>PAGE 1 / 1</span>
                </div>
              </div>
              );
            })()}

            {/* ══════════════════════════════════════════════════════════════════════════
               9b. EXPORT GENERAL MANIFEST (EGM) — Round 11b format
               ══════════════════════════════════════════════════════════════════════════ */}
            {type === 'EGM' && (() => {
              const companyName = (firmDetails?.tradeName || firmDetails?.legalName || '').trim();
              const regLine = (firmDetails as any)?.letterheadTagline || 'NVOCC · ICEGATE FILING AGENT';
              const egmSerial = Number(data.egmSerial ?? data.serial ?? numberingConfig?.egmNextSeq ?? 1);
              const egmNumber = data.egmNumber || buildManifestNumber('EGM', numberingConfig?.hblPrefix, egmSerial);
              const carrierName = (data.carrierName || '').trim();
              const carrierAgent = (data.carrierAgent || '').trim();
              const vesselName = (data.vesselName || '').trim();
              const voyageNumber = (data.voyageNumber || '').trim();
              const imo = (data.imoNumber || '').trim();
              const flag = (data.flag || '').trim();
              const sailedDate = data.sailedDate || '';
              const berth = (data.berth || '').trim();
              const polCode = (data.polCode || '').trim();
              const polName = data.polName || formatPortLabel(polCode);
              const podCode = (data.podCode || '').trim();
              const podName = data.podName || formatPortLabel(podCode);
              const nextPort = (data.nextPort || data.fpod || '').trim();
              const rotationNo = (data.rotationNo || '').trim();
              const filedAt = data.filedAt || formatDateStandard(getSystemDate());

              // Lines come only from the company's own real HBL/jobs on this sailing
              const lines: Array<any> = Array.isArray(data.lines) ? data.lines : [];
              const totalGrossKg = lines.reduce((s, l) => s + Number(l.grossWeightKg || 0), 0);
              const totalContainers = lines.length;
              const totalTeu = lines.reduce((s, l) => {
                const sz = String(l.sizeType || '').toUpperCase();
                if (sz.startsWith('40') || sz.includes('HC') || sz.includes("40'")) return s + 2;
                return s + 1;
              }, 0);
              const allLeoCleared = lines.length > 0 && lines.every(l => l.leoDate);
              const missingLeo = lines.filter(l => !l.leoDate).length;
              const formatsApproved = Boolean((firmDetails as any)?.manifestFormatsApproved);
              const isFiled = data.status === 'Filed' && Boolean(data.iemNumber);
              const showDraft = !formatsApproved || !isFiled;

              // Sailed date validation (cannot be in the future)
              const parsedSailed = (() => {
                if (!sailedDate) return null;
                const m = String(sailedDate).match(/^(\d{2})-(\d{2})-(\d{4})/);
                if (!m) return null;
                return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
              })();
              const sailedInFuture = parsedSailed ? parsedSailed.getTime() > getSystemDate().getTime() : false;

              const filingDeadline = (() => {
                if (!parsedSailed) return data.filingDeadline || '—';
                const d = new Date(parsedSailed.getTime());
                d.setDate(d.getDate() + 7);
                return formatDateDMY(d);
              })();

              return (
              <div className="relative font-sans text-[9.5px] bg-white text-zinc-950">
                {showDraft && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-[0.12] z-10">
                    <span className="text-5xl font-black tracking-widest text-rose-700 border-8 border-rose-700 px-6 py-3 -rotate-[28deg] uppercase text-center">
                      DRAFT — CHECK BEFORE FILING
                    </span>
                  </div>
                )}

                {/* Top navy band */}
                <div className="relative z-20 bg-[#0A1628] text-[#F4EFE6] px-4 py-3 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    {effectiveLogoUrl ? (
                      <img src={effectiveLogoUrl} alt="Company logo" className="max-h-10 max-w-[70px] object-contain bg-white/10 rounded p-0.5" crossOrigin="anonymous" />
                    ) : null}
                    <div className="min-w-0">
                      <div className="text-[13px] font-bold tracking-wide truncate">{companyName || '—'}</div>
                      <div className="text-[8.5px] uppercase tracking-widest text-[#A8A299] mt-0.5">{regLine}</div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-[8.5px] uppercase tracking-widest text-[#A8A299]">CARRIER AGENT FILING</div>
                    <div className="text-[18px] font-black font-serif leading-tight">EXPORT GENERAL MANIFEST</div>
                    <div className="text-[8px] text-[#A8A299]">Sec 41 Customs Act 1962 · ICEGATE EDI Format FGM</div>
                  </div>
                </div>

                <div className="relative z-20 border-b border-zinc-300 px-4 py-1 bg-white flex justify-between items-center text-[8.5px] uppercase tracking-wider">
                  <span>COMPLIANCE · <strong className="text-[#E88B2A]">MANDATORY 7-DAY POST-SAILING</strong></span>
                  <span>EGM NO · <strong className="font-mono">{egmNumber}</strong></span>
                  <span>PAGE · 1 / 1</span>
                  <span>FILED · <strong>{filedAt}</strong></span>
                </div>

                {/* Status banner: filing due */}
                <div className={`relative z-20 border mx-4 mt-3 p-2 rounded flex items-start justify-between gap-2 ${sailedInFuture ? 'bg-rose-50 border-rose-300' : 'bg-amber-50 border-amber-300'}`}>
                  <div className="text-[9.5px]">
                    {sailedInFuture ? (
                      <>
                        <div className="font-bold uppercase text-rose-900">BLOCKED · sailed date in the future</div>
                        <div className="text-rose-800">Correct the ATD before filing.</div>
                      </>
                    ) : (
                      <>
                        <div className="font-bold uppercase text-amber-900">⚠ STATUTORY DEADLINE</div>
                        <div className="text-amber-800">Filing Due: <strong>{filingDeadline}</strong></div>
                      </>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-[9px] font-bold uppercase text-amber-900">7-DAY WINDOW</div>
                    <div className="text-[8.5px] text-amber-800">ATD + 7 days</div>
                  </div>
                </div>

                {/* BOX 1-4 Row */}
                <div className="relative z-20 mx-4 mt-3 grid grid-cols-4 gap-3 text-[9.5px]">
                  <div className="border border-zinc-300 rounded p-2">
                    <div className="text-[8.5px] font-bold uppercase text-zinc-500">BOX 1 · Carrier / Line Operator</div>
                    <div className="font-bold">{carrierName || '—'}</div>
                    {carrierAgent && <div className="text-[8.5px] text-zinc-700">Agent: {carrierAgent}</div>}
                  </div>
                  <div className="border border-zinc-300 rounded p-2">
                    <div className="text-[8.5px] font-bold uppercase text-zinc-500">BOX 2 · Vessel & IMO No.</div>
                    <div className="font-bold">{vesselName || '—'}</div>
                    {imo && <div className="text-[8.5px] font-mono">IMO {imo}</div>}
                    {flag && <div className="text-[8.5px]">Flag: {flag}</div>}
                  </div>
                  <div className="border border-zinc-300 rounded p-2">
                    <div className="text-[8.5px] font-bold uppercase text-zinc-500">BOX 3 · Voyage No.</div>
                    <div className="font-bold font-mono">{voyageNumber || '—'}</div>
                    {rotationNo && <div className="text-[8.5px] font-mono text-zinc-700">Rotation: {rotationNo}</div>}
                  </div>
                  <div className="border border-zinc-300 rounded p-2">
                    <div className="text-[8.5px] font-bold uppercase text-zinc-500">BOX 4 · Sailed (ATD)</div>
                    <div className="font-bold">{sailedDate || '—'}</div>
                    {berth && <div className="text-[8.5px] text-zinc-700">Berth: {berth}</div>}
                  </div>
                </div>

                {/* BOX 5-7 Row */}
                <div className="relative z-20 mx-4 mt-3 grid grid-cols-3 gap-3 text-[9.5px]">
                  <div className="border border-zinc-300 rounded p-2">
                    <div className="text-[8.5px] font-bold uppercase text-zinc-500">BOX 5 · Port of Loading (POL)</div>
                    <div className="font-bold">{polName || '—'}</div>
                    {polCode && <div className="text-[8.5px] font-mono text-zinc-700">{polCode}</div>}
                  </div>
                  <div className="border border-zinc-300 rounded p-2">
                    <div className="text-[8.5px] font-bold uppercase text-zinc-500">BOX 6 · Port of Discharge (POD)</div>
                    <div className="font-bold">{podName || '—'}</div>
                    {podCode && <div className="text-[8.5px] font-mono text-zinc-700">{podCode}</div>}
                  </div>
                  <div className="border border-zinc-300 rounded p-2">
                    <div className="text-[8.5px] font-bold uppercase text-zinc-500">BOX 7 · Next Port / Final Destination</div>
                    <div className="font-bold">{nextPort || podName || '—'}</div>
                  </div>
                </div>

                {/* Summary tiles */}
                <div className="relative z-20 mx-4 mt-3 grid grid-cols-5 gap-2 text-center text-[9px]">
                  <div className="border border-zinc-300 rounded p-1.5">
                    <div className="text-[8.5px] uppercase text-zinc-500">Total HBLs</div>
                    <div className="font-black text-[14px]">{lines.length}</div>
                  </div>
                  <div className="border border-zinc-300 rounded p-1.5">
                    <div className="text-[8.5px] uppercase text-zinc-500">Containers</div>
                    <div className="font-black text-[14px]">{totalContainers}</div>
                  </div>
                  <div className="border border-zinc-300 rounded p-1.5">
                    <div className="text-[8.5px] uppercase text-zinc-500">TEU</div>
                    <div className="font-black text-[14px]">{totalTeu}</div>
                  </div>
                  <div className="border border-zinc-300 rounded p-1.5">
                    <div className="text-[8.5px] uppercase text-zinc-500">Total Gross (KG)</div>
                    <div className="font-black text-[14px] font-mono">{totalGrossKg.toLocaleString('en-IN')}</div>
                  </div>
                  <div className={`border rounded p-1.5 ${isFiled ? 'bg-emerald-50 border-emerald-300' : 'bg-amber-50 border-amber-300'}`}>
                    <div className="text-[8.5px] uppercase text-zinc-500">ICEGATE Status</div>
                    <div className={`font-bold text-[10px] ${isFiled ? 'text-emerald-800' : 'text-amber-800'}`}>{isFiled ? 'FILED' : 'PENDING IEM'}</div>
                  </div>
                </div>

                {/* BOX 8 · Line-by-line manifest */}
                <div className="relative z-20 mx-4 mt-3 border border-zinc-300 rounded overflow-hidden">
                  <div className="flex items-center justify-between px-2.5 py-1 bg-zinc-50 border-b border-zinc-200">
                    <span className="text-[8.5px] font-bold uppercase tracking-wider text-zinc-700">BOX 8 · Export manifest — line-by-line consignments (ICEGATE Format FGM)</span>
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-[#E88B2A] text-[#0A1628]">8</span>
                  </div>
                  <table className="w-full text-[8.5px]">
                    <thead className="bg-[#0A1628] text-[#F4EFE6] text-[8px] uppercase">
                      <tr>
                        <th className="p-1.5 text-left">SR</th>
                        <th className="p-1.5 text-left">House B/L</th>
                        <th className="p-1.5 text-left">Shipper / Consignee</th>
                        <th className="p-1.5 text-left">Container · Seal</th>
                        <th className="p-1.5 text-left">Size</th>
                        <th className="p-1.5 text-right">Gross (KG)</th>
                        <th className="p-1.5 text-left">Cargo · HS</th>
                        <th className="p-1.5 text-left">SB · LEO</th>
                        <th className="p-1.5 text-center">DG</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-200">
                      {lines.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="p-3 text-center text-zinc-500">
                            No manifest lines yet — add HBLs from the company's own real jobs on this sailing.
                          </td>
                        </tr>
                      ) : lines.map((l, i) => (
                        <tr key={l.hblNumber || i}>
                          <td className="p-1.5 font-mono">{i + 1}</td>
                          <td className="p-1.5 font-mono font-bold text-[#E88B2A]">{l.hblNumber || '—'}</td>
                          <td className="p-1.5">
                            <div className="font-semibold">{l.shipperName || '—'}</div>
                            <div className="text-[8px] text-zinc-500">Cnee: {l.consigneeName || '—'}</div>
                          </td>
                          <td className="p-1.5 font-mono">
                            <div>{l.containerNumber || '—'}</div>
                            <div className="text-[8px] text-zinc-500">Seal {l.sealNumber || '—'}</div>
                          </td>
                          <td className="p-1.5 font-mono">{l.sizeType || '—'}</td>
                          <td className="p-1.5 text-right font-mono">{Number(l.grossWeightKg || 0).toLocaleString('en-IN')}</td>
                          <td className="p-1.5">
                            <div>{l.cargoDescription || '—'}</div>
                            <div className="text-[8px] font-mono text-zinc-500">{l.hsCode || '—'}</div>
                          </td>
                          <td className="p-1.5">
                            <div className="font-mono">{l.sbNumber || '—'}</div>
                            {l.leoDate
                              ? <div className="text-[8px] text-emerald-700 font-bold">LEO {l.leoDate}</div>
                              : <div className="text-[8px] text-rose-700 font-bold">LEO pending</div>}
                          </td>
                          <td className="p-1.5 text-center">
                            {l.isDg
                              ? <span className="px-1 py-0.5 rounded bg-rose-100 text-rose-700 text-[8px] font-bold">DG</span>
                              : <span className="text-[8px] text-zinc-400">—</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    {lines.length > 0 && (
                      <tfoot className="bg-[#0A1628] text-[#F4EFE6] text-[9px]">
                        <tr>
                          <td colSpan={5} className="p-1.5 font-bold uppercase">TOTAL · {lines.length} consignments · {totalContainers} containers</td>
                          <td className="p-1.5 text-right font-mono font-black">{totalGrossKg.toLocaleString('en-IN')}</td>
                          <td colSpan={3} className="p-1.5 text-right">
                            {missingLeo > 0 ? (
                              <span className="text-rose-200 font-bold">{missingLeo} LEO pending</span>
                            ) : (
                              <>
                                {allLeoCleared && 'All LEO Cleared · '}
                                {data.allVgmAccepted && 'SOLAS VGM Certified · '}
                                ICEGATE Flat File Ready
                              </>
                            )}
                          </td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>

                {/* BOX 9 & 10 */}
                <div className="relative z-20 mx-4 mt-3 grid grid-cols-2 gap-3 text-[9px]">
                  <div className="border border-zinc-300 rounded p-2">
                    <div className="text-[8.5px] font-bold uppercase text-zinc-500">BOX 9 · ICEGATE IEM reference</div>
                    <div className="font-mono mt-0.5">{data.iemNumber || '— PENDING LODGMENT —'}</div>
                    <div className="text-[8.5px] text-zinc-600 mt-0.5">No ICEGATE transmission in this round.</div>
                  </div>
                  <div className="border border-zinc-300 rounded p-2">
                    <div className="text-[8.5px] font-bold uppercase text-zinc-500">BOX 10 · Carrier EDI transmission ID</div>
                    <div className="font-mono mt-0.5">{data.carrierEdiRef || '—'}</div>
                  </div>
                </div>

                {/* BOX 11: Fixed declaration */}
                <div className="relative z-20 mx-4 mt-3 border border-zinc-300 rounded p-2 text-[9px] leading-snug text-zinc-800">
                  <div className="text-[8.5px] font-bold uppercase text-zinc-500 mb-0.5">BOX 11 · Carrier / Agent declaration (Sec 41 Customs Act 1962)</div>
                  <p>
                    I/We hereby declare that the particulars given above are true, complete and correct, that each consignment listed carries a
                    valid Shipping Bill with Let Export Order (LEO) granted, that all containers have been SOLAS VGM certified, and that this
                    Export General Manifest is filed in compliance with Section 41 of the Customs Act 1962. I accept liability under Section 116
                    of the Customs Act for any shortage, misdescription, or omission.
                  </p>
                </div>

                {/* BOX 12 & 13: Signatures */}
                <div className="relative z-20 mx-4 mt-3 mb-4 grid grid-cols-2 gap-3 text-[9px]">
                  <div className="border border-zinc-300 rounded p-2">
                    <div className="text-[8.5px] font-bold uppercase text-zinc-500">BOX 12 · For the carrier</div>
                    <div className="font-bold mt-0.5">{carrierAgent || carrierName || '—'}</div>
                    {data.carrierSignatory && <div className="text-[8.5px]">{data.carrierSignatory}</div>}
                    <div className="h-6 border-b border-zinc-300 mt-3" />
                    <div className="text-[8.5px] mt-1">Signature & Carrier Seal</div>
                  </div>
                  <div className="border border-zinc-300 rounded p-2">
                    <div className="text-[8.5px] font-bold uppercase text-zinc-500">BOX 13 · For {companyName || 'Filing agent'}</div>
                    <div className="font-bold mt-0.5">{companyName || '—'}</div>
                    {firmDetails?.registeredAddress && <div className="text-[8.5px] text-zinc-700">{firmDetails.registeredAddress}</div>}
                    <div className="text-[8.5px] font-mono text-zinc-700 mt-0.5">
                      {firmDetails?.iec && <>IEC: {firmDetails.iec}</>}
                      {data.chaLicense && <> · CB License: {data.chaLicense}</>}
                    </div>
                    <div className="text-[8.5px] mt-1">Date: {filedAt}</div>
                  </div>
                </div>

                <div className="relative z-20 bg-[#0A1628] text-[#F4EFE6] px-4 py-1.5 text-[8.5px] flex justify-between">
                  <span>DOC ID <strong className="font-mono">{egmNumber}</strong></span>
                  <span>Filing deadline: {filingDeadline}</span>
                  <span>PAGE 1 / 1</span>
                </div>
              </div>
              );
            })()}

            {/* ══════════════════════════════════════════════════════════════════════════
               9c. IMPORT GENERAL MANIFEST (IGM) — Round 11b format
               ══════════════════════════════════════════════════════════════════════════ */}
            {type === 'IGM' && (() => {
              const companyName = (firmDetails?.tradeName || firmDetails?.legalName || '').trim();
              const regLine = (firmDetails as any)?.letterheadTagline || 'NVOCC · ICEGATE FILING AGENT';
              const igmSerial = Number(data.igmSerial ?? data.serial ?? numberingConfig?.igmNextSeq ?? 1);
              const igmNumber = data.igmNumber || buildManifestNumber('IGM', numberingConfig?.hblPrefix, igmSerial);
              const carrierName = (data.carrierName || '').trim();
              const carrierAgent = (data.carrierAgent || '').trim();
              const vesselName = (data.vesselName || '').trim();
              const voyageNumber = (data.voyageNumber || '').trim();
              const imo = (data.imoNumber || '').trim();
              const flag = (data.flag || '').trim();
              const rotationNo = (data.rotationNo || '').trim();
              const eta = data.eta || '';
              const berth = (data.berth || '').trim();
              const polCode = (data.polCode || '').trim();
              const polName = data.polName || formatPortLabel(polCode);
              const podCode = (data.podCode || '').trim();
              const podName = data.podName || formatPortLabel(podCode);
              const overseasAgent = (data.overseasAgentName || '').trim();
              const overseasAgentAddress = (data.overseasAgentAddress || '').trim();
              const overseasAgentContact = (data.overseasAgentContact || '').trim();
              const filedAt = data.filedAt || formatDateStandard(getSystemDate());

              const lines: Array<any> = Array.isArray(data.lines) ? data.lines : [];
              const totalGrossKg = lines.reduce((s, l) => s + Number(l.grossWeightKg || 0), 0);
              const totalContainers = lines.length;
              const matchedCount = lines.filter(l => l.iecValid).length;
              const formatsApproved = Boolean((firmDetails as any)?.manifestFormatsApproved);
              const isFiled = data.status === 'Filed' && Boolean(data.lodgmentRef);
              const showDraft = !formatsApproved || !isFiled;

              return (
              <div className="relative font-sans text-[9.5px] bg-white text-zinc-950">
                {showDraft && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-[0.12] z-10">
                    <span className="text-5xl font-black tracking-widest text-rose-700 border-8 border-rose-700 px-6 py-3 -rotate-[28deg] uppercase text-center">
                      DRAFT — CHECK BEFORE FILING
                    </span>
                  </div>
                )}

                <div className="relative z-20 bg-[#0A1628] text-[#F4EFE6] px-4 py-3 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    {effectiveLogoUrl ? (
                      <img src={effectiveLogoUrl} alt="Company logo" className="max-h-10 max-w-[70px] object-contain bg-white/10 rounded p-0.5" crossOrigin="anonymous" />
                    ) : null}
                    <div className="min-w-0">
                      <div className="text-[13px] font-bold tracking-wide truncate">{companyName || '—'}</div>
                      <div className="text-[8.5px] uppercase tracking-widest text-[#A8A299] mt-0.5">{regLine}</div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-[8.5px] uppercase tracking-widest text-[#A8A299]">CARRIER AGENT FILING</div>
                    <div className="text-[18px] font-black font-serif leading-tight">IMPORT GENERAL MANIFEST</div>
                    <div className="text-[8px] text-[#A8A299]">Sec 30 Customs Act 1962 · ICEGATE EDI Format IGM 1.6</div>
                  </div>
                </div>

                <div className="relative z-20 border-b border-zinc-300 px-4 py-1 bg-white flex justify-between items-center text-[8.5px] uppercase tracking-wider">
                  <span>COMPLIANCE · <strong className="text-[#E88B2A]">PRIOR TO VESSEL ARRIVAL</strong></span>
                  <span>IGM NO · <strong className="font-mono">{igmNumber}</strong></span>
                  <span>PAGE · 1 / 1</span>
                  <span>FILED · <strong>{filedAt}</strong></span>
                </div>

                {/* Status banner: ETA */}
                <div className={`relative z-20 border mx-4 mt-3 p-2 rounded flex items-start justify-between gap-2 ${isFiled ? 'bg-emerald-50 border-emerald-300' : 'bg-amber-50 border-amber-300'}`}>
                  <div className="text-[9.5px]">
                    <div className={`font-bold uppercase ${isFiled ? 'text-emerald-900' : 'text-amber-900'}`}>
                      {isFiled ? '✓ FILED PRE-ARRIVAL' : '⚠ FILE BEFORE ARRIVAL'}
                    </div>
                    <div className={isFiled ? 'text-emerald-800' : 'text-amber-800'}>
                      Vessel ETA {polName || podName}: <strong>{eta || '—'}</strong>
                    </div>
                  </div>
                </div>

                {/* BOX 1-4 */}
                <div className="relative z-20 mx-4 mt-3 grid grid-cols-4 gap-3 text-[9.5px]">
                  <div className="border border-zinc-300 rounded p-2">
                    <div className="text-[8.5px] font-bold uppercase text-zinc-500">BOX 1 · Carrier · Line Operator</div>
                    <div className="font-bold">{carrierName || '—'}</div>
                    {carrierAgent && <div className="text-[8.5px] text-zinc-700">Agent: {carrierAgent}</div>}
                  </div>
                  <div className="border border-zinc-300 rounded p-2">
                    <div className="text-[8.5px] font-bold uppercase text-zinc-500">BOX 2 · Vessel & IMO No.</div>
                    <div className="font-bold">{vesselName || '—'}</div>
                    {imo && <div className="text-[8.5px] font-mono">IMO {imo}</div>}
                    {flag && <div className="text-[8.5px]">Flag: {flag}</div>}
                  </div>
                  <div className="border border-zinc-300 rounded p-2">
                    <div className="text-[8.5px] font-bold uppercase text-zinc-500">BOX 3 · Voyage · Rotation</div>
                    <div className="font-bold font-mono">{voyageNumber || '—'}</div>
                    {rotationNo && <div className="text-[8.5px] font-mono text-zinc-700">Rotation: {rotationNo}</div>}
                  </div>
                  <div className="border border-zinc-300 rounded p-2">
                    <div className="text-[8.5px] font-bold uppercase text-zinc-500">BOX 4 · ETA</div>
                    <div className="font-bold">{eta || '—'}</div>
                    {berth && <div className="text-[8.5px] text-zinc-700">Berth: {berth}</div>}
                  </div>
                </div>

                {/* BOX 5-7 */}
                <div className="relative z-20 mx-4 mt-3 grid grid-cols-3 gap-3 text-[9.5px]">
                  <div className="border border-zinc-300 rounded p-2">
                    <div className="text-[8.5px] font-bold uppercase text-zinc-500">BOX 5 · Port of Loading (last foreign)</div>
                    <div className="font-bold">{polName || '—'}</div>
                    {polCode && <div className="text-[8.5px] font-mono text-zinc-700">{polCode}</div>}
                  </div>
                  <div className="border border-zinc-300 rounded p-2">
                    <div className="text-[8.5px] font-bold uppercase text-zinc-500">BOX 6 · Port of Discharge · this call</div>
                    <div className="font-bold">{podName || '—'}</div>
                    {podCode && <div className="text-[8.5px] font-mono text-zinc-700">{podCode}</div>}
                  </div>
                  <div className="border border-zinc-300 rounded p-2">
                    <div className="text-[8.5px] font-bold uppercase text-zinc-500">BOX 7 · Overseas agent (pre-alert sender)</div>
                    <div className="font-bold">{overseasAgent || '—'}</div>
                    {overseasAgentAddress && <div className="text-[8.5px] text-zinc-700">{overseasAgentAddress}</div>}
                    {overseasAgentContact && <div className="text-[8.5px] font-mono text-zinc-700">{overseasAgentContact}</div>}
                  </div>
                </div>

                {/* Summary tiles */}
                <div className="relative z-20 mx-4 mt-3 grid grid-cols-5 gap-2 text-center text-[9px]">
                  <div className="border border-zinc-300 rounded p-1.5">
                    <div className="text-[8.5px] uppercase text-zinc-500">Total HBLs</div>
                    <div className="font-black text-[14px]">{lines.length}</div>
                  </div>
                  <div className="border border-zinc-300 rounded p-1.5">
                    <div className="text-[8.5px] uppercase text-zinc-500">Containers</div>
                    <div className="font-black text-[14px]">{totalContainers}</div>
                  </div>
                  <div className="border border-zinc-300 rounded p-1.5">
                    <div className="text-[8.5px] uppercase text-zinc-500">Total Gross (KG)</div>
                    <div className="font-black text-[14px] font-mono">{totalGrossKg.toLocaleString('en-IN')}</div>
                  </div>
                  <div className="border border-zinc-300 rounded p-1.5">
                    <div className="text-[8.5px] uppercase text-zinc-500">IEC Matched</div>
                    <div className="font-black text-[14px]">{matchedCount} / {lines.length}</div>
                  </div>
                  <div className={`border rounded p-1.5 ${isFiled ? 'bg-emerald-50 border-emerald-300' : 'bg-amber-50 border-amber-300'}`}>
                    <div className="text-[8.5px] uppercase text-zinc-500">ICEGATE Status</div>
                    <div className={`font-bold text-[10px] ${isFiled ? 'text-emerald-800' : 'text-amber-800'}`}>{isFiled ? 'LODGED' : 'PENDING'}</div>
                  </div>
                </div>

                {/* BOX 8: IGM lines */}
                <div className="relative z-20 mx-4 mt-3 border border-zinc-300 rounded overflow-hidden">
                  <div className="flex items-center justify-between px-2.5 py-1 bg-zinc-50 border-b border-zinc-200">
                    <span className="text-[8.5px] font-bold uppercase tracking-wider text-zinc-700">BOX 8 · Import manifest — line-by-line consignments (ICEGATE IGM 1.6)</span>
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-[#E88B2A] text-[#0A1628]">8</span>
                  </div>
                  <table className="w-full text-[8.5px]">
                    <thead className="bg-[#0A1628] text-[#F4EFE6] text-[8px] uppercase">
                      <tr>
                        <th className="p-1.5 text-left">SR</th>
                        <th className="p-1.5 text-left">Line IGM</th>
                        <th className="p-1.5 text-left">MBL / HBL</th>
                        <th className="p-1.5 text-left">Shipper · Consignee + IEC</th>
                        <th className="p-1.5 text-left">Container · Seal</th>
                        <th className="p-1.5 text-right">Gross (KG)</th>
                        <th className="p-1.5 text-left">Packages</th>
                        <th className="p-1.5 text-left">Cargo · HS</th>
                        <th className="p-1.5 text-center">IEC</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-200">
                      {lines.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="p-3 text-center text-zinc-500">
                            No import lines yet — add HBLs from the company's own real import jobs on this sailing.
                          </td>
                        </tr>
                      ) : lines.map((l, i) => (
                        <tr key={l.hblNumber || i}>
                          <td className="p-1.5 font-mono">{i + 1}</td>
                          <td className="p-1.5 font-mono">{l.lineIgmNumber || '—'}</td>
                          <td className="p-1.5 font-mono">
                            <div className="text-[8.5px]">M: {l.mblNumber || '—'}</div>
                            <div className="text-[9px] font-bold">H: {l.hblNumber || '—'}</div>
                          </td>
                          <td className="p-1.5">
                            <div className="font-semibold text-[9px]">{l.shipperName || '—'}</div>
                            <div className="text-[8px] text-zinc-500">Cnee: {l.consigneeName || '—'}</div>
                            <div className="text-[8px] font-mono text-zinc-600">IEC: {l.consigneeIec || '—'}</div>
                          </td>
                          <td className="p-1.5 font-mono">
                            <div>{l.containerNumber || '—'}</div>
                            <div className="text-[8px] text-zinc-500">Seal {l.sealNumber || '—'}</div>
                          </td>
                          <td className="p-1.5 text-right font-mono">{Number(l.grossWeightKg || 0).toLocaleString('en-IN')}</td>
                          <td className="p-1.5">{l.packageCount || '—'}</td>
                          <td className="p-1.5">
                            <div>{l.cargoDescription || '—'}</div>
                            <div className="text-[8px] font-mono text-zinc-500">{l.hsCode || '—'}</div>
                          </td>
                          <td className="p-1.5 text-center">
                            {l.iecValid
                              ? <span className="px-1 py-0.5 rounded bg-emerald-100 text-emerald-700 text-[8px] font-bold">OK</span>
                              : <span className="px-1 py-0.5 rounded bg-rose-100 text-rose-700 text-[8px] font-bold">FLAG</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    {lines.length > 0 && (
                      <tfoot className="bg-[#0A1628] text-[#F4EFE6] text-[9px]">
                        <tr>
                          <td colSpan={5} className="p-1.5 font-bold uppercase">TOTAL · {lines.length} HBLs · {totalContainers} containers</td>
                          <td className="p-1.5 text-right font-mono font-black">{totalGrossKg.toLocaleString('en-IN')}</td>
                          <td colSpan={3} className="p-1.5 text-right">
                            {matchedCount}/{lines.length} MATCHED
                          </td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>

                {/* BOX 9 & 10 */}
                <div className="relative z-20 mx-4 mt-3 grid grid-cols-2 gap-3 text-[9px]">
                  <div className="border border-zinc-300 rounded p-2">
                    <div className="text-[8.5px] font-bold uppercase text-zinc-500">BOX 9 · ICEGATE IGM lodgment reference</div>
                    <div className="font-mono mt-0.5">{data.lodgmentRef || '—'}</div>
                    <div className="text-[8.5px] text-zinc-600 mt-0.5">No ICEGATE transmission in this round.</div>
                  </div>
                  <div className="border border-zinc-300 rounded p-2">
                    <div className="text-[8.5px] font-bold uppercase text-zinc-500">BOX 10 · Arrival notices sent</div>
                    <div className="font-mono mt-0.5">{data.arrivalNoticesSent ?? 0} / {lines.length}</div>
                  </div>
                </div>

                {/* BOX 11: Fixed declaration */}
                <div className="relative z-20 mx-4 mt-3 border border-zinc-300 rounded p-2 text-[9px] leading-snug text-zinc-800">
                  <div className="text-[8.5px] font-bold uppercase text-zinc-500 mb-0.5">BOX 11 · Carrier agent declaration (Sec 30 Customs Act 1962)</div>
                  <p>
                    I/We hereby declare that the particulars given above are true, complete and correct to the best of our knowledge, based on
                    the pre-alert manifest received from the overseas agent and the carrier's electronic Bay Plan. IEC numbers are verified
                    against the DGFT database; any flagged consignment is held pending customs verification. We undertake to inform Customs
                    forthwith of any variance detected on arrival survey.
                  </p>
                </div>

                {/* BOX 12 & 13 */}
                <div className="relative z-20 mx-4 mt-3 mb-4 grid grid-cols-2 gap-3 text-[9px]">
                  <div className="border border-zinc-300 rounded p-2">
                    <div className="text-[8.5px] font-bold uppercase text-zinc-500">BOX 12 · For the carrier</div>
                    <div className="font-bold mt-0.5">{carrierAgent || carrierName || '—'}</div>
                    {data.carrierSignatory && <div className="text-[8.5px]">{data.carrierSignatory}</div>}
                    <div className="h-6 border-b border-zinc-300 mt-3" />
                    <div className="text-[8.5px] mt-1">Signature & Carrier Seal</div>
                  </div>
                  <div className="border border-zinc-300 rounded p-2">
                    <div className="text-[8.5px] font-bold uppercase text-zinc-500">BOX 13 · For {companyName || 'Filing agent'}</div>
                    <div className="font-bold mt-0.5">{companyName || '—'}</div>
                    {firmDetails?.registeredAddress && <div className="text-[8.5px] text-zinc-700">{firmDetails.registeredAddress}</div>}
                    <div className="text-[8.5px] font-mono text-zinc-700 mt-0.5">
                      {firmDetails?.iec && <>IEC: {firmDetails.iec}</>}
                      {data.chaLicense && <> · CB License: {data.chaLicense}</>}
                    </div>
                    <div className="text-[8.5px] mt-1">Date: {filedAt}</div>
                  </div>
                </div>

                <div className="relative z-20 bg-[#0A1628] text-[#F4EFE6] px-4 py-1.5 text-[8.5px] flex justify-between">
                  <span>DOC ID <strong className="font-mono">{igmNumber}</strong></span>
                  <span>ETA: {eta || '—'}</span>
                  <span>PAGE 1 / 1</span>
                </div>
              </div>
              );
            })()}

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

            {/* ══════════════════════════════════════════════════════════════════════════
               11. GST CREDIT NOTE / DEBIT NOTE
               ══════════════════════════════════════════════════════════════════════════ */}
            {(type === 'CREDIT_NOTE' || type === 'DEBIT_NOTE') && (
              <div className="font-sans text-xs bg-white text-zinc-950">
                <div className="border-2 border-zinc-900 p-4 pb-3 flex justify-between items-start bg-zinc-50">
                  <div>
                    <h1 className="font-bold text-base uppercase text-zinc-950 tracking-wider">{firmDetails.legalName}</h1>
                    <p className="text-[10px] text-zinc-600">{firmDetails.registeredAddress}</p>
                    <p className="font-mono text-[9px] text-zinc-800">GSTIN: {firmDetails.gstin} • State: Gujarat (24)</p>
                  </div>
                  <div className="text-right">
                    <span className="inline-block px-2.5 py-0.5 bg-rose-900 text-white font-bold text-[9px] rounded uppercase tracking-wider mb-1">
                      SECTION 34 CGST ACT
                    </span>
                    <h2 className="text-lg font-black font-serif text-zinc-950 uppercase">
                      {type === 'CREDIT_NOTE' ? 'GST CREDIT NOTE' : 'GST DEBIT NOTE'}
                    </h2>
                    <p className="text-[9.5px] font-mono text-zinc-600">Note No: <strong>{data.creditNoteNumber || data.debitNoteNumber || '—'}</strong></p>
                    <p className="text-[9px] text-zinc-500">Date: {formatDateStandard(getSystemDate())}</p>
                  </div>
                </div>

                <div className="border-x-2 border-b-2 border-zinc-900 grid grid-cols-2 p-3 text-[10px]">
                  <div className="pr-3 border-r-2 border-zinc-900">
                    <span className="text-[8.5px] font-bold text-zinc-500 uppercase block mb-0.5">Recipient (Billed To):</span>
                    <p className="font-bold text-zinc-950 text-xs">{data.customerName || data.billToPartyName || 'KRISHNA CERAMICS & TILES PVT LTD'}</p>
                    <p className="font-mono text-[9px] text-zinc-700">GSTIN: {data.gstin || '24AABCK1234D1Z5'} • State: Gujarat (24)</p>
                  </div>
                  <div className="pl-3">
                    <span className="text-[8.5px] font-bold text-zinc-500 uppercase block mb-0.5">Original Invoice Details:</span>
                    <p className="font-mono text-zinc-900">Original Invoice No: <strong>{data.originalInvoiceNumber || 'MAPS/INV/24-25/0042'}</strong></p>
                    <p className="text-zinc-600">Reason: <strong className="text-zinc-800">{data.reason || 'Post-Sale Rate Discount / Demurrage Adjustment'}</strong></p>
                  </div>
                </div>

                <div className="border-x-2 border-b-2 border-zinc-900 p-3">
                  <table className="w-full text-[10px] border border-zinc-300">
                    <thead className="bg-zinc-100 font-bold border-b border-zinc-300">
                      <tr>
                        <th className="p-2 text-left">Description of Adjustment</th>
                        <th className="p-2 text-left">SAC Code</th>
                        <th className="p-2 text-right">Differential Taxable (₹)</th>
                        <th className="p-2 text-right">GST Rate</th>
                        <th className="p-2 text-right">GST Adjustment (₹)</th>
                        <th className="p-2 text-right">Total Net Credit (₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-200 font-mono">
                      <tr>
                        <td className="p-2 font-sans font-medium text-zinc-950">{data.description || 'Special volume rebate on Mundra-Hamburg container freight'}</td>
                        <td className="p-2">996521</td>
                        <td className="p-2 text-right">₹15,000</td>
                        <td className="p-2 text-right">18%</td>
                        <td className="p-2 text-right">₹2,700</td>
                        <td className="p-2 text-right font-bold text-rose-800">₹17,700</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="border-x-2 border-b-2 border-zinc-900 p-3 flex justify-between items-end text-[9px] text-zinc-600 bg-white">
                  <div>
                    <span>Chargeable in Words: <strong>Seventeen Thousand Seven Hundred Rupees Only</strong></span><br />
                    <span>This credit will reflect in GSTR-1 Table 9B amendment.</span>
                  </div>
                  <div className="text-right">
                    <p className="font-bold text-zinc-950 uppercase">{firmDetails.legalName}</p>
                    <p className="font-serif italic text-xs text-zinc-800">Authorized Accounts Signatory</p>
                  </div>
                </div>
              </div>
            )}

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
