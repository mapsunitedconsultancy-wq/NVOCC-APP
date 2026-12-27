import React from 'react';
import QRCode from 'qrcode';

/** The standard UPI payment link (NPCI): upi://pay?pa=<id>&pn=<payee>&cu=INR[&am=<amount>][&tn=<note>] */
export function buildUpiLink(upiId: string, payeeName: string, opts?: { amount?: number; note?: string }): string {
  const params = [`pa=${encodeURIComponent(upiId.trim())}`, `pn=${encodeURIComponent((payeeName || '').trim())}`, 'cu=INR'];
  if (opts?.amount && opts.amount > 0) params.push(`am=${opts.amount.toFixed(2)}`);
  if (opts?.note) params.push(`tn=${encodeURIComponent(opts.note.slice(0, 40))}`);
  return `upi://pay?${params.join('&')}`;
}

/**
 * A real, scannable UPI QR drawn as inline SVG (synchronous, so PDF capture always sees it).
 * Renders nothing when there is no UPI id: a company without UPI never prints a QR or "UPI: —".
 */
export const UpiQr: React.FC<{ upiId?: string; payeeName?: string; amount?: number; note?: string; size?: number; className?: string }> = ({
  upiId,
  payeeName,
  amount,
  note,
  size = 64,
  className,
}) => {
  const id = (upiId || '').trim();
  if (!id || !/^[\w.\-]{2,}@[A-Za-z][\w.\-]*$/.test(id)) return null;
  let qr: ReturnType<typeof QRCode.create>;
  try {
    qr = QRCode.create(buildUpiLink(id, payeeName || '', { amount, note }), { errorCorrectionLevel: 'M' });
  } catch {
    return null;
  }
  const n = qr.modules.size;
  const quiet = 2;
  const cells: string[] = [];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (qr.modules.data[y * n + x]) cells.push(`M${x + quiet},${y + quiet}h1v1h-1z`);
    }
  }
  return (
    <svg
      role="img"
      aria-label={`UPI QR for ${id}`}
      width={size}
      height={size}
      viewBox={`0 0 ${n + quiet * 2} ${n + quiet * 2}`}
      shapeRendering="crispEdges"
      className={className}
      style={{ background: '#fff' }}
    >
      <rect width="100%" height="100%" fill="#fff" />
      <path d={cells.join('')} fill="#000" />
    </svg>
  );
};

/**
 * Fix 10 D9: a QR of any text (the IRP signed-invoice QR string), drawn inline so PDF capture sees it.
 * Renders nothing when there is no text, so a company without an e-invoice QR never prints an empty box.
 */
export const TextQr: React.FC<{ text?: string; size?: number; className?: string; label?: string }> = ({ text, size = 64, className, label }) => {
  const t = (text || '').trim();
  if (!t) return null;
  let qr: ReturnType<typeof QRCode.create>;
  try { qr = QRCode.create(t, { errorCorrectionLevel: 'M' }); } catch { return null; }
  const n = qr.modules.size;
  const quiet = 2;
  const cells: string[] = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.modules.data[y * n + x]) cells.push(`M${x + quiet},${y + quiet}h1v1h-1z`);
  return (
    <svg role="img" aria-label={label || 'QR code'} width={size} height={size} viewBox={`0 0 ${n + quiet * 2} ${n + quiet * 2}`} shapeRendering="crispEdges" className={className} style={{ background: '#fff' }}>
      <rect width="100%" height="100%" fill="#fff" />
      <path d={cells.join('')} fill="#000" />
    </svg>
  );
};
