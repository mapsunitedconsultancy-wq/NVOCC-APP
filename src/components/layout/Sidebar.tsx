import { siToReviewCount } from '../../lib/siFull';
import { getWorkspaceLabel } from '../../lib/tenantWorkspace';
import React, { useState, useMemo, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { canAccessModule, getDefaultViewForRole, isCustomerLogin } from '../../utils/rbac';
import { moduleShown } from '../../lib/moduleSwitches';
import { openAsk } from '../common/AskHost';
import { getActiveTelemetry } from '../../lib/jobPnl';
import {
  LayoutDashboard,
  Ship,
  FileText,
  FileCheck,
  Layers,
  Boxes,
  Container,
  Receipt,
  Users,
  Coins,
  Archive,
  Compass,
  MessageSquare,
  BarChart3,
  Settings,
  ExternalLink,
  X,
  Anchor,
  Truck,
  Flame,
  TrendingUp,
  FileSpreadsheet,
  Search,
  Building2,
  PanelLeftClose,
  PanelLeftOpen,
  ChevronDown,
  ChevronRight,
  ShieldCheck,
  Activity,
  Scale,
  Wallet,
  Bell,
  LucideIcon,
  Gauge,
  Tags,
  Handshake
} from 'lucide-react';

interface SidebarProps {
  collapsed: boolean;
  setCollapsed: (c: boolean) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

interface NavItem {
  id: string;
  label: string;
  icon: LucideIcon;
  badge?: string;
  badgeColor?: string;
  tooltip?: string;
  roles?: string[];
}

interface NavSection {
  id: string;
  title: string;
  icon: LucideIcon;
  items: NavItem[];
}

export const Sidebar: React.FC<SidebarProps> = ({
  collapsed,
  setCollapsed,
  mobileOpen,
  onCloseMobile
}) => {
  const {
    activeView,
    setActiveView,
    setViewParam,
    currentUser,
    egmFilings,
    shippingInstructions,
    shipments,
    approvalRequests,
    firmDetails,
    theme,
    moduleSwitches
  } = useApp();
  const workspaceLabel = getWorkspaceLabel(firmDetails as any);

  const isLight = theme === 'light';

  const [searchFilter, setSearchFilter] = useState('');

  // Live operational telemetry counts
  const pendingEgmCount = egmFilings ? egmFilings.filter(f => f.status === 'Draft').length : 0;
  // Fix 9 C3: New (old "Unparsed") + Parsed SIs are the ones still to review.
  const pendingSiCount = siToReviewCount(shippingInstructions || []);
  const pendingApprovalsCount = approvalRequests ? approvalRequests.filter(r => r.status === 'Pending').length : 0;
  const { activeShipmentsCount } = getActiveTelemetry(shipments || []);

  // Professional ERP Multi-Tier Navigation Architecture
  const navSections: NavSection[] = [
    {
      id: 'operations',
      title: 'Operations & Documentation',
      icon: Ship,
      items: [
        {
          id: 'sailing_hub',
          label: 'Sailing Hub',
          icon: Compass,
                    badgeColor: 'teal',
          tooltip: 'Vessel Sailings, Cut-offs & 1-Click Manifest Pack',
          roles: ['super_admin', 'operations']
        },
        {
          id: 'shipments',
          label: 'Shipments Register',
          icon: Ship,
          badge: activeShipmentsCount > 0 ? `${activeShipmentsCount}` : undefined,
          badgeColor: 'amber',
          tooltip: 'All export and import jobs',
          roles: ['super_admin', 'operations', 'sales']
        },
        {
          id: 'shipping_instructions',
          label: 'Shipping Instructions (SI)',
          icon: FileSpreadsheet,
          badge: pendingSiCount > 0 ? `${pendingSiCount} to review` : undefined,
          badgeColor: 'purple',
          tooltip: 'Shipping instructions from customers',
          roles: ['super_admin', 'operations', 'sales']
        },
        {
          id: 'hbl',
          label: 'House B/L (HBL)',
          icon: FileText,
                    tooltip: 'House bills: draft, issue and print',
          roles: ['super_admin', 'operations']
        },
        {
          id: 'mbl',
          label: 'Master B/L (MBL)',
          icon: Layers,
          tooltip: 'Master bills from the shipping lines',
          roles: ['super_admin', 'operations']
        },
        {
          id: 'delivery_orders',
          label: 'Delivery Order (DO)',
          icon: FileCheck,
                    badgeColor: 'sky',
          tooltip: 'Delivery orders for import cargo',
          roles: ['super_admin', 'operations', 'sales', 'finance']
        },
        {
          id: 'consolidation',
          label: 'LCL Consolidation',
          icon: Boxes,
                    tooltip: 'LCL Cargo Consolidation Load Planner',
          roles: ['super_admin', 'operations']
        }
      ]
    },
    {
      id: 'customs',
      title: 'Customs',
      icon: Anchor,
      items: [
        {
          id: 'export_manifest',
          label: 'Export Manifest (EGM)',
          icon: Ship,
          badge: pendingEgmCount > 0 ? `${pendingEgmCount} due` : undefined,
          badgeColor: pendingEgmCount > 0 ? 'amber' : 'slate',
          tooltip: 'Export manifest for ships that have sailed (due in 7 days)',
          roles: ['super_admin', 'operations']
        },
        {
          id: 'import_manifest',
          label: 'Import Manifest (IGM)',
          icon: Anchor,
                    tooltip: 'Inbound Vessel IGM & Arrival Notices',
          roles: ['super_admin', 'operations', 'finance']
        },
        {
          id: 'arrival_notices',
          label: 'Arrival Notices',
          icon: Bell,
                    badgeColor: 'sky',
          tooltip: 'Arrival notices to print and send',
          roles: ['super_admin', 'operations', 'finance']
        },
        {
          id: 'tdr',
          label: 'TDR / Onboard List',
          icon: FileSpreadsheet,
                    badgeColor: 'emerald',
          tooltip: 'Terminal Departure Report (ONBOARD LIST .xlsx)',
          roles: ['super_admin', 'operations']
        },
        {
          id: 'cargo_manifest',
          label: 'Cargo Manifest',
          icon: Layers,
                    badgeColor: 'purple',
          tooltip: 'Slot Operator Cargo Manifest (.xlsx / .csv / .pdf)',
          roles: ['super_admin', 'operations']
        },
        {
          id: 'cha_tracker',
          label: 'CHA & Shipping Bill',
          icon: FileCheck,
                    badgeColor: 'teal',
          tooltip: 'Shipping Bill & LEO Customs Clearance Tracker',
          roles: ['super_admin', 'operations']
        },
        {
          id: 'dangerous_goods',
          label: 'Dangerous Goods (IMDG)',
          icon: Flame,
                    badgeColor: 'rose',
          tooltip: 'IMO DGD Declarations & UN Segregation Checker',
          roles: ['super_admin', 'operations']
        },
        {
          id: 'vgm',
          label: 'SOLAS VGM Control',
          icon: Scale,
                    badgeColor: 'emerald',
          tooltip: 'Container Verified Gross Mass (Method 1 & Method 2) & Loading Gate',
          roles: ['super_admin', 'operations']
        }
      ]
    },
    {
      id: 'fleet',
      title: 'Equipment & Drayage',
      icon: Container,
      items: [
        {
          id: 'container_control',
          label: 'Container Control',
          icon: Container,
                    badgeColor: 'teal',
          tooltip: 'Every container, its stage and its D&D days',
          roles: ['super_admin', 'operations', 'finance']
        },
        {
          id: 'trucking_jobs',
          label: 'Trucking & Drayage',
          icon: Truck,
                    tooltip: 'Port & CFS Drayage Trips & Lorry Receipts (LR)',
          roles: ['super_admin', 'operations']
        }
      ]
    },
    {
      id: 'commercial',
      title: 'Commercial & Financials',
      icon: Receipt,
      items: [
        {
          id: 'quotation_pipeline',
          label: 'Quotation Pipeline',
          icon: TrendingUp,
                    tooltip: 'Enquiries and quotes, by stage',
          roles: ['super_admin', 'sales', 'operations']
        },
        // Fix 16 1.2: the company price list and customer rates
        {
          id: 'tariff',
          label: 'Tariff',
          icon: Tags,
          tooltip: 'Your prices by charge, lane, line and box; customer rates',
          roles: ['super_admin', 'sales', 'operations', 'finance']
        },
        // Fix 16 2.2: special rates asked for a customer (approved when saved, or by HQ when the company turns approval on)
        {
          id: 'rate_requests',
          label: 'Rate requests',
          icon: Handshake,
          tooltip: 'Special rates for a customer: Pending, Approved, Utilised, Rejected',
          roles: ['super_admin', 'sales', 'operations', 'finance']
        },
        {
          id: 'invoicing',
          label: 'Invoicing & GST',
          icon: Receipt,
                    badgeColor: 'emerald',
          tooltip: 'Tax Invoices, Debit/Credit Notes, GST',
          roles: ['super_admin', 'finance']
        },
        {
          id: 'payables',
          label: 'Vendor Payables & P&L',
          icon: Wallet,
                    badgeColor: 'amber',
          tooltip: 'Bills from vendors and what each job made',
          roles: ['super_admin', 'finance', 'operations']
        },
        {
          id: 'agent_accounting',
          label: 'Agent Accounting',
          icon: Coins,
                    tooltip: 'Accounts with overseas agents',
          roles: ['super_admin', 'finance']
        }
      ]
    },
    {
      id: 'master_data',
      title: 'Masters and reports',
      icon: Building2,
      items: [
        {
          id: 'crm',
          label: 'Party Master (CRM)',
          icon: Users,
          tooltip: 'Shippers, Consignees, Liners & Transporters Master',
          roles: ['super_admin', 'sales', 'operations', 'finance']
        },
        {
          id: 'vault',
          label: 'Document Vault',
          icon: Archive,
                    tooltip: 'Digital document repository per shipment',
          roles: ['super_admin', 'operations', 'finance']
        },
        {
          id: 'communication',
          label: 'Communication Hub',
          icon: MessageSquare,
                    badgeColor: 'emerald',
          tooltip: 'Messages to customers: you check each one and send it yourself',
          roles: ['super_admin', 'operations', 'sales']
        },
        {
          id: 'reports',
          label: 'Reports & Analytics',
          icon: BarChart3,
          tooltip: 'Daily status, profit, GST and volume reports',
          roles: ['super_admin', 'finance', 'operations']
        },
        {
          id: 'intelligence',
          label: 'Corridor Intelligence',
          icon: Activity,
          tooltip: 'Port notes and lane margins from your own jobs',
          roles: ['super_admin', 'operations', 'finance']
        },
        {
          id: 'settings',
          label: 'Company Settings',
          icon: Settings,
          tooltip: 'Company details, logo, GST, bank accounts and users',
          roles: ['super_admin']
        }
      ]
    },
    {
      id: 'portals',
      title: 'Portals & External Access',
      icon: Compass,
      items: [
        {
          id: 'customer_portal',
          label: 'Customer Portal',
          icon: Compass,
          badge: 'B2B',
          badgeColor: 'emerald',
          tooltip: 'Customer Self-Service Portal & Inward Tracking',
          roles: ['super_admin', 'customer']
        },
        {
          id: 'tracking_hub',
          label: 'Public Tracking',
          icon: ExternalLink,
          badge: '/tracking',
          badgeColor: 'sky',
          tooltip: 'Shipment Tracking Directory & Shareable Customer Links',
          roles: ['super_admin', 'operations', 'sales', 'customer']
        }
      ]
    }
  ];

  // Accordion state management: Keep all sections open by default so all functions are visible
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    operations: true,
    customs: true,
    fleet: true,
    commercial: true,
    master_data: true,
    portals: true
  });

  // Global ⌘B / Ctrl+B keyboard shortcut to toggle sidebar collapse
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setCollapsed(!collapsed);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [collapsed, setCollapsed]);

  // Auto-expand section containing active view
  useEffect(() => {
    for (const sec of navSections) {
      if (sec.items.some(item => item.id === activeView)) {
        setOpenSections(prev => ({ ...prev, [sec.id]: true }));
        break;
      }
    }
  }, [activeView]);

  const toggleSection = (sectionId: string) => {
    setOpenSections(prev => ({
      ...prev,
      [sectionId]: !prev[sectionId]
    }));
  };

  // Strictly filter navigation items by active role, then apply optional search query
  const filteredSections = useMemo(() => {
    const activeRole = currentUser?.role;
    return navSections
      .map(sec => {
        const matchingItems = sec.items.filter(item => {
          if (!canAccessModule(activeRole, item.id)) return false;
          if (!moduleShown(currentUser, item.id, moduleSwitches)) return false; // Fix 15b S2: the company's "Modules you use"
          if (!searchFilter.trim()) return true;
          return (
            item.label.toLowerCase().includes(searchFilter.toLowerCase()) ||
            item.id.toLowerCase().includes(searchFilter.toLowerCase()) ||
            (item.badge && item.badge.toLowerCase().includes(searchFilter.toLowerCase())) ||
            sec.title.toLowerCase().includes(searchFilter.toLowerCase())
          );
        });
        return {
          ...sec,
          items: matchingItems
        };
      })
      .filter(sec => sec.items.length > 0);
  }, [navSections, searchFilter, currentUser, moduleSwitches]);

  const renderBadge = (badge: string, color?: string) => {
    let classes = isLight
      ? 'bg-slate-100 text-slate-700 border-slate-300 font-semibold'
      : 'bg-[#16263F] text-[#A8A299] border-[#26395A]';
    if (color === 'emerald') {
      classes = isLight
        ? 'bg-emerald-50 text-emerald-700 border-emerald-300 font-semibold'
        : 'bg-emerald-950/80 text-emerald-400 border-emerald-800/60 font-semibold';
    }
    if (color === 'amber') {
      classes = isLight
        ? 'bg-amber-50 text-amber-800 border-amber-300 font-semibold'
        : 'bg-amber-950/80 text-amber-300 border-amber-800/60 font-semibold';
    }
    if (color === 'teal') {
      classes = isLight
        ? 'bg-teal-50 text-teal-700 border-teal-300 font-bold'
        : 'bg-teal-950/80 text-teal-300 border-teal-700/60 font-bold';
    }
    if (color === 'sky') {
      classes = isLight
        ? 'bg-sky-50 text-sky-700 border-sky-300 font-semibold'
        : 'bg-sky-950/80 text-sky-300 border-sky-800/60 font-semibold';
    }
    if (color === 'purple') {
      classes = isLight
        ? 'bg-purple-50 text-purple-700 border-purple-300 font-semibold'
        : 'bg-purple-950/80 text-purple-300 border-purple-800/60 font-semibold';
    }
    if (color === 'rose') {
      classes = isLight
        ? 'bg-rose-50 text-rose-700 border-rose-300 font-semibold'
        : 'bg-rose-950/80 text-rose-300 border-rose-800/60 font-semibold';
    }

    return (
      <span className={`text-[9px] px-1.5 py-0.5 rounded font-mono uppercase tracking-wider border shrink-0 ${classes}`}>
        {badge}
      </span>
    );
  };

  const renderNavContent = (isMobile: boolean = false) => {
    const isExpanded = !collapsed || isMobile;

    return (
      <div className="flex flex-col h-full bg-[#08101E] border-r border-[#15233C] select-none">
        {/* 1. Professional ERP Application Brand Header */}
        <div className="p-3.5 border-b border-[#15233C] bg-[#0C172A] shrink-0">
          <div className="flex items-center justify-between">
            <div
              onClick={() => {
                setActiveView(getDefaultViewForRole(currentUser?.role));
                setViewParam(undefined);
                if (isMobile) onCloseMobile();
              }}
              className="flex items-center gap-2.5 min-w-0 cursor-pointer group"
            >
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#E88B2A] to-[#B06010] flex items-center justify-center text-slate-950 font-black text-sm shadow-md shadow-[#E88B2A]/20 shrink-0 group-hover:scale-105 transition-transform">
                <Ship className="w-4 h-4 stroke-[2.5]" />
              </div>

              {isExpanded && (
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h2 className="text-xs font-bold text-[#F4EFE6] tracking-wide truncate group-hover:text-[#E88B2A] transition-colors font-display">
                      MAPS NVOCC PRO
                    </h2>
                    <span className="text-[8px] px-1 py-0.2 rounded bg-[#E88B2A]/20 text-[#E88B2A] font-mono font-bold border border-[#E88B2A]/30">
                      v4.2
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] text-[#A8A299] truncate mt-0.5 font-medium">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0"></span>
                    <span className="truncate">{workspaceLabel.title}</span>
                  </div>
                </div>
              )}
            </div>

            {/* Collapse toggle / mobile close */}
            {isMobile ? (
              <button
                onClick={onCloseMobile}
                className="p-1.5 rounded-lg text-[#A8A299] hover:text-[#F4EFE6] hover:bg-[#16263F] transition-colors"
                title="Close navigation"
              >
                <X className="w-4 h-4" />
              </button>
            ) : (
              <button
                onClick={() => setCollapsed(!collapsed)}
                className="p-1.5 rounded-lg text-[#A8A299] hover:text-[#F4EFE6] hover:bg-[#16263F] hidden lg:block transition-colors"
                title={collapsed ? 'Expand sidebar (⌘B)' : 'Collapse sidebar (⌘B)'}
              >
                {collapsed ? (
                  <PanelLeftOpen className="w-4 h-4 text-[#A8A299]" />
                ) : (
                  <PanelLeftClose className="w-4 h-4 text-[#A8A299]" />
                )}
              </button>
            )}
          </div>

          {/* Quick ERP Module Search Filter */}
          {isExpanded && (
            <div className="mt-2.5 relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#6E6A64]" />
              <input
                type="text"
                value={searchFilter}
                onChange={e => setSearchFilter(e.target.value)}
                placeholder="Find a page..."
                className="w-full bg-[#101C30] border border-[#1C2E4C] focus:border-[#E88B2A] rounded-lg pl-8 pr-7 py-1.5 text-xs text-[#F4EFE6] placeholder-[#6E6A64] focus:outline-hidden transition-colors"
              />
              {searchFilter && (
                <button
                  onClick={() => setSearchFilter('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[#A8A299] hover:text-[#F4EFE6]"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* 2. Scrollable ERP Nav Menu List */}
        <div className="flex-1 py-2.5 px-2 overflow-y-auto space-y-3 scrollbar-thin scrollbar-thumb-[#1C2E4C]">
          {/* Fix 13 G5: Ask, in the phone menu (the header has the button on a computer) */}
          {isMobile && !isCustomerLogin(currentUser) && (
            <button type="button" data-ask-button onClick={() => { onCloseMobile(); openAsk(); }} className="w-full px-3 py-2.5 rounded-lg text-xs font-semibold text-left text-[#F4EFE6] bg-[#0E1A2E] border border-[#182844] hover:bg-[#13223B]">Ask NVOCC Pro</button>
          )}
          {/* Top Quick Access Shelf: Dashboard (hidden when role does not include dashboard) */}
          {canAccessModule(currentUser?.role, 'dashboard') && (
          <div className="px-1 space-y-1">
            <button
              onClick={() => {
                setActiveView('dashboard');
                setViewParam(undefined);
                if (isMobile) onCloseMobile();
              }}
              title={!isExpanded ? 'Dashboard' : undefined}
              className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold transition-all group ${
                activeView === 'dashboard'
                  ? 'bg-[#E88B2A] text-slate-950 shadow-md shadow-[#E88B2A]/20'
                  : 'text-[#F4EFE6] hover:bg-[#13223B] bg-[#0E1A2E] border border-[#182844]'
              }`}
            >
              <LayoutDashboard
                className={`w-4 h-4 shrink-0 transition-colors ${
                  activeView === 'dashboard' ? 'text-slate-950' : 'text-[#E88B2A]'
                }`}
              />
              {isExpanded && (
                <div className="flex-1 flex items-center justify-between text-left truncate">
                  <span className="truncate">Dashboard</span>
                </div>
              )}
            </button>
          </div>
          )}

          {/* Fix 15b O1: the Owner screen, for whoever may see the company's money */}
          {canAccessModule(currentUser?.role, 'owner') && (
          <div className="px-1 space-y-1">
            <button
              data-nav-owner
              onClick={() => {
                setActiveView('owner');
                setViewParam(undefined);
                if (isMobile) onCloseMobile();
              }}
              title={!isExpanded ? 'Owner' : undefined}
              className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold transition-all group ${
                activeView === 'owner'
                  ? 'bg-[#E88B2A] text-slate-950 shadow-md shadow-[#E88B2A]/20'
                  : 'text-[#F4EFE6] hover:bg-[#13223B] bg-[#0E1A2E] border border-[#182844]'
              }`}
            >
              <Gauge className={`w-4 h-4 shrink-0 transition-colors ${activeView === 'owner' ? 'text-slate-950' : 'text-[#E88B2A]'}`} />
              {isExpanded && (
                <div className="flex-1 flex items-center justify-between text-left truncate">
                  <span className="truncate">Owner</span>
                </div>
              )}
            </button>
          </div>
          )}

          {/* Module Categories (Accordions) */}
          {filteredSections.map(section => {
            const SectionIcon = section.icon;
            const isOpen = searchFilter.trim() ? true : openSections[section.id] !== false;
            const hasActiveItem = section.items.some(i => i.id === activeView);

            return (
              <div
                key={section.id}
                className={`rounded-xl transition-colors ${
                  hasActiveItem && isExpanded ? 'bg-[#0B1526]/60 border border-[#162744]' : ''
                }`}
              >
                {/* Section Accordion Header */}
                {isExpanded ? (
                  <button
                    onClick={() => toggleSection(section.id)}
                    className="w-full px-2.5 py-1.5 flex items-center justify-between text-[#8E8A82] hover:text-[#F4EFE6] rounded-lg transition-colors group cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <SectionIcon className="w-3.5 h-3.5 text-[#6E6A64] group-hover:text-[#E88B2A] transition-colors shrink-0" />
                      <span className="text-[10px] font-bold uppercase tracking-wider truncate">
                        {section.title}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[9px] font-mono text-[#5A5751] px-1 rounded bg-[#101C30]">
                        {section.items.length}
                      </span>
                      {isOpen ? (
                        <ChevronDown className="w-3.5 h-3.5 text-[#6E6A64] group-hover:text-[#F4EFE6] transition-transform" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 text-[#6E6A64] group-hover:text-[#F4EFE6] transition-transform" />
                      )}
                    </div>
                  </button>
                ) : (
                  <div className="my-1.5 border-t border-[#15233C]" />
                )}

                {/* Section Items */}
                {(isOpen || !isExpanded) && (
                  <div className={`space-y-0.5 ${isExpanded ? 'mt-0.5 px-1 pb-1' : ''}`}>
                    {section.items.map(item => {
                      const Icon = item.icon;
                      const isActive = activeView === item.id;

                      return (
                        <button
                          key={item.id}
                          onClick={() => {
                            setActiveView(item.id);
                            setViewParam(undefined);
                            if (isMobile) onCloseMobile();
                          }}
                          title={item.tooltip || (!isExpanded ? item.label : undefined)}
                          className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all group ${
                            isActive
                              ? 'bg-[#E88B2A]/15 text-[#E88B2A] font-semibold border-l-2 border-[#E88B2A] shadow-xs'
                              : 'text-[#A8A299] hover:text-[#F4EFE6] hover:bg-[#122038] border-l-2 border-transparent'
                          }`}
                        >
                          <Icon
                            className={`w-3.5 h-3.5 shrink-0 transition-colors ${
                              isActive
                                ? 'text-[#E88B2A]'
                                : 'text-[#6E6A64] group-hover:text-[#F4EFE6]'
                            }`}
                          />
                          {isExpanded && (
                            <div className="flex-1 flex items-center justify-between text-left truncate">
                              <span className="truncate text-xs">{item.label}</span>
                              {item.badge && renderBadge(item.badge, item.badgeColor)}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}

        </div>

        {/* 3. Clean, Professional ERP Footer Bar */}
        <div className="p-2.5 border-t border-[#15233C] bg-[#0A1424] shrink-0">
          {isExpanded ? (
            <div className="flex items-center justify-between text-[11px] text-[#A8A299]">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                <span className="truncate font-medium text-[#F4EFE6]">
                  Signed in
                </span>
              </div>
              <span className="text-[10px] font-mono text-[#6E6A64]">
                {workspaceLabel.code}
              </span>
            </div>
          ) : (
            <div className="flex justify-center">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" title="Signed in" />
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Desktop Fixed Sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 h-full overflow-hidden transition-all duration-200 z-20 ${
          collapsed ? 'w-16' : 'w-64 xl:w-72'
        }`}
      >
        {renderNavContent(false)}
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileOpen && (
        <>
          <div
            onClick={onCloseMobile}
            className="fixed inset-0 bg-black/75 z-40 lg:hidden backdrop-blur-xs animate-in fade-in duration-150"
          />
          <aside className="fixed top-0 bottom-0 left-0 w-72 bg-[#08101E] border-r border-[#15233C] z-50 flex flex-col lg:hidden shadow-2xl animate-in slide-in-from-left duration-200">
            {renderNavContent(true)}
          </aside>
        </>
      )}
    </>
  );
};
