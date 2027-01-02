/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import { repeatJobDraft } from './lib/repeatJob';
import { companyRateFor } from './lib/companyFx';
import { AppProvider, useApp } from './context/AppContext';
import { Header } from './components/layout/Header';
import { Sidebar } from './components/layout/Sidebar';
import { AskHost } from './components/common/AskHost';
import { MobileBottomNav } from './components/layout/MobileBottomNav';
import { ToastContainer } from './components/common/ToastContainer';
import { PrintModal } from './components/common/PrintModal';
import { KeyboardShortcutsModal } from './components/common/KeyboardShortcutsModal';

// Fix 14 N1: loaded the first time someone searches
const GlobalSearchModal = React.lazy(() => import('./components/common/GlobalSearchModal').then(m => ({ default: m.GlobalSearchModal })));

// Modular Folder Pages
import { DashboardPage } from './pages/dashboard';
import { ShipmentsPage } from './pages/shipments/ShipmentsPage';
import { ShipmentDetailPage } from './pages/shipments/ShipmentDetailPage';
// Fix 16 (R12): the booking wizard and the invoice form load when first opened (both were already mounted only while
// open, so nothing else changes); they are fetched in the background once the app is idle, so the first open is quick.
const loadCreateShipmentModal = () => import('./pages/shipments/CreateShipmentModal');
const loadCreateInvoiceModal = () => import('./pages/invoicing/CreateInvoiceModal');
const CreateShipmentModal = React.lazy(() => loadCreateShipmentModal().then(m => ({ default: m.CreateShipmentModal })));
const CreateInvoiceModal = React.lazy(() => loadCreateInvoiceModal().then(m => ({ default: m.CreateInvoiceModal })));
const FormOpening: React.FC = () => <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center text-xs text-[#F4EFE6]" role="status" aria-label="Opening the form">Opening…</div>;
import { HblPage, CreateHblModal } from './pages/hbl';
import { MblPage } from './pages/mbl';
import { ConsolidationPage } from './pages/consolidation';
import { ContainerControlPage } from './pages/container-control';
import { QuotationPipelinePage } from './pages/rates-quotes';
import { InvoicingPage } from './pages/invoicing/InvoicingPage';
import { PartyMasterPage } from './pages/parties';
import { AgentAccountingPage } from './pages/accounting';
import { DocumentVaultPage } from './pages/documents';
import { CustomerPortalPage } from './pages/customer-portal';
import { PublicTrackingPage, TrackingHubPage } from './pages/tracking';
import { CommunicationHubPage } from './pages/communication';
import { ReportsPage } from './pages/reports';
import { SettingsPage } from './pages/settings';
import { IntelligencePage } from './pages/intelligence';
import { PublicContainerTrackingView } from './components/container-control/PublicContainerTrackingView';
import { DeliveryOrderPage, CreateDeliveryOrderModal } from './pages/delivery-orders';
import { ExportManifestPage, ImportManifestPage, CargoManifestPage } from './pages/manifests';
import { ShippingInstructionsPage, ChaTrackerPage } from './pages/customs-cha';
import { TruckingJobsPage, DangerousGoodsPage } from './pages/transport';
import { VgmPage } from './pages/vgm';
import { PayablesPage } from './pages/payables';
import { SailingHubPage } from './pages/sailing-hub';
import { TdrPage } from './pages/tdr';
import { ArrivalNoticePage } from './pages/arrival-notices';

// Auth Pages
import { LoginPage, RegisterPage } from './pages/auth';
import { isRegistrationComplete } from './services/authService';
import { openingScreen, signUpInProgress } from './lib/signInLanding';
import { getStoredWorkspaceOwner } from './lib/tenantWorkspace';

// V4 Global Modals
import { ApprovalQueueModal } from './components/common/ApprovalQueueModal';
const OwnerPage = React.lazy(() => import('./pages/owner/OwnerPage')); // Fix 15b O1
const TariffPage = React.lazy(() => import('./pages/rates-quotes/TariffPage')); // Fix 16 1.2
const RateRequestsPage = React.lazy(() => import('./pages/rates-quotes/RateRequestsPage')); // Fix 16 2.2
import { AccountSettingsModal } from './components/common/AccountSettingsModal';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { canAccessModule, canEditModule, getDefaultViewForRole, isCustomRoleId, isCustomerLogin } from './utils/rbac';
import { isMutatingLabel, VIEW_ONLY_MESSAGE } from './lib/viewOnly';
import { selectZeroOnFocus } from './lib/zeroFocus';

const AppContent: React.FC = () => {
  const {
    activeView,
    setActiveView,
    viewParam,
    setViewParam,
    currentUser,
    isAuthenticated,
    isSessionHydrated,
    companyDataLoaded,
    workspaceSaveState,
    firmDetails,
    isPasswordRecovery,
    logout,
    setActivePrintDoc,
    quoteToBookingDraft,
    rateRequestToBooking,
    clearRateRequestToBooking,
    jobToRepeat,
    setJobToRepeat,
    setQuoteToBookingDraft,
    showToast,
    ddInvoiceDraft,
    closeDdInvoice,
    jobInvoiceDraft,
    closeJobInvoice,
    shipments,
    invoices,
    exchangeRates
  } = useApp();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Modal dialog states
  const [showNewShipmentModal, setShowNewShipmentModal] = useState(false);
  const [showNewHblModal, setShowNewHblModal] = useState(false);
  const [showNewDoModal, setShowNewDoModal] = useState(false);
  const [showNewInvoiceModal, setShowNewInvoiceModal] = useState(false);
  const [showApprovalQueueModal, setShowApprovalQueueModal] = useState(false);
  const [showAccountSettingsModal, setShowAccountSettingsModal] = useState(false);

  const [showGlobalSearch, setShowGlobalSearch] = useState(false);
  const [searchEver, setSearchEver] = useState(false);
  useEffect(() => { if (showGlobalSearch) setSearchEver(true); }, [showGlobalSearch]);
  // fetched quietly once the first page is up, so the first Ctrl+K opens at once
  useEffect(() => { if (!isAuthenticated || isCustomerLogin(currentUser)) return undefined; const t = setTimeout(() => { void import('./components/common/GlobalSearchModal').then(() => setSearchEver(true), () => undefined /* offline: fetched again when it is opened */); }, 1500); return () => clearTimeout(t); }, [isAuthenticated, currentUser]);
  // Fix 16: the booking wizard and invoice form, fetched quietly too (a failure is fine: fetched again when opened)
  useEffect(() => { if (!isAuthenticated || isCustomerLogin(currentUser)) return undefined; const t = setTimeout(() => { void loadCreateShipmentModal().catch(() => undefined); void loadCreateInvoiceModal().catch(() => undefined); }, 2500); return () => clearTimeout(t); }, [isAuthenticated, currentUser]);
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);

  // E5: a number box that shows 0 is selected on focus, so typing replaces the 0 (one rule for every screen)
  useEffect(() => {
    const onFocusIn = (e: FocusEvent) => selectZeroOnFocus(e.target);
    document.addEventListener('focusin', onFocusIn);
    return () => document.removeEventListener('focusin', onFocusIn);
  }, []);

  // D1: a custom role that may VIEW this screen but not EDIT it. Buttons that change data and form submits are stopped.
  const viewOnlyScreen = Boolean(
    isAuthenticated && isCustomRoleId(currentUser?.role) && canAccessModule(currentUser?.role, activeView) && !canEditModule(currentUser?.role, activeView)
  );
  useEffect(() => {
    if (!viewOnlyScreen) return;
    const block = (e: Event) => { e.preventDefault(); e.stopPropagation(); showToast('warning', 'View Only', VIEW_ONLY_MESSAGE); };
    const onClick = (e: MouseEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.('button, [role="button"], input[type="submit"]') as HTMLElement | null;
      if (!el) return;
      const label = el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || (el as HTMLInputElement).value || '';
      if (isMutatingLabel(el.textContent || label)) block(e);
    };
    document.addEventListener('click', onClick, true);
    document.addEventListener('submit', block, true);
    return () => {
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('submit', block, true);
    };
  }, [viewOnlyScreen, showToast]);

  // Open 7-step Booking Wizard automatically when "+ Convert to Booking" launches from a Won Quote
  useEffect(() => {
    if (quoteToBookingDraft) {
      setShowNewShipmentModal(true);
    }
  }, [quoteToBookingDraft]);
  // Fix 16 2.4: "Make booking" on an approved rate request opens the same booking wizard, filled from the request
  useEffect(() => { if (rateRequestToBooking) setShowNewShipmentModal(true); }, [rateRequestToBooking]);
  // Fix 15b E1: "Repeat this job" opens the same booking wizard, filled from that job
  useEffect(() => { if (jobToRepeat) setShowNewShipmentModal(true); }, [jobToRepeat]);
  const repeatDraft = useMemo(() => {
    const job = jobToRepeat ? shipments.find(j => j.id === jobToRepeat && !j.deleted_at && !(j as any).deletedAt) : undefined;
    return job ? repeatJobDraft(job as any, { rateFor: c => companyRateFor(c, invoices, exchangeRates).rate }) : null;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobToRepeat]);

  // Global Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Cmd+K or Ctrl+K for Global Search Palette
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowGlobalSearch(prev => !prev);
      }
      // '/' opens search when not in input
      if (e.key === '/' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
        e.preventDefault();
        setShowGlobalSearch(true);
      }
      // '?' opens Keyboard Shortcuts legend
      if (e.key === '?' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
        e.preventDefault();
        setShowShortcutsModal(prev => !prev);
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'n') {
        e.preventDefault();
        if (canAccessModule(currentUser?.role, 'shipments')) {
          setShowNewShipmentModal(true);
        }
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'h') {
        e.preventDefault();
        if (canAccessModule(currentUser?.role, 'hbl')) {
          setShowNewHblModal(true);
        }
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'i') {
        e.preventDefault();
        if (canAccessModule(currentUser?.role, 'invoicing')) {
          setShowNewInvoiceModal(true);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentUser?.role]);

  // ─────────────────────────────────────────────────────────────────────────────
  // SECURED ROUTE GUARDS (/tracking/:id is customer-facing without auth;
  // /tracking list and all other routes strictly require active verified auth)
  // ─────────────────────────────────────────────────────────────────────────────

  // 1. Active Registration Route
  // MUST ALWAYS render RegisterPage when on /register (even when Supabase session gets created at Step 2)
  // The user must complete Step 3 (Set Password) and Step 4 (Add Firm Details) before reaching Dashboard!
  if (activeView === 'register') {
    return (
      <>
        <RegisterPage onNavigateToLogin={() => {
          logout();
          setActiveView('login');
        }} />
        <ToastContainer />
      </>
    );
  }

  // 2. Customer-Facing Public Tracking Route (/tracking/:id & /track/:id) — EXCLUDED from auth guard
  if (activeView === 'public_tracking' && viewParam) {
    return (
      <div className="min-h-screen bg-[#0A1628] text-[#F4EFE6] p-4 sm:p-8">
        <PublicTrackingPage
          initialShipmentId={viewParam}
          isAuthenticated={isAuthenticated}
          onNavigateHome={isAuthenticated ? () => setActiveView('tracking_hub') : undefined}
        />
        <ToastContainer />
      </div>
    );
  }

  // 3. Session Hydration Gate:
  // Block ALL protected route rendering until initial Supabase session verification/refresh finishes
  // so no backend data or view flashes prior to strict authentication confirmation.
  if (!isSessionHydrated) {
    return (
      <div className="min-h-screen bg-[#0A1628] text-[#F4EFE6] flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="w-8 h-8 rounded-full border-2 border-[#C8862B] border-t-transparent animate-spin" />
          <p className="text-xs tracking-[0.18em] uppercase text-[#C8862B] font-mono">
            Verifying Secure Session
          </p>
        </div>
        <ToastContainer />
      </div>
    );
  }

  // 4. Login & Password Recovery Route:
  // MUST render LoginPage when unauthenticated, when activeView is 'login', OR when in password recovery mode!
  if (!isAuthenticated || activeView === 'login' || isPasswordRecovery) {
    return (
      <>
        <LoginPage onNavigateToRegister={() => setActiveView('register')} />
        <ToastContainer />
      </>
    );
  }

  // 5. Fix 14 S14: what this person sees first (one tested rule, lib/signInLanding). Only the owner of a company with
  // no legal name / GSTIN gets the company form; staff and customers never do; nobody sees it while the data loads.
  const opening = openingScreen({
    registrationComplete: isRegistrationComplete(currentUser, firmDetails),
    signUpInProgress: signUpInProgress(sessionStorage.getItem('maps_staged_reg')),
    role: currentUser?.role,
    ownsCompany: Boolean(currentUser?.id) && getStoredWorkspaceOwner() === currentUser?.id,
    companyDataLoaded,
  });
  if (opening === 'loading') {
    const problem = workspaceSaveState.state === 'unsaved' ? workspaceSaveState.reason : '';
    return (
      <div className="min-h-screen bg-[#0A1628] text-[#F4EFE6] flex items-center justify-center p-6" data-opening="loading">
        <div className="flex flex-col items-center gap-3 text-center max-w-sm">
          <div className="w-8 h-8 rounded-full border-2 border-[#C8862B] border-t-transparent animate-spin" />
          <p className="text-sm">Opening your company...</p>
          {problem && <p role="alert" className="text-xs text-rose-300">We {problem}. Check your internet; we keep trying.</p>}
          {problem && <button type="button" onClick={logout} className="text-xs underline text-[#C8862B]">Sign out</button>}
        </div>
        <ToastContainer />
      </div>
    );
  }
  if (opening === 'company_form') {
    return (
      <>
        <RegisterPage
          initialStep="FIRM"
          forcedComplianceMessage="Please add your company's legal name, GSTIN and registered office to open your workspace."
          onNavigateToLogin={() => {
            logout();
            setActiveView('login');
          }}
        />
        <ToastContainer />
      </>
    );
  }

  // 6. Dedicated Authenticated Tracking Views
  if (activeView === 'public_tracking') {
    return (
      <div className="min-h-screen bg-[#0A1628] text-[#F4EFE6] p-4 sm:p-8">
        <PublicTrackingPage
          initialShipmentId={viewParam || ''}
          isAuthenticated={true}
          onNavigateHome={() => setActiveView('tracking_hub')}
        />
        <ToastContainer />
      </div>
    );
  }

  if (activeView === 'ccontrol_public') {
    return (
      <div className="min-h-screen bg-[#0A1628] text-[#F4EFE6]">
        <PublicContainerTrackingView
          containerNumber={viewParam || ''}
          onBack={() => setActiveView('container_control')}
        />
        <ToastContainer />
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col bg-[#0A1628] text-[#F4EFE6] overflow-hidden">
      {/* Top Navigation */}
      <Header
        onOpenNewShipment={() => setShowNewShipmentModal(true)}
        onOpenNewHbl={() => setShowNewHblModal(true)}
        onOpenNewDo={() => setShowNewDoModal(true)}
        onOpenNewInvoice={() => setShowNewInvoiceModal(true)}
        onOpenSearch={() => setShowGlobalSearch(true)}
        onToggleMobileMenu={() => setMobileMenuOpen(prev => !prev)}
        onOpenApprovals={() => setShowApprovalQueueModal(true)}
        onOpenAccountSettings={() => setShowAccountSettingsModal(true)}
      />

      {/* Main Layout Area */}
      <div className="flex-1 flex min-w-0 overflow-hidden">
        {/* Left Sidebar (Desktop + Mobile Drawer) */}
        <Sidebar
          collapsed={sidebarCollapsed}
          setCollapsed={setSidebarCollapsed}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />

        {/* Dynamic Route Content */}
        <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden p-3 sm:p-6 lg:p-7 max-w-[1550px] w-full mx-auto pb-28 lg:pb-28">
          {viewOnlyScreen && (
            <div data-view-only-banner className="mb-3 px-3 py-2 rounded-lg border border-amber-800 bg-amber-950/40 text-amber-200 text-xs font-semibold">
              {VIEW_ONLY_MESSAGE}
            </div>
          )}
          {(() => {
            const effectiveView = canAccessModule(currentUser?.role, activeView)
              ? activeView
              : getDefaultViewForRole(currentUser?.role);
            return (
              <ErrorBoundary key={effectiveView} retryWhen={companyDataLoaded} fallbackTitle="This screen hit a problem. The rest of the app is fine." onReset={() => setActiveView('dashboard')}>
          {/* Module 1: Dashboard */}
          {/* Fix 15b O1: the Owner screen (loaded when opened) */}
          {effectiveView === 'owner' && <React.Suspense fallback={<div className="h-40 rounded-xl bg-[#0D1B2E] border border-[#26395A] animate-pulse" aria-label="Opening the owner screen" />}><OwnerPage onOpenApprovals={() => setShowApprovalQueueModal(true)} /></React.Suspense>}
          {effectiveView === 'dashboard' && (
            <DashboardPage
              onOpenNewShipment={() => setShowNewShipmentModal(true)}
              onOpenNewHbl={() => setShowNewHblModal(true)}
              onOpenNewDo={() => setShowNewDoModal(true)}
              onOpenNewInvoice={() => setShowNewInvoiceModal(true)}
              onOpenNewQuote={() => setActiveView('quotation_pipeline')}
            />
          )}

          {/* Module 2: Shipments (List vs Detail) */}
          {effectiveView === 'shipments' && (
            viewParam && !viewParam.startsWith('filter:') ? (
              <ErrorBoundary
                retryWhen={companyDataLoaded}
                fallbackTitle="This job could not be shown"
                onReset={() => setViewParam(undefined)}
              >
                <ShipmentDetailPage
                  key={viewParam} /* Fix 14 N1: another job starts fresh (a half-typed note or route edit used to stay open on it) */
                  shipmentId={viewParam}
                  onBack={() => setViewParam(undefined)}
                />
              </ErrorBoundary>
            ) : (
              <ShipmentsPage
                onOpenNewShipment={() => setShowNewShipmentModal(true)}
                onSelectShipment={id => setViewParam(id)}
              />
            )
          )}

          {/* Module 3: House Bill of Lading */}
          {effectiveView === 'hbl' && (
            <HblPage onOpenNewHbl={() => setShowNewHblModal(true)} />
          )}

          {/* Module: Delivery Orders (DO) */}
          {effectiveView === 'delivery_orders' && (
            <DeliveryOrderPage onOpenNewDo={() => setShowNewDoModal(true)} />
          )}

          {/* Module 4: Master Bill of Lading */}
          {effectiveView === 'mbl' && <MblPage />}

          {/* Module 5: LCL Consolidation Engine */}
          {effectiveView === 'consolidation' && <ConsolidationPage />}

          {/* Module: Container Control & Fleet Tracking */}
          {effectiveView === 'container_control' && <ContainerControlPage />}

          {/* Module 7: Invoicing & Billing */}
          {effectiveView === 'invoicing' && (
            <InvoicingPage onOpenNewInvoice={() => setShowNewInvoiceModal(true)} />
          )}

          {/* Module 8: Party Master CRM */}
          {effectiveView === 'crm' && <PartyMasterPage />}

          {/* Module 9: Agent Accounting */}
          {effectiveView === 'agent_accounting' && <AgentAccountingPage />}

          {/* Module 10: Document Vault */}
          {effectiveView === 'vault' && (
            <DocumentVaultPage onOpenNewShipment={() => setShowNewShipmentModal(true)} />
          )}

          {/* Module 11: Customer Self-Service Portal & Authenticated Tracking List */}
          {effectiveView === 'customer_portal' && <CustomerPortalPage />}
          {effectiveView === 'tracking_hub' && <TrackingHubPage />}

          {/* Module 12: Communication Hub */}
          {effectiveView === 'communication' && <CommunicationHubPage />}

          {/* Module 13: Reports & MIS */}
          {effectiveView === 'reports' && <ReportsPage />}

          {/* Module 14: Settings & Admin */}
          {effectiveView === 'settings' && <SettingsPage />}

          {/* Module 15: AI Intelligence & Insights */}
          {effectiveView === 'intelligence' && <IntelligencePage />}

          {/* V4 Module 1: Export General Manifest (EGM) */}
          {effectiveView === 'export_manifest' && <ExportManifestPage />}

          {/* V4 Module 2: Import General Manifest (IGM) */}
          {effectiveView === 'import_manifest' && <ImportManifestPage />}

          {/* V4 Module 3: Shipping Instructions (SI) */}
          {effectiveView === 'shipping_instructions' && <ShippingInstructionsPage />}

          {/* V4 Module 4: Quotation Pipeline */}
          {effectiveView === 'quotation_pipeline' && <QuotationPipelinePage />}
          {effectiveView === 'tariff' && <React.Suspense fallback={<div className="h-40 rounded-xl bg-[#0D1B2E] border border-[#26395A] animate-pulse" aria-label="Opening the tariff" />}><TariffPage /></React.Suspense>}
          {effectiveView === 'rate_requests' && <React.Suspense fallback={<div className="h-40 rounded-xl bg-[#0D1B2E] border border-[#26395A] animate-pulse" aria-label="Opening the rate requests" />}><RateRequestsPage /></React.Suspense>}

          {/* V4 Module 5: CHA & Shipping Bill Tracker */}
          {effectiveView === 'cha_tracker' && <ChaTrackerPage />}

          {/* V4 Module 6: Trucking & Drayage */}
          {effectiveView === 'trucking_jobs' && <TruckingJobsPage />}

          {/* V4 Module 7: Dangerous Goods (IMDG) */}
          {effectiveView === 'dangerous_goods' && <DangerousGoodsPage />}

          {/* Phase 2 Module: SOLAS VGM Verification */}
          {effectiveView === 'vgm' && <VgmPage />}

          {/* Phase 2 Module: Vendor Payables & True Job Margins */}
          {effectiveView === 'payables' && <PayablesPage />}

          {/* Phase 3 Module: Sailing Hub, TDR, Arrival Notices & Cargo Manifest */}
          {effectiveView === 'sailing_hub' && <SailingHubPage />}
          {effectiveView === 'tdr' && <TdrPage />}
          {effectiveView === 'arrival_notices' && <ArrivalNoticePage />}
          {effectiveView === 'cargo_manifest' && <CargoManifestPage />}

          {/* Round 11c fix 2 (Part 2.7): unknown URL while signed in shows a 404 with a link back,
              not the sign-in form. Router maps every unmapped path to 'not_found'. */}
          {effectiveView === 'not_found' && (
            <div className="min-h-[60vh] flex flex-col items-center justify-center gap-4 text-center px-4">
              <div className="text-5xl font-bold text-[#C8862B] tracking-wider">404</div>
              <h2 className="text-2xl font-semibold text-[#F4EFE6]">Page not found</h2>
              <p className="text-sm text-[#C8862B]/70 font-mono tracking-wider max-w-md">
                The page at {window.location.pathname} does not exist in this workspace.
              </p>
              <button
                type="button"
                onClick={() => setActiveView('dashboard')}
                className="mt-2 px-4 py-2 rounded-md border border-[#C8862B]/40 text-[#C8862B] hover:bg-[#C8862B]/10 text-sm font-mono tracking-wider uppercase"
              >
                Back to Dashboard
              </button>
            </div>
          )}
              </ErrorBoundary>
            );
          })()}
        </main>
      </div>

      {/* Global Modals & Notifications */}
      {/* Round 11c (C2): a create form is mounted only while it is open, so every new record starts empty
          (the form used to stay mounted and reopen with the last record's data). */}
      {showNewShipmentModal && (
        <React.Suspense fallback={<FormOpening />}>
        <CreateShipmentModal
          isOpen={showNewShipmentModal}
          initialQuote={quoteToBookingDraft}
          repeatFrom={repeatDraft}
          fromRateRequest={rateRequestToBooking}
          onClose={() => {
            setShowNewShipmentModal(false);
            setQuoteToBookingDraft(null);
            clearRateRequestToBooking();
            setJobToRepeat(null);
          }}
        />
        </React.Suspense>
      )}

      {showNewHblModal && (
        <CreateHblModal
          isOpen={showNewHblModal}
          onClose={() => setShowNewHblModal(false)}
        />
      )}

      {showNewDoModal && (
        <CreateDeliveryOrderModal
          isOpen={showNewDoModal}
          onClose={() => setShowNewDoModal(false)}
        />
      )}

      {showNewInvoiceModal && (
        <React.Suspense fallback={<FormOpening />}>
        <CreateInvoiceModal
          isOpen={showNewInvoiceModal}
          onClose={() => setShowNewInvoiceModal(false)}
        />
        </React.Suspense>
      )}

      {/* Fix 9 C15: the same Create Invoice form, opened prefilled from the D&D clock */}
      {ddInvoiceDraft && !showNewInvoiceModal && (
        <React.Suspense fallback={<FormOpening />}>
        <CreateInvoiceModal
          key={`dd-${ddInvoiceDraft.containerNumber}-${ddInvoiceDraft.fromIso}`}
          isOpen={true}
          ddDraft={ddInvoiceDraft}
          onClose={closeDdInvoice}
        />
        </React.Suspense>
      )}

      {/* Fix 15b S1 / F2: the same Create Invoice form, opened on one job (its unbilled sell charges pulled) */}
      {jobInvoiceDraft && !showNewInvoiceModal && !ddInvoiceDraft && (
        <React.Suspense fallback={<FormOpening />}>
        <CreateInvoiceModal
          key={`job-${jobInvoiceDraft}`}
          isOpen={true}
          jobId={jobInvoiceDraft}
          onClose={closeJobInvoice}
        />
        </React.Suspense>
      )}

      {/* Fix 14 N1: a Customer login has no staff search (the portal has its own list) */}
      {!isCustomerLogin(currentUser) && searchEver && (
        <React.Suspense fallback={null}>
          <GlobalSearchModal isOpen={showGlobalSearch} onClose={() => setShowGlobalSearch(false)} onNewJob={canAccessModule(currentUser?.role, 'shipments') ? () => setShowNewShipmentModal(true) : undefined} />
        </React.Suspense>
      )}

      <KeyboardShortcutsModal
        isOpen={showShortcutsModal}
        onClose={() => setShowShortcutsModal(false)}
      />

      {/* V4 Unified Approvals Queue Gatekeeper */}
      <ApprovalQueueModal
        isOpen={showApprovalQueueModal}
        onClose={() => setShowApprovalQueueModal(false)}
      />

      {/* Top-Right User Account & Profile Settings Modal */}
      <AccountSettingsModal
        isOpen={showAccountSettingsModal}
        onClose={() => setShowAccountSettingsModal(false)}
      />

      {!isCustomerLogin(currentUser) && <AskHost key={`${currentUser?.id}:${currentUser?.role}`} />}

      <MobileBottomNav onOpenMenu={() => setMobileMenuOpen(true)} />
      <ErrorBoundary
        fallbackTitle="This document could not be shown"
        onReset={() => setActivePrintDoc(null)}
      >
        <PrintModal />
      </ErrorBoundary>
      <ToastContainer />
    </div>
  );
};

export default function App() {
  return (
    <AppProvider>
      <AppContent />
    </AppProvider>
  );
}
