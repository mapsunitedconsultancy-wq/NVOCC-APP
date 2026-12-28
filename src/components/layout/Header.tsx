import React, { useState, useRef, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { UserRole } from '../../types';
import {
  Search,
  Bell,
  Sun,
  Moon,
  Plus,
  Ship,
  FileText,
  FileCheck,
  DollarSign,
  AlertTriangle,
  ChevronDown,
  Shield,
  ShieldAlert,
  UserCheck,
  Menu,
  User,
  Settings,
  SlidersHorizontal,
  LogOut,
  Clock
} from 'lucide-react';

import { openAsk } from '../common/AskHost';
import { NotificationsCenter } from '../common/NotificationsCenter';
import { isNewTenantWorkspace } from '../../lib/tenantWorkspace';
import { buildAlerts } from '../../lib/alertsView';
import { getToday } from '../../lib/time';
import { getSystemDate, formatDateStandard, formatSystemTime } from '../../utils/systemClock';
import { canAccessModule, canOpenApprovals, isCustomerLogin } from '../../utils/rbac';
import { personDisplayName, roleText } from '../../lib/userAdmin';

interface HeaderProps {
  onOpenNewShipment: () => void;
  onOpenNewHbl: () => void;
  onOpenNewDo?: () => void;
  onOpenNewInvoice: () => void;
  onOpenSearch?: () => void;
  onToggleMobileMenu?: () => void;
  onOpenApprovals?: () => void;
  onOpenAccountSettings?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  onOpenNewShipment,
  onOpenNewHbl,
  onOpenNewDo,
  onOpenNewInvoice,
  onOpenSearch,
  onToggleMobileMenu,
  onOpenApprovals,
  onOpenAccountSettings
}) => {
  const {
    currentUser,
    switchUserRole,
    canSwitchRoles,
    theme,
    toggleTheme,
    density,
    toggleDensity,
    universalSearch,
    setUniversalSearch,
    shipments,
    invoices,
    auditLogs,
    approvalRequests,
    activeView,
    viewParam,
    setActiveView,
    setViewParam,
    logout,
    customRoles,
    workspaceSaveState,
    retryWorkspaceSave,
    dataNotice,
    dismissDataNotice,
    retryDataNotice
  } = useApp();

  // The dot on the bell shows only when there is a real alert to read
  const alertCount = buildAlerts({ shipments, invoices, auditLogs, now: getSystemDate(), today: getToday() }).length;
  const pendingApprovalsCount = approvalRequests ? approvalRequests.filter(r => r.status === 'Pending').length : 0;

  const [showRoleMenu, setShowRoleMenu] = useState(false);
  const [showAccountMenu, setShowAccountMenu] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showSearchResults, setShowSearchResults] = useState(false);
  const [liveNow, setLiveNow] = useState<Date>(() => getSystemDate());

  useEffect(() => {
    const clockTimer = setInterval(() => {
      setLiveNow(getSystemDate());
    }, 1000);
    return () => clearInterval(clockTimer);
  }, []);

  const searchRef = useRef<HTMLDivElement>(null);
  const roleRef = useRef<HTMLDivElement>(null);
  const accountRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);

  // Alerts panel: close it when the user opens another screen, presses Escape, or clicks anywhere outside it
  useEffect(() => {
    setShowNotifications(false);
  }, [activeView, viewParam]);

  useEffect(() => {
    if (!showNotifications) return;
    const onMouseDown = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) setShowNotifications(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowNotifications(false);
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [showNotifications]);

  // Close popups on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setShowSearchResults(false);
      }
      if (roleRef.current && !roleRef.current.contains(e.target as Node)) {
        setShowRoleMenu(false);
      }
      if (accountRef.current && !accountRef.current.contains(e.target as Node)) {
        setShowAccountMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Filter search results
  const searchResults = universalSearch.trim()
    ? shipments.filter(s =>
        s.id.toLowerCase().includes(universalSearch.toLowerCase()) ||
        s.shipperName.toLowerCase().includes(universalSearch.toLowerCase()) ||
        s.consigneeName.toLowerCase().includes(universalSearch.toLowerCase()) ||
        s.vesselName.toLowerCase().includes(universalSearch.toLowerCase()) ||
        s.containers.some(c => c.containerNumber.toLowerCase().includes(universalSearch.toLowerCase())) ||
        (s.hblNo && s.hblNo.toLowerCase().includes(universalSearch.toLowerCase()))
      ).slice(0, 5)
    : [];

  const roles: { role: UserRole; label: string; desc: string }[] = [
    { role: 'super_admin', label: 'Super Admin', desc: 'Full system, approvals & financial control' },
    { role: 'operations', label: 'Operations', desc: 'Shipments, HBLs, manifests & container ops' },
    { role: 'finance', label: 'Finance', desc: 'Tax invoices, agent ledgers & payments' },
    { role: 'sales', label: 'Sales', desc: 'Quotes, tariffs, CRM & commercial pipeline' },
    { role: 'customer', label: 'Customer', // Fix 11 I2: no sample customer name in the role switcher
      desc: 'External shipper self-service portal' }
  ];

  return (
    <div className="sticky top-0 z-30 shrink-0">
      <header className="min-h-14 py-1.5 border-b border-[#1C2D4A] bg-[#0A1628]/95 backdrop-blur-md px-3 sm:px-5 flex items-center justify-between gap-2 overflow-x-clip">
        {/* Left: Mobile Navigation Trigger only (Branding maintained exclusively on sidebar) */}
        <div className="flex items-center gap-2 shrink-0">
          {onToggleMobileMenu && (
            <button
              onClick={onToggleMobileMenu}
              className="lg:hidden p-1.5 rounded-lg text-[#A8A299] hover:text-[#F4EFE6] hover:bg-[#16263F] -ml-1 transition-colors cursor-pointer"
              title="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Middle: search everything (Ctrl+K); a Customer login has its own list in the portal */}
        {!isCustomerLogin(currentUser) && <div 
          onClick={() => onOpenSearch ? onOpenSearch() : setShowSearchResults(true)}
          className="relative flex-1 min-w-0 max-w-xs xl:max-w-md mx-1.5 hidden md:block cursor-pointer group"
        >
          <div className="relative">
            <Search className="w-4 h-4 text-[#A8A299] group-hover:text-[#E88B2A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none transition-colors" />
            <input
              type="text"
              readOnly
              onClick={() => onOpenSearch && onOpenSearch()}
              placeholder="Search a job, BL, container, invoice, customer..."
              className="w-full bg-[#0F1D33] border border-[#26395A] group-hover:border-[#E88B2A]/60 rounded-lg pl-9 pr-14 py-1.5 text-xs text-[#F4EFE6] placeholder-[#6E6A64] cursor-pointer transition-colors shadow-inner"
            />
            <kbd className="absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-[#A8A299] bg-[#16263F] border border-[#26395A] rounded pointer-events-none">
              Ctrl K
            </kbd>
          </div>
        </div>}

      {/* Right Controls: Role Switcher, Quick Actions, Alerts, Theme, User */}
      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 shrink-0">
        {/* Fix 14 N1: the same search on a phone, full screen */}
        {!isCustomerLogin(currentUser) && onOpenSearch && (
          <button type="button" data-phone-search onClick={onOpenSearch} aria-label="Search" title="Search everything" className="md:hidden w-10 h-10 flex items-center justify-center rounded-lg text-[#A8A299] hover:text-[#F4EFE6] hover:bg-[#16263F]">
            <Search className="w-5 h-5" />
          </button>
        )}
        {/* Fast Action Buttons (Desktop) — strictly filtered by active role */}
        {!isCustomerLogin(currentUser) && (
        <div className="hidden lg:flex items-center gap-1.5 mr-1">
          {canAccessModule(currentUser.role, 'shipments') && (
            <button
              onClick={onOpenNewShipment}
              className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] transition-all shadow-sm shadow-[#E88B2A]/20 whitespace-nowrap"
              title="Shortcut: ⌘N"
            >
              <Plus className="w-3.5 h-3.5 stroke-[3]" />
              <span>Shipment</span>
            </button>
          )}
          {canAccessModule(currentUser.role, 'hbl') && (
            <button
              onClick={onOpenNewHbl}
              className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] border border-[#26395A] transition-colors whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5 text-[#E88B2A]" />
              <span>HBL</span>
            </button>
          )}
          {onOpenNewDo && canAccessModule(currentUser.role, 'delivery_orders') && (
            <button
              onClick={onOpenNewDo}
              className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] border border-[#26395A] transition-colors whitespace-nowrap"
              title="Create & Issue Delivery Order"
            >
              <FileCheck className="w-3.5 h-3.5 text-teal-400" />
              <span>DO</span>
            </button>
          )}
          {canAccessModule(currentUser.role, 'invoicing') && (
            <button
              onClick={onOpenNewInvoice}
              className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded bg-[#16263F] hover:bg-[#1D3251] text-[#F4EFE6] border border-[#26395A] transition-colors whitespace-nowrap"
            >
              <DollarSign className="w-3.5 h-3.5 text-emerald-400" />
              <span>Invoice</span>
            </button>
          )}
        </div>
        )}

        {/* Live System Clock Pill (Asia/Kolkata IST) */}
        <div
          className="hidden xl:flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono font-semibold rounded-lg bg-[#16263F] border border-[#26395A] text-[#F4EFE6] shrink-0 whitespace-nowrap"
          title="Live System Date & Time (IST / Asia-Kolkata)"
        >
          <Clock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>{formatDateStandard(liveNow)}</span>
          <span className="text-[#6E6A64]">•</span>
          <span className="text-emerald-400 tabular-nums">{formatSystemTime(liveNow, true)} IST</span>
        </div>

        {/* Role Switcher Pill (Locked to authenticated Super Admin only — RB1) */}
        {canSwitchRoles && (
        <div ref={roleRef} className="relative">
          <button
            onClick={() => setShowRoleMenu(!showRoleMenu)}
            className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg bg-[#16263F] border border-[#26395A] hover:border-[#E88B2A]/50 transition-colors"
            title="Switch Active Workspace Role (RBAC)"
          >
            <Shield className="w-3.5 h-3.5 text-[#E88B2A]" />
            <span className="capitalize font-semibold text-[#F4EFE6] hidden md:inline">
              {roleText(currentUser.role, customRoles)}
            </span>
            <ChevronDown className="w-3.5 h-3.5 text-[#A8A299]" />
          </button>

          {showRoleMenu && (
            <div className="absolute right-0 mt-2 w-72 bg-[#0F1D33] border border-[#26395A] rounded-xl shadow-2xl p-2 z-50 animate-in fade-in zoom-in-95 duration-100">
              <div className="px-3 py-2 border-b border-[#1C2D4A] mb-1">
                <span className="text-[10px] font-bold text-[#A8A299] uppercase tracking-wider">
                  Role-Based Access Control (RBAC)
                </span>
                <p className="text-[11px] text-[#F4EFE6] font-medium mt-0.5">Switch active workspace role:</p>
              </div>
              <div className="space-y-1">
                {roles.map(r => (
                  <button
                    key={r.role}
                    onClick={() => {
                      switchUserRole(r.role);
                      setShowRoleMenu(false);
                      if (isCustomerLogin(r.role)) {
                        setActiveView('customer_portal');
                      }
                    }}
                    className={`w-full text-left p-2 rounded-lg text-xs transition-colors flex items-start gap-2.5 ${
                      currentUser.role === r.role
                        ? 'bg-[#E88B2A]/15 text-[#E88B2A] border border-[#E88B2A]/30'
                        : 'hover:bg-[#16263F] text-slate-300'
                    }`}
                  >
                    <UserCheck className={`w-4 h-4 shrink-0 mt-0.5 ${currentUser.role === r.role ? 'text-[#E88B2A]' : 'text-[#6E6A64]'}`} />
                    <div>
                      <div className="font-semibold text-[#F4EFE6]">{r.label}</div>
                      <div className="text-[10px] text-[#A8A299]">{r.desc}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        )}

        {/* Fix 11 B8: is the company data saved? Never silent. */}
        {!isCustomerLogin(currentUser) && (
          workspaceSaveState.state === 'unsaved' ? (
            <button
              type="button"
              data-save-pill="unsaved"
              onClick={retryWorkspaceSave}
              title={`Not saved: ${workspaceSaveState.reason}. Click to try again now.`}
              className="flex items-center gap-1 px-2 py-1 text-[10px] font-semibold rounded-lg bg-rose-950 border border-rose-700 text-rose-200 max-w-[16rem]"
            >
              <span className="truncate">Not saved: {workspaceSaveState.reason}</span>
              <span className="shrink-0 underline">— Retry</span>
            </button>
          ) : (
            <span
              data-save-pill={workspaceSaveState.state}
              title={workspaceSaveState.state === 'saving' ? 'Your changes are being saved for your company' : 'Everything is saved for your company'}
              className={`hidden sm:inline-flex items-center px-2 py-1 text-[10px] font-semibold rounded-lg border ${workspaceSaveState.state === 'saving' ? 'bg-[#16263F] border-[#26395A] text-amber-300' : 'bg-[#16263F] border-[#26395A] text-emerald-300'}`}
            >
              {workspaceSaveState.state === 'saving' ? 'Saving…' : 'Saved'}
            </span>
          )
        )}

        {/* Fix 14 S9 / X3: something could not be read or recorded. The data on screen is kept; this says what is
            missing. Amber, not red: nothing of the person's own work is lost. */}
        {!isCustomerLogin(currentUser) && dataNotice && (
          <span
            data-data-notice="1"
            title={dataNotice.message}
            className="flex items-center gap-1 px-2 py-1 text-[10px] font-semibold rounded-lg bg-amber-950 border border-amber-700 text-amber-200 max-w-[18rem]"
          >
            <span className="truncate">{dataNotice.message}</span>
            {dataNotice.retryable && (
              <button type="button" onClick={retryDataNotice} className="shrink-0 underline" aria-label="Try again now">
                Retry
              </button>
            )}
            <button
              type="button"
              onClick={dismissDataNotice}
              className="shrink-0 px-1 leading-none"
              aria-label="Hide this message"
              title="Hide this message"
            >
              &times;
            </button>
          </span>
        )}

        {/* Fix 13 G5: Ask NVOCC Pro (staff only; on a phone it is also in the menu) */}
        {!isCustomerLogin(currentUser) && (
          <button
            type="button"
            onClick={openAsk}
            data-ask-button
            title="Ask about your jobs, boxes and money"
            className="hidden sm:flex items-center px-2.5 py-1 text-xs font-semibold rounded-lg bg-[#16263F] border border-[#26395A] hover:border-[#E88B2A]/60 hover:bg-[#1D3251] text-[#F4EFE6] transition-colors"
          >
            Ask
          </button>
        )}

        {/* Approvals queue. Fix 11 G2: shown to every staff login; usable by anyone who can decide a request
            (can(), so a custom role with "Approve / reject requests" ticked uses it); disabled with the reason otherwise */}
        {onOpenApprovals && !isCustomerLogin(currentUser) && (
          <button
            onClick={() => { if (canOpenApprovals(currentUser)) onOpenApprovals(); }}
            disabled={!canOpenApprovals(currentUser)}
            data-approvals-button
            className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg bg-[#16263F] border border-[#26395A] hover:border-amber-500/50 hover:bg-[#1D3251] text-[#F4EFE6] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            title={canOpenApprovals(currentUser) ? 'Approvals queue' : 'Your role cannot decide approval requests (Settings > Roles > Actions: "Approve / reject requests")'}
          >
            <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden md:inline font-semibold">Approvals</span>
            {pendingApprovalsCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-amber-950 text-amber-300 font-mono text-[10px] font-bold border border-amber-800">
                {pendingApprovalsCount}
              </span>
            )}
          </button>
        )}

        {/* Notifications Alert Dropdown */}
        <div className="relative" ref={notifRef}>
          <button
            onClick={() => setShowNotifications(!showNotifications)}
            className="p-2 rounded-lg text-[#A8A299] hover:text-[#F4EFE6] hover:bg-[#16263F] relative transition-colors"
            title="Operational Alerts"
          >
            <Bell className="w-4 h-4" />
            {alertCount > 0 && <span data-alert-dot className="absolute top-1 right-1 w-2 h-2 rounded-full bg-[#E88B2A]"></span>}
          </button>

          <NotificationsCenter
            isOpen={showNotifications}
            onClose={() => setShowNotifications(false)}
          />
        </div>

        {/* Theme Toggle Active Switcher */}
        <button
          onClick={toggleTheme}
          data-testid="theme-toggle"
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[#A8A299] hover:text-[#F4EFE6] bg-[#16263F]/70 hover:bg-[#16263F] border border-[#26395A] transition-all"
          title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} Mode`}
        >
          {theme === 'dark' ? (
            <>
              <Sun className="w-4 h-4 text-amber-400" />
              <span className="text-[11px] font-semibold text-[#F4EFE6] hidden sm:inline">Light</span>
            </>
          ) : (
            <>
              <Moon className="w-4 h-4 text-indigo-500" />
              <span className="text-[11px] font-semibold text-[#0F172A] hidden sm:inline">Dark</span>
            </>
          )}
        </button>

        {/* Top-Right User Account & Settings Section */}
        <div ref={accountRef} className="relative pl-1 border-l border-[#1C2D4A]">
          <button
            onClick={() => setShowAccountMenu(prev => !prev)}
            className="flex items-center gap-2 p-1 pl-2 rounded-xl bg-[#122038] hover:bg-[#182B4B] border border-[#20365B] hover:border-[#E88B2A]/50 transition-all cursor-pointer group select-none"
            title="Open Account Menu & Settings"
          >
            <div className="text-right hidden sm:block">
              <div className="text-xs font-bold text-[#F4EFE6] leading-tight group-hover:text-[#E88B2A] transition-colors truncate max-w-[125px]">
                {personDisplayName(currentUser.name, currentUser.email)}
              </div>
              <div className="text-[10px] text-[#A8A299] font-medium capitalize truncate max-w-[125px]">
                {roleText(currentUser.role, customRoles)}
              </div>
            </div>

            <div className="relative">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#E88B2A] to-[#B06010] text-slate-950 font-black text-xs flex items-center justify-center shadow-md shadow-[#E88B2A]/20">
                {currentUser.avatar || 'SA'}
              </div>
              <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-400 border border-[#0A1628]" />
            </div>

            <ChevronDown className={`w-3.5 h-3.5 text-[#A8A299] group-hover:text-[#F4EFE6] transition-transform ${showAccountMenu ? 'rotate-180' : ''}`} />
          </button>

          {/* Accounts Dropdown Menu */}
          {showAccountMenu && (
            <div className="absolute right-0 mt-2 w-80 bg-[#0F1D33] border border-[#26395A] rounded-2xl shadow-2xl p-2.5 z-50 animate-in fade-in zoom-in-95 duration-100">
              {/* User Identity Header */}
              <div className="p-3 bg-[#08101E] border border-[#16263F] rounded-xl mb-2">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#E88B2A] to-[#B06010] text-slate-950 font-black text-sm flex items-center justify-center shrink-0 shadow-md">
                    {currentUser.avatar || 'SA'}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <h3 className="font-bold text-xs text-[#F4EFE6] truncate">
                        {personDisplayName(currentUser.name, currentUser.email)}
                      </h3>
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-[#E88B2A]/20 text-[#E88B2A] border border-[#E88B2A]/30 capitalize shrink-0">
                        {roleText(currentUser.role, customRoles)}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#A8A299] truncate">{currentUser.email}</p>
                    <p className="text-[10px] text-[#6E6A64] truncate mt-0.5">{currentUser.title} • {currentUser.department}</p>
                  </div>
                </div>
              </div>

              {/* Account Menu Navigation */}
              <div className="space-y-1">
                <button
                  onClick={() => {
                    setShowAccountMenu(false);
                    if (onOpenAccountSettings) onOpenAccountSettings();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-[#F4EFE6] hover:bg-[#16263F] transition-colors text-left group cursor-pointer"
                >
                  <User className="w-4 h-4 text-[#E88B2A] shrink-0" />
                  <div className="flex-1">
                    <span className="font-semibold block">Account Settings & Profile</span>
                    <span className="text-[10px] text-[#A8A299]">Change name, port defaults, currency, alerts</span>
                  </div>
                </button>

                {canAccessModule(currentUser.role, 'settings') && (
                  <button
                    onClick={() => {
                      setShowAccountMenu(false);
                      setActiveView('settings');
                      setViewParam(undefined);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-[#F4EFE6] hover:bg-[#16263F] transition-colors text-left group cursor-pointer"
                  >
                    <Settings className="w-4 h-4 text-sky-400 shrink-0" />
                    <div className="flex-1">
                      <span className="font-semibold block">Tenant Firm & System Settings</span>
                      <span className="text-[10px] text-[#A8A299]">GST, Bank accounts, API tokens, numbering</span>
                    </div>
                  </button>
                )}
              </div>

              {/* Quick Settings Section */}
              <div className="pt-2 mt-2 border-t border-[#1C2D4A] space-y-1.5">
                <span className="px-3 text-[10px] font-bold uppercase tracking-wider text-[#6E6A64] block">
                  Quick Display Settings
                </span>

                {/* Theme Switcher */}
                <div className="flex items-center justify-between px-3 py-1 text-xs text-[#A8A299]">
                  <span className="flex items-center gap-2">
                    {theme === 'dark' ? <Moon className="w-3.5 h-3.5 text-indigo-400" /> : <Sun className="w-3.5 h-3.5 text-amber-400" />}
                    <span>Theme Mode</span>
                  </span>
                  <button
                    onClick={toggleTheme}
                    className="px-2 py-0.5 rounded text-[11px] font-semibold bg-[#16263F] border border-[#26395A] hover:border-[#E88B2A]/50 text-[#F4EFE6] transition-colors"
                  >
                    {theme === 'dark' ? 'Dark' : 'Light'}
                  </button>
                </div>

                {/* Density Switcher */}
                <div className="flex items-center justify-between px-3 py-1 text-xs text-[#A8A299]">
                  <span className="flex items-center gap-2">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#E88B2A]" />
                    <span>Display Density</span>
                  </span>
                  <button
                    onClick={toggleDensity}
                    className="px-2 py-0.5 rounded text-[11px] font-semibold bg-[#16263F] border border-[#26395A] hover:border-[#E88B2A]/50 text-[#F4EFE6] transition-colors capitalize"
                  >
                    {density}
                  </button>
                </div>
              </div>

              {/* Role Switcher Drawer Accordion & Sign Out (RB1: View-As strictly restricted to DEMO tenant) */}
              <div className="pt-2 mt-2 border-t border-[#1C2D4A] space-y-1.5">
                {canSwitchRoles && (
                  <button
                    onClick={() => {
                      setShowAccountMenu(false);
                      setShowRoleMenu(true);
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs text-amber-300 bg-amber-950/30 hover:bg-amber-950/50 border border-amber-900/50 transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2 font-semibold">
                      <Shield className="w-3.5 h-3.5" />
                      <span>View as Role (DEMO Tenant)</span>
                    </span>
                    <ChevronDown className="w-3.5 h-3.5" />
                  </button>
                )}

                <button
                  onClick={() => {
                    setShowAccountMenu(false);
                    logout();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-red-400 hover:text-red-300 bg-red-950/20 hover:bg-red-950/40 border border-red-900/40 transition-colors cursor-pointer text-left"
                >
                  <LogOut className="w-3.5 h-3.5 shrink-0" />
                  <span className="font-semibold">Sign Out from Workspace</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  </div>
  );
};
