import { EmptyRow } from '../../components/common/EmptyList';
import { needsCin } from '../../lib/tenantPrintGate';
import { validateCIN, iecProblem, iecWarning, gstinPanWarning, hasOddCapitals, cleanEmail } from '../../lib/firmChecks';
import { chargeHeadProblems, chargeHeadSacNote } from '../../lib/chargeHeadRules';
import { CURRENCIES } from '../../lib/exchangeRates';
import { askYesNo } from '../../lib/questionDialog';
import { safeReadJson, safeWriteJson } from '../../lib/safeStorage';
import { PortsSettings } from './PortsSettings';
import { settingsTabAsked, type SettingsTabId } from './settingsTab';
import { CHARGE_BASES } from '../../lib/chargeBasis';
import { HEAD_APPLIES_TO, HEAD_DIRECTIONS, headAppliesTo, headDirection } from '../../lib/usualHeads';
import { isNewTenantWorkspace, demoSample } from '../../lib/tenantWorkspace';
import { sortAuditNewestFirst } from '../../lib/auditOrder';
import { plainAuditAction, plainAuditDetails } from '../../lib/auditWording';
import React, { useState, useEffect } from 'react';
import { isWipeAvailable, isWipeConfirmed } from '../../lib/wipeConfirm';
import { useApp } from '../../context/AppContext';
import { Settings, Building2, CreditCard, Hash, Cable, ShieldCheck, Check, Image, Upload, FileText, Download, User, Search, History, Eye, Trash2, Lock, Cloud, Loader2, Plus, Users, Tags, Star } from 'lucide-react';
import { formatINR } from '../../utils/formatters';
import { auditTimeText, getCurrentFinancialYear, getSystemDateISO, formatDateStandard } from '../../utils/systemClock';

// D14: convert between the app's display date (DD-MMM-YYYY) and the HTML date input's YYYY-MM-DD. Empty stays empty.
const toInputDate = (display: string): string => (String(display || '').trim() ? getSystemDateISO(display) : '');
const fromInputDate = (iso: string): string => (String(iso || '').trim() ? formatDateStandard(iso) : '');
import { validateGSTIN, validatePAN, validateIFSC, validateUPI, isPersonalMailbox } from '../../utils/validators';
import { getPrimaryBankAccount, getPrimaryBankNameMismatch } from '../../lib/tenantPrintGate';
import { BankAccount, User as AppUser, ChargeMasterItem } from '../../types';
import { PasswordRevealModal } from '../../components/common/PasswordRevealModal';
import { canManageUsers, canRequestNewUser, suggestPassword, rosterHasLogin, canDeleteUserBy, canDeactivateUserBy, roleDisplayName, personDisplayName } from '../../lib/userAdmin';
import { can, cannotReason, isCustomerLogin, permissionButtonProps } from '../../utils/rbac';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { RolesPanel } from './RolesPanel';
import { BranchForm } from './BranchForm';
import { usePermission } from '../../utils/usePermission';
import { lawJurisdictionClause } from '../../lib/blLawJurisdiction';
import { cleanDocPrefixInput, suggestDocPrefix } from '../../lib/manifestDocs';
import { SERIES_PREFIX_PATTERN } from '../../lib/docNumbers';
import { stripDoSuffix, validateCompanyPrefix, EXTRA_SERIES_FIELDS, extraSeriesPrefix, type ExtraSeriesKind } from '../../lib/invoiceNumbering';
import { generateIndustryHblNumber } from '../../utils/equipmentMaster';
import { buildIntegrationRows } from '../../lib/integrationStatus';
import { APPROVAL_RULES, approvalRuleLabel } from '../../lib/approvalRules';
import { rateApprovalNeeded, flowSettingText } from '../../lib/flowSettings';
import {
  uploadBrandingAsset,
  removeBrandingAsset,
  saveFirmIdentityToSupabase,
  firmImage,
  BrandingAssetKind,
} from '../../services/brandingService';

// Sample branch offices belong to the demo company only. Any other company lists only the branches saved on its own profile.
const DEMO_BRANCHES = (firm: { registeredAddress?: string; gstin?: string }) => [
  { code: 'GIM-HO', name: 'Gandhidham Head Office', role: 'Commercial & Financial HQ', address: firm.registeredAddress || 'Plot 45-48, Sector 9, Gandhidham, Gujarat - 370201', ops: 'Head Office', gstin: firm.gstin || '—' },
  { code: 'MUN-OPS', name: 'Mundra Port Operations Desk', role: 'Gate-In, CFS & Port Examination', address: 'APSEZ Commercial Complex, Old Port Road, Mundra, Kutch - 370421', ops: 'Mundra Operations Desk', gstin: '—' },
  { code: 'IXY-OPS', name: 'Kandla Marine Terminal Hub', role: 'Bulk & Breakbulk Clearing', address: 'Near Oil Jetty Gate, Deendayal Port, Kandla, Gujarat - 370210', ops: 'Kandla Harbor Desk', gstin: '—' },
  { code: 'JNPT-OPS', name: 'Nhava Sheva / JNPT Liaison', role: 'Maharashtra Transhipment Hub', address: 'Sector 11, Dronagiri Node, Navi Mumbai, Maharashtra - 400707', ops: 'JNPT Liaison Desk', gstin: '—' }
];

const ExchangeRatesPanel = React.lazy(() => import('./ExchangeRatesPanel').then(m => ({ default: m.ExchangeRatesPanel })));
const TallyLedgerPanel = React.lazy(() => import('./TallyLedgerPanel').then(m => ({ default: m.TallyLedgerPanel })));
const ImportPanel = React.lazy(() => import('./ImportPanel').then(m => ({ default: m.ImportPanel })));
const ModulesPanel = React.lazy(() => import('./ModulesPanel'));
const AiPanel = React.lazy(() => import('./AiPanel').then(m => ({ default: m.AiPanel })));
const CutoffsPanel = React.lazy(() => import('./CutoffsPanel').then(m => ({ default: m.CutoffsPanel })));
const QuoteMarginsPanel = React.lazy(() => import('./QuoteMarginsPanel').then(m => ({ default: m.QuoteMarginsPanel })));

export const SettingsPage: React.FC = () => {
  const {
    firmDetails,
    updateFirmDetails,
    saveCompanyNow,
    branchOffices,
    setBranchOfficeActive,
    auditLogs,
    showToast,
    currentUser,
    companySeal,
    setCompanySeal,
    numberingConfig,
    updateNumberingConfig,
    shipments,
    hbls,
    invoices,
    deliveryOrders,
    setActivePrintDoc,
    chargeMaster,
    addUsualCharges,
    addChargeMasterItem,
    updateChargeMasterItem,
    deleteChargeMasterItem,
    restoreChargeMasterItem,
    archivedChargeMaster,
    users,
    refreshRoster,
    retryUserSetup,
    createUserWithLogin,
    resetUserPassword,
    createLoginForUser,
    changeUserEmail,
    changeUserRole,
    changeUserBranch,
    setUserActive,
    customRoles,
    loadFullAuditLog,
    deleteUser,
    requestNewUser,
    approveUserRequest,
    rejectUserRequest,
    approvalRequests,
    wipeDemoSeedData,
    parties,
    customerPartyLinks,
    setCustomerPartyLinks,
    exchangeRates,
    flowSettings,
    setRateApprovalNeeded,
  } = useApp();

  const [activeTab, setActiveTab] = useState<SettingsTabId>(() => { const t = settingsTabAsked.current; settingsTabAsked.current = null; return t || 'firm'; });
  // Fix 9 E12: the full audit history is read only when the Audit Log tab is opened
  useEffect(() => { if (activeTab === 'audit') loadFullAuditLog(); }, [activeTab, loadFullAuditLog]);
  // R28: opening Users re-reads the company users table, so a login made through admin-users always shows here.
  useEffect(() => {
    if (activeTab === 'users') refreshRoster().catch(() => {});
  }, [activeTab]); // eslint-disable-line react-hooks/exhaustive-deps
  const [numForm, setNumForm] = useState(numberingConfig);
  // A4: the HBL number preview uses real port codes: the latest export job's route, else an example route (Mundra to Jebel Ali)
  const hblPreviewRoute = (() => {
    const job = (shipments || []).find(sh => sh.polCode && (sh.fpodCode || sh.podCode));
    return job
      ? { pol: String(job.polCode), pod: String(job.fpodCode || job.podCode), isExample: false }
      : { pol: 'INMUN', pod: 'AEJEA', isExample: true };
  })();
  // Keep the form in step when the saved numbering changes (e.g. prefix filled in from the company name).
  // Fix 11 B9: never while the person is typing: a colleague's change then shows "reload values?" instead.
  const [numFormBase, setNumFormBase] = useState(numberingConfig);
  const numFormDirty = JSON.stringify(numForm) !== JSON.stringify(numFormBase);
  const [numServerChanged, setNumServerChanged] = useState(false);
  useEffect(() => {
    if (JSON.stringify(numberingConfig) === JSON.stringify(numFormBase)) return;
    if (!numFormDirty) { setNumForm(numberingConfig); setNumFormBase(numberingConfig); setNumServerChanged(false); }
    else setNumServerChanged(true);
  }, [numberingConfig]); // eslint-disable-line react-hooks/exhaustive-deps
  const reloadNumForm = () => { setNumForm(numberingConfig); setNumFormBase(numberingConfig); setNumServerChanged(false); };
  // Fix 11 B10: one rule for the company images (firmImage): the company's saved path first
  const [logoPreview, setLogoPreview] = useState<string | null>(() => firmImage(firmDetails, 'logo') || null);
  const [letterheadPreview, setLetterheadPreview] = useState<string | null>(() => firmImage(firmDetails, 'letterhead') || null);
  const [signaturePreview, setSignaturePreview] = useState<string | null>(() => firmImage(firmDetails, 'signature') || null);
  const [letterheadTagline, setLetterheadTagline] = useState<string>(firmDetails.letterheadTagline || 'NVOCC · FREIGHT FORWARDER · LOGISTICS');
  // D17: authorised signatory name + designation printed on HBL / DO / invoice / statement / quote
  const [signatoryName, setSignatoryName] = useState<string>((firmDetails as any).signatoryName || '');
  const [signatoryDesignation, setSignatoryDesignation] = useState<string>((firmDetails as any).signatoryDesignation || '');
  // D11: company "From" name + email signature used when building email drafts
  const [emailFromName, setEmailFromName] = useState<string>((firmDetails as any).emailFromName || '');
  const [bookingNotes, setBookingNotes] = useState<string>((firmDetails as any).bookingConfirmationNotes || '');
  const [emailSignature, setEmailSignature] = useState<string>((firmDetails as any).emailSignature || '');
  const [uploadingAsset, setUploadingAsset] = useState<BrandingAssetKind | null>(null);
  const [isSavingFirm, setIsSavingFirm] = useState(false);
  const [auditSearch, setAuditSearch] = useState('');
  const [selectedAuditModule, setSelectedAuditModule] = useState('ALL');

  // TS2: Bank account editor state
  const [showBankForm, setShowBankForm] = useState(false);
  const [editingBankId, setEditingBankId] = useState<string | null>(null);
  const [bBankName, setBBankName] = useState('');
  const [bAccountName, setBAccountName] = useState(firmDetails.legalName || '');
  const [bAccountNumber, setBAccountNumber] = useState('');
  const [bIfsc, setBIfsc] = useState('');
  const [bSwift, setBSwift] = useState('');
  const [bBranch, setBBranch] = useState('');
  const [bUpiId, setBUpiId] = useState('');
  const [bAccountType, setBAccountType] = useState('Current Account');
  const [bIsPrimary, setBIsPrimary] = useState(false);

  // X1: Charge Master add form state
  const [cCode, setCCode] = useState('');
  const [cName, setCName] = useState('');
  const [cSac, setCSac] = useState(''); // C9: Charge Master entry starts with empty SAC — no invented default
  const [cCcy, setCCcy] = useState<string>('INR');
  // Fix 15b A5 / A6: what is wrong with the Add row, the head being edited inline, and the archived list
  const [cProblems, setCProblems] = useState<Partial<Record<'code' | 'name' | 'sacCode', string>>>({});
  const [cmEdit, setCmEdit] = useState<{ id: string; name: string; sacCode: string; defaultCurrency: string; defaultRate: string; category: ChargeMasterItem['category'] } | null>(null);
  const [showArchivedCharges, setShowArchivedCharges] = useState(false);
  const [cRate, setCRate] = useState(0);
  const [cDomGst, setCDomGst] = useState<0 | 5 | 12 | 18>(18);
  const [cExportZeroRated, setCExportZeroRated] = useState(false);
  const [cCategory, setCCategory] = useState<ChargeMasterItem['category']>('THC');

  // TS10 / Round 11a: User management state
  const [uName, setUName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uPhone, setUPhone] = useState('');
  const [uRole, setURole] = useState<AppUser['role']>('operations');
  const [uBranch, setUBranch] = useState(isNewTenantWorkspace() ? 'Head Office' : 'Gandhidham HO');
  const [uTitle, setUTitle] = useState('');
  const [uPassword, setUPassword] = useState('');
  const [uBusy, setUBusy] = useState(false);
  // One-time password reveal (login created / reset)
  const [revealPw, setRevealPw] = useState<{ email: string; password: string; heading: string } | null>(null);
  // Per-row password reset drafts { [userId]: newPassword }
  const [resetDraft, setResetDraft] = useState<Record<string, string>>({});
  // USER_REQUEST approval drafts { [requestId]: password }
  const [approveDraft, setApproveDraft] = useState<Record<string, string>>({});
  const [rejectDraft, setRejectDraft] = useState<Record<string, string>>({});
  const isSuperAdmin = canManageUsers(currentUser.role); // users.manage (logins, roles)
  // Fix 11 G1 / G2: company settings (GST approval, manifest formats, e-invoice / tracking names, wipe) use their own
  // actions through can(), so a custom role with "Change company settings" ticked can use them
  const canEditSettings = can(currentUser, 'settings.edit');
  const wipeBtn = permissionButtonProps(currentUser, 'data.wipe');
  const canRequest = canRequestNewUser(currentUser.role);
  const pendingUserRequests = approvalRequests.filter(r => r.entityType === 'USER_REQUEST' && r.status === 'Pending');

  const resetUserForm = () => {
    setUName(''); setUEmail(''); setUPhone(''); setUTitle(''); setUPassword('');
    setURole('operations');
  };

  const submitAddUser = async () => {
    if (uBusy) return;
    setUBusy(true);
    try {
      const form = {
        name: uName.trim(),
        email: uEmail.trim().toLowerCase(),
        phone: uPhone.trim(),
        role: uRole,
        branch: uBranch.trim(),
        title: uTitle.trim(),
        password: uPassword,
      };
      if (isSuperAdmin) {
        const res = await createUserWithLogin(form);
        if (res.ok && res.loginCreated && res.password) {
          setRevealPw({ email: form.email, password: res.password, heading: 'Login Created' });
        }
        if (res.ok) resetUserForm();
      } else if (canRequest) {
        const res = requestNewUser(form);
        if (res.ok) {
          resetUserForm();
          showToast('success', 'Request Sent', 'Your new-user request was sent to the Approvals screen.');
        }
      }
    } finally {
      setUBusy(false);
    }
  };

  const submitResetPassword = async (userId: string) => {
    const pw = resetDraft[userId] || '';
    const target = users.find(u => u.id === userId);
    const noLogin = target ? !rosterHasLogin(target) : false;
    // A user with no login yet gets one created (same company, role and branch); reset on such a row does the same.
    const res = noLogin ? await createLoginForUser(userId, pw) : await resetUserPassword(userId, pw);
    if (res.ok) {
      setResetDraft(prev => ({ ...prev, [userId]: '' }));
      if (res.password) setRevealPw({ email: target?.email || '', password: res.password, heading: noLogin ? 'Login Created' : 'Password Reset' });
    }
  };

  // D2: Deactivate / Delete ask for a confirmation in the app's own dialog first.
  const [userAction, setUserAction] = useState<{ kind: 'deactivate' | 'delete'; userId: string } | null>(null);
  const actionTarget = userAction ? users.find(u => u.id === userAction.userId) : undefined;

  // Super Admin: change a user's login email (through the admin-users Edge Function; never from My Profile)
  const [emailDraft, setEmailDraft] = useState<Record<string, string>>({});
  const submitEmailChange = async (userId: string) => {
    const next = emailDraft[userId];
    if (!next) return;
    const res = await changeUserEmail(userId, next);
    if (res.ok) setEmailDraft(prev => { const c = { ...prev }; delete c[userId]; return c; });
  };

  const approveRequest = async (requestId: string) => {
    const pw = approveDraft[requestId] || '';
    const req = pendingUserRequests.find(r => r.id === requestId);
    const res = await approveUserRequest(requestId, pw);
    if (res.ok) {
      setApproveDraft(prev => ({ ...prev, [requestId]: '' }));
      if (res.loginCreated && res.password) {
        setRevealPw({ email: req?.requestedUser?.email || '', password: res.password, heading: 'Login Created' });
      }
    }
  };

  // Keep Settings previews synced with AppContext / Supabase hydration
  useEffect(() => {
    setLogoPreview(firmImage(firmDetails, 'logo') || null);
    setLetterheadPreview(firmImage(firmDetails, 'letterhead') || null);
    setSignaturePreview(firmImage(firmDetails, 'signature') || null);
    setSignatoryName((firmDetails as any).signatoryName || '');
    setEmailFromName((firmDetails as any).emailFromName || '');
    setEmailSignature((firmDetails as any).emailSignature || '');
    setBookingNotes((firmDetails as any).bookingConfirmationNotes || '');
    setSignatoryDesignation((firmDetails as any).signatoryDesignation || '');
    if (firmDetails.letterheadTagline) {
      setLetterheadTagline(firmDetails.letterheadTagline);
    }
  }, [firmDetails.logoUrl, firmDetails.letterheadUrl, firmDetails.signatureUrl, firmDetails.letterheadTagline]);

  const handleBrandingUpload = async (file: File, kind: BrandingAssetKind) => {
    setUploadingAsset(kind);
    try {
      // Fix 11 A10: the image goes to the company's own files folder (<workspace>/branding/); the firm profile keeps
      // its path, so every login of the company shows and prints the same image.
      const res = await uploadBrandingAsset(file, kind);
      if (!res.storedInSupabase || !res.storagePath) {
        showToast('error', 'Not saved', `The ${kind} was not saved for your company: ${res.message || 'upload failed'}. Try again.`);
        return;
      }
      if (kind === 'logo') {
        setLogoPreview(res.dataUrl);
        updateFirmDetails({ logoUrl: res.dataUrl, logoPath: res.storagePath });
      } else if (kind === 'letterhead') {
        setLetterheadPreview(res.dataUrl);
        updateFirmDetails({ letterheadUrl: res.dataUrl, letterheadPath: res.storagePath });
      } else if (kind === 'seal') {
        setCompanySeal(res.dataUrl);
        updateFirmDetails({ sealPath: res.storagePath });
      } else if (kind === 'signature') {
        setSignaturePreview(res.dataUrl);
        updateFirmDetails({ signatureUrl: res.dataUrl, signaturePath: res.storagePath });
      }

      showToast('success', 'Branding image saved', `${kind.charAt(0).toUpperCase()}${kind.slice(1)} saved for your company. It shows on HBLs, invoices and delivery orders for every login once the company data is saved.`);
    } catch (err: any) {
      showToast('error', 'Upload Error', err?.message || `Could not process ${kind} file.`);
    } finally {
      setUploadingAsset(null);
    }
  };

  const handleBrandingRemove = async (kind: BrandingAssetKind) => {
    if (kind === 'logo') {
      await removeBrandingAsset('logo', (firmDetails as any).logoPath || firmDetails.logoStoragePath);
      setLogoPreview(null);
      updateFirmDetails({ logoUrl: '', logoStoragePath: '', logoPath: '' });
      showToast('info', 'Logo Removed', 'Prints now show your company name only.');
    } else if (kind === 'letterhead') {
      await removeBrandingAsset('letterhead', (firmDetails as any).letterheadPath || firmDetails.letterheadStoragePath);
      setLetterheadPreview(null);
      updateFirmDetails({ letterheadUrl: '', letterheadStoragePath: '', letterheadPath: '' });
      showToast('info', 'Letterhead Removed', 'Restored clean header strip on PDFs.');
    } else if (kind === 'seal') {
      await removeBrandingAsset('seal', (firmDetails as any).sealPath);
      setCompanySeal(null);
      updateFirmDetails({ sealPath: '' });
      showToast('info', 'Seal Reset', 'Seal removed. HBLs will print without a stamp until you upload one.');
    } else if (kind === 'signature') {
      await removeBrandingAsset('signature', (firmDetails as any).signaturePath || firmDetails.signatureStoragePath);
      setSignaturePreview(null);
      updateFirmDetails({ signatureUrl: '', signatureStoragePath: '', signaturePath: '' });
      showToast('info', 'Signature Removed', 'Cleared custom signatory image.');
    }
  };

  // Firm Editable State (TS1: no silent placeholder GSTIN/PAN overrides)
  const [legalName, setLegalName] = useState(firmDetails.legalName || '');
  const [tradeName, setTradeName] = useState(firmDetails.tradeName || '');
  const [gstin, setGstin] = useState(firmDetails.gstin || '');
  const [pan, setPan] = useState(firmDetails.pan || '');
  const [cin, setCin] = useState((firmDetails as any).cin || '');
  const [iec, setIec] = useState(firmDetails.iec);
  const [customsBrokerLicence, setCustomsBrokerLicence] = useState((firmDetails as any).customsBrokerLicence || '');
  // D14: DG Shipping MTO registration
  const [mtoRegistrationNumber, setMtoRegistrationNumber] = useState((firmDetails as any).mtoRegistrationNumber || '');
  const [mtoExpiryDate, setMtoExpiryDate] = useState((firmDetails as any).mtoExpiryDate || '');
  const [vgmOfficerName, setVgmOfficerName] = useState((firmDetails as any).vgmOfficerName || '');
  const [vgmOfficerDesignation, setVgmOfficerDesignation] = useState((firmDetails as any).vgmOfficerDesignation || '');
  const [wipeConfirmOpen, setWipeConfirmOpen] = useState(false);
  const [wipeConfirmText, setWipeConfirmText] = useState('');
  const wipeCompanyName = (firmDetails.tradeName || firmDetails.legalName || '').trim();
  const wipeConfirmMatches = isWipeConfirmed(wipeConfirmText, wipeCompanyName);
  const [registeredAddress, setRegisteredAddress] = useState(firmDetails.registeredAddress);
  const [firmCity, setFirmCity] = useState(firmDetails.city || '');
  const [firmState, setFirmState] = useState(firmDetails.state || '');
  const [phone, setPhone] = useState(firmDetails.phone || '');
  const [whatsappNumber, setWhatsappNumber] = useState((firmDetails as any).whatsappNumber || firmDetails.mobile || '');
  const [email, setEmail] = useState(cleanEmail(firmDetails.email));
  const [website, setWebsite] = useState(firmDetails.website || '');
  const [trackingBaseUrl, setTrackingBaseUrl] = useState((firmDetails as any).trackingBaseUrl || '');
  const [quoteValidityDays, setQuoteValidityDays] = useState<number>(Number((firmDetails as any).quoteValidityDays) || 14);
  const [defaultCreditDays, setDefaultCreditDays] = useState<number>(Number((firmDetails as any).defaultCreditDays) || 0);
  const [imdgAmendment, setImdgAmendment] = useState<string>((firmDetails as any).imdgAmendment || '42-24');
  // C9: the clause follows the company's own state; a company can edit it. Prefill the derived clause when none is saved.
  const [lawJurisdiction, setLawJurisdiction] = useState<string>(
    (firmDetails as any).lawJurisdiction || lawJurisdictionClause(firmDetails as any)
  );
  const [firmErrors, setFirmErrors] = useState<Record<string, string>>({});
  // Fix 15b A3: the capitals hint is shown once (a screen preference of this browser)
  const [capsHintDismissed, setCapsHintDismissed] = useState<boolean>(() => safeReadJson<boolean>('maps_fix15b_caps_hint_seen', false) === true);

  // Fix 11 B9: every field of this form, as the company profile holds it. The form is refreshed from the company
  // profile only while nobody is typing in it; if a colleague changed the profile meanwhile, a note offers to reload.
  const firmFormOf = (f: any) => ({
    legalName: f.legalName || '', tradeName: f.tradeName || '', gstin: f.gstin || '', pan: f.pan || '', cin: f.cin || '',
    iec: f.iec || '', customsBrokerLicence: f.customsBrokerLicence || '', mtoRegistrationNumber: f.mtoRegistrationNumber || '',
    mtoExpiryDate: f.mtoExpiryDate || '', vgmOfficerName: f.vgmOfficerName || '', vgmOfficerDesignation: f.vgmOfficerDesignation || '',
    registeredAddress: f.registeredAddress || '', city: f.city || '', state: f.state || '', phone: f.phone || '', whatsappNumber: f.whatsappNumber || f.mobile || '',
    email: cleanEmail(f.email), website: f.website || '', trackingBaseUrl: f.trackingBaseUrl || '',
    quoteValidityDays: Number(f.quoteValidityDays) || 14, defaultCreditDays: Number(f.defaultCreditDays) || 0,
    imdgAmendment: f.imdgAmendment || '42-24', lawJurisdiction: f.lawJurisdiction || lawJurisdictionClause(f),
  });
  type FirmForm = ReturnType<typeof firmFormOf>;
  const firmFormNow: FirmForm = {
    legalName, tradeName, gstin, pan, cin, iec: iec || '', customsBrokerLicence, mtoRegistrationNumber, mtoExpiryDate, vgmOfficerName,
    vgmOfficerDesignation, registeredAddress: registeredAddress || '', city: firmCity, state: firmState, phone, whatsappNumber, email, website, trackingBaseUrl,
    quoteValidityDays, defaultCreditDays, imdgAmendment, lawJurisdiction,
  };
  const [firmFormBase, setFirmFormBase] = useState<FirmForm>(() => firmFormOf(firmDetails));
  const firmFormDirty = JSON.stringify(firmFormNow) !== JSON.stringify(firmFormBase);
  const [firmServerChanged, setFirmServerChanged] = useState(false);
  const fillFirmForm = (v: FirmForm) => {
    setLegalName(v.legalName); setTradeName(v.tradeName); setGstin(v.gstin); setPan(v.pan); setCin(v.cin); setIec(v.iec);
    setCustomsBrokerLicence(v.customsBrokerLicence); setMtoRegistrationNumber(v.mtoRegistrationNumber); setMtoExpiryDate(v.mtoExpiryDate);
    setVgmOfficerName(v.vgmOfficerName); setVgmOfficerDesignation(v.vgmOfficerDesignation); setRegisteredAddress(v.registeredAddress); setFirmCity(v.city); setFirmState(v.state);
    setPhone(v.phone); setWhatsappNumber(v.whatsappNumber); setEmail(v.email); setWebsite(v.website); setTrackingBaseUrl(v.trackingBaseUrl);
    setQuoteValidityDays(v.quoteValidityDays); setDefaultCreditDays(v.defaultCreditDays); setImdgAmendment(v.imdgAmendment);
    setLawJurisdiction(v.lawJurisdiction);
    setFirmFormBase(v);
    setFirmServerChanged(false);
  };
  const companyFirmForm = JSON.stringify(firmFormOf(firmDetails));
  useEffect(() => {
    const v = JSON.parse(companyFirmForm) as FirmForm;
    if (companyFirmForm === JSON.stringify(firmFormBase)) return;
    if (!firmFormDirty) fillFirmForm(v);
    else setFirmServerChanged(true);
  }, [companyFirmForm]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fix 9 (A9): the company's saved branches (synced); the sample branches are shown to the demo company only
  const savedBranches = (branchOffices || []).map(b => ({ code: b.code || b.id, name: b.name, address: b.address, ops: b.stateName || b.stateCode, gstin: b.gstin || '—', saved: true, id: b.id, active: b.active !== false }));
  const branches: Array<{ code: string; name: string; role?: string; address?: string; ops?: string; gstin?: string; saved?: boolean; id?: string; active?: boolean }> = isNewTenantWorkspace()
    ? [...((((firmDetails as any).branches as any[]) || [])), ...savedBranches]
    : [...DEMO_BRANCHES(firmDetails), ...savedBranches];
  const [showBranchForm, setShowBranchForm] = useState(false);
  const [editBranchId, setEditBranchId] = useState<string | null>(null); // B27: edit a saved branch
  const branchPerm = usePermission();

  // Fix 14 N5: the same plain words as the job's History (the saved rows are never changed)
  const auditWords = (l: { action: string; details: string; oldValue?: string; newValue?: string }): [string, string] => [plainAuditAction(l.action), plainAuditDetails(l.action, l.details || '', l)];
  const auditModules = [...new Set(auditLogs.map(l => l.module).filter(Boolean))].sort();
  const [auditShown, setAuditShown] = useState(200); // a long history is drawn 200 rows at a time
  const filteredLogs = sortAuditNewestFirst(auditLogs).filter(log => {
    const q = auditSearch.trim().toLowerCase();
    const matchesSearch = !q || `${log.action} ${log.details} ${log.user} ${log.entityId}`.toLowerCase().includes(q) || auditWords(log).join(' ').toLowerCase().includes(q);
    const matchesModule = selectedAuditModule === 'ALL' || log.module === selectedAuditModule;
    return matchesSearch && matchesModule;
  });

  const exportAuditCsv = () => {
    const headers = '\ufeffWhen (IST),Who,What,Where,Record,Details,Before,After\n';
    const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`; // never run as a formula
    const rows = filteredLogs.map(l => { const [what, detail] = auditWords(l); return [auditTimeText(l.timestamp), l.user, what, l.module, l.entityId, detail, l.oldValue || '', l.newValue || ''].map(cell).join(','); }).join('\n');
    const blob = new Blob([headers + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Audit_Log_${getSystemDateISO()}.csv`;
    a.click();
    showToast('success', 'Audit Log Exported', 'Downloaded CSV history');
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1C2D4A]">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-[#F4EFE6] flex items-center gap-2">
            <Settings className="w-6 h-6 text-[#E88B2A]" />
            Company Settings
          </h1>
          <p className="text-xs text-[#A8A299] mt-0.5">
            Company details, logo, bank accounts, users, numbering and history
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#1C2D4A] pb-1 overflow-x-auto text-xs">
        {[
          { id: 'firm', label: 'Firm Identity & Tax' },
          { id: 'branding', label: 'Firm Branding & Letterhead' },
          { id: 'bank', label: 'Bank Accounts & UPI' },
          { id: 'rates', label: `Exchange Rates (${exchangeRates.length})` },
          { id: 'charges', label: `Charge Master (${chargeMaster.length})` },
          { id: 'tally', label: 'Tally Ledgers' },
          { id: 'import', label: 'Import' },
          { id: 'users', label: `Users & Roles (${users.length})` },
          { id: 'audit', label: `Audit Log (${auditLogs.length})` },
          { id: 'numbering', label: 'Document Numbering Series' },
          { id: 'integrations', label: 'Connections' },
          { id: 'branches', label: `Branch Management (${branches.length})` },
          { id: 'approvals', label: 'Approvals' },
          { id: 'ports', label: 'Ports' },
          // Fix 13
          { id: 'ai', label: 'AI' },
          { id: 'cutoffs', label: 'Cut-offs' },
          { id: 'quotes', label: 'Quotes' }
          // Fix 10 B24: the Subscription tab is hidden (Aman sets prices outside the app)
        ].map(t => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id as any)}
            className={`px-3 py-1.5 rounded-t-lg font-semibold transition-colors whitespace-nowrap ${
              activeTab === t.id
                ? 'bg-[#16263F] text-[#E88B2A] border-b-2 border-[#E88B2A]'
                : 'text-[#A8A299] hover:text-[#F4EFE6]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: FIRM */}
      {activeTab === 'firm' && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const errs: Record<string, string> = {};
            const cleanLegal = (legalName || '').trim().slice(0, 100);
            const cleanTrade = (tradeName || '').trim().slice(0, 100) || cleanLegal;
            if (!cleanLegal) errs.legalName = 'Registered Legal Entity Name cannot be blank.';
            const cleanGstin = (gstin || '').trim().toUpperCase();
            if (cleanGstin) {
              const gstinRes = validateGSTIN(cleanGstin);
              if (!gstinRes.isValid) errs.gstin = gstinRes.message;
            }
            const cleanPan = (pan || '').trim().toUpperCase();
            if (cleanPan) {
              const panRes = validatePAN(cleanPan);
              if (!panRes.isValid) errs.pan = panRes.message;
            }
            // Fix 15b A1 / A2: a CIN that is not a CIN, and an IEC that is not 10 letters or digits, are not saved
            const cinRes = validateCIN(cin);
            if (!cinRes.isValid) errs.cin = cinRes.message;
            const iecRes = iecProblem(iec);
            if (iecRes) errs.iec = iecRes;
            setFirmErrors(errs);
            if (Object.keys(errs).length > 0) {
              showToast('error', 'Validation Failed', Object.values(errs)[0]);
              return;
            }
            const payload = {
              legalName: cleanLegal,
              tradeName: cleanTrade,
              gstin: cleanGstin,
              pan: cleanPan,
              cin: (cin || '').trim().toUpperCase(),
              iec: (iec || '').trim().toUpperCase(),
              customsBrokerLicence: (customsBrokerLicence || '').trim().toUpperCase(),
              mtoRegistrationNumber: (mtoRegistrationNumber || '').trim(),
              mtoExpiryDate: (mtoExpiryDate || '').trim(),
              vgmOfficerName: (vgmOfficerName || '').trim(),
              vgmOfficerDesignation: (vgmOfficerDesignation || '').trim(),
              registeredAddress: (registeredAddress || '').trim(),
              city: firmCity.trim(),
              state: firmState.trim(),
              phone: (phone || '').trim(),
              whatsappNumber: (whatsappNumber || '').trim(),
              mobile: (whatsappNumber || '').trim(),
              email: cleanEmail(email),
              website: (website || '').trim(),
              trackingBaseUrl: (trackingBaseUrl || '').trim(),
              quoteValidityDays: Math.max(1, Number(quoteValidityDays) || 14),
              defaultCreditDays: Math.min(365, Math.max(0, Math.floor(Number(defaultCreditDays) || 0))),
              imdgAmendment: (imdgAmendment || '42-24').trim(),
              lawJurisdiction: lawJurisdiction.trim(),
              firmUpdatedAt: new Date().toISOString(),
            };
            setIsSavingFirm(true);
            fillFirmForm(firmFormOf({ ...firmDetails, ...payload }));
            updateFirmDetails(payload as any);
            // Fix 11 B9: "Saved" only once the company copy (which every login reads) has it
            const saved = await saveCompanyNow();
            await saveFirmIdentityToSupabase(payload); // names, GSTIN, PAN, IEC on the company row too
            setIsSavingFirm(false);
            if (saved.ok) {
              showToast('success', 'Firm Details Saved', 'Saved for your whole company: every login sees them on Invoices, DOs and HBLs.');
            } else {
              showToast('warning', 'Firm Details Not Saved Yet', `${saved.reason} Your changes are kept and will be saved when the connection is back.`);
            }
          }}
          className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-4"
        >
          <span className="font-bold text-sm text-[#F4EFE6] block pb-2 border-b border-[#1C2D4A]">
            Company details
          </span>
          {firmServerChanged && (
            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-[#E88B2A]/10 border border-[#E88B2A]/40 text-[11px] text-[#F4EFE6]" data-colleague-changed="firm">
              <span>A colleague changed these details while you were typing. Reload values? (Your typing is kept until you choose.)</span>
              <button type="button" onClick={() => fillFirmForm(firmFormOf(firmDetails))} className="px-2.5 py-1 rounded bg-[#E88B2A] text-slate-950 font-bold">Reload values</button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[#A8A299] font-semibold">Legal Entity Name</label>
                <span className="text-[10px] font-mono text-[#6E6A64]">{legalName.length}/100</span>
              </div>
              <input
                type="text"
                maxLength={100}
                value={legalName}
                onChange={e => setLegalName(e.target.value.slice(0, 100))}
                className="w-full bg-[#16263F] border border-[#26395A] focus:border-[#E88B2A] rounded-lg p-2 text-[#F4EFE6] font-semibold focus:outline-hidden"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[#A8A299] font-semibold">Brand / Trade Name</label>
                <span className="text-[10px] font-mono text-[#E88B2A]">{tradeName.length}/100</span>
              </div>
              <input
                type="text"
                maxLength={100}
                value={tradeName}
                onChange={e => setTradeName(e.target.value.slice(0, 100))}
                placeholder="Up to 100 characters — shown on Invoices & DOs"
                className="w-full bg-[#16263F] border border-[#26395A] focus:border-[#E88B2A] rounded-lg p-2 text-[#F4EFE6] focus:outline-hidden"
              />
            </div>

            {/* GSTIN & Tax Identifiers */}
            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">GSTIN Number (15-Char)</label>
              <input
                type="text"
                value={gstin}
                onChange={e => {
                  const val = e.target.value.toUpperCase();
                  setGstin(val);
                  if (val.length >= 12) setPan(val.substring(2, 12));
                  if (firmErrors.gstin) setFirmErrors(prev => ({ ...prev, gstin: '' }));
                }}
                maxLength={15}
                placeholder="15-character GSTIN (e.g. 24XXXXX1234X1Z5)"
                className="w-full bg-[#16263F] border border-[#26395A] focus:border-[#E88B2A] rounded-lg p-2 text-[#F4EFE6] font-mono font-bold uppercase focus:outline-hidden"
              />
              {firmErrors.gstin && <p className="text-[10px] text-rose-400 mt-0.5">{firmErrors.gstin}</p>}
              {!firmErrors.gstin && gstinPanWarning(gstin, pan) && <p className="text-[10px] text-amber-400 mt-0.5" data-gstin-pan-warning>{gstinPanWarning(gstin, pan)}</p>}
            </div>

            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">PAN Number</label>
              <input
                type="text"
                value={pan}
                onChange={e => {
                  setPan(e.target.value.toUpperCase());
                  if (firmErrors.pan) setFirmErrors(prev => ({ ...prev, pan: '' }));
                }}
                maxLength={10}
                placeholder="10-character PAN (e.g. XXXXX1234X)"
                className="w-full bg-[#16263F] border border-[#26395A] focus:border-[#E88B2A] rounded-lg p-2 text-[#F4EFE6] font-mono uppercase focus:outline-hidden"
              />
              {firmErrors.pan && <p className="text-[10px] text-rose-400 mt-0.5">{firmErrors.pan}</p>}
            </div>

            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Corporate Identification No. (CIN)</label>
              <input
                type="text"
                value={cin}
                data-firm-cin
                onChange={e => { setCin(e.target.value.toUpperCase()); if (firmErrors.cin) setFirmErrors(prev => ({ ...prev, cin: '' })); }}
                onBlur={() => { const r = validateCIN(cin); setFirmErrors(prev => ({ ...prev, cin: r.isValid ? '' : r.message })); }}
                maxLength={21}
                placeholder="21-character CIN (companies only)"
                className={`w-full bg-[#16263F] border ${firmErrors.cin ? 'border-rose-500' : 'border-[#26395A]'} focus:border-[#E88B2A] rounded-lg p-2 text-[#F4EFE6] font-mono uppercase focus:outline-hidden`}
              />
              {firmErrors.cin && <p className="text-[10px] text-rose-400 mt-0.5" data-cin-error>{firmErrors.cin}</p>}
              {!cin.trim() && needsCin({ legalName, gstin }) && (
                <p className="text-[10px] text-amber-400 mt-0.5">
                  A company needs its CIN before quotes, invoices, HBLs and delivery orders print. A proprietor, partnership or LLP leaves it empty.
                </p>
              )}
            </div>

            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Importer Exporter Code (IEC)</label>
              <input
                type="text"
                value={iec}
                data-firm-iec
                onChange={e => { setIec(e.target.value.toUpperCase()); if (firmErrors.iec) setFirmErrors(prev => ({ ...prev, iec: '' })); }}
                maxLength={10}
                placeholder="10-char DGFT IEC"
                className={`w-full bg-[#16263F] border ${firmErrors.iec ? 'border-rose-500' : 'border-[#26395A]'} focus:border-[#E88B2A] rounded-lg p-2 text-[#F4EFE6] font-mono uppercase focus:outline-hidden`}
              />
              {firmErrors.iec && <p className="text-[10px] text-rose-400 mt-0.5">{firmErrors.iec}</p>}
              {!firmErrors.iec && iecWarning(iec, pan) && <p className="text-[10px] text-amber-400 mt-0.5" data-iec-warning>{iecWarning(iec, pan)}</p>}
            </div>

            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Customs Broker (CB) Licence No. <span className="font-normal text-[#6E6A64]">(Optional — only if licensed CB)</span></label>
              <input
                type="text"
                value={customsBrokerLicence}
                onChange={e => setCustomsBrokerLicence(e.target.value.toUpperCase())}
                placeholder="Printed on EGM Box 13"
                className="w-full bg-[#16263F] border border-[#26395A] focus:border-[#E88B2A] rounded-lg p-2 text-[#F4EFE6] font-mono uppercase focus:outline-hidden"
              />
            </div>

            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">DG Shipping MTO Registration No. <span className="font-normal text-[#6E6A64]">(printed on every HBL)</span></label>
              <input
                type="text"
                data-mto-number
                value={mtoRegistrationNumber}
                onChange={e => setMtoRegistrationNumber(e.target.value.toUpperCase())}
                placeholder="e.g. MTO/DGS/12345"
                className="w-full bg-[#16263F] border border-[#26395A] focus:border-[#E88B2A] rounded-lg p-2 text-[#F4EFE6] font-mono uppercase focus:outline-hidden"
              />
            </div>

            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">MTO Registration Expiry <span className="font-normal text-[#6E6A64]">(blocks final HBL once past)</span></label>
              <input
                type="date"
                data-mto-expiry
                value={toInputDate(mtoExpiryDate)}
                onChange={e => setMtoExpiryDate(fromInputDate(e.target.value))}
                className="w-full bg-[#16263F] border border-[#26395A] focus:border-[#E88B2A] rounded-lg p-2 text-[#F4EFE6] focus:outline-hidden"
              />
            </div>

            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Named VGM Officer</label>
              <input
                type="text"
                value={vgmOfficerName}
                onChange={e => setVgmOfficerName(e.target.value)}
                placeholder="Printed on VGM Box 6"
                className="w-full bg-[#16263F] border border-[#26395A] focus:border-[#E88B2A] rounded-lg p-2 text-[#F4EFE6] focus:outline-hidden"
              />
            </div>

            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">VGM Officer Designation</label>
              <input
                type="text"
                value={vgmOfficerDesignation}
                onChange={e => setVgmOfficerDesignation(e.target.value)}
                placeholder="e.g. Documentation Manager"
                className="w-full bg-[#16263F] border border-[#26395A] focus:border-[#E88B2A] rounded-lg p-2 text-[#F4EFE6] focus:outline-hidden"
              />
            </div>

            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Official Phone Number</label>
              <input
                type="text"
                value={phone}
                onChange={e => setPhone(e.target.value)}
                placeholder="+91 2836 ..."
                className="w-full bg-[#16263F] border border-[#26395A] focus:border-[#E88B2A] rounded-lg p-2 text-[#F4EFE6] focus:outline-hidden"
              />
            </div>

            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">WhatsApp Business Number</label>
              <input
                type="text"
                value={whatsappNumber}
                onChange={e => setWhatsappNumber(e.target.value)}
                placeholder="+91 ... (leave blank to hide Customer Portal WA button)"
                className="w-full bg-[#16263F] border border-[#26395A] focus:border-[#E88B2A] rounded-lg p-2 text-[#F4EFE6] font-mono focus:outline-hidden"
              />
            </div>

            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Official Invoicing Email (Company Mailbox)</label>
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value.toLowerCase())}
                placeholder="accounts@yourcompany.com"
                className="w-full bg-[#16263F] border border-[#26395A] focus:border-[#E88B2A] rounded-lg p-2 text-[#F4EFE6] focus:outline-hidden"
              />
              {email && isPersonalMailbox(email) && (
                <p className="text-[10px] text-amber-400 mt-0.5">
                  Warning: Personal mailbox detected ({email.split('@')[1]}). Use a company domain email for official tax invoices.
                </p>
              )}
            </div>

            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Company Website / Domain</label>
              <input
                type="text"
                value={website}
                onChange={e => setWebsite(e.target.value)}
                placeholder="e.g. yourcompany.com"
                className="w-full bg-[#16263F] border border-[#26395A] focus:border-[#E88B2A] rounded-lg p-2 text-[#F4EFE6] focus:outline-hidden"
              />
            </div>

            <div>
              <label className="block text-[#A8A299] mb-1 font-semibold">Tracking Base URL</label>
              <input
                type="text"
                value={trackingBaseUrl}
                onChange={e => setTrackingBaseUrl(e.target.value)}
                placeholder="e.g. https://track.yourcompany.com"
                className="w-full bg-[#16263F] border border-[#26395A] focus:border-[#E88B2A] rounded-lg p-2 text-[#F4EFE6] font-mono focus:outline-hidden"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">Quote Default Validity (Days)</label>
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={quoteValidityDays}
                  onChange={e => setQuoteValidityDays(Math.max(1, Number(e.target.value) || 14))}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                />
              </div>
              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">Default Invoice Credit Days</label>
                <input
                  type="number"
                  min={0}
                  max={365}
                  value={defaultCreditDays}
                  onChange={e => setDefaultCreditDays(Math.min(365, Math.max(0, Number(e.target.value) || 0)))}
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                  data-default-credit-days
                />
                <p className="text-[10px] text-[#6E6A64] mt-0.5">Used when the party has no credit days in Party Master (0 = due on receipt).</p>
              </div>
              <div>
                <label className="block text-[#A8A299] mb-1 font-semibold">IMDG Code Amendment</label>
                <input
                  type="text"
                  value={imdgAmendment}
                  onChange={e => setImdgAmendment(e.target.value)}
                  placeholder="42-24"
                  className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-mono"
                />
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[#A8A299] mb-1 font-semibold">B/L Governing Law &amp; Jurisdiction Clause</label>
              <textarea
                value={lawJurisdiction}
                onChange={e => setLawJurisdiction(e.target.value)}
                rows={2}
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] text-[11px]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[#A8A299] mb-1 font-semibold">Registered Office Address</label>
            <textarea
              value={registeredAddress}
              onChange={e => setRegisteredAddress(e.target.value)}
              rows={2}
              className="w-full bg-[#16263F] border border-[#26395A] focus:border-[#E88B2A] rounded-lg p-2 text-[#F4EFE6] focus:outline-hidden"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-[#A8A299] font-semibold">
              <span className="block mb-1">City (printed as the place of issue of a B/L)</span>
              <input type="text" data-firm-city value={firmCity} onChange={e => setFirmCity(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-normal" />
            </label>
            <label className="block text-[#A8A299] font-semibold">
              <span className="block mb-1">State (names the courts on B/Ls and invoices)</span>
              <input type="text" data-firm-state value={firmState} onChange={e => setFirmState(e.target.value)} className="w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6] font-normal" />
            </label>
          </div>
          {/* Fix 15b A3: a one-time hint, nothing is changed by itself */}
          {!capsHintDismissed && hasOddCapitals({ city: firmCity, state: firmState, registeredAddress }) && (
            <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg bg-amber-950/40 border border-amber-800 text-[11px] text-amber-200" data-caps-hint>
              <span>Check the capitals in your city and state (and the address): a letter at the end of a word is in capitals.</span>
              <button type="button" onClick={() => { setCapsHintDismissed(true); safeWriteJson('maps_fix15b_caps_hint_seen', true); }} className="px-2 py-0.5 rounded border border-amber-700 text-amber-200 font-semibold">Got it</button>
            </div>
          )}

          {/* Round 11b: Manifest formats approved — Super Admin only; default OFF */}
          <div className="rounded-lg bg-[#16263F] border border-[#26395A] p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[#F4EFE6] font-bold text-xs">Manifest formats approved</div>
                <p className="text-[11px] text-[#A8A299] mt-0.5">
                  When OFF (default), every VGM / EGM / IGM print carries a visible
                  "DRAFT — check before filing" mark. Only Super Admin can switch it on,
                  once a customs broker has reviewed the printed format.
                </p>
                <p className="text-[10px] text-[#6E6A64] mt-1">
                  Status: <strong className={(firmDetails as any).manifestFormatsApproved ? 'text-emerald-400' : 'text-amber-300'}>
                    {(firmDetails as any).manifestFormatsApproved ? 'Approved — DRAFT mark hidden' : 'Not approved — DRAFT mark shown'}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                disabled={!canEditSettings}
                onClick={() => {
                  const next = !(firmDetails as any).manifestFormatsApproved;
                  updateFirmDetails({ manifestFormatsApproved: next } as any);
                  showToast(
                    next ? 'success' : 'info',
                    next ? 'Manifest formats approved' : 'Manifest approval withdrawn',
                    next
                      ? 'VGM / EGM / IGM prints will no longer carry the DRAFT mark.'
                      : 'VGM / EGM / IGM prints will again carry a visible DRAFT mark.'
                  );
                }}
                className={`shrink-0 px-3 py-1.5 rounded-lg font-bold text-[11px] ${
                  (firmDetails as any).manifestFormatsApproved
                    ? 'bg-emerald-900 text-emerald-200 border border-emerald-700'
                    : 'bg-amber-900/60 text-amber-200 border border-amber-700'
                } ${!canEditSettings ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer hover:brightness-110'}`}
                title={canEditSettings ? 'Toggle manifest format approval' : cannotReason(currentUser, 'settings.edit')}
              >
                {(firmDetails as any).manifestFormatsApproved ? 'Switch Off' : 'Approve Formats'}
              </button>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={isSavingFirm}
              className="px-4 py-2 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs transition-colors shadow-md shadow-[#E88B2A]/20 cursor-pointer disabled:opacity-60 flex items-center gap-1.5"
            >
              {isSavingFirm && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{isSavingFirm ? 'Saving Changes...' : 'Save Profile Changes'}</span>
            </button>
          </div>
        </form>
      )}
      {/* Fix 15b S2: "Modules you use" (saved at once, separate from the firm form) */}
      {activeTab === 'firm' && <React.Suspense fallback={null}><ModulesPanel /></React.Suspense>}

      {/* TAB 2: FIRM BRANDING & LETTERHEAD */}
      {activeTab === 'branding' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#1C2D4A]">
            <div>
              <span className="font-bold text-sm text-[#F4EFE6] block">
                Custom Firm Branding, Letterhead & Digital Signatures
              </span>
              <p className="text-[11px] text-[#A8A299]">
                Uploaded images are saved in your company files and print on HBLs, GST Tax Invoices, and Delivery Orders
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-sky-950 text-sky-300 font-mono text-[10px] border border-sky-800 flex items-center gap-1">
                <Cloud className="w-3 h-3" />
                Folder: your company / branding
              </span>
              <span className="px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 font-mono text-[10px] border border-emerald-800">
                Active on HBL · Invoice · DO PDFs
              </span>
            </div>
          </div>

          {/* Live Dynamic PDF Letterhead Strip Preview */}
          <div className="bg-white text-slate-900 rounded-xl border border-[#26395A] p-4 shadow-inner space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Letterhead preview (HBL · Tax Invoice · Delivery Order)
              </span>
              <span className="text-[10px] font-mono font-semibold text-emerald-700">
                {(firmDetails as any).logoPath ? '✓ Saved for your company' : firmDetails.logoUrl ? 'Only in this browser: upload again to share it' : 'No logo yet'}
              </span>
            </div>

            {letterheadPreview && (
              <div className="w-full max-h-20 overflow-hidden rounded border border-slate-200 bg-white flex items-center justify-center">
                <img
                  src={letterheadPreview}
                  alt="Letterhead Header Strip"
                  className="max-h-20 w-full object-contain"
                  crossOrigin="anonymous"
                  onError={() => {
                    const cached = firmImage(firmDetails, 'letterhead');
                    if (cached && cached !== letterheadPreview) setLetterheadPreview(cached);
                  }}
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                {logoPreview ? (
                  <img
                    src={logoPreview}
                    alt="Company Logo"
                    className="h-12 max-w-[160px] object-contain"
                    crossOrigin="anonymous"
                    onError={() => {
                      const cached = firmImage(firmDetails, 'logo');
                      if (cached && cached !== logoPreview) setLogoPreview(cached);
                    }}
                  />
                ) : null}
                <div>
                  <div className="text-base font-bold text-slate-900 leading-tight">{firmDetails.legalName}</div>
                  <div className="text-[10px] font-bold tracking-[0.18em] text-[#C2640A] uppercase mt-0.5">
                    {letterheadTagline}
                  </div>
                  <div className="text-[10px] text-slate-600 mt-0.5">{firmDetails.registeredAddress}</div>
                </div>
              </div>

              <div className="text-right text-[10px] text-slate-600 font-mono">
                <div>GSTIN: <strong className="text-slate-900">{firmDetails.gstin}</strong></div>
                <div>PAN: <strong className="text-slate-900">{firmDetails.pan}</strong></div>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center gap-2">
              <label className="text-[10px] font-bold text-slate-600 uppercase">Letterhead Subtitle:</label>
              <input
                type="text"
                value={letterheadTagline}
                onChange={e => setLetterheadTagline(e.target.value)}
                className="flex-1 min-w-[220px] bg-slate-50 border border-slate-300 rounded px-2.5 py-1 text-[11px] text-slate-900 focus:outline-none focus:border-[#E88B2A]"
              />
              <button
                type="button"
                onClick={async () => {
                  updateFirmDetails({ letterheadTagline });
                  // Fix 11 B9: the subtitle is part of the company profile (no longer a login's own setting)
                  const taglineSaved = await saveCompanyNow();
                  if (taglineSaved.ok) showToast('success', 'Letterhead Subtitle Saved', 'Updated header subtitle for Invoices & HBLs.');
                  else showToast('warning', 'Subtitle Not Saved Yet', `${taglineSaved.reason} It is kept and will be saved when the connection is back.`);
                }}
                className="px-3 py-1 rounded bg-[#E88B2A] hover:bg-[#d47b1c] text-slate-950 font-bold text-[10px]"
              >
                Save Tagline
              </button>
            </div>

            <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Check it on a real PDF:
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {hbls[0] && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!firmDetails.legalName?.trim() || !validateGSTIN(firmDetails.gstin || '').isValid) {
                        showToast('error', 'Incomplete Firm Tax Identity', 'Save a valid Legal Name and 15-char GSTIN under Firm Identity before generating live statutory documents.');
                        return;
                      }
                      setActivePrintDoc({ type: 'HBL', data: hbls[0] });
                    }}
                    className="px-2.5 py-1 rounded bg-slate-900 hover:bg-slate-800 text-white font-semibold text-[10px] flex items-center gap-1"
                  >
                    <Eye className="w-3 h-3 text-[#E88B2A]" />
                    Preview HBL PDF
                  </button>
                )}
                {invoices.find(i => i.invoiceType !== 'Credit Note' && i.invoiceType !== 'Debit Note') && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!firmDetails.legalName?.trim() || !validateGSTIN(firmDetails.gstin || '').isValid) {
                        showToast('error', 'Incomplete Firm Tax Identity', 'Save a valid Legal Name and 15-char GSTIN under Firm Identity before generating GST Tax Invoices.');
                        return;
                      }
                      // C3: preview a real tax invoice, never a credit / debit note
                      setActivePrintDoc({ type: 'INVOICE', data: invoices.find(i => i.invoiceType !== 'Credit Note' && i.invoiceType !== 'Debit Note')! });
                    }}
                    className="px-2.5 py-1 rounded bg-slate-900 hover:bg-slate-800 text-white font-semibold text-[10px] flex items-center gap-1"
                  >
                    <Eye className="w-3 h-3 text-[#E88B2A]" />
                    Preview Tax Invoice PDF
                  </button>
                )}
                {deliveryOrders[0] && (
                  <button
                    type="button"
                    onClick={() => setActivePrintDoc({ type: 'DO', data: deliveryOrders[0] })}
                    className="px-2.5 py-1 rounded bg-slate-900 hover:bg-slate-800 text-white font-semibold text-[10px] flex items-center gap-1"
                  >
                    <Eye className="w-3 h-3 text-[#E88B2A]" />
                    Preview Delivery Order PDF
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Asset 1: Company Logo */}
            <div className="bg-[#16263F] border border-[#26395A] rounded-xl p-3.5 space-y-3 flex flex-col justify-between">
              <div>
                <span className="font-bold text-xs text-[#F4EFE6] flex items-center gap-1.5">
                  <Image className="w-4 h-4 text-[#E88B2A]" />
                  Company Logo (PDF Header)
                </span>
                <p className="text-[10px] text-[#A8A299] mt-1">
                  Rendered in header blocks of HBLs, GST Tax Invoices, and Delivery Orders.
                </p>
                <p className="text-[10px] text-amber-300/90 mt-0.5" data-upload-hint="logo">
                  PNG with transparent background, at least 400 px wide. It is shown whole, never stretched.
                </p>

                <div className="mt-3 aspect-video bg-white border-2 border-dashed border-[#26395A] rounded-lg flex flex-col items-center justify-center p-3 text-center">
                  {logoPreview ? (
                    <img src={logoPreview} alt="Logo Preview" className="max-h-16 object-contain" crossOrigin="anonymous" />
                  ) : (
                    <div className="text-center" data-doc="no-logo-note">
                      <span className="font-bold text-xs text-slate-900 block">{firmDetails.tradeName || firmDetails.legalName || 'Your company name'}</span>
                      <span className="text-[9px] text-slate-500">No logo uploaded — your company name is shown on prints</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-slate-950 font-bold cursor-pointer transition-colors text-center">
                  {uploadingAsset === 'logo' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                  {uploadingAsset === 'logo' ? 'Uploading...' : (logoPreview ? 'Change Logo' : 'Upload New Logo')}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={uploadingAsset !== null}
                    onChange={async e => {
                      const file = e.target.files?.[0];
                      if (file) await handleBrandingUpload(file, 'logo');
                      e.target.value = '';
                    }}
                  />
                </label>

                {logoPreview && (
                  <button
                    type="button"
                    onClick={() => handleBrandingRemove('logo')}
                    className="w-full flex items-center justify-center gap-1 text-[10px] text-rose-300 hover:text-rose-200 py-0.5 transition-colors"
                  >
                    <Trash2 className="w-3 h-3" />
                    Remove Custom Logo
                  </button>
                )}
              </div>
            </div>

            {/* Asset 2: Official Company Seal (Printed on HBL) */}
            <div className="bg-[#16263F] border border-[#E88B2A]/50 shadow-md shadow-[#E88B2A]/5 rounded-xl p-3.5 space-y-3 flex flex-col justify-between relative overflow-hidden">
              <div className="absolute top-0 right-0 bg-[#E88B2A] text-slate-950 text-[9px] font-black px-2 py-0.5 rounded-bl uppercase">
                HBL Print Box
              </div>
              <div>
                <span className="font-bold text-xs text-[#F4EFE6] flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#E88B2A]" />
                  Company Seal (HBL)
                </span>
                <p className="text-[10px] text-[#A8A299] mt-1">
                  Printed in the Carrier Seal box in the top-right quadrant of House Bills of Lading.
                </p>
                <p className="text-[10px] text-amber-300/90 mt-0.5" data-upload-hint="seal">
                  Square PNG with transparent background, at least 400 × 400 px. Prints only on issued documents.
                </p>

                <div className="mt-3 aspect-video bg-white border-2 border-dashed border-[#26395A] rounded-lg flex flex-col items-center justify-center p-2 text-center shadow-inner overflow-hidden">
                  {companySeal ? (
                    <img
                      src={companySeal}
                      alt="Company Seal on HBL"
                      className="max-h-16 max-w-full object-contain"
                    />
                  ) : (
                    <span className="text-[10px] text-slate-500 px-3">
                      No company seal uploaded yet. Released B/Ls will not print a stamp until uploaded.
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-slate-950 font-bold cursor-pointer transition-colors text-center text-xs shadow-sm">
                  {uploadingAsset === 'seal' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                  {uploadingAsset === 'seal' ? 'Uploading...' : (companySeal ? 'Change HBL Seal' : 'Upload HBL Seal')}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={uploadingAsset !== null}
                    onChange={async e => {
                      const file = e.target.files?.[0];
                      if (file) await handleBrandingUpload(file, 'seal');
                      e.target.value = '';
                    }}
                  />
                </label>

                {companySeal && (
                  <button
                    type="button"
                    onClick={() => handleBrandingRemove('seal')}
                    className="w-full flex items-center justify-center gap-1 text-[10px] text-rose-300 hover:text-rose-200 py-0.5 transition-colors"
                  >
                    <Trash2 className="w-3 h-3" />
                    Remove Custom Seal
                  </button>
                )}
              </div>
            </div>

            {/* Asset 3: Letterhead Artwork / Banner */}
            <div className="bg-[#16263F] border border-[#26395A] rounded-xl p-3.5 space-y-3 flex flex-col justify-between">
              <div>
                <span className="font-bold text-xs text-[#F4EFE6] flex items-center gap-1.5">
                  <FileText className="w-4 h-4 text-sky-400" />
                  Letterhead Header Banner
                </span>
                <p className="text-[10px] text-[#A8A299] mt-1">
                  Wide letterhead graphic applied across top of printed Invoices, HBLs & Delivery Orders.
                </p>
                <p className="text-[10px] text-amber-300/90 mt-0.5" data-upload-hint="letterhead">
                  Wide PNG or JPG, at least 1600 px wide and about 4 times wider than tall. It is fitted inside the box, never stretched.
                </p>

                <div className="mt-3 aspect-video bg-white border-2 border-dashed border-[#26395A] rounded-lg flex flex-col items-center justify-center p-2 text-center overflow-hidden">
                  {letterheadPreview ? (
                    <img src={letterheadPreview} alt="Letterhead Preview" className="max-h-16 w-full object-contain" crossOrigin="anonymous" />
                  ) : (
                    <div className="w-full h-full border border-sky-800/30 rounded p-2 flex flex-col justify-between bg-slate-50">
                      <div className="h-2 bg-gradient-to-r from-[#E88B2A] to-sky-500 rounded-sm"></div>
                      <span className="text-[9px] text-slate-600 font-mono truncate">{firmDetails.legalName}</span>
                      <div className="h-1 bg-slate-300 rounded-sm"></div>
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F1D33] hover:bg-[#1E3558] text-[#F4EFE6] border border-[#26395A] font-semibold cursor-pointer transition-colors text-center">
                  {uploadingAsset === 'letterhead' ? <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" /> : <Upload className="w-3.5 h-3.5 text-sky-400" />}
                  {uploadingAsset === 'letterhead' ? 'Uploading...' : (letterheadPreview ? 'Change Letterhead' : 'Upload Letterhead')}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={uploadingAsset !== null}
                    onChange={async e => {
                      const file = e.target.files?.[0];
                      if (file) await handleBrandingUpload(file, 'letterhead');
                      e.target.value = '';
                    }}
                  />
                </label>

                {letterheadPreview && (
                  <button
                    type="button"
                    onClick={() => handleBrandingRemove('letterhead')}
                    className="w-full flex items-center justify-center gap-1 text-[10px] text-rose-300 hover:text-rose-200 py-0.5 transition-colors"
                  >
                    <Trash2 className="w-3 h-3" />
                    Remove Letterhead
                  </button>
                )}
              </div>
            </div>

            {/* Asset 4: Authorized Signatory Stamp & Signature */}
            <div className="bg-[#16263F] border border-[#26395A] rounded-xl p-3.5 space-y-3 flex flex-col justify-between">
              <div>
                <span className="font-bold text-xs text-[#F4EFE6] flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  Authorized Signature Stamp
                </span>
                <p className="text-[10px] text-[#A8A299] mt-1">
                  Digital signature embedded in HBL carrier signing box & Invoice Authorised Signatory block.
                </p>
                <p className="text-[10px] text-amber-300/90 mt-0.5" data-upload-hint="signature">
                  PNG with transparent background, at least 400 px wide. Prints only on issued documents.
                </p>

                <div className="mt-3 aspect-video bg-white border-2 border-dashed border-[#26395A] rounded-lg flex flex-col items-center justify-center p-3 text-center">
                  {signaturePreview ? (
                    <img src={signaturePreview} alt="Signature Preview" className="max-h-16 object-contain" crossOrigin="anonymous" />
                  ) : (
                    <span className="text-[10px] text-slate-500">
                      No digital signature uploaded. Upload signatory image to print on released originals.
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F1D33] hover:bg-[#1E3558] text-[#F4EFE6] border border-[#26395A] font-semibold cursor-pointer transition-colors text-center">
                  {uploadingAsset === 'signature' ? <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" /> : <Upload className="w-3.5 h-3.5 text-emerald-400" />}
                  {uploadingAsset === 'signature' ? 'Uploading...' : (signaturePreview ? 'Change Signature' : 'Upload Signature Stamp')}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={uploadingAsset !== null}
                    onChange={async e => {
                      const file = e.target.files?.[0];
                      if (file) await handleBrandingUpload(file, 'signature');
                      e.target.value = '';
                    }}
                  />
                </label>

                {signaturePreview && (
                  <button
                    type="button"
                    onClick={() => handleBrandingRemove('signature')}
                    className="w-full flex items-center justify-center gap-1 text-[10px] text-rose-300 hover:text-rose-200 py-0.5 transition-colors"
                  >
                    <Trash2 className="w-3 h-3" />
                    Remove Signature
                  </button>
                )}

                {/* D17: authorised signatory name + designation + e-sign note */}
                <div className="pt-2 mt-1 border-t border-[#26395A] space-y-1.5">
                  <input
                    type="text"
                    data-signatory-name
                    value={signatoryName}
                    onChange={e => setSignatoryName(e.target.value)}
                    placeholder="Authorised signatory name"
                    className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-xs text-[#F4EFE6]"
                  />
                  <input
                    type="text"
                    data-signatory-designation
                    value={signatoryDesignation}
                    onChange={e => setSignatoryDesignation(e.target.value)}
                    placeholder="Designation (e.g. Director)"
                    className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-xs text-[#F4EFE6]"
                  />
                  <button
                    type="button"
                    {...branchPerm.btn('settings.edit')}
                    onClick={() => { updateFirmDetails({ signatoryName: signatoryName.trim(), signatoryDesignation: signatoryDesignation.trim() } as any); showToast('success', 'Signatory saved', 'The authorised signatory prints on HBL, DO, invoice, statement and quote.'); }}
                    className="w-full px-3 py-1.5 rounded bg-emerald-600 text-white font-bold text-[11px] disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Save signatory
                  </button>
                  <p className="text-[9.5px] text-[#6E6A64]">For legal e-sign, connect a provider later.</p>
                </div>
              </div>

              {/* Fix 10 D11: email "From" name + signature used in email drafts */}
              <div className="rounded-xl bg-[#16263F] border border-[#26395A] p-3 space-y-2 mt-3">
                <span className="text-[11px] font-bold text-[#F4EFE6] block">Email drafts — "From" name &amp; signature</span>
                <label className="block text-[10px] text-[#A8A299]">From name
                  <input data-email-from-name value={emailFromName} onChange={e => setEmailFromName(e.target.value)} placeholder={firmDetails.tradeName || firmDetails.legalName || 'Your company'} className="mt-1 w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-xs text-[#F4EFE6]" />
                </label>
                <label className="block text-[10px] text-[#A8A299]">Signature (shown under "Regards,")
                  <textarea data-email-signature rows={3} value={emailSignature} onChange={e => setEmailSignature(e.target.value)} placeholder={'Operations Desk\n+91 ...\nwww.yourcompany.com'} className="mt-1 w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-xs text-[#F4EFE6]" />
                </label>
                <button
                  data-email-signature-save
                  onClick={() => { updateFirmDetails({ emailFromName: emailFromName.trim(), emailSignature: emailSignature.trim() } as any); showToast('success', 'Email settings saved', 'Email drafts will use this From name and signature.'); }}
                  className="w-full px-3 py-1.5 rounded bg-emerald-600 text-white font-bold text-[11px]"
                >
                  Save email settings
                </button>
              </div>

              {/* Fix 13 D1: the notes printed at the foot of every booking confirmation */}
              <div className="rounded-xl bg-[#16263F] border border-[#26395A] p-3 space-y-2 mt-3">
                <span className="text-[11px] font-bold text-[#F4EFE6] block">Booking confirmation: standard notes</span>
                <textarea aria-label="Booking confirmation notes" data-booking-notes rows={3} value={bookingNotes} onChange={e => setBookingNotes(e.target.value)} placeholder={'Subject to space and equipment at the time of loading. Please send the SI and VGM before the cut-offs above.'} className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-xs text-[#F4EFE6]" />
                <p className="text-[10px] text-[#A8A299]">Leave empty to print the standard note shown in grey.</p>
                <button
                  data-booking-notes-save
                  onClick={() => { updateFirmDetails({ bookingConfirmationNotes: bookingNotes.trim() } as any); showToast('success', 'Booking notes saved', 'Every booking confirmation prints these notes.'); }}
                  className="w-full px-3 py-1.5 rounded bg-emerald-600 text-white font-bold text-[11px]"
                >
                  Save booking notes
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: AUDIT LOG VIEWER */}
      {activeTab === 'audit' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-[#1C2D4A]">
            <div>
              <span className="font-bold text-sm text-[#F4EFE6] block">
                Audit log
              </span>
              <p className="text-[11px] text-[#A8A299]">
                Every change in the company, who made it and when. These rows cannot be edited or deleted.
              </p>
            </div>

            <button
              onClick={exportAuditCsv}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16263F] hover:bg-[#1E3558] text-[#F4EFE6] border border-[#26395A] font-semibold"
            >
              <Download className="w-3.5 h-3.5 text-[#E88B2A]" />
              Export Audit Trail (CSV)
            </button>
          </div>

          {/* Search & Filter */}
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#A8A299] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={auditSearch}
                onChange={e => setAuditSearch(e.target.value)}
                placeholder="Search by job, number, person or words"
                className="w-full bg-[#16263F] border border-[#26395A] rounded-lg pl-9 pr-3 py-1.5 text-xs text-[#F4EFE6]"
              />
            </div>

            <div className="flex items-center gap-1">
              {['ALL', 'Shipments', 'HBL', 'Invoicing', 'Vault'].map(m => (
                <button
                  key={m}
                  onClick={() => setSelectedAuditModule(m)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    selectedAuditModule === m
                      ? 'bg-[#E88B2A] text-[#0A1628]'
                      : 'bg-[#16263F] text-[#A8A299] hover:text-[#F4EFE6]'
                  }`}
                >
                  {m === 'ALL' ? 'All' : m}
                </button>
              ))}
              <select value={['ALL', 'Shipments', 'HBL', 'Invoicing', 'Vault'].includes(selectedAuditModule) ? '' : selectedAuditModule} onChange={e => setSelectedAuditModule(e.target.value || 'ALL')} aria-label="Other parts of the app" className="bg-[#16263F] border border-[#26395A] rounded-md px-2 py-1 text-[11px] text-[#F4EFE6] max-w-[150px]">
                <option value="">More…</option>
                {auditModules.filter(m => !['Shipments', 'HBL', 'Invoicing', 'Vault'].includes(m)).map(m => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
          </div>

          {/* Audit List Table */}
          <div className="border border-[#26395A] rounded-xl overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[750px]">
              <thead className="bg-[#16263F] text-[#A8A299] font-semibold border-b border-[#26395A]">
                <tr>
                  <th className="p-3">When</th>
                  <th className="p-3">Who</th>
                  <th className="p-3">Where</th>
                  <th className="p-3">What</th>
                  <th className="p-3">Record</th>
                  <th className="p-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C2D4A] font-mono">
                {filteredLogs.slice(0, auditShown).map(log => (
                  <tr key={log.id} className="hover:bg-[#16263F]/50">
                    <td className="p-3 text-[#A8A299] whitespace-nowrap">{auditTimeText(log.timestamp)}</td>
                    <td className="p-3 text-[#F4EFE6] font-semibold font-sans">{log.user}</td>
                    <td className="p-3">
                      <span className="px-1.5 py-0.2 rounded bg-[#16263F] text-[#E88B2A] border border-[#26395A] text-[10px]">
                        {log.module}
                      </span>
                    </td>
                    <td className="p-3 font-sans font-medium text-[#F4EFE6]">{auditWords(log)[0]}</td>
                    <td className="p-3 text-[#E88B2A] font-bold">{log.entityId || '—'}</td>
                    <td className="p-3 font-sans text-[#A8A299] max-w-md whitespace-normal break-words">
                      {auditWords(log)[1]}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {filteredLogs.length === 0 && <p className="py-6 text-center text-[#A8A299]">{auditLogs.length ? 'Nothing matches this search.' : 'No changes yet'}</p>}
          {filteredLogs.length > auditShown && <button type="button" onClick={() => setAuditShown(n => n + 500)} className="px-3 py-1.5 rounded-lg bg-[#16263F] border border-[#26395A] text-[#F4EFE6] font-semibold">Show more ({filteredLogs.length - auditShown} older)</button>}
        </div>
      )}

      {/* TAB 4: BANK (TS2: Editable CRUD & Single Primary Bank Toggle) */}
      {activeTab === 'bank' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#1C2D4A]">
            <div>
              <span className="font-bold text-sm text-[#F4EFE6] block">
                Designated Freight Remittance Bank Accounts
              </span>
              <span className="text-[11px] text-[#A8A299]">
                Single Primary account prints on Tax Invoices, DOs, and Customer Payment QRs
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingBankId(null);
                setBBankName('');
                setBAccountName(firmDetails.legalName || '');
                setBAccountNumber('');
                setBIfsc('');
                setBSwift('');
                setBBranch('');
                setBUpiId('');
                setBAccountType('Current Account');
                setBIsPrimary(firmDetails.bankAccounts.length === 0);
                setShowBankForm(true);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs"
            >
              <Plus className="w-3.5 h-3.5" /> Add Bank Account
            </button>
          </div>

          {showBankForm && (
            <form
              onSubmit={async e => {
                e.preventDefault();
                if (!bBankName.trim() || !bAccountNumber.trim() || !bIfsc.trim()) {
                  showToast('error', 'Missing Bank Fields', 'Bank Name, Account Number, and IFSC are required.');
                  return;
                }
                const ifscRes = validateIFSC(bIfsc);
                if (!ifscRes.isValid) {
                  showToast('error', 'Invalid IFSC Code', ifscRes.message);
                  return;
                }
                const upiRes = validateUPI(bUpiId);
                if (!upiRes.isValid) {
                  showToast('error', 'Invalid UPI ID', upiRes.message);
                  return;
                }
                const entry: BankAccount = {
                  id: editingBankId || `bank-${Date.now()}`,
                  bankName: bBankName.trim(),
                  accountName: bAccountName.trim() || firmDetails.legalName,
                  accountNumber: bAccountNumber.trim(),
                  accountType: bAccountType,
                  ifsc: bIfsc.trim().toUpperCase(),
                  swift: bSwift.trim().toUpperCase(),
                  branch: bBranch.trim(),
                  upiId: bUpiId.trim(),
                  isPrimary: bIsPrimary
                };
                const baseList = editingBankId
                  ? firmDetails.bankAccounts.map(b => (b.id === editingBankId ? entry : b))
                  : [...firmDetails.bankAccounts, entry];
                const normalized = bIsPrimary || baseList.length === 1
                  ? [
                      { ...entry, isPrimary: true },
                      ...baseList.filter(b => b.id !== entry.id).map(b => ({ ...b, isPrimary: false })),
                    ]
                  : baseList;
                updateFirmDetails({ bankAccounts: normalized });
                setShowBankForm(false);
                // Fix 11 B9: banks live in the company profile; "Saved" only once the company copy has it
                const bankSynced = await saveCompanyNow();
                if (bankSynced.ok) {
                  showToast('success', 'Bank Account Saved', `${entry.bankName} (${entry.accountNumber}) saved for your whole company.`);
                } else {
                  showToast('warning', 'Bank Account Not Saved Yet', `${bankSynced.reason} It is kept and will be saved when the connection is back.`);
                }
              }}
              className="p-3.5 rounded-xl bg-[#16263F] border border-[#E88B2A]/40 space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input type="text" required placeholder="Bank Name (e.g. HDFC Bank Ltd)" value={bBankName} onChange={e => setBBankName(e.target.value)} className="bg-[#0F1D33] border border-[#26395A] rounded p-2 text-[#F4EFE6]" />
                <input type="text" required placeholder="Account Holder Name" value={bAccountName} onChange={e => setBAccountName(e.target.value)} className="bg-[#0F1D33] border border-[#26395A] rounded p-2 text-[#F4EFE6]" />
                <input type="text" required placeholder="Account Number" value={bAccountNumber} onChange={e => setBAccountNumber(e.target.value)} className="bg-[#0F1D33] border border-[#26395A] rounded p-2 font-mono text-[#F4EFE6]" />
                <input type="text" required placeholder="IFSC Code" value={bIfsc} onChange={e => setBIfsc(e.target.value.toUpperCase())} className="bg-[#0F1D33] border border-[#26395A] rounded p-2 font-mono text-[#F4EFE6]" />
                <input type="text" placeholder="SWIFT / BIC" value={bSwift} onChange={e => setBSwift(e.target.value.toUpperCase())} className="bg-[#0F1D33] border border-[#26395A] rounded p-2 font-mono text-[#F4EFE6]" />
                <input type="text" placeholder="Branch Name" value={bBranch} onChange={e => setBBranch(e.target.value)} className="bg-[#0F1D33] border border-[#26395A] rounded p-2 text-[#F4EFE6]" />
                <input type="text" placeholder="UPI VPA ID (optional)" value={bUpiId} onChange={e => setBUpiId(e.target.value)} className="bg-[#0F1D33] border border-[#26395A] rounded p-2 font-mono text-[#F4EFE6]" />
                <select value={bAccountType} onChange={e => setBAccountType(e.target.value)} className="bg-[#0F1D33] border border-[#26395A] rounded p-2 text-[#F4EFE6]">
                  <option value="Current Account">Current Account</option>
                  <option value="EEFC Multi-Currency Account">EEFC Multi-Currency Account</option>
                </select>
                <label className="flex items-center gap-2 text-[#F4EFE6] cursor-pointer px-2">
                  <input type="checkbox" checked={bIsPrimary} onChange={e => setBIsPrimary(e.target.checked)} className="rounded accent-[#E88B2A]" />
                  <span>Set as Primary Bank</span>
                </label>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowBankForm(false)} className="px-3 py-1 rounded bg-[#0F1D33] text-[#A8A299]">Cancel</button>
                <button type="submit" className="px-4 py-1 rounded bg-[#E88B2A] text-[#0A1628] font-bold">Save Bank Account</button>
              </div>
            </form>
          )}

          {getPrimaryBankNameMismatch(firmDetails) && (
            <div className="p-3 rounded-xl bg-amber-950/50 border border-amber-500/60 text-amber-200 text-xs flex items-center justify-between gap-2">
              <span>{getPrimaryBankNameMismatch(firmDetails)}</span>
              <span className="text-[10px] font-bold uppercase text-amber-400 shrink-0">Account Name Check</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {firmDetails.bankAccounts.map((b, idx) => {
              const isPrim = b.isPrimary ?? idx === 0;
              return (
                <div key={b.id} className={`p-4 rounded-xl bg-[#16263F] border space-y-2 font-mono ${isPrim ? 'border-emerald-600/60' : 'border-[#26395A]'}`}>
                  <div className="flex items-center justify-between font-sans">
                    <h3 className="font-bold text-sm text-[#F4EFE6]">{b.bankName}</h3>
                    <div className="flex items-center gap-1.5">
                      {isPrim ? (
                        <span className="px-2 py-0.5 rounded text-[10px] bg-emerald-950 text-emerald-300 font-bold border border-emerald-700">
                          Primary
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            const updated = [
                              { ...b, isPrimary: true },
                              ...firmDetails.bankAccounts.filter(x => x.id !== b.id).map(x => ({ ...x, isPrimary: false }))
                            ];
                            updateFirmDetails({ bankAccounts: updated });
                            showToast('success', 'Primary Bank Changed', `${b.bankName} (${b.accountNumber}) is now the Primary account.`);
                          }}
                          className="px-2 py-0.5 rounded text-[10px] bg-[#0F1D33] text-[#A8A299] hover:text-[#E88B2A] border border-[#26395A] font-semibold"
                        >
                          Make Primary
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setEditingBankId(b.id);
                          setBBankName(b.bankName);
                          setBAccountName(b.accountName);
                          setBAccountNumber(b.accountNumber);
                          setBIfsc(b.ifsc);
                          setBSwift(b.swift || '');
                          setBBranch(b.branch || '');
                          setBUpiId(b.upiId || '');
                          setBAccountType(b.accountType || 'Current Account');
                          setBIsPrimary(Boolean(isPrim));
                          setShowBankForm(true);
                        }}
                        className="px-2 py-0.5 rounded text-[10px] bg-[#0F1D33] text-sky-400 border border-[#26395A]"
                      >
                        Edit
                      </button>
                      {firmDetails.bankAccounts.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            const remaining = firmDetails.bankAccounts.filter(x => x.id !== b.id);
                            if (isPrim && remaining[0]) remaining[0] = { ...remaining[0], isPrimary: true };
                            updateFirmDetails({ bankAccounts: remaining });
                          }}
                          className="px-2 py-0.5 rounded text-[10px] bg-rose-950 text-rose-300 border border-rose-800"
                        >
                          Del
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-[11px] font-sans text-zinc-300">{b.accountName}</p>
                  <div className="pt-2 border-t border-[#1C2D4A] space-y-1 text-xs">
                    <div><span className="font-sans text-[#6E6A64]">A/c Number:</span> <strong>{b.accountNumber}</strong></div>
                    <div><span className="font-sans text-[#6E6A64]">IFSC:</span> {b.ifsc} {b.swift ? `• SWIFT: ${b.swift}` : ''}</div>
                    {b.branch && <div><span className="font-sans text-[#6E6A64]">Branch:</span> {b.branch}</div>}
                    <div><span className="font-sans text-[#6E6A64]">UPI ID:</span> <span className="text-[#E88B2A]">{b.upiId || '—'}</span></div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB: CHARGE MASTER & SAC TAX CONFIG (X1) */}
      {activeTab === 'charges' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#1C2D4A]">
            <div>
              <span className="font-bold text-sm text-[#F4EFE6] block">Charge Master: SAC codes and GST rates</span>
              <span className="text-[11px] text-[#A8A299]">Every invoice takes the SAC code and GST rate of a charge from this list. Prices are in Commercial &gt; Tariff.</span>
            </div>
            {/* Fix 16 1.1: the usual NVOCC heads, no prices, never a code you have (or archived) */}
            <button type="button" data-cm-add-usual {...permissionButtonProps(currentUser, 'settings.edit')} onClick={addUsualCharges} className="px-3 py-1.5 rounded border border-[#E88B2A] text-[#E88B2A] text-[11px] font-bold hover:bg-[#E88B2A]/10 disabled:opacity-40 disabled:cursor-not-allowed">+ Add usual NVOCC charge heads</button>
          </div>

          {/* Fix 10 D4: GST defaults are DRAFT until a CA confirms them (R-m). Super Admin approves to remove the mark. */}
          {!(firmDetails as any).gstDefaultsApproved ? (
            <div data-gst-draft className="rounded-lg border border-amber-700 bg-amber-950/40 text-amber-200 text-[11px] p-2.5 flex flex-wrap items-center justify-between gap-2">
              <span>DRAFT — these GST / SAC defaults are starting points. Confirm with your CA. Reference: ocean freight SAC 996521 commonly 5%; agency / local charges usually 18%; multimodal 5% without ITC or 18% with ITC (from 22-Sep-2025).</span>
              <button data-gst-approve {...permissionButtonProps(currentUser, 'settings.edit')} onClick={() => updateFirmDetails({ gstDefaultsApproved: true } as any)} className="px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-600 text-white font-bold shrink-0 disabled:opacity-40 disabled:cursor-not-allowed">Approve GST defaults</button>
            </div>
          ) : (
            <div data-gst-approved className="rounded-lg border border-emerald-800 bg-emerald-950/30 text-emerald-300 text-[11px] p-2 flex items-center justify-between gap-2">
              <span>GST defaults approved by your firm.</span>
              <button {...permissionButtonProps(currentUser, 'settings.edit')} onClick={() => updateFirmDetails({ gstDefaultsApproved: false } as any)} className="px-2 py-0.5 rounded border border-emerald-700 text-emerald-300 text-[10px] shrink-0 disabled:opacity-40 disabled:cursor-not-allowed">Revert to DRAFT</button>
            </div>
          )}

          <form
            onSubmit={e => {
              e.preventDefault();
              // Fix 15b A5: one rule for the code (unique, any case) and the SAC (6 digits starting 99, or empty for now)
              const item = { code: cCode.trim().toUpperCase(), name: cName.trim(), sacCode: cSac.trim() };
              const problems = chargeHeadProblems(item, chargeMaster as any[]);
              setCProblems(problems);
              if (Object.keys(problems).length > 0) return;
              const added = addChargeMasterItem({
                ...item,
                defaultCurrency: cCcy,
                defaultRate: Number(cRate) || 0,
                gstRate: cDomGst,
                exportZeroRatedUnderLut: cExportZeroRated,
                category: cCategory
              });
              if (!added) return;
              // the Add row clears after a successful add
              setCCode('');
              setCName('');
              setCSac('');
              setCCcy('INR');
              setCRate(0);
              setCDomGst(18);
              setCExportZeroRated(false);
              setCCategory('THC');
              setCProblems({});
            }}
            className="grid grid-cols-2 sm:grid-cols-8 gap-2 p-3 rounded-xl bg-[#16263F] border border-[#26395A] items-end"
          >
            <div>
              <label className="block text-[10px] text-[#A8A299] mb-1">Code</label>
              <input type="text" data-cm-add-code value={cCode} onChange={e => { setCCode(e.target.value.toUpperCase()); if (cProblems.code) setCProblems(p => ({ ...p, code: '' })); }} placeholder="THC" className={`w-full bg-[#0F1D33] border ${cProblems.code ? 'border-rose-500' : 'border-[#26395A]'} rounded p-1.5 font-mono text-[#F4EFE6]`} />
              {cProblems.code && <p className="text-[9px] text-rose-400 mt-0.5" data-cm-code-error>{cProblems.code}</p>}
            </div>
            <div className="col-span-2">
              <label className="block text-[10px] text-[#A8A299] mb-1">Charge Head Name</label>
              <input type="text" data-cm-add-name value={cName} onChange={e => { setCName(e.target.value); if (cProblems.name) setCProblems(p => ({ ...p, name: '' })); }} placeholder="Origin Terminal Handling" className={`w-full bg-[#0F1D33] border ${cProblems.name ? 'border-rose-500' : 'border-[#26395A]'} rounded p-1.5 text-[#F4EFE6]`} />
              {cProblems.name && <p className="text-[9px] text-rose-400 mt-0.5">{cProblems.name}</p>}
            </div>
            <div>
              <label className="block text-[10px] text-[#A8A299] mb-1">SAC</label>
              <input type="text" data-cm-add-sac inputMode="numeric" maxLength={6} value={cSac} onChange={e => { setCSac(e.target.value.replace(/\D/g, '')); if (cProblems.sacCode) setCProblems(p => ({ ...p, sacCode: '' })); }} placeholder="e.g. 996521" className={`w-full bg-[#0F1D33] border ${cProblems.sacCode ? 'border-rose-500' : 'border-[#26395A]'} rounded p-1.5 font-mono text-[#F4EFE6]`} />
              {cProblems.sacCode ? <p className="text-[9px] text-rose-400 mt-0.5" data-cm-sac-error>{cProblems.sacCode}</p> : chargeHeadSacNote(cSac) ? <p className="text-[9px] text-amber-400 mt-0.5">{chargeHeadSacNote(cSac)}</p> : null}
            </div>
            <div>
              <label className="block text-[10px] text-[#A8A299] mb-1">CCY / Rate</label>
              <div className="flex gap-1">
                <select value={cCcy} onChange={e => setCCcy(e.target.value)} className="bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[#F4EFE6]">
                  {CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
                <input type="number" value={cRate} onChange={e => setCRate(Number(e.target.value))} className="w-16 bg-[#0F1D33] border border-[#26395A] rounded p-1.5 font-mono text-[#F4EFE6]" />
              </div>
            </div>
            <div>
              <label className="block text-[10px] text-[#A8A299] mb-1">GST % &amp; Export LUT</label>
              <div className="flex items-center gap-1.5">
                <select value={cDomGst} onChange={e => setCDomGst(Number(e.target.value) as any)} className="bg-[#0F1D33] border border-[#26395A] rounded p-1.5 font-mono text-[#F4EFE6]" title="Standard GST %">
                  <option value={0}>0%</option>
                  <option value={5}>5%</option>
                  <option value={12}>12%</option>
                  <option value={18}>18%</option>
                </select>
                <label className="flex items-center gap-1 text-[10px] text-emerald-300 cursor-pointer">
                  <input type="checkbox" checked={cExportZeroRated} onChange={e => setCExportZeroRated(e.target.checked)} />
                  <span>LUT 0%</span>
                </label>
              </div>
            </div>
            <div>
              <label className="block text-[10px] text-[#A8A299] mb-1">Category</label>
              <select value={cCategory} onChange={e => setCCategory(e.target.value as any)} className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-[#F4EFE6]">
                <option value="Ocean Freight">Ocean Freight</option>
                <option value="THC">THC</option>
                <option value="Documentation">Documentation</option>
                <option value="VGM">VGM</option>
                <option value="Customs">Customs</option>
                <option value="CFS">CFS</option>
                <option value="Transport">Transport</option>
                <option value="Misc">Misc</option>
              </select>
            </div>
            <button type="submit" className="px-3 py-1.5 rounded bg-[#E88B2A] text-[#0A1628] font-bold">+ Add Charge</button>
          </form>

          <div className="border border-[#26395A] rounded-xl overflow-x-auto relative">
            <table className="w-full text-left font-mono text-xs">
              <thead className="bg-[#16263F] text-[#A8A299] font-sans text-[10px] uppercase">
                <tr>
                  <th className="p-2.5">Code</th>
                  <th className="p-2.5">Charge Head</th>
                  <th className="p-2.5">SAC</th>
                  <th className="p-2.5">Category</th>
                  <th className="p-2.5">Direction</th>
                  <th className="p-2.5">Applies to</th>
                  <th className="p-2.5 text-right" title="The price of a head is in Commercial > Tariff. This old default rate is kept for old data only.">Old default rate</th>
                  <th className="p-2.5 text-right">Domestic GST</th>
                  <th className="p-2.5 text-right">Export LUT GST</th>
                  <th className="p-2.5">RCM</th>
                  <th className="p-2.5">ITC</th>
                  <th className="p-2.5">Treatment</th>
                  <th className="p-2.5">Default basis</th>
                  <th className="p-2.5"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C2D4A]">
                <EmptyRow show={chargeMaster.length === 0} colSpan={14} total={0} none="No charges yet. An invoice needs the SAC code and GST rate of each charge." action={{ label: 'Add the usual charges', onClick: addUsualCharges }} />
                {chargeMaster.map(cm => {
                  const ed = cmEdit && cmEdit.id === cm.id ? cmEdit : null;
                  const edInput = 'w-full min-w-[5rem] bg-[#0F1D33] border border-[#26395A] rounded px-1.5 py-0.5 text-[#F4EFE6]';
                  return (
                  <tr key={cm.id} className="hover:bg-[#16263F]/40" data-cm-row={cm.code}>
                    <td className="p-2.5 font-bold text-[#E88B2A]">{cm.code}</td>
                    <td className="p-2.5 font-sans text-[#F4EFE6]">{ed ? <input data-cm-edit-name value={ed.name} onChange={e => setCmEdit({ ...ed, name: e.target.value })} className={`${edInput} min-w-[10rem]`} /> : cm.name}</td>
                    <td className="p-2.5 text-zinc-300">{ed
                      ? <input data-cm-edit-sac inputMode="numeric" maxLength={6} value={ed.sacCode} onChange={e => setCmEdit({ ...ed, sacCode: e.target.value.replace(/\D/g, '') })} className={edInput} />
                      : cm.sacCode || <span className="font-sans text-[10px] text-amber-400" data-cm-sac-needed>{chargeHeadSacNote(cm.sacCode)}</span>}</td>
                    <td className="p-2.5 font-sans text-[#A8A299]">{ed
                      ? <select value={ed.category} onChange={e => setCmEdit({ ...ed, category: e.target.value as any })} className={edInput}>{['Ocean Freight', 'THC', 'Documentation', 'VGM', 'Customs', 'CFS', 'Transport', 'Misc'].map(c => <option key={c} value={c}>{c}</option>)}</select>
                      : cm.category}</td>
                    <td className="p-2.5 font-sans">
                      <select value={headDirection(cm)} data-cm-direction={cm.code} {...permissionButtonProps(currentUser, 'settings.edit')} onChange={e => updateChargeMasterItem(cm.id, { direction: e.target.value as any })} className="bg-[#0F1D33] border border-[#26395A] rounded px-1.5 py-0.5 text-[#F4EFE6] disabled:opacity-60">
                        {HEAD_DIRECTIONS.map(d => <option key={d} value={d}>{d}</option>)}
                      </select>
                    </td>
                    <td className="p-2.5 font-sans">
                      <select value={headAppliesTo(cm)} data-cm-applies={cm.code} {...permissionButtonProps(currentUser, 'settings.edit')} onChange={e => updateChargeMasterItem(cm.id, { appliesTo: e.target.value as any })} className="bg-[#0F1D33] border border-[#26395A] rounded px-1.5 py-0.5 text-[#F4EFE6] disabled:opacity-60">
                        {HEAD_APPLIES_TO.map(d => <option key={d} value={d}>{d}</option>)}
                      </select>
                      {cm.isCost && <span className="ml-1 text-[9px] text-amber-300" title="Lines made from this head are our cost">cost</span>}
                    </td>
                    <td className="p-2.5 text-right">{ed
                      ? <span className="flex gap-1 justify-end"><select value={ed.defaultCurrency} onChange={e => setCmEdit({ ...ed, defaultCurrency: e.target.value })} className="bg-[#0F1D33] border border-[#26395A] rounded px-1 py-0.5 text-[#F4EFE6]">{CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}</select><input data-cm-edit-rate type="number" min={0} value={ed.defaultRate} onChange={e => setCmEdit({ ...ed, defaultRate: e.target.value })} className="w-20 bg-[#0F1D33] border border-[#26395A] rounded px-1.5 py-0.5 text-[#F4EFE6] text-right" /></span>
                      : cm.defaultRate ? `${cm.defaultCurrency} ${cm.defaultRate.toLocaleString(cm.defaultCurrency === 'INR' ? 'en-IN' : 'en-US')}` : '—'}</td>
                    <td className="p-2.5 text-right">
                      <select
                        value={cm.gstRate}
                        onChange={e => updateChargeMasterItem(cm.id, { gstRate: Number(e.target.value) as any })}
                        className="bg-[#0F1D33] border border-[#26395A] rounded px-1.5 py-0.5 text-[#F4EFE6]"
                      >
                        <option value={0}>0%</option>
                        <option value={5}>5%</option>
                        <option value={12}>12%</option>
                        <option value={18}>18%</option>
                      </select>
                    </td>
                    <td className="p-2.5 text-right">
                      <select
                        value={cm.exportZeroRatedUnderLut ? 0 : cm.gstRate}
                        onChange={e => updateChargeMasterItem(cm.id, { exportZeroRatedUnderLut: Number(e.target.value) === 0 })}
                        className="bg-[#0F1D33] border border-[#26395A] rounded px-1.5 py-0.5 text-emerald-400"
                      >
                        <option value={0}>0% (LUT Exempt)</option>
                        <option value={18}>{cm.gstRate}% (Taxable)</option>
                      </select>
                    </td>
                    <td className="p-2.5">
                      {/* Fix 10 D4: reverse charge (tax paid by recipient) */}
                      <select
                        value={cm.rcm ? 'Y' : 'N'}
                        data-cm-rcm={cm.code}
                        onChange={e => updateChargeMasterItem(cm.id, { rcm: e.target.value === 'Y' })}
                        className="bg-[#0F1D33] border border-[#26395A] rounded px-1.5 py-0.5 text-[#F4EFE6] font-sans"
                      >
                        <option value="N">No</option>
                        <option value="Y">Yes</option>
                      </select>
                    </td>
                    <td className="p-2.5">
                      {/* Fix 10 D4: input tax credit option */}
                      <select
                        value={cm.itc || 'with'}
                        data-cm-itc={cm.code}
                        onChange={e => updateChargeMasterItem(cm.id, { itc: e.target.value as any })}
                        className="bg-[#0F1D33] border border-[#26395A] rounded px-1.5 py-0.5 text-[#F4EFE6] font-sans"
                      >
                        <option value="with">With ITC</option>
                        <option value="without">Without ITC</option>
                      </select>
                    </td>
                    <td className="p-2.5">
                      {/* Fix 10 D4: taxable / exempt / zero-rated */}
                      <select
                        value={cm.taxTreatment || 'taxable'}
                        data-cm-treatment={cm.code}
                        onChange={e => updateChargeMasterItem(cm.id, { taxTreatment: e.target.value as any })}
                        className="bg-[#0F1D33] border border-[#26395A] rounded px-1.5 py-0.5 text-[#F4EFE6] font-sans"
                      >
                        <option value="taxable">Taxable</option>
                        <option value="exempt">Exempt</option>
                        <option value="zero_rated">Zero-rated</option>
                      </select>
                    </td>
                    <td className="p-2.5">
                      {/* Fix 9 C17: optional; a new charge line with this code starts on this basis */}
                      <select
                        value={cm.defaultBasis || ''}
                        data-cm-default-basis={cm.code}
                        onChange={e => updateChargeMasterItem(cm.id, { defaultBasis: (e.target.value || undefined) as any })}
                        className="bg-[#0F1D33] border border-[#26395A] rounded px-1.5 py-0.5 text-[#F4EFE6] font-sans"
                      >
                        <option value="">Not set</option>
                        {CHARGE_BASES.map(b => <option key={b} value={b}>{b}</option>)}
                      </select>
                    </td>
                    <td className="p-2.5 font-sans whitespace-nowrap">
                      {/* Fix 15b A6: edit the head inline, or archive it (soft delete; Restore under "Show archived") */}
                      {ed ? (
                        <span className="flex gap-1">
                          <button type="button" data-cm-save onClick={() => { if (updateChargeMasterItem(cm.id, { name: ed.name.trim(), sacCode: ed.sacCode.trim(), defaultCurrency: ed.defaultCurrency, defaultRate: Math.max(0, Number(ed.defaultRate) || 0), category: ed.category })) setCmEdit(null); }} className="px-2 py-0.5 rounded bg-[#E88B2A] text-[#0A1628] font-bold text-[10px]">Save</button>
                          <button type="button" onClick={() => setCmEdit(null)} className="px-2 py-0.5 rounded border border-[#26395A] text-[#A8A299] text-[10px]">Cancel</button>
                        </span>
                      ) : (
                        <span className="flex gap-1">
                          <button type="button" data-cm-edit {...permissionButtonProps(currentUser, 'settings.edit')} onClick={() => setCmEdit({ id: cm.id, name: cm.name || '', sacCode: cm.sacCode || '', defaultCurrency: String(cm.defaultCurrency || 'INR'), defaultRate: cm.defaultRate ? String(cm.defaultRate) : '', category: cm.category })} className="px-2 py-0.5 rounded border border-[#26395A] text-[#F4EFE6] text-[10px] hover:border-[#E88B2A] disabled:opacity-40 disabled:cursor-not-allowed">Edit</button>
                          <button type="button" data-cm-archive {...permissionButtonProps(currentUser, 'settings.edit')} onClick={async () => { if (await askYesNo({ title: `Archive ${cm.code}?`, message: 'It will no longer be offered on new invoices and quotes. Old invoices keep their lines. You can restore it from "Show archived".', confirmLabel: 'Archive', tone: 'danger' })) deleteChargeMasterItem(cm.id); }} className="px-2 py-0.5 rounded border border-[#26395A] text-[#A8A299] text-[10px] hover:text-rose-300 hover:border-rose-700 disabled:opacity-40 disabled:cursor-not-allowed">Archive</button>
                        </span>
                      )}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {archivedChargeMaster.length > 0 && (
            <div className="space-y-2" data-cm-archived>
              <button type="button" onClick={() => setShowArchivedCharges(v => !v)} className="text-[11px] text-[#A8A299] underline hover:text-[#F4EFE6]">
                {showArchivedCharges ? 'Hide archived' : `Show archived (${archivedChargeMaster.length})`}
              </button>
              {showArchivedCharges && (
                <div className="border border-[#26395A] rounded-xl overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <tbody className="divide-y divide-[#1C2D4A]">
                      {archivedChargeMaster.map(cm => (
                        <tr key={cm.id} className="text-[#A8A299]">
                          <td className="p-2 font-mono font-bold">{cm.code}</td>
                          <td className="p-2">{cm.name}</td>
                          <td className="p-2 font-mono">{cm.sacCode || '—'}</td>
                          <td className="p-2 text-[10px]">Archived {(cm as any).deletedAt ? formatDateStandard(String((cm as any).deletedAt)) : ''}{(cm as any).deletedBy ? ` by ${(cm as any).deletedBy}` : ''}</td>
                          <td className="p-2 text-right"><button type="button" data-cm-restore {...permissionButtonProps(currentUser, 'settings.edit')} onClick={() => restoreChargeMasterItem(cm.id)} className="px-2 py-0.5 rounded border border-emerald-800 text-emerald-300 text-[10px] disabled:opacity-40 disabled:cursor-not-allowed">Restore</button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB: USERS & ROLES MANAGEMENT (TS10) */}
      {activeTab === 'users' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
            <div>
              <span className="font-bold text-sm text-[#F4EFE6] block">Users, Roles &amp; Logins</span>
              <span className="text-[11px] text-[#A8A299]">
                {isSuperAdmin
                  ? 'Add a user to create a real login for this company. Change roles or branches, reset passwords, and deactivate users.'
                  : canRequest
                  ? 'Request a new user — a Super Admin approves and sets the password on the Approvals screen.'
                  : 'Only staff users can request new users; Super Admins manage logins.'}
              </span>
            </div>
          </div>

          {(isSuperAdmin || canRequest) && (
            <form
              onSubmit={e => { e.preventDefault(); submitAddUser(); }}
              className="grid grid-cols-1 sm:grid-cols-6 gap-2 p-3 rounded-xl bg-[#16263F] border border-[#26395A] items-end"
            >
              <input type="text" required autoComplete="off" name="new-user-name" placeholder="Full Name" value={uName} onChange={e => setUName(e.target.value)} className="bg-[#0F1D33] border border-[#26395A] rounded p-2 text-[#F4EFE6]" />
              <input type="email" required autoComplete="off" name="new-user-email" placeholder="Work Email" value={uEmail} onChange={e => setUEmail(e.target.value)} className="bg-[#0F1D33] border border-[#26395A] rounded p-2 text-[#F4EFE6]" />
              <input type="tel" autoComplete="off" name="new-user-phone" placeholder="Contact Number (optional)" value={uPhone} onChange={e => setUPhone(e.target.value)} className="bg-[#0F1D33] border border-[#26395A] rounded p-2 text-[#F4EFE6]" />
              <select value={uRole} onChange={e => setURole(e.target.value as any)} className="bg-[#0F1D33] border border-[#26395A] rounded p-2 text-[#F4EFE6]">
                <option value="operations">Operations</option>
                <option value="finance">Finance</option>
                <option value="sales">Sales</option>
                <option value="customer">Customer</option>
                <option value="super_admin">Super Admin</option>
                {isSuperAdmin && customRoles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
              <input type="text" required placeholder="Branch (e.g. Head Office)" value={uBranch} onChange={e => setUBranch(e.target.value)} className="bg-[#0F1D33] border border-[#26395A] rounded p-2 text-[#F4EFE6]" />
              <input type="text" placeholder="Title (optional)" value={uTitle} onChange={e => setUTitle(e.target.value)} className="bg-[#0F1D33] border border-[#26395A] rounded p-2 text-[#F4EFE6]" />
              {isSuperAdmin && (
                <div className="sm:col-span-5 flex gap-2 items-center">
                  <input
                    type="text"
                    required
                    autoComplete="new-password"
                    name="new-user-password"
                    placeholder="Password (min 8 chars) — shown once after save"
                    value={uPassword}
                    onChange={e => setUPassword(e.target.value)}
                    className="flex-1 bg-[#0F1D33] border border-[#26395A] rounded p-2 text-[#F4EFE6] font-mono"
                  />
                  <button type="button" onClick={() => setUPassword(suggestPassword(12))} className="px-3 py-2 rounded bg-[#0F1D33] border border-[#26395A] text-[#A8A299] text-xs font-semibold hover:text-[#F4EFE6] whitespace-nowrap">
                    Generate
                  </button>
                </div>
              )}
              <button type="submit" disabled={uBusy} className="px-3 py-2 rounded bg-[#E88B2A] text-[#0A1628] font-bold disabled:opacity-60 whitespace-nowrap">
                {uBusy ? 'Working…' : isSuperAdmin ? '+ Add User' : 'Request New User'}
              </button>
            </form>
          )}

          {/* Pending new-user requests (Super Admin acts on them here or on the Approvals screen) */}
          {isSuperAdmin && pendingUserRequests.length > 0 && (
            <div className="border border-amber-800/60 bg-amber-950/20 rounded-xl p-3 space-y-3">
              <span className="text-[11px] font-bold text-amber-300 uppercase tracking-wider">Pending New User Requests ({pendingUserRequests.length})</span>
              {pendingUserRequests.map(req => (
                <div key={req.id} className="p-3 rounded-lg bg-[#0F1D33] border border-[#26395A] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-bold text-[#F4EFE6]">{req.requestedUser?.name}</span>
                      <span className="font-mono text-[#A8A299] ml-2">{req.requestedUser?.email}</span>
                      <span className="ml-2 px-1.5 py-0.5 rounded text-[10px] font-mono text-[#E88B2A] bg-[#0A1628] border border-[#26395A]">{roleDisplayName(req.requestedUser?.role, customRoles)}</span>
                      <span className="ml-1 text-[10px] text-[#A8A299]">{req.requestedUser?.branch || 'Head Office'}</span>
                    </div>
                    <span className="text-[10px] text-[#A8A299]">by {req.requestedBy}</span>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <div className="flex-1 flex gap-2">
                      <input
                        type="text"
                        placeholder="Set password (min 8) — shown once"
                        value={approveDraft[req.id] || ''}
                        onChange={e => setApproveDraft(prev => ({ ...prev, [req.id]: e.target.value }))}
                        className="flex-1 bg-[#0A1628] border border-[#26395A] rounded px-2 py-1.5 text-xs text-[#F4EFE6] font-mono"
                      />
                      <button type="button" onClick={() => setApproveDraft(prev => ({ ...prev, [req.id]: suggestPassword(12) }))} className="px-2 py-1 rounded bg-[#16263F] border border-[#26395A] text-[10px] text-[#A8A299] hover:text-[#F4EFE6]">Gen</button>
                      <button type="button" onClick={() => approveRequest(req.id)} className="px-3 py-1.5 rounded bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-500">Approve</button>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        placeholder="Reject reason"
                        value={rejectDraft[req.id] || ''}
                        onChange={e => setRejectDraft(prev => ({ ...prev, [req.id]: e.target.value }))}
                        className="bg-[#0A1628] border border-[#26395A] rounded px-2 py-1.5 text-xs text-[#F4EFE6]"
                      />
                      <button type="button" onClick={() => { rejectUserRequest(req.id, rejectDraft[req.id] || ''); setRejectDraft(prev => ({ ...prev, [req.id]: '' })); }} className="px-3 py-1.5 rounded bg-rose-950 border border-rose-800 text-rose-300 text-xs font-bold hover:bg-rose-900">Reject</button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {isSuperAdmin && <RolesPanel />}

          <div className="border border-[#26395A] rounded-xl overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#16263F] text-[#A8A299] text-[10px] uppercase">
                <tr>
                  <th className="p-2.5">Name</th>
                  <th className="p-2.5">Email</th>
                  <th className="p-2.5">Assigned Role</th>
                  <th className="p-2.5">Branch</th>
                  {isSuperAdmin && <th className="p-2.5">Reset Password</th>}
                  <th className="p-2.5 text-right">Status</th>
                  {isSuperAdmin && <th className="p-2.5 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C2D4A]">
                {users.map(u => (
                  <tr key={u.id} className="hover:bg-[#16263F]/40">
                    <td className="p-2.5 font-semibold text-[#F4EFE6]">
                      {u.id === currentUser.id ? personDisplayName(u.name, u.email) : u.name}{u.id === currentUser.id && <span className="ml-1 text-[9px] text-[#A8A299]">(you)</span>}
                      {!rosterHasLogin(u) && (
                        <span
                          title="This user is only a list entry. Use Create login to give them a sign-in."
                          className="ml-2 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wide bg-amber-950 text-amber-300 border border-amber-800"
                        >
                          No login yet
                        </span>
                      )}
                      {u.setupIncomplete && (
                        <span className="ml-2 inline-flex items-center gap-1" data-user-setup-incomplete>
                          <span
                            title="The login exists but its company profile was not saved. Until it is, this person signs in with the least access (Customer)."
                            className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wide bg-rose-950 text-rose-300 border border-rose-800"
                          >
                            Setup incomplete
                          </span>
                          <button
                            type="button"
                            disabled={!isSuperAdmin}
                            title={isSuperAdmin ? 'Save the company profile of this login again' : 'Needs Super Admin'}
                            onClick={() => { retryUserSetup(u.id); }}
                            className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-[#16263F] text-[#F4EFE6] border border-[#26395A] disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            Retry
                          </button>
                        </span>
                      )}
                    </td>
                    <td className="p-2.5 font-mono text-[#A8A299]">
                      {u.email}
                      {isSuperAdmin && (
                        <div className="flex gap-1 mt-1">
                          <input
                            type="email"
                            autoComplete="off"
                            placeholder="New email"
                            value={emailDraft[u.id] || ''}
                            onChange={e => setEmailDraft(prev => ({ ...prev, [u.id]: e.target.value }))}
                            className="bg-[#0F1D33] border border-[#26395A] rounded px-1.5 py-0.5 text-[10px] text-[#F4EFE6] w-36"
                          />
                          <button type="button" onClick={() => submitEmailChange(u.id)} disabled={!emailDraft[u.id]} className="px-1.5 py-0.5 rounded bg-[#0F1D33] border border-[#26395A] text-[10px] text-[#A8A299] hover:text-[#F4EFE6] disabled:opacity-40">
                            Change
                          </button>
                        </div>
                      )}
                    </td>
                    <td className="p-2.5">
                      <select
                        value={u.role}
                        disabled={!isSuperAdmin}
                        onChange={e => changeUserRole(u.id, e.target.value as any)}
                        className="bg-[#0F1D33] border border-[#26395A] rounded px-2 py-1 font-mono text-[#E88B2A] disabled:opacity-60"
                      >
                        <option value="super_admin">Super Admin</option>
                        <option value="operations">Operations</option>
                        <option value="finance">Finance</option>
                        <option value="sales">Sales</option>
                        <option value="customer">Customer</option>
                        {customRoles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                        {u.role.startsWith('custom_') && !customRoles.some(r => r.id === u.role) && <option value={u.role}>{roleDisplayName(u.role, customRoles)}</option>}
                      </select>
                      {/* Fix 10 A12: a Customer login must be tied to exactly one party; the portal shows only that party's data. */}
                      {isCustomerLogin(u.role) && (
                        <div className="mt-1.5">
                          <select
                            value={(customerPartyLinks || {})[(u.email || '').toLowerCase()] || ''}
                            disabled={!isSuperAdmin}
                            onChange={e => {
                              const key = (u.email || '').toLowerCase();
                              const pid = e.target.value;
                              setCustomerPartyLinks(prev => {
                                const next = { ...prev };
                                if (pid) next[key] = pid; else delete next[key];
                                return next;
                              });
                            }}
                            className="bg-[#0F1D33] border border-[#26395A] rounded px-2 py-1 text-[10px] text-[#F4EFE6] w-full disabled:opacity-60"
                            title="Which party this customer sees on the portal"
                          >
                            <option value="">— Link a party (required) —</option>
                            {(parties || []).filter((p: any) => !p.deleted_at && String(p.name || '').trim()).map((p: any) => (
                              <option key={p.id} value={p.id}>{p.name}</option>
                            ))}
                          </select>
                          {!((customerPartyLinks || {})[(u.email || '').toLowerCase()]) && (
                            <div className="text-[9px] text-amber-400 mt-0.5">No party linked — this login sees nothing on the portal.</div>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="p-2.5 text-[#A8A299]">
                      {isSuperAdmin ? (
                        <input
                          type="text"
                          defaultValue={u.branch || 'Head Office'}
                          onBlur={e => { const v = e.target.value.trim(); if (v && v !== (u.branch || 'Head Office')) changeUserBranch(u.id, v); }}
                          className="bg-[#0F1D33] border border-[#26395A] rounded px-2 py-1 text-[#F4EFE6] w-32"
                        />
                      ) : (u.branch || 'Head Office')}
                    </td>
                    {isSuperAdmin && (
                      <td className="p-2.5">
                        <div className="flex gap-1.5 items-center">
                          <input
                            type="text"
                            placeholder={rosterHasLogin(u) ? 'New password' : 'Set a password'}
                            autoComplete="new-password"
                            value={resetDraft[u.id] || ''}
                            onChange={e => setResetDraft(prev => ({ ...prev, [u.id]: e.target.value }))}
                            className="bg-[#0F1D33] border border-[#26395A] rounded px-2 py-1 text-[#F4EFE6] font-mono w-28"
                          />
                          <button
                            type="button"
                            onClick={() => submitResetPassword(u.id)}
                            className={`px-2 py-1 rounded border text-[10px] font-semibold whitespace-nowrap ${
                              rosterHasLogin(u)
                                ? 'bg-[#0F1D33] border-[#26395A] text-[#A8A299] hover:text-[#F4EFE6]'
                                : 'bg-amber-950 border-amber-700 text-amber-200 hover:bg-amber-900'
                            }`}
                          >
                            {rosterHasLogin(u) ? 'Reset' : 'Create login'}
                          </button>
                        </div>
                      </td>
                    )}
                    <td className="p-2.5 text-right">
                      <button
                        type="button"
                        disabled={!isSuperAdmin}
                        onClick={() => setUserActive(u.id, u.status !== 'active')}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                          u.status === 'active'
                            ? 'bg-emerald-950 text-emerald-300 border-emerald-800'
                            : 'bg-rose-950 text-rose-300 border-rose-800'
                        } disabled:opacity-60`}
                      >
                        {u.status === 'active' ? 'Active' : 'Deactivated'}
                      </button>
                    </td>
                    {isSuperAdmin && (
                      <td className="p-2.5 text-right whitespace-nowrap">
                        {(() => {
                          const selfBlock = u.id === currentUser.id;
                          const deactivateGuard = canDeactivateUserBy(users as any, u.id, currentUser.id);
                          const deleteGuard = canDeleteUserBy(users as any, u.id, currentUser.id);
                          return (
                            <div className="flex gap-1.5 justify-end">
                              {u.status === 'active' ? (
                                <button
                                  type="button"
                                  data-user-deactivate
                                  disabled={!deactivateGuard.allowed}
                                  title={deactivateGuard.allowed ? 'They can no longer sign in. Their data and history stay.' : deactivateGuard.reason}
                                  onClick={() => setUserAction({ kind: 'deactivate', userId: u.id })}
                                  className="px-2 py-0.5 rounded border border-amber-800 bg-amber-950 text-amber-300 text-[10px] font-bold hover:bg-amber-900 disabled:opacity-40"
                                >
                                  Deactivate
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  data-user-reactivate
                                  onClick={() => setUserActive(u.id, true)}
                                  className="px-2 py-0.5 rounded border border-emerald-800 bg-emerald-950 text-emerald-300 text-[10px] font-bold hover:bg-emerald-900"
                                >
                                  Reactivate
                                </button>
                              )}
                              <button
                                type="button"
                                data-user-delete
                                disabled={!deleteGuard.allowed}
                                title={selfBlock ? 'You cannot delete your own login.' : deleteGuard.allowed ? 'Remove this login. Their records keep their name.' : deleteGuard.reason}
                                onClick={() => setUserAction({ kind: 'delete', userId: u.id })}
                                className="px-2 py-0.5 rounded border border-rose-800 bg-rose-950 text-rose-300 text-[10px] font-bold hover:bg-rose-900 disabled:opacity-40"
                              >
                                Delete
                              </button>
                            </div>
                          );
                        })()}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ConfirmDialog
            open={Boolean(userAction && actionTarget)}
            tone={userAction?.kind === 'delete' ? 'danger' : 'primary'}
            title={userAction?.kind === 'delete' ? `Delete ${actionTarget?.name || 'this user'}?` : `Deactivate ${actionTarget?.name || 'this user'}?`}
            message={userAction?.kind === 'delete'
              ? 'The login is removed and they can no longer sign in. Records they created keep their name for history. This is saved in the Audit Log and cannot be undone.'
              : 'They can no longer sign in. Their data and history stay, and you can reactivate them later. This is saved in the Audit Log.'}
            confirmLabel={userAction?.kind === 'delete' ? 'Delete user' : 'Deactivate'}
            onCancel={() => setUserAction(null)}
            onConfirm={async () => {
              if (!userAction) return;
              const { kind, userId } = userAction;
              setUserAction(null);
              if (kind === 'delete') await deleteUser(userId);
              else await setUserActive(userId, false);
            }}
          />
        </div>
      )}

      {/* TAB 3: NUMBERING (Editable A-06 & B-7) */}
      {activeTab === 'numbering' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-4">
          {numServerChanged && (
            <div data-colleague-changed="numbering" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              <span>A colleague changed these numbering rules while you were typing. Reload their values? (Your unsaved changes here will be replaced.)</span>
              <button type="button" onClick={reloadNumForm} className="px-2.5 py-1 rounded border border-amber-400/50 font-bold hover:bg-amber-500/20">Reload values</button>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#1C2D4A]">
            <div>
              <span className="font-bold text-sm text-[#F4EFE6] block">
                Configurable Document Numbering Series (Active FY {getCurrentFinancialYear()})
              </span>
              <span data-numbers-from-server className="font-sans text-[10px] text-[#A8A299] block mt-0.5">
                Numbers are given by the server when a document is saved, so two people never get the same number. The counters below are the lowest number to use.
              </span>
              <span className="text-[11px] text-[#A8A299]">
                Set your prefixes and number length. Numbers can restart each financial year (April to March).
              </span>
            </div>
            <span className="px-2 py-0.5 rounded text-[10px] bg-emerald-950 text-emerald-300 font-bold border border-emerald-800">
              In use
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 font-mono">
            {/* House B/L Series */}
            <div className="p-3.5 bg-[#16263F] border border-[#26395A] rounded-xl space-y-2.5">
              <span className="font-sans text-[11px] text-[#E88B2A] uppercase font-bold block">House B/L (HBL) Series</span>
              <div>
                <label className="font-sans text-[10px] text-[#A8A299] block mb-1">Scheme Mode</label>
                <select
                  value={numForm.hblFormatMode}
                  onChange={e => setNumForm(prev => ({ ...prev, hblFormatMode: e.target.value as any }))}
                  className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-xs text-[#F4EFE6] font-sans"
                >
                  <option value="INDUSTRY">Industry Standard ([PREFIX][POL][FPOD][YY][SEQ])</option>
                  <option value="SIMPLE">Simple Prefix ([PREFIX]-HBL-[YY][SEQ]-01)</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-sans text-[10px] text-[#A8A299] block mb-1">Carrier Prefix</label>
                  <input
                    type="text"
                    maxLength={6}
                    value={numForm.hblPrefix}
                    placeholder="Your short prefix"
                    onChange={e => setNumForm(prev => ({ ...prev, hblPrefix: e.target.value.toUpperCase() }))}
                    className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-xs text-[#E88B2A] font-bold"
                  />
                </div>
                <div>
                  <label className="font-sans text-[10px] text-[#A8A299] block mb-1" title="The lowest number to use. The server gives the next free number, never lower than this and never one already used.">Next Counter</label>
                  <input
                    type="number"
                    min={1}
                    value={numForm.hblNextSeq}
                    onChange={e => setNumForm(prev => ({ ...prev, hblNextSeq: Math.max(1, Number(e.target.value)) }))}
                    className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-xs text-[#F4EFE6]"
                  />
                </div>
              </div>
              <p className="font-mono text-[11px] text-emerald-400 bg-[#0F1D33] p-1.5 rounded border border-[#26395A]">
                Preview: {generateIndustryHblNumber({
                  prefix: numForm.hblPrefix || 'PREFIX',
                  polCode: hblPreviewRoute.pol,
                  fpodCode: hblPreviewRoute.pod,
                  yearTwoDigit: getCurrentFinancialYear().slice(0, 2),
                  serial: numForm.hblNextSeq,
                  serialWidth: numForm.hblSerialWidth,
                  mode: numForm.hblFormatMode,
                })}
                <span className="font-sans text-[#A8A299]"> (route {hblPreviewRoute.pol} → {hblPreviewRoute.pod}{hblPreviewRoute.isExample ? ', example' : ''})</span>
              </p>
            </div>

            {/* Tax Invoice Series */}
            <div className="p-3.5 bg-[#16263F] border border-[#26395A] rounded-xl space-y-2.5">
              <span className="font-sans text-[11px] text-emerald-400 uppercase font-bold block">GST Tax Invoice Series</span>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-sans text-[10px] text-[#A8A299] block mb-1">Invoice Prefix (e.g. GOL)</label>
                  <input
                    type="text"
                    maxLength={10}
                    value={numForm.invoicePrefix}
                    placeholder="Your short prefix"
                    onChange={e => setNumForm(prev => ({ ...prev, invoicePrefix: e.target.value.toUpperCase() }))}
                    className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-xs text-emerald-400 font-bold"
                  />
                </div>
                <div>
                  <label className="font-sans text-[10px] text-[#A8A299] block mb-1" title="The lowest number to use. The server gives the next free number, never lower than this and never one already used.">Next Seq</label>
                  <input
                    type="number"
                    min={1}
                    value={numForm.invoiceNextSeq}
                    onChange={e => setNumForm(prev => ({ ...prev, invoiceNextSeq: Math.max(1, Number(e.target.value)) }))}
                    className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-xs text-[#F4EFE6]"
                  />
                </div>
              </div>
              <p className="font-mono text-[11px] text-emerald-400 bg-[#0F1D33] p-1.5 rounded border border-[#26395A]">
                Invoice: {(numForm.invoicePrefix || 'PREFIX').replace(/\/+$/, '')}/{getCurrentFinancialYear()}/{String(numForm.invoiceNextSeq).padStart(4, '0')} · CN: {(numForm.invoicePrefix || 'PREFIX').replace(/\/+$/, '')}/{getCurrentFinancialYear()}/CN/{String(numForm.cnNextSeq ?? 1).padStart(4, '0')}
              </p>
              <label className="flex items-center gap-2 font-sans text-[11px] text-[#A8A299] cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={numForm.resetYearly}
                  onChange={e => setNumForm(prev => ({ ...prev, resetYearly: e.target.checked }))}
                />
                <span>Auto-reset sequence every Apr 1 (Indian FY)</span>
              </label>
            </div>

            {/* Quotation & DO Series */}
            <div className="p-3.5 bg-[#16263F] border border-[#26395A] rounded-xl space-y-2.5">
              <span className="font-sans text-[11px] text-sky-400 uppercase font-bold block">Quotation &amp; DO Series</span>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-sans text-[10px] text-[#A8A299] block mb-1">Quote Prefix</label>
                  <input
                    type="text"
                    maxLength={8}
                    value={numForm.quotePrefix}
                    placeholder="Your short prefix"
                    onChange={e => setNumForm(prev => ({ ...prev, quotePrefix: e.target.value.toUpperCase() }))}
                    className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-xs text-sky-400 font-bold"
                  />
                </div>
                <div>
                  <label className="font-sans text-[10px] text-[#A8A299] block mb-1" title="The lowest number to use. The server gives the next free number, never lower than this and never one already used.">Next Quote #</label>
                  <input
                    type="number"
                    min={1}
                    value={numForm.quoteNextSeq}
                    onChange={e => setNumForm(prev => ({ ...prev, quoteNextSeq: Math.max(1, Number(e.target.value)) }))}
                    className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-xs text-[#F4EFE6]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-sans text-[10px] text-[#A8A299] block mb-1">DO Prefix</label>
                  <input
                    type="text"
                    maxLength={8}
                    value={numForm.doPrefix}
                    placeholder="Your short prefix"
                    onChange={e => setNumForm(prev => ({ ...prev, doPrefix: e.target.value.toUpperCase() }))}
                    className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-xs text-[#F4EFE6]"
                  />
                </div>
                <div>
                  <label className="font-sans text-[10px] text-[#A8A299] block mb-1" title="The lowest number to use. The server gives the next free number, never lower than this and never one already used.">Next DO #</label>
                  <input
                    type="number"
                    min={1}
                    value={numForm.doNextSeq}
                    onChange={e => setNumForm(prev => ({ ...prev, doNextSeq: Math.max(1, Number(e.target.value)) }))}
                    className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-xs text-[#F4EFE6]"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Fix 9 (B4): more company series, each with the document prefix, restarting every financial year */}
          <div className="p-3.5 bg-[#16263F] border border-[#26395A] rounded-xl space-y-2.5 font-mono" data-doc="extra-series-card">
            <span className="font-sans text-[11px] text-[#E88B2A] uppercase font-bold block">Other series (SI · LR · Trip · Payment receipt)</span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {(Object.keys(EXTRA_SERIES_FIELDS) as ExtraSeriesKind[]).map(k => {
                const f = EXTRA_SERIES_FIELDS[k];
                const fy = getCurrentFinancialYear();
                const sameFy = !(numForm as any)[f.fy] || (numForm as any)[f.fy] === fy;
                const next = sameFy ? Math.max(1, Number((numForm as any)[f.next]) || 1) : 1;
                return (
                  <div key={k}>
                    <label className="font-sans text-[10px] text-[#A8A299] block mb-1">Next {f.label} #</label>
                    <input
                      type="number"
                      min={1}
                      value={next}
                      onChange={e => setNumForm(prev => ({ ...prev, [f.next]: Math.max(1, Number(e.target.value)), [f.fy]: fy }))}
                      className="w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-xs text-[#F4EFE6]"
                    />
                    <span className="block text-[10px] text-emerald-400 mt-1">{extraSeriesPrefix(numForm as any, !isNewTenantWorkspace()) || 'PREFIX'}/{k}/{fy}/{String(next).padStart(4, '0')}</span>
                  </div>
                );
              })}
            </div>
            <p className="font-sans text-[10px] text-[#A8A299]">Uses the document prefix below. Each series starts again at 0001 in a new financial year. Numbers already given stay as saved.</p>
          </div>

          {/* Round 11 fix 1 (B11): the company's own prefix for VGM, EGM, IGM and its other documents */}
          <div className="p-3.5 bg-[#16263F] border border-[#26395A] rounded-xl space-y-2.5 font-mono" data-doc="doc-prefix-card">
            <span className="font-sans text-[11px] text-[#E88B2A] uppercase font-bold block">Document Prefix (VGM · EGM · IGM · other documents)</span>
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="font-sans text-[10px] text-[#A8A299] block mb-1">Your company prefix</label>
                <input
                  type="text"
                  maxLength={6}
                  value={numForm.docPrefix || ''}
                  placeholder={suggestDocPrefix(firmDetails.tradeName || firmDetails.legalName) || 'Your short prefix'}
                  onChange={e => setNumForm(prev => ({ ...prev, docPrefix: e.target.value.toUpperCase() }))}
                  className="w-40 bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-xs text-[#E88B2A] font-bold"
                />
              </div>
              {!numForm.docPrefix && suggestDocPrefix(firmDetails.tradeName || firmDetails.legalName) && (
                <button
                  type="button"
                  onClick={() => setNumForm(prev => ({ ...prev, docPrefix: suggestDocPrefix(firmDetails.tradeName || firmDetails.legalName) }))}
                  className="px-2.5 py-1.5 rounded bg-[#0F1D33] border border-[#26395A] text-[11px] text-[#F4EFE6] font-sans"
                >
                  Use suggestion: {suggestDocPrefix(firmDetails.tradeName || firmDetails.legalName)}
                </button>
              )}
            </div>
            <p className="font-mono text-[11px] text-emerald-400 bg-[#0F1D33] p-1.5 rounded border border-[#26395A]">
              Preview: {(numForm.docPrefix || 'PREFIX')}/VGM/{getCurrentFinancialYear()}/0001 · {(numForm.docPrefix || 'PREFIX')}/EGM/{getCurrentFinancialYear()}/0001 · {(numForm.docPrefix || 'PREFIX')}/IGM/{getCurrentFinancialYear()}/0001
            </p>
            {isNewTenantWorkspace() && (
              <p className="font-sans text-[10px] text-[#A8A299]">MAP, MAPS and LANDO belong to the original MAPS company and cannot be used here.</p>
            )}
          </div>

          <div className="flex justify-end pt-2 border-t border-[#1C2D4A]">
            <button
              type="button"
              onClick={() => {
                // A4: a prefix the user has just changed must be 2 to 4 letters, and MAP / MAPS only for the original MAPS company
                const changedPrefixes: Array<[string, string, string]> = [
                  ['HBL', numForm.hblPrefix, numberingConfig.hblPrefix],
                  ['Invoice', numForm.invoicePrefix, numberingConfig.invoicePrefix],
                  ['Quote', numForm.quotePrefix, numberingConfig.quotePrefix],
                  ['Delivery Order', stripDoSuffix(numForm.doPrefix), stripDoSuffix(numberingConfig.doPrefix)],
                  ['Document', numForm.docPrefix || '', numberingConfig.docPrefix || ''],
                ];
                // Fix 11 B6: the CLEANED prefix is saved (the one that was checked), and it must match the same pattern the
                // database invoice-number rule uses (SERIES_PREFIX_PATTERN), so a prefix like "MT-1" can never block saving.
                const cleaned: Record<string, string> = {};
                for (const [label, now, before] of changedPrefixes) {
                  if (!(now || '').trim() || (now || '').trim().toUpperCase() === (before || '').trim().toUpperCase()) continue;
                  const chk = validateCompanyPrefix(now, !isNewTenantWorkspace());
                  if (!chk.ok || !SERIES_PREFIX_PATTERN.test(chk.prefix)) {
                    showToast('error', `${label} Prefix Not Usable`, chk.message || 'Use letters and numbers only (no dash, slash or space).');
                    return;
                  }
                  cleaned[label] = chk.prefix;
                }
                const typedDoc = (numForm.docPrefix || '').trim();
                const cleanDoc = cleanDocPrefixInput(typedDoc, !isNewTenantWorkspace());
                if (typedDoc && !cleanDoc) {
                  showToast('error', 'Document Prefix Not Usable', 'Use 2 to 6 letters or numbers. MAPS and LANDO are reserved for the demo company.');
                  return;
                }
                const next = {
                  ...numForm,
                  ...(cleaned['HBL'] ? { hblPrefix: cleaned['HBL'] } : {}),
                  ...(cleaned['Invoice'] ? { invoicePrefix: cleaned['Invoice'] } : {}),
                  ...(cleaned['Quote'] ? { quotePrefix: cleaned['Quote'] } : {}),
                  // the DO series is stored as <prefix>DO (e.g. MTDO), as before
                  ...(cleaned['Delivery Order'] ? { doPrefix: `${cleaned['Delivery Order']}DO` } : {}),
                  docPrefix: cleanDoc,
                };
                updateNumberingConfig(next);
                setNumForm(next);
                setNumFormBase(next);
                setNumServerChanged(false);
              }}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E88B2A] hover:bg-[#d47b1c] text-[#0A1628] font-bold text-xs shadow-md"
            >
              <Check className="w-3.5 h-3.5 stroke-[3]" />
              Save Document Numbering Rules
            </button>
          </div>
        </div>
      )}

      {/* TAB 4: INTEGRATIONS */}
      {activeTab === 'integrations' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-3">
          <span className="font-bold text-sm text-[#F4EFE6] block pb-2 border-b border-[#1C2D4A]">
            Third-Party Port, Customs & Accounting Gateway Connectors
          </span>

          {/* Fix 10 D9: GST e-invoice (IRP) settings — ready to switch on, no API key stored (R-f) */}
          <div data-einvoice-settings className="p-3 bg-[#16263F] border border-[#26395A] rounded-lg space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h4 className="font-bold text-sm text-[#F4EFE6]">GST e-invoice (IRP / IRN)</h4>
                <p className="text-[11px] text-[#A8A299]">Turn on to show IRN / Ack / QR fields on invoices and download the IRP (INV-01) JSON. The app never files it — upload on the IRP portal and paste the IRN back.</p>
              </div>
              <span className="px-2 py-0.5 rounded text-[10px] font-bold border uppercase tracking-wider whitespace-nowrap bg-slate-800 text-slate-300 border-slate-600" data-einvoice-status>Not connected</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="flex items-center gap-2 text-[11px] text-[#F4EFE6]">
                <input type="checkbox" data-einvoice-enabled checked={Boolean((firmDetails as any).eInvoiceEnabled)} disabled={!canEditSettings} onChange={e => updateFirmDetails({ eInvoiceEnabled: e.target.checked } as any)} />
                Enable e-invoice for this company
              </label>
              <label className="block text-[10px] text-[#A8A299]">GSP / provider name (optional)
                <input type="text" data-einvoice-gsp value={(firmDetails as any).eInvoiceGspName || ''} disabled={!canEditSettings} onChange={e => updateFirmDetails({ eInvoiceGspName: e.target.value } as any)} placeholder="e.g. ClearTax / Masters India" className="mt-1 w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-xs text-[#F4EFE6] disabled:opacity-60" />
              </label>
            </div>
          </div>

          {/* Fix 10 D6: live tracking — ready to switch on, never calls an API in this build (R-f) */}
          <div data-tracking-settings className="p-3 bg-[#16263F] border border-[#26395A] rounded-lg space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h4 className="font-bold text-sm text-[#F4EFE6]">Live tracking (vessel &amp; container)</h4>
                <p className="text-[11px] text-[#A8A299]">Name a provider here for later. Until one is connected, the job map shows the lane and the last position you type on the job — never a guessed position.</p>
              </div>
              <span className="px-2 py-0.5 rounded text-[10px] font-bold border uppercase tracking-wider whitespace-nowrap bg-slate-800 text-slate-300 border-slate-600" data-tracking-status>Not connected</span>
            </div>
            <label className="block text-[10px] text-[#A8A299]">Provider name (optional)
              <input type="text" data-tracking-provider value={(firmDetails as any).trackingProviderName || ''} disabled={!canEditSettings} onChange={e => updateFirmDetails({ trackingProviderName: e.target.value } as any)} placeholder="e.g. project44 / Marine Traffic / GoComet" className="mt-1 w-full bg-[#0F1D33] border border-[#26395A] rounded p-1.5 text-xs text-[#F4EFE6] disabled:opacity-60" />
            </label>
          </div>

          <div className="space-y-2">
            {buildIntegrationRows((firmDetails as any)?.integrationCredentials, getPrimaryBankAccount(firmDetails)?.upiId).map(conn => (
              <div key={conn.key} data-integration={conn.key} className="p-3 bg-[#16263F] border border-[#26395A] rounded-lg flex items-center justify-between gap-3">
                <div>
                  <h4 className="font-bold text-sm text-[#F4EFE6]">{conn.name}</h4>
                  <p className="text-[11px] text-[#A8A299]">{conn.desc}</p>
                </div>
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold border uppercase tracking-wider whitespace-nowrap ${
                  conn.connected ? 'bg-emerald-950 text-emerald-300 border-emerald-800' : conn.key === 'upi' ? 'bg-amber-950 text-amber-300 border-amber-800' : 'bg-slate-800 text-slate-300 border-slate-600'
                }`}>
                  {conn.status}
                </span>
              </div>
            ))}
          </div>

          {/* Demo company only: other companies have no sample data, so the wipe is not shown to them.
              Fix 11 G1: shown to every role there, disabled with the reason when the role may not wipe (data.wipe). */}
          {isWipeAvailable(isNewTenantWorkspace()) && (
            <div className="p-3.5 rounded-xl bg-rose-950/30 border border-rose-700/50 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="font-bold text-xs text-rose-200">Remove the sample records</h4>
                <p className="text-[10px] text-rose-300/80">Clears sample Shipments, HBLs, MBLs, Invoices, Vendor Bills, and Vault demo records while keeping your company details &amp; Bank Settings.</p>
              </div>
              {!wipeConfirmOpen ? (
                <button
                  type="button"
                  {...wipeBtn}
                  data-wipe-button
                  onClick={() => { if (!wipeBtn.disabled) { setWipeConfirmText(''); setWipeConfirmOpen(true); } }}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Wipe Sample Demo Data
                </button>
              ) : (
                <div className="w-full space-y-2">
                  <p className="text-[11px] text-rose-200">
                    This clears the records of <strong>your company only</strong> ({wipeCompanyName || 'this company'}). It cannot be undone.
                    Type <strong className="font-mono">WIPE</strong>{wipeCompanyName ? <> or your company name (<strong>{wipeCompanyName}</strong>)</> : null} to confirm.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={wipeConfirmText}
                      onChange={e => setWipeConfirmText(e.target.value)}
                      placeholder="Type WIPE to confirm"
                      autoComplete="off"
                      className="px-2 py-1.5 rounded-lg bg-[#0F1D33] border border-rose-700/60 text-[#F4EFE6] text-xs"
                    />
                    <button
                      type="button"
                      disabled={!wipeConfirmMatches}
                      onClick={() => { wipeDemoSeedData(wipeConfirmText); setWipeConfirmOpen(false); setWipeConfirmText(''); }}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-xs"
                    >
                      Confirm Wipe
                    </button>
                    <button
                      type="button"
                      onClick={() => { setWipeConfirmOpen(false); setWipeConfirmText(''); }}
                      className="px-3 py-1.5 rounded-lg bg-[#16263F] border border-[#26395A] text-[#F4EFE6] text-xs"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Fix 10 D1: TAB — EXCHANGE RATES */}
      {activeTab === 'rates' && <React.Suspense fallback={null}><ExchangeRatesPanel /></React.Suspense>}
      {activeTab === 'tally' && <React.Suspense fallback={null}><TallyLedgerPanel /></React.Suspense>}
      {activeTab === 'import' && <React.Suspense fallback={null}><ImportPanel /></React.Suspense>}
      {activeTab === 'ai' && <React.Suspense fallback={null}><AiPanel /></React.Suspense>}
      {activeTab === 'cutoffs' && <React.Suspense fallback={null}><CutoffsPanel /></React.Suspense>}
      {activeTab === 'quotes' && <React.Suspense fallback={null}><QuoteMarginsPanel /></React.Suspense>}

      {/* Fix 10 B24: the Subscription tab was removed (Aman sets prices outside the app) */}

      {/* TAB: BRANCH MANAGEMENT */}
      {activeTab === 'branches' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
            <div>
              <span className="font-bold text-sm text-[#F4EFE6]">Operational Port Branches & Terminal Offices</span>
              <p className="text-[11px] text-[#A8A299]">{branches.length} active branch{branches.length === 1 ? '' : 'es'}</p>
            </div>
            <button
              onClick={() => setShowBranchForm(v => !v)}
              className="px-3 py-1.5 rounded-lg bg-[#E88B2A] text-[#0A1628] font-bold text-xs"
            >
              + Add Branch Office
            </button>
          </div>
          {showBranchForm && <BranchForm onDone={() => setShowBranchForm(false)} />}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {branches.length === 0 && (
              <p className="text-[11px] text-[#6E6A64] italic col-span-full">No branch offices added yet.</p>
            )}
            {branches.map(b => (
              <div key={b.code} className={`p-3.5 bg-[#16263F] border rounded-xl space-y-2 ${b.saved && b.active === false ? 'border-[#3A3A3A] opacity-60' : 'border-[#26395A]'}`} data-branch-card data-branch-active={b.saved ? String(b.active !== false) : 'true'}>
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-[#E88B2A] text-xs">{b.code}</span>
                  {b.saved && b.active === false ? (
                    <span className="text-[9px] px-2 py-0.5 rounded bg-zinc-800 text-zinc-400 border border-zinc-600 font-bold uppercase">Inactive</span>
                  ) : (
                    <span className="text-[9px] px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-800 font-bold uppercase">Active</span>
                  )}
                </div>
                {b.saved && editBranchId === b.id ? (
                  <BranchForm edit={branchOffices.find(o => o.id === b.id)} onDone={() => setEditBranchId(null)} />
                ) : (
                  <>
                    <h4 className="font-bold text-sm text-[#F4EFE6]">{b.name}</h4>
                    <p className="text-[11px] text-zinc-300">{b.address}</p>
                    <div className="pt-2 border-t border-[#1C2D4A] flex justify-between text-[10px] text-[#A8A299]">
                      <span>{b.saved ? 'State' : 'Lead'}: <strong className="text-[#F4EFE6]">{b.ops || '—'}</strong></span>
                      <span className="font-mono">GSTIN: {b.gstin}</span>
                    </div>
                    {b.saved && b.id && (
                      <div className="pt-2 flex gap-2">
                        <button type="button" {...branchPerm.btn('settings.edit')} onClick={() => setEditBranchId(b.id!)} className="px-2.5 py-1 rounded bg-[#0F1D33] border border-[#26395A] text-[#E88B2A] font-semibold text-[10px] disabled:opacity-40 disabled:cursor-not-allowed">Edit</button>
                        <button type="button" {...branchPerm.btn('settings.edit')} onClick={() => setBranchOfficeActive(b.id!, b.active === false)} className="px-2.5 py-1 rounded bg-[#0F1D33] border border-[#26395A] text-[#A8A299] font-semibold text-[10px] disabled:opacity-40 disabled:cursor-not-allowed">{b.active === false ? 'Reactivate' : 'Deactivate'}</button>
                      </div>
                    )}
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB: APPROVAL CHAINS CONFIG */}
      {activeTab === 'ports' && <PortsSettings />}

      {activeTab === 'approvals' && (
        <div className="bg-[#0F1D33] border border-[#26395A] rounded-xl p-4 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-[#1C2D4A]">
            <div>
              <span className="font-bold text-sm text-[#F4EFE6]">Approvals</span>
              <p className="text-[11px] text-[#A8A299]">Policy gates for high-risk operations. Each rule shows where it is checked.</p>
            </div>
            {/* Fix 10 B24: the "Save Approval Policy" button was removed — it saved nothing. */}
          </div>

          {/* Fix 16: "Rate approval needed" — per company, OFF by default; saved with the company's data and checked by the
              server when a save carries a rate request approval */}
          <div data-rate-approval-switch className="p-3 bg-[#16263F] border border-[#26395A] rounded-xl flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1 max-w-xl">
              <h4 className="font-bold text-sm text-[#F4EFE6]">Rate approval needed</h4>
              <p className="text-[11px] text-[#A8A299]">{flowSettingText(rateApprovalNeeded(flowSettings))}</p>
              {flowSettings?.updatedBy && <span className="text-[10px] text-[#6E6A64] block">Last changed by {flowSettings.updatedBy}</span>}
            </div>
            <label className={`inline-flex items-center gap-2 text-xs ${canEditSettings ? 'text-[#F4EFE6] cursor-pointer' : 'text-[#6E6A64] cursor-not-allowed'}`} title={canEditSettings ? undefined : 'Only a Super Admin changes company settings.'}>
              <input
                type="checkbox"
                data-rate-approval-toggle
                className="w-4 h-4 accent-[#E88B2A]"
                checked={rateApprovalNeeded(flowSettings)}
                disabled={!canEditSettings}
                onChange={e => setRateApprovalNeeded(e.target.checked)}
              />
              {rateApprovalNeeded(flowSettings) ? 'On' : 'Off'}
            </label>
          </div>

          <div className="space-y-3">
            {APPROVAL_RULES.map(chain => (
              <div key={chain.key} data-approval-rule={chain.key} className="p-3 bg-[#16263F] border border-[#26395A] rounded-xl flex items-center justify-between gap-4">
                <div className="space-y-1">
                  <h4 className="font-bold text-sm text-[#F4EFE6]">{chain.title}</h4>
                  <p className="text-[11px] text-[#A8A299]">{chain.desc}</p>
                  <span className="text-[10px] text-amber-400 font-semibold block">Designated Approver: {chain.approver}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className={`text-[11px] font-bold px-2 py-1 rounded border whitespace-nowrap ${
                    chain.enforcedIn ? 'text-emerald-400 bg-emerald-950 border-emerald-800' : 'text-slate-300 bg-slate-800 border-slate-600'
                  }`}>
                    {approvalRuleLabel(chain)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <PasswordRevealModal
        isOpen={!!revealPw}
        onClose={() => setRevealPw(null)}
        email={revealPw?.email || ''}
        password={revealPw?.password || ''}
        heading={revealPw?.heading || 'Login Created'}
      />
    </div>
  );
};
