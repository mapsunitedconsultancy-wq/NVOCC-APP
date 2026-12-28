import React from 'react';
import { AlertTriangle } from 'lucide-react';

/**
 * Round 11c fix 4: the app's own confirm dialog (replaces the browser's confirm box). It asks once, names what will happen,
 * and can carry extra content (for example a list to pick a role from). `confirmDisabled` keeps the button off until the
 * extra choice is made.
 */
export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  confirmDisabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children?: React.ReactNode;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open, title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', tone = 'primary', confirmDisabled, onConfirm, onCancel, children,
}) => {
  if (!open) return null;
  const confirmClass = tone === 'danger'
    ? 'bg-rose-600 hover:bg-rose-500 text-white'
    : 'bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628]';
  return (
    <div className="fixed inset-0 z-[120] bg-black/80 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={title} data-confirm-dialog>
      <div className="w-full max-w-md bg-[#0F1D33] border border-[#26395A] rounded-2xl shadow-2xl p-5 space-y-3 text-xs">
        <div className={`flex items-center gap-2 font-bold text-sm ${tone === 'danger' ? 'text-rose-300' : 'text-amber-300'}`}>
          <AlertTriangle className="w-4 h-4" /> {title}
        </div>
        {message && <div className="text-[#F4EFE6] leading-relaxed">{message}</div>}
        {children}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onCancel} className="px-3 py-1.5 rounded-lg text-[#A8A299] hover:text-[#F4EFE6] font-semibold">{cancelLabel}</button>
          <button type="button" onClick={onConfirm} disabled={confirmDisabled} data-confirm-ok className={`px-3.5 py-1.5 rounded-lg font-bold disabled:opacity-50 ${confirmClass}`}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
};
