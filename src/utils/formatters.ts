import { ShipmentStatus } from '../types';

// Fix 11 F4 / R7: money on screens is ₹ with Indian grouping AND paise (₹1,02,965.40). The old version dropped the
// paise, so a ₹0.40 balance showed as ₹0 next to "Partially Paid".
// Fix 14 T6: one ready-made formatter each (making a new one for every amount was slow); the text is the same
const inr2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatINR(amount: number): string {
  const n = Number(amount);
  if (!Number.isFinite(n)) return '₹0.00';
  return `${n < 0 ? '-' : ''}₹${inr2.format(Math.abs(n))}`;
}

/** "₹ 1,18,000.00": rupee sign, Indian grouping and two decimals (for printed money columns). */
export function formatINRFull(amount: number): string {
  const n = Number(amount);
  if (!Number.isFinite(n)) return '—';
  return '₹ ' + inr2.format(n);
}

export function formatUSD(amount: number): string {
  if (isNaN(amount)) return '$0';
  return '$' + amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

export function formatEUR(amount: number): string {
  if (isNaN(amount)) return '€0';
  return '€' + amount.toLocaleString('de-DE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

export function formatWeight(kg: number): string {
  if (!kg) return '0 KGS';
  const lbs = Math.round(kg * 2.20462);
  return `${kg.toLocaleString('en-IN')} KGS (${lbs.toLocaleString('en-US')} LBS)`;
}

export function formatCBM(cbm: number): string {
  if (!cbm) return '0 CBM';
  const cft = (cbm * 35.3147).toFixed(1);
  return `${cbm.toFixed(2)} CBM (${cft} CFT)`;
}

export function numberToWordsINR(num: number): string {
  // C8: handle negatives (credit notes / adjustments) and amounts of ₹100 crore and above
  // (the old code read only the last 9 digits, so anything from 100 crore up was wrong or blank).
  if (!num || isNaN(num)) return 'Zero Rupees Only';
  const sign = num < 0 ? 'Minus ' : '';
  // Fix 11 F2: the paise are kept ("... Rupees and Forty Paise Only"); callers no longer round the amount first
  const cents = Math.round(Math.abs(num) * 100);
  let n = Math.floor(cents / 100);
  const paise = cents % 100;
  if (n === 0 && paise === 0) return 'Zero Rupees Only';

  const a = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const two = (v: number): string => {
    if (v <= 0) return '';
    if (v < 20) return a[v];
    return b[Math.floor(v / 10)] + (v % 10 ? ' ' + a[v % 10] : '');
  };
  const three = (v: number): string => {
    const h = Math.floor(v / 100);
    const rest = v % 100;
    if (h === 0) return two(rest);
    return a[h] + ' Hundred' + (rest ? ' and ' + two(rest) : '');
  };

  // Indian grouping: last 3 digits, then 2-digit groups for thousand, lakh, and all the rest as crore.
  const last3 = n % 1000; n = Math.floor(n / 1000);
  const thousand = n % 100; n = Math.floor(n / 100);
  const lakh = n % 100; n = Math.floor(n / 100);
  const crore = n; // everything above lakh — may be more than two digits (100 crore+)

  const parts: string[] = [];
  if (crore > 0) parts.push(three(crore) + ' Crore');
  if (lakh > 0) parts.push(two(lakh) + ' Lakh');
  if (thousand > 0) parts.push(two(thousand) + ' Thousand');
  if (last3 > 0) {
    if (last3 < 100 && parts.length > 0) parts.push('and ' + two(last3));
    else parts.push(three(last3));
  }

  const rupees = parts.join(' ').replace(/\s+/g, ' ').trim() || 'Zero';
  return sign + rupees + ' Rupees' + (paise > 0 ? ` and ${two(paise)} Paise` : '') + ' Only';
}

/** Fix 11 F2: "Indian Rupees One Thousand and Forty Paise Only" (the words printed on invoices; paise kept). */
export function amountInWordsINR(num: number): string {
  const w = numberToWordsINR(num);
  return 'Indian Rupees ' + w.replace(/ Rupees and /, ' and ').replace(/ Rupees Only$/, ' Only');
}

export {
  calculateGSTINCheckDigit,
  validateGSTIN,
  validatePAN,
  validateIEC,
  validateISO6346,
  validateSealNo,
  validateHSCode,
  validateSACCode,
  validateUNLOCODE,
  validateIFSC,
  validatePhoneIN,
  validateEmail,
  validateVesselIMO,
  validateVoyageNo,
  validateUNNumber,
  validateIMDGClass,
  validateContainerType,
  validateVGM,
  validateCBM,
  validateCurrency,
  formatDateToDisplay,
  formatDateToISO
} from './validators';


export function getShipmentStatusBadge(status: ShipmentStatus | string): {
  bg: string;
  text: string;
  border: string;
  label: string;
} {
  const key = String(status || '').trim().toLowerCase();
  switch (key) {
    case 'draft':
      return { bg: 'bg-zinc-800/80', text: 'text-zinc-300', border: 'border-zinc-700', label: 'Draft' };
    case 'booked':
      return { bg: 'bg-blue-950/60', text: 'text-blue-300', border: 'border-blue-800/60', label: 'Booked' };
    case 'pickup_scheduled':
      return { bg: 'bg-indigo-950/50', text: 'text-indigo-300', border: 'border-indigo-700/60', label: 'Empty picked up' };
    case 'at_cfs':
      return { bg: 'bg-amber-950/50', text: 'text-amber-300', border: 'border-amber-700/60', label: 'At CFS' };
    case 'customs_cleared':
      return { bg: 'bg-emerald-950/50', text: 'text-emerald-300', border: 'border-emerald-700/60', label: 'Customs LEO' };
    case 'at_port':
      return { bg: 'bg-cyan-950/50', text: 'text-cyan-300', border: 'border-cyan-700/60', label: 'At Port' };
    case 'loaded':
      return { bg: 'bg-indigo-950/50', text: 'text-indigo-300', border: 'border-indigo-700/60', label: 'Loaded' };
    case 'on_vessel':
      return { bg: 'bg-sky-950/60', text: 'text-sky-300', border: 'border-sky-600/70', label: 'On Vessel' };
    case 'sailed':
      return { bg: 'bg-teal-950/60', text: 'text-teal-300', border: 'border-teal-600/70', label: 'Sailed' };
    case 'transhipment':
      return { bg: 'bg-purple-950/60', text: 'text-purple-300', border: 'border-purple-600/70', label: 'Transhipment' };
    case 'discharged':
      return { bg: 'bg-amber-900/40', text: 'text-amber-200', border: 'border-amber-600/60', label: 'Discharged' };
    case 'destination_cfs':
      return { bg: 'bg-cyan-950/60', text: 'text-cyan-300', border: 'border-cyan-700/70', label: 'At Destination CFS' };
    case 'delivered':
      return { bg: 'bg-emerald-900/40', text: 'text-emerald-200', border: 'border-emerald-600/60', label: 'Delivered' };
    case 'delayed':
      return { bg: 'bg-red-950/60', text: 'text-red-300', border: 'border-red-700/70', label: 'Delayed' };
    case 'cancelled':
      return { bg: 'bg-zinc-900', text: 'text-zinc-400', border: 'border-zinc-800', label: 'Cancelled' };
    default:
      return { bg: 'bg-slate-800', text: 'text-slate-300', border: 'border-slate-700', label: key ? key.replace(/_/g, ' ') : String(status || '') };
  }
}
