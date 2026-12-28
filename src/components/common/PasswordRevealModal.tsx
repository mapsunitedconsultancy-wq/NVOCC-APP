import { copyText, COPY_REFUSED } from '../../lib/copyText';
import React, { useState } from 'react';
import { KeyRound, Copy, Check, X, ShieldCheck } from 'lucide-react';

interface PasswordRevealModalProps {
  isOpen: boolean;
  onClose: () => void;
  email: string;
  password: string;
  /** What just happened, e.g. "Login created" or "Password reset". */
  heading?: string;
}

/**
 * Round 11a — shows a password ONCE, right after it is set or reset, with a copy button.
 * Passwords are never stored in plain text; the Super Admin hands this value to the staff member and closes it.
 */
export const PasswordRevealModal: React.FC<PasswordRevealModalProps> = ({
  isOpen,
  onClose,
  email,
  password,
  heading = 'Login Created',
}) => {
  const [copied, setCopied] = useState(false);
  const [note, setNote] = useState('');
  if (!isOpen) return null;

  const copy = async () => {
    if (!(await copyText(password))) { setNote(COPY_REFUSED); return; }
    setNote('');
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-2xl w-full max-w-md overflow-hidden shadow-2xl">
        <div className="p-4 bg-[#16263F] border-b border-[#1C2D4A] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-300">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#F4EFE6]">{heading}</h2>
              <p className="text-xs text-[#A8A299]">Shown once — copy it now and share it securely.</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-[#A8A299] hover:text-[#F4EFE6] hover:bg-[#0F1D33]">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-sm">
          <div>
            <span className="text-[11px] uppercase tracking-wider text-[#A8A299] block mb-1">Work Email</span>
            <div className="font-mono text-[#F4EFE6] bg-[#0A1628] border border-[#26395A] rounded-lg px-3 py-2 break-all">{email}</div>
          </div>
          <div>
            <span className="text-[11px] uppercase tracking-wider text-[#A8A299] block mb-1">Temporary Password</span>
            <div className="flex items-center gap-2">
              <div className="flex-1 font-mono text-[#E88B2A] font-bold bg-[#0A1628] border border-[#26395A] rounded-lg px-3 py-2 break-all flex items-center gap-2">
                <KeyRound className="w-4 h-4 shrink-0 opacity-70" />
                <span>{password}</span>
              </div>
              <button
                onClick={copy}
                className={`shrink-0 px-3 py-2 rounded-lg font-bold text-xs flex items-center gap-1.5 transition-colors ${
                  copied ? 'bg-emerald-600 text-white' : 'bg-[#E88B2A] text-[#0A1628] hover:bg-[#f0994a]'
                }`}
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            {note && <p role="alert" className="text-xs text-amber-300 mt-1">{note}</p>}
          </div>
          <p className="text-[11px] text-[#A8A299] leading-relaxed bg-[#0A1628] border border-[#26395A] rounded-lg p-2.5">
            This password is not saved anywhere in readable form. If it is lost, use "Reset Password" to set a new one.
          </p>
        </div>

        <div className="p-3 bg-[#16263F] border-t border-[#1C2D4A] flex justify-end">
          <button onClick={onClose} className="px-4 py-1.5 rounded-lg bg-[#E88B2A] text-[#0A1628] text-xs font-bold hover:bg-[#f0994a]">
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
