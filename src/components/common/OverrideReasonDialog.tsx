import React, { useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { evaluateMblOverride } from '../../lib/mblForm';

/**
 * Round 11c (C11): the in-app replacement for the browser "Enter Director Override Reason" prompt.
 * It lists the open issues, checks the role (only a Director / Super Admin), requires a reason and hands the reason back.
 * The caller saves it to the Audit Log together with the action.
 */
export interface OverrideReasonDialogProps {
  open: boolean;
  title: string;
  issues: string[];
  actionLabel: string;
  /** Fix 11 G2: from can(user, action) by the caller, never a role name */
  allowed: boolean;
  /** what a user without the permission is told */
  deniedText?: string;
  reasonLabel?: string;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}

export const OverrideReasonDialog: React.FC<OverrideReasonDialogProps> = ({ open, title, issues, actionLabel, allowed, deniedText, reasonLabel, onConfirm, onCancel }) => {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { if (open) { setReason(''); setError(''); } }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);
  if (!open) return null;
  const denied = deniedText || 'Your role cannot override this. Please fix the issue, or ask a Director (Super Admin).';
  const submit = () => {
    const check = evaluateMblOverride(allowed, reason, denied);
    if (!check.ok) { setError(check.error || ''); return; }
    onConfirm(reason.trim());
  };
  return (
    <div className="fixed inset-0 z-[70] bg-black/80 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={title} data-override-dialog>
      <div className="w-full max-w-md bg-[#0F1D33] border border-[#26395A] rounded-2xl shadow-2xl p-5 space-y-3 text-xs">
        <div className="flex items-center gap-2 text-amber-300 font-bold text-sm">
          <ShieldAlert className="w-4 h-4" /> {title}
        </div>
        <ul className="list-disc pl-5 space-y-0.5 text-[#F4EFE6]">
          {issues.map((i, k) => <li key={k}>{i}</li>)}
        </ul>
        {allowed ? (
          <>
            <label className="block text-[#A8A299] font-semibold">{reasonLabel || 'Override reason (saved in the Audit Log)'}</label>
            <textarea
              value={reason}
              onChange={e => { setReason(e.target.value); setError(''); }}
              rows={3}
              className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]"
              placeholder="Why is it safe to continue?"
            />
          </>
        ) : (
          <p className="text-rose-300 font-semibold">{denied}</p>
        )}
        {error && <p className="text-rose-300 font-semibold">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onCancel} className="px-3 py-1.5 rounded-lg text-[#A8A299] hover:text-[#F4EFE6] font-semibold">{allowed ? 'Cancel' : 'Close'}</button>
          {allowed && (
            <button type="button" onClick={submit} className="px-3.5 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold">{actionLabel}</button>
          )}
        </div>
      </div>
    </div>
  );
};
