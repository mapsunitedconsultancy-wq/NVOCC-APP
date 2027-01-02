import React, { useState } from 'react';
import { personDisplayName, roleDisplayName } from '../../lib/userAdmin';
import { useApp } from '../../context/AppContext';
import { ApprovalRequest } from '../../types/v4Types';
import { suggestPassword } from '../../lib/userAdmin';
import { can, cannotReason, canDecideApproval } from '../../utils/rbac';
import { setOpenHint } from '../../lib/openHint';
import { PasswordRevealModal } from './PasswordRevealModal';
import {
  ShieldAlert,
  CheckCircle2,
  XCircle,
  Clock,
  User,
  AlertTriangle,
  X,
  FileText,
  DollarSign
} from 'lucide-react';

interface ApprovalQueueModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ApprovalQueueModal: React.FC<ApprovalQueueModalProps> = ({
  isOpen,
  onClose
}) => {
  const { approvalRequests, decideApprovalRequest, approveUserRequest, rejectUserRequest, vendorBills, approveVendorBill, disputeVendorBill, currentUser, users, showToast, setActiveView } = useApp();
  // Fix 11 F5: a dispute needs a reason
  const [disputeFor, setDisputeFor] = useState<string | null>(null);
  const [disputeText, setDisputeText] = useState('');
  // B7: when the company has no active Finance user, Super Admin may decide a "Requires FINANCE" request.
  const hasActiveFinanceUser = (users || []).some(u => u.role === 'finance' && u.status === 'active');

  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [userPw, setUserPw] = useState<Record<string, string>>({});
  const [revealPw, setRevealPw] = useState<{ email: string; password: string } | null>(null);
  const [filterRole, setFilterRole] = useState<'ALL' | 'MINE'>('MINE');

  if (!isOpen) return null;

  // Fix 16 2.3: one rule (canDecideApproval) for the list, the buttons and AppContext; a rate request needs
  // "Approve a rate request" and is never decided by the person who asked
  const mayDecide = (req: ApprovalRequest) => canDecideApproval(currentUser, req, { hasActiveFinanceUser });
  const whyNot = (req: ApprovalRequest): string => {
    if (req.entityType !== 'RATE_REQUEST') return cannotReason(currentUser, 'approval.decide', { approverRole: req.requiredRole, hasActiveFinanceUser });
    if (mayDecide(req)) return '';
    return can(currentUser, 'rates.approve') ? 'Nobody approves their own rate request' : 'Needs the right "Approve a rate request"';
  };
  const relevantRequests = approvalRequests.filter(req => {
    if (filterRole === 'MINE') {
      // Fix 11 G2: "mine" = the requests this login may decide (the same rule as the Approve button)
      return mayDecide(req);
    }
    return true;
  });

  const handleDecide = (req: ApprovalRequest, status: 'Approved' | 'Rejected') => {
    // Fix 9 (A7): one rule decides who may approve (a "Requires FINANCE" request is Finance only, also for a Super Admin)
    if (!mayDecide(req)) {
      showToast('error', 'You cannot approve this', `${req.ruleTitle}: ${whyNot(req)}.`);
      return;
    }
    if (req.entityType === 'RATE_REQUEST' && status === 'Rejected' && !(decisionNotes[req.id] || '').trim()) {
      showToast('error', 'Type the reason', 'A rejected rate request needs the reason (the person who asked sees it).');
      return;
    }
    const notes = decisionNotes[req.id] || (status === 'Approved' ? 'Authorized per policy' : 'Rejected due to credit/pricing parameters');
    decideApprovalRequest(req.id, status, notes);
  };

  const handleUserRequest = async (req: ApprovalRequest, status: 'Approved' | 'Rejected') => {
    if (!can(currentUser, 'users.manage')) {
      showToast('error', 'Not allowed', cannotReason(currentUser, 'users.manage') || 'Only a user who manages users can decide a new-user request.');
      return;
    }
    if (status === 'Rejected') {
      rejectUserRequest(req.id, decisionNotes[req.id] || 'Rejected by Super Admin.');
      return;
    }
    const res = await approveUserRequest(req.id, userPw[req.id] || '');
    if (res.ok) {
      setUserPw(prev => ({ ...prev, [req.id]: '' }));
      if (res.loginCreated && res.password) {
        setRevealPw({ email: req.requestedUser?.email || '', password: res.password });
      }
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
      <div className="bg-[#0F1D33] border border-[#26395A] rounded-2xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Top Header */}
        <div className="p-4 sm:p-5 bg-[#16263F] border-b border-[#1C2D4A] flex justify-between items-center">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#F4EFE6] flex items-center gap-2">
                <span>Approvals</span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-950 text-amber-300 font-mono font-bold border border-amber-800">
                  {approvalRequests.filter(r => r.status === 'Pending').length} Pending
                </span>
              </h2>
              <p className="text-xs text-[#A8A299]">
                Authorized role: <strong className="text-[#E88B2A] uppercase">{roleDisplayName(currentUser.role)}</strong> ({personDisplayName(currentUser.name, currentUser.email)})
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            aria-label="Close"
            data-approval-close
            className="p-1.5 rounded-lg text-[#A8A299] hover:text-[#F4EFE6] hover:bg-[#0F1D33]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Filter Bar */}
        <div className="px-5 py-2.5 bg-[#0A1628] border-b border-[#1C2D4A] flex items-center justify-between text-xs">
          <div className="flex gap-2">
            <button
              onClick={() => setFilterRole('MINE')}
              className={`px-3 py-1 rounded-md font-semibold transition-colors ${
                filterRole === 'MINE' ? 'bg-[#E88B2A] text-[#0A1628]' : 'text-[#A8A299] hover:text-[#F4EFE6]'
              }`}
            >
              Actionable by My Role
            </button>
            <button
              onClick={() => setFilterRole('ALL')}
              className={`px-3 py-1 rounded-md font-semibold transition-colors ${
                filterRole === 'ALL' ? 'bg-[#E88B2A] text-[#0A1628]' : 'text-[#A8A299] hover:text-[#F4EFE6]'
              }`}
            >
              All Requests ({approvalRequests.length})
            </button>
          </div>
          <span className="text-[#A8A299] text-[11px]">Audit trail recorded append-only</span>
        </div>

        {/* Requests List */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-3 flex-1 text-xs">
          {/* Round 11c fix 2 (Part 2.4): vendor bills awaiting approval surface here so
              Finance / Super Admin can act on them from the same queue. */}
          {(() => {
            const canActOnBill = can(currentUser, 'vendorBill.approve'); // Fix 11 F5 / G2
            const pendingBills = (vendorBills || []).filter(b => b.status === 'Pending Approval');
            if (pendingBills.length === 0) return null;
            return (
              <div className="rounded-xl border border-amber-800/40 bg-amber-950/20 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-amber-300 uppercase tracking-wider flex items-center gap-2">
                    <DollarSign className="w-4 h-4" />
                    Vendor Bills Pending Approval ({pendingBills.length})
                  </h3>
                  <span className="text-[10px] text-amber-300/70 font-mono">Requires FINANCE / SUPER ADMIN</span>
                </div>
                <div className="space-y-2">
                  {pendingBills.map(b => (
                    <div key={b.id} className="p-3 rounded-lg bg-[#16263F] border border-[#26395A] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-[#E88B2A] font-mono text-xs truncate">{b.billNumber}</span>
                          <span className="text-[10px] text-[#A8A299] font-mono">{b.costCategory}</span>
                        </div>
                        <div className="text-[11px] text-[#F4EFE6] truncate">
                          {b.vendorName} · {b.shipmentId || '—'}
                        </div>
                        <div className="text-[10px] text-[#A8A299] font-mono">
                          ₹{(b.totalAmountINR || 0).toLocaleString('en-IN')}
                        </div>
                      </div>
                      {canActOnBill ? (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => { approveVendorBill(b.id); }}
                            className="px-2.5 py-1 rounded text-[11px] font-bold bg-emerald-700 hover:bg-emerald-600 text-white"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => { setDisputeFor(b.id); setDisputeText(''); }}
                            className="px-2.5 py-1 rounded text-[11px] font-bold bg-rose-800 hover:bg-rose-700 text-white"
                          >
                            Dispute
                          </button>
                          <button
                            type="button"
                            onClick={() => { setActiveView('payables'); onClose(); }}
                            className="px-2.5 py-1 rounded text-[11px] text-[#A8A299] hover:text-[#F4EFE6] border border-[#26395A]"
                          >
                            Open
                          </button>
                        </div>
                      ) : null}
                      {canActOnBill && disputeFor === b.id ? (
                        <div className="flex items-center gap-1.5 w-full sm:w-auto" data-vb-dispute-box>
                          <input value={disputeText} onChange={e => setDisputeText(e.target.value)} placeholder="What is wrong with this bill?" className="flex-1 min-w-[180px] bg-[#0F1D33] border border-[#26395A] rounded px-2 py-1 text-[11px] text-[#F4EFE6]" />
                          <button type="button" disabled={!disputeText.trim()} onClick={() => { if (disputeVendorBill(b.id, disputeText)) setDisputeFor(null); }} className="px-2.5 py-1 rounded text-[11px] font-bold bg-rose-800 text-white disabled:opacity-40">Mark disputed</button>
                        </div>
                      ) : !canActOnBill ? (
                        <span className="text-[10px] text-[#A8A299] shrink-0" title={cannotReason(currentUser, 'vendorBill.approve') || undefined}>Waiting on Finance</span>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}
          {relevantRequests.map(req => (
            <div
              key={req.id}
              className={`p-4 rounded-xl border transition-all ${
                req.status === 'Pending'
                  ? 'bg-[#16263F] border-[#26395A]'
                  : req.status === 'Approved'
                  ? 'bg-emerald-950/20 border-emerald-800/40 opacity-75'
                  : 'bg-rose-950/20 border-rose-800/40 opacity-75'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-[#26395A]">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-[#F4EFE6] text-sm">{req.ruleTitle}</span>
                    <span className={`px-2 py-0.2 rounded text-[10px] font-bold uppercase ${
                      req.status === 'Pending'
                        ? 'bg-amber-950 text-amber-300 border border-amber-800'
                        : req.status === 'Approved'
                        ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                        : 'bg-rose-950 text-rose-300 border border-rose-800'
                    }`}>
                      {req.status}
                    </span>
                    <span className="px-2 py-0.2 rounded text-[10px] font-mono text-[#A8A299] bg-[#0A1628] border border-[#26395A]">
                      {req.entityType === 'RATE_REQUEST' ? 'Requires HQ (Approve a rate request)' : `Requires ${req.requiredRole.toUpperCase()}`}
                    </span>
                  </div>
                  <span className="text-xs text-[#E88B2A] font-semibold block mt-0.5 font-mono">
                    {req.entityReference}
                  </span>
                </div>

                <div className="text-right text-[11px] text-[#A8A299]">
                  <span>Requested by <strong>{req.requestedBy}</strong></span>
                  <span className="block font-mono">{req.requestedAt}</span>
                </div>
              </div>

              <div className="py-2.5">
                <span className="text-[#A8A299] block font-semibold mb-0.5">Reason:</span>
                <p className="text-[#F4EFE6] leading-relaxed bg-[#0A1628] p-2.5 rounded-lg border border-[#26395A]">
                  {req.reason}
                </p>
              </div>

              {req.status === 'Pending' && req.entityType === 'USER_REQUEST' ? (
                <div className="pt-2 flex flex-col gap-2">
                  <span className="text-[11px] text-[#A8A299]">Approving creates the login and sets this password (shown once). Only a Super Admin can decide.</span>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex-1 flex gap-2">
                      <input
                        type="text"
                        placeholder="Set password (min 8 characters)"
                        value={userPw[req.id] || ''}
                        onChange={e => setUserPw({ ...userPw, [req.id]: e.target.value })}
                        className="flex-1 bg-[#0A1628] border border-[#26395A] rounded-lg px-3 py-1.5 text-xs text-[#F4EFE6] font-mono placeholder-[#6E6A64]"
                      />
                      <button
                        onClick={() => setUserPw({ ...userPw, [req.id]: suggestPassword(12) })}
                        className="px-2.5 py-1.5 rounded-lg bg-[#16263F] border border-[#26395A] text-[10px] text-[#A8A299] hover:text-[#F4EFE6] font-semibold"
                      >
                        Generate
                      </button>
                    </div>
                    <div className="flex items-center gap-2 self-end sm:self-auto">
                      <button
                        onClick={() => handleUserRequest(req, 'Rejected')}
                        className="px-3.5 py-1.5 rounded-lg bg-rose-950 hover:bg-rose-900 border border-rose-800 text-rose-300 font-bold text-xs transition-colors"
                      >
                        Reject
                      </button>
                      <button
                        onClick={() => handleUserRequest(req, 'Approved')}
                        disabled={!can(currentUser, 'users.manage')}
                        title={cannotReason(currentUser, 'users.manage') || undefined}
                        className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs transition-colors shadow-sm disabled:opacity-50"
                      >
                        Approve &amp; Create Login
                      </button>
                    </div>
                  </div>
                </div>
              ) : req.status === 'Pending' ? (
                <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <input
                    type="text"
                    placeholder="Your note or reason..."
                    value={decisionNotes[req.id] || ''}
                    onChange={e => setDecisionNotes({ ...decisionNotes, [req.id]: e.target.value })}
                    className="flex-1 bg-[#0A1628] border border-[#26395A] rounded-lg px-3 py-1.5 text-xs text-[#F4EFE6] placeholder-[#6E6A64]"
                  />
                  <div className="flex items-center gap-2 self-end sm:self-auto">
                    {req.entityType === 'RATE_REQUEST' && (
                      <button
                        type="button"
                        data-open-rate-request
                        onClick={() => { setOpenHint('rate_requests', req.entityId); setActiveView('rate_requests'); onClose(); }}
                        className="px-2.5 py-1.5 rounded-lg text-[11px] text-[#A8A299] hover:text-[#F4EFE6] border border-[#26395A]"
                        title="Open the request to change a line's rate or counter"
                      >
                        Open request
                      </button>
                    )}
                    {whyNot(req) && (
                      <span className="text-[10px] text-amber-300" data-approval-why>{whyNot(req)}</span>
                    )}
                    <button
                      onClick={() => handleDecide(req, 'Rejected')}
                      disabled={!mayDecide(req)}
                      title={whyNot(req) || undefined}
                      className="px-3.5 py-1.5 rounded-lg bg-rose-950 hover:bg-rose-900 border border-rose-800 text-rose-300 font-bold text-xs transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      Reject
                    </button>
                    <button
                      onClick={() => handleDecide(req, 'Approved')}
                      disabled={!mayDecide(req)}
                      title={whyNot(req) || undefined}
                      className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs transition-colors shadow-sm disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      Approve &amp; Release
                    </button>
                  </div>
                </div>
              ) : (
                <div className="pt-2 text-[11px] text-[#A8A299] flex justify-between">
                  <span>Decided by: <strong>{req.decidedBy}</strong> on {req.decidedAt}</span>
                  <span className="italic">{req.decisionNotes}</span>
                </div>
              )}
            </div>
          ))}

          {relevantRequests.length === 0 && (vendorBills || []).filter(b => b.status === 'Pending Approval').length === 0 && (
            <div className="p-8 text-center text-[#A8A299]">
              No approval requests pending in your queue.
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-3 bg-[#16263F] border-t border-[#1C2D4A] flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-[#0F1D33] text-xs font-semibold text-[#F4EFE6] hover:bg-[#1D3251]"
          >
            Close
          </button>
        </div>
      </div>

      <PasswordRevealModal
        isOpen={!!revealPw}
        onClose={() => setRevealPw(null)}
        email={revealPw?.email || ''}
        password={revealPw?.password || ''}
        heading="Login Created"
      />
    </div>
  );
};
