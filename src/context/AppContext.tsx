import { doValidTillProblem } from '../lib/doForm';
import { askText, askYesNo } from '../lib/questionDialog';
import { findDuplicateMbl, duplicateMblMessage } from '../lib/mblForm';
import { withModule, moduleSwitchText, type ModuleSwitches } from '../lib/moduleSwitches';
import { rateApprovalNeeded, flowSettingText, type FlowSettings } from '../lib/flowSettings';
import { usualHeadsToAdd } from '../lib/usualHeads';
import { cleanRateRow, rateRowProblems, copyLaneRows, rowLabel, validityText, laneText, type TariffRate, type CustomerRate, type RateImportPreview } from '../lib/tariff';
import { rateRequestProblems, mayDecideRateRequest, approveRateRequest, counterRateRequest, rejectRateRequest, customerRatesFromRequest, linkJobToRequest, rateRequestView, rateSummary, rrLabel } from '../lib/rateRequest';
import { partyArchiveBlockReason, partyLinkCounts } from '../lib/partyForm';
import { shipmentDeleteBlockReason } from '../lib/shipmentDelete';
import { cleanEmail } from '../lib/firmChecks';
import { chargeHeadProblems, restoreChargeProblem } from '../lib/chargeHeadRules';
import { CURRENCIES } from '../lib/exchangeRates';
import React, { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { stripDemoRecordsFromSnapshot } from '../lib/workspaceIsolation';
import { toStorableFirmProfile, mergeFirmProfileFromSnapshot, firmProfileHasContent, allowLoginProfileCopy } from '../lib/firmProfile';
import { seedLclBoxes, type LclConsolidationBox } from '../lib/lclBoxes';
import { type ExchangeRate } from '../lib/exchangeRates';
import { type RepositioningMove } from '../lib/emptyPlanner';
import { DEMO_TENANT_KEY, clearWorkspaceBrowserData, getStoredWorkspaceOwner, isNewTenantWorkspace, isWorkspaceReloading, reconcileWorkspaceOwner, resolveTenantKey } from '../lib/tenantWorkspace';
import {
  User,
  UserRole,
  ChargeMasterItem,
  Shipment,
  HBL,
  MBL,
  Invoice,
  Party,
  CarrierRate,
  Quotation,
  AgentTransaction,
  DocumentItem,
  AuditLogItem,
  CommunicationMessage,
  OpeningBalanceEntry,
  DeliveryOrderItem,
  SpecialRateRequest,
  ExportManifest,
  TimelineEvent,
  VgmDeclaration,
  VendorBill,
  DocumentNumberingConfig,
  Sailing,
  ArrivalNoticeRecord,
  ArrivalNoticeDispatchLog
} from '../types';
import {
  DEFAULT_NUMBERING_CONFIG,
  EXTRA_PARTIES_B8,
  MOCK_VGM_DECLARATIONS,
  MOCK_VENDOR_BILLS
} from '../data/phase2MockData';
import {
  PHASE3_SAILING_HBLS,
  MOCK_SAILINGS,
  MOCK_ARRIVAL_NOTICES,
  DEFAULT_ARRIVAL_NOTICE_CLAUSES
} from '../data/phase3MockData';
import { generateIndustryHblNumber } from '../utils/equipmentMaster';
import { resolvePortLocode } from '../utils/portUtils';
import {
  getCurrentFinancialYear,
  formatSystemTimestamp,
  formatDateStandard,
  formatLocalDateTimeISO,
  getSystemDateISO,
  addDays,
  getSystemDate,
  parseStandardDate
} from '../utils/systemClock';
import { computeDnD, setCompanyDdTariffs, setDdExchangeRate, setImportFreeTimeMode, tariffAfterRemoveText, validateCompanyTariff, type CompanyDdTariff, type CompanyDdDirection } from '../lib/ddTariffs';
import { mirrorCreditNoteFields, creditNoteBase, normalizeCreditNotes, isFullyCredited, openToCreditINR } from '../lib/creditNotes';
import { resolveCompanyUsdRate } from '../lib/companyFx';
import { eirNextStage, formatStageTimestampDisplay, stageTimestamp, jobPatchForStage, stageIndex, tripCompletionStage } from '../lib/containerStageSync';
import { applyJobStatus, guardStatusPatch, jobStatusLabel, type StatusMoveContext } from '../lib/jobStatusMove';
import { undoPatches, type StatusSnapshot } from '../lib/autoStatus';
/** Fix 15b F1 / F3: what Undo needs to put a Mark sailed / arrived back */
export interface StatusUndo { label: string; entityId: string; jobs: Array<{ id: string; before: StatusSnapshot }>; setStatus: string; sailing?: { id: string; before: Partial<Sailing> } }
import { isSameBoxRecord, buildActiveFleetContainers } from '../lib/containerFleet';
import { jobOnSailing, normalizeVessel as normalizeVesselName } from '../lib/sailingKey';
import { effectiveJobStatus, jobArrivalDate } from '../lib/trackingMilestones';
import { computeInvoiceVsPlannedRevenue } from '../lib/jobPnl';
import { blankContainerCount, containerNeededMessage, isBlankContainer } from '../lib/containerRequired';
import { vgmNumberOf } from '../lib/vgmNumbering';
import { openVgmFor, boxIsOnJob, vgmAcceptedFor, isVgmAcknowledged } from '../lib/vgmChecks';
import { markChargesInvoiced, releaseChargesOf } from '../lib/jobChargeBilling';
import { hblStatusMoveProblem, HBL_RELEASE_STATUSES } from '../lib/hblStatusFlow';
import { voyageFieldsChanged, draftHblPatchFromJob, hblAmendmentNeeded } from '../lib/jobVoyageChange';
import { boxStageGate, overrideReasonOf } from '../lib/boxStageGate';
import { isSameLegSailing } from '../lib/importWizard';
import { findActiveContainerConflicts, findDuplicateOpenHbl, findSealConflicts, firstInvalidContainerMessage, reconcileMblRecord, validateContainerLoadCapacity, validateContainerNo } from '../lib/iso6346';
import { applyHblParent, applyMblChildren } from '../lib/mblHblLinks';
import { mblCancelBlock, mblChanges, mblEditRule } from '../lib/mblActions';
import type { MblHistoryEntry, DocumentReadRecord } from '../types';
// Fix 13
import { cutoffChanges } from '../lib/cutoffHistory';
import { cleanAiSettings, type AiSettings } from '../../supabase/functions/_shared/aiSettings';
import type { CutoffSettings, QuoteMarginRules, RateSheetMapping, RateSheetMappings } from '../lib/fix13Types';
import { extractSiFull } from '../lib/siFull';
import { extractShippingInstructionFromText } from '../lib/siExtractor';
import { syncEgmWithSailing, syncQuoteWithSailing, syncShipmentWithSailing } from '../lib/voyageReadiness';
import { evaluateDoRelease, evaluateDoGateOverride, arrivalCheck } from '../lib/doRelease';
import { buildDoNumber, resolveDoSeriesBase } from '../lib/doJobPicker';
import { formatPackages } from '../lib/packageKind';
import { getPrimaryBankAccount } from '../lib/tenantPrintGate';
import { missingNotices } from '../lib/arrivalNoticeView';
import { fillIgmMbl, igmPackages, buildIgmRecordFromLine, igmLineFromJob, igmRecordFromJob, appendJobToIgm } from '../lib/igmLine';
import { suggestedIgmJobs, suggestedSailingsFromJobs, type SuggestedSailing } from '../lib/autoSuggestions';
import { sailingKey, sailingRecordKey, jobSailingKey, findJobSailing as findJobSailingShared } from '../lib/sailingKey';
import { evaluateIgmConsignmentMatch } from '../lib/siExtractor';
import { isWipeAvailable, isWipeConfirmed } from '../lib/wipeConfirm';
import { isReservedDemoPrefix, parseManifestDate, toIsoDay } from '../lib/manifestDocs';
import { defaultBillToPartyIds } from '../lib/importBilling';
import { creditPosition, jobCreditProblem } from '../lib/creditHold';
import { formatINRFull } from '../utils/formatters';
import { nextTripStep, tripStepAuditText, tripStepOf } from '../lib/truckingTrips';
import { resolveUsesOfProduct } from '../lib/usesOfProduct';
import { cancelBlockReason } from '../lib/invoiceRules';
import { isSamePort, resolveJobRoute, samePortMessage } from '../lib/importRoute';
import { reconcileImportJobStatus } from '../lib/importJobStatus';
import { buildSeriesNumber, buildTypedSeriesNumber, cleanTypedPrefix, derivePrefixFromName, nextSeriesSeq, nextTypedSeq, normalizeNumberingForNewCompany, numberingPrefixMissing, pickSavedCompanyPrefix, seriesPrefix, validateCompanyPrefix, validateSeriesNumber } from '../lib/invoiceNumbering';
import { getNow, getToday, isJobStatusBehindVoyage, validateCutoffsBeforeEtd } from '../lib/time';
import {
  callAllocateDocNumber,
  fetchAuditEvents,
  fetchAuditEventsForJob,
  fetchTenantUsers,
  insertAuditEvents,
  loadWorkspaceState,
  saveWorkspaceStateChecked,
  WorkspaceSnapshot,
} from '../services/supabaseSyncService';
import { auditTimeValue } from '../lib/auditOrder';
import { fetchCustomerPortalSlice, uploadPortalFile } from '../services/customerPortalService';
import { customerWorkspaceFromSlice } from '../lib/customerPortalScope';
import { setPortalUploader } from '../lib/fileStore';
import { getAllPorts, registerCompanyPorts, validateNewPort, type NewPortInput, type PortEntry } from '../lib/portList';
import {
  WorkspaceSyncTracker,
  auditItemToRow,
  auditRowToItem,
  buildWorkspacePayload,
  dequeueAuditRows,
  enqueueAuditRows, auditRowsQueuedDuring,
  mergeAuditRows,
  newAuditEventId,
  workspaceSignature,
  STALE_SAVE_MESSAGE,
  STALE_SAVE_TITLE,
  listDropGuard,
  droppedListSaveMessage,
  DROPPED_LIST_SAVE_TITLE,
  overlayLocalChanges,
  SyncQueue,
  splitLive,
  captureRemovedRecords,
  baselineIndexOf,
  describeRecordKeys,
  recordLabel,
  stripNewInlineFiles,
  isLoadResultCurrent,
  saveRetryDelayMs,
  classifySaveError,
  saveProblemText,
  staleLoopReached,
  STALE_LOOP_MESSAGE,
  encodePendingNote,
  decodePendingNote,
  PENDING_SAVE_KEY,
  DELETED_BY_COLLEAGUE_MESSAGE,
  type Tombstones,
  type BaselineIndex,
  type SaveState,
  type WorkspacePayload,
  WORKSPACE_COLLECTION_KEYS,
  type AuditEventRow,
} from '../lib/workspaceSync';
import { buildPartyLedgers } from '../lib/customerStatement';
import { openingInvoice, openingInvoiceId, openingInvoices } from '../lib/openingBalances';
import { newRecordId } from '../lib/recordIds';
import { normPartyName } from '../lib/customerStatement';
import { splitSiBoxWeights, firmPlaceOfIssue } from '../lib/siToHbl';
import { allocateNumber, planSeries, parseInvoiceSeriesNumber, NUMBER_OFFLINE_MESSAGE, NUMBER_PREFIX_MISSING_MESSAGE, SERIES_PREFIX_PATTERN, type AllocateRpc, type AllocateResult, type DocType } from '../lib/docNumbers';
import { safeReadJson, safeReadList, safeReadObject, safeWriteJson, safeWriteText, onBrowserStorageFull, BROWSER_STORAGE_FULL_MESSAGE } from '../lib/safeStorage';
import {
  EgmFiling,
  IgmRecord,
  IgmConsignment,
  ShippingInstruction,
  SalesQuotation,
  ChaJob,
  TruckingTrip,
  DangerousGoodsItem,
  ApprovalRule,
  ApprovalRequest,
} from '../types/v4Types';
import { validateGSTIN } from '../utils/validators';
import {
  MOCK_EGM_FILINGS,
  MOCK_IGM_RECORDS,
  MOCK_SHIPPING_INSTRUCTIONS,
  MOCK_SALES_QUOTATIONS,
  MOCK_CHA_JOBS,
  MOCK_TRUCKING_TRIPS,
  MOCK_DG_SHIPMENTS,
  MOCK_APPROVAL_RULES,
  MOCK_APPROVAL_REQUESTS,
} from '../data/v4DemoData';
import {
  MOCK_DELIVERY_ORDERS,
  MOCK_SRRS,
} from '../data/ebmsData';
import {
  ManagedContainer,
  LifecycleStage,
  ContainerControlInvoice,
  CustomerLedger,
  MOCK_MANAGED_CONTAINERS,
  MOCK_CONTAINER_CONTROL_INVOICES,
  fillWhatsAppTemplate,
  WHATSAPP_ALERT_TEMPLATES
} from '../data/container-control';
import {
  FIRM_DETAILS,
  MOCK_USERS,
  MOCK_PARTIES,
  MOCK_SHIPMENTS,
  MOCK_HBLS,
  MOCK_MBLS,
  MOCK_INVOICES,
  MOCK_CARRIER_RATES,
  MOCK_AGENT_TRANSACTIONS,
  MOCK_DOCUMENTS,
  MOCK_QUOTATIONS,
  MOCK_COMMUNICATIONS,
  MOCK_AUDIT_LOGS
} from '../data/mockData';

import {
  executePaymentReceivedChain,
  executeVesselDelayChain,
  AutomationResult
} from '../utils/automationChains';

import {
  supabase,
  isSupabaseConfigured,
  isValidSessionPayload,
  readStoredAuthSession,
  persistAuthSession,
  ensureFreshSupabaseSession,
  INTENDED_ROUTE_STORAGE_KEY
} from '../services/supabase';
import { formatSupabaseUser, signOutUser, isRegistrationComplete, loadTrustedAuthUser } from '../services/authService';
import {
  canManageUsers, canRequestNewUser, validateNewUserForm, buildAdminCreatePayload, buildRosterUser,
  buildUserRequestApproval, userRequestToForm, canChangeRole, canDeactivateUser, validatePassword,
  NewUserForm, AdminRole, isRealAuthId, rosterHasLogin, canCreateLoginForRoster, buildCreateLoginPayloadForRoster,
  describeLoginCreated, sanitizeSelfProfileUpdate, canChangeCompanySettings, validateEmailChange,
  canDeactivateUserBy, canDeleteUserBy, planRoleDelete, validateRoleName, sanitizeRolePermissions, roleDisplayName, displayUserName,
  canRenameRole, buildRosterFromServer,
} from '../lib/userAdmin';
import { adminCreateUser, adminResetPassword, adminUpdateRole, adminUpdateBranch, adminSetActive, adminUpdateEmail, adminDeleteUser, adminListIncomplete, adminRetryProfile, isAdminApiAvailable } from '../services/adminUserService';
import { getViewForPath, getPathForView } from '../utils/router';
import { opensAppWhenSignedIn, targetAfterSignIn, landingPathAfterSignIn } from '../lib/signInLanding';
import { fillMissingFields } from '../lib/recordShape';
import { deleteWorkspaceFile, setFileWorkspaceKeyProvider, type FileRef } from '../lib/fileStore';
import { nextExtraSeriesNumber, type ExtraSeriesKind } from '../lib/invoiceNumbering';
import { checkBranch, stateNameOf, type BranchOffice } from '../lib/branchOffices';
import { hblAmendRule, hblCancelBlockers, hblChanges, nextRevision } from '../lib/hblAmend';
import { ddBilledUpTo, ddBilledUpToClock, ddInvoicesFor, type DdInvoiceDraft } from '../lib/ddInvoice';
import { findDuplicateVendorBill, vendorApproveProblem, vendorBillMoney, vendorDeleteProblem, vendorPaymentProblems, vendorPaymentsOf, vendorSelfApproval, withVendorPayments, type VendorPayment } from '../lib/vendorBills';
import { bankLabelOf, duplicateUtrOf, invoiceMoney, paymentProblems, paymentsOf, paymentsWithNew, withPayments, type InvoicePayment } from '../lib/invoicePayments';
import { DEFAULT_WA_TEMPLATES, effectiveTemplates, resetTemplate, withTemplate, type WaTemplate } from '../lib/waTemplates';
import { withManifestOverride, type CargoManifestRecord } from '../lib/cargoManifestRecord';
import { canAccessModule, canEditModule, getDefaultViewForRole, setCustomRoleRegistry, isCustomRoleId, can, cleanRoleActions, cannotReason, PERMISSION_ACTION_LABELS, isCustomerLogin, type CustomRoleDef, type PermissionAction, type CanContext } from '../utils/rbac';
import { backfillInvoicesList, computeUnifiedShipmentPnL, DEFAULT_CHARGE_MASTER, usualChargesMissing, invoiceChargeMasterProblems, normalizeInvoiceRecord, validateInvoiceGstOverrides } from '../utils/invoiceUtils';
import {
  readFirmIdentityBackup,
  writeFirmIdentityBackup,
  readFirmIdentityFromIndexedDB,
  readFirmIdentityFromTenants,
  uploadBrandingAsset,
  removeBrandingAsset,
  firmImage,
  readCachedBrandingAsset,
  cachedBrandingImage,
  fetchMissingFirmImages,
} from '../services/brandingService';

/** Fix 11 I3: the box's own D&D clock for a container alert (from computeDnD / fleetRowDnD on the screen) */
export interface ContainerAlertFacts { expiryDateFormatted?: string; currentDailyRateINR?: number; expiredDays?: number; accruedChargesINR?: number; trackingLink?: string }

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  description?: string;
}

/** The fields of the Add User / Request New User form. */
export interface UserAdminForm {
  name: string;
  email: string;
  phone?: string;
  role: UserRole;
  branch?: string;
  title?: string;
  password?: string;
}

/** The result of a user-admin action. `password` is set only when a password should be revealed once. */
export interface UserAdminResult {
  ok: boolean;
  error?: string;
  /** Present when a login was created / a password was set — show it once with a copy button, then forget it. */
  password?: string;
  /** True when a real Supabase login was created/updated (false for the offline / demo roster-only path). */
  loginCreated?: boolean;
}

/**
 * Fix 14 S9: one plain-English note about something that could not be read or recorded (the change history, the staff
 * list, the firm details). `retry` is set only when trying again may actually work.
 */
export interface DataNotice {
  message: string;
  retryable: boolean;
  /** When the note was raised, so a newer one replaces an older one. */
  at: number;
}

interface AppContextType {
  firmDetails: typeof FIRM_DETAILS;
  updateFirmDetails: (updates: Partial<typeof FIRM_DETAILS>, opts?: { system?: boolean }) => void;
  currentUser: User;
  /** My Profile edits (name, phone, title, avatar). Email/role/status/company seal are refused unless `system` (sign-in / registration code only). */
  updateCurrentUser: (updates: Partial<User>, opts?: { system?: boolean }) => void;
  switchUserRole: (role: UserRole) => void;
  canSwitchRoles: boolean;
  users: User[];
  /** R28: re-read Settings > Users from the company users table. */
  refreshRoster: () => Promise<void>;
  /** Fix 11 B8: is the company data saved? ("Saved", "Saving…", "Not saved: <reason>") and the Retry action */
  workspaceSaveState: SaveState;
  retryWorkspaceSave: () => void;
  /**
   * Fix 14 S9 / X3: something the app tried to READ or record could not be done, in plain English. The data already on
   * screen is kept; this only says what is missing and whether trying again may help. Shown in the header.
   */
  dataNotice: DataNotice | null;
  dismissDataNotice: () => void;
  retryDataNotice: () => void;
  /** Fix 11 B9: save the company copy now; ok only when the server has it. */
  saveCompanyNow: () => Promise<{ ok: boolean; reason?: string }>;
  /** Fix 11 A5: finish the setup of a login whose company profile row is missing. */
  retryUserSetup: (userId: string) => Promise<UserAdminResult>;
  updateUser: (id: string, updates: Partial<User>) => void;
  /** Super Admin: create a real login (server-side) linked to this same company, then reveal the password once. */
  createUserWithLogin: (form: UserAdminForm) => Promise<UserAdminResult>;
  /** Super Admin: reset a user's password to a value they set; the password is revealed once. */
  resetUserPassword: (userId: string, newPassword: string) => Promise<UserAdminResult>;
  /** Super Admin: create the sign-in login for a user who is only a list row ("No login yet"), same company, role and branch. */
  createLoginForUser: (userId: string, password: string) => Promise<UserAdminResult>;
  /** Super Admin only (through the admin-users Edge Function): change a user's login email. */
  changeUserEmail: (userId: string, newEmail: string) => Promise<UserAdminResult>;
  /** Super Admin: change a user's role (blocked for the last active Super Admin). A custom role id ("custom_<name>") is accepted. */
  changeUserRole: (userId: string, role: UserRole | string) => Promise<UserAdminResult>;
  /** D1: this company's own roles (name + the modules each can view and edit). */
  customRoles: CustomRoleDef[];
  /** B4: this company's own D&D tariffs (the built-in list is only a read-only default). */
  ddTariffs: CompanyDdTariff[];
  /** B4: Super Admin adds or changes a tariff (same id = change). Returns an error text, or null when saved. */
  saveDdTariff: (tariff: CompanyDdTariff) => string | null;
  /** B4: Super Admin removes a company tariff. */
  removeDdTariff: (id: string) => void;
  /** D1: Super Admin adds a custom role. */
  addCustomRole: (name: string, view: string[], edit: string[], actions?: string[]) => UserAdminResult & { id?: string };
  /** D1: Super Admin renames a custom role and/or changes what it can view and edit. */
  updateCustomRole: (id: string, changes: { name?: string; view?: string[]; edit?: string[]; actions?: string[] }) => UserAdminResult;
  /** D1: Super Admin deletes a custom role. If users hold it, `moveUsersTo` says which role they move to first. */
  deleteCustomRole: (id: string, moveUsersTo?: string) => Promise<UserAdminResult>;
  /** D2: Super Admin deletes a user's login (never yourself, never the last active Super Admin). Their records keep their name. */
  deleteUser: (userId: string) => Promise<UserAdminResult>;
  /** Super Admin: change a user's branch. */
  changeUserBranch: (userId: string, branch: string) => Promise<UserAdminResult>;
  /** Super Admin: deactivate / reactivate a user (a deactivated user cannot log in). */
  setUserActive: (userId: string, active: boolean) => Promise<UserAdminResult>;
  /** Non-Super-Admin: raise a New User request that lands on this company's Approvals screen. */
  requestNewUser: (form: UserAdminForm) => UserAdminResult;
  /** Super Admin: approve a pending USER_REQUEST by setting its password, which creates the login. */
  approveUserRequest: (requestId: string, password: string) => Promise<UserAdminResult>;
  /** Super Admin: reject a pending USER_REQUEST with a reason. */
  rejectUserRequest: (requestId: string, reason: string) => void;
  /** Ports, ICDs and CFS this company added itself (Settings > Ports). They appear in every port picker. */
  customPorts: PortEntry[];
  addCustomPort: (input: NewPortInput) => { ok: boolean; error?: string };
  removeCustomPort: (id: string) => void;
  chargeMaster: ChargeMasterItem[];
  /** Fix 15b A5: false (with the reason shown) when the code is taken or the SAC is not a service SAC */
  addChargeMasterItem: (item: Omit<ChargeMasterItem, 'id'>) => boolean;
  /** Fix 14 T5: the usual charge heads (no prices) for a new company, in one click */
  addUsualCharges: () => void;
  updateChargeMasterItem: (id: string, updates: Partial<ChargeMasterItem>) => boolean;
  /** Fix 15b A6: archives the head (soft delete); restoreChargeMasterItem brings it back */
  deleteChargeMasterItem: (id: string) => void;
  restoreChargeMasterItem: (id: string) => boolean;
  /** Fix 15b A6: archived charge heads and exchange-rate rows (soft-deleted, kept in the snapshot) */
  archivedChargeMaster: ChargeMasterItem[];
  archivedExchangeRates: ExchangeRate[];
  updateExchangeRate: (id: string, rate: number) => boolean;
  archiveExchangeRate: (id: string) => boolean;
  restoreExchangeRate: (id: string) => boolean;
  /** Clears the signed-in company's own sample/business records. Needs a typed confirmation and a Super Admin. */
  wipeDemoSeedData: (confirmText?: string) => void;
  companySeal: string | null;
  /** Company-level setting: Super Admin only. Returns false (and tells the person) when refused. */
  setCompanySeal: (seal: string | null) => boolean;
  /** Fix 11 B10: upload a new company seal (saved by path for every login) / remove it. */
  uploadCompanySeal: (file: File) => Promise<boolean>;
  removeCompanySeal: () => Promise<boolean>;

  // Supabase Authentication state
  isAuthenticated: boolean;
  isSessionHydrated: boolean;
  /** Fix 14 S14: true once this company's saved data has been read (or there is none yet) */
  companyDataLoaded: boolean;
  authSession: any;
  setAuthSession: (session: any, user?: any) => void;
  isPasswordRecovery: boolean;
  setIsPasswordRecovery: (isRecovery: boolean) => void;
  logout: () => Promise<void>;

  // Automation & Interconnection Chains
  reportVesselDelay: (vesselName: string, delayDays: number, revisedEta: string, sailing?: Sailing) => void;
  automationHistory: AutomationResult[];

  // Theme
  theme: 'dark' | 'light';
  toggleTheme: () => void;

  // Global Universal Search
  universalSearch: string;
  setUniversalSearch: (query: string) => void;

  // Active View / Route
  activeView: string;
  setActiveView: (view: string | ((prev: string) => string)) => void;
  viewParam?: string;
  setViewParam: (param?: string | ((prev?: string) => string | undefined)) => void;

  // Data & Mutators
  shipments: Shipment[];
  addShipment: (shipment: Shipment, options?: { silent?: boolean }) => Promise<Shipment | null>;
  /** Fix 11 C3: every status change goes through the one rule; false = refused (the reason is shown) or the job was deleted */
  updateShipment: (id: string, updates: Partial<Shipment>, options?: { vgmOverrideReason?: string; overrideReason?: string; revertReason?: string; auto?: boolean; fromDeliveryOrder?: boolean; allBoxesReturned?: boolean; quiet?: boolean }) => boolean;
  deleteShipment: (id: string) => void;
  togglePinShipment: (id: string) => void;

  hbls: HBL[];
  addHBL: (hbl: HBL, opts?: { polCode?: string; fpodCode?: string; silent?: boolean }) => Promise<HBL | null>;
  updateHBL: (id: string, updates: Partial<HBL>, opts?: { creditOverrideReason?: string }) => boolean;
  amendHBL: (id: string, updates: Partial<HBL>, reason: string) => boolean;
  /** Fix 9 C15: a D&D invoice draft waiting to open in the Create Invoice form (not saved until the user saves it) */
  ddInvoiceDraft: DdInvoiceDraft | null;
  openDdInvoice: (draft: DdInvoiceDraft) => void;
  updateContainerDetails: (base: ManagedContainer, patch: Pick<ManagedContainer, 'ownership' | 'depotName' | 'depotPartyId' | 'condition'>) => boolean;
  closeDdInvoice: () => void;
  /** Fix 15b S1 / F2: the job whose invoice the Create Invoice form opens with (its unbilled sell charges pulled); not saved until Save */
  jobInvoiceDraft: string | null;
  openJobInvoice: (jobId: string) => void;
  closeJobInvoice: () => void;
  cancelHBL: (id: string, reason: string) => boolean;

  mbls: MBL[];
  addMBL: (mbl: MBL, directorOverrideReason?: string) => void;
  updateMBL: (id: string, updates: Partial<MBL>) => boolean;
  editMBL: (id: string, updates: Partial<MBL>, reason?: string, directorOverrideReason?: string) => boolean;
  cancelMBL: (id: string, reason: string) => boolean;

  invoices: Invoice[];
  addInvoice: (invoice: Invoice, opts?: { allocateNumber?: boolean }) => Promise<Invoice | null>;
  /** Fix 11 B6: give a numberless Draft its number from the server and issue it */
  /** Fix 10 D9: patch an existing invoice (e.g. e-invoice IRN / Ack / QR typed back from the IRP portal). */
  updateInvoice: (invoiceId: string, patch: Partial<Invoice>) => boolean;
  recordPayment: (invoiceId: string, amount: number, mode: string, ref: string, meta?: { receiptDate?: string; receiptUtr?: string; receiptBank?: string; tdsDeductedINR?: number; paymentDateIso?: string; bankAccountId?: string; note?: string; tdsConfirmed?: boolean }) => Promise<string | null>;
  reversePayment: (invoiceId: string, paymentId: string, reason: string) => boolean;
  cancelInvoice: (invoiceId: string, reason: string) => void;
  createCreditNote: (invoiceId: string, creditAmountINR: number, reason: string, creditDateIso?: string) => Promise<Invoice | null>;

  parties: Party[];
  addParty: (party: Party, opts?: { quiet?: boolean }) => boolean | void;
  updateParty: (id: string, updates: Partial<Party>) => boolean;
  mergeParties: (survivorId: string, duplicateId: string) => void;
  getLinkedShipmentsForParty: (partyOrId: Party | string) => Shipment[];
  softDeleteParty: (id: string) => { success: boolean; linkedShipments: Shipment[] };
  restoreParty: (id: string) => void;

  carrierRates: CarrierRate[];

  quotations: Quotation[];

  agentTransactions: AgentTransaction[];
  addAgentTransaction: (tx: AgentTransaction) => void;
  reconcileTransaction: (txId: string) => void;

  // Fix 10 A3: collections lifted into AppContext so they sync to a second browser
  consolidationBoxes: LclConsolidationBox[];
  setConsolidationBoxes: React.Dispatch<React.SetStateAction<LclConsolidationBox[]>>;
  waOptOuts: string[];
  setWaOptOuts: React.Dispatch<React.SetStateAction<string[]>>;
  quoteLaneTemplates: any[];
  setQuoteLaneTemplates: React.Dispatch<React.SetStateAction<any[]>>;
  // Fix 13: synced settings objects and the log of accepted document reads
  aiSettings: AiSettings;
  /** Settings > AI (Super Admin: settings.edit). */
  updateAiSettings: (updates: AiSettings) => boolean;
  aiReads: DocumentReadRecord[];
  addAiRead: (read: Omit<DocumentReadRecord, 'id' | 'by' | 'at'>) => DocumentReadRecord;
  cutoffSettings: CutoffSettings;
  updateCutoffSettings: (updates: CutoffSettings) => boolean;
  rateSheetMappings: RateSheetMappings;
  saveRateSheetMapping: (carrierKey: string, mapping: RateSheetMapping) => void;
  quoteMarginRules: QuoteMarginRules;
  updateQuoteMarginRules: (updates: QuoteMarginRules) => boolean;
  /** Fix 15b S2: optional modules this company switched off (hidden from menus, data kept) */
  moduleSwitches: ModuleSwitches;
  /** Fix 16: Company workflow switches */
  flowSettings: FlowSettings;
  setFlowSettings: React.Dispatch<React.SetStateAction<FlowSettings>>;
  /** Fix 16: customer rates */
  customerRates: CustomerRate[];
  setCustomerRates: React.Dispatch<React.SetStateAction<CustomerRate[]>>;
  /** Fix 16: tariff rows */
  tariffRates: TariffRate[];
  /** Fix 16 1.2 / 1.3: rate rows (kind 'tariff' = company price list, 'customer' = special rates of one customer) */
  saveRateRow: (kind: 'tariff' | 'customer', row: Partial<CustomerRate>) => { ok: boolean; problems: string[]; id?: string };
  archiveRateRow: (kind: 'tariff' | 'customer', id: string) => void;
  restoreRateRow: (kind: 'tariff' | 'customer', id: string) => boolean;
  importRateRows: (kind: 'tariff' | 'customer', preview: RateImportPreview<CustomerRate>) => number;
  copyLaneRates: (kind: 'tariff' | 'customer', from: { pol?: string; pod?: string; fpod?: string }, to: { pol?: string; pod?: string; fpod?: string }) => { made: number; skipped: string[] };
  archivedTariffRates: TariffRate[];
  archivedCustomerRates: CustomerRate[];
  /** Fix 16 Phase 2: rate requests (the `srrs` list). Save keeps a draft; send numbers it (RR, online) and raises a
   *  RATE_REQUEST approval; decide needs "Approve a rate request" and never your own; approve makes customer rates. */
  saveRateRequest: (r: Partial<SpecialRateRequest>) => SpecialRateRequest | null;
  sendRateRequestToHq: (id: string, draft?: Partial<SpecialRateRequest>) => Promise<boolean>;
  decideRateRequest: (id: string, action: 'approve' | 'counter' | 'reject', rates: Record<string, number | undefined>, note: string) => boolean;
  deleteRateRequest: (id: string) => boolean;
  linkJobToRateRequest: (rateRequestId: string, jobId: string) => void;
  /** Fix 16: "Rate approval needed" (Settings > Approval chains; Super Admin). OFF (default) = a saved request is approved. */
  setRateApprovalNeeded: (on: boolean) => boolean;
  /** opens the booking wizard filled from an approved request */
  openBookingFromRateRequest: (r: SpecialRateRequest) => void;
  rateRequestToBooking: SpecialRateRequest | null;
  clearRateRequestToBooking: () => void;
  setTariffRates: React.Dispatch<React.SetStateAction<TariffRate[]>>;
  setModuleOn: (moduleId: string, on: boolean) => boolean;
  /** Fix 13 C3 / F3: log one or many drafts in Communication Hub without a toast each. Returns the new message ids. */
  logDrafts: (msgs: Array<Omit<CommunicationMessage, 'id' | 'timestamp'>>) => string[];
  /** The person opened a logged draft in WhatsApp or their mail app. */
  /** `sent` = what was really opened, when the person changed the draft first. */
  markDraftOpened: (id: string, sent?: { body?: string; channel?: 'WhatsApp' | 'Email'; recipient?: string }) => void;
  customerPartyLinks: Record<string, string>;
  setCustomerPartyLinks: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  /** Fix 11 A7: a Customer login's own party id, from the server portal slice ('' for staff or not linked). */
  portalPartyId: string;
  /** Fix 13 F4: the status report facts of a Customer login's jobs, made on the server (null for staff). */
  portalDsr: Record<string, any> | null;
  /** Fix 11 A8: read the latest company data (or a Customer's slice) now. */
  refreshWorkspace: () => Promise<boolean>;
  exchangeRates: ExchangeRate[];
  addExchangeRates: (rows: ExchangeRate[]) => boolean;
  repositioningMoves: RepositioningMove[];
  openingBalances: OpeningBalanceEntry[];
  /** Fix 10 D10: import rows parsed from a spreadsheet into a collection. Returns how many were added. */
  importRecords: (type: 'parties' | 'charges' | 'ddTariffs' | 'openingBalances', rows: Record<string, any>[]) => number;
  addRepositioningMove: (move: RepositioningMove) => void;
  removeRepositioningMove: (id: string) => void;
  /** Fix 11 E9: the planned move happened: each chosen box's depot becomes the move's "to" depot (logged) */
  completeRepositioningMove: (id: string, boxes: ManagedContainer[]) => boolean;

  documents: DocumentItem[];
  addDocument: (doc: DocumentItem) => void;
  updateDocument: (id: string, updates: Partial<DocumentItem>) => boolean;
  removeDocument: (id: string) => Promise<boolean>;

  communications: CommunicationMessage[];
  sendMessage: (msg: Omit<CommunicationMessage, 'id' | 'timestamp'>) => void;

  auditLogs: AuditLogItem[];
  /** Fix 14 N5: reads every history row of one job from the database; '' or the problem in plain words. */
  loadJobHistory: (jobId: string, numbers: string[]) => Promise<string>;
  addAuditLog: (action: string, module: string, entityId: string, details: string, oldValue?: string, newValue?: string, eventId?: string) => void;
  /** Fix 9 E12: reads the full audit history (Settings > Audit Log calls it once when it opens). */
  loadFullAuditLog: () => void;

  // Toasts
  toasts: ToastMessage[];
  showToast: (type: ToastMessage['type'], title: string, description?: string) => void;
  removeToast: (id: string) => void;
  // Print & Modal state
  activePrintDoc: { type: 'HBL' | 'MBL' | 'DO' | 'INVOICE' | 'QUOTE' | 'MANIFEST' | 'STATEMENT' | 'DGD' | 'ARRIVAL_NOTICE' | 'VGM' | 'EGM' | 'IGM' | 'COVER_NOTE' | 'CREDIT_NOTE' | 'DEBIT_NOTE' | 'LR' | 'RECEIPT' | 'BOOKING_CONFIRMATION' | 'CSN'; data: any } | null;
  setActivePrintDoc: (doc: { type: 'HBL' | 'MBL' | 'DO' | 'INVOICE' | 'QUOTE' | 'MANIFEST' | 'STATEMENT' | 'DGD' | 'ARRIVAL_NOTICE' | 'VGM' | 'EGM' | 'IGM' | 'COVER_NOTE' | 'CREDIT_NOTE' | 'DEBIT_NOTE' | 'LR' | 'RECEIPT' | 'BOOKING_CONFIRMATION' | 'CSN'; data: any } | null) => void;
  quoteToBookingDraft: SalesQuotation | null;
  setQuoteToBookingDraft: (quote: SalesQuotation | null) => void;
  /** Fix 15b E1: the job to repeat in the booking wizard (opened by "Repeat this job") */
  jobToRepeat: string | null;
  setJobToRepeat: (jobId: string | null) => void;
  openBookingFromQuote: (quote: SalesQuotation) => void;

  // Delivery Orders, SRRs, Manifests
  deliveryOrders: DeliveryOrderItem[];
  /** Both return false when the release rules block the change (see src/lib/doRelease.ts). */
  addDeliveryOrder: (doItem: DeliveryOrderItem) => Promise<DeliveryOrderItem | null>;
  updateDeliveryOrder: (id: string, updates: Partial<DeliveryOrderItem>, options?: { approvedByRequest?: boolean; noWaiver?: boolean }) => boolean;
  /** Mark Released / Mark Paid / Pass All Gates: refused here for anyone but Finance or Super Admin; allowed presses are audit-logged. */
  requestDoGateOverride: (gate: string, jobRef: string) => boolean;
  srrs: SpecialRateRequest[];

  // Container Control & D&D Engine (Module 16)
  managedContainers: ManagedContainer[];
  /** C4: save an EIR (Equipment Interchange Receipt) on a container: history note, audit line, success toast only after the save. */
  recordContainerEir: (box: ManagedContainer, eir: { eirNumber: string; date: string; time?: string; direction: 'IN' | 'OUT'; condition?: string; overrideReason?: string }) => boolean;
  updateContainerStage: (
    containerId: string,
    newStage: LifecycleStage,
    notes?: string,
    opts?: { stageDate?: string; base?: ManagedContainer; patch?: Partial<ManagedContainer>; eirNote?: string }
  ) => boolean;
  addContainer: (container: Partial<ManagedContainer>) => void;
  sendContainerWhatsAppAlert: (containerId: string, templateId: string, recipientOverride?: string, dd?: ContainerAlertFacts) => boolean;
  saveCfsChargeToShipment: (shipmentId: string, chargeData: any) => void;
  containerControlInvoices: ContainerControlInvoice[];
  markContainerInvoicePaid: (invoiceId: string) => void;
  customerLedgers: CustomerLedger[];

  // V4 Modules & Engines
  egmFilings: EgmFiling[];
  setEgmFilings: React.Dispatch<React.SetStateAction<EgmFiling[]>>;

  igmRecords: IgmRecord[];
  addIgmRecord: (record: IgmRecord) => Promise<IgmRecord | null>;
  updateIgmConsignment: (igmId: string, consignmentId: string, patch: Partial<IgmConsignment>) => boolean;
  setIgmFile: (igmId: string, file: FileRef | null) => void;
  sendIgmArrivalNotices: (igmId: string, consignmentId?: string) => void;

  shippingInstructions: ShippingInstruction[];
  addShippingInstruction: (si: ShippingInstruction) => Promise<ShippingInstruction | null>;
  updateShippingInstruction: (id: string, updates: Partial<ShippingInstruction>) => boolean;
  convertSiToHblDraft: (siId: string, overrides?: {
    shipmentId?: string;
    mblNumber?: string;
    shipperName?: string;
    shipperAddress?: string;
    consigneeText?: string;
    notifyPartyText?: string;
    pol?: string;
    pod?: string;
    fpodName?: string;
    oceanVessel?: string;
    voyageNo?: string;
    cargoDescription?: string;
    hsCodes?: string[];
    usesOfProduct?: string;
    packageCountAndType?: string;
    grossWeightKg?: number;
    equipmentSummary?: string;
    containers?: Array<{
      containerNumber: string;
      sealNumber?: string;
      containerType?: string;
      grossWeightKg?: number;
      packageCount?: string;
      packageDescription?: string;
      volumeCbm?: number;
    }>;
    marksAndNumbers?: string;
    freightTerm?: 'Prepaid' | 'Collect';
    numberOfOriginals?: number;
    placeOfReceipt?: string;
    placeOfDelivery?: string;
    measurementCbm?: number;
  }) => Promise<string | null>;

  salesQuotations: SalesQuotation[];
  addSalesQuotation: (q: SalesQuotation) => void;
  updateSalesQuotation: (id: string, updates: Partial<SalesQuotation>) => boolean;

  chaJobs: ChaJob[];
  addChaJob: (job: ChaJob) => void;
  updateChaJob: (id: string, updates: Partial<ChaJob>) => boolean;
  /** Fix 11 D5: Record LEO from the job: updates (or creates) the job's CHA record, the one source of SB / LEO */
  recordJobLeo: (jobId: string, leo: { leoDate: string; shippingBillNumber: string; shippingBillDate?: string }) => boolean;

  truckingTrips: TruckingTrip[];
  /** Fix 9 (A9): the company's own branch offices (synced) */
  branchOffices: BranchOffice[];
  waTemplates: WaTemplate[];
  waRules: Record<string, boolean>;
  /** Fix 9 D9: Cargo Manifest overrides per voyage (synced) */
  cargoManifests: CargoManifestRecord[];
  saveManifestOverride: (vessel: string, voyage: string, rowKey: string, text: string | null, reason: string, oldText?: string) => boolean;
  saveWaTemplate: (t: WaTemplate) => boolean;
  resetWaTemplate: (id: string) => boolean;
  setWaRule: (id: string, on: boolean) => boolean;
  addBranchOffice: (b: Omit<BranchOffice, 'id' | 'createdAt' | 'createdBy'>) => { ok: boolean; errors: string[]; warnings: string[] };
  /** B27: edit a saved branch office (Super Admin). */
  updateBranchOffice: (id: string, updates: Partial<Omit<BranchOffice, 'id' | 'createdAt' | 'createdBy'>>) => { ok: boolean; errors: string[]; warnings: string[] };
  /** B27: deactivate / reactivate a branch without deleting it. */
  setBranchOfficeActive: (id: string, active: boolean) => void;
  addTruckingTrip: (trip: TruckingTrip) => Promise<TruckingTrip | null>;
  updateTruckingTrip: (id: string, updates: Partial<TruckingTrip>) => boolean;
  advanceTruckingTrip: (id: string, step: { status: TruckingTrip['status']; at?: string; receiverName?: string; podFile?: FileRef; reason?: string }) => boolean;
  setTripPod: (id: string, podFile: FileRef) => void;

  dgShipments: DangerousGoodsItem[];
  addDgShipment: (item: DangerousGoodsItem) => Promise<DangerousGoodsItem | null>;
  updateDgShipment: (id: string, updates: Partial<DangerousGoodsItem>) => boolean;

  approvalRequests: ApprovalRequest[];
  createApprovalRequest: (req: Omit<ApprovalRequest, 'id' | 'requestedAt' | 'status'>) => void;
  decideApprovalRequest: (id: string, status: 'Approved' | 'Rejected', decisionNotes: string) => void;
  approvalRules: ApprovalRule[];

  density: 'dense' | 'comfortable';
  toggleDensity: () => void;

  /** Fix 11 D12 */
  recordEgmFiled: (filing: { id: string; egmNumber?: string; iemNumber?: string; vesselName: string; voyageNumber: string; hblList: string[] }, overrideReason?: string) => void;
  rollShipment: (shipmentId: string, reason: string, target: { sailingId?: string; vesselName?: string; voyageNumber?: string; etd?: string; eta?: string }) => boolean;

  // Phase 2 Modules: SOLAS VGM, Vendor Payables, Configurable Document Numbering
  vgmDeclarations: VgmDeclaration[];
  addVgmDeclaration: (vgm: VgmDeclaration, opts?: { replaceExisting?: boolean }) => Promise<VgmDeclaration | null>;
  updateVgmDeclaration: (id: string, updates: Partial<VgmDeclaration>) => boolean;

  vendorBills: VendorBill[];
  addVendorBill: (bill: VendorBill) => boolean;
  updateVendorBill: (id: string, updates: Partial<VendorBill>) => boolean;
  /** Fix 11 F5: one payment (amount up to the balance, its own date, mode and UTR); returns false when refused */
  recordVendorPayment: (id: string, amountINR: number, ref: string, meta?: { dateIso?: string; mode?: string; bankAccountId?: string; note?: string }) => boolean;
  reverseVendorPayment: (id: string, paymentId: string, reason: string) => boolean;
  approveVendorBill: (id: string) => boolean;
  disputeVendorBill: (id: string, reason: string) => boolean;
  cancelVendorBill: (id: string, reason: string) => boolean;
  deleteVendorBill: (id: string) => boolean;

  numberingConfig: DocumentNumberingConfig;
  updateNumberingConfig: (updates: Partial<DocumentNumberingConfig>) => void;
  /**
   * Fix 11 B6: the next number of a series, from the company's server counter, in the series of the document's own
   * date. Call it only after every check of the save passed. { ok:false, offline:true } when the server can't be
   * reached: never numbered in the browser.
   */
  requestDocNumber: (docType: DocType, docDate?: string | null, opts?: { polCode?: string; fpodCode?: string; alsoUsed?: string[] }) => Promise<AllocateResult>;
  /** A hint only: the next number if nobody else issues first (the saved number always comes from requestDocNumber). */
  previewDocNumber: (docType: DocType, docDate?: string | null, opts?: { polCode?: string; fpodCode?: string }) => string;
  /** New company with no numbering prefix yet: asks for it once. Returns false when it is still missing (nothing should be numbered). */
  ensureNumberingPrefix: () => Promise<boolean>;
  getCompanyPrefix: () => string;
  /** Fix 11 B12: import jobs not on an IGM yet, and voyages typed on jobs that the Sailing Hub doesn't list yet */
  suggestedIgmJobs: Shipment[];
  addSuggestedIgmLine: (jobId: string) => Promise<boolean>;
  suggestedSailings: SuggestedSailing[];
  addSuggestedSailing: (key: string) => boolean;

  // Phase 3 Modules: Sailing Hub, TDR, Import Arrival Notice, Cargo Manifest
  sailings: Sailing[];
  selectedSailingId: string;
  setSelectedSailingId: (id: string) => void;
  addSailing: (s: Sailing) => boolean;
  /** false when refused (a cut-off after the ETD). Fix 13 C5: `source` says what a cut-off change came from. */
  updateSailing: (id: string, updates: Partial<Sailing>, opts?: { source?: string }) => boolean;
  /** Fix 15b F1 / F3: Undo (seconds after) of a Mark sailed / arrived: the exact old values, only jobs nobody changed since */
  undoStatusChange: (u: StatusUndo) => { restored: number; skipped: string[] };

  arrivalNotices: ArrivalNoticeRecord[];
  addArrivalNotice: (an: ArrivalNoticeRecord, opts?: { quiet?: boolean }) => void;
  updateArrivalNotice: (id: string, updates: Partial<ArrivalNoticeRecord>) => boolean;
  dispatchArrivalNotice: (id: string, channel: 'Email' | 'WhatsApp', recipient: string) => void;

  arrivalNoticeClauses: string[];
  updateArrivalNoticeClauses: (clauses: string[]) => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Fix 14 S9: the plain-English note about a failed read, and the action that may fix it.
  const [dataNotice, setDataNotice] = useState<DataNotice | null>(null);
  const dataRetryRef = useRef<null | (() => void)>(null);
  /** Raise a note. `retry` runs when the person presses Retry; leave it out when trying again cannot help. */
  const noteDataProblem = useCallback((problem: { message: string; retryable: boolean }, retry?: () => void) => {
    dataRetryRef.current = problem.retryable && retry ? retry : null;
    setDataNotice({ message: problem.message, retryable: Boolean(problem.retryable && retry), at: Date.now() });
  }, []);
  const dismissDataNotice = useCallback(() => { dataRetryRef.current = null; setDataNotice(null); }, []);
  const retryDataNotice = useCallback(() => {
    const again = dataRetryRef.current;
    dataRetryRef.current = null;
    setDataNotice(null);
    if (again) again();
  }, []);
  // New (non-demo) tenants must start completely empty: built-in sample records are only for the INMUN1 demo workspace.
  const NEW_TENANT = isNewTenantWorkspace();
  // The company this page was opened for. Records are only ever saved to / loaded from THIS company's row.
  const OWNER_AT_MOUNT = useRef(getStoredWorkspaceOwner()).current;
  // Fix 9 (B1): every upload is saved under this company's own folder in Storage
  setFileWorkspaceKeyProvider(() => OWNER_AT_MOUNT);
  const seed = <T,>(demoRecords: T[]): T[] => (NEW_TENANT ? [] : demoRecords);

  // Theme state for dashboard workspace (persisted per workstation)
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    return (localStorage.getItem('maps_theme') as 'dark' | 'light') || 'dark';
  });

  const toggleTheme = () => {
    setTheme(prev => {
      const next = prev === 'dark' ? 'light' : 'dark';
      safeWriteText('maps_theme', String(next));
      return next;
    });
  };

  // ══════════════════════════════════════════════════════════════════════════
  // CORE UTILITY STATE (Toasts & Notification Engine)
  // Declared first so all downstream functions and callbacks can safely invoke showToast
  // ══════════════════════════════════════════════════════════════════════════
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const removeToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  const showToast = useCallback((type: ToastMessage['type'], title: string, description?: string) => {
    const id = newRecordId('toast'); // Fix 11 R6: no Math.random
    // Fix 14 R1: pressing twice shows the same message once, not a pile of it
    setToasts(prev => [...prev.filter(t => !(t.type === type && t.title === title && t.description === description)), { id, type, title, description }]);
    setTimeout(() => {
      removeToast(id);
    }, 4500);
  }, [removeToast]);

  // Print Document Modal State
  const [activePrintDoc, setActivePrintDoc] = useState<{ type: 'HBL' | 'MBL' | 'DO' | 'INVOICE' | 'QUOTE' | 'MANIFEST' | 'STATEMENT' | 'DGD' | 'ARRIVAL_NOTICE' | 'VGM' | 'EGM' | 'IGM' | 'COVER_NOTE' | 'CREDIT_NOTE' | 'DEBIT_NOTE' | 'LR' | 'RECEIPT' | 'BOOKING_CONFIRMATION' | 'CSN'; data: any } | null>(null);
  const [quoteToBookingDraft, setQuoteToBookingDraft] = useState<SalesQuotation | null>(null);
  // Fix 16 2.4: an approved rate request the booking wizard opens with
  const [rateRequestToBooking, setRateRequestToBooking] = useState<SpecialRateRequest | null>(null);
  const openBookingFromRateRequest = useCallback((r: SpecialRateRequest) => { setRateRequestToBooking(r); }, []);
  const clearRateRequestToBooking = useCallback(() => setRateRequestToBooking(null), []);
  const [jobToRepeat, setJobToRepeat] = useState<string | null>(null);
  const openBookingFromQuote = useCallback((quote: SalesQuotation) => {
    setQuoteToBookingDraft(quote);
  }, []);

  // ══════════════════════════════════════════════════════════════════════════
  // USER & RBAC STATE
  // ══════════════════════════════════════════════════════════════════════════
  const [users, setUsers] = useState<User[]>(() => {
    try {
      const savedUsers = localStorage.getItem('maps_users_v1');
      if (savedUsers) return JSON.parse(savedUsers);
    } catch {}
    return NEW_TENANT ? [] : MOCK_USERS;
  });

  useEffect(() => {
    safeWriteJson('maps_users_v1', users);
  }, [users]);

  // D1: this company's own roles. Loaded from the saved company workspace (so every user of the company gets the same
  // definition); the browser copy only lets a reload open the right screens straight away.
  const [customRoles, setCustomRoles] = useState<CustomRoleDef[]>(() => {
    try {
      const raw = localStorage.getItem('maps_custom_roles_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.filter((r: any) => r && isCustomRoleId(r.id));
      }
    } catch {}
    return [];
  });
  setCustomRoleRegistry(customRoles);
  useEffect(() => {
    safeWriteJson('maps_custom_roles_v1', customRoles);
  }, [customRoles]);

  // B4: the company's own D&D tariffs. Saved with the company workspace; the browser copy only lets a reload show them straight away.
  const [ddTariffs, setDdTariffs] = useState<CompanyDdTariff[]>(() => {
    try {
      const raw = localStorage.getItem('maps_dd_tariffs_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.filter((t: any) => t && t.id && Array.isArray(t.slabs));
      }
    } catch {}
    return [];
  });
  setCompanyDdTariffs(ddTariffs);
  useEffect(() => {
    safeWriteJson('maps_dd_tariffs_v1', ddTariffs);
  }, [ddTariffs]);

  const [chargeMaster, setChargeMaster] = useState<ChargeMasterItem[]>(() => {
    try {
      const saved = localStorage.getItem('maps_charge_master_v1');
      if (saved) return JSON.parse(saved);
    } catch {}
    // Fix 11 B11: the sample charge list (with example rates) is for the demo company only; a new company starts
    // with its own empty Charge Master (no rate, SAC or GST % is assumed for it)
    return seed(DEFAULT_CHARGE_MASTER);
  });

  useEffect(() => {
    safeWriteJson('maps_charge_master_v1', chargeMaster);
  }, [chargeMaster]);

  // Ports, ICDs and CFS this company added itself (Settings > Ports). Kept per company, saved with the workspace.
  const [customPorts, setCustomPorts] = useState<PortEntry[]>(() => {
    try {
      const raw = localStorage.getItem('maps_custom_ports');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  });
  registerCompanyPorts(customPorts);
  useEffect(() => {
    safeWriteJson('maps_custom_ports', customPorts);
  }, [customPorts]);
  const [currentUser, setCurrentUser] = useState<User>(() => {
    const savedUser = localStorage.getItem('maps_current_user');
    if (savedUser) {
      try {
        const parsed = JSON.parse(savedUser);
        // Fix 12 C1: a saved login whose role is not known is a Customer (least access), never a Super Admin. A
        // company's own role (custom_*) is kept as it is.
        const normalizedRole: UserRole =
          parsed.role === 'operations' || parsed.role === 'finance' || parsed.role === 'sales' || parsed.role === 'customer' || parsed.role === 'super_admin' || isCustomRoleId(parsed.role)
            ? parsed.role
            : 'customer';
        const fallbackRoleUser = MOCK_USERS.find(u => u.role === normalizedRole) || MOCK_USERS[0];
        return {
          ...fallbackRoleUser,
          ...parsed,
          role: normalizedRole,
          name: parsed.name === 'Shipping Company Owner' ? fallbackRoleUser.name : (parsed.name || fallbackRoleUser.name),
          title: (!parsed.title || parsed.title === 'Shipping Company Owner') ? fallbackRoleUser.title : parsed.title,
          department: (!parsed.department || parsed.department === 'Executive Ownership') ? fallbackRoleUser.department : parsed.department,
          avatar: parsed.avatar === 'OW' ? fallbackRoleUser.avatar : (parsed.avatar || fallbackRoleUser.avatar),
        };
      } catch {
        // fallback
      }
    }
    const savedRole = localStorage.getItem('maps_user_role') as UserRole;
    if (savedRole) {
      const found = MOCK_USERS.find(u => u.role === savedRole);
      if (found) return found;
    }
    return MOCK_USERS[0]; // Super Admin
  });

  const currentUserRoleRef = useRef<UserRole>(currentUser.role);
  /** Fix 11 B11: logout runs the queued save through this (set once runWorkspaceSave exists) */
  const runWorkspaceSaveRef = useRef<() => Promise<void>>(async () => {});
  /** Fix 11 B11: true once the person chose to sign out (the "unsaved changes" warning is not shown again) */
  const leavingRef = useRef(false);
  useEffect(() => {
    currentUserRoleRef.current = currentUser.role;
  }, [currentUser.role]);

  // ══════════════════════════════════════════════════════════════════════════
  // SUPABASE AUTHENTICATION STATE
  // Declared before routing to guarantee zero TDZ issues across all views
  // ══════════════════════════════════════════════════════════════════════════
  const [authSession, setAuthSessionState] = useState<any>(() => {
    const saved = readStoredAuthSession();
    return isValidSessionPayload(saved, isSupabaseConfigured) ? saved : null;
  });

  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    return isValidSessionPayload(readStoredAuthSession(), isSupabaseConfigured);
  });

  const isAuthenticatedRef = useRef<boolean>(isAuthenticated);
  useEffect(() => {
    isAuthenticatedRef.current = isAuthenticated;
  }, [isAuthenticated]);

  const [isSessionHydrated, setIsSessionHydrated] = useState<boolean>(() => {
    // If running in browser and supabase client exists, wait for initial getSession/refresh resolution
    return !supabase;
  });

  // ══════════════════════════════════════════════════════════════════════════
  // AUDIT LOGGING ENGINE
  // Declared early so all business transactions can record audit trails safely
  // ══════════════════════════════════════════════════════════════════════════
  // AUDIT LOGGING ENGINE (TS5: strictly append-only live ledger, never canned Oct-2026 mock rows)
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>(() => {
    try {
      const local = localStorage.getItem('maps_audit');
      if (local) {
        const parsed: AuditLogItem[] = JSON.parse(local);
        const isDemoMode = localStorage.getItem('maps_demo_mode') === 'true';
        return isDemoMode ? parsed : parsed.filter(l => !/^aud-[1-5]$/.test(l.id));
      }
    } catch {}
    return typeof window !== 'undefined' && localStorage.getItem('maps_demo_mode') === 'true'
      ? seed(MOCK_AUDIT_LOGS)
      : [];
  });

  useEffect(() => {
    safeWriteJson('maps_audit', auditLogs);
  }, [auditLogs]);

  const formatAuditDiff = (prevObj: Record<string, any> | undefined, updates: Record<string, any>) => {
    // Round 11c fix 2 (Part 2.1): only fields that actually changed appear in the audit row (party updates no longer
    // list fields that were sent but not altered).
    const keys = Object.keys(updates).filter(k => {
      if (k === 'firmUpdatedAt') return false;
      if (updates[k] === undefined) return false;
      const before = prevObj ? prevObj[k] : undefined;
      return JSON.stringify(before) !== JSON.stringify(updates[k]);
    });
    const oldParts: string[] = [];
    const newParts: string[] = [];
    const summarize = (val: any): string => {
      if (val === undefined || val === null || val === '') return '—';
      if (typeof val === 'string') {
        if (val.startsWith('data:image')) return '[image]';
        return val.length > 48 ? `${val.slice(0, 45)}...` : val;
      }
      if (Array.isArray(val)) {
        // Bank accounts (or any list of records): show what is inside, with account numbers masked to the last 4 digits
        if (val.length > 0 && typeof val[0] === 'object') {
          const parts = val.map((it: any) => {
            if (it && it.bankName !== undefined) {
              const acct = String(it.accountNumber || '');
              return `${it.bankName || 'Bank'} ****${acct.slice(-4)}${it.isPrimary ? ' (primary)' : ''} ${it.ifsc || ''}`.trim();
            }
            return String(it?.name || it?.code || it?.id || '[record]');
          });
          const joined = parts.join('; ');
          return joined.length > 160 ? `${joined.slice(0, 157)}...` : joined;
        }
        return `[${val.length} items]`;
      }
      if (typeof val === 'object') return JSON.stringify(val).slice(0, 48);
      return String(val);
    };
    for (const k of keys) {
      const before = prevObj ? prevObj[k] : undefined;
      const after = updates[k];
      if (JSON.stringify(before) !== JSON.stringify(after)) {
        oldParts.push(`${k}: ${summarize(before)}`);
        newParts.push(`${k}: ${summarize(after)}`);
      }
    }
    return {
      keys,
      oldValue: oldParts.join(' | ') || undefined,
      newValue: newParts.join(' | ') || undefined,
    };
  };

  // Short readable snapshot of a record, stored as the "old value" when something is deleted
  const snapshotForAudit = (rec: any): string | undefined => {
    if (!rec) return undefined;
    const parts: string[] = [];
    for (const [k, v] of Object.entries(rec)) {
      if (v === null || v === undefined || v === '' || typeof v === 'object') continue;
      if (typeof v === 'string' && v.startsWith('data:')) continue;
      parts.push(`${k}: ${String(v).slice(0, 40)}`);
      if (parts.length >= 10) break;
    }
    return parts.join(' | ') || undefined;
  };

  // Round 11c: load / save of the company workspace. The functions are filled in further down, once all the lists exist.
  const loadLatestWorkspaceRef = useRef<(reason: 'load' | 'stale') => Promise<boolean>>(async () => false);
  const loadAuditLogRef = useRef<(limit?: number) => Promise<void>>(async () => {});
  // Fix 9 E12: app start reads the newest 200 audit rows; Settings > Audit Log reads the rest once when it opens
  const AUDIT_START_LIMIT = 200;
  const fullAuditLoadedRef = useRef(false);
  // Fix 9 E12: one trusted-user lookup per login (the start-up session check and the auth event share it)
  const trustedUserLookupRef = useRef<{ id: string; at: number; promise: Promise<any> } | null>(null);
  const loadRosterRef = useRef<() => Promise<void>>(async () => {});

  // Round 11c: the audit log has its own insert-only table (tenant_audit_events). Rows that could not be stored yet
  // (offline, session expired) wait in this browser's retry list and are sent again; they are never dropped.
  const auditPendingRef = useRef<AuditEventRow[]>((() => {
    try { return JSON.parse(localStorage.getItem('maps_audit_pending') || '[]'); } catch { return []; }
  })());
  const auditFlushingRef = useRef(false);
  const savePendingAudit = () => {
    safeWriteJson('maps_audit_pending', auditPendingRef.current);
  };
  const flushPendingAudit = useCallback(async () => {
    if (!isSupabaseConfigured || auditFlushingRef.current) return;
    const owner = getStoredWorkspaceOwner();
    const batch = auditPendingRef.current.filter(r => r.tenant_id === owner).slice(0, 200);
    if (batch.length === 0) return;
    auditFlushingRef.current = true;
    try {
      const { savedIds, problem } = await insertAuditEvents(batch);
      if (savedIds.length > 0) {
        auditPendingRef.current = dequeueAuditRows(auditPendingRef.current, savedIds);
        savePendingAudit();
      }
      // Fix 14 S9: the rows stay in the retry list, and the person is told the history is not being kept.
      // An offline note is left to the save pill, which already says "you're offline".
      if (problem && problem.kind !== 'offline') {
        noteDataProblem(problem, problem.retryable ? () => { void flushPendingAuditRef.current?.(); } : undefined);
      }
    } finally {
      auditFlushingRef.current = false;
    }
    // Fix 16: rows added while this send ran go at once (not only with the next action or the next sign-in)
    if (auditRowsQueuedDuring(auditPendingRef.current, batch, owner).length > 0) setTimeout(() => { void flushPendingAuditRef.current?.(); }, 0);
  }, [noteDataProblem]);
  // Retrying the audit flush from the header needs a stable handle to the latest version of it.
  const flushPendingAuditRef = useRef<null | (() => Promise<void>)>(null);
  flushPendingAuditRef.current = flushPendingAudit;

  /** The single way an audit row is recorded: shown now, and sent to the audit table (retried until stored). */
  const appendAuditItem = useCallback((item: AuditLogItem, who?: { userId?: string; userRole?: string }) => {
    setAuditLogs(prev => (prev.some(l => l.id === item.id) ? prev : [item, ...prev]));
    if (!isSupabaseConfigured) return;
    // Fix 11 A4/A8: a Customer login cannot write the company audit table; the portal function records its actions
    if (isCustomerLogin(who?.userRole ?? currentUser?.role)) return;
    const row = auditItemToRow(item, {
      tenantId: getStoredWorkspaceOwner(),
      userId: who?.userId ?? currentUser?.id,
      userRole: who?.userRole ?? currentUser?.role,
    });
    auditPendingRef.current = enqueueAuditRows(auditPendingRef.current, [row]);
    savePendingAudit();
    flushPendingAudit().catch(() => {});
  }, [currentUser?.id, currentUser?.role, flushPendingAudit]);

  const addAuditLog = useCallback((action: string, module: string, entityId: string, details: string, oldValue?: string, newValue?: string, eventId?: string) => {
    const formatted = formatSystemTimestamp();
    const item: AuditLogItem = {
      id: eventId || newAuditEventId(),
      timestamp: formatted,
      user: currentUser?.name || 'System User',
      action,
      module,
      entityId,
      details,
      oldValue,
      newValue,
    };
    appendAuditItem(item, { userId: currentUser?.id, userRole: currentUser?.role });
  }, [currentUser?.name, currentUser?.id, currentUser?.role, appendAuditItem]);

  /**
   * Fix 9 (A7): every risky action is checked here as well as on its button, so a call from anywhere is refused with a
   * toast and an audit row. Returns true when the signed-in user may do it.
   */
  const requirePermission = (action: PermissionAction, entityId = '', ctx: CanContext = {}): boolean => {
    if (can(currentUser, action, ctx)) return true;
    const why = cannotReason(currentUser, action, ctx);
    addAuditLog('Blocked Action', 'Permissions', entityId || action, `${currentUser?.name || 'User'} (${currentUser?.role || '—'}) tried "${PERMISSION_ACTION_LABELS[action]}". ${why}.`);
    showToast('error', 'Not allowed for your role', `${PERMISSION_ACTION_LABELS[action]}: ${why}.`);
    return false;
  };

  // A new tenant's team list starts with only the owner who signed up (never the demo staff)
  useEffect(() => {
    if (!NEW_TENANT || !isAuthenticated) return;
    if (!currentUser?.email || /@mapsfreight\.com$/i.test(currentUser.email)) return;
    setUsers(prev => (prev.some(u => u.email === currentUser.email) ? prev : [currentUser, ...prev]));
  }, [NEW_TENANT, isAuthenticated, currentUser?.email]);

  // ══════════════════════════════════════════════════════════════════════════
  // ROUTING & BROWSER URL SYNCHRONIZATION (HTML5 History API)
  // Dedicated routes: /login, /register, and secured /dashboard
  // ══════════════════════════════════════════════════════════════════════════
  const initialRoute = typeof window !== 'undefined' ? getViewForPath(window.location.pathname) : { view: 'login' };

  const isPublicTrackingDetailRoute = (view: string, param?: string): boolean => {
    return view === 'public_tracking' && Boolean(param && param.trim());
  };

  const isUnauthenticatedAllowedRoute = (view: string, param?: string): boolean => {
    return view === 'login' || view === 'register' || isPublicTrackingDetailRoute(view, param);
  };

  const [activeView, setActiveViewState] = useState<string>(() => {
    const hasValidSession =
      typeof window !== 'undefined' &&
      isValidSessionPayload(readStoredAuthSession(), isSupabaseConfigured);

    // Fix 14 T2: a person who is still signed in and opens the plain address goes to the app, not to an empty sign-in form
    // (the page guard then moves a login that has no dashboard, such as a customer, to its own first page)
    if (hasValidSession && opensAppWhenSignedIn(window.location.pathname, sessionStorage.getItem('maps_password_recovery') === 'true' || /type=recovery/.test(window.location.hash + window.location.search))) return 'dashboard';

    // Parameterized or explicit paths
    if (typeof window !== 'undefined' && window.location.pathname && window.location.pathname !== '/') {
      // Customer-facing /tracking/:id is strictly public (never blocked by auth guard)
      if (isUnauthenticatedAllowedRoute(initialRoute.view, initialRoute.param)) {
        return initialRoute.view;
      }

      // If unauthenticated and no async Supabase hydration is pending, lock immediately to /login
      // (When Supabase is configured, hold initialRoute.view only during brief hydration so a
      // valid sb-* / refresh_token session is not prematurely clobbered; AppContent gates UI until hydrated.)
      if (!hasValidSession && !supabase) {
        try {
          sessionStorage.setItem(INTENDED_ROUTE_STORAGE_KEY, JSON.stringify(initialRoute));
        } catch {}
        return 'login';
      }
      return initialRoute.view;
    }

    // By default, every user comes to the login page only
    return 'login';
  });

  const [viewParam, setViewParamState] = useState<string | undefined>(initialRoute.param);

  // Password Recovery Flow Control (persisted in sessionStorage to guard during session hydration)
  const [isPasswordRecovery, setIsPasswordRecoveryState] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const hash = window.location.hash || '';
      const search = window.location.search || '';
      const stored = sessionStorage.getItem('maps_password_recovery');
      return hash.includes('type=recovery') || search.includes('type=recovery') || stored === 'true';
    }
    return false;
  });

  const setIsPasswordRecovery = useCallback((val: boolean) => {
    setIsPasswordRecoveryState(val);
    if (typeof window !== 'undefined') {
      try {
        if (val) {
          sessionStorage.setItem('maps_password_recovery', 'true');
        } else {
          sessionStorage.removeItem('maps_password_recovery');
        }
      } catch {}
    }
  }, []);

  const setActiveView = useCallback((action: string | ((prev: string) => string)) => {
    setActiveViewState(prev => {
      const requestedView = typeof action === 'function' ? action(prev) : action;
      const bypassViews = ['login', 'register', 'public_tracking', 'ccontrol_public'];
      const nextView =
        isAuthenticatedRef.current &&
        !bypassViews.includes(requestedView) &&
        !canAccessModule(currentUserRoleRef.current, requestedView)
          ? getDefaultViewForRole(currentUserRoleRef.current)
          : requestedView;
      const detailViews = ['shipments', 'public_tracking', 'ccontrol_public', 'hbl', 'delivery_orders', 'mbl', 'invoicing', 'crm', 'cha_tracker', 'quotation_pipeline', 'export_manifest'];
      if (nextView !== prev && !detailViews.includes(nextView)) {
        setViewParamState(undefined);
      }
      return nextView;
    });
  }, []);

  const setViewParam = useCallback((action?: string | ((prev?: string) => string | undefined)) => {
    setViewParamState(prev => (typeof action === 'function' ? action(prev) : action));
  }, []);

  // Sync browser URL whenever activeView or viewParam changes
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!isSessionHydrated && !isPublicTrackingDetailRoute(activeView, viewParam)) return;

    // Fix 14 N6: after Back / Forward the address already names this view, so the check below stops here. (A flag did
    // this before; going Back to the page you were on left it set, and the next click did not change the address.)

    // Preserve explicit alias paths (/billing, /vessels, /tracking, /tracking/:id) when they already match activeView/param
    const currentRoute = getViewForPath(window.location.pathname);
    if (
      window.location.pathname !== '/' &&
      currentRoute.view === activeView &&
      (currentRoute.param || '') === (viewParam || '')
    ) {
      return;
    }

    const targetPath = getPathForView(activeView, viewParam);
    if (window.location.pathname !== targetPath) {
      if (window.location.pathname === '/' || window.location.pathname === '') {
        window.history.replaceState({ view: activeView, param: viewParam }, '', targetPath);
      } else {
        window.history.pushState({ view: activeView, param: viewParam }, '', targetPath);
      }
    }
  }, [activeView, viewParam, isSessionHydrated]);

  // Listen to browser Back and Forward navigation buttons
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handlePopState = () => {
      const route = getViewForPath(window.location.pathname);
      const hasSession =
        isAuthenticatedRef.current ||
        isValidSessionPayload(readStoredAuthSession(), isSupabaseConfigured);

      // If user presses back button to ANY protected/app route (except /login, /register, /tracking/:id) while signed out:
      if (!hasSession && !isUnauthenticatedAllowedRoute(route.view, route.param)) {
        try {
          sessionStorage.setItem(INTENDED_ROUTE_STORAGE_KEY, JSON.stringify(route));
        } catch {}
        setActiveViewState('login');
        setViewParamState(undefined);
        window.history.replaceState({ view: 'login' }, '', '/login');
        return;
      }

      // If user navigates to /login or /register, allow them to stay on /login or /register
      if (route.view === 'login' || route.view === 'register') {
        setActiveViewState(route.view);
        setViewParamState(undefined);
        return;
      }

      setActiveViewState(route.view);
      setViewParamState(route.param);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // ══════════════════════════════════════════════════════════════════════════
  // THEME SYNCHRONIZATION ENGINE
  // User Requirement: Permanent Dark Color Theme for Login and Register pages.
  // The Light and Dark mode options are ONLY for the dashboard when logged in.
  // ══════════════════════════════════════════════════════════════════════════
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const root = document.documentElement;

    const isAuthRoute =
      !isAuthenticated ||
      activeView === 'login' ||
      activeView === 'register' ||
      isPublicTrackingDetailRoute(activeView, viewParam);

    if (isAuthRoute) {
      // Force permanent dark theme on Login and Register pages regardless of dashboard setting
      root.classList.remove('light');
      root.classList.add('dark');
      return;
    }

    // Inside authenticated dashboard: apply user's saved light / dark mode preference
    if (theme === 'dark') {
      root.classList.add('dark');
      root.classList.remove('light');
    } else {
      root.classList.remove('dark');
      root.classList.add('light');
    }
  }, [theme, isAuthenticated, activeView]);

  const [universalSearch, setUniversalSearch] = useState<string>('');

  const updateCurrentUser = (updates: Partial<User>, opts?: { system?: boolean }) => {
    // My Profile can change a person's own name, phone, title, department and avatar. It can NEVER change the login
    // email, role or status (only a Super Admin changes an email, through the admin-users Edge Function), and the
    // company seal is a company-level setting (Super Admin only). `system` is for sign-in / registration code only.
    if (!opts?.system) {
      const { allowed, blocked } = sanitizeSelfProfileUpdate(currentUser.role, updates as Record<string, any>);
      if (blocked.length > 0) {
        addAuditLog('Blocked Profile Change', 'Users & Roles', currentUser.id, `${currentUser.name} (${currentUser.role}) tried to change ${blocked.join(', ')} from My Profile. Blocked.`);
        showToast('warning', 'Some Changes Not Saved', `${blocked.join(', ')} cannot be changed from My Profile. A Super Admin manages logins and company settings.`);
      }
      updates = allowed as Partial<User>;
    }
    setCurrentUser(prev => {
      const updated = { ...prev, ...updates };
      safeWriteJson('maps_current_user', updated);
      return updated;
    });
    showToast('success', 'Profile Updated', 'Account settings and preferences saved successfully.');
  };

  const buildUserForRole = useCallback((baseUser: User | undefined, role: UserRole): User => {
    const match = users.find(u => u.role === role) || users[0];
    return {
      ...match,
      id: baseUser?.id || match.id,
      email: baseUser?.email || match.email,
      phone: baseUser?.phone || match.phone,
      onboardingCompleted: Boolean((baseUser as any)?.onboardingCompleted ?? true),
    };
  }, [users]);

  const authenticatedRoleRef = useRef<UserRole>((() => {
    try {
      const savedAuthRole = localStorage.getItem('maps_authenticated_role') as UserRole;
      if (savedAuthRole) return savedAuthRole;
    } catch {}
    return 'super_admin';
  })());

  const isDemoWorkspace =
    typeof window !== 'undefined' &&
    localStorage.getItem('maps_demo_mode') === 'true';
  const canSwitchRoles = isDemoWorkspace && authenticatedRoleRef.current === 'super_admin';

  const switchUserRole = (role: UserRole) => {
    if (!canSwitchRoles) {
      addAuditLog('Blocked Role Switch', 'Users & Roles', currentUser.id, `Blocked production role switch attempt (${currentUser.role} -> ${role})`, currentUser.role, role);
      showToast('error', 'Role Switching Disabled', 'Workspace role is controlled by authenticated user profile in production.');
      return;
    }
    const match = users.find(u => u.role === role) || users[0];
    const prevRole = currentUser.role;
    currentUserRoleRef.current = role;
    setCurrentUser(prev => {
      const updated = buildUserForRole(prev, role);
      try {
        safeWriteText('maps_user_role', String(role));
        safeWriteJson('maps_current_user', updated);
        if (updated.onboardingCompleted) {
          safeWriteText('maps_onboarding_completed', String('true'));
        }
      } catch {}
      return updated;
    });

    const bypassViews = ['login', 'register', 'public_tracking', 'ccontrol_public'];
    if (!bypassViews.includes(activeView) && !canAccessModule(role, activeView)) {
      setActiveViewState(getDefaultViewForRole(role));
      setViewParamState(undefined);
    }

    addAuditLog('Switched Active Role', 'Users & Roles', currentUser.id, `Workspace role switched: ${prevRole} -> ${role}`, prevRole, role);
    showToast('info', `Switched Role to ${match.title}`, `Active workspace role: ${role.replace('_', ' ').toUpperCase()}`);
  };


  const updateUser = (id: string, updates: Partial<User>) => {
    const existing = users.find(u => u.id === id);
    const diff = formatAuditDiff(existing as any, updates as any);
    setUsers(prev => prev.map(u => u.id === id ? { ...u, ...updates } : u));
    addAuditLog('Updated Staff User', 'Settings', id, `Updated user fields: ${diff.keys.join(', ')}`, diff.oldValue, diff.newValue);
    showToast('info', 'User Permissions Updated', 'Role / branch permissions saved.');
  };

  const addChargeMasterItem = (item: Omit<ChargeMasterItem, 'id'>): boolean => {
    if (!requirePermission('settings.edit', item?.code || 'Charge Master')) return false; // Fix 11 G1
    // Fix 15b A5: a code already in the Charge Master (any case) or a SAC that is not a service SAC is refused
    const problems = chargeHeadProblems(item as any, chargeMaster as any[]);
    const firstProblem = problems.code || problems.name || problems.sacCode;
    if (firstProblem) { showToast('error', 'Check the charge head', firstProblem); return false; }
    const next: ChargeMasterItem = { ...item, code: String(item.code || '').trim().toUpperCase(), id: newRecordId('cm') };
    setChargeMaster(prev => [...prev, next]);
    addAuditLog('Added Charge Code', 'Charge Master', next.code, `${next.name} (SAC ${next.sacCode}, GST ${next.gstRate}%)`, undefined, snapshotForAudit(next));
    showToast('success', 'Charge Head Added', next.sacCode ? `${next.code} (${next.sacCode}) ready for Shipments & Invoicing.` : `${next.code} added. Add its SAC before invoicing.`);
    return true;
  };

  const addUsualCharges = () => {
    if (!requirePermission('settings.edit', 'Charge Master')) return;
    // Fix 16 1.1: the usual NVOCC heads (the ten of fix 14 first), never a code the company has (live or archived), no prices
    const items: ChargeMasterItem[] = usualHeadsToAdd(chargeMaster, (deletedRecordsRef.current.chargeMaster || []) as any[]).map(u => ({ ...u, id: newRecordId('cm') }));
    if (items.length === 0) { showToast('info', 'Nothing to add', 'Every usual charge head is already in your Charge Master (or archived by you).'); return; }
    setChargeMaster(prev => [...prev, ...items]);
    addAuditLog('Added Charge Code', 'Charge Master', 'Usual charges', `${currentUser.name} added ${items.length} usual charge heads, no prices: ${items.map(i => i.code).join(', ')}`);
    showToast('success', 'Usual charges added', `${items.length} charge heads added, with no prices (prices go in Commercial > Tariff). Check the SAC and GST rate of each with your CA.`);
  };

  const updateChargeMasterItem = (id: string, updates: Partial<ChargeMasterItem>): boolean => {
    const existing = chargeMaster.find(c => c.id === id);
    if (!requirePermission('settings.edit', existing?.code || id)) return false; // Fix 11 G1
    if (!existing) return false;
    // Fix 15b A6: an edit follows the same rules as the Add row
    if ('code' in updates || 'name' in updates || 'sacCode' in updates) {
      const p = chargeHeadProblems({ ...existing, ...updates } as any, chargeMaster as any[], id);
      const first = p.code || p.name || p.sacCode;
      if (first) { showToast('error', 'Check the charge head', first); return false; }
      if (updates.code !== undefined) updates = { ...updates, code: String(updates.code).trim().toUpperCase() };
    }
    const diff = formatAuditDiff(existing as any, updates as any);
    if (diff.keys.length === 0) return true;
    setChargeMaster(prev => prev.map(c => c.id === id ? { ...c, ...updates } : c));
    addAuditLog('Updated Charge Code', 'Charge Master', existing?.code || id, `Updated charge rule: ${diff.keys.join(', ')}`, diff.oldValue, diff.newValue);
    showToast('info', 'Charge Master Updated', 'Saved SAC / GST rate update.');
    return true;
  };

  /**
   * Fix 15b A6: archive = the soft delete of fix 11 B5 (the head leaves the list, is kept with deletedAt and saved).
   * An archived head is no longer offered on new invoices and quotes; old invoices keep their own lines.
   */
  const deleteChargeMasterItem = (id: string) => {
    const existing = chargeMaster.find(c => c.id === id);
    if (!requirePermission('settings.edit', existing?.code || id)) return; // Fix 11 G1
    if (!existing) return;
    setChargeMaster(prev => prev.filter(c => c.id !== id));
    addAuditLog('Archived Charge Code', 'Charge Master', existing.code || id, `${currentUser.name} archived ${existing.code} (${existing.name}). Old invoices keep their lines.`, snapshotForAudit(existing), 'archived');
    showToast('warning', 'Charge Head Archived', `${existing.code} is no longer offered on new invoices and quotes. Restore it from "Show archived".`);
  };
  /** Fix 15b A6: an archived record comes back on the list and leaves the deleted-records store (same id, same fields). */
  const takeFromArchive = (key: 'chargeMaster' | 'exchangeRates' | 'tariffRates' | 'customerRates', id: string): any | null => {
    const dead = (deletedRecordsRef.current[key] || []) as any[];
    const rec = dead.find(r => r?.id === id);
    if (!rec) return null;
    const { deletedAt: _a, deletedBy: _b, ...clean } = rec;
    const nextDead: Tombstones = { ...deletedRecordsRef.current, [key]: dead.filter(r => r?.id !== id) };
    deletedRecordsRef.current = nextDead;
    setDeletedRecords(nextDead);
    return clean;
  };
  const restoreChargeMasterItem = (id: string): boolean => {
    const rec = (deletedRecordsRef.current.chargeMaster || []).find((r: any) => r?.id === id);
    if (!requirePermission('settings.edit', rec?.code || id)) return false;
    if (!rec) return false;
    const clash = restoreChargeProblem(rec, chargeMaster as any[]);
    if (clash) { showToast('error', 'Cannot restore yet', clash); return false; }
    const clean = takeFromArchive('chargeMaster', id);
    if (!clean) return false;
    setChargeMaster(prev => [...prev, clean]);
    addAuditLog('Restored Charge Code', 'Charge Master', clean.code || id, `${currentUser.name} restored ${clean.code} (${clean.name}).`, 'archived', snapshotForAudit(clean));
    showToast('success', 'Charge Head Restored', `${clean.code} is offered on new invoices and quotes again.`);
    return true;
  };

  // ── Fix 16 1.2 / 1.3: Tariff rows and Customer rates (one set of rules in src/lib/tariff.ts) ─────────────────
  const rateStore = (kind: 'tariff' | 'customer') => (kind === 'tariff'
    ? { list: tariffRates as CustomerRate[], set: setTariffRates as unknown as React.Dispatch<React.SetStateAction<CustomerRate[]>>, key: 'tariffRates' as const, word: 'Tariff row' }
    : { list: customerRates, set: setCustomerRates, key: 'customerRates' as const, word: 'Customer rate' });
  const rateAuditText = (r: Partial<CustomerRate>) => {
    const who = r.partyId ? ` for ${parties.find(p => p.id === r.partyId)?.name || 'a customer'}` : '';
    return `${rowLabel(r as TariffRate)}${who}: ${r.currency} ${Number(r.sellRate || 0).toLocaleString('en-IN')} ${String(r.basis || '').toLowerCase()}, valid ${validityText(r)}`;
  };
  const saveRateRow = (kind: 'tariff' | 'customer', input: Partial<CustomerRate>): { ok: boolean; problems: string[]; id?: string } => {
    if (!requirePermission('tariff.edit', kind === 'tariff' ? 'Tariff' : 'Customer rates')) return { ok: false, problems: ['Your role cannot change rates.'] };
    const st = rateStore(kind);
    const clean = cleanRateRow({ ...input }) as CustomerRate;
    const problems = rateRowProblems(clean, { heads: chargeMaster, rows: st.list, customer: kind === 'customer', partyIds: new Set(parties.map(p => p.id)) });
    if (problems.length) { showToast('error', 'Check the rate', problems[0]); return { ok: false, problems }; }
    const now = new Date().toISOString();
    const existing = clean.id ? st.list.find(r => r.id === clean.id) : undefined;
    if (existing) {
      const next = { ...existing, ...clean, updatedBy: currentUser.name, updatedAt: now };
      st.set(prev => prev.map(r => (r.id === existing.id ? next : r)));
      addAuditLog(`${st.word} changed`, 'Tariff', existing.id, `${st.word} changed by ${currentUser.name}: ${rateAuditText(next)}`, snapshotForAudit(existing), snapshotForAudit(next));
      return { ok: true, problems: [], id: existing.id };
    }
    const next = { ...clean, id: newRecordId(kind === 'tariff' ? 'tr' : 'cr'), createdBy: currentUser.name, createdAt: now, ...(kind === 'customer' ? { source: clean.source || 'Typed' } : {}) } as CustomerRate;
    st.set(prev => [...prev, next]);
    addAuditLog(`${st.word} added`, 'Tariff', next.id, `${st.word} added by ${currentUser.name}: ${rateAuditText(next)}`, undefined, snapshotForAudit(next));
    return { ok: true, problems: [], id: next.id };
  };
  const archiveRateRow = (kind: 'tariff' | 'customer', id: string) => {
    const st = rateStore(kind);
    const row = st.list.find(r => r.id === id);
    if (!row || !requirePermission('tariff.edit', id)) return;
    st.set(prev => prev.filter(r => r.id !== id));
    addAuditLog(`${st.word} archived`, 'Tariff', id, `${st.word} archived by ${currentUser.name}: ${rateAuditText(row)}. Saved documents keep their lines.`, snapshotForAudit(row), 'archived');
    showToast('info', `${st.word} archived`, 'New prices no longer use it. Restore it from "Show archived".');
  };
  const restoreRateRow = (kind: 'tariff' | 'customer', id: string): boolean => {
    const st = rateStore(kind);
    const rec = (deletedRecordsRef.current[st.key] || []).find((r: any) => r?.id === id) as CustomerRate | undefined;
    if (!rec || !requirePermission('tariff.edit', id)) return false;
    const { deletedAt: _a, deletedBy: _b, ...clean } = rec as any;
    const problems = rateRowProblems(clean, { heads: chargeMaster, rows: st.list, customer: kind === 'customer' });
    if (problems.length) { showToast('error', 'Cannot restore yet', problems[0]); return false; }
    const back = takeFromArchive(st.key, id);
    if (!back) return false;
    st.set(prev => [...prev, back]);
    addAuditLog(`${st.word} restored`, 'Tariff', id, `${st.word} restored by ${currentUser.name}: ${rateAuditText(back)}`, 'archived', snapshotForAudit(back));
    return true;
  };
  /** One save for the whole sheet: the rows the preview adds and changes (the preview already refused the rest). */
  const importRateRows = (kind: 'tariff' | 'customer', preview: RateImportPreview<CustomerRate>): number => {
    if (!requirePermission('tariff.edit', 'Tariff import')) return 0;
    const st = rateStore(kind);
    const changed = new Map(preview.change.map(c => [c.id, c.after]));
    const n = preview.add.length + preview.change.length;
    if (n === 0) return 0;
    st.set(prev => [...prev.map(r => changed.get(r.id) || r), ...preview.add]);
    addAuditLog(`${st.word} import`, 'Tariff', `${kind}-import`, `${st.word} import by ${currentUser.name}: ${preview.add.length} added, ${preview.change.length} changed, ${preview.reject.length} refused`);
    showToast('success', 'Rates imported', `${preview.add.length} added, ${preview.change.length} changed${preview.reject.length ? `, ${preview.reject.length} refused (see the list)` : ''}.`);
    return n;
  };
  const copyLaneRates = (kind: 'tariff' | 'customer', from: { pol?: string; pod?: string; fpod?: string }, to: { pol?: string; pod?: string; fpod?: string }) => {
    if (!requirePermission('tariff.edit', 'Copy lane')) return { made: 0, skipped: [] as string[] };
    const st = rateStore(kind);
    const res = copyLaneRows(st.list, from, to, () => newRecordId(kind === 'tariff' ? 'tr' : 'cr'), { by: currentUser.name, at: new Date().toISOString() });
    if (res.made.length) {
      st.set(prev => [...prev, ...res.made]);
      addAuditLog(`${st.word}s copied`, 'Tariff', 'copy-lane', `${currentUser.name} copied ${res.made.length} rows from ${[from.pol, from.pod, from.fpod].filter(Boolean).join(' → ') || 'any lane'} to ${[to.pol, to.pod, to.fpod].filter(Boolean).join(' → ')}${res.skipped.length ? ` (${res.skipped.length} skipped: they would overlap)` : ''}`);
    }
    return { made: res.made.length, skipped: res.skipped.map(x => x.reason) };
  };

  const addCustomPort = (input: NewPortInput): { ok: boolean; error?: string } => {
    // Fix 11 G2: through can() (Super Admin by default; a custom role with "Change company settings" too)
    if (!can(currentUser, 'settings.edit')) {
      const why = cannotReason(currentUser, 'settings.edit');
      addAuditLog('Blocked Add Port', 'Ports', input?.name || '(blank)', `${currentUser.name} (${currentUser.role}) tried to add a port. ${why}.`);
      showToast('error', 'Not Allowed', `Adding a port, ICD or CFS: ${why}.`);
      return { ok: false, error: `Adding a port, ICD or CFS: ${why}.` };
    }
    const res = validateNewPort(input, getAllPorts(customPorts));
    if (!res.ok || !res.port) {
      showToast('error', 'Check the port', res.error || 'The port could not be added.');
      return { ok: false, error: res.error };
    }
    setCustomPorts(prev => [res.port!, ...prev]);
    addAuditLog('Added Port', 'Ports', res.port.code || res.port.name, `${currentUser.name} added ${res.port.kind} "${res.port.name}" (${res.port.country})${res.port.code ? ` with UN/LOCODE ${res.port.code}` : ' without a UN/LOCODE'}`);
    showToast('success', 'Port Added', `${res.port.name} now appears in every port picker.`);
    return { ok: true };
  };

  const removeCustomPort = (id: string) => {
    const existing = customPorts.find(p => p.id === id);
    if (!existing) return;
    if (!requirePermission('settings.edit', existing.code)) return; // Fix 11 G2
    const used = shipments.some(sh => [sh.polCode, sh.podCode, sh.fpodCode].some(c => c && c === existing.code) || [sh.polName, sh.podName].some(n => n && String(n).toLowerCase().includes(existing.name.toLowerCase())));
    if (used) {
      showToast('error', 'Port In Use', `${existing.name} is used by a job, so it cannot be removed.`);
      return;
    }
    setCustomPorts(prev => prev.filter(p => p.id !== id));
    addAuditLog('Removed Port', 'Ports', existing.code || existing.name, `${currentUser.name} removed ${existing.kind} "${existing.name}" from the company's own port list`);
    showToast('warning', 'Port Removed', `${existing.name} removed from the company's own list.`);
  };

  // Company Seal state (persisted in localStorage and linked to user/firm)
  // Fix 11 B10: the seal follows the company profile (sealPath); only an old copy in this browser is a fallback
  const [companySeal, setCompanySealState] = useState<string | null>(() => {
    let saved: Record<string, any> = {};
    try { saved = JSON.parse(localStorage.getItem('maps_firm_details') || '{}') || {}; } catch {}
    return firmImage(saved, 'seal') || null;
  });

  const companySealRef = useRef<string | null>(companySeal);
  companySealRef.current = companySeal;

  const setCompanySeal = (seal: string | null): boolean => {
    // The company HBL seal is a company-level setting: Super Admin only, also enforced here (not only on the screen).
    if (!canChangeCompanySettings(currentUser.role)) {
      addAuditLog('Blocked Company Setting Change', 'Settings', 'COMPANY_SEAL', `${currentUser.name} (${currentUser.role}) tried to change the company HBL seal. Only a Super Admin can.`);
      showToast('error', 'Super Admin Only', 'The company seal is a company-level setting. Ask a Super Admin to change it.');
      return false;
    }
    // Fix 11 B10: the seal is kept once, by its storage path (sealPath in the company profile, cached by path).
    // It is no longer copied into the login record or a second browser key.
    setCompanySealState(seal);
    if (!seal) { try { localStorage.removeItem('maps_company_seal'); } catch {} }
    return true;
  };

  /**
   * Fix 11 B10: one way to put in a new company seal from any screen (Settings, the HBL print, Account settings):
   * upload it to the company files folder and keep its path in the company profile, so every login prints it.
   */
  const uploadCompanySeal = async (file: File): Promise<boolean> => {
    if (!canChangeCompanySettings(currentUser.role)) { setCompanySeal(null); return false; } // shows the "Super Admin only" message, changes nothing
    const res = await uploadBrandingAsset(file, 'seal');
    if (!res.storedInSupabase || !res.storagePath) {
      showToast('error', 'Seal not saved', `The seal was not saved for your company: ${res.message || 'upload failed'}. Try again.`);
      return false;
    }
    setCompanySealState(res.dataUrl);
    updateFirmDetails({ sealPath: res.storagePath } as any);
    return true;
  };
  const removeCompanySeal = async (): Promise<boolean> => {
    const path = String((firmDetailsRef.current as any).sealPath || '');
    if (!setCompanySeal(null)) return false;
    await removeBrandingAsset('seal', path || undefined);
    updateFirmDetails({ sealPath: '' } as any);
    return true;
  };

  const sanitizeFirmForDocuments = (rawFirm: Partial<typeof FIRM_DETAILS>): typeof FIRM_DETAILS => {
    const cleanedRaw: Record<string, any> = {};
    for (const [k, v] of Object.entries(rawFirm || {})) {
      if (v !== undefined) cleanedRaw[k] = v;
    }
    const merged = { ...FIRM_DETAILS, ...cleanedRaw };
    const isExplicitUserSave = Boolean((rawFirm as any)?.firmUpdatedAt);
    const isLegacyPersonalName = (val?: string) => {
      if (!val || !val.trim()) return true;
      if (isExplicitUserSave) return false;
      const trimmed = val.trim();
      if (/^(aman\s*dana|utsav\s*(panchal|joshi)|seema\s*(dana|patel)|rahul\s*(mehta|sharma|verma))$/i.test(trimmed)) return true;
      if (/utsav\s*panchal/i.test(trimmed)) return true;
      return false;
    };

    // Fix 15b A4: the company email is kept and shown in lower case (an old value is lower-cased when shown and saved)
    if (typeof merged.email === 'string') merged.email = cleanEmail(merged.email);
    const hadLegacyLegal = isLegacyPersonalName(merged.legalName);
    if (hadLegacyLegal) {
      merged.legalName = FIRM_DETAILS.legalName;
    } else {
      merged.legalName = String(merged.legalName).trim().slice(0, 100);
    }

    if (isLegacyPersonalName(merged.tradeName)) {
      merged.tradeName = FIRM_DETAILS.tradeName;
    } else {
      merged.tradeName = String(merged.tradeName).trim().slice(0, 100);
    }

    if (hadLegacyLegal || !merged.registeredAddress || (!isExplicitUserSave && (/utsav/i.test(merged.registeredAddress) || /gurukul city center/i.test(merged.registeredAddress)))) {
      merged.registeredAddress = FIRM_DETAILS.registeredAddress;
    }
    if (!isExplicitUserSave) {
      if (merged.gstin === '24AARCM6698J1ZK') merged.gstin = '';
      if (merged.pan === 'AARCM6698J') merged.pan = '';
      if (merged.email && /@mapsfreight\.com$/i.test(merged.email)) merged.email = '';
      if (merged.website && /mapsfreight\.com/i.test(merged.website)) merged.website = '';
      if (Array.isArray(merged.bankAccounts)) {
        merged.bankAccounts = merged.bankAccounts.filter(
          (b: any) =>
            !['50200012345678', '025805009876'].includes(String(b?.accountNumber || '').trim()) &&
            !/^(mapsfreight@hdfcbank|mapsfreight@icici)$/i.test(String(b?.upiId || '').trim())
        );
      }
    }
    return merged;
  };

  // Company Firm Details (initialized from local storage + compact maps_firm_identity backup + branding assets)
  const [firmDetails, setFirmDetails] = useState<typeof FIRM_DETAILS>(() => {
    const localLogo = typeof window !== 'undefined' ? (localStorage.getItem('maps_firm_logo') || '') : '';
    const localLetterhead = typeof window !== 'undefined' ? (localStorage.getItem('maps_firm_letterhead') || '') : '';
    const localSignature = typeof window !== 'undefined' ? (localStorage.getItem('maps_firm_signature') || '') : '';
    const identityBackup = readFirmIdentityBackup();

    const saved = localStorage.getItem('maps_firm_details');
    let parsedSaved: Record<string, any> = {};
    if (saved) {
      try {
        parsedSaved = JSON.parse(saved) || {};
      } catch {}
    }

    const combined = {
      ...parsedSaved,
      ...(identityBackup || {}),
    };

    if (Object.keys(combined).length > 0) {
      const sanitized = sanitizeFirmForDocuments(combined);
      // Fix 11 B10: the picture for the company's saved path; an old browser copy only when the company has none
      return {
        ...sanitized,
        logoUrl: firmImage(sanitized, 'logo'),
        letterheadUrl: firmImage(sanitized, 'letterhead'),
        signatureUrl: firmImage(sanitized, 'signature'),
      };
    }

    return {
      ...FIRM_DETAILS,
      logoUrl: localLogo || FIRM_DETAILS.logoUrl,
      letterheadUrl: localLetterhead || FIRM_DETAILS.letterheadUrl,
      signatureUrl: localSignature || FIRM_DETAILS.signatureUrl,
    };
  });

  const firmDetailsRef = useRef<typeof FIRM_DETAILS>(firmDetails);
  firmDetailsRef.current = firmDetails;
  // Fix 11 E6: every D&D clock follows the company's import free-time mode (shared firm profile; default combined)
  setImportFreeTimeMode((firmDetails as any).importFreeTimeMode);

  const persistFirmSnapshot = (merged: typeof FIRM_DETAILS) => {
    // Always write compact firm identity key (~350 bytes) first so quota pressure never loses Legal/Brand name
    writeFirmIdentityBackup({
      legalName: merged.legalName,
      tradeName: merged.tradeName,
      gstin: merged.gstin,
      pan: merged.pan,
      cin: (merged as any).cin,
      iec: merged.iec,
      registeredAddress: merged.registeredAddress,
      phone: merged.phone,
      email: merged.email,
      website: merged.website,
      letterheadTagline: merged.letterheadTagline,
      firmUpdatedAt: (merged as any).firmUpdatedAt || new Date().toISOString(),
    });

    try {
      // Keep base64 data URLs in their dedicated keys (maps_firm_logo / letterhead / signature)
      // so maps_firm_details never hits localStorage 5MB quota limits.
      const storable = {
        ...merged,
        logoUrl: merged.logoUrl?.startsWith('data:') ? '' : (merged.logoUrl || ''),
        letterheadUrl: merged.letterheadUrl?.startsWith('data:') ? '' : (merged.letterheadUrl || ''),
        signatureUrl: merged.signatureUrl?.startsWith('data:') ? '' : (merged.signatureUrl || ''),
      };
      safeWriteJson('maps_firm_details', storable);
    } catch {}
  };

  const updateFirmDetails = (updates: Partial<typeof FIRM_DETAILS>, opts?: { system?: boolean } | string) => {
    // Fix 11 G1: the data layer checks the role too (banks, firm identity, images, settings): settings.edit; the Tally
    // ledger mapping alone: tally.edit. `system` is only for the sign-up step, which runs before the new owner's
    // Super Admin login is set on this screen.
    const isSystem = typeof opts === 'object' && Boolean(opts?.system);
    if (!isSystem) {
      const keys = Object.keys(updates || {});
      const action: PermissionAction = keys.length > 0 && keys.every(k => k === 'tallyLedgers') ? 'tally.edit' : 'settings.edit';
      if (!requirePermission(action, 'FIRM')) return;
    }
    const prevFirm = firmDetailsRef.current;
    const diff = formatAuditDiff(prevFirm as any, updates as any);
    const merged = sanitizeFirmForDocuments({
      ...prevFirm,
      ...updates,
      firmUpdatedAt: (updates as any).firmUpdatedAt || new Date().toISOString(),
    } as any);
    firmDetailsRef.current = merged;
    // Persist synchronously BEFORE React batches state updates or triggers async Supabase sync
    persistFirmSnapshot(merged);
    setFirmDetails(merged);
    if (diff.oldValue || diff.newValue) {
      addAuditLog('Updated Firm Settings', 'Settings', 'FIRM_PROFILE', `Updated settings: ${diff.keys.join(', ')}`, diff.oldValue, diff.newValue);
    }
  };

  const isDefaultFirmName = (val?: string): boolean => {
    const normalized = (val || '').trim().toLowerCase();
    return (
      !normalized ||
      normalized === FIRM_DETAILS.legalName.toLowerCase() ||
      normalized === FIRM_DETAILS.tradeName.toLowerCase() ||
      normalized === 'maps nvocc app' ||
      normalized === 'maps freight solutions pvt ltd' ||
      normalized === 'maps nvocc pro'
    );
  };

  // Fix 11 B9: the login that is signed in, kept only for the one-time copy of an old profile (allowLoginProfileCopy)
  const loginUserRef = useRef<any>(null);
  const loginProfileCopiedRef = useRef(false);
  const snapshotFirmAppliedRef = useRef(false);
  /** Fix 11 B9: the one-time copy of a profile kept in the login's own account, only while the company has none. */
  const copyFirmFromLoginOnce = () => {
    if (loginProfileCopiedRef.current) return;
    loginProfileCopiedRef.current = true;
    const authUser = loginUserRef.current;
    if (authUser?.user_metadata?.firm || authUser?.user_metadata?.branding) {
      applyFirmAndBrandingFromAuthUser(authUser);
      return;
    }
    // no copy in the login either: the older shared workspace may still have its names on the tenants row
    readFirmIdentityFromTenants()
      .then((tenantFirm) => {
        if (!tenantFirm) return;
        const current = firmDetailsRef.current;
        if ((current as any)?.tenantId || isNewTenantWorkspace()) return;
        const hasLocalSave = Boolean((current as any)?.firmUpdatedAt) || !isDefaultFirmName(current.legalName) || !isDefaultFirmName(current.tradeName);
        if (hasLocalSave) return;
        if (!isDefaultFirmName(tenantFirm.legalName) || !isDefaultFirmName(tenantFirm.tradeName)) {
          const merged = sanitizeFirmForDocuments({ ...current, ...tenantFirm });
          firmDetailsRef.current = merged;
          persistFirmSnapshot(merged);
          setFirmDetails(merged);
        }
      })
      .catch(() => {});
  };

  const applyFirmAndBrandingFromAuthUser = (authUser: any) => {
    if (!authUser) return;
    const rawFirm = authUser.user_metadata?.firm;
    const rawBranding = authUser.user_metadata?.branding;
    if (!rawFirm && !rawBranding) return;

    const cachedLogo = typeof window !== 'undefined' ? (localStorage.getItem('maps_firm_logo') || '') : '';
    const cachedLetterhead = typeof window !== 'undefined' ? (localStorage.getItem('maps_firm_letterhead') || '') : '';
    const cachedSignature = typeof window !== 'undefined' ? (localStorage.getItem('maps_firm_signature') || '') : '';
    const localBackup = readFirmIdentityBackup();

    const baseLocal = localBackup
      ? sanitizeFirmForDocuments({ ...firmDetailsRef.current, ...localBackup })
      : firmDetailsRef.current;

    const localIsCustom = !isDefaultFirmName(baseLocal.tradeName) || !isDefaultFirmName(baseLocal.legalName);
    const incomingIsDefault = isDefaultFirmName(rawFirm?.tradeName) && isDefaultFirmName(rawFirm?.legalName);

    const localEdited =
      Boolean(localBackup?.firmUpdatedAt) ||
      Boolean((baseLocal as any).firmUpdatedAt) ||
      localIsCustom;

    const localTime = Date.parse((localBackup?.firmUpdatedAt || (baseLocal as any).firmUpdatedAt) || '') || 0;
    const incomingTime = Date.parse(rawFirm?.firmUpdatedAt || '') || 0;
    // Never let a default 'MAPS NVOCC App' metadata payload overwrite a customized local firm identity
    const useIncomingFirm =
      Boolean(rawFirm) &&
      !(localIsCustom && incomingIsDefault) &&
      (!localEdited || incomingTime > localTime);

    const incomingFirm = useIncomingFirm ? { ...rawFirm } : {};
    // Field-level guard: never let an incoming default field overwrite a customized local legalName or tradeName
    if (!isDefaultFirmName(baseLocal.legalName) && isDefaultFirmName((incomingFirm as any).legalName)) {
      delete (incomingFirm as any).legalName;
    }
    if (!isDefaultFirmName(baseLocal.tradeName) && isDefaultFirmName((incomingFirm as any).tradeName)) {
      delete (incomingFirm as any).tradeName;
    }
    // Prevent onboarding firm payload without branding keys from wiping uploaded branding
    delete (incomingFirm as any).logoUrl;
    delete (incomingFirm as any).letterheadUrl;
    delete (incomingFirm as any).signatureUrl;
    delete (incomingFirm as any).letterheadTagline;

    const merged = sanitizeFirmForDocuments({
      ...baseLocal,
      ...incomingFirm,
      logoUrl: cachedLogo || baseLocal.logoUrl || rawBranding?.logoUrl || '',
      logoStoragePath: baseLocal.logoStoragePath || rawBranding?.logoStoragePath || '',
      letterheadUrl: cachedLetterhead || baseLocal.letterheadUrl || rawBranding?.letterheadUrl || '',
      letterheadStoragePath: baseLocal.letterheadStoragePath || rawBranding?.letterheadStoragePath || '',
      signatureUrl: cachedSignature || baseLocal.signatureUrl || rawBranding?.signatureUrl || '',
      signatureStoragePath: baseLocal.signatureStoragePath || rawBranding?.signatureStoragePath || '',
      letterheadTagline: baseLocal.letterheadTagline || rawBranding?.letterheadTagline || FIRM_DETAILS.letterheadTagline,
    });

    firmDetailsRef.current = merged;
    persistFirmSnapshot(merged);
    setFirmDetails(merged);

    if (!companySealRef.current && rawBranding?.sealUrl) {
      setCompanySealState(rawBranding.sealUrl);
    }
  };

  // Route Guard Effect: Keeps all internal routes (including /tracking list) locked behind auth,
  // while excluding /login, /register, and customer-facing /tracking/:id
  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Customer-facing /tracking/:id must remain accessible without auth or waiting on hydration
    if (isPublicTrackingDetailRoute(activeView, viewParam)) return;

    // Wait for initial session verification / refresh before redirecting deep-linked routes
    if (!isSessionHydrated) return;

    if (!isAuthenticated) {
      if (!isUnauthenticatedAllowedRoute(activeView, viewParam)) {
        try {
          sessionStorage.setItem(
            INTENDED_ROUTE_STORAGE_KEY,
            JSON.stringify({ view: activeView, param: viewParam })
          );
        } catch {}
        setActiveView('login');
      }
    } else {
      // When authenticated:
      // If user is undergoing password recovery, NEVER redirect to dashboard!
      if (isPasswordRecovery) {
        if (activeView !== 'login') {
          setActiveViewState('login');
        }
        return;
      }

      // CRITICAL SECURITY FIX: When activeView is 'login' or 'register', NEVER redirect away automatically!
      // The user must explicitly submit valid credentials on the login screen to enter the dashboard.
      if (
        activeView !== 'login' &&
        activeView !== 'register' &&
        activeView !== 'ccontrol_public' &&
        !canAccessModule(currentUser?.role, activeView)
      ) {
        setActiveViewState(getDefaultViewForRole(currentUser?.role));
        setViewParamState(undefined);
      }
    }
  }, [isAuthenticated, isSessionHydrated, activeView, viewParam, setActiveView, currentUser, firmDetails, isPasswordRecovery]);

  const setAuthSession = (session: any, authUser?: any) => {
    const valid = isValidSessionPayload(session, isSupabaseConfigured);
    setAuthSessionState(valid ? session : null);
    setIsAuthenticated(valid);
    isAuthenticatedRef.current = valid;
    if (valid && session) {
      persistAuthSession(session);
      if (authUser) {
        const formatted = formatSupabaseUser(authUser);
        authenticatedRoleRef.current = formatted.role;
        currentUserRoleRef.current = formatted.role;
        setCurrentUser(formatted);
        try {
          safeWriteText('maps_authenticated_role', String(formatted.role));
          safeWriteText('maps_user_role', String(formatted.role));
          safeWriteJson('maps_current_user', formatted);
          if ((formatted as any).onboardingCompleted) {
            safeWriteText('maps_onboarding_completed', String('true'));
          }
        } catch {}
        // Fix 11 B9: a sign-in or token refresh never touches the firm profile (the company snapshot is the source)
        loginUserRef.current = authUser;
        reconcileWorkspaceOwner(authUser, landingPathAfterSignIn(window.location.pathname, sessionStorage.getItem(INTENDED_ROUTE_STORAGE_KEY), formatted.role));
      }
    } else {
      persistAuthSession(null);
    }
  };

  const logout = async () => {
    // Fix 11 B11: first save what is not saved yet (the person is asked before anything unsaved is dropped), then this
    // company's data is removed from the browser and the page starts clean, so the next login on this browser (another
    // company, or a Customer) never sees it, on screen or in the browser store.
    if (isAuthenticatedRef.current && !isCustomerLogin(currentUserRoleRef.current)) {
      try { await Promise.race([runWorkspaceSaveRef.current(), new Promise(r => setTimeout(r, 10000))]); } catch {}
      if (saveStateRef.current.state !== 'saved'
        && !(await askYesNo({ title: 'Some changes are not saved yet', message: 'They have not reached the server. If you sign out now they are lost.', confirmLabel: 'Sign out anyway', cancelLabel: 'Stay signed in', tone: 'danger' }))) return;
    }
    leavingRef.current = true;
    setIsPasswordRecovery(false);
    try {
      await signOutUser();
    } catch (e) {
      console.warn('Sign out error:', e);
    }
    setAuthSessionState(null);
    setIsAuthenticated(false);
    isAuthenticatedRef.current = false;
    persistAuthSession(null);
    localStorage.removeItem('maps_current_user');
    localStorage.removeItem('maps_user_role');
    localStorage.removeItem('maps_onboarding_completed');
    try {
      sessionStorage.clear();
    } catch {}
    clearWorkspaceBrowserData();
    setActiveViewState('login');
    if (typeof window !== 'undefined') {
      window.history.replaceState({ view: 'login' }, '', '/login');
      // a fresh page: nothing of this company stays in memory either
      window.location.replace('/login');
      return;
    }
    showToast('info', 'Signed Out', 'You have been securely signed out of your workspace.');
  };

  // Unconditionally hydrate saved firm identity from IndexedDB (survives localStorage quota & page reloads even offline)
  useEffect(() => {
    let active = true;
    readFirmIdentityFromIndexedDB()
      .then((idbFirm) => {
        if (!active || !idbFirm) return;
        if (snapshotFirmAppliedRef.current) return; // Fix 11 B9: a browser copy never replaces the company profile
        const current = firmDetailsRef.current;
        const currentTs = Date.parse(String((current as any)?.firmUpdatedAt || '')) || 0;
        const idbTs = Date.parse(String(idbFirm.firmUpdatedAt || '')) || 0;
        const isCurrentDefault = isDefaultFirmName(current.legalName) && isDefaultFirmName(current.tradeName);
        const isIdbCustom = !isDefaultFirmName(idbFirm.legalName) || !isDefaultFirmName(idbFirm.tradeName);
        if ((isIdbCustom && isCurrentDefault) || (isIdbCustom && idbTs > currentTs)) {
          const patch: Record<string, any> = { ...idbFirm };
          if (!isDefaultFirmName(current.legalName) && isDefaultFirmName(patch.legalName)) {
            delete patch.legalName;
          }
          if (!isDefaultFirmName(current.tradeName) && isDefaultFirmName(patch.tradeName)) {
            delete patch.tradeName;
          }
          const restored = sanitizeFirmForDocuments({ ...current, ...patch });
          firmDetailsRef.current = restored;
          persistFirmSnapshot(restored);
          setFirmDetails(restored);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Sync Supabase Auth session on initialization & keep session refreshed during active use
  useEffect(() => {
    const client = supabase;
    if (!client) return;

    let isMounted = true;
    let lastKeepaliveAt = 0;

    const applyAuthenticatedSession = async (rawSession: any, justSignedIn = false) => {
      if (!isMounted || !rawSession) return;
      persistAuthSession(rawSession);
      setAuthSessionState(rawSession);
      setIsAuthenticated(true);
      isAuthenticatedRef.current = true;
      if (rawSession.user) {
        // Role and company come from the company users table / app_metadata (never user_metadata).
        const uid = String(rawSession.user.id || '');
        const cached = trustedUserLookupRef.current;
        const reuse = cached && cached.id === uid && Date.now() - cached.at < 5 * 60_000;
        if (!reuse) trustedUserLookupRef.current = { id: uid, at: Date.now(), promise: loadTrustedAuthUser(rawSession.user) };
        const trustedUser = await trustedUserLookupRef.current!.promise;
        if (!isMounted) return;
        const session = { ...rawSession, user: trustedUser };
        const formatted = formatSupabaseUser(session.user);
        const storedRole = (() => {
          try {
            return localStorage.getItem('maps_user_role') as UserRole | null;
          } catch {
            return null;
          }
        })();
        const hasValidStoredRole =
          storedRole === 'super_admin' ||
          storedRole === 'operations' ||
          storedRole === 'finance' ||
          storedRole === 'sales' ||
          storedRole === 'customer';
        // A role saved in this browser may only be the demo role switcher (demo workspace, real Super Admin).
        // Anyone can edit browser storage, so in every other case it is ignored: it can never raise a person's access.
        const canUseStoredRole = hasValidStoredRole && formatted.role === 'super_admin' && localStorage.getItem('maps_demo_mode') === 'true';
        const effectiveUser =
          canUseStoredRole && storedRole !== formatted.role
            ? buildUserForRole(formatted, storedRole as UserRole)
            : formatted;
        currentUserRoleRef.current = effectiveUser.role;
        setCurrentUser(effectiveUser);
        try {
          safeWriteJson('maps_current_user', effectiveUser);
          if ((formatted as any).onboardingCompleted) {
            safeWriteText('maps_onboarding_completed', String('true'));
          }
        } catch {}
        loginUserRef.current = session.user; // Fix 11 B9: never touches the firm profile
        // Fix 14 S14: right after a sign-in the clean-up reload opens the first page, not an empty sign-in form again
        const recovering = sessionStorage.getItem('maps_password_recovery') === 'true';
        const landing = justSignedIn && !recovering
          ? landingPathAfterSignIn(window.location.pathname, sessionStorage.getItem(INTENDED_ROUTE_STORAGE_KEY), effectiveUser.role) : undefined;
        if (reconcileWorkspaceOwner(session.user, landing)) return;
        // Fix 14 T2: the same when the saved sign-in first had to be renewed (the start of this page did not know it yet)
        if (!justSignedIn && opensAppWhenSignedIn(window.location.pathname, recovering)) setActiveViewState(v => (v === 'login' ? targetAfterSignIn(null, effectiveUser.role).view : v));
        // Round 11c fix 2 (Part 1.1): never upsert the users / tenants rows from the browser on page load.
        // Only the admin-users Edge Function creates or changes company user rows; firm identity is saved by
        // saveFirmIdentityToSupabase when the person clicks Save in Settings > Firm Identity.
      }
    };

    const clearAuthenticatedSession = () => {
      if (!isMounted) return;
      persistAuthSession(null);
      setAuthSessionState(null);
      setIsAuthenticated(false);
      isAuthenticatedRef.current = false;
    };

    // Start Supabase auto-refresh while app is mounted in foreground
    client.auth.startAutoRefresh();

    ensureFreshSupabaseSession(readStoredAuthSession())
      .then((session) => {
        if (!isMounted) return;
        if (session) {
          applyAuthenticatedSession(session);
          // Fix 11 B9: the tenants row is read only for the one-time copy (copyFirmFromLoginOnce), never on sign-in.
          // Load the latest saved company workspace (and its version) and the audit log. Nothing is written here.
          loadLatestWorkspaceRef.current('load').catch(() => {});
          loadAuditLogRef.current().catch(() => {});
          // Round 11c fix 2 (Part 1.2): Users & Roles is read from public.users for this company (not the local snapshot).
          loadRosterRef.current().catch(() => {});
        } else {
          clearAuthenticatedSession();
        }
      })
      .catch(() => {
        if (!isMounted) return;
        clearAuthenticatedSession();
      })
      .finally(() => {
        if (isMounted) {
          setIsSessionHydrated(true);
        }
      });

    const { data: { subscription } } = client.auth.onAuthStateChange((event, session) => {
      if (!isMounted) return;
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
        setActiveViewState('login');
      }
      if (session && isValidSessionPayload(session, true)) {
        applyAuthenticatedSession(session, event === 'SIGNED_IN');
      } else if (event === 'SIGNED_OUT') {
        clearAuthenticatedSession();
      }
    });

    const runKeepaliveCheck = async (force = false) => {
      if (!isMounted) return;
      const now = Date.now();
      if (!force && now - lastKeepaliveAt < 30_000) return;
      lastKeepaliveAt = now;

      const fresh = await ensureFreshSupabaseSession(readStoredAuthSession());
      if (!isMounted) return;
      if (fresh) {
        applyAuthenticatedSession(fresh);
      } else if (isAuthenticatedRef.current) {
        clearAuthenticatedSession();
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        client.auth.startAutoRefresh();
        runKeepaliveCheck(false).catch(() => {});
      } else {
        client.auth.stopAutoRefresh();
      }
    };

    const handleWindowFocus = () => {
      runKeepaliveCheck(false).catch(() => {});
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleWindowFocus);

    // Periodic 10-minute keepalive while tab is open so access tokens never lapse silently
    const keepaliveTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && isAuthenticatedRef.current) {
        runKeepaliveCheck(true).catch(() => {});
      }
    }, 10 * 60 * 1000);

    return () => {
      isMounted = false;
      subscription.unsubscribe();
      client.auth.stopAutoRefresh();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleWindowFocus);
      window.clearInterval(keepaliveTimer);
    };
  }, []);

  // Domain Datasets with local storage persistence fallback
  // Fix 11 B5: deleted records are kept (with deletedAt / deletedBy) outside the on-screen lists and saved with the
  // snapshot, so a delete reaches every browser and merges like any other change. Nothing is ever removed for good.
  const [deletedRecords, setDeletedRecords] = useState<Tombstones>(() => safeReadObject<Tombstones>('maps_deleted_records_v1', {}));
  const deletedRecordsRef = useRef<Tombstones>(deletedRecords);
  deletedRecordsRef.current = deletedRecords;
  useEffect(() => { safeWriteJson('maps_deleted_records_v1', deletedRecords); }, [deletedRecords]);
  const [shipments, setShipments] = useState<Shipment[]>(() => {
    return safeReadList('maps_shipments', seed(MOCK_SHIPMENTS));
  });

  const [hbls, setHbls] = useState<HBL[]>(() => {
    const raw = (() => {
      const local = localStorage.getItem('maps_hbls');
      if (local) {
        try {
          return JSON.parse(local);
        } catch {
          return seed(MOCK_HBLS);
        }
      }
      return [...seed(MOCK_HBLS), ...seed(PHASE3_SAILING_HBLS)];
    })();
    const mergedRaw = [...(raw || []), ...seed(PHASE3_SAILING_HBLS)];
    const seen = new Set<string>();
    return mergedRaw
      .filter((item: HBL) => {
        const key = item.id || item.hblNumber;
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((item: HBL) => {
        const cntrs = item.containers || [];
        if (cntrs.length > 0 && (!item.measurementCbm || Number(item.measurementCbm) <= 0)) {
          const normalizedContainers = cntrs.map((c: any) => {
            if (c.volumeCbm && Number(c.volumeCbm) > 0) return c;
            const upper = String(c.containerType || '').toUpperCase();
            const minCbm = upper.includes('45') ? 86 : upper.includes('40') && upper.includes('HC') ? 68 : upper.includes('40') ? 67 : 33;
            return { ...c, volumeCbm: minCbm };
          });
          const totalCbm = Number(normalizedContainers.reduce((sum: number, c: any) => sum + (Number(c.volumeCbm) || 0), 0).toFixed(1));
          return { ...item, containers: normalizedContainers, measurementCbm: totalCbm };
        }
        return item;
      });
  });

  const [mbls, setMbls] = useState<MBL[]>(() => {
    const local = localStorage.getItem('maps_mbls');
    if (local) {
      try {
        const parsed = JSON.parse(local);
        const seen = new Set<string>();
        return parsed.filter((item: MBL) => {
          const key = item.id || item.mblNumber;
          if (!key || seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      } catch {
        return seed(MOCK_MBLS);
      }
    }
    return seed(MOCK_MBLS);
  });

  const [invoices, setInvoices] = useState<Invoice[]>(() => {
    const local = localStorage.getItem('maps_invoices_v3');
    if (local) {
      try {
        const parsed = JSON.parse(local);
        const seen = new Set<string>();
        const deduped = parsed.filter((item: Invoice) => {
          if (seen.has(item.id)) return false;
          seen.add(item.id);
          return true;
        });
        return backfillInvoicesList(deduped);
      } catch {
        return backfillInvoicesList(seed(MOCK_INVOICES));
      }
    }
    return backfillInvoicesList(seed(MOCK_INVOICES));
  });

  // B5 + Fix 10 A5: ONE exchange rate for D&D and Agent Accounting — the company Exchange Rates table (Settings),
  // else the rate on the company's latest invoice, else the labelled default. Set in an effect so it can read the
  // exchange-rate table (declared below). See the effect after the exchangeRates state.

  // D4: a credit note saved the old way (whole amount as taxable, no tax heads) is put right: same taxable value and tax heads as its invoice
  useEffect(() => {
    const fixed = normalizeCreditNotes(invoices as any[]) as Invoice[];
    if (fixed === (invoices as any)) return;
    const changedNos = fixed.filter((f, i) => f !== invoices[i]).map(f => f.invoiceNumber);
    setInvoices(fixed);
    changedNos.forEach(no => addAuditLog('Credit Note Corrected', 'Invoicing', no, 'Taxable value and tax heads set to match the invoice it reverses.'));
  }, [invoices]);

  const [parties, setParties] = useState<Party[]>(() => {
    const base: Party[] = safeReadList<Party>('maps_parties', seed(MOCK_PARTIES));
    const existingIds = new Set(base.map(p => p.id));
    const additions = seed(EXTRA_PARTIES_B8).filter(ep => !existingIds.has(ep.id));
    return [...base, ...additions];
  });

  const [carrierRates, setCarrierRates] = useState<CarrierRate[]>(() => {
    return safeReadList('maps_rates', seed(MOCK_CARRIER_RATES));
  });

  const [quotations, setQuotations] = useState<Quotation[]>(() => {
    return safeReadList('maps_quotes', seed(MOCK_QUOTATIONS));
  });

  const [agentTransactions, setAgentTransactions] = useState<AgentTransaction[]>(() => {
    return safeReadList('maps_agent_tx', seed(MOCK_AGENT_TRANSACTIONS));
  });

  // Fix 10 A3: LCL consolidation boxes (moved out of ConsolidationPage so they reach a second browser)
  const [consolidationBoxes, setConsolidationBoxes] = useState<LclConsolidationBox[]>(() => {
    try {
      const saved = localStorage.getItem('maps_nvocc_lcl_boxes_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch { /* ignore */ }
    return seedLclBoxes(NEW_TENANT);
  });
  useEffect(() => {
    try { safeWriteJson('maps_nvocc_lcl_boxes_v1', consolidationBoxes); } catch { /* ignore */ }
  }, [consolidationBoxes]);

  // Fix 10 A3: WhatsApp opt-out list (moved out of the Communication Hub / preview modal so it is one list per company)
  const [waOptOuts, setWaOptOuts] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('maps_wa_optouts');
      if (saved) { const p = JSON.parse(saved); if (Array.isArray(p)) return p.map((x: any) => String(x)); }
    } catch { /* ignore */ }
    return [];
  });
  useEffect(() => {
    try { safeWriteJson('maps_wa_optouts', waOptOuts); } catch { /* ignore */ }
  }, [waOptOuts]);

  // Fix 10 A3: quote lane templates saved by the company (moved out of QuoteRateBuilder so every user shares them)
  const [quoteLaneTemplates, setQuoteLaneTemplates] = useState<any[]>(() => {
    try {
      const saved = localStorage.getItem('maps_quote_lane_templates_v1');
      if (saved) { const p = JSON.parse(saved); if (Array.isArray(p)) return p; }
    } catch { /* ignore */ }
    return [];
  });
  useEffect(() => {
    try { safeWriteJson('maps_quote_lane_templates_v1', quoteLaneTemplates); } catch { /* ignore */ }
  }, [quoteLaneTemplates]);

  // Fix 10 D1: company exchange-rate table (Settings > Exchange Rates). Typed by Finance / Super Admin; no API.
  const [exchangeRates, setExchangeRates] = useState<ExchangeRate[]>(() => {
    try {
      const saved = localStorage.getItem('maps_exchange_rates_v1');
      if (saved) { const p = JSON.parse(saved); if (Array.isArray(p)) return p; }
    } catch { /* ignore */ }
    return [];
  });
  useEffect(() => {
    try { safeWriteJson('maps_exchange_rates_v1', exchangeRates); } catch { /* ignore */ }
  }, [exchangeRates]);

  // Fix 10 D20: planned empty-container repositioning moves (synced)
  const [repositioningMoves, setRepositioningMoves] = useState<RepositioningMove[]>(() => {
    try {
      const saved = localStorage.getItem('maps_repositioning_moves_v1');
      if (saved) { const p = JSON.parse(saved); if (Array.isArray(p)) return p; }
    } catch { /* ignore */ }
    return [];
  });
  useEffect(() => {
    try { safeWriteJson('maps_repositioning_moves_v1', repositioningMoves); } catch { /* ignore */ }
  }, [repositioningMoves]);

  // Fix 10 D10: imported opening balances (carried-forward receivables), synced
  const [openingBalances, setOpeningBalances] = useState<OpeningBalanceEntry[]>(() => {
    try {
      const saved = localStorage.getItem('maps_opening_balances_v1');
      if (saved) { const p = JSON.parse(saved); if (Array.isArray(p)) return p; }
    } catch { /* ignore */ }
    return [];
  });
  useEffect(() => {
    try { safeWriteJson('maps_opening_balances_v1', openingBalances); } catch { /* ignore */ }
  }, [openingBalances]);

  // B5 + Fix 10 A5: keep the D&D / Agent Accounting fallback rate in step with the Exchange Rates table (then invoices).
  useEffect(() => {
    const companyFx = resolveCompanyUsdRate(invoices as any[], exchangeRates);
    setDdExchangeRate(companyFx.rate, companyFx.date);
  }, [invoices, exchangeRates]);

  // Fix 10 D1: add (or replace) exchange-rate rows. Finance / Super Admin only (R-k). One row per date+currency+type.
  const addExchangeRates = (rows: ExchangeRate[]): boolean => {
    if (!requirePermission('exchangeRate.edit')) return false;
    if (!rows || rows.length === 0) return false;
    setExchangeRates(prev => {
      const byKey = new Map(prev.map(r => [`${String(r.date).slice(0, 10)}|${String(r.currency).toUpperCase()}|${r.type}`, r]));
      for (const r of rows) {
        const key = `${String(r.date).slice(0, 10)}|${String(r.currency).toUpperCase()}|${r.type}`;
        byKey.set(key, { ...r, currency: String(r.currency).toUpperCase() });
      }
      return [...byKey.values()].sort((a, b) => String(b.date).localeCompare(String(a.date)));
    });
    for (const r of rows) {
      addAuditLog('Set Exchange Rate', 'Exchange Rates', `${r.currency}-${r.date}`, `${r.currency} ${r.type} rate for ${r.date} set to ₹${r.rate} by ${currentUser.name}`);
    }
    return true;
  };

  // Fix 15b A6: change one rate, archive a row (soft delete) and bring it back. Each is audited.
  const updateExchangeRate = (id: string, rate: number): boolean => {
    if (!requirePermission('exchangeRate.edit')) return false;
    const row = exchangeRates.find(r => r.id === id);
    if (!row) return false;
    if (!(Number(rate) > 0)) { showToast('error', 'Check the rate', 'The rate must be more than 0.'); return false; }
    if (Number(row.rate) === Number(rate)) return true;
    setExchangeRates(prev => prev.map(r => r.id === id ? { ...r, rate: Number(rate) } : r));
    addAuditLog('Changed Exchange Rate', 'Exchange Rates', `${row.currency}-${row.date}`, `${row.currency} ${row.type} rate for ${row.date} changed from ₹${row.rate} to ₹${Number(rate)} by ${currentUser.name}`, String(row.rate), String(Number(rate)));
    return true;
  };
  const archiveExchangeRate = (id: string): boolean => {
    if (!requirePermission('exchangeRate.edit')) return false;
    const row = exchangeRates.find(r => r.id === id);
    if (!row) return false;
    setExchangeRates(prev => prev.filter(r => r.id !== id));
    addAuditLog('Archived Exchange Rate', 'Exchange Rates', `${row.currency}-${row.date}`, `${currentUser.name} archived the ${row.currency} ${row.type} rate ₹${row.rate} of ${row.date}. Saved documents keep their own rate.`, String(row.rate), 'archived');
    return true;
  };
  const restoreExchangeRate = (id: string): boolean => {
    if (!requirePermission('exchangeRate.edit')) return false;
    const rec = (deletedRecordsRef.current.exchangeRates || []).find((r: any) => r?.id === id) as ExchangeRate | undefined;
    if (!rec) return false;
    const key = (r: ExchangeRate) => `${String(r.date).slice(0, 10)}|${String(r.currency).toUpperCase()}|${r.type}`;
    if (exchangeRates.some(r => key(r) === key(rec))) { showToast('error', 'Cannot restore yet', `There is already a ${rec.currency} ${rec.type} rate for ${rec.date}. Archive that one first.`); return false; }
    const clean = takeFromArchive('exchangeRates', id);
    if (!clean) return false;
    setExchangeRates(prev => [...prev, clean].sort((a, b) => String(b.date).localeCompare(String(a.date))));
    addAuditLog('Restored Exchange Rate', 'Exchange Rates', `${clean.currency}-${clean.date}`, `${currentUser.name} restored the ${clean.currency} ${clean.type} rate ₹${clean.rate} of ${clean.date}.`, 'archived', String(clean.rate));
    return true;
  };

  // Fix 10 D20: planned empty-container repositioning moves
  const addRepositioningMove = (move: RepositioningMove) => {
    setRepositioningMoves(prev => [move, ...prev]);
    addAuditLog('Planned repositioning move', 'Container Control', move.id, `${currentUser.name} planned ${move.boxes} × ${move.sizeType} from ${move.fromDepot} to ${move.toDepot}${move.date ? ` on ${move.date}` : ''}.`);
  };
  const completeRepositioningMove = (id: string, boxes: ManagedContainer[]): boolean => {
    if (!canEditModule(currentUser.role, 'container_control')) { showToast('error', 'Not allowed', 'Your role cannot change Container Control.'); return false; }
    const move = repositioningMoves.find(m => m.id === id);
    if (!move) return false;
    if (move.doneAt) { showToast('info', 'Already done', 'This move is already marked done.'); return false; }
    const picked = (boxes || []).filter(b => b && String(b.containerNumber || '').trim());
    if (picked.length === 0) { showToast('error', 'Pick the boxes', 'Tick the boxes that were moved.'); return false; }
    const depotParty = (parties as any[]).find(p => String(p.name || '').trim().toUpperCase() === String(move.toDepot || '').trim().toUpperCase());
    const patch = { depotName: move.toDepot, ...(depotParty ? { depotPartyId: depotParty.id } : {}) };
    setManagedContainers(prev => {
      let next = prev;
      for (const b of picked) {
        next = next.some(c => isSameBoxRecord(c, b))
          ? next.map(c => (isSameBoxRecord(c, b) ? { ...c, ...patch } : c))
          : [{ ...b, stageHistory: (b.stageHistory || []).filter(h => !h.derived), ...patch } as ManagedContainer, ...next];
      }
      return next;
    });
    const doneAt = new Date().toISOString();
    setRepositioningMoves(prev => prev.map(m => m.id === id ? { ...m, doneAt, doneBy: currentUser.name || '', containerNumbers: picked.map(b => b.containerNumber) } : m));
    addAuditLog('Repositioning move done', 'Container Control', id, `${currentUser.name} moved ${picked.map(b => b.containerNumber).join(', ')} from ${move.fromDepot} to ${move.toDepot}.`);
    showToast('success', 'Move done', `${picked.length} box${picked.length === 1 ? '' : 'es'} now at ${move.toDepot}.`);
    return true;
  };
  const removeRepositioningMove = (id: string) => {
    const move = repositioningMoves.find(m => m.id === id);
    if (!move) return;
    if (!canEditModule(currentUser.role, 'container_control')) { showToast('error', 'Not allowed', 'Your role cannot change Container Control.'); return; }
    setRepositioningMoves(prev => prev.filter(m => m.id !== id)); // kept in deletedRecords (soft delete)
    addAuditLog('Removed repositioning move', 'Container Control', id, `${currentUser.name} removed the planned move of ${move.boxes} x ${move.sizeType} from ${move.fromDepot} to ${move.toDepot}.`);
  };

  // Fix 10 D10: bulk-import already-validated rows into a collection (one audit row, safe defaults for old records).
  const importRecords = (type: 'parties' | 'charges' | 'ddTariffs' | 'openingBalances', rows: Record<string, any>[]): number => {
    if (!rows || rows.length === 0) return 0;
    if (!requirePermission('data.import', type)) return 0;
    const now = Date.now();
    if (type === 'parties') {
      const made: Party[] = rows.map((r, i) => ({
        id: `imp-party-${now}-${i}`,
        name: String(r.name || '').trim(),
        code: String(r.name || '').trim().slice(0, 4).toUpperCase() || `IMP${i}`,
        type: (['Shipper', 'Consignee', 'Overseas Agent', 'Shipping Agent', 'Carrier', 'CHA', 'Transporter', 'CFS Operator', 'Slot Operator', 'Co-Loader'].includes(String(r.type)) ? r.type : 'Shipper') as Party['type'],
        country: String(r.country || 'India').trim(),
        city: String(r.city || '').trim(),
        state: String(r.state || '').trim(),
        address: String(r.address || '').trim(),
        gstin: String(r.gstin || '').trim() || undefined,
        email: cleanEmail(r.email) || undefined,
        phone: String(r.phone || '').trim() || undefined,
      } as any));
      setParties(prev => [...made, ...prev]);
    } else if (type === 'charges') {
      const made: ChargeMasterItem[] = rows.map((r, i) => ({
        id: `imp-charge-${now}-${i}`,
        code: String(r.code || '').trim().toUpperCase(),
        name: String(r.name || '').trim(),
        category: (r.category || 'Misc') as any,
        sacCode: String(r.sacCode || '').trim(),
        gstRate: ([0, 5, 12, 18].includes(Number(r.gstRate)) ? Number(r.gstRate) : 18) as any,
        defaultCurrency: ((CURRENCIES as readonly string[]).includes(String(r.defaultCurrency).toUpperCase()) ? String(r.defaultCurrency).toUpperCase() : 'INR') as any,
        defaultRate: Number(r.defaultRate) || 0,
        exportZeroRatedUnderLut: false,
      }));
      // Fix 15b A5: the same rules as the Add row: a code already in the Charge Master, or a SAC that is not a service SAC, is skipped
      const kept: ChargeMasterItem[] = [];
      for (const m of made) { const p = chargeHeadProblems(m, [...chargeMaster, ...kept] as any[]); if (!p.code && !p.name && !p.sacCode) kept.push(m); }
      if (kept.length < made.length) showToast('warning', 'Some charges were skipped', `${made.length - kept.length} row(s) had a code already in the Charge Master or a SAC that is not 6 digits starting with 99.`);
      setChargeMaster(prev => [...prev, ...kept]);
      if (kept.length) {
        addAuditLog('Imported records', 'Settings', type, `${currentUser.name} imported ${kept.length} charge head(s) from a spreadsheet: ${kept.map(k => k.code).join(', ')}`);
        showToast('success', 'Import complete', `${kept.length} charges row(s) added.`);
      }
      return kept.length;
    } else if (type === 'ddTariffs') {
      const made: CompanyDdTariff[] = rows.map((r, i) => ({
        id: `imp-dd-${now}-${i}`,
        line: String(r.line || '').trim(),
        port: String(r.port || '').trim(),
        size: (String(r.size).replace(/[^0-9]/g, '') === '40' ? '40' : '20') as '20' | '40',
        direction: (String(r.direction).toLowerCase().startsWith('imp') ? 'Import' : 'Export') as CompanyDdDirection,
        freeDays: Number(r.freeDays) || 0,
        currency: (String(r.currency).toUpperCase() === 'USD' ? 'USD' : 'INR') as 'INR' | 'USD',
        slabs: [{ fromDay: (Number(r.freeDays) || 0) + 1, toDay: null, ratePerDay: Number(r.ratePerDay) || 0 }],
      }));
      setDdTariffs(prev => [...prev, ...made]);
    } else if (type === 'openingBalances') {
      const made: OpeningBalanceEntry[] = rows.map((r, i) => ({
        id: `imp-ob-${now}-${i}`,
        partyName: String(r.partyName || '').trim(),
        invoiceNo: String(r.invoiceNo || '').trim(),
        date: String(r.date || '').trim(),
        amount: Number(r.amount) || 0,
        dueDate: String(r.dueDate || '').trim() || undefined,
        importedAt: getSystemDateISO(),
      }));
      setOpeningBalances(prev => [...made, ...prev]);
    }
    addAuditLog('Imported records', 'Settings', type, `${currentUser.name} imported ${rows.length} ${type} row(s) from a spreadsheet.`);
    showToast('success', 'Import complete', `${rows.length} ${type} row(s) added.`);
    return rows.length;
  };

  // Fix 10 A12: which party each Customer login (by lowercased email) may see on the portal. Synced company data.
  const [customerPartyLinks, setCustomerPartyLinks] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem('maps_customer_party_links_v1');
      if (saved) { const p = JSON.parse(saved); if (p && typeof p === 'object') return p; }
    } catch { /* ignore */ }
    return {};
  });
  useEffect(() => {
    try { safeWriteJson('maps_customer_party_links_v1', customerPartyLinks); } catch { /* ignore */ }
  }, [customerPartyLinks]);

  // ── Fix 13: synced settings objects and the log of accepted document reads ──
  const [aiSettings, setAiSettings] = useState<AiSettings>(() => safeReadObject('maps_ai_settings_v1', {}));
  useEffect(() => { safeWriteJson('maps_ai_settings_v1', aiSettings); }, [aiSettings]);
  const [aiReads, setAiReads] = useState<DocumentReadRecord[]>(() => safeReadList('maps_ai_reads_v1', []));
  useEffect(() => { safeWriteJson('maps_ai_reads_v1', aiReads); }, [aiReads]);
  const [cutoffSettings, setCutoffSettings] = useState<CutoffSettings>(() => safeReadObject('maps_cutoff_settings_v1', {}));
  useEffect(() => { safeWriteJson('maps_cutoff_settings_v1', cutoffSettings); }, [cutoffSettings]);
  const [rateSheetMappings, setRateSheetMappings] = useState<RateSheetMappings>(() => safeReadObject('maps_rate_sheet_mappings_v1', {}));
  useEffect(() => { safeWriteJson('maps_rate_sheet_mappings_v1', rateSheetMappings); }, [rateSheetMappings]);
  const [quoteMarginRules, setQuoteMarginRules] = useState<QuoteMarginRules>(() => safeReadObject('maps_quote_margin_rules_v1', {}));
  useEffect(() => { safeWriteJson('maps_quote_margin_rules_v1', quoteMarginRules); }, [quoteMarginRules]);
  // Fix 15b S2: "Modules you use" (one company setting, synced like the others)
  const [moduleSwitches, setModuleSwitches] = useState<ModuleSwitches>(() => safeReadObject('maps_module_switches_v1', {}));
  useEffect(() => { safeWriteJson('maps_module_switches_v1', moduleSwitches); }, [moduleSwitches]);
  // Fix 16: Company workflow switches (synced)
  const [flowSettings, setFlowSettings] = useState<FlowSettings>(() => safeReadObject('maps_flow_settings_v1', {}) as FlowSettings);
  useEffect(() => { safeWriteJson('maps_flow_settings_v1', flowSettings); }, [flowSettings]);
  // Fix 16: customer rates (synced)
  const [customerRates, setCustomerRates] = useState<CustomerRate[]>(() => safeReadList('maps_customer_rates_v1', []) as CustomerRate[]);
  useEffect(() => { safeWriteJson('maps_customer_rates_v1', customerRates); }, [customerRates]);
  // Fix 16: tariff rows (synced)
  const [tariffRates, setTariffRates] = useState<TariffRate[]>(() => safeReadList('maps_tariff_rates_v1', []) as TariffRate[]);
  useEffect(() => { safeWriteJson('maps_tariff_rates_v1', tariffRates); }, [tariffRates]);

  const updateAiSettings = (updates: AiSettings): boolean => {
    if (!requirePermission('settings.edit', 'AI settings')) return false;
    const before = cleanAiSettings(aiSettings);
    const next = { ...aiSettings, ...updates };
    const after = cleanAiSettings(next);
    setAiSettings(next);
    if (before.enabled !== after.enabled) {
      addAuditLog(after.enabled ? 'Switched AI on' : 'Switched AI off', 'Settings', 'AI', `${currentUser.name} switched AI reading and typed questions ${after.enabled ? 'on' : 'off'}`, before.enabled ? 'on' : 'off', after.enabled ? 'on' : 'off');
    }
    if (before.monthlyDocLimit !== after.monthlyDocLimit || before.monthlyAskLimit !== after.monthlyAskLimit) {
      addAuditLog('Changed AI monthly limits', 'Settings', 'AI', `${currentUser.name} set the monthly limits to ${after.monthlyDocLimit} documents and ${after.monthlyAskLimit} questions`, `${before.monthlyDocLimit} / ${before.monthlyAskLimit}`, `${after.monthlyDocLimit} / ${after.monthlyAskLimit}`);
    }
    return true;
  };
  const addAiRead = (read: Omit<DocumentReadRecord, 'id' | 'by' | 'at'>): DocumentReadRecord => {
    const rec: DocumentReadRecord = { ...read, id: newRecordId('read'), by: currentUser?.name || 'User', at: new Date().toISOString() };
    setAiReads(prev => [rec, ...prev]);
    addAuditLog('Filled fields from a document', 'Documents', rec.shipmentId || rec.siId || rec.mblId || rec.billId || rec.source, `${rec.by} accepted ${rec.acceptedCount} field(s) read from ${rec.source}`);
    return rec;
  };
  const updateCutoffSettings = (updates: CutoffSettings): boolean => {
    if (!requirePermission('settings.edit', 'cut-off settings')) return false;
    setCutoffSettings(prev => ({ ...prev, ...updates }));
    addAuditLog('Changed cut-off settings', 'Settings', 'Cut-offs', `${currentUser.name} updated the late SI fees`, JSON.stringify(cutoffSettings), JSON.stringify({ ...cutoffSettings, ...updates }));
    return true;
  };
  const saveRateSheetMapping = (carrierKey: string, mapping: RateSheetMapping) => {
    setRateSheetMappings(prev => ({ ...prev, [carrierKey]: mapping }));
    if (JSON.stringify(rateSheetMappings[carrierKey]) !== JSON.stringify(mapping)) addAuditLog('Saved rate sheet columns', 'Rate desk', carrierKey, `${currentUser.name} saved which column is which for ${carrierKey} rate sheets.`);
  };
  const updateQuoteMarginRules = (updates: QuoteMarginRules): boolean => {
    if (!requirePermission('settings.edit', 'quote margins')) return false;
    setQuoteMarginRules(prev => ({ ...prev, ...updates }));
    addAuditLog('Changed quote margins', 'Settings', 'Quotes', `${currentUser.name} updated ${Object.keys(updates).length} margin rule(s)`, JSON.stringify(quoteMarginRules), JSON.stringify({ ...quoteMarginRules, ...updates }));
    return true;
  };
  const setModuleOn = (moduleId: string, on: boolean): boolean => {
    if (!requirePermission('settings.edit', 'the modules you use')) return false;
    const next = withModule(moduleSwitches, moduleId, on);
    if (JSON.stringify(next) === JSON.stringify(withModule(moduleSwitches, '', true))) return true;
    setModuleSwitches(next);
    addAuditLog(on ? 'Module switched on' : 'Module switched off', 'Settings', moduleId, moduleSwitchText(moduleId, on), JSON.stringify(moduleSwitches), JSON.stringify(next));
    return true;
  };
  const logDrafts = (msgs: Array<Omit<CommunicationMessage, 'id' | 'timestamp'>>): string[] => {
    const timestamp = formatSystemTimestamp();
    const made = msgs.map(m => ({ createdBy: currentUser.name, ...m, status: m.status === 'Opened' ? 'Opened' : 'Draft', id: newRecordId('msg'), timestamp }) as CommunicationMessage);
    if (made.length) setCommunications(prev => [...made, ...prev]);
    return made.map(m => m.id);
  };
  const markDraftOpened = (id: string, sent: { body?: string; channel?: 'WhatsApp' | 'Email'; recipient?: string } = {}) => setCommunications(prev => prev.map(m => (m.id === id && m.status === 'Draft' ? { ...m, ...sent, status: 'Opened' } : m)));

  const [documents, setDocuments] = useState<DocumentItem[]>(() => {
    return safeReadList('maps_docs', seed(MOCK_DOCUMENTS));
  });

  const [communications, setCommunications] = useState<CommunicationMessage[]>(() => {
    return safeReadList('maps_comms', seed(MOCK_COMMUNICATIONS));
  });

  // Container Control State (Module 16) — always re-evaluate live via single canonical computeDnD
  const [managedContainers, setManagedContainers] = useState<ManagedContainer[]>(() => {
    try {
      const local = localStorage.getItem('maps_managed_containers_v2');
      if (local) {
        const parsed: ManagedContainer[] = JSON.parse(local);
        // Fix 9 E4: a saved container is never swapped for a sample record (the old Sep / Oct free-time swap is gone)
        return parsed.map(c => {
          const dd = computeDnD(c.shipmentId, { shipments, managedContainers: [c], containerNumber: c.containerNumber });
          return {
            ...c,
            freeTimeDays: dd.freeDays,
            freeTimeEnd: dd.expiryDateISO,
            demurragePerDayINR: dd.currentDailyRateINR,
            freeTimeHoursRemaining: dd.hoursRemaining,
            riskLevel: dd.riskLevel,
            totalDemurrageAccruedINR: dd.accruedChargesINR,
          };
        });
      }
    } catch {}
    return seed(MOCK_MANAGED_CONTAINERS);
  });

  const [containerControlInvoices, setContainerControlInvoices] = useState<ContainerControlInvoice[]>(() => {
    return safeReadList('maps_cc_invoices', seed(MOCK_CONTAINER_CONTROL_INVOICES));
  });


  useEffect(() => {
    safeWriteJson('maps_managed_containers_v2', managedContainers);
  }, [managedContainers]);

  useEffect(() => {
    safeWriteJson('maps_cc_invoices', containerControlInvoices);
  }, [containerControlInvoices]);

  // Delivery Orders, SRRs, Export Manifests State
  const [deliveryOrders, setDeliveryOrders] = useState<DeliveryOrderItem[]>(() => {
    const local = localStorage.getItem('maps_delivery_orders');
    if (!local) return seed(MOCK_DELIVERY_ORDERS);
    try {
      const parsed: DeliveryOrderItem[] = JSON.parse(local);
      const now = getSystemDate();
      const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      return parsed.map(item => {
        if (item.status === 'Issued' && item.id?.startsWith('do-')) {
          const mockSeed = MOCK_DELIVERY_ORDERS.find(m => m.id === item.id);
          const parsedValid = new Date(item.validTillDate).getTime();
          if (mockSeed && (!Number.isFinite(parsedValid) || parsedValid < todayStart)) {
            return { ...item, validTillDate: mockSeed.validTillDate };
          }
        }
        return item;
      });
    } catch {
      return seed(MOCK_DELIVERY_ORDERS);
    }
  });

  const [srrs, setSrrs] = useState<SpecialRateRequest[]>(() => {
    return safeReadList('maps_srrs', seed(MOCK_SRRS));
  });


  useEffect(() => {
    safeWriteJson('maps_delivery_orders', deliveryOrders);
  }, [deliveryOrders]);

  useEffect(() => {
    safeWriteJson('maps_srrs', srrs);
  }, [srrs]);


  // DO release rules live here (the data layer), so no screen can skip them by hiding or showing a button.
  const noWaiverRelease = useRef(false);
  // A release without proof of HBL surrender / payment is a waiver: Finance or Super Admin only, always audit-logged.
  const guardDoRelease = (
    doItem: DeliveryOrderItem,
    previous: DeliveryOrderItem | undefined,
    approvedByRequest?: boolean
  ): boolean => {
    // Fix 11 E4: arrival (the one real-arrival rule), the bill-to's credit and one DO per House BL are checked too
    const job = shipments.find(sh => sh.id === doItem.shipmentId);
    const realArrival = job ? jobArrivalDate(job as any, { managedContainers: managedContainers as any[], sailings: sailings as any[] }) : null;
    const etaDay = job ? parseManifestDate(job.eta) : null;
    const arrival = job ? arrivalCheck(realArrival ? toIsoDay(realArrival) : '', etaDay ? toIsoDay(etaDay) : '', getSystemDateISO()) : undefined;
    const billTo = job ? parties.find(p => p.id === defaultBillToPartyIds(job as any).billToId) : undefined;
    // Fix 11 D13: the one credit-hold rule (also used for HBL issue / release)
    const creditProblem = jobCreditProblem(job as any, billTo as any, invoices, formatINRFull, openingBalances);
    const check = evaluateDoRelease({
      role: currentUser.role,
      doItem,
      previous,
      hbls,
      invoices,
      approvedByRequest,
      arrival,
      creditProblem: creditProblem || undefined,
      allDos: deliveryOrders as any[],
    });
    if (check.isRelease && !check.allowed && check.waivedGates.length === 0) {
      addAuditLog('DO_RELEASE_BLOCKED', 'Delivery Order', doItem.doNumber, `${currentUser.name}: ${check.reason}`);
      showToast('error', 'DO Release Blocked', check.reason || 'This DO cannot be released.');
      return false;
    }
    if (!check.isRelease || check.waivedGates.length === 0) return true;
    // Fix 15b F3: a bulk release never uses a waiver: a DO that would need one is left as it is
    if (noWaiverRelease.current) return false;
    if (!check.allowed) {
      addAuditLog(
        'DO_RELEASE_BLOCKED',
        'Delivery Order',
        doItem.doNumber,
        `${currentUser.name} (${currentUser.role}) tried to release DO ${doItem.doNumber} without proof of: ${check.waivedGates.join(', ')}. Blocked: only Finance or Super Admin can waive.`
      );
      showToast('error', 'DO Release Blocked', check.reason || 'Only Finance or a Super Admin can waive the DO release gates.');
      return false;
    }
    addAuditLog(
      'DO_RELEASE_WAIVER',
      'Delivery Order',
      doItem.doNumber,
      `DO ${doItem.doNumber} released by ${currentUser.name} (${currentUser.role}) without proof of: ${check.waivedGates.join(', ')}.`
    );
    return true;
  };

  const requestDoGateOverride = (gate: string, jobRef: string): boolean => {
    const check = evaluateDoGateOverride(currentUser.role);
    if (!check.allowed) {
      addAuditLog(
        'DO_GATE_OVERRIDE_BLOCKED',
        'Delivery Order',
        jobRef,
        `${currentUser.name} (${currentUser.role}) tried to override ${gate}. Blocked: only Finance or Super Admin can.`
      );
      showToast('error', 'Finance or Super Admin Only', check.reason || 'You cannot override a DO gate.');
      return false;
    }
    addAuditLog(
      'DO_RELEASE_WAIVER',
      'DELIVERY_ORDERS',
      jobRef,
      `${gate} waived by ${currentUser.name} (${currentUser.role}) without a matching record. DO Release Waiver is for Finance or Super Admin only.`
    );
    return true;
  };

  /** Fix 11 B6: the DO number comes from the server after every release check passed; the id is a UUID. */
  const addDeliveryOrder = async (input: DeliveryOrderItem): Promise<DeliveryOrderItem | null> => {
    let doItem = input;
    if (!requirePermission('do.release', doItem.doNumber)) return null;
    if (!guardDoRelease(doItem, undefined)) return null;
    const lateBox = (doItem.containers || []).map(c => doValidTillProblem(c, getSystemDateISO())).find(Boolean);
    if (lateBox) { showToast('error', 'DO not issued', `Enter ${lateBox}.`); return null; }
    const typed = String(doItem.doNumber || '').trim();
    if (typed && usedNumbersOf('DO').some(n => n.toUpperCase() === typed.toUpperCase())) {
      showToast('error', 'DO number already used', `${typed} is already used. Leave the number empty and the server gives the next one.`);
      return null;
    }
    if (!typed) {
      const n = await requestDocNumber('DO', getSystemDateISO());
      if (!n.ok) { showToast('error', 'DO not issued', n.offline ? "Couldn't get a DO number from the server. Nothing was issued; try again when you're online." : n.error); return null; }
      doItem = { ...doItem, doNumber: n.number };
    }
    if (!doItem.id || /^do-\d+$/.test(doItem.id)) doItem = { ...doItem, id: newRecordId('do') };
    setDeliveryOrders(prev => [doItem, ...prev]);
    // C5: issuing a DO marks the job's DO status (number, status, date) so the job and the registers agree
    if (doItem.shipmentId) {
      // Fix 11 C2 / C3: issuing the DO moves an import job to "DO issued" through the one status rule (forward only)
      setShipments(prev => prev.map(sh => {
        if (sh.id !== doItem.shipmentId) return sh;
        const statusPatch = autoStatusPatch(sh, { status: 'destination_cfs', statusLabel: 'DO issued' }, { fromDeliveryOrder: true });
        return { ...sh, doNumber: doItem.doNumber, doStatus: 'Issued', doIssuedAt: new Date().toISOString(), ...statusPatch } as typeof sh;
      }));
    }
    addAuditLog('Created DO', 'Delivery Order', doItem.doNumber, `Issued Delivery Order for ${doItem.consigneeName}`);
    showToast('success', `DO ${doItem.doNumber} Issued`, 'Ready to give to the consignee.');
    return doItem;
  };

  // C5: an import job follows its Delivery Order (issued -> "DO Issued", delivered -> "Delivered"), also for a DO saved without a job link
  useEffect(() => {
    if (deliveryOrders.length === 0) return;
    if (!shipments.some(sh => reconcileImportJobStatus(sh as any, deliveryOrders as any))) return;
    const reverted: string[] = [];
    const patches = new Map<string, Record<string, any>>();
    for (const sh of shipments) {
      const found = reconcileImportJobStatus(sh as any, deliveryOrders as any);
      if (!found) continue;
      const { reverted: back, ...raw } = found;
      const patch = back ? raw : autoStatusPatch(sh, raw, { fromDeliveryOrder: true });
      // only a real change is written (never the same values again, so this effect cannot loop)
      if (!Object.keys(patch).some(k => String((sh as any)[k] ?? '') !== String(patch[k] ?? ''))) continue;
      if (back) reverted.push(sh.id);
      patches.set(sh.id, patch);
    }
    if (patches.size === 0) return;
    setShipments(prev => prev.map(sh => (patches.has(sh.id) ? ({ ...sh, ...patches.get(sh.id) } as typeof sh) : sh)));
    // Fix 11 E4: the one automatic backward move (the job's only DO was cancelled) is written in the audit log
    reverted.forEach(id => addAuditLog('DO cancelled: job back to Arrived', 'Shipments', id, `No live Delivery Order is left on ${id}; its DO number was cleared and it shows "Arrived" again.`));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deliveryOrders, shipments]);

  const updateDeliveryOrder = (id: string, updates: Partial<DeliveryOrderItem>, options?: { approvedByRequest?: boolean; noWaiver?: boolean }): boolean => {
    const existing = deliveryOrders.find(d => d.id === id || d.doNumber === id);
    if (existing && updates.validTillDate !== undefined && updates.validTillDate !== existing.validTillDate && !requirePermission('do.extend', existing.doNumber)) return false;
    noWaiverRelease.current = Boolean(options?.noWaiver);
    try {
      if (existing && !guardDoRelease({ ...existing, ...updates }, existing, options?.approvedByRequest)) return false;
    } finally { noWaiverRelease.current = false; }
    // Fix 11 E4: delivery needs the REAL arrival (typed arrival, sailing ATA or a box stage), never the ETA
    if (existing && updates.status === 'Delivered' && existing.status !== 'Delivered') {
      const job = shipments.find(sh => sh.id === existing.shipmentId);
      const arrived = jobArrivalDate(job as any, { managedContainers: managedContainers as any[], sailings: sailings as any[] });
      if (!arrived) {
        showToast('error', 'Cannot Mark Delivered Yet', 'The arrival is not recorded. Use "Mark arrived" on the job (with the real date) first.');
        return false;
      }
    }
    setDeliveryOrders(prev => prev.map(d => d.id === id || d.doNumber === id ? { ...d, ...updates } : d));
    // Fix 11 E4: a delivered DO keeps the job at "Delivered – empty pending" (D&D keeps counting, the box stays in
    // Container Control); the job is Delivered only when every box is returned empty (Container Control stage)
    if (existing && updates.status === 'Delivered' && existing.shipmentId) {
      addAuditLog('Marked Delivered', 'Delivery Order', existing.doNumber, `Delivery Order ${existing.doNumber} marked delivered for job ${existing.shipmentId}. The job shows "Delivered – empty pending" until every box is returned empty.`);
    }
    showToast('info', `DO Updated`, 'Delivery Order updated.');
    return true;
  };




  /** C4 & Item 2: an EIR is saved on the container (`eirLog`), and moves stage forward when applicable without duplicates. */
  const recordContainerEir = (box: ManagedContainer, eir: { eirNumber: string; date: string; time?: string; direction: 'IN' | 'OUT'; condition?: string; overrideReason?: string }): boolean => {
    // Fix 11 C10: the box record of THIS job (by id, or job + number), never another job's record of that number
    const existing = managedContainers.find(c => isSameBoxRecord(c, box));
    const target = existing || box;
    const when = stageTimestamp(eir.date, getSystemDate());
    if (when.ok === false) {
      showToast('error', 'EIR Not Saved', when.error);
      return false;
    }
    const stamp = eir.time && /^\d{1,2}:\d{2}$/.test(eir.time) ? `${when.iso} ${eir.time.padStart(5, '0')}` : when.value;
    const dir: 'Import' | 'Export' = target.direction === 'Import' ? 'Import' : 'Export';
    // A2: an old EIR may already be shown as a later stage than the saved one; the new EIR moves on from what the screen shows (never backwards)
    const fromStage = stageIndex(dir, box.currentStage) > stageIndex(dir, target.currentStage) ? box.currentStage : target.currentStage;
    const nextStage = eirNextStage(dir, fromStage, eir.direction);
    // Fix 11 D2 / E5: an EIR that moves the box goes through the same gate as the stage button
    if (nextStage && !passBoxGate(target, nextStage, String(eir.overrideReason || '').trim(), fromStage)) return false;
    const entry = { eirNumber: eir.eirNumber, date: when.iso, time: eir.time || undefined, direction: eir.direction, condition: eir.condition || undefined, recordedBy: currentUser.name };
    const note = `EIR ${eir.eirNumber} (${eir.direction === 'IN' ? 'in' : 'out'})${eir.condition ? `: ${eir.condition}` : ''}`;
    const saved: ManagedContainer = {
      ...target,
      currentStage: nextStage || target.currentStage,
      daysAtStage: nextStage ? 0 : target.daysAtStage,
      eirLog: [...(target.eirLog || []), entry],
      // lines shown from records on screen only (derived) are never saved
      stageHistory: nextStage
        ? [...(target.stageHistory || []).filter(h => !h.derived), { stage: nextStage, timestamp: stamp, location: target.cfsName || '', updatedBy: currentUser.name, notes: note }]
        : (target.stageHistory || []).filter(h => !h.derived),
    };
    setManagedContainers(prev => prev.some(c => isSameBoxRecord(c, target))
      ? prev.map(c => (isSameBoxRecord(c, target) ? saved : c))
      : [saved, ...prev]);

    const job = target.shipmentId ? shipments.find(sh => sh.id === target.shipmentId) : undefined;
    if (job) {
      const stageForPatch = nextStage || (eir.direction === 'OUT' ? (dir === 'Import' ? 'GATED OUT' : 'EMPTY PICKED UP') : null);
      if (stageForPatch) {
        const idx = stageIndex(dir, stageForPatch);
        const boxes = (job.containers || []).map(c => String(c.containerNumber || '').toUpperCase()).filter(Boolean);
        const reached = (no: string) => {
          if (no === target.containerNumber.toUpperCase()) return true;
          const m = managedContainers.find(c => isSameBoxRecord(c, { shipmentId: job.id, containerNumber: no }));
          return Boolean(m) && idx >= 0 && stageIndex(dir, m!.currentStage) >= idx;
        };
        const allReached = boxes.length === 0 || boxes.every(reached);
        // Fix 11 C3: the job status moves through the one rule (forward only, export gates, import delivered only when
        // every box is returned)
        const patch = autoStatusPatch(job, jobPatchForStage(job as any, dir, stageForPatch, when.iso, allReached), { allBoxesReturned: allReached && stageForPatch === 'EMPTY RETURNED' });
        setShipments(prev => prev.map(sh => {
          if (sh.id !== job.id) return sh;
          if (!nextStage) {
            return {
              ...sh,
              ...(dir === 'Import' ? (!sh.gateOutDate ? { gateOutDate: when.iso } : {}) : (!sh.emptyPickupDate ? { emptyPickupDate: when.iso } : {})),
            } as typeof sh;
          }
          // the same stage on the same date is written once
          if ((sh.events || []).some(e => e.source === 'CONTAINER_CONTROL' && e.title === `Container ${target.containerNumber}: ${nextStage}` && e.timestamp === formatStageTimestampDisplay(stamp))) {
            return { ...sh, ...patch } as typeof sh;
          }
          const evt = {
            id: `ev-eir-${Date.now()}`,
            timestamp: formatStageTimestampDisplay(stamp),
            title: `Container ${target.containerNumber}: ${nextStage}`,
            location: target.cfsName || '',
            description: `${note} (${formatStageTimestampDisplay(stamp)})`,
            category: (dir === 'Import' ? 'port' : 'vessel') as 'port' | 'vessel',
            source: 'CONTAINER_CONTROL' as const,
            user: currentUser.name,
          };
          return { ...sh, ...patch, events: [...(sh.events || []), evt] } as typeof sh;
        }));
      }
    }

    addAuditLog('RECORD_EIR', 'Container Control', target.containerNumber, `${currentUser.name} recorded EIR ${eir.eirNumber} (${eir.direction === 'IN' ? 'in' : 'out'}) for container ${target.containerNumber}${target.shipmentId ? ` (job ${target.shipmentId})` : ''} dated ${formatStageTimestampDisplay(stamp)}${nextStage ? ` → stage ${nextStage}` : ''}.${eir.condition ? ` Condition: ${eir.condition}` : ''}`);
    showToast('success', 'EIR Saved', `EIR ${eir.eirNumber} saved on ${target.containerNumber}${nextStage ? ` (${nextStage})` : ''}.`);
    return true;
  };

  /**
   * C1: save a container's new stage. The box may only exist as a row built from its job (it has never been moved before), so the
   * saved record is created on the first move. The stage and its date go into the stage history (which the D&D clock and the
   * tracking milestones read), the job records the same real event date, and an audit line is written. A save that cannot be made
   * shows an ERROR and returns false: the success toast only follows a real save.
   */
  // Fix 9 C16: ownership, depot and condition of a box (empty stock). The row shown may be built from the job only: then
  // the saved record is created from it. Old records simply have none of these fields.
  const updateContainerDetails = (base: ManagedContainer, patch: Pick<ManagedContainer, 'ownership' | 'depotName' | 'depotPartyId' | 'condition'>): boolean => {
    if (isCustomerLogin(currentUser as any)) { showToast('error', 'Not allowed', 'A customer login cannot change container records.'); return false; }
    const clean = {
      ownership: patch.ownership || undefined,
      depotName: String(patch.depotName || '').trim() || undefined,
      depotPartyId: patch.depotPartyId || undefined,
      condition: patch.condition || undefined,
    };
    const existing = managedContainers.find(c => isSameBoxRecord(c, base)); // Fix 11 C10
    const before = existing || base;
    const changes = (['ownership', 'depotName', 'condition'] as const)
      .filter(k => String((before as any)[k] || '') !== String((clean as any)[k] || ''))
      .map(k => `${k === 'depotName' ? 'Depot' : k === 'ownership' ? 'Ownership' : 'Condition'}: ${(before as any)[k] || '—'} -> ${(clean as any)[k] || '—'}`);
    if (changes.length === 0) { showToast('info', 'No changes', `${base.containerNumber} is unchanged.`); return true; }
    const stored = { ...(existing || { ...base, stageHistory: (base.stageHistory || []).filter(h => !h.derived) }), ...clean } as ManagedContainer;
    setManagedContainers(prev => prev.some(c => isSameBoxRecord(c, stored))
      ? prev.map(c => (isSameBoxRecord(c, stored) ? { ...c, ...clean } : c))
      : [stored, ...prev]);
    addAuditLog('Updated Container Details', 'Container Control', base.containerNumber, `${changes.join('; ')}${base.shipmentId ? ` (job ${base.shipmentId})` : ''}`);
    showToast('success', `${base.containerNumber} saved`, changes.join('; '));
    return true;
  };

  /** Fix 11: true when the box may move to newStage (or a valid override was given); otherwise shows why and audits it. */
  const passBoxGate = (target: ManagedContainer, newStage: string, reason: string, shownStage?: string, allowSkip = false): boolean => {
    const job = target.shipmentId ? shipments.find(sh => sh.id === target.shipmentId) : undefined;
    const gate = boxStageGate(target as any, newStage, { job: job as any, vgms: vgmDeclarations as any[], deliveryOrders: deliveryOrders as any[], dgShipments: dgShipments as any[], shownStage });
    // a completed truck trip is itself the record of the stages in between (e.g. factory stuffing), so it may skip
    if (allowSkip) gate.problems = gate.problems.filter(p => p.kind !== 'skip');
    if (gate.problems.length === 0) return true;
    const text = gate.problems.map(p => p.message).join(' ');
    const allowed = !gate.overrideAction || can(currentUser, gate.overrideAction);
    if (!reason || !allowed) {
      addAuditLog('BLOCKED_STAGE', 'Container Control', target.containerNumber, `Blocked ${target.containerNumber} → ${newStage}${target.shipmentId ? ` (job ${target.shipmentId})` : ''}: ${text}`);
      showToast('error', 'Stage blocked', `${text} ${reason && !allowed ? 'Only Finance or a Super Admin can override the Delivery Order check.' : 'Enter an override reason to go ahead.'}`);
      return false;
    }
    addAuditLog('STAGE_OVERRIDE', 'Container Control', target.containerNumber, `${currentUser.name} (${currentUser.role}) moved ${target.containerNumber}${target.shipmentId ? ` (job ${target.shipmentId})` : ''} to ${newStage} with an override. Checks not met: ${text} Reason: ${reason}`);
    return true;
  };

  const updateContainerStage = (
    containerId: string,
    newStage: LifecycleStage,
    notes?: string,
    opts?: { stageDate?: string; base?: ManagedContainer; patch?: Partial<ManagedContainer>; eirNote?: string; allowSkip?: boolean }
  ): boolean => {
    // Fix 11 C10: by id, else the box record of the row's own job (never by the number alone)
    const existing = managedContainers.find(c => c.id === containerId) || (opts?.base ? managedContainers.find(c => isSameBoxRecord(c, opts.base!)) : undefined);
    const target = existing || opts?.base;
    if (!target) {
      showToast('error', 'Stage Not Saved', `Container ${containerId} was not found in this company's containers, so nothing was changed.`);
      return false;
    }
    // Fix 11 D2 / D14 / E5: the one box-stage rule (VGM and DG at gate-in, an issued DO before an import box leaves,
    // stages skipped only with a reason); an override needs a typed reason (and do.waiveGate for the DO check)
    if (!passBoxGate(target, newStage, overrideReasonOf(notes), opts?.base?.currentStage, opts?.allowSkip)) return false;

    const when = stageTimestamp(opts?.stageDate, getSystemDate());
    if (when.ok === false) {
      showToast('error', 'Stage Not Saved', when.error);
      return false;
    }

    const previousStage = target.currentStage;
    const updatedHistory = [
      ...(target.stageHistory || []).filter(h => !h.derived),
      { stage: newStage, timestamp: when.value, location: target.cfsName || '', updatedBy: currentUser.name, notes: [notes, opts?.eirNote].filter(Boolean).join(' · ') || undefined },
    ];
    const isFinished = newStage === 'DELIVERED' || newStage === 'EMPTY RETURNED' || newStage === 'BILLED';
    const saved: ManagedContainer = {
      ...target,
      ...(opts?.patch || {}),
      currentStage: newStage,
      stageHistory: updatedHistory,
      daysAtStage: 0,
      riskLevel: isFinished ? 'Safe' : target.riskLevel,
      notes: notes || target.notes,
    };
    setManagedContainers(prev => prev.some(c => isSameBoxRecord(c, target))
      ? prev.map(c => (isSameBoxRecord(c, target) ? saved : c))
      : [saved, ...prev]);
    // Fix 11 D14: a carrier-approved DG line of this job and box is Loaded once the box is loaded
    if (newStage === 'LEO/LOADED' && target.shipmentId) {
      const boxNo = String(target.containerNumber || '').toUpperCase();
      const loadedIds = dgShipments
        .filter(d => d.shipmentId === target.shipmentId && d.status === 'Carrier Approved' && (!d.containerNumber || String(d.containerNumber).toUpperCase() === boxNo))
        .map(d => d.id);
      if (loadedIds.length > 0) {
        setDgShipments(prev => prev.map(d => (loadedIds.includes(d.id) ? { ...d, status: 'Loaded' } : d)));
        addAuditLog('DG loaded', 'Dangerous Goods', boxNo, `${loadedIds.length} carrier-approved DG line(s) on ${boxNo} (job ${target.shipmentId}) set to Loaded with the box (LEO / loaded).`);
      }
    }

    // the job records the same real event (arrival / gate-out / empty pick-up / CFS gate-in) and moves forward when every box has
    const job = shipments.find(sh => sh.id === target.shipmentId);
    if (job) {
      const direction: 'Import' | 'Export' = target.direction === 'Import' ? 'Import' : 'Export';
      const idx = stageIndex(direction, newStage);
      const boxes = (job.containers || []).map(c => String(c.containerNumber || '').toUpperCase()).filter(Boolean);
      const reached = (no: string) => {
        if (no === target.containerNumber.toUpperCase()) return true;
        const m = managedContainers.find(c => isSameBoxRecord(c, { shipmentId: job.id, containerNumber: no }));
        return Boolean(m) && idx >= 0 && stageIndex(direction, m!.currentStage) >= idx;
      };
      const allReached = boxes.length === 0 || boxes.every(reached);
      const patch = autoStatusPatch(job, jobPatchForStage(job as any, direction, newStage, when.iso, allReached), { allBoxesReturned: allReached && newStage === 'EMPTY RETURNED' }); // Fix 11 C3
      const evt = {
        id: `ev-cc-${Date.now()}`,
        timestamp: when.value,
        title: `Container ${target.containerNumber}: ${newStage}`,
        location: target.cfsName || '',
        description: `Container ${target.containerNumber} moved to ${newStage} (Container Control)`,
        category: (direction === 'Import' ? 'port' : 'vessel') as 'port' | 'vessel',
        source: 'CONTAINER_CONTROL' as const,
        user: currentUser.name,
      };
      setShipments(prev => prev.map(sh => {
        if (sh.id !== job.id) return sh;
        // the same stage on the same date is written once
        if ((sh.events || []).some(e => e.source === 'CONTAINER_CONTROL' && e.title === evt.title && e.timestamp === evt.timestamp)) return { ...sh, ...patch } as typeof sh;
        return { ...sh, ...patch, events: [...(sh.events || []), evt] } as typeof sh;
      }));
    }

    addAuditLog(
      'UPDATE_STAGE',
      'Container Control',
      target.containerNumber,
      `${currentUser.name} moved container ${target.containerNumber}${target.shipmentId ? ` (job ${target.shipmentId})` : ''} from ${previousStage} to ${newStage}, stage date ${formatStageTimestampDisplay(when.value)}.`,
      previousStage,
      newStage
    );
    showToast('success', 'Stage Updated', `${target.containerNumber} is now ${newStage} (${formatStageTimestampDisplay(when.value)}).`);
    return true;
  };

  // S1: one gate used by every record that carries container numbers - a wrong ISO 6346 check digit can never be saved
  const blockBadContainers = (record: unknown, what: string): boolean => {
    const msg = firstInvalidContainerMessage(record);
    if (!msg) return false;
    showToast('error', `Invalid Container ISO 6346 (${what})`, msg);
    return true;
  };

  const addContainer = (containerData: Partial<ManagedContainer>) => {
    const cleanNo = (containerData.containerNumber || '').trim().toUpperCase();
    const iso = validateContainerNo(cleanNo);
    if (!iso.valid) {
      showToast('error', 'Invalid Container ISO 6346', iso.message);
      return;
    }
    const dup = findActiveContainerConflicts(cleanNo, containerData.shipmentId, shipments, mbls, managedContainers as any[]);
    if (dup.hasConflict) {
      showToast('error', 'Duplicate Active Container', dup.message);
      return;
    }
    const cap = validateContainerLoadCapacity(containerData.equipmentType || "40'HC", 1, Number(containerData.grossWeightKg) || 0);
    if (!cap.valid && cap.error) {
      showToast('error', 'Container Max Payload Exceeded', cap.error);
      return;
    }
    // The container must belong to a job of THIS company (the list only ever holds this company's jobs)
    const linkedJob = shipments.find(s => s.id === containerData.shipmentId);
    if (!linkedJob) {
      showToast('error', 'Pick a job', 'Choose one of your own jobs to link this container to.');
      return;
    }
    const newId = `cntr-manual-${Date.now()}`;
    const nowDate = getSystemDate();
    const nowLocalStr = formatLocalDateTimeISO(nowDate).replace('T', ' ');
    // Free days come from what the user set for this box (pre-filled from the job / line settings)
    const freeDays = Number(containerData.freeTimeDays) > 0 ? Number(containerData.freeTimeDays) : computeDnD(linkedJob.id, { shipments: [linkedJob] }).freeDays;
    const freeEndLocalStr = formatLocalDateTimeISO(addDays(nowDate, freeDays)).replace('T', ' ');
    const newCntr: ManagedContainer = {
      id: newId,
      containerNumber: cleanNo,
      shipmentId: linkedJob.id,
      shipperName: containerData.shipperName || linkedJob.shipperName || '',
      consigneeName: containerData.consigneeName || linkedJob.consigneeName || '',
      carrierName: containerData.carrierName || linkedJob.carrierName || '',
      carrierScac: containerData.carrierScac || linkedJob.carrierScac || '',
      equipmentType: containerData.equipmentType || "40'HC",
      cargoType: containerData.cargoType || 'General Cargo',
      sealNumber: containerData.sealNumber || '',
      direction: containerData.direction || 'Import',
      currentStage: containerData.currentStage || 'AT CFS',
      stageHistory: [
        {
          stage: containerData.currentStage || 'AT CFS',
          timestamp: nowLocalStr,
          location: containerData.cfsName || '',
          updatedBy: currentUser.name
        }
      ],
      daysAtStage: 1,
      freeTimeDays: freeDays,
      freeTimeDaysManual: Number(containerData.freeTimeDays) > 0,
      freeTimeStart: nowLocalStr,
      freeTimeEnd: freeEndLocalStr,
      freeTimeHoursRemaining: freeDays * 24,
      riskLevel: 'Safe',
      demurragePerDayINR: 0,
      detentionPerDayINR: 0,
      totalDemurrageAccruedINR: 0,
      cfsName: containerData.cfsName || '',
      cfsLocation: containerData.cfsLocation || '',
      // B3: only a box registered at a CFS is in a yard; any other stage has no yard gate-in yet
      cfsEntryDate: (containerData.currentStage || 'AT CFS') === 'AT CFS' ? nowLocalStr : '',
      cfsDays: (containerData.currentStage || 'AT CFS') === 'AT CFS' ? 1 : 0,
      // Day 1 is inside the free days, so no storage / handling charge has accrued yet
      cfsChargesAccruedINR: 0,
      cfsChargesBreakdown: { groundRent: 0, handling: 0, documentation: 0, forklift: 0, weighment: 0, specialSurcharges: 0, subtotal: 0, gst18: 0, total: 0 },
      publicTrackingToken: `cct-${containerData.containerNumber}-${Date.now()}`,
      qrCodeUrl: `/ccontrol/${containerData.containerNumber}`,
      alertsSent: [],
      grossWeightKg: containerData.grossWeightKg || 0,
      vgmWeightKg: containerData.vgmWeightKg || 0,
      ...containerData,
    };
    newCntr.freeTimeDays = freeDays;
    // Fix 11 (R12 free-days order): only days TYPED on the box count as "typed on container"; otherwise the booking /
    // company rate / line default decides (the box shows the days that chain gives)
    newCntr.freeTimeDaysManual = Number(containerData.freeTimeDays) > 0;
    // Rates / risk straight from the one D&D calculation
    {
      const dd = computeDnD(linkedJob.id, { shipments, managedContainers: [newCntr] });
      newCntr.demurragePerDayINR = dd.currentDailyRateINR;
      newCntr.detentionPerDayINR = dd.currentDailyRateINR;
      newCntr.riskLevel = dd.riskLevel;
      newCntr.freeTimeHoursRemaining = dd.hoursRemaining;
      newCntr.totalDemurrageAccruedINR = dd.accruedChargesINR;
    }

    setManagedContainers(prev => [newCntr, ...prev]);
    addAuditLog('REGISTER_CONTAINER', 'Container Control', newCntr.containerNumber, `Registered container ${newCntr.containerNumber}${newCntr.shipmentId ? ` (job ${newCntr.shipmentId})` : ''}`);
    showToast('success', 'Container Registered', `${newCntr.containerNumber} is now tracked in Container Control.`);
  };

  // Fix 11 I3 / R6 / R9: no WhatsApp gateway is connected, so the alert is saved as a DRAFT (never "delivered" or
  // "sent"); the recipient is the number typed or the party's own phone (no made-up number), and the D&D figures are
  // the box's own clock passed by the caller ("—" when not known, never an invented "3 days overdue").
  const sendContainerWhatsAppAlert = (containerId: string, templateId: string, recipientOverride?: string, dd?: ContainerAlertFacts): boolean => {
    const c = managedContainers.find(item => item.id === containerId) || managedContainers.find(item => item.containerNumber === containerId && !(item as any).deletedAt);
    if (!c) return false;
    const partyPhone = (() => {
      const byName = (n?: string) => parties.find(p => !(p as any).deletedAt && normPartyName(p.name) === normPartyName(n || ''));
      const party = byName(c.shipperName) || byName((c as any).consigneeName);
      return String((party as any)?.whatsapp || party?.phone || '').trim();
    })();
    const recipient = String(recipientOverride || '').trim() || partyPhone;
    if (!recipient) {
      showToast('warning', 'No phone on file', `${c.containerNumber}: add a phone number for ${c.shipperName || 'the party'} in Party Master, or type one in the preview.`);
      return false;
    }
    const inr = (n: unknown) => (Number.isFinite(Number(n)) ? Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—');
    const messagePreview = fillWhatsAppTemplate(templateId, {
      SHIPPER_NAME: c.shipperName,
      'CONTAINER#': c.containerNumber,
      CFS_NAME: c.cfsName,
      EXPIRY_DATE: dd?.expiryDateFormatted || '—',
      CURRENT_CFS_COST: inr(c.cfsChargesAccruedINR),
      DEMURRAGE_RATE: dd ? inr(dd.currentDailyRateINR) : '—',
      DAILY_RATE: dd ? inr(dd.currentDailyRateINR) : '—',
      DAYS_OVERDUE: dd && Number.isFinite(Number(dd.expiredDays)) ? String(dd.expiredDays) : '—',
      TOTAL_ACCRUED: dd ? inr(dd.accruedChargesINR) : '—',
      TRACKING_LINK: dd?.trackingLink || '',
      CONTACT_PHONE: (firmDetails as any)?.whatsappNumber || firmDetails?.phone || '',
      FIRM_NAME: firmDetails?.tradeName || firmDetails?.legalName || 'Operations Desk'
    });

    const newAlert: any = {
      id: newRecordId('alt'),
      type: templateId.includes('72') ? '72H_ALERT' : templateId.includes('48') ? '48H_ALERT' : templateId.includes('24') ? '24H_ALERT' : 'OVERDUE_ALERT',
      timestamp: formatLocalDateTimeISO().replace('T', ' '),
      recipient: `${recipient} (${c.shipperName})`,
      recipientRole: 'Shipper',
      messagePreview,
      status: 'draft'
    };

    setManagedContainers(prev =>
      prev.map(item => item.id === c.id ? { ...item, alertsSent: [newAlert, ...(item.alertsSent || [])] } : item)
    );

    addAuditLog('WHATSAPP_ALERT_DRAFT', 'Container Control', c.containerNumber, `Alert draft saved for ${recipient} (not sent${c.shipmentId ? `, job ${c.shipmentId}` : ''})`);
    return true;
  };

  const saveCfsChargeToShipment = (shipmentId: string, chargeData: { cfsName?: string; total?: number; subtotal?: number }) => {
    // Fix 14 S9: the charge is the worked-out CFS total and nothing else; no figure = nothing is saved
    const total = Math.round((Number(chargeData.total) || Number(chargeData.subtotal) || 0) * 100) / 100;
    const job = shipments.find(s => s.id === shipmentId);
    if (!canEditModule(currentUser.role, 'container_control')) { showToast('error', 'Not allowed', 'Your role cannot change Container Control.'); return; }
    if (!job || !(total > 0)) { showToast('error', 'Charge not saved', job ? 'The CFS estimate has no amount yet.' : `Job ${shipmentId} is no longer in the list.`); return; }
    const newChargeItem: any = {
      id: newRecordId('chg-cfs'),
      chargeCode: 'CFS-01',
      chargeName: `CFS Handling & Ground Rent${chargeData.cfsName ? ` (${chargeData.cfsName})` : ''}`,
      category: 'CFS',
      currency: 'INR',
      amount: total,
      rate: 1,
      amountInINR: total,
      billedTo: 'shipper',
      paymentTerm: 'Collect',
      status: 'pending',
      isCost: true
    };
    setShipments(prev => prev.map(s => (s.id === shipmentId ? { ...s, charges: [...(s.charges || []), newChargeItem] } : s)));
    addAuditLog('Added charge', 'Shipments', shipmentId, `${newChargeItem.chargeName}: ₹${total.toLocaleString('en-IN')} saved as a cost by ${currentUser.name}.`);
    showToast('success', 'Charge Saved', `CFS charges added to the costs of job ${shipmentId}.`);
  };

  const markContainerInvoicePaid = (invoiceId: string) => {
    const inv = containerControlInvoices.find(i => i.id === invoiceId);
    if (!inv || inv.status === 'Paid') return;
    if (!requirePermission('invoice.recordPayment', inv.invoiceNumber)) return;
    setContainerControlInvoices(prev => prev.map(i => (i.id === invoiceId ? { ...i, status: 'Paid', paidDate: getSystemDateISO() } : i)));
    addAuditLog('Marked container invoice paid', 'Container Control', inv.invoiceNumber, `${currentUser.name} marked ${inv.invoiceNumber} (${inv.customerName}) paid.`, inv.status, 'Paid');
    showToast('success', 'Invoice Marked Paid', `Container invoice ${inv.invoiceNumber} is marked paid.`);
  };

  // Persist all modules across browser reloads (NP1, TS5, CHA3, DG7, DV1, SI3)
  useEffect(() => { safeWriteJson('maps_shipments', shipments); }, [shipments]);
  useEffect(() => { safeWriteJson('maps_hbls', hbls); }, [hbls]);
  useEffect(() => { safeWriteJson('maps_invoices_v3', invoices); }, [invoices]);
  useEffect(() => { safeWriteJson('maps_mbls', mbls); }, [mbls]);
  useEffect(() => { safeWriteJson('maps_rates', carrierRates); }, [carrierRates]);
  useEffect(() => { safeWriteJson('maps_quotes', quotations); }, [quotations]);
  useEffect(() => { safeWriteJson('maps_agent_tx', agentTransactions); }, [agentTransactions]);
  useEffect(() => { safeWriteJson('maps_docs', documents); }, [documents]);
  useEffect(() => { safeWriteJson('maps_comms', communications); }, [communications]);

  const wipeDemoSeedData = (confirmText?: string) => {
    // Checked here as well as on the Settings screen. The wipe is for the demo company's sample data only:
    // any other company is refused (its records are real, never sample data). On the demo company only a
    // Super Admin who typed the confirm word can wipe, and it only clears this workspace.
    if (!isWipeAvailable(NEW_TENANT)) {
      addAuditLog('Blocked Data Wipe', 'Platform', 'TENANT', `${currentUser.name} (${currentUser.role}) tried to wipe company data. The wipe is only for the demo company's sample data.`);
      showToast('error', 'Not Available', 'Wipe Sample Demo Data is only for the demo company. Your company has no sample data to wipe.');
      return;
    }
    if (!requirePermission('data.wipe', 'TENANT')) return; // Fix 11 G1
    const companyName = firmDetailsRef.current?.tradeName || firmDetailsRef.current?.legalName || '';
    if (!isWipeConfirmed(confirmText, companyName)) {
      showToast('error', 'Confirmation Needed', 'Type WIPE (or your company name) to confirm. Nothing was deleted.');
      return;
    }
    // The dropped-list guard (Part 1.3) would refuse this save otherwise.
    syncTrackerRef.current.allowNextDrop = true;
    setShipments([]);
    setHbls([]);
    setMbls([]);
    setInvoices([]);
    setVendorBills([]);
    setSalesQuotations([]);
    setQuotations([]);
    setManagedContainers([]);
    setDeliveryOrders([]);
    setIgmRecords([]);
    setShippingInstructions([]);
    setChaJobs([]);
    setTruckingTrips([]);
    setDgShipments([]);
    setVgmDeclarations([]);
    setArrivalNotices([]);
    setDocuments([]);
    setCommunications([]);
    setApprovalRequests([]);
    setParties(prev => prev.filter(p => !p.id?.startsWith('party-') && !p.isSelf && p.gstin !== '24AARCM6698J1ZK'));
    loadRosterRef.current().catch(() => {}); // Fix 11 B2: the Users list is re-read from the database
    setAuditLogs(prev => prev.filter(l => !/^aud-[1-5]$/.test(l.id)));
    setNumberingConfig(prev => ({
      ...prev,
      hblNextSeq: 1,
      invoiceNextSeq: 1,
      cnNextSeq: 1,
      quoteNextSeq: 1,
    }));
    addAuditLog('Removed the sample records', 'Platform', 'TENANT', `Wiped by ${currentUser.name} (${currentUser.role}): cleared sample/demo records, mock parties, demo users & October mock logs for clean production launch`);
    showToast('success', 'Sample records removed', 'The sample jobs, invoices, parties and logins are cleared.');
  };

  const [automationHistory, setAutomationHistory] = useState<AutomationResult[]>([]);

  // Actions
  // G5 & I4: Bookings save strictly what the operator entered without inventing gate-in/LEO/SB/vault docs or auto-raising tax invoices
  /**
   * Fix 11 B6: every check runs first; the job number then comes from the server (the job's id IS its job number,
   * as the whole app shows and links jobs by it; a server number is never handed out twice, so two people's jobs can
   * never share an id). C4: the job is linked to its sailing (sailingId) when one matches.
   */
  const addShipment = async (input: Shipment, options?: { silent?: boolean }): Promise<Shipment | null> => {
    let shipment = input;
    const sealCheck = findSealConflicts(shipment.containers || [], shipment.id, shipments);
    if (sealCheck.hasConflict) {
      showToast('error', 'Duplicate Seal Number', sealCheck.message);
      return null;
    }
    for (const c of shipment.containers || []) {
      // Round 11c fix 4 (H1): the container number is not known at booking; a typed one is still checked.
      if (isBlankContainer(c.containerNumber)) continue;
      const iso = validateContainerNo(c.containerNumber);
      if (!iso.valid) {
        showToast('error', 'Invalid ISO 6346 Container', `${c.containerNumber}: ${iso.message}`);
        return null;
      }
      const dup = findActiveContainerConflicts(c.containerNumber, shipment.id, shipments, mbls, managedContainers as any[]);
      if (dup.hasConflict) {
        showToast('error', 'Duplicate Container Across Open Jobs', dup.message);
        return null;
      }
    }
    if ((shipment.containers || []).length > 0 && Number(shipment.grossWeight) > 0) {
      const cap = validateContainerLoadCapacity(
        shipment.containers[0]?.equipmentType || "40'HC",
        Math.max(1, shipment.containers.length),
        Number(shipment.grossWeight),
        Number(shipment.volumeCbm) || undefined
      );
      if (!cap.valid && cap.error) {
        showToast('error', 'Container Max Payload Exceeded', cap.error);
        return null;
      }
    }
    const cutoffViolations = validateCutoffsBeforeEtd(shipment.etd, shipment);
    if (cutoffViolations.length > 0) {
      showToast('error', 'Cutoff After Sailing ETD Blocked', cutoffViolations[0]);
      return null;
    }
    if (!String(shipment.id || '').trim()) {
      const n = await requestDocNumber('JOB', getSystemDateISO());
      if (!n.ok) {
        showToast('error', 'Booking not saved', n.offline ? "Couldn't get a job number from the server. Nothing was saved; try again when you're online." : n.error);
        return null;
      }
      shipment = { ...shipment, id: n.number };
    }
    if (!(shipment as any).sailingId) {
      const sl = findJobSailingShared(shipment as any, liveStateRef.current.sailings as any[] || sailings as any[]);
      if (sl) shipment = { ...shipment, sailingId: sl.id } as Shipment;
    }
    const syncedBase = syncShipmentWithSailing(shipment, sailings);
    // Fix 11 D4: a booking on a voyage that has already sailed is moved to Sailed only when the export gates pass;
    // otherwise it stays where it is and is flagged "Sailed without LEO/VGM"
    const synced = isJobStatusBehindVoyage(syncedBase, sailings)
      ? ({ ...syncedBase, ...guardStatusPatch(syncedBase as any, { status: 'sailed', statusLabel: 'Sailed' }, { vgms: vgmDeclarations as any[], source: 'auto' }).patch } as Shipment)
      : syncedBase;
    // Fix 11 C8: revenue and margin are always worked out (computeJobPnl), never copied onto the job record
    const enrichedShipment: Shipment = synced;
    setShipments(prev => [enrichedShipment, ...prev]);
    addAuditLog('Created Booking', 'Shipments', shipment.id, `${shipment.shipperName} · ${shipment.polCode} → ${shipment.podCode} (${shipment.containers.length} ctr)`);
    if (!options?.silent) showToast('success', `Shipment ${shipment.id} Created`, 'Booking saved.');
    return enrichedShipment;
  };

  /** Fix 11 C1 / C3: the facts the shown status is worked out from, and the status a job shows now. */
  const statusFacts = () => ({ hbls: hbls as any[], vgms: vgmDeclarations as any[], sailings: sailings as any[], containers: managedContainers as any[], deliveryOrders: deliveryOrders as any[] });
  const shownStatusOf = (job: any): string => effectiveJobStatus(job, statusFacts()).status;
  /** Fix 11 C3: a status the app sets by itself (stage sync, sailing, DO) goes through the one rule; a refusal is logged. */
  const autoStatusPatch = (job: any, patch: Record<string, any>, extra: Partial<StatusMoveContext> = {}): Record<string, any> => {
    const g = guardStatusPatch(job, patch, { vgms: vgmDeclarations as any[], currentStatus: shownStatusOf(job), ...extra });
    if (g.result && !g.result.ok && g.result.flag && (job as any).statusFlag !== g.result.flag) {
      addAuditLog('Status not moved', 'Shipments', job.id, g.result.message);
    }
    return g.patch;
  };

  const updateShipment = (id: string, updates: Partial<Shipment>, options?: { vgmOverrideReason?: string; overrideReason?: string; revertReason?: string; auto?: boolean; fromDeliveryOrder?: boolean; allBoxesReturned?: boolean; quiet?: boolean }): boolean | void => {
    const existing = shipments.find(s => s.id === id);
    if (updates.slotPurchases && !requirePermission('slot.edit', id)) return false;
    // Fix 11 C3 / D4: every status change goes through the one rule (forward only; export LEO / VGM / box-number gates;
    // import DO steps only from the DO record). Going back or past a gate needs a reason and the right role.
    if (existing && updates.status !== undefined && updates.status !== existing.status) {
      const overrideReason = options?.overrideReason || options?.vgmOverrideReason;
      const move = applyJobStatus(existing as any, String(updates.status), 'updateShipment', {
        vgms: vgmDeclarations as any[],
        currentStatus: shownStatusOf(existing),
        source: options?.auto ? 'auto' : 'user',
        revert: options?.revertReason !== undefined ? { permitted: can(currentUser, 'job.status.revert'), reason: options.revertReason } : undefined,
        override: overrideReason !== undefined ? { permitted: can(currentUser, 'job.status.override'), reason: overrideReason } : undefined,
        fromDeliveryOrder: options?.fromDeliveryOrder,
        allBoxesReturned: options?.allBoxesReturned,
      });
      if (!move.ok) {
        if (move.flag) {
          setShipments(prev => prev.map(s => (s.id === id ? { ...s, statusFlag: move.flag } as Shipment : s)));
        }
        if (!options?.auto) showToast('error', 'Status not changed', move.message);
        addAuditLog('Status change refused', 'Shipments', id, move.message);
        return false;
      }
      if (move.changed) {
        updates = { ...updates, status: move.status as any, statusLabel: updates.statusLabel || jobStatusLabel(move.status), statusFlag: undefined } as Partial<Shipment>;
        if (move.backward) addAuditLog('Moved job status back', 'Shipments', id, `${currentUser.name} moved ${id} back from ${jobStatusLabel(shownStatusOf(existing))} to ${jobStatusLabel(move.status)}. Reason: ${options?.revertReason}`);
        if (move.overridden) addAuditLog('Status gate overridden', 'Shipments', id, `${currentUser.name} (${currentUser.role}) moved ${id} to ${jobStatusLabel(move.status)} past: ${move.problems.join(' ')} Reason: ${overrideReason}`);
      } else {
        const { status: _st, statusLabel: _sl, ...rest } = updates as any;
        updates = rest;
      }
    }
    const effectiveDirection = (updates.direction || existing?.direction || 'EXPORT').toUpperCase();
    const nextContainers = updates.containers || existing?.containers || [];

    // H1 / VGM1 / Fix 11 C7 + D4: the gate-in and loading checks (box numbers, an accepted VGM per box, LEO) run in
    // applyJobStatus at the top of this function, with the same override rule for every screen.
    void effectiveDirection; void nextContainers;
    if (updates.containers) {
      const sealCheck = findSealConflicts(updates.containers, id, shipments, existing?.containers || []);
      if (sealCheck.hasConflict) {
        showToast('error', 'Duplicate Seal Number', sealCheck.message);
        return false;
      }
      for (const c of updates.containers) {
        if (isBlankContainer(c.containerNumber)) continue; // H1: optional until gate-in, VGM or HBL issue
        const iso = validateContainerNo(c.containerNumber);
        if (!iso.valid) {
          showToast('error', 'Invalid Container ISO 6346', `${c.containerNumber}: ${iso.message}`);
          return false;
        }
        const dup = findActiveContainerConflicts(c.containerNumber, id, shipments, mbls, managedContainers as any[]);
        if (dup.hasConflict) {
          showToast('error', 'Duplicate Container Across Open Jobs', dup.message);
          return false;
        }
      }
      const totalGross = Number(updates.grossWeight ?? existing?.grossWeight ?? 0);
      if (updates.containers.length > 0 && totalGross > 0) {
        const cap = validateContainerLoadCapacity(
          updates.containers[0]?.equipmentType || "40'HC",
          updates.containers.length,
          totalGross,
          Number(updates.volumeCbm ?? existing?.volumeCbm) || undefined
        );
        if (!cap.valid && cap.error) {
          showToast('error', 'Container Max Payload Exceeded', cap.error);
          return false;
        }
      }
    }
    if (existing) {
      const nextEtd = updates.etd ?? existing.etd;
      // New rule applies to new saves only: when the ETD is not being changed, check just the cut-offs being saved,
      // so an old record with an already-late cut-off can still be edited for other reasons.
      const etdChanging = updates.etd !== undefined;
      const nextCutoffs = {
        cyCutoff: etdChanging ? (updates.cyCutoff ?? existing.cyCutoff) : updates.cyCutoff,
        siCutoff: etdChanging ? (updates.siCutoff ?? existing.siCutoff) : updates.siCutoff,
        vgmCutoff: etdChanging ? (updates.vgmCutoff ?? existing.vgmCutoff) : updates.vgmCutoff,
        docCutoff: etdChanging ? (updates.docCutoff ?? existing.docCutoff) : updates.docCutoff,
      };
      const hasDateChange = updates.etd !== undefined || updates.cyCutoff !== undefined || updates.siCutoff !== undefined || updates.vgmCutoff !== undefined || updates.docCutoff !== undefined;
      if (hasDateChange) {
        const cutoffViolations = validateCutoffsBeforeEtd(nextEtd, nextCutoffs);
        if (cutoffViolations.length > 0) {
          showToast('error', 'Cutoff Cannot Exceed ETD', cutoffViolations[0]);
          return false;
        }
      }
    }
    const diff = formatAuditDiff(existing as any, updates as any);
    // B12: a stage change posts a timeline event on the job itself (with the real date), so the Timeline tab shows
    // the full lifecycle, not only the booking. The carrier shown is re-resolved from the job/MBL at display time.
    const statusChanged = updates.status !== undefined && existing && updates.status !== existing.status;
    const stageCategory: TimelineEvent['category'] = (() => {
      const st = String(updates.status || '');
      if (st === 'delivered') return 'delivery';
      if (['on_vessel', 'sailed', 'loaded', 'transhipment', 'discharged'].includes(st)) return 'vessel';
      if (st === 'customs_cleared' || st === 'customs') return 'customs';
      return 'port';
    })();
    const stageEvent: TimelineEvent | null = statusChanged
      ? {
          id: `ev-${Date.now()}`,
          timestamp: formatSystemTimestamp(),
          title: String(updates.statusLabel || updates.status),
          location: existing?.podName || existing?.polName || '',
          description: `Stage updated to ${String(updates.statusLabel || updates.status)}`,
          category: stageCategory,
          source: 'MANUAL',
          user: currentUser?.name || '',
        }
      : null;
    // Fix 11 D8: a change of vessel, voyage, sailing or ports reaches the job's House B/Ls: Draft HBLs follow the job;
    // issued ones are never changed by themselves and show "Amendment needed" (a live comparison) until amended
    if (existing && voyageFieldsChanged(existing as any, updates as any)) {
      const nextJob = { ...existing, ...updates } as Shipment;
      const mine = hbls.filter(h => h.shipmentId === id && !(h as any).deletedAt);
      const drafts = mine.filter(h => h.status === 'Draft');
      if (drafts.length > 0) {
        setHbls(prev => prev.map(h => {
          if (!drafts.some(d => d.id === h.id)) return h;
          const p = draftHblPatchFromJob(h as any, nextJob as any);
          return Object.keys(p).length ? { ...h, ...p } as HBL : h;
        }));
        addAuditLog('Draft HBL follows job', 'House B/L', drafts.map(h => h.hblNumber).join(', '), `Vessel / voyage / ports of ${id} changed; Draft HBL updated to match.`);
      }
      const needAmend = mine.filter(h => hblAmendmentNeeded(h as any, nextJob as any));
      if (needAmend.length > 0) showToast('warning', 'HBL amendment needed', `${needAmend.map(h => h.hblNumber).join(', ')} ${needAmend.length === 1 ? 'is' : 'are'} already issued with the old vessel / voyage / ports. Amend ${needAmend.length === 1 ? 'it' : 'them'} on the HBL page.`);
    }
    setShipments(prev => prev.map(s => s.id === id
      ? { ...s, ...updates, events: stageEvent ? [stageEvent, ...(s.events || [])] : (updates.events || s.events) }
      : s));
    addAuditLog('Updated Shipment', 'Shipments', id, `Updated fields: ${diff.keys.join(', ')}`, diff.oldValue, diff.newValue);
    if (!options?.quiet) showToast('info', `Shipment ${id} Updated`, 'Changes saved successfully.');
  };

  const deleteShipment = (id: string) => {
    const existing = shipments.find(s => s.id === id);
    if (!requirePermission('job.delete', id)) return; // Fix 11 G2: the data layer checks too
    const blockReason = shipmentDeleteBlockReason({ id }, { invoices, vendorBills, hbls, mbls, documents, deliveryOrders, vgmDeclarations });
    if (blockReason) {
      showToast('error', `Shipment ${id} Not Deleted`, blockReason);
      return;
    }
    setShipments(prev => prev.filter(s => s.id !== id));
    addAuditLog('Deleted Shipment', 'Shipments', id, `Removed shipment from active registry`, snapshotForAudit(existing), 'deleted');
    showToast('warning', `Shipment ${id} Deleted`, 'Shipment record deleted.');
  };

  const togglePinShipment = (id: string) => {
    setShipments(prev => prev.map(s => s.id === id ? { ...s, isPinned: !s.isPinned } : s));
    const s = shipments.find(s => s.id === id);
    showToast('info', s?.isPinned ? `Unpinned ${id}` : `Pinned ${id}`, 'Dashboard priority view updated.');
  };

  /**
   * Fix 11 B6: every check runs first; the HBL number then comes from the server (the operational series is numbered
   * at creation). A number typed by hand is kept when nobody used it. New HBLs get a UUID id.
   */
  const addHBL = async (input: HBL, opts?: { polCode?: string; fpodCode?: string; silent?: boolean }): Promise<HBL | null> => {
    let hbl = input;
    if (isSamePort(hbl.portOfLoading, hbl.portOfDischarge)) {
      showToast('error', 'Same Port of Loading and Discharge', samePortMessage(hbl.portOfLoading));
      addAuditLog('Blocked HBL Save', 'HBL', hbl.hblNumber, `Refused: ${hbl.portOfLoading} to ${hbl.portOfDischarge}`);
      return null;
    }
    const hblSealCheck = findSealConflicts(hbl.containers || [], hbl.shipmentId, shipments);
    if (hblSealCheck.hasConflict) {
      showToast('error', 'Duplicate Seal Number', hblSealCheck.message);
      return null;
    }
    // H1: a DRAFT HBL may still have no container number; issuing it (any status after Draft) needs one.
    if (hbl.status && hbl.status !== 'Draft' && hbl.status !== 'Cancelled' && blankContainerCount(hbl.containers) > 0) {
      showToast('error', 'Container Number Needed', containerNeededMessage('HBL issue', blankContainerCount(hbl.containers)));
      return null;
    }
    for (const c of hbl.containers || []) {
      if (!isBlankContainer(c.containerNumber)) {
        const iso = validateContainerNo(c.containerNumber);
        if (!iso.valid) {
          showToast('error', 'Invalid HBL Container ISO 6346', `${c.containerNumber}: ${iso.message}`);
          return null;
        }
      }
      if ((Number(c.netWeightKg) || 0) > (Number(c.grossWeightKg) || 0)) {
        showToast('error', 'Net Weight Exceeds Gross', `${c.containerNumber || 'Container'}: Net weight cannot exceed gross weight.`);
        return null;
      }
      if (c.containerType) {
        const cap = validateContainerLoadCapacity(c.containerType, 1, Number(c.grossWeightKg) || 0, Number(c.volumeCbm) || undefined);
        if (!cap.valid && cap.error) {
          showToast('error', 'HBL Container Payload Exceeded', cap.error);
          return null;
        }
      }
    }
    // a number typed by hand must not be used already (deleted HBLs included)
    const typedNo = String(hbl.hblNumber || '').trim();
    if (typedNo && usedNumbersOf('HBL').some(n => n.toUpperCase() === typedNo.toUpperCase())
        && !(liveStateRef.current.hbls as HBL[] || []).some(h => h.id === hbl.id)) {
      showToast('error', 'HBL number already used', `${typedNo} is already used. Leave the number empty and the server gives the next one.`);
      return null;
    }
    if (!typedNo) {
      const num = await requestDocNumber('HBL', getSystemDateISO(), { polCode: opts?.polCode || hbl.polCode, fpodCode: opts?.fpodCode || hbl.podCode });
      if (!num.ok) {
        showToast('error', 'HBL not saved', num.offline ? "Couldn't get an HBL number from the server. Nothing was saved; try again when you're online." : num.error);
        return null;
      }
      hbl = { ...hbl, hblNumber: num.number };
    }
    if (!hbl.id || hbl.id === hbl.hblNumber || hbl.id === typedNo) hbl = { ...hbl, id: newRecordId() };
    setHbls(prev => {
      const exists = prev.some(h => h.id === hbl.id || h.hblNumber === hbl.hblNumber);
      if (exists) {
        return prev.map(h => (h.id === hbl.id || h.hblNumber === hbl.hblNumber) ? { ...h, ...hbl } : h);
      }
      return [hbl, ...prev];
    });
    // MBL2: keep the parent MBL's HBL list in step with this HBL
    setMbls(prev => applyHblParent(prev, hbl.hblNumber, hbl.mblNumber));
    // Fix 11 D9: the job's own HBL number is set only when the job has none yet (a job with several HBLs keeps its
    // first; every screen finds a job's HBLs by hbl.shipmentId through hblsOfJob)
    if (hbl.shipmentId) {
      // The free days written on the HBL are the free days of the job (Container Control, DO and arrival notice read the job)
      const hblFree = Number(hbl.freeDaysQty);
      const job = (liveStateRef.current.shipments as Shipment[] || []).find(j => j.id === hbl.shipmentId);
      const patch: Partial<Shipment> = { ...(!job?.hblNo ? { hblNo: hbl.hblNumber } : {}), ...(hblFree > 0 ? { freeDaysQty: hblFree } : {}) };
      if (Object.keys(patch).length > 0) updateShipment(hbl.shipmentId, patch, { quiet: true });
    }
    // BRD2: warn (does not block) when another open HBL has the same shipper, weight, vessel and MBL
    const twin = findDuplicateOpenHbl(hbl, hbls);
    if (twin) {
      showToast('warning', 'Possible Duplicate HBL', `${twin.hblNumber} already has the same shipper, weight, vessel and MBL as ${hbl.hblNumber}. Check this is not a double entry.`);
      addAuditLog('Possible Duplicate HBL', 'HBL', hbl.hblNumber, `Same shipper, weight, vessel and MBL as ${twin.hblNumber}`);
    }
    addAuditLog('Created HBL', 'HBL', hbl.hblNumber, `Generated House B/L for ${hbl.shipperName}`);
    if (!opts?.silent) showToast('success', `HBL ${hbl.hblNumber} Created`, `${hbl.status === 'Draft' ? 'Draft saved' : 'Saved'}.`);
    return hbl;
  };

  const updateHBL = (id: string, updates: Partial<HBL>, opts?: { creditOverrideReason?: string; quiet?: boolean }): boolean => {
    const existing = hbls.find(h => h.id === id);
    // Fix 11 D9: only the allowed next status (Draft -> Issued | Cancelled; Issued -> released / surrendered / switched / cancelled)
    if (existing && updates.status && updates.status !== existing.status) {
      const moveProblem = hblStatusMoveProblem(existing.status, updates.status);
      if (moveProblem) {
        showToast('error', 'HBL status not changed', moveProblem);
        addAuditLog('Blocked HBL status change', 'HBL', existing.hblNumber, moveProblem, existing.status, updates.status);
        return false;
      }
      // Fix 11 D13: issue and release are blocked while the bill-to is on credit hold, unless Finance releases it with a reason
      if ((HBL_RELEASE_STATUSES as readonly string[]).includes(updates.status)) {
        const job = shipments.find(sh => sh.id === existing.shipmentId);
        const billTo = job ? parties.find(p => p.id === defaultBillToPartyIds(job as any).billToId) : undefined;
        const problem = jobCreditProblem(job as any, billTo as any, invoices, formatINRFull, openingBalances);
        if (problem) {
          const reason = String(opts?.creditOverrideReason || '').trim();
          if (!reason || !can(currentUser, 'credit.release')) {
            const msg = `${existing.hblNumber} cannot be ${updates.status === 'Issued' ? 'issued' : 'released'}: ${problem}. ${can(currentUser, 'credit.release') ? 'Type a reason to release the credit hold.' : 'Ask Finance or a Super Admin to release the credit hold.'}`;
            showToast('error', 'Credit hold', msg);
            addAuditLog('BLOCKED_CREDIT_HOLD', 'HBL', existing.hblNumber, msg);
            return false;
          }
          addAuditLog('CREDIT_HOLD_RELEASED', 'HBL', existing.hblNumber, `${currentUser.name} (${currentUser.role}) released the credit hold to move ${existing.hblNumber} to ${updates.status}: ${problem}. Reason: ${reason}`);
        }
      }
    }
    if (existing && (updates.portOfLoading !== undefined || updates.portOfDischarge !== undefined)) {
      const pol = updates.portOfLoading ?? existing.portOfLoading;
      const pod = updates.portOfDischarge ?? existing.portOfDischarge;
      if (isSamePort(pol, pod)) {
        showToast('error', 'Same Port of Loading and Discharge', samePortMessage(pol));
        return false;
      }
    }
    // Fix 9 (A7): issuing an HBL final is for Operations / Super Admin (or a role ticked for it)
    if (existing && existing.status === 'Draft' && updates.status && updates.status !== 'Draft' && updates.status !== 'Cancelled') {
      if (!requirePermission('hbl.issueFinal', existing.hblNumber)) return false;
    }
    if (existing && updates.status === 'Cancelled' && existing.status !== 'Cancelled') {
      if (!requirePermission('hbl.cancel', existing.hblNumber)) return false;
    }
    // H1: moving a DRAFT HBL on to Issued (final) is where a container number is really needed.
    if (existing && (existing.status === 'Draft') && updates.status && updates.status !== 'Draft' && updates.status !== 'Cancelled') {
      const nextHblContainers = updates.containers || existing.containers || [];
      if (blankContainerCount(nextHblContainers) > 0) {
        showToast('error', 'Container Number Needed', containerNeededMessage('HBL issue', blankContainerCount(nextHblContainers)));
        return false;
      }
    }
    if (updates.containers) {
      const hblSealCheck = findSealConflicts(updates.containers, existing?.shipmentId, shipments, existing?.containers || []);
      if (hblSealCheck.hasConflict) {
        showToast('error', 'Duplicate Seal Number', hblSealCheck.message);
        return false;
      }
      for (const c of updates.containers) {
        if (!isBlankContainer(c.containerNumber)) {
          const iso = validateContainerNo(c.containerNumber);
          if (!iso.valid) {
            showToast('error', 'Invalid HBL Container ISO 6346', `${c.containerNumber}: ${iso.message}`);
            return false;
          }
        }
        if ((Number(c.netWeightKg) || 0) > (Number(c.grossWeightKg) || 0)) {
          showToast('error', 'Net Weight Exceeds Gross', `${c.containerNumber || 'Container'}: Net weight cannot exceed gross weight.`);
          return false;
        }
        const cap = validateContainerLoadCapacity(c.containerType || "40'HC", 1, Number(c.grossWeightKg) || 0, Number(c.volumeCbm) || undefined);
        if (!cap.valid && cap.error) {
          showToast('error', 'HBL Container Payload Exceeded', cap.error);
          return false;
        }
      }
    }
    const diff = formatAuditDiff(existing as any, updates as any);
    setHbls(prev => prev.map(h => h.id === id ? { ...h, ...updates } : h));
    if (existing?.shipmentId && Number(updates.freeDaysQty) > 0) {
      updateShipment(existing.shipmentId, { freeDaysQty: Number(updates.freeDaysQty) });
    }
    // MBL2: if the parent MBL changed, move this HBL between the MBLs' lists
    if (existing && updates.mblNumber !== undefined && updates.mblNumber !== existing.mblNumber) {
      setMbls(prev => applyHblParent(prev, existing.hblNumber, updates.mblNumber || ''));
    }
    if (existing) {
      const merged = { ...existing, ...updates } as HBL;
      const twin = findDuplicateOpenHbl(merged, hbls);
      if (twin && (updates.shipperName !== undefined || updates.grossWeightKg !== undefined || updates.oceanVessel !== undefined || updates.mblNumber !== undefined)) {
        showToast('warning', 'Possible Duplicate HBL', `${twin.hblNumber} already has the same shipper, weight, vessel and MBL as ${merged.hblNumber}.`);
      }
    }
    addAuditLog(
      'Updated HBL',
      'HBL',
      existing?.hblNumber || id,
      `Updated HBL fields: ${diff.keys.join(', ') || Object.keys(updates).join(', ')}`,
      diff.oldValue,
      diff.newValue
    );
    if (!opts?.quiet) showToast('info', `HBL ${existing?.hblNumber || id} updated`, updates.status && updates.status !== existing?.status ? `Now ${updates.status}.` : 'Changes saved.');
    return true;
  };

  // Fix 9 C14: amend an issued HBL (reason required; a revision with old -> new is saved). After surrender / telex only a
  // Super Admin may amend, with a reason (audit row).
  const amendHBL = (id: string, updates: Partial<HBL>, reason: string): boolean => {
    const existing = hbls.find(h => h.id === id);
    if (!existing) return false;
    if (!requirePermission('hbl.amend', existing.hblNumber)) return false;
    const rule = hblAmendRule(existing, currentUser?.role);
    if (!rule.allowed) {
      showToast('error', `HBL ${existing.hblNumber} not amended`, rule.blockReason);
      addAuditLog('Blocked HBL Amendment', 'HBL', existing.hblNumber, rule.blockReason);
      return false;
    }
    if (!reason.trim()) { showToast('error', 'Reason needed', 'Type why the HBL is amended. It prints in the history.'); return false; }
    const changes = hblChanges(existing, updates);
    if (changes.length === 0) { showToast('info', 'No changes', `HBL ${existing.hblNumber} is unchanged.`); return false; }
    const pol = updates.portOfLoading ?? existing.portOfLoading;
    const pod = updates.portOfDischarge ?? existing.portOfDischarge;
    if (isSamePort(pol, pod)) { showToast('error', 'Same Port of Loading and Discharge', samePortMessage(pol)); return false; }
    const revision = nextRevision(existing, changes, reason, currentUser?.name || 'User', getNow().toISOString(), rule.needsSuperAdminOverride);
    setHbls(prev => prev.map(h => (h.id === id ? { ...h, ...updates, revisions: [...(h.revisions || []), revision] } : h)));
    addAuditLog(
      rule.needsSuperAdminOverride ? 'Amended HBL after release (Super Admin)' : 'Amended HBL',
      'HBL',
      existing.hblNumber,
      `Rev ${revision.rev}. Reason: ${reason.trim()}. ${changes.map(c => `${c.field}: ${c.from} -> ${c.to}`).join('; ')}`,
      changes.map(c => `${c.field}: ${c.from}`).join('; '),
      changes.map(c => `${c.field}: ${c.to}`).join('; '),
    );
    showToast('success', `HBL ${existing.hblNumber} amended`, `Saved as Rev ${revision.rev}. The print shows AMENDED - Rev ${revision.rev}.`);
    return true;
  };

  // Fix 9 C14: cancel an HBL with a reason; blocked by a DO or an issued invoice (named). The record stays.
  const cancelHBL = (id: string, reason: string): boolean => {
    const existing = hbls.find(h => h.id === id);
    if (!existing) return false;
    if (!requirePermission('hbl.cancel', existing.hblNumber)) return false;
    if (existing.status === 'Cancelled') { showToast('info', 'Already cancelled', `HBL ${existing.hblNumber} is already cancelled.`); return false; }
    if (!reason.trim()) { showToast('error', 'Reason needed', 'Type why the HBL is cancelled.'); return false; }
    const blockers = hblCancelBlockers(existing, { deliveryOrders, invoices });
    if (blockers.length > 0) {
      showToast('error', `HBL ${existing.hblNumber} not cancelled`, blockers.join(' '));
      addAuditLog('Blocked HBL Cancel', 'HBL', existing.hblNumber, blockers.join(' '));
      return false;
    }
    const at = getNow().toISOString();
    setHbls(prev => prev.map(h => (h.id === id ? { ...h, status: 'Cancelled', cancelReason: reason.trim(), cancelledAt: at, cancelledBy: currentUser?.name || 'User' } : h)));
    addAuditLog('Cancelled HBL', 'HBL', existing.hblNumber, `Reason: ${reason.trim()}`, existing.status, 'Cancelled');
    showToast('success', `HBL ${existing.hblNumber} cancelled`, 'The record is kept with a CANCELLED mark.');
    return true;
  };

  /**
   * Fix 11 D10: the MBL number goes on the MBL's own job and on the job of every HBL linked to it (job.mblNo is read
   * by DO matching, tracking and prints). Only a blank job MBL number is filled; one already typed is never overwritten.
   */
  const linkMblToJobs = (mblNumber: string, linkedHbls: string[], ownJobId?: string) => {
    const no = String(mblNumber || '').trim();
    if (!no) return;
    const jobIds = new Set<string>();
    if (ownJobId) jobIds.add(ownJobId);
    for (const hn of linkedHbls || []) {
      const h = hbls.find(x => String(x.hblNumber).toUpperCase() === String(hn).toUpperCase());
      if (h?.shipmentId) jobIds.add(h.shipmentId);
    }
    if (jobIds.size === 0) return;
    setShipments(prev => prev.map(j => (jobIds.has(j.id) && String(j.mblNo || '').trim() !== no && !String(j.mblNo || '').trim() ? { ...j, mblNo: no } : j)));
    // Fix 14 T3: an IGM line of these HBLs that is still waiting for its MBL number gets it (a typed one stays)
    const hblNos = [...(linkedHbls || []), ...hbls.filter(h => h.shipmentId && jobIds.has(h.shipmentId)).map(h => h.hblNumber)];
    setIgmRecords(prev => fillIgmMbl(prev, hblNos, no));
  };

  const addMBL = (mbl: MBL, directorOverrideReason?: string) => {
    // Fix 11 G1: the data layer checks the role too (not only the button)
    if (!requirePermission('mbl.edit', mbl.mblNumber)) return;
    if (isSamePort(mbl.pol, mbl.pod)) {
      showToast('error', 'Same Port of Loading and Discharge', samePortMessage(mbl.pol));
      addAuditLog('Blocked MBL Save', 'MBL', mbl.mblNumber, `Refused: ${mbl.pol} to ${mbl.pod}`);
      return;
    }
    // MBL2: an MBL with a listed issue (carrier vs vessel, POD, weight ...) needs a Director's logged reason
    // C11: a second MBL with the same number is refused and the warning names the number (it used to merge silently)
    const dupMbl = findDuplicateMbl(mbls, mbl.mblNumber, mbl.id);
    if (dupMbl) {
      showToast('error', `Duplicate MBL ${String(mbl.mblNumber).toUpperCase()}`, duplicateMblMessage(mbl.mblNumber, dupMbl));
      addAuditLog('Blocked MBL Save', 'MBL', mbl.mblNumber, `Refused: MBL number ${mbl.mblNumber} already recorded`);
      return;
    }
    const alreadySaved = mbls.some(m => m.id === mbl.id || m.mblNumber === mbl.mblNumber);
    if (!alreadySaved) {
      const rec = reconcileMblRecord(mbl, hbls, mbls);
      const listedIssues = rec.issues.filter(i => !/^No HBLs linked/i.test(i));
      if (listedIssues.length > 0) {
        const reason = (directorOverrideReason || '').trim();
        if (!(can(currentUser, 'mbl.override') && reason.length >= 5)) {
          showToast('error', `MBL ${mbl.mblNumber} Not Saved (${listedIssues.length} Issue${listedIssues.length === 1 ? '' : 's'})`, `${listedIssues[0]} Fix the issue, or a Director must enter a reason.`);
          addAuditLog('Blocked MBL Save', 'MBL', mbl.mblNumber, `Refused: ${listedIssues.join(' | ')}`);
          return;
        }
        addAuditLog('Director Override on MBL', 'MBL', mbl.mblNumber, `Saved with ${listedIssues.length} issue(s). Director Reason: ${reason}`, listedIssues.join(' | '), 'saved');
      }
    }
    for (const c of mbl.containerNumbers || []) {
      if (isBlankContainer(c)) continue; // H1: no number yet is fine on an MBL until the container is known
      const iso = validateContainerNo(c);
      if (!iso.valid) {
        showToast('error', 'Invalid MBL Container ISO 6346', `${c}: ${iso.message}`);
        return;
      }
      const dup = findActiveContainerConflicts(c, mbl.id, [], mbls);
      if (dup.mblConflicts.length > 0) {
        showToast('error', 'Duplicate Container Across MBLs', dup.message);
        return;
      }
    }
    setMbls(prev => {
      const exists = prev.some(m => m.id === mbl.id || m.mblNumber === mbl.mblNumber);
      if (exists) {
        return prev.map(m => (m.id === mbl.id || m.mblNumber === mbl.mblNumber) ? { ...m, ...mbl } : m);
      }
      return [mbl, ...prev];
    });
    // MBL2: every HBL listed on this MBL points back to it
    const linked = applyMblChildren(mbls, hbls, mbl.mblNumber, mbl.linkedHbls || []);
    setHbls(linked.hbls);
    linkMblToJobs(mbl.mblNumber, mbl.linkedHbls || [], mbl.shipmentId);
    addAuditLog('Logged MBL', 'MBL', mbl.mblNumber, `Carrier MBL recorded for ${mbl.carrierName}`);
    showToast('success', `MBL ${mbl.mblNumber} Saved`, 'Reconciliation and container linked.');
  };

  const updateMBL = (id: string, updates: Partial<MBL> & { directorOverrideReason?: string }) => {
    const existing = mbls.find(m => m.id === id);
    if (!requirePermission('mbl.edit', existing?.mblNumber || id)) return false;
    if (existing && (updates.pol !== undefined || updates.pod !== undefined)) {
      const pol = updates.pol ?? existing.pol;
      const pod = updates.pod ?? existing.pod;
      if (isSamePort(pol, pod)) {
        showToast('error', 'Same Port of Loading and Discharge', samePortMessage(pol));
        return false;
      }
    }
    if (updates.containerNumbers && blockBadContainers({ containerNumbers: updates.containerNumbers }, 'MBL')) return false;
    if (existing) {
      const { directorOverrideReason, ...cleanUpdates } = updates;
      const candidate: MBL = { ...existing, ...cleanUpdates };
      const rec = reconcileMblRecord(candidate, hbls, mbls);
      const isReleaseStatus =
        updates.status === 'Originals Received' ||
        updates.status === 'Telex Released' ||
        updates.status === 'Surrendered';
      const touchesStructure =
        updates.containerNumbers !== undefined ||
        updates.linkedHbls !== undefined ||
        updates.totalWeightKg !== undefined ||
        updates.carrierScac !== undefined ||
        updates.carrierName !== undefined ||
        updates.vesselVoyage !== undefined ||
        updates.pol !== undefined ||
        updates.pod !== undefined;
      if (!rec.isReconciled && (isReleaseStatus || touchesStructure)) {
        const overrideTxt = (directorOverrideReason || '').trim();
        if (!(can(currentUser, 'mbl.override') && overrideTxt.length >= 5)) {
          showToast(
            'error',
            `MBL ${existing.mblNumber} Action Blocked (${rec.issues.length} Issue${rec.issues.length === 1 ? '' : 's'})`,
            `${rec.issues[0]} Resolve all reconciliation issues (or Director override with reason) before changing status or linking.`
          );
          addAuditLog('Blocked MBL Update', 'MBL', existing.mblNumber, `Refused ${updates.status || 'save'}: ${rec.issues.join(' | ')}`);
          return false;
        }
        addAuditLog(
          'Director Override on MBL',
          'MBL',
          existing.mblNumber,
          `Override Reason: ${overrideTxt} (${rec.issues.length} issues bypassed)`,
          existing.status,
          updates.status || existing.status
        );
      }
      updates = cleanUpdates;
    }
    const diff = formatAuditDiff(existing as any, updates as any);
    setMbls(prev => prev.map(m => m.id === id ? { ...m, ...updates } : m));
    // MBL2: when the HBL list changes, every HBL's parent MBL is updated to match
    if (existing && updates.linkedHbls) {
      const linked = applyMblChildren(mbls, hbls, existing.mblNumber, updates.linkedHbls);
      setHbls(linked.hbls);
      setMbls(prev => prev.map(m => (m.id === id ? { ...m, ...updates } : linked.mbls.find(x => x.id === m.id) || m)));
      linkMblToJobs(existing.mblNumber, updates.linkedHbls, updates.shipmentId ?? existing.shipmentId);
    } else if (existing && updates.shipmentId) {
      linkMblToJobs(existing.mblNumber, existing.linkedHbls || [], updates.shipmentId);
    }
    addAuditLog(
      'Updated MBL',
      'MBL',
      existing?.mblNumber || id,
      `Updated MBL fields: ${diff.keys.join(', ') || Object.keys(updates).join(', ')}`,
      diff.oldValue,
      diff.newValue
    );
    showToast('info', `MBL ${existing?.mblNumber || id} updated`, updates.status && updates.status !== existing?.status ? `Now ${updates.status}.` : 'Changes saved.');
  };

  // Fix 9 C4: edit a saved MBL. Before Issued any field may change; after Issued a reason is required and the change is
  // listed in the MBL's history (old -> new); after Telex Released (or Cancelled) the edit is refused with the reason.
  const editMBL = (id: string, updates: Partial<MBL>, reason = '', directorOverrideReason?: string): boolean => {
    const existing = mbls.find(m => m.id === id);
    if (!existing) return false;
    if (!requirePermission('mbl.edit', existing.mblNumber)) return false;
    const rule = mblEditRule(existing);
    if (!rule.allowed) {
      showToast('error', `MBL ${existing.mblNumber} not edited`, rule.blockReason);
      addAuditLog('Blocked MBL Edit', 'MBL', existing.mblNumber, rule.blockReason);
      return false;
    }
    const changes = mblChanges(existing, updates);
    if (changes.length === 0) { showToast('info', 'No changes', `MBL ${existing.mblNumber} is unchanged.`); return true; }
    if (rule.needsReason && !reason.trim()) {
      showToast('error', 'Reason needed', `MBL ${existing.mblNumber} is ${existing.status}: type why it is changed.`);
      return false;
    }
    if (updates.mblNumber && findDuplicateMbl(mbls, updates.mblNumber, existing.id)) {
      showToast('error', `Duplicate MBL ${String(updates.mblNumber).toUpperCase()}`, duplicateMblMessage(updates.mblNumber, findDuplicateMbl(mbls, updates.mblNumber, existing.id)!));
      return false;
    }
    const entry: MblHistoryEntry = { at: getNow().toISOString(), by: currentUser?.name || 'User', action: 'Edited', reason: reason.trim() || 'Edited before issue', changes };
    // Fix 13: a refused save (reconciliation, bad container) is not reported as saved
    if (updateMBL(id, { ...updates, history: [...(existing.history || []), entry], ...(directorOverrideReason ? { directorOverrideReason } : {}) } as any) === false) return false;
    addAuditLog('Edited MBL', 'MBL', existing.mblNumber, `${reason.trim() ? `Reason: ${reason.trim()}. ` : ''}${changes.map(c => `${c.field}: ${c.from} -> ${c.to}`).join('; ')}`, changes.map(c => `${c.field}: ${c.from}`).join('; '), changes.map(c => `${c.field}: ${c.to}`).join('; '));
    return true;
  };

  // Fix 9 C4: cancel an MBL with a reason. Blocked while a DO is issued on any linked HBL. The record stays (status Cancelled).
  const cancelMBL = (id: string, reason: string): boolean => {
    const existing = mbls.find(m => m.id === id);
    if (!existing) return false;
    if (!requirePermission('mbl.cancel', existing.mblNumber)) return false;
    if (existing.status === 'Cancelled') { showToast('info', 'Already cancelled', `MBL ${existing.mblNumber} is already cancelled.`); return false; }
    if (!reason.trim()) { showToast('error', 'Reason needed', 'Type why the MBL is cancelled.'); return false; }
    const block = mblCancelBlock(existing, deliveryOrders);
    if (block) {
      showToast('error', `MBL ${existing.mblNumber} not cancelled`, block);
      addAuditLog('Blocked MBL Cancel', 'MBL', existing.mblNumber, block);
      return false;
    }
    const at = getNow().toISOString();
    const by = currentUser?.name || 'User';
    const entry: MblHistoryEntry = { at, by, action: 'Cancelled', reason: reason.trim(), changes: [{ field: 'Status', from: existing.status, to: 'Cancelled' }] };
    setMbls(prev => prev.map(m => (m.id === id ? { ...m, status: 'Cancelled', cancelledAt: at, cancelledBy: by, cancelReason: reason.trim(), reconciled: false, history: [...(m.history || []), entry] } : m)));
    addAuditLog('Cancelled MBL', 'MBL', existing.mblNumber, `Reason: ${reason.trim()}`, existing.status, 'Cancelled');
    showToast('success', `MBL ${existing.mblNumber} cancelled`, 'The record is kept with a CANCELLED mark.');
    return true;
  };


  // Fix 9 C15: the box keeps the last D&D day billed and its D&D invoice ids, worked out from the invoices (so a cancel frees days)
  const [ddInvoiceDraft, setDdInvoiceDraft] = useState<DdInvoiceDraft | null>(null);
  const openDdInvoice = (draft: DdInvoiceDraft) => {
    if (!requirePermission('dd.createInvoice', draft.containerNumber)) return;
    setDdInvoiceDraft(draft);
  };
  const closeDdInvoice = () => setDdInvoiceDraft(null);
  // Fix 15b S1 / F2: "Raise the sales invoice" / "Make invoice draft" open the same Create Invoice form on this job
  const [jobInvoiceDraft, setJobInvoiceDraft] = useState<string | null>(null);
  const openJobInvoice = (jobId: string) => { if (String(jobId || '').trim()) setJobInvoiceDraft(String(jobId).trim()); };
  const closeJobInvoice = () => setJobInvoiceDraft(null);

  const syncDdBilling = (nextInvoices: Invoice[], containerNumber: string, shipmentId?: string) => {
    const box = String(containerNumber || '').replace(/\s+/g, '').toUpperCase();
    const sid = shipmentId ? String(shipmentId) : '';
    // B8: billing info is stamped on the box occurrence for this job only, so a reused box on another job is untouched.
    const upTo = ddBilledUpTo(nextInvoices as any[], box, sid);
    const ids = ddInvoicesFor(nextInvoices as any[], box, sid).map(i => String(i.id));
    setManagedContainers(prev => prev.map(c => {
      if (String(c.containerNumber || '').replace(/\s+/g, '').toUpperCase() !== box) return c;
      if (sid && String(c.shipmentId || '') !== sid) return c;
      return { ...c, ddBilledUpTo: upTo, ddInvoiceIds: ids };
    }));
  };

  const updateInvoice = (invoiceId: string, patch: Partial<Invoice>) => {
    setInvoices(prev => prev.map(inv => (inv.id === invoiceId || inv.invoiceNumber === invoiceId ? { ...inv, ...patch } : inv)));
  };

  /**
   * Fix 11 B6: every check runs first; only when all pass does the invoice get its number from the server (a blocked
   * save uses up no number). `allocateNumber` false keeps a number typed by hand (it must belong to the series of the
   * invoice's OWN date and never be used before). Offline: saved as Draft with no number, issued later.
   * New invoices get a UUID id; the number lives only in invoiceNumber.
   */
  const addInvoice = async (invoice: Invoice, opts?: { allocateNumber?: boolean }): Promise<Invoice | null> => {
    let normalized = normalizeInvoiceRecord(invoice);
    const allocate = Boolean(opts?.allocateNumber) || !String(normalized.invoiceNumber || '').trim();
    if (!normalized.id || (allocate && normalized.id === normalized.invoiceNumber)) normalized = { ...normalized, id: newRecordId() };
    // Fix 9 C15: a D&D invoice needs dd.createInvoice, and never bills a day that is already billed
    if (normalized.ddContainerNumber) {
      if (!requirePermission('dd.createInvoice', normalized.ddContainerNumber)) return null;
      // Fix 11 E7: per clock (a detention bill is not blocked by the demurrage days already billed); an invoice that
      // names no clock is checked against every clock of the box, as before
      const clockTo = (normalized as any).ddClockTo as Record<string, string> | undefined;
      const kinds = clockTo ? Object.keys(clockTo) : (normalized as any).ddClockKind ? [(normalized as any).ddClockKind] : [];
      const upTo = kinds.length === 0
        ? ddBilledUpTo(invoices as any[], normalized.ddContainerNumber, normalized.shipmentId)
        : kinds.map(k => ddBilledUpToClock(invoices as any[], normalized.ddContainerNumber!, normalized.shipmentId, k as any)).filter(Boolean).sort().pop() || '';
      const overlaps = kinds.length > 1 && clockTo
        ? kinds.some(k => { const u = ddBilledUpToClock(invoices as any[], normalized.ddContainerNumber!, normalized.shipmentId, k as any); return Boolean(u) && String(clockTo[k]).slice(0, 10) <= u; })
        : Boolean(upTo && normalized.ddFrom && String(normalized.ddFrom).slice(0, 10) <= upTo);
      if (overlaps) {
        const msg = `${normalized.ddContainerNumber} is already billed up to ${formatDateStandard(upTo)}. Open Create D&D invoice again for the days after that.`;
        showToast('error', 'D&D days already billed', msg);
        addAuditLog('Blocked D&D Invoice', 'Invoicing', normalized.invoiceNumber, msg);
        return null;
      }
    }
    // Fix 9 (A7): a draft may be saved by anyone who can open Invoicing; issuing needs Finance / Super Admin
    if (normalized.status !== 'Draft' && normalized.invoiceType !== 'Credit Note' && !requirePermission('invoice.issue', normalized.invoiceNumber)) return null;
    if (normalized.invoiceType === 'Credit Note' && !requirePermission('creditNote.create', normalized.invoiceNumber)) return null;
    // I5 / Fix 11 B6: a number typed by hand must be in the series of the invoice's OWN financial year (not today's),
    // in its own series (credit / debit notes, proforma), and never used before (deleted invoices included).
    if (!allocate) {
      const kind = invoiceDocType(normalized);
      const usedNumbers = usedNumbersOf(kind);
      const typed = String(normalized.invoiceNumber || '').trim();
      const fy = getCurrentFinancialYear(normalized.invoiceDate);
      let err: string | null = null;
      if (kind === 'INVOICE' || kind === 'CREDIT_NOTE') {
        err = validateSeriesNumber(typed, { prefix: numberingConfig.invoicePrefix, fy, isCreditNote: kind === 'CREDIT_NOTE' }, usedNumbers);
      } else {
        const p = parseInvoiceSeriesNumber(typed);
        const want = kind === 'DEBIT_NOTE' ? 'DN' : 'PF';
        if (!p || p.fy !== fy || p.kind !== want) err = `Number ${typed} is not in the ${kind === 'DEBIT_NOTE' ? 'debit note' : 'proforma'} series of ${fy}. Leave the number empty and the server gives the next one.`;
        else if (usedNumbers.some(n => n.toUpperCase() === typed.toUpperCase())) err = `Number ${typed} has already been used. Each number can be used only once.`;
      }
      if (err) {
        showToast('error', 'Invoice Number Not Accepted', err);
        addAuditLog('Blocked Invoice Number', 'Invoicing', typed || '(blank)', err);
        return null;
      }
    }
    // Fix 11 F2: every charge needs its SAC and GST rate in the Charge Master (no guessed rate) before it is issued
    if (normalized.invoiceType !== 'Credit Note') {
      const cmProblems = invoiceChargeMasterProblems(normalized.lineItems || [], chargeMaster, Boolean(normalized.isExport));
      if (cmProblems.length > 0) {
        showToast('error', 'Charge Master missing', `${cmProblems.join('; ')}.`);
        addAuditLog('Blocked Invoice', 'Invoicing', normalized.invoiceNumber || '(new)', cmProblems.join('; '));
        return null;
      }
    }
    if (normalized.invoiceType !== 'Credit Note') {
      const gstCheck = validateInvoiceGstOverrides(
        normalized.lineItems || [],
        chargeMaster,
        Boolean(normalized.isExport),
        'PER_LINE'
      );
      if (gstCheck.missingReasons.length > 0) {
        const first = gstCheck.missingReasons[0];
        showToast(
          'error',
          'GST Override Reason Required',
          `Line "${first.description}" uses ${first.actualRate}% GST (Charge Master expects ${first.expectedRate}%). Enter an override reason.`
        );
        return null;
      }
      if (gstCheck.approvedOverrides.length > 0) {
        const overrideSummary = gstCheck.approvedOverrides
          .map(e => `${e.description} (${e.actualRate}% vs CM ${e.expectedRate}%: ${e.reason})`)
          .join('; ');
        addAuditLog('GST Rate Override', 'Invoicing', normalized.invoiceNumber, overrideSummary);
      }
    }
    const linkedJob = normalized.shipmentId ? shipments.find(s => s.id === normalized.shipmentId) : undefined;
    // Fix 11 D13: a cancelled or deleted job is not invoiced (a credit note on its old invoice still is)
    if (normalized.shipmentId && normalized.invoiceType !== 'Credit Note') {
      const jobGone = !linkedJob || (linkedJob as any).deletedAt || linkedJob.deleted_at || linkedJob.status === 'cancelled';
      if (jobGone) {
        const msg = `Job ${normalized.shipmentId} is ${!linkedJob || (linkedJob as any).deletedAt || linkedJob.deleted_at ? 'deleted' : 'cancelled'}; it cannot be invoiced.`;
        showToast('error', 'Not saved', msg);
        addAuditLog('Blocked Invoice', 'Invoicing', normalized.invoiceNumber || normalized.id, msg);
        return null;
      }
    }
    if (linkedJob && normalized.invoiceType !== 'Credit Note' && normalized.status !== 'Draft') {
      const revCheck = computeInvoiceVsPlannedRevenue(linkedJob, [normalized, ...invoices]);
      if (revCheck.exceeds105Pct) {
        const directorReason = ((normalized as any).overBillingReason || '').trim();
        // I4: only a Director (super admin) may override, and the reason is logged
        if (!directorReason || !can(currentUser, 'invoice.overbill')) {
          const msg = `Blocked issuing ${normalized.invoiceNumber}: Active invoiced net ₹${revCheck.netInvoicedINR.toLocaleString('en-IN')} exceeds 105% of planned revenue ₹${revCheck.plannedRevenueINR.toLocaleString('en-IN')} (+${revCheck.variancePct}%). A Director must enter an override reason, or raise a Credit Note first.`;
          addAuditLog('Blocked Over-Billing >105%', 'Invoicing', normalized.invoiceNumber, msg);
          showToast('error', `Issuing Blocked on ${linkedJob.id} (>105%)`, msg);
          return null;
        }
        addAuditLog(
          'Director Override (>105% Revenue)',
          'Invoicing',
          normalized.invoiceNumber,
          `Issued ${normalized.invoiceNumber} despite >105% variance (+${revCheck.variancePct}%) — Director Reason: ${directorReason}`,
          `planned: ₹${revCheck.plannedRevenueINR}`,
          `netInvoiced: ₹${revCheck.netInvoicedINR}`
        );
      }
    }
    // Fix 11 B6: every check passed: only now is a number taken from the server
    if (allocate) {
      const res = await requestDocNumber(invoiceDocType(normalized), normalized.invoiceDate);
      if (!res.ok && !res.offline) {
        showToast('error', 'Not saved', res.error);
        return null;
      }
      if (!res.ok) {
        normalized = { ...normalized, invoiceNumber: '', status: 'Draft' };
        showToast('warning', 'Saved as Draft', NUMBER_OFFLINE_MESSAGE);
        addAuditLog('Saved Invoice as Draft (no number)', 'Invoicing', normalized.id, NUMBER_OFFLINE_MESSAGE);
      } else {
        normalized = { ...normalized, invoiceNumber: res.number };
      }
    }
    const nextInvoices = [normalized, ...(liveStateRef.current.invoices as Invoice[] || invoices)];
    setInvoices(prev => [normalized, ...prev.filter(i => i.id !== normalized.id)]);
    if (normalized.status === 'Draft' && !normalized.invoiceNumber) return normalized;
    // Fix 11 D13: the job's charges on an issued invoice are marked invoiced (with its id), so the next invoice does not
    // pull them again
    if (normalized.status !== 'Draft' && normalized.invoiceType !== 'Proforma' && normalized.invoiceType !== 'Credit Note' && normalized.shipmentId) {
      const billed = normalized;
      setShipments(prev => prev.map(j => (j.id === billed.shipmentId ? { ...j, charges: markChargesInvoiced(j.charges, billed) } : j)));
    }
    if (normalized.ddContainerNumber) syncDdBilling(nextInvoices, normalized.ddContainerNumber, normalized.shipmentId);
    addAuditLog('Generated Invoice', 'Invoicing', normalized.invoiceNumber, `Billed to ${normalized.billToPartyName} for ₹${normalized.grandTotal.toLocaleString('en-IN')}${normalized.ddContainerNumber ? ` (D&D ${normalized.ddContainerNumber}: ${formatDateStandard(normalized.ddFrom || '')} to ${formatDateStandard(normalized.ddTo || '')})` : ''}`);
    showToast('success', `Invoice ${normalized.invoiceNumber} Generated`, `GST Tax invoice created for ₹${normalized.grandTotal.toLocaleString('en-IN')}`);
    return normalized;
  };


  // Fix 9 C13: each receipt is one entry in invoice.payments (receipt number from the company series); paid, TDS,
  // balance and status come from invoiceMoney (lib/invoicePayments.ts), the one function every screen uses.
  const recordPayment = async (invoiceId: string, amount: number, mode: string, ref: string, meta?: { receiptDate?: string; receiptUtr?: string; receiptBank?: string; tdsDeductedINR?: number; paymentDateIso?: string; bankAccountId?: string; note?: string; tdsConfirmed?: boolean }): Promise<string | null> => {
    // Fix 14 S8: an imported opening balance is a bill too; its receipts are kept on the opening balance itself
    const opening = openingBalances.find(o => openingInvoiceId(o) === invoiceId);
    const target = opening ? (openingInvoice(opening) as unknown as Invoice) : invoices.find(inv => inv.id === invoiceId);
    if (!target) return null;
    if (!requirePermission('invoice.recordPayment', target.invoiceNumber)) return null;
    const tds = Math.max(0, Number(meta?.tdsDeductedINR) || 0);
    const cash = Number(amount) || 0;
    const open = invoiceMoney(target as any, invoices as any).balance;
    // Fix 11 F2 / F4: no receipt on a Draft / Proforma, never the same UTR twice, TDS over 10% only when confirmed
    const problems = paymentProblems({
      amount: cash, tds, open, date: meta?.paymentDateIso || getSystemDateISO(), mode, todayIso: getSystemDateISO(),
      invoice: target as any,
      duplicate: duplicateUtrOf([...invoices, ...openingInvoices(openingBalances)] as any[], (meta?.receiptUtr || ref || '').trim()),
      tdsConfirmed: meta?.tdsConfirmed,
    });
    if (problems.length > 0) {
      showToast('error', 'Payment not recorded', problems.join(' '));
      return null;
    }
    // Fix 11 B6: the receipt number comes from the server, in the series of the receipt's own date; a receipt is never
    // recorded without one (offline: nothing is recorded and the person is told, the form keeps what was typed).
    const receiptRes = await requestDocNumber('RECEIPT', meta?.paymentDateIso || getSystemDateISO());
    if (!receiptRes.ok) {
      showToast('error', 'Payment not recorded', receiptRes.offline ? "Couldn't get a receipt number from the server. Nothing was recorded; try again when you're online." : receiptRes.error);
      return null;
    }
    const receiptNo = receiptRes.number;
    const bankAcc = (firmDetails?.bankAccounts || []).find(b => b.id === meta?.bankAccountId);
    const payment: InvoicePayment = {
      id: newRecordId('pay'),
      receiptNo,
      date: meta?.paymentDateIso || getSystemDateISO(),
      amount: cash,
      tds,
      mode,
      utr: (meta?.receiptUtr || ref || '').trim(),
      bankAccountId: bankAcc?.id,
      bankLabel: bankAcc ? bankLabelOf(bankAcc) : (meta?.receiptBank || '').trim(),
      note: meta?.note?.trim() || undefined,
      recordedBy: currentUser.name,
      recordedAt: new Date().toISOString(),
    };
    // B9: the correct post-payment open balance (TDS and credit notes netted out) drives the thank-you message.
    const newBal = invoiceMoney(withPayments(target as any, paymentsWithNew(target as any, payment), invoices as any), invoices as any).balance;
    const result = executePaymentReceivedChain(target, cash, mode, payment.utr, currentUser.name, newBal);
    if (opening) setOpeningBalances(prev => prev.map(o => (o.id === opening.id ? { ...o, payments: [...(o.payments || []), payment] } : o)));
    else setInvoices(prev => prev.map(inv => (inv.id === invoiceId ? withPayments(inv as any, paymentsWithNew(inv as any, payment), prev as any) as any : inv)));
    setCommunications(prev => [{ ...result.thankYouMessage, createdBy: currentUser.name }, ...prev]);
    appendAuditItem({
      ...result.auditLog,
      details: `Receipt ${receiptNo}: ₹${cash.toLocaleString('en-IN')} via ${mode}${payment.utr ? ` (UTR / ref ${payment.utr})` : ''}${payment.bankLabel ? ` into ${payment.bankLabel}` : ''}${tds > 0 ? ` and TDS of ₹${tds.toLocaleString('en-IN')}` : ''} on ${formatDateStandard(new Date(`${payment.date}T00:00:00`))}. Open balance now ₹${newBal.toLocaleString('en-IN')}.`,
    });
    showToast('success', `Payment Recorded`, `Receipt ${receiptNo}: ₹${cash.toLocaleString('en-IN')}${tds > 0 ? ` + TDS ₹${tds.toLocaleString('en-IN')}` : ''} against ${target.invoiceNumber || invoiceId}.`);
    return receiptNo;
  };

  /** Fix 9 C13: a reversed receipt stays in the list, marked Reversed, and no longer counts. Nothing is deleted. */
  const reversePayment = (invoiceId: string, paymentId: string, reason: string): boolean => {
    const opening = openingBalances.find(o => openingInvoiceId(o) === invoiceId);
    const target = opening ? (openingInvoice(opening) as unknown as Invoice) : invoices.find(inv => inv.id === invoiceId);
    if (!target) return false;
    if (!requirePermission('invoice.reversePayment', target.invoiceNumber)) return false;
    if (!reason.trim()) {
      showToast('error', 'Reason needed', 'Type why this receipt is reversed (it is kept in the audit log).');
      return false;
    }
    const list = paymentsOf(target as any);
    const p = list.find(x => x.id === paymentId);
    if (!p || p.reversed) {
      showToast('error', 'Not reversed', 'That receipt is not on this invoice or was already reversed.');
      return false;
    }
    const reversed = { at: new Date().toISOString(), by: currentUser.name, reason: reason.trim() };
    const nextList = list.map(x => (x.id === paymentId ? { ...x, reversed } : x));
    const before = invoiceMoney(target as any, invoices as any);
    const after = invoiceMoney(withPayments(target as any, nextList, invoices as any), invoices as any);
    if (opening) setOpeningBalances(prev => prev.map(o => (o.id === opening.id ? { ...o, payments: nextList } : o)));
    else setInvoices(prev => prev.map(inv => (inv.id === invoiceId ? withPayments(inv as any, nextList, prev as any) as any : inv)));
    addAuditLog('Reversed Payment', 'Invoicing', target.invoiceNumber, `Receipt ${p.receiptNo || '(old receipt)'} of ₹${Number(p.amount).toLocaleString('en-IN')} reversed by ${currentUser.name}. Reason: ${reason.trim()}`, `Balance ₹${before.balance.toLocaleString('en-IN')} (${before.status})`, `Balance ₹${after.balance.toLocaleString('en-IN')} (${after.status})`);
    showToast('warning', 'Payment reversed', `${p.receiptNo || 'Old receipt'} no longer counts. Balance on ${target.invoiceNumber}: ₹${after.balance.toLocaleString('en-IN')}.`);
    return true;
  };

  const cancelInvoice = (invoiceId: string, reason: string) => {
    const target = invoices.find(i => i.id === invoiceId || i.invoiceNumber === invoiceId);
    if (!target || !reason.trim()) return;
    // A3: only a Super Admin / Finance user, only an unpaid invoice (checked here as well as on the screen)
    const blocked = cancelBlockReason(target, currentUser.role);
    if (blocked) {
      addAuditLog('Blocked Invoice Cancellation', 'Invoicing', target.invoiceNumber, `${blocked} (${currentUser.name}, ${currentUser.role})`);
      showToast('error', 'Cannot Cancel Invoice', blocked);
      return;
    }
    const afterCancel = invoices.map(inv => (inv.id === target.id ? {
      ...inv,
      status: 'Cancelled' as const,
      cancellationReason: reason.trim(),
      cancelledAt: formatSystemTimestamp(),
      balanceDue: 0,
    } : inv));
    setInvoices(afterCancel);
    // Fix 11 D13: its job charges can be billed again
    if (target.shipmentId) setShipments(prev => prev.map(j => (j.id === target.shipmentId ? { ...j, charges: releaseChargesOf(j.charges, target.id) } : j)));
    // Fix 9 C15: a cancelled D&D invoice frees its days again
    if (target.ddContainerNumber) syncDdBilling(afterCancel, target.ddContainerNumber, target.shipmentId);
    addAuditLog('Cancelled Invoice', 'Invoicing', target.invoiceNumber, `Cancelled by ${currentUser.name} (${currentUser.role}). Reason: ${reason.trim()}`, target.status, 'Cancelled');
    showToast('warning', `Invoice ${target.invoiceNumber} Cancelled`, reason.trim());
  };

  const createCreditNote = async (invoiceId: string, creditAmountINR: number, reason: string, creditDateIso?: string): Promise<Invoice | null> => {
    const orig = invoices.find(i => i.id === invoiceId || i.invoiceNumber === invoiceId);
    if (!orig || creditAmountINR <= 0) return null;
    if (!requirePermission('creditNote.create', orig.invoiceNumber)) return null;
    // Fix 10 A6: a credit note needs a reason, cannot exceed what is still open to credit, and is blocked once the
    // invoice is fully credited (partial credit notes are allowed up to that cap).
    if (!reason.trim()) {
      showToast('error', 'Reason needed', 'Type why this credit note is being issued (it is kept on the note and the audit log).');
      return null;
    }
    if (isFullyCredited(orig as any, invoices as any)) {
      showToast('error', 'Already fully credited', `${orig.invoiceNumber} is already fully credited. No further credit note can be issued against it.`);
      return null;
    }
    const openToCredit = openToCreditINR(orig as any, invoices as any);
    if (creditAmountINR > openToCredit + 1.01) {
      showToast('error', 'Amount too high', `At most ₹${openToCredit.toLocaleString('en-IN')} is still open to credit on ${orig.invoiceNumber}.`);
      return null;
    }
    // AP1: Invoice write-off / credit note > ₹25,000 requires Super Admin / Finance approval unless already approved
    // Fix 11 G2: through can() (Super Admin by default) instead of a role-name check
    if (creditAmountINR > 25000 && !can(currentUser, 'creditNote.large')) {
      const approved = approvalRequests.some(
        r => r.entityType === 'INVOICE_WRITEOFF' && (r.entityId === orig.id || r.entityId === orig.invoiceNumber) && r.status === 'Approved'
      );
      if (!approved) {
        const alreadyPending = approvalRequests.some(
          r => r.entityType === 'INVOICE_WRITEOFF' && (r.entityId === orig.id || r.entityId === orig.invoiceNumber) && r.status === 'Pending'
        );
        if (!alreadyPending) {
          createApprovalRequest({
            ruleId: 'rule-05',
            ruleTitle: 'Invoice Write-Off / Credit Note > ₹25,000',
            entityType: 'INVOICE_WRITEOFF',
            entityId: orig.invoiceNumber,
            entityReference: `Credit Note against ${orig.invoiceNumber} (${orig.billToPartyName})`,
            requestedBy: `${currentUser.name} (${currentUser.role})`,
            requiredRole: 'super_admin',
            amountOrPercent: creditAmountINR,
            reason: reason.trim() || 'High-value credit adjustment requires authorization.',
          });
        }
        showToast('error', 'Approval Required (Write-Off > ₹25,000)', `Credit Note blocked until Super Admin approves ${orig.invoiceNumber} in Approvals.`);
        return null;
      }
    }
    // Fix 11 B6: the credit note number comes from the server, in the series of the credit note's OWN date (and only
    // after every check above passed); offline, nothing is issued (a credit note changes what is owed).
    const cnDateIso = creditDateIso || getSystemDateISO();
    const cnRes = await requestDocNumber('CREDIT_NOTE', cnDateIso);
    if (!cnRes.ok) {
      showToast('error', 'Credit note not issued', cnRes.offline ? "Couldn't get a credit note number from the server. Nothing was issued; try again when you're online." : cnRes.error);
      return null;
    }
    const cnNumber = cnRes.number;
    // D4: the credit note reverses the same lines, taxable value and tax heads as the invoice (in full, or in the same proportion)
    const mirrored = mirrorCreditNoteFields(orig as any, creditAmountINR, reason, String(Date.now()));
    // Fix 11 D16: built from a named list of fields: no receipts, no TDS, no IRN / ack, no D&D days of the invoice
    const cn: Invoice = {
      ...(creditNoteBase(orig as any) as any),
      id: newRecordId(),
      invoiceNumber: cnNumber,
      invoiceType: 'Credit Note',
      invoiceDate: formatDateStandard(new Date(`${cnDateIso}T00:00:00`)),
      dueDate: formatDateStandard(new Date(`${cnDateIso}T00:00:00`)),
      creditNoteForInvoiceId: orig.invoiceNumber,
      lineItems: mirrored.lineItems as any,
      subtotal: mirrored.subtotal,
      cgstAmount: mirrored.cgstAmount,
      sgstAmount: mirrored.sgstAmount,
      igstAmount: mirrored.igstAmount,
      totalTax: mirrored.totalTax,
      roundOff: mirrored.roundOff,
      grandTotal: mirrored.grandTotal,
      amountPaid: 0,
      balanceDue: 0,
      status: 'Issued',
      notes: reason,
    };
    setInvoices(prev => [cn, ...prev.map(inv => {
      if (inv.id !== orig.id) return inv;
      // Fix 9 C13: an invoice with a payments list is recomputed by the shared function (credit notes count there)
      if (Array.isArray((inv as any).payments)) return withPayments(inv as any, (inv as any).payments, [cn, ...prev] as any) as any;
      const updatedBal = Math.max(0, inv.balanceDue - creditAmountINR);
      // Fix 11 C8: cleared by a credit note alone = Credited (not Paid); part-credited with nothing received = Partly credited
      const received = Number(inv.amountPaid || 0) + Number((inv as any).tdsDeductedINR || 0) > 0.005;
      const nextStatus: Invoice['status'] = updatedBal <= 0.005 ? (received ? 'Paid' : 'Credited') : (received ? inv.status : 'Partly credited');
      return { ...inv, balanceDue: updatedBal, status: nextStatus };
    })]);
    // Fix 11 D13: credited in full -> its job charges can be billed again
    try {
      if (orig.shipmentId && invoiceMoney({ ...orig } as any, [cn, ...invoices] as any).status === 'Credited') {
        setShipments(prev => prev.map(j => (j.id === orig.shipmentId ? { ...j, charges: releaseChargesOf(j.charges, orig.id) } : j)));
      }
    } catch { /* the money rule could not read an old invoice: charges stay as they are */ }
    addAuditLog('Issued Credit Note', 'Invoicing', cnNumber, `Credit ₹${creditAmountINR.toLocaleString('en-IN')} against ${orig.invoiceNumber}: ${reason}`);
    showToast('success', `Credit Note ${cnNumber} Issued`, `Reduced receivable on ${orig.invoiceNumber} by ₹${creditAmountINR.toLocaleString('en-IN')}.`);
    return cn;
  };




  // Fix 11 C4: only the jobs on THIS sailing (its sailingId, else the same vessel + voyage), never every voyage of the vessel
  const reportVesselDelay = (vesselName: string, delayDays: number, revisedEta: string, sailing?: Sailing) => {
    const onIt = (s: Shipment) => s.status !== 'delivered' && s.status !== 'cancelled' && (sailing
      ? jobOnSailing(s as any, sailing as any)
      : normalizeVesselName(s.vesselName) === normalizeVesselName(vesselName));
    const affected = shipments.filter(onIt);
    const affectedIds = new Set(affected.map(s => s.id));
    const result = executeVesselDelayChain(vesselName, delayDays, revisedEta, affected, currentUser.name);

    // Update affected shipments
    setShipments(prev =>
      prev.map(s => {
        if (affectedIds.has(s.id)) {
          return {
            ...s,
            eta: revisedEta,
            status: 'delayed',
            events: [
              {
                id: newRecordId('tl'),
                timestamp: formatDateStandard(getSystemDate()).replace(/-/g, ' '),
                title: `Carrier Vessel Delay (+${delayDays}d)`,
                location: s.polName,
                description: `Schedule change entered in the Sailing Hub: vessel ${vesselName}${sailing?.voyageNo ? ` / ${sailing.voyageNo}` : ''} delayed by ${delayDays} days. Revised ETA ${formatDateStandard(revisedEta) || revisedEta}.`,
                category: 'alert',
                source: 'MANUAL',
                user: currentUser.name
              },
              ...(s.events || [])
            ]
          };
        }
        return s;
      })
    );

    if (result.alertMessages) {
      setCommunications(prev => [...result.alertMessages!.map(m => ({ ...m, createdBy: currentUser.name })), ...prev]);
    }
    const timestamp = formatSystemTimestamp();
    const audit: AuditLogItem = {
      id: 'aud-delay-' + Date.now(),
      timestamp,
      user: currentUser.name,
      action: 'Vessel delay',
      module: 'Shipments',
      entityId: vesselName,
      details: result.actions.join(' | ')
    };
    appendAuditItem(audit);
    setAutomationHistory(prev => [
      {
        chainName: 'Vessel delay',
        triggeredAt: timestamp,
        actionsExecuted: result.actions,
        auditLog: audit
      },
      ...prev
    ]);
    showToast('warning', `Vessel Delay Applied: ${vesselName}`, `${affected.length} shipments updated to ETA ${revisedEta}. Message drafts saved for the shippers (not sent).`);
  };

  const addParty = (party: Party, opts?: { quiet?: boolean }): boolean => {
    const cleanGstin = (party.gstin || '').trim().toUpperCase();
    if (cleanGstin) {
      const check = validateGSTIN(cleanGstin);
      if (!check.isValid) {
        showToast('error', 'Invalid GSTIN Checksum', check.message);
        return false;
      }
      const dup = parties.find(p => !p.deleted_at && (p.gstin || '').trim().toUpperCase() === cleanGstin);
      if (dup) {
        showToast('error', 'Duplicate GSTIN Blocked', `GSTIN ${cleanGstin} is already registered to ${dup.name} (${dup.code}).`);
        return false;
      }
    }
    setParties(prev => [{ ...party, gstin: cleanGstin || undefined, ...(party.email !== undefined ? { email: cleanEmail(party.email) } : {}) }, ...prev]);
    addAuditLog('Created Party', 'CRM', party.code, `Added ${party.name} (${party.type})`);
    if (!opts?.quiet) showToast('success', 'Party added', `${party.name} is saved in the Party Master.`);
    return true;
  };

  const updateParty = (id: string, updates: Partial<Party>) => {
    if (updates.gstin !== undefined) {
      const cleanGstin = updates.gstin.trim().toUpperCase();
      if (cleanGstin) {
        const check = validateGSTIN(cleanGstin);
        if (!check.isValid) {
          showToast('error', 'Invalid GSTIN Checksum', check.message);
          return;
        }
        const dup = parties.find(p => p.id !== id && !p.deleted_at && (p.gstin || '').trim().toUpperCase() === cleanGstin);
        if (dup) {
          showToast('error', 'Duplicate GSTIN Blocked', `GSTIN ${cleanGstin} belongs to ${dup.name} (${dup.code}).`);
          return;
        }
      }
      updates = { ...updates, gstin: cleanGstin || undefined };
    }
    if (typeof updates.email === 'string') updates = { ...updates, email: cleanEmail(updates.email) }; // Fix 15b A4
    const existing = parties.find(p => p.id === id);
    const diff = formatAuditDiff(existing as any, updates as any);
    setParties(prev => prev.map(p => p.id === id ? { ...p, ...updates } : p));
    // Round 11c fix 2 (Part 2.1): skip the audit row when nothing actually changed.
    if (diff.keys.length > 0) {
      addAuditLog('Updated Party', 'CRM', id, `Updated fields: ${diff.keys.join(', ')}`, diff.oldValue, diff.newValue);
    }
    showToast('info', `Party Updated`, 'Record updated successfully.');
  };

  const mergeParties = (survivorId: string, duplicateId: string) => {
    if (survivorId === duplicateId) {
      showToast('error', 'Invalid Merge', 'Select two distinct parties to merge.');
      return;
    }
    const survivor = parties.find(p => p.id === survivorId);
    const duplicate = parties.find(p => p.id === duplicateId);
    if (!survivor || !duplicate) {
      showToast('error', 'Party Not Found', 'Both survivor and duplicate parties must exist.');
      return;
    }

    const dupNameLower = duplicate.name.trim().toLowerCase();
    setShipments(prev =>
      prev.map(s => {
        const upd: Partial<Shipment> = {};
        if (s.shipperId === duplicate.id || s.shipperName.trim().toLowerCase() === dupNameLower) {
          upd.shipperId = survivor.id;
          upd.shipperName = survivor.name;
          if (survivor.address) upd.shipperAddress = survivor.address;
          if (survivor.gstin) upd.shipperGstin = survivor.gstin;
        }
        if (s.consigneeId === duplicate.id || s.consigneeName.trim().toLowerCase() === dupNameLower) {
          upd.consigneeId = survivor.id;
          upd.consigneeName = survivor.name;
          if (survivor.address) upd.consigneeAddress = survivor.address;
        }
        if (s.agentId === duplicate.id || (s.agentName || '').trim().toLowerCase() === dupNameLower) {
          upd.agentId = survivor.id;
          upd.agentName = survivor.name;
        }
        return Object.keys(upd).length > 0 ? { ...s, ...upd } : s;
      })
    );

    setInvoices(prev =>
      prev.map(inv =>
        inv.billToPartyId === duplicate.id || inv.billToPartyName.trim().toLowerCase() === dupNameLower
          ? {
              ...inv,
              billToPartyId: survivor.id,
              billToPartyName: survivor.name,
              billToAddress: survivor.address || inv.billToAddress,
              billToGstin: survivor.gstin || inv.billToGstin,
            }
          : inv
      )
    );

    setHbls(prev =>
      prev.map(h => {
        const matchShipper = h.shipperName.trim().toLowerCase() === dupNameLower;
        const matchConsignee = h.consigneeText.trim().toLowerCase() === dupNameLower;
        const matchNotify = h.notifyPartyText.trim().toLowerCase() === dupNameLower;
        if (!matchShipper && !matchConsignee && !matchNotify) return h;
        return {
          ...h,
          ...(matchShipper
            ? { shipperName: survivor.name.toUpperCase(), shipperAddress: survivor.address || h.shipperAddress }
            : {}),
          ...(matchConsignee
            ? { consigneeText: survivor.address ? `${survivor.name.toUpperCase()}\n${survivor.address}` : survivor.name.toUpperCase() }
            : {}),
          ...(matchNotify
            ? { notifyPartyText: survivor.address ? `${survivor.name.toUpperCase()}\n${survivor.address}` : survivor.name.toUpperCase() }
            : {}),
        };
      })
    );

    setDeliveryOrders(prev =>
      prev.map(d => {
        const matchConsignee = d.consigneeName.trim().toLowerCase() === dupNameLower;
        const matchNotify = (d.notifyParty || '').trim().toLowerCase() === dupNameLower;
        const matchDeliver = (d.deliverToParty || '').trim().toLowerCase() === dupNameLower;
        if (!matchConsignee && !matchNotify && !matchDeliver) return d;
        return {
          ...d,
          ...(matchConsignee
            ? { consigneeName: survivor.name.toUpperCase(), consigneeAddress: survivor.address || d.consigneeAddress }
            : {}),
          ...(matchNotify ? { notifyParty: survivor.name.toUpperCase() } : {}),
          ...(matchDeliver ? { deliverToParty: survivor.name.toUpperCase() } : {}),
        };
      })
    );

    setSalesQuotations(prev =>
      prev.map(q =>
        q.customerId === duplicate.id || q.customerName.trim().toLowerCase() === dupNameLower
          ? { ...q, customerId: survivor.id, customerName: survivor.name }
          : q
      )
    );

    setVendorBills(prev =>
      prev.map(vb =>
        vb.vendorName?.trim().toLowerCase() === dupNameLower
          ? { ...vb, vendorName: survivor.name }
          : vb
      )
    );

    setQuotations(prev =>
      prev.map(q =>
        q.customerId === duplicate.id || q.customerName.trim().toLowerCase() === dupNameLower
          ? { ...q, customerId: survivor.id, customerName: survivor.name }
          : q
      )
    );

    const archivedAt = new Date().toISOString();
    setParties(prev =>
      prev.map(p =>
        p.id === duplicate.id
          ? { ...p, deleted_at: archivedAt, mergedIntoPartyId: survivor.id }
          : p
      )
    );

    addAuditLog(
      'Merged Parties',
      'CRM',
      survivor.code,
      `Merged duplicate "${duplicate.name}" (${duplicate.code}) into survivor "${survivor.name}" (${survivor.code})`
    );
    showToast('success', 'Parties Merged', `"${duplicate.name}" merged into "${survivor.name}" and archived.`);
  };

  const getLinkedShipmentsForParty = (partyOrId: Party | string): Shipment[] => {
    const party = typeof partyOrId === 'string' ? parties.find(p => p.id === partyOrId) : partyOrId;
    if (!party) return [];
    const nameKey = party.name.trim().toLowerCase();
    return shipments.filter(s =>
      s.shipperId === party.id ||
      s.consigneeId === party.id ||
      s.agentId === party.id ||
      s.slotOperatorId === party.id ||
      s.coloadFromPartyId === party.id ||
      s.coloadToPartyId === party.id ||
      (Boolean(nameKey) && (
        s.shipperName?.trim().toLowerCase() === nameKey ||
        s.consigneeName?.trim().toLowerCase() === nameKey ||
        s.agentName?.trim().toLowerCase() === nameKey ||
        s.carrierName?.trim().toLowerCase() === nameKey ||
        s.slotOperatorName?.trim().toLowerCase() === nameKey
      ))
    );
  };

  const softDeleteParty = (id: string): { success: boolean; linkedShipments: Shipment[] } => {
    const target = parties.find(p => p.id === id);
    if (!target) {
      showToast('error', 'Party Not Found', 'Unable to locate the selected trade party.');
      return { success: false, linkedShipments: [] };
    }
    if (!requirePermission('party.archive', target.name)) return { success: false, linkedShipments: [] };

    const linkedShipments = getLinkedShipmentsForParty(target);
    if (linkedShipments.length > 0) {
      const sampleIds = linkedShipments.slice(0, 3).map(s => s.id).join(', ');
      showToast(
        'error',
        'Cannot Delete Linked Party',
        `${target.name} is linked to ${linkedShipments.length} shipment(s) (${sampleIds}${linkedShipments.length > 3 ? '...' : ''}).`
      );
      return { success: false, linkedShipments };
    }

    const blockReason = partyArchiveBlockReason(partyLinkCounts(target, [], invoices, vendorBills));
    if (blockReason) {
      showToast('error', 'Cannot Archive Party', blockReason.replace('Cannot archive: ', '') + '. Cancel or reassign them first.');
      return { success: false, linkedShipments };
    }

    const deletedAt = new Date().toISOString();
    setParties(prev => prev.map(p => (p.id === id ? { ...p, deleted_at: deletedAt } : p)));

    // Fix 11 A11: parties live in the company snapshot only (the old parties table was never read).

    addAuditLog('Archived Party', 'CRM', target.code, `Archived party ${target.name} on ${deletedAt.slice(0, 10)}`);
    showToast('warning', 'Party Archived', `${target.name} moved to Archived Parties.`);
    return { success: true, linkedShipments: [] };
  };

  const restoreParty = (id: string) => {
    const target = parties.find(p => p.id === id);
    if (!target) return;

    setParties(prev => prev.map(p => (p.id === id ? { ...p, deleted_at: null } : p)));


    addAuditLog('Restored Party', 'CRM', target.code, `Restored archived party ${target.name}`);
    showToast('success', 'Party Restored', `${target.name} restored to active Party Master.`);
  };

  useEffect(() => {
    try {
      safeWriteJson('maps_parties', parties);
    } catch {}
  }, [parties]);




  const addAgentTransaction = (tx: AgentTransaction) => {
    if (!requirePermission('agent.settle', tx.id)) return;
    setAgentTransactions(prev => [tx, ...prev]);
    addAuditLog('Added agent transaction', 'Agent Accounting', tx.id, `${currentUser.name} recorded ${tx.currency} ${Number(tx.amount || 0).toLocaleString('en-IN')} for the agent ledger.`);
    showToast('success', `Transaction Logged`, `${tx.currency} ${tx.amount} recorded for agent.`);
  };

  const reconcileTransaction = (txId: string) => {
    const tx = agentTransactions.find(t => t.id === txId);
    if (!tx || !requirePermission('agent.settle', txId)) return;
    addAuditLog('Matched agent transaction', 'Agent Accounting', txId, `${currentUser.name} matched ${tx.currency} ${Number(tx.amount || 0).toLocaleString('en-IN')} with the agent's statement.`, tx.status, 'Matched');
    setAgentTransactions(prev => prev.map(t => t.id === txId ? { ...t, status: 'Matched', reconciledDate: formatDateStandard(getToday()) } : t));
    showToast('success', `Transaction Reconciled`, 'Matched against agent monthly statement.');
  };

  const addDocument = (doc: DocumentItem) => {
    setDocuments(prev => [doc, ...prev]);
    addAuditLog('Uploaded Document', 'Vault', doc.title, `Uploaded ${doc.fileName} (${doc.category}) [${doc.status}]${doc.shipmentId ? ` on job ${doc.shipmentId}` : ''}`);
    showToast('success', `Document Uploaded (${doc.status})`, `${doc.title} stored against ${doc.shipmentId || 'Vault'}.`);
  };

  const updateDocument = (id: string, updates: Partial<DocumentItem>) => {
    setDocuments(prev => prev.map(d => (d.id === id ? { ...d, ...updates } : d)));
    addAuditLog('Updated Document', 'Vault', id, `Updated document fields: ${Object.keys(updates).join(', ')}`);
  };

  /**
   * Fix 9 C9: remove a vault document (can doc.delete). The file is removed from Storage; the record stays hidden
   * with who / when, and an audit row is written.
   */
  const removeDocument = async (id: string): Promise<boolean> => {
    const doc = documents.find(d => d.id === id);
    if (!doc) return false;
    if (!requirePermission('doc.delete', doc.title)) return false;
    if (doc.file?.storagePath) {
      const res = await deleteWorkspaceFile(doc.file, currentUser);
      if (!res.ok) { showToast('error', 'File not removed', res.error || 'The file could not be removed.'); return false; }
    }
    const at = formatSystemTimestamp();
    setDocuments(prev => prev.map(d => (d.id === id ? { ...d, deleted: { at, by: currentUser?.name || 'User' } } : d)));
    addAuditLog('Removed Document', 'Vault', doc.title, `Removed ${doc.fileName} (${doc.category})${doc.shipmentId ? ` from job ${doc.shipmentId}` : ''}${doc.file?.storagePath ? ' · file removed from Storage' : ''}`, doc.fileName, '');
    showToast('success', 'Document removed', `${doc.fileName} is removed from the vault.`);
    return true;
  };

  const sendMessage = (msg: Omit<CommunicationMessage, 'id' | 'timestamp'>) => {
    const timestamp = formatSystemTimestamp();
    // F3: no WhatsApp / e-mail gateway is connected, so a message is saved as a draft and is never reported as sent
    const newMsg: CommunicationMessage = {
      createdBy: currentUser.name,
      ...msg,
      // Fix 11 I3: every message the app makes is a Draft (old entries saved as 'Not sent' still show as they are)
      status: msg.status === 'Failed' ? 'Failed' : 'Draft',
      id: newRecordId('msg'),
      timestamp
    };
    setCommunications(prev => [newMsg, ...prev]);
    showToast('info', `${msg.channel} message saved (not sent)`, `Kept in the Communication Hub as a draft for ${msg.recipient || msg.partyName}.`);
  };

  // ══════════════════════════════════════════════════════════════════════════
  // V4 MODULES & ENGINE STATES
  // ══════════════════════════════════════════════════════════════════════════
  const [density, setDensity] = useState<'dense' | 'comfortable'>(() => {
    return (localStorage.getItem('maps_density') as 'dense' | 'comfortable') || 'dense';
  });

  const toggleDensity = () => {
    setDensity(prev => {
      const next = prev === 'dense' ? 'comfortable' : 'dense';
      safeWriteText('maps_density', String(next));
      return next;
    });
  };

  const [egmFilings, setEgmFilings] = useState<EgmFiling[]>(() => {
    return safeReadList('maps_egm_filings', seed(MOCK_EGM_FILINGS));
  });

  useEffect(() => {
    try {
      safeWriteJson('maps_egm_filings', egmFilings);
    } catch {}
  }, [egmFilings]);




  const [igmRecords, setIgmRecords] = useState<IgmRecord[]>(() => {
    return safeReadList('maps_igm_records', seed(MOCK_IGM_RECORDS));
  });

  // Fix 11 B12 / E1: import jobs not on an IGM yet are SUGGESTED (worked out from the jobs, the same in every browser).
  // Nothing is created when a page loads: "Add" puts the job's boxes (one line per box) on the IGM of its vessel /
  // voyage, or on a new IGM numbered by the server.
  const suggestedIgmJobList = useMemo(
    () => suggestedIgmJobs(shipments as any[], hbls as any[], igmRecords, (deletedRecords.igmRecords || []) as any[]),
    [shipments, hbls, igmRecords, deletedRecords],
  );
  const addSuggestedIgmLine = async (jobId: string): Promise<boolean> => {
    const job = (liveStateRef.current.shipments as Shipment[] || []).find(j => j.id === jobId);
    if (!job) { showToast('error', 'Deleted by a colleague', DELETED_BY_COLLEAGUE_MESSAGE); return false; }
    if (!canEditModule(currentUser.role, 'import_manifest')) {
      showToast('error', 'Not allowed', 'Your role cannot edit the import manifest (IGM).');
      return false;
    }
    const allIgm = liveStateRef.current.igmRecords as IgmRecord[] || [];
    const line = igmLineFromJob(job as any, hbls as any[]);
    const matched = evaluateIgmConsignmentMatch({ mblNumber: line.mblNumber, hblNumber: line.hblNumber, containerNumber: line.containerNumber }, mbls, hbls as any[]).matched;
    const key = jobSailingKey(job);
    const existing = key ? allIgm.find(r => sailingKey(r.vesselName, r.voyageNumber) === key) : undefined;
    if (existing) {
      setIgmRecords(prev => prev.map(r => (r.id === existing.id
        ? { ...appendJobToIgm(r, job as any, hbls as any[], newRecordId('c'), matched, parties), sourceJobIds: [...((r as any).sourceJobIds || (r.sourceJobId ? [r.sourceJobId] : [])), job.id] } as IgmRecord
        : r)));
      addAuditLog('Added import job to IGM', 'IGM', existing.igmNumber || existing.vesselVoyage || existing.id, `${job.id}: ${(job.containers || []).length || 1} line(s) added to ${existing.vesselVoyage}.`);
      showToast('success', 'Added to IGM', `${job.id} added to ${existing.vesselVoyage}.`);
      return true;
    }
    const num = await requestDocNumber('IGM', getSystemDateISO());
    if (!num.ok) { showToast('error', 'Not added', num.offline ? "Couldn't get an IGM number from the server. Nothing was added; try again when you're online." : num.error); return false; }
    const id = newRecordId('igm');
    const rec: IgmRecord = { ...igmRecordFromJob(job as any, hbls as any[], { id, lineMatched: matched }, parties), sourceJobId: job.id, sourceJobIds: [job.id], igmNumber: num.number } as IgmRecord;
    setIgmRecords(prev => [rec, ...prev]);
    addAuditLog('Listed import job in IGM', 'IGM', num.number, `${job.id} added to a new IGM ${rec.vesselVoyage} with ${rec.consignments.length} line(s).`);
    showToast('success', 'IGM added', `${num.number} for ${rec.vesselVoyage}.`);
    return true;
  };

  const addIgmRecord = async (record: IgmRecord): Promise<IgmRecord | null> => {
    if (blockBadContainers(record, 'Import manifest')) return null;
    // Fix 11 B6: the IGM number comes from the server (never a browser counter)
    if (!record.igmNumber) {
      const num = await requestDocNumber('IGM', getSystemDateISO());
      if (!num.ok) { showToast('error', 'IGM not saved', num.offline ? "Couldn't get an IGM number from the server. Nothing was saved; try again when you're online." : num.error); return null; }
      record = { ...record, igmNumber: num.number };
    }
    if (!record.id || /^igm-\d+$/.test(record.id)) record = { ...record, id: newRecordId('igm') };
    setIgmRecords(prev => [record, ...prev]);
    addAuditLog('Uploaded Inward Manifest (IGM)', 'IGM', record.vesselVoyage || record.id, `IGM added for ${record.vesselVoyage || 'vessel'} with ${record.hblCount} HBL(s)`);
    showToast('success', 'Inward Manifest Added', `${record.vesselVoyage} added with ${record.hblCount} HBLs.`);
    return record;
  };

  // Fix 9 C5: edit the particulars of one IGM line (cargo movement, nature of cargo, packages, marks ...), with an audit row.
  const updateIgmConsignment = (igmId: string, consignmentId: string, patch: Partial<IgmConsignment>) => {
    const rec = igmRecords.find(r => r.id === igmId);
    const before = rec?.consignments.find(c => c.id === consignmentId);
    if (!rec || !before) return;
    // Fix 14 T3: number / kind of packages and the "400 CARTONS" text are one value (the row, notice and DO read the text)
    if ('packagesNumber' in patch || 'packageKind' in patch) {
      const pk = igmPackages({ ...before, ...patch });
      patch = { ...patch, packageCount: pk.number ? formatPackages(pk.number, pk.kind).toUpperCase() : '' };
    }
    const diff = formatAuditDiff(before as any, patch as any);
    if (diff.keys.length === 0) return;
    setIgmRecords(prev => prev.map(r => (r.id === igmId ? { ...r, consignments: r.consignments.map(c => (c.id === consignmentId ? { ...c, ...patch } : c)) } : r)));
    addAuditLog('Updated IGM line', 'IGM', rec.igmNumber || rec.vesselVoyage || rec.id, `${before.hblNumber || before.mblNumber || 'Line'}: ${diff.keys.join(', ')}`, diff.oldValue, diff.newValue);
  };

  // Fix 9 C5: attach (or replace) the carrier's IGM file on an IGM record. The file itself is in Storage.
  const setIgmFile = (igmId: string, file: FileRef | null) => {
    const rec = igmRecords.find(r => r.id === igmId);
    if (!rec) return;
    setIgmRecords(prev => prev.map(r => (r.id === igmId ? { ...r, attachedFile: file || undefined } : r)));
    addAuditLog(file ? 'Attached IGM file' : 'Removed IGM file', 'IGM', rec.igmNumber || rec.vesselVoyage || rec.id, file ? file.fileName : (rec.attachedFile?.fileName || ''));
  };

  // Fix 11 I3 / R9 / R6: nothing is sent from the IGM screen (no WhatsApp or e-mail gateway is connected). The app
  // saves one arrival-notice message DRAFT per consignee; it no longer marks the lines or the notices "sent", writes
  // no "Sent" dispatch log and no fixed "Mundra Port" text. A notice becomes SENT only from the Arrival Notices screen,
  // where the person opens the draft and sends it.
  const sendIgmArrivalNotices = (igmId: string, consignmentId?: string) => {
    const target = igmRecords.find(r => r.id === igmId);
    if (!target) return;
    const etaText = target.eta ? (formatDateStandard(target.eta) || String(target.eta)) : 'not set';
    const lines = consignmentId ? target.consignments.filter(c => c.id === consignmentId) : target.consignments;
    // Fix 14 T3: the notice itself is made too, so the Arrival Notices screen this message points to has it
    const only = consignmentId ? lines[0]?.hblNumber : undefined;
    const made = consignmentId && !only ? [] : missingNotices([target] as any[], {
      arrivalNotices: arrivalNotices as any[], hbls: hbls as any[], shipments: shipments as any[], parties: parties as any[], firm: firmDetails, ddTariffs,
      now: formatDateStandard(getSystemDate()), newId: () => newRecordId('an'), upiId: getPrimaryBankAccount(firmDetails)?.upiId,
    }, only).notices;
    made.forEach(n => addArrivalNotice(n as ArrivalNoticeRecord, { quiet: true }));
    // one message per B/L with all its boxes (a 2-box B/L used to make two messages)
    const perBl = lines.filter((c, i) => !c.hblNumber || lines.findIndex(x => x.hblNumber === c.hblNumber) === i);
    perBl.forEach(c => {
      const boxes = (c.hblNumber ? target.consignments.filter(x => x.hblNumber === c.hblNumber) : [c]).filter(x => x.containerNumber).map(x => `${x.containerNumber}${x.sizeType ? ` (${x.sizeType})` : ''}`);
      const estimate = Number((c as any).chargesEstimateINR);
      sendMessage({
        shipmentId: c.hblNumber,
        partyName: c.consignee,
        recipient: c.consignee,
        channel: 'WhatsApp',
        direction: 'Outbound',
        status: 'Draft',
        subject: `Arrival Notice - ${target.vesselVoyage}`,
        body: `Arrival notice: vessel ${target.vesselVoyage}, ETA ${etaText}. B/L ${c.hblNumber || '—'}, ${boxes.length > 1 ? 'containers' : 'container'} ${boxes.join(', ') || '—'}.${Number.isFinite(estimate) && estimate > 0 ? ` DO charges estimate: ₹${estimate.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.` : ''} Please surrender the original B/L for delivery order release.`
      } as any);
    });
    addAuditLog('Arrival notice drafts saved', 'IGM', target.vesselVoyage, `${perBl.length} arrival-notice message draft${perBl.length === 1 ? '' : 's'} saved (not sent)`);
    showToast('info', 'Arrival notice drafts saved (not sent)', `${perBl.length} draft${perBl.length === 1 ? '' : 's'} saved. Check and send each notice from the Arrival Notices screen.`);
  };

  const hydrateAndAutoParseSi = (si: ShippingInstruction): ShippingInstruction => {
    if ((si.status !== 'Unparsed' && si.status !== 'New') || !(si.rawContent || '').trim()) {
      return si;
    }
    const report = extractShippingInstructionFromText(si.rawContent || '');
    const parsedData: NonNullable<ShippingInstruction['parsedData']> = {
      shipperName: report.fields.shipperName.value || si.parsedData?.shipperName || undefined,
      consigneeName: report.fields.consigneeName.value || si.parsedData?.consigneeName || undefined,
      notifyParty: report.fields.notifyParty.value || si.parsedData?.notifyParty || undefined,
      pol: report.fields.pol.value || si.parsedData?.pol || undefined,
      pod: report.fields.pod.value || si.parsedData?.pod || undefined,
      cargoDescription: report.fields.cargoDescription.value || si.parsedData?.cargoDescription || undefined,
      hsCode: report.fields.hsCode.value || undefined,
      packageCount: report.fields.packageCount.value || si.parsedData?.packageCount || undefined,
      equipmentSummary: report.fields.equipmentSummary.value || si.parsedData?.equipmentSummary || undefined,
      vesselVoyage: report.fields.vesselVoyage.value || si.parsedData?.vesselVoyage || undefined,
      grossWeightKg: report.fields.grossWeightKg.value > 0 ? report.fields.grossWeightKg.value : undefined,
      containers: report.containers.length > 0
        ? report.containers.map(c => ({ containerNumber: c.containerNumber, sealNumber: c.sealNumber, sizeType: c.sizeType }))
        : undefined,
    };
    // Fix 9 C3: the same full SI reading as the SI screen (container lines, summed totals, new fields).
    const fullSi = extractSiFull(si.rawContent || '', []);
    for (const [k, v] of Object.entries(fullSi.parsedData)) {
      if (v !== undefined && (parsedData as any)[k] === undefined) (parsedData as any)[k] = v;
    }
    if (fullSi.parsedData.grossWeightKg) parsedData.grossWeightKg = fullSi.parsedData.grossWeightKg;
    if (fullSi.parsedData.packageCount) parsedData.packageCount = fullSi.parsedData.packageCount;
    const populatedFields = Object.values(report.fields).filter(f => Boolean(f.value)).length + (report.containers.length > 0 ? 1 : 0);
    // Round 11c fix 2 (Part 2.2): auto-link the SI to an existing booking when the text names a job / booking number.
    let matchedShipmentId = si.matchedShipmentId;
    if (!matchedShipmentId) {
      const bookingRef = String(report.fields.bookingRef?.value || '').trim().toUpperCase();
      const candidates = (shipments || []).filter((sh: any) => !sh.deleted_at && sh.jobType !== 'Import');
      if (bookingRef) {
        const byRef = candidates.find((sh: any) =>
          String(sh.id || '').toUpperCase() === bookingRef ||
          String(sh.bookingNo || '').toUpperCase() === bookingRef ||
          String(sh.referenceNo || '').toUpperCase() === bookingRef
        );
        if (byRef) matchedShipmentId = byRef.id;
      }
      if (!matchedShipmentId) {
        // Fall back to any job id that appears literally inside the pasted text.
        const upper = String(si.rawContent || '').toUpperCase();
        const byText = candidates.find((sh: any) => {
          const id = String(sh.id || '').toUpperCase();
          return id.length >= 5 && upper.includes(id);
        });
        if (byText) matchedShipmentId = byText.id;
      }
    }
    return {
      ...si,
      matchedShipmentId,
      status: populatedFields >= 3 ? 'Parsed' : si.status,
      parsingConfidence: report.overallConfidence,
      parsedData,
    };
  };

  const [shippingInstructions, setShippingInstructions] = useState<ShippingInstruction[]>(() => {
    try {
      const local = localStorage.getItem('maps_shipping_instructions');
      if (local) {
        const parsed: ShippingInstruction[] = JSON.parse(local);
        return parsed.map(hydrateAndAutoParseSi);
      }
    } catch {}
    return seed(MOCK_SHIPPING_INSTRUCTIONS).map(hydrateAndAutoParseSi);
  });

  /** Fix 11 B6: a new SI gets its number from the server (operational series: at creation) and a UUID id. */
  const addShippingInstruction = async (input: ShippingInstruction): Promise<ShippingInstruction | null> => {
    let si = input;
    if (!String(si.siNumber || '').trim()) {
      const num = await requestDocNumber('SI', getSystemDateISO());
      if (!num.ok) { showToast('error', 'Shipping instruction not saved', num.offline ? "Couldn't get an SI number from the server. Nothing was saved; try again when you're online." : num.error); return null; }
      si = { ...si, siNumber: num.number };
    }
    if (!si.id || si.id === si.siNumber) si = { ...si, id: newRecordId('si') };
    const autoParsed = hydrateAndAutoParseSi(si);
    setShippingInstructions(prev => [autoParsed, ...prev]);
    addAuditLog('Ingested Shipping Instruction', 'SI', autoParsed.id, `SI received via ${si.channel} from ${si.senderName} (${autoParsed.parsingConfidence}% auto-parsed)`);
    showToast('success', 'Shipping Instruction Received', `${autoParsed.siNumber} logged via ${si.channel} from ${si.senderName} (${autoParsed.parsingConfidence}% read from the text)`);
    return autoParsed;
  };

  const updateShippingInstruction = (id: string, updates: Partial<ShippingInstruction>) => {
    setShippingInstructions(prev => prev.map(s => s.id === id ? { ...s, ...updates } : s));
    addAuditLog('Updated Shipping Instruction', 'SI', id, `Updated SI fields: ${Object.keys(updates).join(', ')}`);
  };

  const convertSiToHblDraft = async (
    siId: string,
    overrides?: {
      shipmentId?: string;
      mblNumber?: string;
      shipperName?: string;
      shipperAddress?: string;
      consigneeText?: string;
      notifyPartyText?: string;
      pol?: string;
      pod?: string;
      fpodName?: string;
      oceanVessel?: string;
      voyageNo?: string;
      cargoDescription?: string;
      hsCodes?: string[];
      usesOfProduct?: string;
      packageCountAndType?: string;
      grossWeightKg?: number;
      equipmentSummary?: string;
      containers?: Array<{
        containerNumber: string;
        sealNumber?: string;
        containerType?: string;
        grossWeightKg?: number;
        packageCount?: string;
        packageDescription?: string;
        volumeCbm?: number;
      }>;
      // Fix 9 C3: the new SI fields go to the HBL draft too.
      marksAndNumbers?: string;
      freightTerm?: 'Prepaid' | 'Collect';
      numberOfOriginals?: number;
      placeOfReceipt?: string;
      placeOfDelivery?: string;
      measurementCbm?: number;
    }
  ): Promise<string | null> => {
    const si = shippingInstructions.find(s => s.id === siId);
    if (!si) return null;
    if (si.status === 'Converted to HBL Draft' && (si.matchedHblNumber || si.convertedHblNo)) {
      showToast('warning', 'SI Already Converted', `${si.siNumber} was already converted to ${si.convertedHblNo || si.matchedHblNumber}.`);
      return null;
    }
    const shipId = overrides?.shipmentId ?? si.matchedShipmentId ?? '';
    const linkedShip = shipments.find(s => s.id === shipId);
    const finalPod = overrides?.pod ?? si.parsedData.pod ?? linkedShip?.podName ?? '';
    const finalPol = overrides?.pol ?? si.parsedData.pol ?? linkedShip?.polName ?? '';
    // B15: the HBL number carries the JOB's own 5-letter UN/LOCODEs (resolved from its code, else its port name);
    // no invented INMUN / AEJEA default. generateIndustryHblNumber keeps a neutral last-resort only if both are unknown.
    const podCode = resolvePortLocode(finalPod, linkedShip?.podCode);
    const polCode = resolvePortLocode(finalPol, linkedShip?.polCode);
    // Fix 11 D7: the box type comes from the SI line, else the job's own box (blank when neither says)
    const jobBoxes = (linkedShip?.containers || []) as any[];
    const jobBoxType = (no: string, i: number) => {
      const byNo = jobBoxes.find(b => String(b.containerNumber || '').toUpperCase() === String(no || '').toUpperCase());
      return String((byNo || jobBoxes[i] || {}).equipmentType || '').trim();
    };
    const rawContainers =
      overrides?.containers && overrides.containers.length > 0
        ? overrides.containers
        : (si.parsedData.containers || []).map(c => ({
            containerNumber: c.containerNumber,
            containerType: c.sizeType || '',
            sealNumber: c.sealNumber || '',
            grossWeightKg: Number((c as any).grossWeightKg) || 0,
          }));
    // Fix 11 D7: the HBL adds up to the SI total: per-box weights when the SI has them, else the total shared out
    const siTotalKg = Number(overrides?.grossWeightKg ?? si.parsedData.grossWeightKg ?? 0) || 0;
    const weights = splitSiBoxWeights(rawContainers, siTotalKg);
    const finalContainers = rawContainers.map((c, i) => ({ ...c, containerType: c.containerType || jobBoxType(c.containerNumber, i), grossWeightKg: weights[i] }));
    // Fix 11 D7: one HBL per job: a Draft HBL the booking already made is filled in, not a second one created
    const existingDraft = shipId ? (liveStateRef.current.hbls as HBL[] || []).find(h => h.shipmentId === shipId && h.status === 'Draft') : undefined;

    const newHbl: HBL = {
      id: existingDraft?.id || '',
      hblNumber: existingDraft?.hblNumber || '',
      shipmentId: shipId,
      mblNumber: overrides?.mblNumber || linkedShip?.mblNo || '',
      shipperName: overrides?.shipperName || si.parsedData.shipperName || '',
      shipperAddress: overrides?.shipperAddress || si.parsedData.shipperAddress || '',
      consigneeText: overrides?.consigneeText || si.parsedData.consigneeName || 'TO ORDER',
      notifyPartyText: overrides?.notifyPartyText || si.parsedData.notifyParty || 'SAME AS CONSIGNEE',
      deliveryContact: '',
      preCarriageBy: '',
      placeOfReceipt: overrides?.placeOfReceipt || si.parsedData.placeOfReceipt || finalPol,
      oceanVessel: overrides?.oceanVessel || linkedShip?.vesselName || '',
      voyageNo: overrides?.voyageNo || linkedShip?.voyageNumber || '',
      polCode,
      portOfLoading: finalPol,
      podCode: linkedShip?.podCode || podCode,
      portOfDischarge: finalPod,
      fpodName: overrides?.fpodName || finalPod,
      placeOfDelivery: overrides?.placeOfDelivery || si.parsedData.placeOfDelivery || overrides?.fpodName || finalPod,
      marksAndNumbers: overrides?.marksAndNumbers ?? si.parsedData.marksAndNumbers ?? '',
      containerAndSeals:
        finalContainers.length > 0
          ? finalContainers.map(c => `${c.containerNumber}${c.sealNumber ? ` / SEAL ${c.sealNumber}` : ''}`).join('\n')
          : (overrides?.equipmentSummary || si.parsedData.equipmentSummary || ''),
      packageCountAndType: overrides?.packageCountAndType || si.parsedData.packageCount || '',
      cargoDescription: overrides?.cargoDescription || si.parsedData.cargoDescription || '',
      hsCodes: overrides?.hsCodes && overrides.hsCodes.length > 0 ? overrides.hsCodes : si.parsedData.hsCode ? [si.parsedData.hsCode] : undefined,
      usesOfProduct: (overrides?.usesOfProduct || si.parsedData.usesOfProduct || resolveUsesOfProduct('', overrides?.hsCodes || si.parsedData.hsCode).toUpperCase()) || undefined,
      grossWeightKg: overrides?.grossWeightKg ?? si.parsedData.grossWeightKg ?? 0,
      measurementCbm: overrides?.measurementCbm || si.parsedData.volumeCbm || 0,
      // Fix 11 D7: freight payable at the job's port of loading (never a fixed town)
      freightPayableAt: linkedShip?.polName || finalPol || '',
      freightTerm: overrides?.freightTerm || si.parsedData.freightTerms || 'Prepaid',
      freightCharges: [],
      totalFreightUSD: 0,
      numberOfOriginals: overrides?.numberOfOriginals || si.parsedData.originalBls || 3,
      // Fix 11 D7: the company's own city, as on every other HBL
      placeOfIssue: firmPlaceOfIssue(firmDetails as any),
      dateOfIssue: formatDateStandard(getSystemDate()),
      status: 'Draft',
      shippersLoadCountSeal: true,
      saidToContain: true,
      carrierName: firmDetails.legalName || '',
      asAgentsCarrier: firmDetails.legalName || '',
      signatoryName: '',
      containers: finalContainers.map(c => ({
        containerNumber: c.containerNumber,
        containerType: c.containerType || '',
        sealNumber: c.sealNumber || '',
        packageCount: (c as any).packageCount || '',
        packageDescription: (c as any).packageDescription || '',
        grossWeightKg: c.grossWeightKg || 0,
        netWeightKg: 0,
        volumeCbm: (c as any).volumeCbm || 0
      }))
    };

    let hblNo = '';
    if (existingDraft) {
      const { id: _id, hblNumber: _no, ...fields } = newHbl;
      if (!updateHBL(existingDraft.id, fields, { quiet: true })) return null;
      hblNo = existingDraft.hblNumber;
    } else {
      const created = await addHBL(newHbl, { polCode, fpodCode: podCode, silent: true });
      if (!created) return null;
      hblNo = created.hblNumber;
    }
    // Fix 11 D7: the SI's box numbers and seals fill the job's boxes that are still blank (never overwrite a typed one)
    if (linkedShip && finalContainers.length > 0) {
      const boxes = [...((linkedShip.containers || []) as any[])];
      let changed = false;
      finalContainers.forEach((c, i) => {
        const no = String(c.containerNumber || '').trim().toUpperCase();
        if (!no || boxes.some(b => String(b.containerNumber || '').toUpperCase() === no)) return;
        const slot = boxes.findIndex(b => !String(b.containerNumber || '').trim());
        if (slot >= 0) { boxes[slot] = { ...boxes[slot], containerNumber: no, sealNumber: boxes[slot].sealNumber || c.sealNumber || '' }; changed = true; }
        else if (i >= boxes.length) { /* more SI boxes than job boxes: the job keeps its own list; shown on the HBL */ }
      });
      if (changed) updateShipment(linkedShip.id, { containers: boxes } as any);
    }
    setShippingInstructions(prev => prev.map(s => s.id === siId ? {
      ...s,
      status: 'Converted to HBL Draft',
      matchedHblNumber: hblNo,
      convertedHblNo: hblNo,
      matchedShipmentId: shipId || s.matchedShipmentId,
    } : s));

    addAuditLog('Created HBL Draft from SI', 'House B/L', hblNo, `${existingDraft ? 'Filled in' : 'Converted'} ${si.siNumber} into Draft HBL ${hblNo}${shipId ? ` (Booking ${shipId})` : ''}`);
    showToast('success', 'HBL Draft Saved', `${existingDraft ? 'Filled in the job\'s Draft HBL' : 'Created Draft HBL'} ${hblNo} from reviewed SI fields.`);
    return hblNo;
  };

  const ensureQuoteValidity = (q: SalesQuotation): SalesQuotation => {
    const baseStr = q.issueDate || q.createdAt;
    const baseDate = baseStr ? parseStandardDate(baseStr) : getSystemDate();
    const safeBase = isNaN(baseDate.getTime()) ? getSystemDate() : baseDate;
    const validParsed = q.validTill ? parseStandardDate(q.validTill) : null;
    if (validParsed && !isNaN(validParsed.getTime())) {
      const uBase = Date.UTC(safeBase.getFullYear(), safeBase.getMonth(), safeBase.getDate());
      const uVal = Date.UTC(validParsed.getFullYear(), validParsed.getMonth(), validParsed.getDate());
      if (uVal >= uBase) return q;
    }
    const fixedValid = formatDateStandard(addDays(safeBase, 14));
    return {
      ...q,
      issueDate: q.issueDate || formatDateStandard(safeBase),
      validTill: fixedValid,
    };
  };

  const [salesQuotations, setSalesQuotations] = useState<SalesQuotation[]>(() => {
    try {
      const local = localStorage.getItem('maps_sales_quotations');
      if (local) {
        const parsed: SalesQuotation[] = JSON.parse(local);
        return parsed.map(ensureQuoteValidity);
      }
    } catch {}
    return seed(MOCK_SALES_QUOTATIONS).map(ensureQuoteValidity);
  });

  const addSalesQuotation = (q: SalesQuotation) => {
    const cleanQ = ensureQuoteValidity(q);
    setSalesQuotations(prev => [cleanQ, ...prev]);
    addAuditLog('Created Quote', 'Quotes', cleanQ.quoteNumber, `Quote ${cleanQ.quoteNumber} created for ${cleanQ.customerName}`);
    showToast('success', 'Quote Added to Pipeline', `${cleanQ.quoteNumber} created for ${cleanQ.customerName}`);
  };

  const updateSalesQuotation = (id: string, updates: Partial<SalesQuotation>) => {
    const before = salesQuotations.find(q => q.id === id);
    if (!before) { showToast('error', 'Quote not saved', 'This quote is no longer in the list. Reload the page.'); return; }
    // Fix 14 S11: moving the issue date to an earlier day needs the same right as when the quote is made
    if (updates.issueDate && before.issueDate && parseStandardDate(updates.issueDate).getTime() < parseStandardDate(before.issueDate).getTime() && !requirePermission('quote.backdate', before.quoteNumber)) return;
    if (updates.stage && updates.stage !== before.stage) addAuditLog('Changed quote stage', 'Quotes', before.quoteNumber, `${before.quoteNumber} (${before.customerName}) moved to ${updates.stage}.`, before.stage, updates.stage);
    else {
      const { oldValue: oldVal, newValue: newVal } = formatAuditDiff(before as any, updates as any);
      if (newVal) addAuditLog('Updated quote', 'Quotes', before.quoteNumber, `${currentUser.name} changed quote ${before.quoteNumber}.`, oldVal, newVal);
    }
    setSalesQuotations(prev =>
      prev.map(q => {
        if (q.id !== id) return q;
        const merged = { ...q, ...updates };
        return ensureQuoteValidity(merged);
      })
    );
  };

  const [chaJobs, setChaJobs] = useState<ChaJob[]>(() => {
    try {
      const local = localStorage.getItem('maps_cha_jobs');
      if (local) {
        const parsed: ChaJob[] = JSON.parse(local);
        // CHA2: Migrate any cached Export CHA jobs off Import "Home Consumption (Sec 46)"
        return parsed.map(j => {
          const isImport = j.direction === 'Import';
          if (!isImport && (!j.boeType || /Home Consumption|Sec 46|Ex-Bond|Into-Bond/i.test(j.boeType))) {
            return {
              ...j,
              direction: 'Export',
              boeType: j.scheme === 'None' ? 'Free Export Shipping Bill' : `${j.scheme} Shipping Bill`,
            };
          }
          return j;
        });
      }
    } catch {}
    return seed(MOCK_CHA_JOBS);
  });

  // Fix 9 C6: a LEO logged on a CHA record moves its job to "LEO granted", dated with the LEO date that was typed.
  // Fix 11 C3 / D5: forward only (a LEO on a loaded or sailed job never moves it back), a LEO needs its date, and the
  // job gets the LEO date, shipping bill number and date from the CHA record (the CHA record is the source).
  const leoEventForShipment = (j: ChaJob, leoDate?: string) => {
    if (!j.shipmentId) return;
    const leoDay = leoDate ? parseManifestDate(leoDate) : null;
    if (!leoDay) return;
    const leoIso = toIsoDay(leoDay);
    const when = formatSystemTimestamp(leoDay);
    setShipments(sPrev => sPrev.map(shipment => {
      if (shipment.id !== j.shipmentId) return shipment;
      const statusPatch = guardStatusPatch(shipment as any, { status: 'customs_cleared', statusLabel: 'LEO Granted - Cleared for Loading' }, { source: 'auto' }).patch;
      const sameLeo = (shipment.events || []).some(e => e.title === 'Customs Let Export Order (LEO) Granted' && e.timestamp === when);
      const leoEvent: TimelineEvent = {
        id: 'ev-leo-' + Date.now(),
        timestamp: when,
        title: 'Customs Let Export Order (LEO) Granted',
        location: shipment.polName || shipment.polCode || '',
        description: `Shipping Bill ${j.shippingBillNumber}: LEO logged from the CHA record${leoDay ? ` (LEO date ${formatDateStandard(leoDay)})` : ''}.`,
        category: 'customs',
        source: 'MANUAL',
        user: currentUser?.name || 'User'
      };
      return {
        ...shipment,
        ...statusPatch,
        leoDate: leoIso,
        ...(String(j.shippingBillNumber || '').trim() ? { shippingBillNo: String(j.shippingBillNumber).trim() } : {}),
        ...(String(j.shippingBillDate || '').trim() ? { shippingBillDate: j.shippingBillDate } : {}),
        events: sameLeo ? shipment.events : [leoEvent, ...shipment.events]
      };
    }));
  };

  const addChaJob = (job: ChaJob) => {
    if ((job.currentStage === 'LEO' || job.currentStage === 'Loaded') && !String(job.leoDate || '').trim()) {
      showToast('error', 'LEO date needed', 'Type the LEO date (from the Let Export Order) before marking LEO.');
      return false;
    }
    setChaJobs(prev => [job, ...prev]);
    if ((job.currentStage === 'LEO' || job.currentStage === 'Loaded') && job.leoDate) leoEventForShipment(job, job.leoDate);
    addAuditLog('Created CHA Job', 'Customs / CHA', job.shippingBillNumber || job.id, `CHA ${job.chaName} · ${job.direction || 'Export'} · job ${job.shipmentId || '—'} · HBL ${job.hblNumber || '—'} · SB date ${job.shippingBillDate || '—'}${job.leoDate ? ` · LEO ${job.leoDate}` : ''}`, '', job.currentStage);
    showToast('success', 'CHA Job Initiated', job.chaName ? `SB ${job.shippingBillNumber} assigned to ${job.chaName}` : `SB ${job.shippingBillNumber}. No customs broker chosen yet.`);
  };

  const updateChaJob = (id: string, updates: Partial<ChaJob>) => {
    const existingCha = chaJobs.find(c => c.id === id);
    // Fix 11 D5: "LEO" / "Loaded" needs the LEO date
    if ((updates.currentStage === 'LEO' || updates.currentStage === 'Loaded') && !String(updates.leoDate || existingCha?.leoDate || '').trim()) {
      showToast('error', 'LEO date needed', 'Type the LEO date (from the Let Export Order) before marking LEO.');
      return false;
    }
    const diff = formatAuditDiff(existingCha as any, updates as any);
    setChaJobs(prev => prev.map(j => (j.id === id ? { ...j, ...updates } : j)));
    // Integration Path 11: CHA LEO -> Shipment timeline & status
    if (existingCha && (updates.currentStage === 'Loaded' || updates.currentStage === 'LEO')) {
      leoEventForShipment({ ...existingCha, ...updates } as ChaJob, updates.leoDate || existingCha.leoDate);
    }
    if (diff.oldValue || diff.newValue) {
      addAuditLog('Updated CHA Job', 'Customs / CHA', existingCha?.shippingBillNumber || id, `Updated CHA: ${diff.keys.join(', ')}`, diff.oldValue, diff.newValue);
    }
  };

  /**
   * Fix 11 D5: the CHA record is the one source of SB / LEO. "Record LEO" on the job updates the job's live export CHA
   * record (or creates one with only what was typed); the CHA rule then writes the LEO date and SB on the job.
   */
  const recordJobLeo = (jobId: string, leo: { leoDate: string; shippingBillNumber: string; shippingBillDate?: string }): boolean => {
    const leoDay = parseManifestDate(leo.leoDate);
    if (!leoDay || !leo.shippingBillNumber.trim()) {
      showToast('error', 'Missing Customs Data', 'Enter both the Shipping Bill number and the LEO date.');
      return false;
    }
    const leoIso = toIsoDay(leoDay);
    const sbIso = leo.shippingBillDate && parseManifestDate(leo.shippingBillDate) ? toIsoDay(parseManifestDate(leo.shippingBillDate)!) : '';
    const job = shipments.find(j => j.id === jobId);
    const cha = chaJobs.find(c => c.shipmentId === jobId && (c.direction || 'Export') === 'Export' && !(c as any).deletedAt);
    if (cha) {
      const res = updateChaJob(cha.id, { currentStage: cha.currentStage === 'Loaded' ? 'Loaded' : 'LEO', leoDate: leoIso, shippingBillNumber: leo.shippingBillNumber.trim(), ...(sbIso ? { shippingBillDate: sbIso } : {}) });
      return res !== false;
    }
    const created: ChaJob = {
      id: newRecordId('cha'),
      direction: 'Export',
      shipmentId: jobId,
      hblNumber: String(job?.hblNo || ''),
      chaId: '', chaName: '', chaContact: '',
      shippingBillNumber: leo.shippingBillNumber.trim(),
      shippingBillDate: sbIso,
      leoDate: leoIso,
      // nothing typed for these: left blank, never a made-up duty status, scheme or ICEGATE status
      dutyStatus: '' as unknown as ChaJob['dutyStatus'],
      dutyPaidAmountINR: 0,
      currentStage: 'LEO',
      scheme: '' as unknown as ChaJob['scheme'],
      icegateStatus: '',
      documents: [],
    };
    return addChaJob(created) !== false;
  };

  // Fix 9 (A9): branch offices, a synced list (never sample data)
  const [branchOffices, setBranchOffices] = useState<BranchOffice[]>(() => {
    try {
      const raw = localStorage.getItem('maps_branch_offices_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  });
  useEffect(() => { safeWriteJson('maps_branch_offices_v1', branchOffices); }, [branchOffices]);

  // Fix 9 C10: the company's message templates (empty until the first edit = the built-ins) and the rules' on/off
  const [waTemplates, setWaTemplates] = useState<WaTemplate[]>(() => {
    try { const raw = localStorage.getItem('maps_wa_templates_v1'); const p = raw ? JSON.parse(raw) : []; return Array.isArray(p) ? p : []; } catch { return []; }
  });
  useEffect(() => { safeWriteJson('maps_wa_templates_v1', waTemplates); }, [waTemplates]);
  const [waRules, setWaRules] = useState<Record<string, boolean>>(() => {
    try { const raw = localStorage.getItem('maps_wa_rules_v1'); const p = raw ? JSON.parse(raw) : {}; return p && typeof p === 'object' && !Array.isArray(p) ? p : {}; } catch { return {}; }
  });
  useEffect(() => { safeWriteJson('maps_wa_rules_v1', waRules); }, [waRules]);
  // Fix 9 D9: Cargo Manifest overrides are saved on a manifest record per voyage (synced), not in page state
  const [cargoManifests, setCargoManifests] = useState<CargoManifestRecord[]>(() => {
    try { const raw = localStorage.getItem('maps_cargo_manifests_v1'); const p = raw ? JSON.parse(raw) : []; return Array.isArray(p) ? p : []; } catch { return []; }
  });
  useEffect(() => { safeWriteJson('maps_cargo_manifests_v1', cargoManifests); }, [cargoManifests]);
  const saveManifestOverride = (vessel: string, voyage: string, rowKey: string, text: string | null, reason: string, oldText = ''): boolean => {
    // Existing limit kept: only a Super Admin changes the manifested cargo text, always with a reason
    if (!requirePermission('manifest.override', `${vessel}/${voyage}`)) return false; // Fix 11 G2
    if (text !== null && !reason.trim()) {
      showToast('error', 'Reason Required', 'Type a reason before you save the change.');
      return false;
    }
    const at = new Date().toISOString();
    setCargoManifests(prev => withManifestOverride(prev, vessel, voyage, rowKey, text, { reason: reason.trim(), by: currentUser?.name || 'User', at }));
    addAuditLog(
      text === null ? 'RESET_MANIFEST_OVERRIDE' : 'MANIFEST_OVERRIDE',
      'Cargo Manifest',
      rowKey,
      text === null
        ? `Reset custom manifest override to automated HBL block by ${currentUser?.name || 'User'} (${vessel} ${voyage})`
        : `Super Admin ${currentUser?.name || 'User'} overrode cargo block on ${vessel} ${voyage} (Reason: ${reason.trim()})`,
      oldText.slice(0, 300),
      (text ?? '').slice(0, 300)
    );
    return true;
  };
  const saveWaTemplate = (t: WaTemplate): boolean => {
    if (!requirePermission('templates.edit', t.title)) return false;
    const before = effectiveTemplates(waTemplates).find(x => x.id === t.id);
    const next = { ...t, updatedAt: new Date().toISOString(), updatedBy: currentUser?.name || 'User' };
    setWaTemplates(prev => withTemplate(prev, next));
    addAuditLog('Edited Message Template', 'Communication Hub', t.title, `Template ${t.id} (${t.language})`, before ? `${before.title}: ${before.text}` : '', `${next.title}: ${next.text}`);
    return true;
  };
  const resetWaTemplate = (id: string): boolean => {
    const before = effectiveTemplates(waTemplates).find(x => x.id === id);
    if (!requirePermission('templates.edit', before?.title || id)) return false;
    setWaTemplates(prev => resetTemplate(prev, id));
    addAuditLog('Reset Message Template', 'Communication Hub', before?.title || id, `Template ${id} reset to the built-in text`, before?.text || '', DEFAULT_WA_TEMPLATES.find(d => d.id === id)?.text || '');
    return true;
  };
  const setWaRule = (id: string, on: boolean): boolean => {
    if (!requirePermission('templates.edit', id)) return false;
    setWaRules(prev => ({ ...prev, [id]: on }));
    addAuditLog('Changed Message Rule', 'Communication Hub', id, `Rule ${id} turned ${on ? 'on' : 'off'} (nothing is sent until WhatsApp is connected)`, String(Boolean(waRules[id])), String(on));
    return true;
  };
  const addBranchOffice = (b: Omit<BranchOffice, 'id' | 'createdAt' | 'createdBy'>) => {
    if (!requirePermission('settings.edit', b.name || 'Branch')) return { ok: false, errors: ['Not allowed'], warnings: [] };
    const clean = { ...b, name: String(b.name || '').trim(), address: String(b.address || '').trim(), gstin: String(b.gstin || '').trim().toUpperCase(), code: String(b.code || '').trim().toUpperCase() };
    const check = checkBranch(clean, firmDetailsRef.current?.pan);
    if (check.errors.length > 0) {
      showToast('error', 'Check the branch', check.errors.join(' '));
      return { ok: false, ...check };
    }
    const rec: BranchOffice = { ...clean, stateName: stateNameOf(clean.stateCode), id: `br-${Date.now()}`, createdAt: new Date().toISOString(), createdBy: currentUser.name };
    setBranchOffices(prev => [...prev, rec]);
    addAuditLog('Added Branch Office', 'Settings', rec.code || rec.name, `${currentUser.name} added branch "${rec.name}" (${rec.stateName || rec.stateCode})${rec.gstin ? `, GSTIN ${rec.gstin}` : ''}.`, undefined, JSON.stringify({ name: rec.name, stateCode: rec.stateCode, gstin: rec.gstin }));
    showToast(check.warnings.length ? 'warning' : 'success', 'Branch saved', check.warnings.length ? check.warnings.join(' ') : `${rec.name} is saved.`);
    return { ok: true, ...check };
  };

  // B27: edit a saved branch office. The same validation as adding; the record is updated in place (never deleted).
  const updateBranchOffice = (id: string, updates: Partial<Omit<BranchOffice, 'id' | 'createdAt' | 'createdBy'>>) => {
    if (!requirePermission('settings.edit', updates.name || 'Branch')) return { ok: false, errors: ['Not allowed'], warnings: [] };
    const existing = branchOffices.find(b => b.id === id);
    if (!existing) return { ok: false, errors: ['Branch not found'], warnings: [] };
    const merged = { ...existing, ...updates };
    const clean = { ...merged, name: String(merged.name || '').trim(), address: String(merged.address || '').trim(), gstin: String(merged.gstin || '').trim().toUpperCase(), code: String(merged.code || '').trim().toUpperCase() };
    const check = checkBranch(clean, firmDetailsRef.current?.pan);
    if (check.errors.length > 0) { showToast('error', 'Check the branch', check.errors.join(' ')); return { ok: false, ...check }; }
    const rec: BranchOffice = { ...clean, stateName: stateNameOf(clean.stateCode) };
    setBranchOffices(prev => prev.map(b => b.id === id ? rec : b));
    addAuditLog('Updated Branch Office', 'Settings', rec.code || rec.name, `${currentUser.name} edited branch "${rec.name}" (${rec.stateName || rec.stateCode}).`, JSON.stringify({ name: existing.name, gstin: existing.gstin }), JSON.stringify({ name: rec.name, gstin: rec.gstin }));
    showToast(check.warnings.length ? 'warning' : 'success', 'Branch updated', check.warnings.length ? check.warnings.join(' ') : `${rec.name} is updated.`);
    return { ok: true, ...check };
  };

  const setBranchOfficeActive = (id: string, active: boolean) => {
    if (!requirePermission('settings.edit', 'Branch')) return;
    const existing = branchOffices.find(b => b.id === id);
    if (!existing) return;
    setBranchOffices(prev => prev.map(b => b.id === id ? { ...b, active } : b));
    addAuditLog(active ? 'Reactivated Branch Office' : 'Deactivated Branch Office', 'Settings', existing.code || existing.name, `${currentUser.name} ${active ? 'reactivated' : 'deactivated'} branch "${existing.name}".`);
    showToast('success', active ? 'Branch reactivated' : 'Branch deactivated', `${existing.name} is now ${active ? 'active' : 'inactive'}.`);
  };

  const [truckingTrips, setTruckingTrips] = useState<TruckingTrip[]>(() => {
    return safeReadList('maps_trucking_trips', seed(MOCK_TRUCKING_TRIPS));
  });

  /** Fix 11 B6: trip and LR numbers come from the server (operational series: at creation); the id is a UUID. */
  const addTruckingTrip = async (input: TruckingTrip): Promise<TruckingTrip | null> => {
    let trip = input;
    const date = getSystemDateISO();
    if (!String(trip.tripNumber || '').trim()) {
      const n = await requestDocNumber('TRIP', date);
      if (!n.ok) { showToast('error', 'Trip not saved', n.offline ? "Couldn't get a trip number from the server. Nothing was saved; try again when you're online." : n.error); return null; }
      trip = { ...trip, tripNumber: n.number };
    }
    if (!String(trip.lrNumber || '').trim()) {
      const n = await requestDocNumber('LR', date);
      if (!n.ok) { showToast('error', 'Trip not saved', n.offline ? "Couldn't get an LR number from the server. Nothing was saved; try again when you're online." : n.error); return null; }
      trip = { ...trip, lrNumber: n.number };
    }
    if (!trip.id || /^trip-\d+$/.test(trip.id)) trip = { ...trip, id: newRecordId('trip') };
    setTruckingTrips(prev => [trip, ...prev]);
    addAuditLog('Created Trucking Trip', 'Trucking', trip.tripNumber, `Trip ${trip.tripNumber}${trip.shipmentId ? ` for job ${trip.shipmentId}` : ''} · LR ${trip.lrNumber || '—'} · ${trip.tripType} · ${trip.containerNumber} · ${trip.origin} → ${trip.destination} · ${trip.transporterName}`, '', trip.status);
    showToast('success', 'Trucking Trip Assigned', `Trip ${trip.tripNumber} to ${trip.transporterName}`);
    return trip;
  };

  /**
   * Fix 9 C8: move a trip one step on (or mark it delayed), with the time the user typed for that step.
   * Each step writes an audit row. Completed needs the receiver's name; the POD file is optional.
   */
  const advanceTruckingTrip = (id: string, step: { status: TruckingTrip['status']; at?: string; receiverName?: string; podFile?: FileRef; reason?: string }): boolean => {
    const trip = truckingTrips.find(t => t.id === id);
    if (!trip) return false;
    const next = nextTripStep(trip);
    if (step.status === 'Delayed') {
      if (!String(step.reason || '').trim()) { showToast('error', 'Reason needed', 'Type why the trip is delayed.'); return false; }
      if (trip.status === 'Completed') { showToast('error', 'Trip completed', 'A completed trip cannot be marked delayed.'); return false; }
    } else {
      if (!next || next.status !== step.status) { showToast('error', 'Step not allowed', `The next step for ${trip.tripNumber} is ${next ? next.label : 'none (completed)'}.`); return false; }
      if (!step.at) { showToast('error', 'Time needed', `Pick the ${next.timeLabel.toLowerCase()} time.`); return false; }
      if (step.status === 'Completed' && !String(step.receiverName || '').trim()) { showToast('error', 'Receiver needed', 'Type the name of the person who received the container.'); return false; }
    }
    const updates: Partial<TruckingTrip> = step.status === 'Delayed'
      ? { status: 'Delayed', statusBeforeDelay: tripStepOf(trip) as any, delayReason: String(step.reason).trim(), delayedAt: step.at || '' }
      : {
          status: step.status,
          ...(next?.timeField ? { [next.timeField]: step.at } : {}),
          ...(step.status === 'Completed' ? { receiverName: String(step.receiverName).trim(), ...(step.podFile ? { podFile: step.podFile } : {}) } : {}),
        };
    updateTruckingTrip(id, updates);
    addAuditLog(
      step.status === 'Delayed' ? 'Trip Delayed' : `Trip ${step.status}`,
      'Trucking',
      trip.tripNumber,
      tripStepAuditText(trip, step.status, step.at, step.status === 'Delayed' ? `reason: ${step.reason}` : step.status === 'Completed' ? `received by ${step.receiverName}${step.podFile ? ` · POD ${step.podFile.fileName}` : ' · no POD file'}` : ''),
      trip.status,
      step.status,
    );
    return true;
  };

  /** Fix 9 C8: attach the POD file to a completed trip (Storage). */
  const setTripPod = (id: string, podFile: FileRef) => {
    const trip = truckingTrips.find(t => t.id === id);
    if (!trip) return;
    updateTruckingTrip(id, { podFile });
    addAuditLog('Trip POD Attached', 'Trucking', trip.tripNumber, `POD ${podFile.fileName} attached to trip ${trip.tripNumber}`, trip.podFile?.fileName || '', podFile.fileName);
  };

  const updateTruckingTrip = (id: string, updates: Partial<TruckingTrip>) => {
    const trip = truckingTrips.find(t => t.id === id);
    setTruckingTrips(prev => prev.map(t => (t.id === id ? { ...t, ...updates } : t)));
    if (trip && updates.status && updates.status !== trip.status) addAuditLog('Changed trip status', 'Trucking', trip.tripNumber, `Trip ${trip.tripNumber}${trip.containerNumber ? ` (${trip.containerNumber})` : ''} for job ${trip.shipmentId || '—'} is now ${updates.status}.`, trip.status, updates.status);
    // Integration Path 12, Fix 11 D6: a completed trip writes its event on the job and moves THAT box's stage by trip
    // type (Empty Pickup -> EMPTY PICKED UP, Factory to CFS -> STUFFING, CFS to Port -> GATE-IN, Port to Factory ->
    // GATED OUT, Empty Return -> EMPTY RETURNED) through updateContainerStage (its VGM / DO gates), forward only. The
    // job status follows the boxes; a trip never sets it directly.
    if (!trip || updates.status !== 'Completed' || trip.status === 'Completed' || !trip.shipmentId) return;
    const job = shipments.find(sh => sh.id === trip.shipmentId);
    if (!job) return;
    // Fix 9 C8: the delivered time typed on the trip, the receiver's name, and a POD claim only when a POD file exists
    const deliveredAt = updates.deliveredTime ? new Date(updates.deliveredTime) : null;
    const nowStr = deliveredAt && !Number.isNaN(deliveredAt.getTime()) ? formatSystemTimestamp(deliveredAt) : formatSystemTimestamp();
    const podEvent: TimelineEvent = {
      id: newRecordId('ev-truck'),
      timestamp: nowStr,
      title: `Trip ${trip.tripType} completed${(updates.podFile || trip.podFile) ? ' (POD received)' : ''}`,
      location: trip.destination,
      description: `Container ${trip.containerNumber || '—'} moved by ${trip.transporterName} (LR ${trip.lrNumber || '—'})${updates.receiverName ? `, received by ${updates.receiverName}` : ''}.${(updates.podFile || trip.podFile) ? ' POD attached.' : ''}`,
      category: 'delivery',
      source: 'MANUAL',
      user: trip.driverName || currentUser?.name || 'User'
    };
    setShipments(sPrev => sPrev.map(shipment => (shipment.id === job.id ? { ...shipment, events: [podEvent, ...(shipment.events || [])] } : shipment)));
    const direction: 'Import' | 'Export' = job.jobType === 'Import' ? 'Import' : 'Export';
    const stage = tripCompletionStage(trip.tripType, direction);
    const boxNo = String(trip.containerNumber || '').trim();
    if (!stage || !boxNo) return;
    const row = buildActiveFleetContainers([job], managedContainers, ddTariffs, mbls as any[], hbls as any[], sailings as any[], { vgms: vgmDeclarations as any[] })
      .find(r => isSameBoxRecord(r, { shipmentId: job.id, containerNumber: boxNo }));
    if (!row) return;
    if (stageIndex(direction, row.currentStage) >= stageIndex(direction, stage)) return; // already there or past it
    const day = deliveredAt && !Number.isNaN(deliveredAt.getTime()) ? toIsoDay(deliveredAt) : undefined;
    updateContainerStage(row.id, stage, `Trip ${trip.tripNumber || ''} (${trip.tripType}) completed`, { base: row, stageDate: day, allowSkip: true });
  };

  const [dgShipments, setDgShipments] = useState<DangerousGoodsItem[]>(() => {
    return safeReadList('maps_dg_shipments', seed(MOCK_DG_SHIPMENTS));
  });

  /** Fix 11 B6: the DGD number comes from the server when the declaration is created, and is saved on it. */
  const addDgShipment = async (input: DangerousGoodsItem): Promise<DangerousGoodsItem | null> => {
    let item = input;
    if (blockBadContainers(item, 'Dangerous goods')) return null;
    if (!String((item as any).declarationNumber || '').trim()) {
      const n = await requestDocNumber('DGD', getSystemDateISO());
      if (!n.ok) { showToast('error', 'DG declaration not saved', n.offline ? "Couldn't get a DGD number from the server. Nothing was saved; try again when you're online." : n.error); return null; }
      item = { ...item, declarationNumber: n.number } as DangerousGoodsItem;
    }
    if (!item.id || /^dg-\d+$/.test(item.id)) item = { ...item, id: newRecordId('dg') };
    setDgShipments(prev => [item, ...prev]);
    const unRaw = String(item.unNumber || '').trim().toUpperCase();
    const unLabel = !unRaw ? 'DG record' : unRaw.startsWith('UN') ? unRaw : `UN${unRaw}`;
    // Round 11c fix 2 (Part 2.1): record DG declaration create event in the audit log.
    addAuditLog('Created DG Declaration', 'Dangerous Goods', item.id || unLabel, `Added DG ${unLabel} (${item.properShippingName || ''}) for HBL ${item.hblNumber || '—'}`);
    showToast('warning', 'Dangerous Goods Manifested', `${unLabel}${item.properShippingName ? ` (${item.properShippingName})` : ''} recorded.`);
    return item;
  };

  const updateDgShipment = (id: string, updates: Partial<DangerousGoodsItem>) => {
    if (blockBadContainers(updates, 'Dangerous goods')) return;
    const before = dgShipments.find(d => d.id === id);
    setDgShipments(prev => prev.map(d => d.id === id ? { ...d, ...updates } : d));
    // Round 11c fix 2 (Part 2.1): record DG update event with the changed fields.
    if (before) {
      const diff = formatAuditDiff(before as any, updates as any);
      if (diff.keys.length > 0) {
        addAuditLog('Updated DG Declaration', 'Dangerous Goods', id, `Updated ${diff.keys.join(', ')}`, diff.oldValue, diff.newValue);
      }
    }
  };

  const [approvalRequests, setApprovalRequests] = useState<ApprovalRequest[]>(() => {
    try {
      const local = localStorage.getItem('maps_approval_requests');
      if (local) {
        const parsed: ApprovalRequest[] = JSON.parse(local);
        const isDemoMode = localStorage.getItem('maps_demo_mode') === 'true';
        return isDemoMode ? parsed : parsed.filter(r => !/^appr-00[1-3]$/.test(r.id));
      }
    } catch {}
    return typeof window !== 'undefined' && localStorage.getItem('maps_demo_mode') === 'true'
      ? seed(MOCK_APPROVAL_REQUESTS)
      : [];
  });

  useEffect(() => { safeWriteJson('maps_igm_records', igmRecords); }, [igmRecords]);
  useEffect(() => { safeWriteJson('maps_shipping_instructions', shippingInstructions); }, [shippingInstructions]);
  useEffect(() => { safeWriteJson('maps_sales_quotations', salesQuotations); }, [salesQuotations]);
  useEffect(() => { safeWriteJson('maps_cha_jobs', chaJobs); }, [chaJobs]);
  useEffect(() => { safeWriteJson('maps_trucking_trips', truckingTrips); }, [truckingTrips]);
  useEffect(() => { safeWriteJson('maps_dg_shipments', dgShipments); }, [dgShipments]);
  useEffect(() => { safeWriteJson('maps_approval_requests', approvalRequests); }, [approvalRequests]);

  const [approvalRules] = useState<ApprovalRule[]>(MOCK_APPROVAL_RULES);

  const createApprovalRequest = (req: Omit<ApprovalRequest, 'id' | 'requestedAt' | 'status'>) => {
    const timeStr = formatSystemTimestamp();
    const newReq: ApprovalRequest = {
      ...req,
      id: 'appr-' + Date.now(),
      requestedAt: timeStr,
      status: 'Pending'
    };
    setApprovalRequests(prev => [newReq, ...prev]);
    addAuditLog('Created Approval Request', 'Approvals', newReq.entityReference, `Rule triggered: ${newReq.ruleTitle}`);
    showToast('warning', 'Approval request passed up', `Routed to ${newReq.requiredRole.toUpperCase()} for authorization.`);
  };

  const decideApprovalRequest = (id: string, status: 'Approved' | 'Rejected', decisionNotes: string) => {
    const timeStr = formatSystemTimestamp();
    {
      const target = approvalRequests.find(r => r.id === id);
      // Fix 16 2.3: a rate request is decided on the request itself (it makes the customer rates); same rule everywhere
      if (target && target.entityType === 'RATE_REQUEST') {
        decideRateRequest(target.entityId, status === 'Approved' ? 'approve' : 'reject', {}, decisionNotes);
        return;
      }
      if (target && !requirePermission('approval.decide', target.entityReference || id, { approverRole: target.requiredRole })) return;
    }

    setApprovalRequests(prev => prev.map(r => r.id === id ? {
      ...r,
      status,
      decisionNotes,
      decidedBy: `${currentUser.name} (${currentUser.title})`,
      decidedAt: timeStr
    } : r));

    const req = approvalRequests.find(r => r.id === id);
    if (req) {
      addAuditLog(`Approval ${status}`, 'Approvals', req.entityReference, `${status} by ${currentUser.name}: ${decisionNotes}`, `status: ${req.status}`, `status: ${status}`);
      showToast(status === 'Approved' ? 'success' : 'error', `Request ${status}`, `${req.entityReference} was ${status.toLowerCase()}.`);
    }
  };

  // ══════════════════════════════════════════════════════════════════════════
  // Fix 16 PHASE 2 — RATE REQUESTS WITH HQ APPROVAL (one list: srrs)
  // ══════════════════════════════════════════════════════════════════════════
  const partyNameOf = (id?: string) => (id ? parties.find(p => p.id === id)?.name || '' : '');
  const mayUseRateRequests = () => !isCustomerLogin(currentUser) && canAccessModule(currentUser.role, 'rate_requests');
  /** the request as saved: the party names written next to the ids (old screens read the names) */
  const withPartyNames = (r: Partial<SpecialRateRequest>): Partial<SpecialRateRequest> => ({
    ...r,
    bookingParty: partyNameOf(r.customerId) || r.bookingParty || '',
    shipper: partyNameOf(r.shipperId || (r.direction !== 'Import' ? r.customerId : undefined)) || r.shipper || '',
    forwarder: partyNameOf(r.forwarderId) || r.forwarder,
    rebateParty: partyNameOf(r.rebatePartyId) || r.rebateParty,
    principal: r.shippingLine || r.principal || '',
  });

  const saveRateRequest = (input: Partial<SpecialRateRequest>): SpecialRateRequest | null => {
    if (!mayUseRateRequests()) { showToast('error', 'Not allowed for your role', 'Your login cannot make rate requests.'); return null; }
    const existing = input.id ? srrs.find(r => r.id === input.id) : undefined;
    if (existing && !['Open', 'Countered', 'Line Counter'].includes(existing.status)) {
      showToast('error', 'Already with HQ', `${rrLabel(existing)} is ${existing.status.toLowerCase()}; it can no longer be changed.`);
      return null;
    }
    const now = formatSystemTimestamp();
    const next = {
      items: [], dpdFlag: false, rateType: 'Contract Rate', salesPerson: currentUser.name, noOfBlsAgreed: 1, effectFrom: '', effectTo: '', principal: '', bookingParty: '', shipper: '',
      ...(existing || {}), ...withPartyNames(input),
      id: existing?.id || newRecordId('rr'), srrNumber: existing?.srrNumber || '', status: existing?.status || 'Open',
      requestedBy: existing?.requestedBy || currentUser.name, requestedById: existing?.requestedById || currentUser.id,
      requestedDate: existing?.requestedDate || getSystemDateISO(), createdAt: existing?.createdAt || now,
    } as SpecialRateRequest;
    setSrrs(prev => (existing ? prev.map(r => (r.id === next.id ? next : r)) : [next, ...prev]));
    // 2.5: a request made from a quote is linked both ways (the quote's "Convert to booking" uses it once approved)
    if (!existing && next.quoteId) setSalesQuotations(prev => prev.map(q => (q.id === next.quoteId ? { ...q, rateRequestId: next.id } : q)));
    addAuditLog(existing ? 'Rate request changed' : 'Rate request drafted', 'Rate requests', next.id, `${next.srrNumber ? `Rate request ${next.srrNumber}` : 'New rate request'} ${existing ? 'changed' : 'drafted'} by ${currentUser.name} for ${next.bookingParty || '—'}: ${laneText(next)}, ${rateSummary(next, 'requested')}`);
    return next;
  };

  const sendRateRequestToHq = async (id: string, draft?: Partial<SpecialRateRequest>): Promise<boolean> => {
    const saved = draft ? saveRateRequest({ ...draft, id: id || draft.id }) : srrs.find(r => r.id === id) || null;
    if (!saved) return false;
    id = saved.id;
    const problems = rateRequestProblems(saved, { partyIds: new Set(parties.filter(p => !p.deleted_at).map(p => p.id)), heads: chargeMaster });
    if (problems.length) { showToast('error', 'Check the rate request', problems[0]); return false; }
    let number = saved.srrNumber;
    if (!number) {
      const res = await requestDocNumber('RR', getSystemDateISO());
      if (!res.ok) { showToast('error', 'Not sent', `${res.error} The request stays as a draft.`); return false; }
      number = res.number;
    }
    if (!rateApprovalNeeded(flowSettings)) {
      // "Rate approval needed" is OFF for this company: the complete request is approved as it is saved (by the person
      // saving it, named in the audit), and its customer rates are made at once. Tabs, booking and Utilised work the same.
      const approved = { ...approveRateRequest({ ...saved, srrNumber: number, requestedDate: getSystemDateISO() }, {}, currentUser.name, getSystemDateISO(), 'Rate approval is off for this company', currentUser.id), autoApproved: true };
      const made = customerRatesFromRequest(approved, () => newRecordId('cr'), { by: currentUser.name, at: new Date().toISOString() });
      setSrrs(prev => prev.map(r => (r.id === id ? approved : r)));
      setCustomerRates(prev => [...prev, ...made]);
      addAuditLog('Rate request approved', 'Rate requests', number, `Rate request ${number} saved as approved by ${currentUser.name} (rate approval is off for this company): ${approved.bookingParty || '—'}, ${laneText(approved)}, ${rateSummary(approved, 'approved')}. ${made.length} customer rate(s) made.`, 'status: Open', 'status: Approved');
      showToast('success', 'Saved and approved', `${number}: ${made.length} customer rate(s) made. (Rate approval is off in Settings > Approval chains.)`);
      return true;
    }
    const sent: SpecialRateRequest = { ...saved, srrNumber: number, status: 'Submitted', requestedDate: getSystemDateISO() };
    setSrrs(prev => prev.map(r => (r.id === id ? sent : r)));
    // one approval item per send; an older one (countered) is closed
    const apprId = 'appr-rr-' + Date.now();
    setApprovalRequests(prev => [
      { id: apprId, ruleId: 'rule-rate-request', ruleTitle: 'Rate request', entityType: 'RATE_REQUEST', entityId: id, entityReference: number,
        requestedBy: currentUser.name, requestedById: currentUser.id, requestedAt: formatSystemTimestamp(), requiredRole: 'super_admin', status: 'Pending',
        reason: `${sent.bookingParty || 'Customer'}: ${laneText(sent)}. ${rateSummary(sent, 'requested')}. ${sent.noOfBlsAgreed} BL(s).` } as ApprovalRequest,
      ...prev,
    ]);
    setSrrs(prev => prev.map(r => (r.id === id ? { ...r, approvalRequestId: apprId } : r)));
    addAuditLog('Rate request sent', 'Rate requests', number, `Rate request ${number} sent to HQ by ${currentUser.name}: ${sent.bookingParty || '—'}, ${laneText(sent)}, ${rateSummary(sent, 'requested')}`);
    showToast('success', 'Sent to HQ', `${number} is waiting for a person with "Approve a rate request". Nothing is approved by itself.`);
    return true;
  };

  const decideRateRequest = (id: string, action: 'approve' | 'counter' | 'reject', rates: Record<string, number | undefined>, note: string): boolean => {
    const r = srrs.find(x => x.id === id);
    if (!r) { showToast('error', 'Not found', 'That rate request is no longer in the list.'); return false; }
    if (!requirePermission('rates.approve', rrLabel(r))) return false;
    const may = mayDecideRateRequest(currentUser, r, true);
    if (!may.ok) {
      addAuditLog('Blocked Action', 'Rate requests', rrLabel(r), `${currentUser.name} tried to decide rate request ${rrLabel(r)}: ${may.why}`);
      showToast('error', 'Not allowed', may.why);
      return false;
    }
    const today = getSystemDateISO();
    const by = currentUser.name;
    let next: SpecialRateRequest;
    let apprStatus: ApprovalRequest['status'];
    if (action === 'approve') {
      next = approveRateRequest(r, rates, by, today, note, currentUser.id);
      const made = customerRatesFromRequest(next, () => newRecordId('cr'), { by, at: new Date().toISOString() });
      setCustomerRates(prev => [...prev, ...made]);
      apprStatus = 'Approved';
      addAuditLog('Rate request approved', 'Rate requests', rrLabel(next), `Rate request ${rrLabel(next)} approved by ${by}: ${rateSummary(next, 'approved')}. ${made.length} customer rate(s) made for ${next.bookingParty || '—'}.`, `status: ${r.status}`, 'status: Approved');
      showToast('success', 'Approved', `${rrLabel(next)}: ${made.length} customer rate(s) made. New quotes, bookings and invoices for this customer use them first.`);
    } else if (action === 'counter') {
      if (!Object.values(rates).some(v => v !== undefined)) { showToast('error', 'Type a counter rate', 'Type the rate HQ offers on at least one line.'); return false; }
      next = counterRateRequest(r, rates, by, today, note);
      apprStatus = 'Countered';
      addAuditLog('Rate request countered', 'Rate requests', rrLabel(next), `Rate request ${rrLabel(next)} countered by ${by}: ${rateSummary(next, 'counter')}${note ? `. ${note}` : ''}`, `status: ${r.status}`, 'status: Countered');
      showToast('info', 'Countered', `${rrLabel(next)} went back to ${r.requestedBy} with HQ's rates.`);
    } else {
      const res = rejectRateRequest(r, note, by, today);
      if ('error' in res) { showToast('error', 'Reason needed', res.error); return false; }
      next = res;
      apprStatus = 'Rejected';
      addAuditLog('Rate request rejected', 'Rate requests', rrLabel(next), `Rate request ${rrLabel(next)} rejected by ${by}: ${note}. No customer rate made.`, `status: ${r.status}`, 'status: Rejected');
      showToast('info', 'Rejected', `${rrLabel(next)} was rejected. No customer rate was made.`);
    }
    setSrrs(prev => prev.map(x => (x.id === id ? next : x)));
    const stamp = formatSystemTimestamp();
    setApprovalRequests(prev => prev.map(a => (a.entityType === 'RATE_REQUEST' && a.entityId === id && a.status === 'Pending'
      ? { ...a, status: apprStatus, decisionNotes: note || apprStatus, decidedBy: `${by} (${currentUser.title || currentUser.role})`, decidedAt: stamp } : a)));
    return true;
  };

  const deleteRateRequest = (id: string): boolean => {
    const r = srrs.find(x => x.id === id);
    if (!r || !mayUseRateRequests()) return false;
    if (r.status === 'Approved' || r.status === 'Utilised' || r.status === 'Submitted') {
      showToast('error', 'Cannot delete', r.status === 'Submitted' ? 'It is with HQ. Ask HQ to reject it first.' : 'An approved request made customer rates; archive those rates instead.');
      return false;
    }
    setSrrs(prev => prev.map(x => (x.id === id ? { ...x, deletedAt: new Date().toISOString() } : x)));
    addAuditLog('Rate request deleted', 'Rate requests', rrLabel(r), `Rate request ${rrLabel(r)} deleted by ${currentUser.name} (soft delete; kept for the audit).`);
    return true;
  };

  const setRateApprovalNeeded = (on: boolean): boolean => {
    if (!requirePermission('settings.edit', 'Rate approval needed')) return false;
    if (rateApprovalNeeded(flowSettings) === on) return true;
    const next: FlowSettings = { ...flowSettings, rateApprovalNeeded: on, updatedBy: currentUser.name, updatedAt: new Date().toISOString() };
    setFlowSettings(next);
    addAuditLog(on ? 'Rate approval turned on' : 'Rate approval turned off', 'Settings', 'Rate approval needed', `${flowSettingText(on)} Changed by ${currentUser.name}.`, `rateApprovalNeeded: ${rateApprovalNeeded(flowSettings)}`, `rateApprovalNeeded: ${on}`);
    showToast('success', on ? 'Rate approval is on' : 'Rate approval is off', flowSettingText(on));
    return true;
  };

  /** Fix 16 2.4: a booking made from (or priced by) a request is listed on it; it moves to Utilised when its BLs are used. */
  const linkJobToRateRequest = (rateRequestId: string, jobId: string) => {
    const r = srrs.find(x => x.id === rateRequestId);
    if (!r || !jobId) return;
    const linked = linkJobToRequest(r, jobId);
    if (linked === r) return;
    const blCount = (jid: string) => hbls.filter(h => h.shipmentId === jid && !(h as any).deletedAt && h.status !== 'Cancelled').length;
    const view = rateRequestView(linked, getSystemDateISO(), blCount);
    const next = view.tab === 'Utilised' && linked.status === 'Approved' ? { ...linked, status: 'Utilised' as const } : linked;
    setSrrs(prev => prev.map(x => (x.id === rateRequestId ? next : x)));
    addAuditLog('Rate request used', 'Rate requests', rrLabel(r), `Booking ${jobId} made from rate request ${rrLabel(r)} by ${currentUser.name}: ${view.usedText}.`);
    if (next.status === 'Utilised') addAuditLog('Rate request utilised', 'Rate requests', rrLabel(r), `Rate request ${rrLabel(r)} moved to Utilised: ${view.usedText}.`, 'status: Approved', 'status: Utilised');
  };

  // ══════════════════════════════════════════════════════════════════════════
  // ROUND 11a — USERS, ROLES & LOGINS
  // Each company manages only its OWN users. Real logins are created server-side (adminUserService →
  // Edge Function with the service-role key); the browser never holds that key. Every add, approve,
  // reject, role change, reset and deactivate is written to the Audit Log. Passwords are shown once and
  // never stored in plain text here.
  // ══════════════════════════════════════════════════════════════════════════

  const createUserWithLogin = async (form: UserAdminForm): Promise<UserAdminResult> => {
    if (!canManageUsers(currentUser.role)) {
      addAuditLog('Blocked Add User', 'Users & Roles', form.email || '(blank)', `${currentUser.name} (${currentUser.role}) tried to create a login. Only a Super Admin can.`);
      showToast('error', 'Not Allowed', 'Only a Super Admin can create logins.');
      return { ok: false, error: 'Only a Super Admin can create logins.' };
    }
    const check = validateNewUserForm(form as NewUserForm, { requirePassword: true });
    if (!check.valid) {
      showToast('error', 'Check the form', check.errors[0]);
      return { ok: false, error: check.errors[0] };
    }
    // Guard against a duplicate email in this company's roster.
    if (users.some(u => u.email.toLowerCase() === form.email.trim().toLowerCase())) {
      showToast('error', 'Already a User', `${form.email} is already a user in this company.`);
      return { ok: false, error: 'That email is already a user in this company.' };
    }

    const online = isAdminApiAvailable() && isRealAuthId(currentUser.id);
    if (online) {
      const payload = buildAdminCreatePayload(form as NewUserForm);
      const res = await adminCreateUser(payload);
      if (!res.success || !res.data) {
        addAuditLog('Failed Add User', 'Users & Roles', payload.email, `Login creation failed for ${payload.name}: ${res.error || 'unknown error'}`);
        showToast('error', 'Could Not Create Login', res.error || 'The login could not be created.');
        return { ok: false, error: res.error };
      }
      const roster = buildRosterUser(form as NewUserForm, res.data.id) as unknown as User;
      // Fix 11 A5: the login was made but its company profile row was not written: say so, mark it, offer Retry
      if (res.data.profileWarning) {
        setUsers(prev => [{ ...roster, setupIncomplete: true }, ...prev.filter(u => u.email.toLowerCase() !== roster.email.toLowerCase())]);
        addAuditLog('User Setup Incomplete', 'Users & Roles', roster.email, `The login for ${roster.name} was created but its company profile was not saved: ${res.data.profileWarning}`, undefined, undefined, res.auditEventId);
        showToast('error', 'Setup incomplete', `${roster.name}'s login was created but the company profile was not saved (${res.data.profileWarning}). Open Settings > Users and press Retry.`);
        loadRosterRef.current().catch(() => {});
        return { ok: false, error: `Setup incomplete: ${res.data.profileWarning}`, password: form.password, loginCreated: true };
      }
      setUsers(prev => [roster, ...prev.filter(u => u.email.toLowerCase() !== roster.email.toLowerCase())]);
      loadRosterRef.current().catch(() => {}); // Fix 11 B2: re-read the Users list from the database
      addAuditLog('Created User Login', 'Users & Roles', roster.email, describeLoginCreated(currentUser.name, roster.role, roster.name, roster.email), undefined, `role: ${roster.role} | branch: ${roster.branch || 'Head Office'}`, res.auditEventId);
      showToast('success', 'Login Created', `${roster.name} can now sign in with ${roster.email}.`);
      return { ok: true, password: form.password, loginCreated: true };
    }

    // Offline / demo workspace: a real login needs the online workspace. Add the roster row so the list is
    // correct, but make clear no password-protected login was issued here.
    const roster = buildRosterUser(form as NewUserForm, `user-${Date.now()}`) as unknown as User;
    setUsers(prev => [roster, ...prev.filter(u => u.email.toLowerCase() !== roster.email.toLowerCase())]);
    addAuditLog('Added User (roster only)', 'Users & Roles', roster.email, `Added ${roster.name} as ${roster.role}. A sign-in login is created once the online workspace is connected.`);
    showToast('info', 'User Added', 'Logins are created in the online workspace. This user was added to the roster.');
    return { ok: true, loginCreated: false };
  };

  /**
   * Create the sign-in login for a roster row that has none ("No login yet"). The server links the login to the
   * Super Admin's own company; role and branch come from the row. When it cannot be done the reason is shown and
   * nothing is pretended: no "password set" toast for a user who still cannot sign in.
   */
  const createLoginForUser = async (userId: string, password: string): Promise<UserAdminResult> => {
    const target = users.find(u => u.id === userId);
    const decision = canCreateLoginForRoster({
      actorRole: currentUser.role,
      adminApiAvailable: isAdminApiAvailable(),
      actorHasRealSession: isRealAuthId(currentUser.id),
      target: target || { id: userId },
    });
    if (!target) {
      showToast('error', 'User Not Found', 'That user is no longer in the list.');
      return { ok: false, error: 'User not found.' };
    }
    if (!decision.ok) {
      addAuditLog('Blocked Create Login', 'Users & Roles', target.email, `${currentUser.name} could not create a login for ${target.name}: ${decision.reason}`);
      showToast('error', 'Cannot Create Login', decision.reason);
      return { ok: false, error: decision.reason };
    }
    const pw = validatePassword(password);
    if (!pw.isValid) {
      showToast('error', 'Weak Password', pw.message);
      return { ok: false, error: pw.message };
    }
    const res = await adminCreateUser(buildCreateLoginPayloadForRoster(target, password));
    if (!res.success || !res.data) {
      const msg = res.error || 'The login could not be created.';
      addAuditLog('Failed Create Login', 'Users & Roles', target.email, `Login creation failed for ${target.name}: ${msg}`);
      showToast('error', 'Could Not Create Login', msg);
      return { ok: false, error: msg };
    }
    // The same person keeps their row; it now points at the real login id.
    setUsers(prev => prev.map(u => u.id === userId ? { ...u, id: res.data!.id, status: 'active', lastLogin: 'Login created' } : u));
    loadRosterRef.current().catch(() => {}); // Fix 11 B2: re-read the Users list from the database
    addAuditLog('Created User Login', 'Users & Roles', target.email, describeLoginCreated(currentUser.name, target.role, target.name, target.email), undefined, `role: ${target.role} | branch: ${target.branch || 'Head Office'}`, res.auditEventId);
    showToast('success', 'Login Created', `${target.name} can now sign in with ${target.email}.`);
    return { ok: true, password, loginCreated: true };
  };

  /** Fix 11 A5: write the missing company profile row of a "Setup incomplete" login (Super Admin only). */
  const retryUserSetup = async (userId: string): Promise<UserAdminResult> => {
    if (!canManageUsers(currentUser.role)) {
      showToast('error', 'Not Allowed', 'Only a Super Admin can finish a user setup.');
      return { ok: false, error: 'Only a Super Admin can finish a user setup.' };
    }
    const target = users.find(u => u.id === userId);
    const res = await adminRetryProfile(userId);
    if (!res.success) {
      showToast('error', 'Setup still incomplete', res.error || 'The profile could not be saved.');
      return { ok: false, error: res.error };
    }
    await loadRosterRef.current();
    addAuditLog('Completed User Setup', 'Users & Roles', target?.email || userId, `${currentUser.name} completed the setup of ${target?.name || userId}`, undefined, undefined, res.auditEventId);
    showToast('success', 'Setup complete', `${target?.name || 'The user'} can now use the app.`);
    return { ok: true };
  };

  const resetUserPassword = async (userId: string, newPassword: string): Promise<UserAdminResult> => {
    if (!canManageUsers(currentUser.role)) {
      showToast('error', 'Not Allowed', 'Only a Super Admin can reset passwords.');
      return { ok: false, error: 'Only a Super Admin can reset passwords.' };
    }
    const pw = validatePassword(newPassword);
    if (!pw.isValid) {
      showToast('error', 'Weak Password', pw.message);
      return { ok: false, error: pw.message };
    }
    const target = users.find(u => u.id === userId);
    // A user added before logins existed has no login to reset: reset creates it (same company, role and branch).
    if (target && !isRealAuthId(target.id) && !rosterHasLogin(target)) {
      return createLoginForUser(userId, newPassword);
    }
    // The demo company's sample users, or the offline workspace: there is no login here that a password can be set on.
    if (!isAdminApiAvailable() || !isRealAuthId(userId)) {
      const msg = !isAdminApiAvailable()
        ? 'Password reset needs the online workspace. It cannot be done offline.'
        : 'This is a demo sample user, not a real login. Its password cannot be reset here.';
      addAuditLog('Failed Password Reset', 'Users & Roles', target?.email || userId, `Reset not possible: ${msg}`);
      showToast('error', 'Cannot Reset Password', msg);
      return { ok: false, error: msg };
    }
    const res = await adminResetPassword(userId, newPassword);
    if (!res.success) {
      addAuditLog('Failed Password Reset', 'Users & Roles', target?.email || userId, `Reset failed: ${res.error || 'unknown error'}`);
      showToast('error', 'Reset Failed', res.error || 'The password could not be reset.');
      return { ok: false, error: res.error };
    }
    addAuditLog('Reset User Password', 'Users & Roles', target?.email || userId, `Password reset by ${currentUser.name} for ${target?.name || userId}`, undefined, undefined, res.auditEventId);
    showToast('success', 'Password Reset', `New password set for ${target?.name || 'the user'}. Share it securely.`);
    return { ok: true, password: newPassword, loginCreated: true };
  };

  /** Only a Super Admin changes a user's email, and only through the admin-users Edge Function (never from My Profile). */
  const changeUserEmail = async (userId: string, newEmail: string): Promise<UserAdminResult> => {
    if (!canManageUsers(currentUser.role)) {
      addAuditLog('Blocked Email Change', 'Users & Roles', userId, `${currentUser.name} (${currentUser.role}) tried to change a user's email. Only a Super Admin can.`);
      showToast('error', 'Not Allowed', 'Only a Super Admin can change a user\'s email.');
      return { ok: false, error: 'Only a Super Admin can change a user\'s email.' };
    }
    const target = users.find(u => u.id === userId);
    if (!target) return { ok: false, error: 'User not found.' };
    const check = validateEmailChange(newEmail, users.filter(u => u.id !== userId).map(u => u.email), target.email);
    if (!check.ok) {
      showToast('error', 'Check the Email', check.error || 'Enter a valid email.');
      return { ok: false, error: check.error };
    }
    let auditEventId: string | undefined;
    if (isRealAuthId(userId)) {
      if (!isAdminApiAvailable()) {
        showToast('error', 'Cannot Change Email', 'Changing a login email needs the online workspace.');
        return { ok: false, error: 'Changing a login email needs the online workspace.' };
      }
      const res = await adminUpdateEmail(userId, check.email);
      if (!res.success) {
        showToast('error', 'Change Failed', res.error || 'The email could not be changed.');
        return { ok: false, error: res.error };
      }
      auditEventId = res.auditEventId;
    }
    setUsers(prev => prev.map(u => u.id === userId ? { ...u, email: check.email } : u));
    loadRosterRef.current().catch(() => {}); // Fix 11 B2: re-read the Users list from the database
    addAuditLog('Changed User Email', 'Users & Roles', check.email, `${currentUser.name} changed the email of ${target.name} from ${target.email} to ${check.email}`, `email: ${target.email}`, `email: ${check.email}`, auditEventId);
    showToast('success', 'Email Updated', `${target.name} now signs in with ${check.email}.`);
    return { ok: true };
  };

  const changeUserRole = async (userId: string, role: UserRole | string): Promise<UserAdminResult> => {
    if (!canManageUsers(currentUser.role)) {
      showToast('error', 'Not Allowed', 'Only a Super Admin can change roles.');
      return { ok: false, error: 'Only a Super Admin can change roles.' };
    }
    if (isCustomRoleId(role) && !customRoles.some(r => r.id === role)) {
      showToast('error', 'Role Not Found', 'That role no longer exists. Choose another role.');
      return { ok: false, error: 'That role no longer exists.' };
    }
    const guard = canChangeRole(users as any, userId, role);
    if (!guard.allowed) {
      addAuditLog('Blocked Role Change', 'Users & Roles', userId, guard.reason || 'Blocked role change.');
      showToast('error', 'Blocked', guard.reason || 'That change is not allowed.');
      return { ok: false, error: guard.reason };
    }
    const target = users.find(u => u.id === userId);
    let auditEventId: string | undefined;
    if (isAdminApiAvailable() && isRealAuthId(userId)) {
      const res = await adminUpdateRole(userId, role);
      if (!res.success) {
        showToast('error', 'Change Failed', res.error || 'The role could not be changed.');
        return { ok: false, error: res.error };
      }
      auditEventId = res.auditEventId;
    }
    setUsers(prev => prev.map(u => u.id === userId ? { ...u, role: role as UserRole } : u));
    loadRosterRef.current().catch(() => {}); // Fix 11 B2: re-read the Users list from the database
    addAuditLog('Changed User Role', 'Users & Roles', target?.email || userId, `Role changed to ${role} by ${currentUser.name}`, `role: ${target?.role}`, `role: ${role}`, auditEventId);
    showToast('success', 'Role Updated', `${target?.name || 'User'} is now ${roleDisplayName(role, customRoles)}.`);
    return { ok: true };
  };

  const changeUserBranch = async (userId: string, branch: string): Promise<UserAdminResult> => {
    if (!canManageUsers(currentUser.role)) {
      showToast('error', 'Not Allowed', 'Only a Super Admin can change branches.');
      return { ok: false, error: 'Only a Super Admin can change branches.' };
    }
    const clean = (branch || '').trim();
    if (!clean) {
      showToast('error', 'Branch Required', 'Please enter a branch.');
      return { ok: false, error: 'Branch is required.' };
    }
    const target = users.find(u => u.id === userId);
    let auditEventId: string | undefined;
    if (isAdminApiAvailable() && isRealAuthId(userId)) {
      const res = await adminUpdateBranch(userId, clean);
      if (!res.success) {
        showToast('error', 'Change Failed', res.error || 'The branch could not be changed.');
        return { ok: false, error: res.error };
      }
      auditEventId = res.auditEventId;
    }
    setUsers(prev => prev.map(u => u.id === userId ? { ...u, branch: clean } : u));
    loadRosterRef.current().catch(() => {}); // Fix 11 B2: re-read the Users list from the database
    addAuditLog('Changed User Branch', 'Users & Roles', target?.email || userId, `Branch changed to ${clean} by ${currentUser.name}`, `branch: ${target?.branch || ''}`, `branch: ${clean}`, auditEventId);
    showToast('success', 'Branch Updated', `${target?.name || 'User'} is now at ${clean}.`);
    return { ok: true };
  };

  const setUserActive = async (userId: string, active: boolean): Promise<UserAdminResult> => {
    if (!canManageUsers(currentUser.role)) {
      showToast('error', 'Not Allowed', 'Only a Super Admin can deactivate users.');
      return { ok: false, error: 'Only a Super Admin can deactivate users.' };
    }
    if (!active) {
      const guard = canDeactivateUserBy(users as any, userId, currentUser.id);
      if (!guard.allowed) {
        addAuditLog('Blocked Deactivate User', 'Users & Roles', userId, guard.reason || 'Blocked deactivate.');
        showToast('error', 'Blocked', guard.reason || 'That change is not allowed.');
        return { ok: false, error: guard.reason };
      }
    }
    const target = users.find(u => u.id === userId);
    let auditEventId: string | undefined;
    if (isAdminApiAvailable() && isRealAuthId(userId)) {
      const res = await adminSetActive(userId, active);
      if (!res.success) {
        showToast('error', 'Change Failed', res.error || 'The user status could not be changed.');
        return { ok: false, error: res.error };
      }
      auditEventId = res.auditEventId;
    }
    setUsers(prev => prev.map(u => u.id === userId ? { ...u, status: active ? 'active' : 'inactive' } : u));
    loadRosterRef.current().catch(() => {}); // Fix 11 B2: re-read the Users list from the database
    addAuditLog(active ? 'Reactivated User' : 'Deactivated User', 'Users & Roles', target?.email || userId, `${active ? 'Reactivated' : 'Deactivated'} by ${currentUser.name}. ${active ? 'The user can sign in again.' : 'The user can no longer sign in.'}`, `status: ${target?.status}`, `status: ${active ? 'active' : 'inactive'}`, auditEventId);
    showToast(active ? 'success' : 'warning', active ? 'User Reactivated' : 'User Deactivated', `${target?.name || 'User'} ${active ? 'can sign in again.' : 'can no longer sign in.'}`);
    return { ok: true };
  };

  /** D2: delete a user's login. Never yourself, never the last active Super Admin; the server checks the same rules. */
  const deleteUser = async (userId: string): Promise<UserAdminResult> => {
    if (!canManageUsers(currentUser.role)) {
      showToast('error', 'Not Allowed', 'Only a Super Admin can delete users.');
      return { ok: false, error: 'Only a Super Admin can delete users.' };
    }
    const guard = canDeleteUserBy(users as any, userId, currentUser.id);
    const target = users.find(u => u.id === userId);
    if (!guard.allowed) {
      addAuditLog('Blocked Delete User', 'Users & Roles', target?.email || userId, guard.reason || 'Blocked delete.');
      showToast('error', 'Blocked', guard.reason || 'That user cannot be deleted.');
      return { ok: false, error: guard.reason };
    }
    let auditEventId: string | undefined;
    if (isAdminApiAvailable() && isRealAuthId(userId)) {
      const res = await adminDeleteUser(userId);
      if (!res.success) {
        showToast('error', 'Delete Failed', res.error || 'The user could not be deleted.');
        return { ok: false, error: res.error };
      }
      auditEventId = res.auditEventId;
    }
    setUsers(prev => prev.filter(u => u.id !== userId));
    loadRosterRef.current().catch(() => {}); // Fix 11 B2: re-read the Users list from the database
    addAuditLog('Deleted User', 'Users & Roles', target?.email || userId, `${currentUser.name} deleted the login of ${target?.name || userId} (${roleDisplayName(target?.role, customRoles)}). Records they created keep their name.`, `user: ${target?.name || ''} <${target?.email || ''}>`, undefined, auditEventId);
    showToast('warning', 'User Deleted', `${target?.name || 'The user'} can no longer sign in. Their past records keep their name.`);
    return { ok: true };
  };

  /** D1: add a custom role (name + modules it can view and edit). */
  const addCustomRole = (name: string, view: string[], edit: string[], actions: string[] = []): UserAdminResult & { id?: string } => {
    if (!canManageUsers(currentUser.role)) {
      showToast('error', 'Not Allowed', 'Only a Super Admin can add roles.');
      return { ok: false, error: 'Only a Super Admin can add roles.' };
    }
    const check = validateRoleName(name, customRoles);
    if (!check.valid) {
      showToast('error', 'Check the Role', check.error || 'Enter a valid role name.');
      return { ok: false, error: check.error };
    }
    const perms = sanitizeRolePermissions(view, edit);
    if (perms.view.length === 0) {
      showToast('error', 'Choose Modules', 'Tick at least one module this role can view.');
      return { ok: false, error: 'Choose at least one module.' };
    }
    const role: CustomRoleDef = { id: check.id, name: check.name, view: perms.view, edit: perms.edit, actions: cleanRoleActions(actions) };
    setCustomRoles(prev => [...prev, role]);
    addAuditLog('Added Role', 'Users & Roles', role.id, `${currentUser.name} added the role "${role.name}". Can view ${perms.view.length} module(s), edit ${perms.edit.length}.`, undefined, `view: ${perms.view.join(', ')} | edit: ${perms.edit.join(', ')}`);
    showToast('success', 'Role Added', `"${role.name}" can now be given to users.`);
    return { ok: true, id: role.id };
  };

  /** B4: Super Admin adds or changes one of the company's own D&D tariffs. */
  const saveDdTariff = (tariff: CompanyDdTariff): string | null => {
    // Fix 11 G1: settings.edit (custom roles included), checked in the data layer too
    if (!can(currentUser, 'settings.edit')) {
      const why = cannotReason(currentUser, 'settings.edit');
      showToast('error', 'Not Allowed', why);
      return why;
    }
    const clean: CompanyDdTariff = {
      ...tariff,
      line: String(tariff.line || '').trim().toUpperCase(),
      port: String(tariff.port || '').trim().toUpperCase(),
      freeDays: String(tariff.freeDays ?? '').trim() === '' ? NaN : Math.round(Number(tariff.freeDays)),
      slabs: (tariff.slabs || []).map(b => ({ fromDay: Number(b.fromDay), toDay: b.toDay === null ? null : Number(b.toDay), ratePerDay: Number(b.ratePerDay) })),
    };
    const problem = validateCompanyTariff(clean);
    if (problem) {
      showToast('error', 'Check the Tariff', problem);
      return problem;
    }
    const clash = ddTariffs.find(t => t.id !== clean.id && t.line === clean.line && t.port === clean.port && t.size === clean.size && t.direction === clean.direction);
    if (clash) {
      const msg = `You already have a ${clean.direction.toLowerCase()} tariff for ${clean.line} at ${clean.port} for ${clean.size}' boxes. Edit that one instead.`;
      showToast('error', 'Tariff Already Exists', msg);
      return msg;
    }
    const existed = ddTariffs.some(t => t.id === clean.id);
    setDdTariffs(prev => existed ? prev.map(t => t.id === clean.id ? clean : t) : [...prev, clean]);
    addAuditLog(existed ? 'Updated D&D Tariff' : 'Added D&D Tariff', 'Container Control', clean.id, `${currentUser.name} ${existed ? 'changed' : 'added'} the ${clean.direction} D&D tariff for ${clean.line} at ${clean.port} (${clean.size}'): ${clean.freeDays} free days, ${clean.slabs.length} charge band(s) in ${clean.currency}.`);
    showToast('success', existed ? 'Tariff Updated' : 'Tariff Added', `${clean.line} · ${clean.port} · ${clean.size}' · ${clean.direction}`);
    return null;
  };

  /** B4: remove one of the company's own tariffs (the built-in default is used again for that line and port). */
  const removeDdTariff = (id: string) => {
    if (!can(currentUser, 'settings.edit')) {
      showToast('error', 'Not Allowed', cannotReason(currentUser, 'settings.edit'));
      return;
    }
    const target = ddTariffs.find(t => t.id === id);
    if (!target) return;
    setDdTariffs(prev => prev.filter(t => t.id !== id));
    addAuditLog('Removed D&D Tariff', 'Container Control', id, `${currentUser.name} removed the ${target.direction} D&D tariff for ${target.line} at ${target.port} (${target.size}').`);
    showToast('success', 'Tariff Removed', tariffAfterRemoveText(target, ddTariffs.filter(t => t.id !== id)));
  };

  /** D1: rename a custom role and/or change its permissions. The role id (and so who holds it) never changes. */
  const updateCustomRole = (id: string, changes: { name?: string; view?: string[]; edit?: string[]; actions?: string[] }): UserAdminResult => {
    if (!canManageUsers(currentUser.role)) {
      showToast('error', 'Not Allowed', 'Only a Super Admin can change roles.');
      return { ok: false, error: 'Only a Super Admin can change roles.' };
    }
    const existing = customRoles.find(r => r.id === id);
    const renameGuard = canRenameRole(id);
    if (!existing || !renameGuard.allowed) {
      const msg = renameGuard.reason || 'That role no longer exists.';
      showToast('error', 'Blocked', msg);
      return { ok: false, error: msg };
    }
    let name = existing.name;
    if (changes.name !== undefined && changes.name.trim() !== existing.name) {
      // A rename keeps the id (it is what users hold), so only the shown name is checked for clashes.
      const taken = customRoles.find(r => r.id !== id && r.name.trim().toLowerCase() === changes.name!.trim().toLowerCase());
      const check = validateRoleName(changes.name, customRoles.filter(r => r.id !== id));
      if (!check.valid || taken) {
        const msg = check.error || `A role called "${taken?.name}" already exists.`;
        showToast('error', 'Check the Role', msg);
        return { ok: false, error: msg };
      }
      name = check.name;
    }
    const perms = sanitizeRolePermissions(changes.view ?? existing.view, changes.edit ?? existing.edit);
    if (perms.view.length === 0) {
      showToast('error', 'Choose Modules', 'Tick at least one module this role can view.');
      return { ok: false, error: 'Choose at least one module.' };
    }
    const nextActions = changes.actions !== undefined ? cleanRoleActions(changes.actions) : (existing.actions || []);
    const next: CustomRoleDef = { id, name, view: perms.view, edit: perms.edit, actions: nextActions };
    setCustomRoles(prev => prev.map(r => r.id === id ? next : r));
    if ((existing.actions || []).join(',') !== nextActions.join(',')) {
      addAuditLog('Changed Role Actions', 'Users & Roles', id, `${currentUser.name} changed the actions "${name}" may do.`, (existing.actions || []).join(', ') || '(none)', nextActions.join(', ') || '(none)');
    }
    if (name !== existing.name) {
      addAuditLog('Renamed Role', 'Users & Roles', id, `${currentUser.name} renamed the role "${existing.name}" to "${name}".`, existing.name, name);
    }
    const permsChanged = existing.view.join(',') !== perms.view.join(',') || existing.edit.join(',') !== perms.edit.join(',');
    if (permsChanged) {
      addAuditLog('Changed Role Permissions', 'Users & Roles', id, `${currentUser.name} changed what "${name}" can view and edit.`, `view: ${existing.view.join(', ')} | edit: ${existing.edit.join(', ')}`, `view: ${perms.view.join(', ')} | edit: ${perms.edit.join(', ')}`);
    }
    showToast('success', 'Role Saved', `"${name}" was updated.`);
    return { ok: true };
  };

  /** D1: delete a custom role. Users who hold it are moved to `moveUsersTo` first (the admin picks it from a list). */
  const deleteCustomRole = async (id: string, moveUsersTo?: string): Promise<UserAdminResult> => {
    if (!canManageUsers(currentUser.role)) {
      showToast('error', 'Not Allowed', 'Only a Super Admin can delete roles.');
      return { ok: false, error: 'Only a Super Admin can delete roles.' };
    }
    const plan = planRoleDelete(users as any, id, customRoles, moveUsersTo);
    const existing = customRoles.find(r => r.id === id);
    if (!plan.allowed) {
      showToast('error', plan.needsMove ? 'Move the Users First' : 'Blocked', plan.reason || 'That role cannot be deleted.');
      return { ok: false, error: plan.reason };
    }
    const movedNames: string[] = [];
    for (const holder of plan.holders) {
      const res = await changeUserRole(holder.id, moveUsersTo!);
      if (!res.ok) return { ok: false, error: res.error || 'A user could not be moved to the other role.' };
      movedNames.push(users.find(u => u.id === holder.id)?.name || holder.id);
    }
    setCustomRoles(prev => prev.filter(r => r.id !== id));
    addAuditLog('Deleted Role', 'Users & Roles', id, `${currentUser.name} deleted the role "${existing?.name || id}".${movedNames.length ? ` ${movedNames.join(', ')} moved to ${roleDisplayName(moveUsersTo, customRoles)}.` : ''}`, `role: ${existing?.name || id}`, undefined);
    showToast('warning', 'Role Deleted', `"${existing?.name || id}" was deleted.`);
    return { ok: true };
  };

  const requestNewUser = (form: UserAdminForm): UserAdminResult => {
    if (!canRequestNewUser(currentUser.role)) {
      showToast('error', 'Not Allowed', 'Super Admins add users directly; external customers cannot request users.');
      return { ok: false, error: 'You cannot request new users.' };
    }
    const check = validateNewUserForm(form as NewUserForm, { requirePassword: false });
    if (!check.valid) {
      showToast('error', 'Check the form', check.errors[0]);
      return { ok: false, error: check.errors[0] };
    }
    if (users.some(u => u.email.toLowerCase() === form.email.trim().toLowerCase())) {
      showToast('error', 'Already a User', `${form.email} is already a user in this company.`);
      return { ok: false, error: 'That email is already a user in this company.' };
    }
    const approval = buildUserRequestApproval(form as NewUserForm, `${currentUser.name} (${currentUser.role})`);
    createApprovalRequest(approval as any);
    addAuditLog('Requested New User', 'Users & Roles', approval.entityId, `${currentUser.name} requested a ${form.role} login for ${form.name}. Sent to the Approvals screen.`);
    return { ok: true };
  };

  const approveUserRequest = async (requestId: string, password: string): Promise<UserAdminResult> => {
    if (!canManageUsers(currentUser.role)) {
      showToast('error', 'Not Allowed', 'Only a Super Admin can approve user requests.');
      return { ok: false, error: 'Only a Super Admin can approve user requests.' };
    }
    const req = approvalRequests.find(r => r.id === requestId);
    if (!req || req.entityType !== 'USER_REQUEST' || !req.requestedUser) {
      showToast('error', 'Not a User Request', 'This approval is not a new-user request.');
      return { ok: false, error: 'Not a user request.' };
    }
    if (req.status !== 'Pending') {
      showToast('info', 'Already Decided', `This request was already ${req.status.toLowerCase()}.`);
      return { ok: false, error: 'Already decided.' };
    }
    const pw = validatePassword(password);
    if (!pw.isValid) {
      showToast('error', 'Weak Password', pw.message);
      return { ok: false, error: pw.message };
    }
    const result = await createUserWithLogin(userRequestToForm(req.requestedUser, password) as UserAdminForm);
    if (!result.ok) {
      return result; // createUserWithLogin already surfaced the reason; leave the request pending to retry
    }
    decideApprovalRequest(requestId, 'Approved', `Approved by ${currentUser.name}; login created for ${req.requestedUser.email}.`);
    return result;
  };

  const rejectUserRequest = (requestId: string, reason: string) => {
    if (!canManageUsers(currentUser.role)) {
      showToast('error', 'Not Allowed', 'Only a Super Admin can reject user requests.');
      return;
    }
    const req = approvalRequests.find(r => r.id === requestId);
    if (!req || req.entityType !== 'USER_REQUEST') {
      showToast('error', 'Not a User Request', 'This approval is not a new-user request.');
      return;
    }
    decideApprovalRequest(requestId, 'Rejected', reason.trim() || 'Rejected by Super Admin.');
  };

  /**
   * Fix 11 D8: a roll moves the job to another sailing: the sailing picked (or the vessel + voyage typed) sets sailingId,
   * the old ATD and cut-offs are cleared and read again from the new sailing, Draft HBLs follow (updateShipment), issued
   * HBLs show "Amendment needed", and the customer message is logged as a Draft (nothing is sent from here).
   */
  const rollShipment = (shipmentId: string, reason: string, target: { sailingId?: string; vesselName?: string; voyageNumber?: string; etd?: string; eta?: string }): boolean => {
    const shp = shipments.find(s => s.id === shipmentId);
    if (!shp) return false;
    if (!reason.trim()) { showToast('error', 'Reason needed', 'Type why the cargo was rolled.'); return false; }
    const sailing = target.sailingId ? sailings.find(x => x.id === target.sailingId) : undefined;
    const vesselName = (sailing?.vesselName || target.vesselName || '').trim();
    const voyageNumber = (sailing?.voyageNo || target.voyageNumber || '').trim();
    if (!vesselName || !voyageNumber) { showToast('error', 'New sailing needed', 'Pick the new sailing, or type the new vessel and voyage.'); return false; }
    const count = (shp.rolledCount || 0) + 1;
    const etd = sailing?.etd || target.etd || '';
    const eta = sailing?.eta || target.eta || '';
    const event: TimelineEvent = {
      id: 'roll-' + newRecordId(),
      title: `Cargo Rolled (Attempt #${count})`,
      description: `Reason: ${reason}. Rolled from ${[shp.vesselName, shp.voyageNumber].filter(Boolean).join(' ')} to ${vesselName} ${voyageNumber}.${etd ? ` New ETD: ${formatDateStandard(etd)}` : ''}`,
      timestamp: formatSystemTimestamp(),
      location: shp.polName,
      category: 'vessel',
      source: 'MANUAL',
      user: currentUser.name,
    };
    const ok = updateShipment(shipmentId, {
      sailingId: sailing?.id || '',
      vesselName,
      voyageNumber,
      etd,
      eta,
      atd: '',
      cyCutoff: sailing?.cyCutoff || '',
      siCutoff: '',
      vgmCutoff: sailing?.vgmCutoff || '',
      docCutoff: sailing?.docCutoff || '',
      rolledCount: count,
      events: [event, ...(shp.events || [])],
    } as Partial<Shipment>);
    if (ok === false) return false;
    // I3: an app-made message is a Draft until a person sends it and marks it sent
    sendMessage({
      shipmentId,
      partyName: shp.shipperName,
      recipient: shp.shipperName,
      channel: 'WhatsApp',
      direction: 'Outbound',
      status: 'Draft',
      subject: `Cargo Rolled Notification - ${shipmentId}`,
      body: `Booking update: your cargo under ${shipmentId} has been rolled to ${vesselName} ${voyageNumber}${etd ? ` (ETD ${formatDateStandard(etd)}` : ''}${eta ? `${etd ? ', ' : ' ('}ETA ${formatDateStandard(eta)})` : etd ? ')' : ''}. Reason: ${reason}.`,
    });
    addAuditLog('Cargo Rolled', 'Shipments', shipmentId, `Rolled to ${vesselName} ${voyageNumber}. Reason: ${reason}`);
    showToast('warning', 'Cargo rolled', `${shipmentId} moved to ${vesselName} ${voyageNumber}. A message to the shipper is saved as a Draft.`);
    return true;
  };

  // ══════════════════════════════════════════════════════════════════════════
  // PHASE 2 STATE: SOLAS VGM, PAYABLES (VENDOR BILLS), EDITABLE NUMBERING
  // ══════════════════════════════════════════════════════════════════════════
  const [vgmDeclarations, setVgmDeclarations] = useState<VgmDeclaration[]>(() => {
    try {
      const local = localStorage.getItem('maps_vgm_declarations');
      if (local) return JSON.parse(local);
    } catch {}
    return seed(MOCK_VGM_DECLARATIONS);
  });

  useEffect(() => {
    safeWriteJson('maps_vgm_declarations', vgmDeclarations);
  }, [vgmDeclarations]);

  /**
   * Fix 11 D3 / B6: one open VGM per job + box (a second one REPLACES the first when the person says so; the old one is
   * kept, marked replacedById, and no longer counts); the number comes from the server after every check; UUID id.
   */
  /** Fix 11 D3: the VGM weight on the job's box of that number (only that job, only that box). */
  const writeVgmWeightOnJob = (vgm: VgmDeclaration) => {
    const box = String(vgm.containerNumber || '').replace(/\s+/g, '').toUpperCase();
    setShipments(prev => prev.map(j => {
      if (j.id !== vgm.shipmentId) return j;
      let changed = false;
      const containers = (j.containers || []).map(c => {
        if (String(c.containerNumber || '').replace(/\s+/g, '').toUpperCase() !== box) return c;
        if (Number((c as any).vgmWeight) === Number(vgm.vgmWeightKg)) return c;
        changed = true;
        return { ...c, vgmWeight: Number(vgm.vgmWeightKg) } as typeof c;
      });
      return changed ? { ...j, containers } : j;
    }));
  };

  const addVgmDeclaration = async (vgm: VgmDeclaration, opts?: { replaceExisting?: boolean }): Promise<VgmDeclaration | null> => {
    if (!requirePermission('vgm.edit', vgm.containerNumber)) return null; // Fix 11 D3 / G1
    if (isBlankContainer(vgm.containerNumber)) {
      showToast('error', 'Container Number Needed', containerNeededMessage('VGM'));
      return null;
    }
    const iso = validateContainerNo(vgm.containerNumber);
    if (!iso.valid) {
      showToast('error', 'Invalid VGM Container ISO 6346', `${vgm.containerNumber}: ${iso.message}`);
      return null;
    }
    if (vgm.equipmentType) {
      const cap = validateContainerLoadCapacity(vgm.equipmentType, 1, Number(vgm.cargoWeightKg) || 0);
      if (!cap.valid && cap.error) {
        showToast('error', 'VGM Max Payload Exceeded', cap.error);
        return null;
      }
    }
    const allVgms = liveStateRef.current.vgmDeclarations as VgmDeclaration[] || vgmDeclarations;
    const open = openVgmFor(vgm.shipmentId, vgm.containerNumber, allVgms as any[]);
    if (open && !opts?.replaceExisting) {
      showToast('error', 'VGM already recorded', `${vgmNumberOf(open as any)} is already open for ${vgm.containerNumber} on this job. Replace it (the old one is kept and no longer counts) or edit it.`);
      return null;
    }
    const job = (liveStateRef.current.shipments as Shipment[] || []).find(j => j.id === vgm.shipmentId);
    if (job && !boxIsOnJob(job, vgm.containerNumber)) {
      showToast('warning', 'Box not on the job', `${vgm.containerNumber} is not one of the boxes of ${job.id}. Check the number, or add the box to the job.`);
    }
    // H3 / Fix 11 B6: a new VGM gets the company's own series number from the server (PREFIX/VGM/26-27/0001)
    let vgmRecord: VgmDeclaration = { ...vgm, id: !vgm.id || /^VGM-\d{4}-\d+$/.test(vgm.id) ? newRecordId('vgm') : vgm.id };
    if (!(vgm.vgmNumber || '').trim()) {
      const n = await requestDocNumber('VGM', getSystemDateISO());
      if (!n.ok) { showToast('error', 'VGM not saved', n.offline ? "Couldn't get a VGM number from the server. Nothing was saved; try again when you're online." : n.error); return null; }
      vgmRecord = { ...vgmRecord, vgmNumber: n.number };
    }
    const replacedAt = new Date().toISOString();
    setVgmDeclarations(prev => [vgmRecord, ...prev.map(v => (open && v.id === open.id ? { ...v, replacedById: vgmRecord.id, replacedAt } : v))]);
    if (open) addAuditLog('Replaced VGM', 'SOLAS VGM', vgmNumberOf(open as any), `${vgmNumberOf(open as any)} replaced by ${vgmRecord.vgmNumber} for ${vgm.containerNumber}`);
    if (vgmRecord.shipmentId && Number(vgmRecord.vgmWeightKg) > 0 && ['Verified', 'Submitted to Line', 'Acknowledged'].includes(vgmRecord.status)) writeVgmWeightOnJob(vgmRecord);
    addAuditLog('Submitted VGM', 'SOLAS VGM', vgm.containerNumber, `${vgm.method}: ${vgm.vgmWeightKg.toLocaleString('en-IN')} KG (Tare: ${vgm.tareWeightKg} KG)${vgm.shipmentId ? `, job ${vgm.shipmentId}` : ''}`);
    showToast('success', `VGM Logged (${vgm.containerNumber})`, `Verified Gross Mass ${vgm.vgmWeightKg.toLocaleString('en-IN')} KG (${vgm.method === 'METHOD_1' ? 'Method 1' : 'Method 2'}).`);
    return vgmRecord;
  };

  const updateVgmDeclaration = (id: string, updates: Partial<VgmDeclaration>) => {
    if (!requirePermission('vgm.edit', id)) return; // Fix 11 D3 / G1
    if (blockBadContainers(updates, 'VGM')) return;
    const before = vgmDeclarations.find(v => v.id === id);
    const vgmDiff = formatAuditDiff(before as any, updates as any);
    setVgmDeclarations(prev => prev.map(v => v.id === id ? { ...v, ...updates } : v));
    // Fix 11 D3: once a VGM is verified (or later), its weight is written on the job's own box (prints and checks read it)
    const merged = before ? { ...before, ...updates } as VgmDeclaration : null;
    if (merged && merged.shipmentId && Number(merged.vgmWeightKg) > 0 && ['Verified', 'Submitted to Line', 'Acknowledged'].includes(merged.status)) {
      writeVgmWeightOnJob(merged);
    }
    addAuditLog('Updated VGM', 'SOLAS VGM', id, `Updated VGM status/details: ${Object.keys(updates).join(', ')}`, vgmDiff.oldValue, vgmDiff.newValue);
  };


  const [vendorBills, setVendorBills] = useState<VendorBill[]>(() => {
    try {
      const local = localStorage.getItem('maps_vendor_bills');
      if (local) return JSON.parse(local);
    } catch {}
    return seed(MOCK_VENDOR_BILLS);
  });

  useEffect(() => {
    safeWriteJson('maps_vendor_bills', vendorBills);
  }, [vendorBills]);

  // Fix 11 C8: the job's revenue / margin are no longer copied onto the job when a bill changes (they are derived).

  // Fix 11 F5: the same vendor + bill number is booked once; the booking user is recorded (approver must be someone else)
  const addVendorBill = (bill: VendorBill): boolean => {
    const dup = findDuplicateVendorBill(vendorBills as any[], bill as any);
    if (dup) {
      showToast('error', 'Bill already booked', `${bill.vendorName} bill ${bill.billNumber} is already booked${dup.shipmentId ? ` on ${dup.shipmentId}` : ''}. The same bill is not booked twice.`);
      return false;
    }
    bill = { ...bill, id: bill.id || newRecordId('vb'), createdBy: bill.createdBy || currentUser.name, createdById: bill.createdById || String((currentUser as any).id || currentUser.email || currentUser.name || '') };
    setVendorBills(prev => {
      const updated = [bill, ...prev];
      return updated;
    });
    addAuditLog('Booked Vendor Bill', 'Payables', bill.billNumber, `Booked ${bill.costCategory} bill from ${bill.vendorName}: ₹${bill.totalAmountINR.toLocaleString('en-IN')} against ${bill.shipmentId}`);
    showToast('success', `Payable Booked (${bill.billNumber})`, `${bill.costCategory} ₹${bill.totalAmountINR.toLocaleString('en-IN')} linked to ${bill.shipmentId}. Margin recalculated.`);
    return true;
  };

  const updateVendorBill = (id: string, updates: Partial<VendorBill>): boolean => {
    // Fix 11 F5: status changes go through their own actions (approve / dispute / cancel / pay), with their checks
    if ('status' in updates || 'paidAmountINR' in updates || 'payments' in updates) {
      showToast('error', 'Not saved', 'Approve, dispute, cancel or pay a bill with its own button.');
      return false;
    }
    if (!can(currentUser, 'vendorBill.pay') && !can(currentUser, 'vendorBill.approve')) { requirePermission('vendorBill.approve', id); return false; }
    setVendorBills(prev => {
      const updated = prev.map(b => b.id === id ? { ...b, ...updates } : b);
      const target = updated.find(b => b.id === id);
      if (target) {
        addAuditLog(
          'Updated Vendor Bill',
          'Payables',
          target.billNumber,
          `Status: ${target.status} · Fields updated: ${Object.keys(updates).join(', ')}`
        );
      }
      return updated;
    });
    return true;
  };

  // Fix 11 F5: each payment is one entry in bill.payments (amount up to the balance, its own date, mode, UTR, bank);
  // paid / balance / status come from vendorBillMoney (lib/vendorBills.ts); Tally posts each payment on its own date
  const recordVendorPayment = (id: string, amountINR: number, ref: string, meta?: { dateIso?: string; mode?: string; bankAccountId?: string; note?: string }): boolean => {
    if (!requirePermission('vendorBill.pay', id)) return false;
    const target = (liveStateRef.current.vendorBills as VendorBill[] || vendorBills).find(b => b.id === id);
    if (!target) { showToast('error', 'Deleted by a colleague', DELETED_BY_COLLEAGUE_MESSAGE); return false; }
    const date = meta?.dateIso || getSystemDateISO();
    const mode = meta?.mode || 'NEFT';
    const problems = vendorPaymentProblems({ bill: target, amount: amountINR, date, mode, utr: ref, todayIso: getSystemDateISO() });
    if (problems.length > 0) { showToast('error', 'Payment not recorded', problems.join(' ')); return false; }
    const bankAcc = (firmDetails?.bankAccounts || []).find(b => b.id === meta?.bankAccountId);
    const payment: VendorPayment = {
      id: newRecordId('vpay'), date, amount: Math.round(amountINR * 100) / 100, mode, utr: ref.trim(),
      bankAccountId: bankAcc?.id, bankLabel: bankAcc ? bankLabelOf(bankAcc) : undefined, note: meta?.note?.trim() || undefined,
      recordedBy: currentUser.name, recordedAt: new Date().toISOString(),
    };
    setVendorBills(prev => prev.map(b => (b.id === id ? withVendorPayments(b, [...vendorPaymentsOf(b), payment]) : b)));
    const after = vendorBillMoney(withVendorPayments(target, [...vendorPaymentsOf(target), payment]));
    addAuditLog('Vendor Payment Released', 'Payables', target.billNumber, `Paid ₹${payment.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })} on ${formatDateStandard(new Date(`${date}T00:00:00`))} by ${mode} (UTR ${payment.utr}). Balance ₹${after.balance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}.`);
    showToast('success', 'Vendor Payment Released', `₹${payment.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })} paid (Ref: ${payment.utr}). Balance ₹${after.balance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}.`);
    return true;
  };

  /** Fix 11 F5: a reversed vendor payment stays in the list, marked, and no longer counts (nothing is deleted). */
  const reverseVendorPayment = (id: string, paymentId: string, reason: string): boolean => {
    if (!requirePermission('vendorBill.pay', id)) return false;
    const target = vendorBills.find(b => b.id === id);
    if (!target) return false;
    if (!reason.trim()) { showToast('error', 'Reason needed', 'Type why this payment is reversed (it is kept in the audit log).'); return false; }
    const list = vendorPaymentsOf(target);
    const p = list.find(x => x.id === paymentId);
    if (!p || p.reversed) { showToast('error', 'Not reversed', 'That payment is not on this bill or was already reversed.'); return false; }
    const reversed = { at: new Date().toISOString(), by: currentUser.name, reason: reason.trim() };
    const nextList = list.map(x => (x.id === paymentId ? { ...x, reversed } : x));
    setVendorBills(prev => prev.map(b => (b.id === id ? withVendorPayments(b, nextList) : b)));
    addAuditLog('Reversed Vendor Payment', 'Payables', target.billNumber, `Payment of ₹${Number(p.amount).toLocaleString('en-IN')} (UTR ${p.utr || '—'}) reversed. Reason: ${reason.trim()}`);
    showToast('warning', 'Payment reversed', `The payment no longer counts. Balance ₹${vendorBillMoney(withVendorPayments(target, nextList)).balance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}.`);
    return true;
  };

  /** Fix 11 F5: vendorBill.approve; the person who booked the bill cannot approve it unless they are the only approver. */
  const vendorApproverCount = () => (users || []).filter(u => (u as any).isActive !== false && (u as any).status !== 'inactive' && can(u as any, 'vendorBill.approve')).length;
  const approveVendorBill = (id: string): boolean => {
    const target = vendorBills.find(b => b.id === id);
    if (!target) { showToast('error', 'Deleted by a colleague', DELETED_BY_COLLEAGUE_MESSAGE); return false; }
    const problem = vendorApproveProblem(target, currentUser, vendorApproverCount());
    if (problem) { showToast('error', 'Not approved', problem); return false; }
    const self = vendorSelfApproval(target, currentUser);
    setVendorBills(prev => prev.map(b => (b.id === id ? { ...b, status: 'Approved', approvedBy: currentUser.name, approvedAt: new Date().toISOString(), disputeReason: undefined } : b)));
    addAuditLog('Approved Vendor Bill', 'Payables', target.billNumber, `${target.vendorName} ₹${Number(target.netPayableINR || 0).toLocaleString('en-IN')} approved by ${currentUser.name}${self ? ' (the person who booked it; the company has only one approver)' : ''}.`);
    showToast('success', 'Bill approved', `${target.billNumber} now counts as a cost on ${target.shipmentId}.`);
    return true;
  };
  const disputeVendorBill = (id: string, reason: string): boolean => {
    const target = vendorBills.find(b => b.id === id);
    if (!target) return false;
    if (!requirePermission('vendorBill.approve', target.billNumber)) return false;
    if (!reason.trim()) { showToast('error', 'Reason needed', 'Type what is wrong with this bill.'); return false; }
    if (vendorBillMoney(target).paid > 0) { showToast('error', 'Not disputed', 'This bill has payments. Reverse them first.'); return false; }
    setVendorBills(prev => prev.map(b => (b.id === id ? { ...b, status: 'Disputed', disputeReason: reason.trim() } : b)));
    addAuditLog('Disputed Vendor Bill', 'Payables', target.billNumber, `Disputed by ${currentUser.name}: ${reason.trim()}`);
    showToast('warning', 'Bill disputed', `${target.billNumber} is not counted as a cost until it is approved.`);
    return true;
  };
  const cancelVendorBill = (id: string, reason: string): boolean => {
    const target = vendorBills.find(b => b.id === id);
    if (!target) return false;
    if (!requirePermission('vendorBill.approve', target.billNumber)) return false;
    if (!reason.trim()) { showToast('error', 'Reason needed', 'Type why this bill is cancelled.'); return false; }
    if (vendorBillMoney(target).paid > 0) { showToast('error', 'Not cancelled', 'This bill has payments. Reverse them first.'); return false; }
    setVendorBills(prev => prev.map(b => (b.id === id ? { ...b, status: 'Cancelled', cancelReason: reason.trim() } : b)));
    addAuditLog('Cancelled Vendor Bill', 'Payables', target.billNumber, `Cancelled by ${currentUser.name}: ${reason.trim()}`);
    showToast('warning', 'Bill cancelled', `${target.billNumber} no longer counts as a cost.`);
    return true;
  };

  const deleteVendorBill = (id: string): boolean => {
    if (!requirePermission('vendorBill.delete', id)) return false;
    const target = vendorBills.find(b => b.id === id);
    if (!target) return false;
    // Fix 11 F5: an approved or paid bill is a cost on the job: it is cancelled with a reason, never deleted
    const problem = vendorDeleteProblem(target);
    if (problem) { showToast('error', 'Not deleted', problem); return false; }
    addAuditLog('Deleted Vendor Bill', 'Payables', target.billNumber, 'Deleted vendor bill', snapshotForAudit(target), 'deleted');
    setVendorBills(prev => prev.filter(b => b.id !== id));
    showToast('warning', 'Vendor Bill Removed', `Deleted payable ${target.billNumber} and recalculated shipment margin.`);
    return true;
  };

  const readPrefixUserSet = (): boolean => {
    try { return localStorage.getItem('maps_numbering_prefix_set') === '1'; } catch { return false; }
  };
  const [numberingConfig, setNumberingConfig] = useState<DocumentNumberingConfig>(() => {
    // A new company never starts on the MAPS / LANDO demo defaults. Its prefix comes from its own name/code,
    // or stays blank (the app asks for it the first time a number is needed). Existing companies keep what they saved.
    if (NEW_TENANT) {
      const nameDerived = derivePrefixFromName(firmDetails.tradeName || firmDetails.legalName);
      let saved: Partial<DocumentNumberingConfig> = {};
      try {
        const local = localStorage.getItem('maps_numbering_config');
        if (local) saved = JSON.parse(local) || {};
      } catch {}
      const base = {
        ...DEFAULT_NUMBERING_CONFIG,
        hblNextSeq: 1, invoiceNextSeq: 1, cnNextSeq: 1, quoteNextSeq: 1, doNextSeq: 1,
        ...saved,
      };
      // R6: the company prefix is the one saved in Settings; it is never made from the company name
      return normalizeNumberingForNewCompany(base, pickSavedCompanyPrefix(base, nameDerived), readPrefixUserSet(), nameDerived);
    }
    try {
      const local = localStorage.getItem('maps_numbering_config');
      if (local) return { ...DEFAULT_NUMBERING_CONFIG, ...JSON.parse(local) };
    } catch {}
    return DEFAULT_NUMBERING_CONFIG;
  });

  // New company: when the company name becomes known, fill any prefix that is still empty (or still the old MAPS/LANDO default)
  // from the company's own name. A prefix the user typed in Settings is never replaced.
  useEffect(() => {
    if (!NEW_TENANT) return;
    const nameDerived = derivePrefixFromName(firmDetails.tradeName || firmDetails.legalName);
    setNumberingConfig(prev => {
      const next = normalizeNumberingForNewCompany(prev, pickSavedCompanyPrefix(prev, nameDerived), readPrefixUserSet(), nameDerived);
      return JSON.stringify(next) === JSON.stringify(prev) ? prev : next;
    });
  }, [firmDetails.tradeName, firmDetails.legalName]);

  useEffect(() => {
    safeWriteJson('maps_numbering_config', numberingConfig);
  }, [numberingConfig]);

  const updateNumberingConfig = (updates: Partial<DocumentNumberingConfig>) => {
    if (!requirePermission('settings.edit', 'Numbering')) return; // Fix 11 G1
    const diff = formatAuditDiff(numberingConfig as any, updates as any);
    if ('hblPrefix' in updates || 'invoicePrefix' in updates || 'quotePrefix' in updates || 'doPrefix' in updates) {
      try { safeWriteText('maps_numbering_prefix_set', String('1')); } catch {}
    }
    setNumberingConfig(prev => ({ ...prev, ...updates }));
    addAuditLog('Updated Numbering Series', 'Settings', 'DOC-NUM', `Updated series config: ${diff.keys.join(', ')}`, diff.oldValue, diff.newValue);
    showToast('success', 'Numbering Series Updated', 'Next generated documents will use your new custom series.');
  };

  // Prefix the user has just typed when asked (state updates are not visible until the next render)
  const typedPrefixRef = useRef<string>('');

  const ensureNumberingPrefix = async (): Promise<boolean> => {
    if (!NEW_TENANT) return true;
    if (!numberingPrefixMissing(effectiveNumberingConfig())) return true;
    // R6: no suggestion made from the company name; the person types the prefix they want
    // A4: 2 to 4 letters; MAP and MAPS belong to the original MAPS company only
    const typedRaw = await askText({
      title: 'Your document numbers',
      message: 'Job, quote, HBL, invoice, delivery order and VGM numbers start with a short code for your company, for example MT-260001. You choose it once; Settings > Document Numbering Series shows it later.',
      confirmLabel: 'Use this code',
      input: { label: '2 to 4 letters', placeholder: 'MT', maxLength: 4, check: v => { const c = validateCompanyPrefix(v, !NEW_TENANT); return c.ok ? '' : (c.message || 'Type 2 to 4 letters.'); } },
    });
    const prefixCheck = validateCompanyPrefix(typedRaw, !NEW_TENANT);
    const typed = typedRaw && prefixCheck.ok ? cleanTypedPrefix(prefixCheck.prefix) : '';
    if (!typed) {
      showToast('error', 'Numbering Prefix Needed', 'Enter a short company prefix (2 to 4 letters, for example MT) to create numbered documents. You can also set it in Settings > Document Numbering Series.');
      return false;
    }
    typedPrefixRef.current = typed;
    try { safeWriteText('maps_numbering_prefix_set', String('1')); } catch {}
    setNumberingConfig(prev => ({
      ...prev,
      hblPrefix: (prev.hblPrefix || '').trim() ? prev.hblPrefix : typed,
      invoicePrefix: (prev.invoicePrefix || '').trim() ? prev.invoicePrefix : typed,
      quotePrefix: (prev.quotePrefix || '').trim() ? prev.quotePrefix : typed,
      doPrefix: (prev.doPrefix || '').trim() ? prev.doPrefix : `${typed}DO`,
      docPrefix: (prev.docPrefix || '').trim() ? prev.docPrefix : typed,
    }));
    addAuditLog('Set Numbering Prefix', 'Settings', 'DOC-NUM', `Company numbering prefix set to ${typed} by ${currentUser.name}`);
    return true;
  };

  // The saved numbering config, with any prefix the user has just typed filled in (new companies only)
  const effectiveNumberingConfig = (): DocumentNumberingConfig => {
    const typed = NEW_TENANT ? typedPrefixRef.current : '';
    if (!typed) return numberingConfig;
    const fill = (v: string, fallback: string) => ((v || '').trim() ? v : fallback);
    return {
      ...numberingConfig,
      hblPrefix: fill(numberingConfig.hblPrefix, typed),
      invoicePrefix: fill(numberingConfig.invoicePrefix, typed),
      quotePrefix: fill(numberingConfig.quotePrefix, typed),
      doPrefix: fill(numberingConfig.doPrefix, `${typed}DO`),
      docPrefix: fill(numberingConfig.docPrefix || '', typed),
    };
  };

  // The company's own short prefix (2 to 4 letters) as the numbering will use it right now; '' when not set yet
  const getCompanyPrefix = (): string => {
    const cfg = effectiveNumberingConfig();
    return pickSavedCompanyPrefix({ ...cfg, docPrefix: cfg.docPrefix || '' }, '', !NEW_TENANT);
  };

  /**
   * Fix 11 B6: every document number comes from the company's server counter (allocate_doc_number). The numbers
   * already used in this workspace (live AND deleted records: a number is never handed out twice) seed the counter, so
   * the first server number continues after them. Nothing is numbered in the browser.
   */
  const usedNumbersOf = (docType: DocType): string[] => {
    const st = liveStateRef.current;
    const dead = deletedRecordsRef.current;
    const all = (key: string): any[] => [...(Array.isArray(st[key]) ? st[key] : []), ...(dead[key] || [])];
    const nums = (() => {
      switch (docType) {
        case 'INVOICE': case 'CREDIT_NOTE': case 'DEBIT_NOTE': case 'PROFORMA':
          return all('invoices').map(i => i?.invoiceNumber);
        case 'RECEIPT': return [...all('invoices'), ...all('openingBalances')].flatMap(inv => ((inv as any)?.payments || []).map((p: any) => p?.receiptNo));
        case 'QUOTE': return [...all('salesQuotations').map(q => q?.quoteNumber), ...all('oldQuotes').map(q => q?.quoteNumber || q?.id)];
        case 'JOB': return all('shipments').map(j => j?.jobNumber || j?.id);
        case 'HBL': return all('hbls').map(h => h?.hblNumber);
        case 'DO': return all('deliveryOrders').map(d => d?.doNumber);
        case 'SI': return all('shippingInstructions').map(x => x?.siNumber);
        case 'LR': return all('truckingTrips').map(t => t?.lrNumber);
        case 'TRIP': return all('truckingTrips').map(t => t?.tripNumber);
        case 'VGM': return all('vgmDeclarations').map(v => v?.vgmNumber);
        case 'DGD': return all('dgShipments').map(d => d?.declarationNumber);
        case 'EGM': return all('egmFilings').map(f => f?.egmNumber || f?.egmNo);
        case 'IGM': return all('igmRecords').map(r => r?.igmNumber);
        // Fix 16
        case 'RR': return all('srrs').map(r => r?.srrNumber);
        case 'CRO': return all('cros').map(c => c?.croNumber);
        case 'EL': return all('emptyLetters').map(l => l?.number);
        default: return [];
      }
    })();
    return nums.map(n => String(n || '').trim()).filter(Boolean);
  };

  const numberRpc: AllocateRpc = async args => {
    // The demo sandbox (no account, nothing leaves this browser and nothing is shared) continues after the highest
    // number it holds. Every real company asks its server counter.
    if (typeof window !== 'undefined' && localStorage.getItem('maps_demo_mode') === 'true') return Math.max(0, Number(args.p_seed_max) || 0) + 1;
    return callAllocateDocNumber(args);
  };

  /** The next number of a series from the server, or { ok:false } (offline: the caller saves a Draft with no number). */
  const requestDocNumber = async (
    docType: DocType,
    docDate?: string | null,
    opts?: { polCode?: string; fpodCode?: string; alsoUsed?: string[] },
  ): Promise<AllocateResult> => {
    if (NEW_TENANT && !(await ensureNumberingPrefix())) return { ok: false, error: NUMBER_PREFIX_MISSING_MESSAGE, offline: false };
    return allocateNumber(docType, docDate || getSystemDateISO(), {
      cfg: effectiveNumberingConfig() as any,
      legacy: !NEW_TENANT,
      used: [...usedNumbersOf(docType), ...(opts?.alsoUsed || [])],
      polCode: opts?.polCode,
      fpodCode: opts?.fpodCode,
      tenantKey: OWNER_AT_MOUNT,
      rpc: numberRpc,
      today: getSystemDate(),
    });
  };

  /** A hint only ("next number, if nobody else issues first"); the saved number always comes from requestDocNumber. */
  const previewDocNumber = (docType: DocType, docDate?: string | null, opts?: { polCode?: string; fpodCode?: string }): string => {
    const plan = planSeries(docType, docDate || getSystemDateISO(), {
      cfg: effectiveNumberingConfig() as any, legacy: !NEW_TENANT, used: usedNumbersOf(docType), polCode: opts?.polCode, fpodCode: opts?.fpodCode,
    }, getSystemDate());
    return plan.ok ? plan.format(plan.seedMax + 1) : '';
  };

  /** The number series of an invoice-type document. */
  const invoiceDocType = (inv: { invoiceType?: string }): DocType =>
    inv.invoiceType === 'Credit Note' ? 'CREDIT_NOTE'
      : inv.invoiceType === 'Debit Note' ? 'DEBIT_NOTE'
        : inv.invoiceType === 'Proforma' ? 'PROFORMA'
          : 'INVOICE';

  // ══════════════════════════════════════════════════════════════════════════
  // PHASE 3 STATE: SAILING HUB, TDR, IMPORT ARRIVAL NOTICE, CARGO MANIFEST
  // ══════════════════════════════════════════════════════════════════════════
  const [sailings, setSailings] = useState<Sailing[]>(() => {
    try {
      const local = localStorage.getItem('maps_sailings');
      if (local) {
        const parsed: Sailing[] = JSON.parse(local);
        return parsed.map(s => {
          const mockMatch = MOCK_SAILINGS.find(m => m.id === s.id);
          if (mockMatch && mockMatch.status === 'SAILED' && s.status !== 'SAILED' && s.status !== 'CLOSED') {
            return { ...s, status: 'SAILED', atd: s.atd || mockMatch.atd || s.etd };
          }
          return s;
        });
      }
    } catch {}
    return seed(MOCK_SAILINGS);
  });

  const [selectedSailingId, setSelectedSailingId] = useState<string>(seed(MOCK_SAILINGS)[0]?.id || '');

  useEffect(() => {
    safeWriteJson('maps_sailings', sailings);
    if (!sailings || sailings.length === 0) return;

    setShipments(prev => {
      let changed = false;
      const next = prev.map(shp => {
        const syncedBase = syncShipmentWithSailing(shp, sailings);
        const behind = isJobStatusBehindVoyage(syncedBase, sailings);
        // Fix 11 C3 / D4: the voyage sailed, so the job moves to Sailed through the one rule: an export without LEO, an
        // accepted VGM per box or its box numbers is NOT moved; it is flagged "Sailed without LEO/VGM" (My tasks, job header)
        const synced = behind
          ? ({ ...syncedBase, ...guardStatusPatch(syncedBase as any, { status: 'sailed', statusLabel: 'Sailed' }, { vgms: (liveStateRef.current.vgmDeclarations as any[]) || [], source: 'auto' }).patch } as Shipment)
          : syncedBase;
        if (
          (synced as any).statusFlag !== (shp as any).statusFlag ||
          synced.etd !== shp.etd ||
          synced.atd !== shp.atd ||
          synced.eta !== shp.eta ||
          synced.cyCutoff !== shp.cyCutoff ||
          synced.vgmCutoff !== shp.vgmCutoff ||
          synced.docCutoff !== shp.docCutoff ||
          synced.status !== shp.status
        ) {
          changed = true;
          return synced;
        }
        return shp;
      });
      return changed ? next : prev;
    });

    setEgmFilings(prev => {
      let changed = false;
      const next = prev.map(f => {
        const synced = syncEgmWithSailing(f, sailings);
        if (synced.sailedDate !== f.sailedDate) {
          changed = true;
          return synced;
        }
        return f;
      });
      return changed ? next : prev;
    });

    setSalesQuotations(prev => {
      let changed = false;
      const next = prev.map(q => {
        const synced = syncQuoteWithSailing(q, sailings);
        if (synced.etd !== q.etd || synced.eta !== q.eta) {
          changed = true;
          return synced;
        }
        return q;
      });
      return changed ? next : prev;
    });
  }, [sailings]);

  // Fix 11 B12: a vessel / voyage typed on a job that the Sailing Hub does not list is SUGGESTED (worked out from the
  // jobs, the same in every browser); "Add" saves it and links those jobs to it (sailingId, C4). A sailing that was
  // deleted is not suggested again.
  const suggestedSailingList = useMemo(
    () => suggestedSailingsFromJobs(shipments as any[], sailings as any[], (deletedRecords.sailings || []) as any[]),
    [shipments, sailings, deletedRecords],
  );
  const addSuggestedSailing = (key: string): boolean => {
    const sug = suggestedSailingList.find(x => x.key === key);
    if (!sug) return false;
    const id = newRecordId('sail');
    if (!addSailing({ ...sug.draft, id } as Sailing)) return false;
    const ids = new Set(sug.jobIds);
    setShipments(prev => prev.map(j => (ids.has(j.id) && !(j as any).sailingId ? { ...j, sailingId: id } as Shipment : j)));
    return true;
  };

  const addSailing = (s: Sailing): boolean => {
    // H7: a sailing never loads and discharges at the same port
    if (isSameLegSailing(s)) {
      showToast('error', 'Same Port of Loading and Discharge', samePortMessage(s.polName || s.polCode));
      return false;
    }
    const sailingCutoffErrors = validateCutoffsBeforeEtd(s.etd, { cyCutoff: s.cyCutoff, vgmCutoff: s.vgmCutoff, docCutoff: s.docCutoff });
    if (sailingCutoffErrors.length > 0) {
      showToast('error', 'Cutoff Cannot Exceed ETD', sailingCutoffErrors[0]);
      return false;
    }
    // Fix 11 C4: one sailing per vessel + voyage (the same key every screen uses)
    const key = sailingRecordKey(s);
    if (key && (liveStateRef.current.sailings as Sailing[] || []).some(x => x.id !== s.id && sailingRecordKey(x) === key)) {
      showToast('error', 'Sailing already listed', `${s.vesselName} ${s.voyageNo} is already in the Sailing Hub.`);
      return false;
    }
    const rec = !s.id || /^sail-\d+$/.test(String(s.id)) ? { ...s, id: newRecordId('sail') } : s;
    setSailings(prev => [rec, ...prev]);
    addAuditLog('Created Sailing', 'Sailing Hub', rec.id, `${rec.vesselName} - ${rec.voyageNo} (${rec.polCode} -> ${rec.podCode})`);
    showToast('success', `Sailing Added (${rec.vesselName})`, `Voyage ${rec.voyageNo} registered in Sailing Hub.`);
    return true;
  };

  /**
   * Fix 11 D12: an EGM recorded as filed puts its EGM number on every job of its HBL list (egmNumber only; the older
   * egmNo is read as a fallback, never written) and marks the voyage MANIFESTED, so "sailed without EGM" clears.
   */
  const recordEgmFiled = (filing: { id: string; egmNumber?: string; iemNumber?: string; vesselName: string; voyageNumber: string; hblList: string[] }, overrideReason?: string) => {
    const no = String(filing.egmNumber || '').trim();
    const up = (v: unknown) => String(v ?? '').trim().toUpperCase();
    const jobIds = new Set<string>();
    for (const hn of filing.hblList || []) {
      const h = hbls.find(x => up(x.hblNumber) === up(hn) && !(x as any).deletedAt);
      if (h?.shipmentId) { jobIds.add(h.shipmentId); continue; }
      const j = shipments.find(x => up(x.hblNo) === up(hn));
      if (j) jobIds.add(j.id);
    }
    if (no && jobIds.size > 0) setShipments(prev => prev.map(j => (jobIds.has(j.id) && j.egmNumber !== no ? { ...j, egmNumber: no } : j)));
    const key = sailingKey(filing.vesselName, filing.voyageNumber);
    setSailings(prev => prev.map(sl => (sailingRecordKey(sl) === key && sl.status !== 'MANIFESTED' ? { ...sl, status: 'MANIFESTED' } as Sailing : sl)));
    addAuditLog('EGM filed', 'EGM', no || filing.id, `${currentUser.name} recorded ${no || 'the EGM'} for ${filing.vesselName} / ${filing.voyageNumber} as filed (IEM ${filing.iemNumber || '—'}); ${jobIds.size} job(s) updated; voyage set to MANIFESTED.${overrideReason ? ` Filed with open problems. Reason: ${overrideReason}` : ''}`);
  };

  // Fix 15b F1 / F3: Undo of a "Mark sailed / arrived" made seconds ago. One state update for every job (one save);
  // a job somebody changed since is left alone and named. Audited in plain words.
  const undoStatusChange = (u: StatusUndo): { restored: number; skipped: string[] } => {
    const plan = undoPatches(u.jobs, shipments as any[], u.setStatus);
    if (plan.restore.length > 0) {
      const patch = new Map(plan.restore.map(r => [r.id, r.patch]));
      setShipments(prev => prev.map(j => { const p = patch.get(j.id); return p && j.status === u.setStatus ? ({ ...j, ...p } as Shipment) : j; }));
    }
    if (u.sailing) { const back = u.sailing; setSailings(prev => prev.map(sl => (sl.id === back.id ? ({ ...sl, ...back.before } as Sailing) : sl))); }
    const skippedText = plan.skipped.length ? ` Not put back (changed since): ${plan.skipped.join(', ')}.` : '';
    addAuditLog('Undid status change', 'Shipments', u.entityId, `${currentUser.name} undid "${u.label}": ${plan.restore.length} job${plan.restore.length === 1 ? '' : 's'} put back.${skippedText}`);
    showToast(plan.skipped.length ? 'warning' : 'success', 'Undone', `${plan.restore.length} job${plan.restore.length === 1 ? '' : 's'} put back.${skippedText}`);
    return { restored: plan.restore.length, skipped: plan.skipped };
  };

  const updateSailing = (id: string, updates: Partial<Sailing>, opts?: { source?: string }): boolean => {
    const existing = sailings.find(s => s.id === id);
    if (existing) {
      // G1: SI/VGM/Doc/CY cut-off can never be later than the voyage ETD (checks only what is being saved, unless the ETD itself moves)
      const etdMoving = updates.etd !== undefined;
      const sailingCutoffErrors = validateCutoffsBeforeEtd(updates.etd ?? existing.etd, {
        cyCutoff: etdMoving ? (updates.cyCutoff ?? existing.cyCutoff) : updates.cyCutoff,
        vgmCutoff: etdMoving ? (updates.vgmCutoff ?? existing.vgmCutoff) : updates.vgmCutoff,
        docCutoff: etdMoving ? (updates.docCutoff ?? existing.docCutoff) : updates.docCutoff,
      });
      if (sailingCutoffErrors.length > 0) {
        showToast('error', 'Cutoff Cannot Exceed ETD', sailingCutoffErrors[0]);
        return false;
      }
    }
    const diff = formatAuditDiff(existing as any, updates as any);
    // Fix 13 C5: a changed cut-off keeps its old value (the cut-off board shows the change for 48 hours)
    const moved = existing ? cutoffChanges(existing, updates, currentUser?.name || 'User', new Date(), opts?.source) : [];
    if (existing && moved.length) updates = { ...updates, cutoffHistory: [...(existing.cutoffHistory || []), ...moved].slice(-40) };
    setSailings(prev => prev.map(s => s.id === id ? { ...s, ...updates } : s));
    if (diff.keys.length > 0) {
      addAuditLog('Updated Sailing', 'Sailing Hub', existing ? `${existing.vesselName} / ${existing.voyageNo}` : id, opts?.source ? `Cut-off changed by ${opts.source}: ${diff.keys.join(', ')}` : `Updated schedule: ${diff.keys.join(', ')}`, diff.oldValue, diff.newValue);
    }
    return true;
  };

  const [arrivalNotices, setArrivalNotices] = useState<ArrivalNoticeRecord[]>(() => {
    try {
      const local = localStorage.getItem('maps_arrival_notices');
      if (local) return JSON.parse(local);
    } catch {}
    return seed(MOCK_ARRIVAL_NOTICES);
  });

  useEffect(() => {
    safeWriteJson('maps_arrival_notices', arrivalNotices);
  }, [arrivalNotices]);

  const addArrivalNotice = (an: ArrivalNoticeRecord, opts: { quiet?: boolean } = {}) => {
    setArrivalNotices(prev => [an, ...prev]);
    addAuditLog('Generated Arrival Notice', 'Arrival Notice', an.hblNumber, `Import Arrival Notice generated for ${an.consigneeName} (${an.vesselName})`);
    if (!opts.quiet) showToast('success', `Arrival Notice Created (${an.hblNumber})`, `Ready to dispatch to ${an.consigneeName}.`);
  };

  const updateArrivalNotice = (id: string, updates: Partial<ArrivalNoticeRecord>) => {
    const before = arrivalNotices.find(an => an.id === id);
    if (before && updates.status && updates.status !== before.status) addAuditLog('Arrival notice status', 'Arrival Notice', before.hblNumber, `Arrival notice of ${before.hblNumber} marked ${updates.status.toLowerCase()} by ${currentUser.name}.`, before.status, updates.status);
    setArrivalNotices(prev => prev.map(an => an.id === id ? { ...an, ...updates } : an));
  };

  const dispatchArrivalNotice = (id: string, channel: 'Email' | 'WhatsApp', recipient: string) => {
    const sentAt = formatLocalDateTimeISO().replace('T', ' ');
    const logItem: ArrivalNoticeDispatchLog = {
      id: newRecordId('dl'),
      channel,
      recipient,
      sentAt,
      sentBy: currentUser.name,
      // Fix 10 R-f / Fix 11 I3: the app opens the draft; the person sends it. Logged as the draft being opened, never
      // "Sent" by the app (the notice moves to SENT because the person dispatched it from this screen)
      status: 'Draft opened'
    };

    const target = arrivalNotices.find(an => an.id === id);
    setArrivalNotices(prev => prev.map(an => {
      if (an.id !== id) return an;
      return {
        ...an,
        status: an.status === 'ACKNOWLEDGED' ? 'ACKNOWLEDGED' : 'SENT',
        dispatchLogs: [logItem, ...(an.dispatchLogs || [])]
      };
    }));

    if (target) {
      sendMessage({
        partyName: target.consigneeName,
        recipient,
        channel,
        direction: 'Outbound',
        status: 'Opened' as any,
        templateKey: 'arrival_notice',
        subject: `Import Arrival Notice — B/L ${target.hblNumber} (${target.vesselName}/${target.voyageNo})`,
        body: `Dear ${target.consigneeName}, your cargo under B/L ${target.hblNumber} arriving on ${target.vesselName} (ETA ${formatDateStandard(target.eta)}) at ${target.podName} / ${target.cfsName}. Payable for DO: ₹${target.totalPayableINR.toLocaleString('en-IN')}. Free days expire ${formatDateStandard(target.freeDaysExpiryDate)}.`
      } as any);
      addAuditLog(`Opened Arrival Notice draft (${channel})`, 'Arrival Notice', target.hblNumber, `Draft opened for ${recipient} by ${currentUser.name} at ${sentAt}`);
      showToast('info', `${channel} draft opened`, `The ${channel} draft for ${recipient} opened. Attach the notice and send it yourself.`);
    }
  };

  const [arrivalNoticeClauses, setArrivalNoticeClauses] = useState<string[]>(() => {
    try {
      const local = localStorage.getItem('maps_an_clauses');
      if (local) return JSON.parse(local);
    } catch {}
    return DEFAULT_ARRIVAL_NOTICE_CLAUSES;
  });

  const updateArrivalNoticeClauses = (clauses: string[]) => {
    if (JSON.stringify(clauses) !== JSON.stringify(arrivalNoticeClauses)) addAuditLog('Changed arrival notice clauses', 'Settings', 'Arrival Notice', `${currentUser.name} changed the legal paragraphs printed on arrival notices.`);
    setArrivalNoticeClauses(clauses);
    safeWriteJson('maps_an_clauses', clauses);
    showToast('success', 'Arrival Notice Clauses Saved', 'Legal notice paragraphs updated for all future notices.');
  };

  // ══════════════════════════════════════════════════════════════════════════
  // Round 11c, Part A: company workspace sync (data safety for a team)
  //   - nothing is saved on page load;
  //   - a save happens only after a person used the page AND something really changed;
  //   - a save based on an older copy is refused by the database; the app then reloads the latest data and says so;
  //   - the audit log is not part of this snapshot (it is in its own insert-only table).
  // ══════════════════════════════════════════════════════════════════════════
  const syncTrackerRef = useRef(new WorkspaceSyncTracker());
  // Fix 11 B7: loads and saves run one at a time, in order (a pull can never undo a save)
  const syncQueueRef = useRef(new SyncQueue());
  const [workspaceEpoch, setWorkspaceEpoch] = useState(0);
  const [portalChecked, setPortalChecked] = useState(false); // a Customer login has had its answer from the portal
  const savingWorkspaceRef = useRef(false);
  const saveWaitingRef = useRef(false);
  // Fix 11 B4: a merged copy (this browser's work laid on the latest server copy) is saved right after it is on screen
  const saveAfterApplyRef = useRef(false);
  const prevListsRef = useRef<Record<string, any> | null>(null);
  const currentUserNameRef = useRef(currentUser.name);
  currentUserNameRef.current = currentUser.name;
  // Fix 11 B8: what the header pill shows ("Saved", "Saving…", "Not saved: <reason> — Retry")
  const [workspaceSaveState, setWorkspaceSaveStateRaw] = useState<SaveState>({ state: 'saved' });
  // the latest save state, readable at once (saveCompanyNow waits for a save and then reads it)
  const latestSaveStateRef = useRef<SaveState>({ state: 'saved' });
  const setWorkspaceSaveState = (st: SaveState) => { latestSaveStateRef.current = st; setWorkspaceSaveStateRaw(st); };
  const saveStateRef = useRef<SaveState>(workspaceSaveState);
  saveStateRef.current = workspaceSaveState;
  const saveAttemptRef = useRef(0);
  // Fix 14 S4: how many saves in a row the server has answered "someone saved first". Reset by a save that works.
  const staleRunRef = useRef(0);
  const retryTimerRef = useRef<number | null>(null);
  const liveStateRef = useRef<Record<string, any>>({});
  liveStateRef.current = {
    shipments, hbls, mbls, invoices, vendorBills, salesQuotations, parties, managedContainers, vgmDeclarations,
    dgShipments, chaJobs, igmRecords, shippingInstructions, deliveryOrders, arrivalNotices, approvalRequests,
    sailings, documents, chargeMaster, numberingConfig, communications, customPorts, customRoles, ddTariffs,
    truckingTrips, branchOffices, waTemplates, waRules, cargoManifests,
    // Fix 10 A2: the company firm profile is saved in the snapshot (shared by every login of the company)
    firmProfile: toStorableFirmProfile(firmDetails as any, companySeal),
    // Fix 10 A3: collections that were only in the browser before
    consolidationBoxes, agentTransactions, egmFilings, arrivalNoticeClauses, srrs, carrierRates,
    oldQuotes: quotations, waOptOuts, quoteLaneTemplates,
    // Fix 10 A12: Customer-login → party-id map; D1: exchange rates; D20: repositioning moves
    customerPartyLinks, exchangeRates, repositioningMoves, openingBalances,
    // Fix 11 B1: Container Control invoices
    containerControlInvoices,
    // Fix 13
    aiReads, aiSettings, cutoffSettings, rateSheetMappings, quoteMarginRules, moduleSwitches,
    // Fix 16
    flowSettings,
    customerRates,
    tariffRates,
  };

  // The fingerprint of a baseline is worked out once per baseline (it is used by every save and pull).
  const baselineIndexCacheRef = useRef(new WeakMap<object, BaselineIndex>());
  const baselineIndexFor = (p: Record<string, any> | null | undefined): BaselineIndex | null => {
    if (!p) return null;
    const cache = baselineIndexCacheRef.current;
    let idx = cache.get(p);
    if (!idx) { idx = baselineIndexOf(p)!; cache.set(p, idx); }
    return idx;
  };
  const strippedLoggedRef = useRef(new Set<string>());
  /**
   * The one payload this browser would save now: on-screen lists + deleted records (B5), with any new inline file
   * (base64 longer than 1 KB) left out (B14). Every save, every pull check and every fingerprint uses this.
   */
  const currentWorkspacePayload = (): WorkspacePayload => {
    const raw = buildWorkspacePayload(liveStateRef.current, deletedRecordsRef.current);
    const res = stripNewInlineFiles(raw as any, baselineIndexFor(syncTrackerRef.current.lastKnownPayload));
    const fresh = res.stripped.filter(x => !strippedLoggedRef.current.has(x));
    if (fresh.length > 0) {
      fresh.forEach(x => strippedLoggedRef.current.add(x));
      console.warn('[workspace] inline files kept out of the company snapshot (files belong in company storage):', fresh.slice(0, 10));
    }
    return res.payload as WorkspacePayload;
  };

  /**
   * Put a saved company workspace on screen. Fix 11 B8: a list the server copy holds always replaces this browser's
   * copy, an empty list included (work not saved yet was merged in before this is called). A list the server copy does
   * not have at all is left as it is. B5: deleted records go to the deleted-records store, never on screen.
   */
  const applyWorkspaceSnapshot = (snap: WorkspaceSnapshot, replaceEmpty: boolean) => {
    void replaceEmpty;
    const applied: Record<string, any> = {};
    const dead: Tombstones = {};
    const L = <T,>(key: string, value: any, set: (next: T[]) => void, map?: (list: any[]) => T[]) => {
      if (!Array.isArray(value)) return;
      const parts = splitLive(value);
      const next = (map ? map(parts.live) : parts.live) as T[];
      if (parts.deleted.length > 0) dead[key] = parts.deleted;
      applied[key] = next;
      set(next);
    };
    L('shipments', snap.shipments, setShipments);
    L('hbls', snap.hbls, setHbls);
    L('mbls', snap.mbls, setMbls);
    L('invoices', snap.invoices, setInvoices, l => backfillInvoicesList(l));
    L('vendorBills', snap.vendorBills, setVendorBills);
    L('salesQuotations', snap.salesQuotations, setSalesQuotations);
    L('parties', snap.parties, setParties);
    L('managedContainers', snap.managedContainers, setManagedContainers);
    L('vgmDeclarations', snap.vgmDeclarations, setVgmDeclarations);
    L('dgShipments', snap.dgShipments, setDgShipments);
    L('chaJobs', snap.chaJobs, setChaJobs);
    L('igmRecords', snap.igmRecords, setIgmRecords);
    L('shippingInstructions', snap.shippingInstructions, setShippingInstructions);
    L('deliveryOrders', snap.deliveryOrders, setDeliveryOrders);
    L('arrivalNotices', snap.arrivalNotices, setArrivalNotices);
    L('approvalRequests', snap.approvalRequests, setApprovalRequests);
    L('sailings', snap.sailings, setSailings);
    L('documents', snap.documents, setDocuments);
    L('chargeMaster', snap.chargeMaster, setChargeMaster);
    L('customPorts', snap.customPorts, setCustomPorts);
    L('communications', snap.communications, setCommunications);
    L('ddTariffs', snap.ddTariffs, setDdTariffs, l => l.filter((t: any) => t && t.id && Array.isArray(t.slabs)));
    L('customRoles', snap.customRoles, setCustomRoles, l => l.filter((r: any) => r && isCustomRoleId(r.id)));
    L('truckingTrips', snap.truckingTrips, setTruckingTrips);
    L('branchOffices', snap.branchOffices, setBranchOffices);
    L('waTemplates', snap.waTemplates, setWaTemplates);
    L('cargoManifests', snap.cargoManifests, setCargoManifests);
    // Fix 10 A3: collections lifted into the snapshot
    L('consolidationBoxes', snap.consolidationBoxes, setConsolidationBoxes);
    L('agentTransactions', snap.agentTransactions, setAgentTransactions);
    L('egmFilings', snap.egmFilings, setEgmFilings);
    L('srrs', snap.srrs, setSrrs);
    L('carrierRates', snap.carrierRates, setCarrierRates);
    L('oldQuotes', snap.oldQuotes, setQuotations);
    L('waOptOuts', snap.waOptOuts, setWaOptOuts, l => l.map((x: any) => String(x)));
    L('quoteLaneTemplates', snap.quoteLaneTemplates, setQuoteLaneTemplates);
    L('arrivalNoticeClauses', snap.arrivalNoticeClauses, setArrivalNoticeClauses, l => l.map((x: any) => String(x)));
    L('exchangeRates', snap.exchangeRates, setExchangeRates);
    L('repositioningMoves', snap.repositioningMoves, setRepositioningMoves);
    L('openingBalances', snap.openingBalances, setOpeningBalances);
    // Fix 11 B1: Container Control invoices
    L('containerControlInvoices', snap.containerControlInvoices, setContainerControlInvoices);
    // Fix 13: the reading log (list) and the four settings objects
    L('aiReads', snap.aiReads, setAiReads);
    const asObject = (v: any): v is Record<string, any> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
    if (asObject(snap.aiSettings)) setAiSettings(snap.aiSettings);
    if (asObject(snap.cutoffSettings)) setCutoffSettings(snap.cutoffSettings as CutoffSettings);
    if (asObject(snap.rateSheetMappings)) setRateSheetMappings(snap.rateSheetMappings);
    if (asObject(snap.quoteMarginRules)) setQuoteMarginRules(snap.quoteMarginRules);
    if (asObject(snap.moduleSwitches)) setModuleSwitches(snap.moduleSwitches as ModuleSwitches);
    if (asObject(snap.flowSettings)) setFlowSettings(snap.flowSettings as FlowSettings);
    L('customerRates', snap.customerRates, setCustomerRates);
    L('tariffRates', snap.tariffRates, setTariffRates);
    if (snap.waRules && typeof snap.waRules === 'object' && !Array.isArray(snap.waRules)) setWaRules(snap.waRules);
    if (snap.customerPartyLinks && typeof snap.customerPartyLinks === 'object' && !Array.isArray(snap.customerPartyLinks)) {
      setCustomerPartyLinks(snap.customerPartyLinks);
    }
    if (snap.numberingConfig) {
      setNumberingConfig(prev => {
        const merged = { ...prev, ...snap.numberingConfig };
        return NEW_TENANT
          ? normalizeNumberingForNewCompany(merged, derivePrefixFromName(firmDetailsRef.current?.tradeName || firmDetailsRef.current?.legalName), readPrefixUserSet())
          : merged;
      });
    }
    // B5: the deleted records of every list the server copy holds come from that copy (a merged copy already carries
    // this browser's own deletes); lists it does not hold keep this browser's deleted records.
    const nextDead: Tombstones = { ...deletedRecordsRef.current };
    for (const key of Object.keys(applied)) { if (dead[key]) nextDead[key] = dead[key]; else delete nextDead[key]; }
    deletedRecordsRef.current = nextDead;
    setDeletedRecords(nextDead);
    // what is on screen now is the starting point for spotting a removed record (not a delete by this person)
    prevListsRef.current = { ...(prevListsRef.current || liveStateRef.current), ...applied };
    // Fix 10 A2 / Fix 11 B9-B10: the company firm profile comes from the snapshot and wins for every shared field.
    // Images follow the company's saved paths (resolveFirmImage): this browser's copy of THAT path, never an older
    // copy, so a replaced logo or seal reaches every login. While the company has no profile yet, the old profile kept
    // in the login's own account is copied in once (the next save shares it); after that it is never read again.
    applySnapshotFirmProfile((snap as any).firmProfile);
  };

  const applySnapshotFirmProfile = (snapProfile: any) => {
    if (!firmProfileHasContent(snapProfile)) {
      if (allowLoginProfileCopy({ snapshotLoaded: true, snapshotProfile: snapProfile, alreadyCopied: loginProfileCopiedRef.current })) copyFirmFromLoginOnce();
      return;
    }
    snapshotFirmAppliedRef.current = true;
    loginProfileCopiedRef.current = true;
    const localImageCache = {
      logoUrl: readCachedBrandingAsset('logo') || undefined,
      letterheadUrl: readCachedBrandingAsset('letterhead') || undefined,
      signatureUrl: readCachedBrandingAsset('signature') || undefined,
      sealUrl: readCachedBrandingAsset('seal') || undefined,
    };
    const mergedProfile = mergeFirmProfileFromSnapshot(firmDetailsRef.current as any, snapProfile, localImageCache, cachedBrandingImage);
    if (!mergedProfile) return;
    const mergedFirm = sanitizeFirmForDocuments(mergedProfile.firm as any);
    firmDetailsRef.current = mergedFirm;
    persistFirmSnapshot(mergedFirm);
    setFirmDetails(mergedFirm);
    setCompanySealState(mergedProfile.sealUrl || null);
    // pictures this browser has not got yet are fetched once by path, then shown
    fetchMissingFirmImages(snapProfile).then(got => {
      if (got.length === 0) return;
      const again = mergeFirmProfileFromSnapshot(firmDetailsRef.current as any, snapProfile, localImageCache, cachedBrandingImage);
      if (!again) return;
      const f = sanitizeFirmForDocuments(again.firm as any);
      firmDetailsRef.current = f;
      persistFirmSnapshot(f);
      setFirmDetails(f);
      setCompanySealState(again.sealUrl || null);
    }).catch(() => {});
  };

  // Fix 11 B1: Container Control's Party Ledger is computed from real invoices, receipts and opening balances
  const customerLedgers = useMemo<CustomerLedger[]>(
    () => buildPartyLedgers(parties as any, invoices as any, getSystemDate(), openingBalances as any) as unknown as CustomerLedger[],
    [parties, invoices, openingBalances],
  );

  // Fix 11 B8: the "not saved yet" note kept in the browser, so work is merged (not thrown away) after a reload
  const pendingNoteKeyRef = useRef('');
  const writePendingNote = () => {
    const t = syncTrackerRef.current;
    const tag = `${t.baseVersion ?? 'none'}`;
    if (pendingNoteKeyRef.current === tag) return;
    pendingNoteKeyRef.current = tag;
    const idx = baselineIndexOf(t.lastKnownPayload, false);
    safeWriteText(PENDING_SAVE_KEY, encodePendingNote({ owner: OWNER_AT_MOUNT, baseVersion: t.baseVersion, index: idx, at: new Date().toISOString() }));
  };
  const clearPendingNote = () => {
    pendingNoteKeyRef.current = '';
    try { localStorage.removeItem(PENDING_SAVE_KEY); } catch {}
  };
  const readPendingNote = () => {
    try { return decodePendingNote(localStorage.getItem(PENDING_SAVE_KEY), OWNER_AT_MOUNT); } catch { return null; }
  };

  const workspaceLoadingRef = useRef(false);
  // Fix 11 A7: the Customer login's own party (from the portal slice) and the portal error already shown
  const [portalPartyId, setPortalPartyId] = useState('');
  const [portalDsr, setPortalDsr] = useState<Record<string, any> | null>(null);
  const portalErrorShownRef = useRef('');
  const customerBrowserClearedRef = useRef(false);
  const loadAttemptRef = useRef(0);
  /** Loads the latest company copy. Run it through the queue (loadLatestWorkspaceRef), except from inside a save. */
  const loadWorkspaceNow = async (reason: 'load' | 'stale'): Promise<boolean> => {
    // Fix 14 S14: first know WHO this is (role, company and the profile kept in the login). The load used to race that
    // check: when it won, a customer could be treated as staff for a moment and an owner was asked for the company form.
    await trustedUserLookupRef.current?.promise.catch(() => undefined);
    // Fix 10 D12 / Fix 11 A7: a Customer login may NOT read the company snapshot (RLS blocks tenant_workspace_state). It
    // loads only its own party's slice from the customer-portal Edge Function and never saves the snapshot. Every list
    // starts empty (never sample or staff data, never a copy left in this browser), then the slice is put on screen.
    if (isCustomerLogin(currentUserRoleRef.current)) {
      workspaceLoadingRef.current = true;
      try {
        if (!customerBrowserClearedRef.current) {
          customerBrowserClearedRef.current = true;
          clearWorkspaceBrowserData();
        }
        setPortalUploader(uploadPortalFile);
        const slice = await fetchCustomerPortalSlice();
        applyWorkspaceSnapshot(fillMissingFields(customerWorkspaceFromSlice(slice.ok ? slice : {}, WORKSPACE_COLLECTION_KEYS)) as any, true);
        if (slice.ok) {
          portalErrorShownRef.current = '';
          setPortalPartyId(String(slice.partyId || ''));
          setPortalDsr(slice.dsr && typeof slice.dsr === 'object' ? slice.dsr : null);
          if (slice.firmProfile && typeof slice.firmProfile === 'object') setFirmDetails(prev => ({ ...prev, ...(slice.firmProfile as any) }));
        } else {
          setPortalPartyId('');
          setPortalDsr(null);
          // shown once per problem (the pull repeats every 45 s)
          if (slice.error && portalErrorShownRef.current !== slice.error) {
            portalErrorShownRef.current = slice.error;
            showToast('error', 'Customer portal', slice.error);
          }
        }
      } catch (e: any) {
        showToast('error', 'Customer portal', e?.message || 'The portal could not be loaded.');
      } finally { workspaceLoadingRef.current = false; setPortalChecked(true); }
      // A customer never writes the snapshot: mark loaded with no baseline so no save is ever attempted.
      syncTrackerRef.current.markLoaded(null, undefined, {});
      return true;
    }
    const tracker = syncTrackerRef.current;
    workspaceLoadingRef.current = true;
    let res: Awaited<ReturnType<typeof loadWorkspaceState>>;
    try {
      res = await loadWorkspaceState(OWNER_AT_MOUNT);
    } finally {
      workspaceLoadingRef.current = false;
    }
    if (isWorkspaceReloading() || getStoredWorkspaceOwner() !== OWNER_AT_MOUNT) return false;
    if (res.status === 'error') {
      // cannot read: this page will not save (it does not know the latest version). Fix 11 B8: say so and try again.
      const kind = classifySaveError(res.message, res.code);
      if (!tracker.loaded) {
        const wait = saveRetryDelayMs(loadAttemptRef.current++);
        setWorkspaceSaveState({ state: 'unsaved', kind: kind === 'validation' ? 'network' : kind, reason: `couldn't load the company data (${saveProblemText(kind === 'validation' ? 'network' : kind, res.message)})`, retryAt: Date.now() + wait });
        if (retryTimerRef.current) window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = window.setTimeout(() => { loadLatestWorkspaceRef.current('load').catch(() => {}); }, wait);
      }
      return false;
    }
    loadAttemptRef.current = 0;
    // Fix 11 B7: a result older than the copy this browser already has (or has just saved) is never applied
    if (res.status === 'ok' && !isLoadResultCurrent(res.version, tracker.baseVersion) && tracker.loaded) return true;
    // Nothing new on the server and nothing changed here: nothing to put on screen (the 45 s pull stays cheap)
    if (reason === 'stale' && res.status === 'ok' && tracker.loaded && res.version === tracker.baseVersion
        && tracker.changedSince(workspaceSignature(currentWorkspacePayload())).length === 0) {
      return true;
    }
    // Fix 11 B8: work this browser could not save before it was closed (or went offline) is merged, never dropped
    const pendingNote = reason === 'load' ? readPendingNote() : null;
    // Fix 10 A1: the save baseline (used by the drop guard) MUST be built from the SAME snapshot that reaches the screen.
    // The old code built it from the raw (unstripped) row, so hidden demo records (e.g. the 4 demo VGMs in Mapstesting)
    // sat in the baseline but never on screen. The guard then saw "list went from N to 0" and refused every save.
    let appliedSnap: WorkspaceSnapshot | null = null;
    // Fix 10 A4: the save baseline must be the SERVER copy even when we overlay local records, so the next save pushes
    // the merged result back (otherwise the re-added records would never reach Supabase).
    let baselineSnap: WorkspaceSnapshot | null = null;
    let a4Conflicts: string[] = [];
    let deletedHere: string[] = [];
    let a4ReAdded = 0;
    let mergedChanged = false;
    if (res.status === 'ok') {
      // A new company never loads built-in demo records, even if some were saved into its row earlier
      // Fix 14 S14: a missing text or list on one record is filled with a blank here, before the copy becomes both the
      // save baseline and the screen, so a patchy record can not take a page down and is not seen as an edit
      let snap = fillMissingFields(OWNER_AT_MOUNT === DEMO_TENANT_KEY ? res.snapshot : stripDemoRecordsFromSnapshot(res.snapshot));
      baselineSnap = snap;
      // Fix 10 A4 / Fix 11 B3: on a stale reload (a save collided, or the periodic pull ran), lay THIS browser's own
      // changes back on top of the latest server copy so a colleague's save AND this browser's un-saved work both
      // survive. On a first load, the same happens for work a pending note says was not saved yet (B8).
      const overlayBase = reason === 'stale' ? syncTrackerRef.current.lastKnownPayload : (pendingNote ? (pendingNote.index as any) : null);
      if (overlayBase) {
        const localPayload = currentWorkspacePayload();
        const overlay = reason === 'stale'
          ? overlayLocalChanges(syncTrackerRef.current.lastKnownPayload, snap as any, localPayload as any)
          : overlayLocalChanges(overlayBase, snap as any, localPayload as any);
        snap = overlay.merged as WorkspaceSnapshot;
        a4Conflicts = overlay.conflicts;
        deletedHere = overlay.deletedByColleague;
        a4ReAdded = overlay.reAdded;
        mergedChanged = overlay.changed;
      }
      appliedSnap = snap;
      applyWorkspaceSnapshot(snap, true);
      // Audit rows that older versions kept inside the snapshot are copied once into the audit table (never lost).
      const legacy = (res.snapshot as any).auditLogs;
      if (Array.isArray(legacy) && legacy.length > 0) {
        try {
          const flagKey = `maps_audit_migrated_${OWNER_AT_MOUNT}`;
          if (localStorage.getItem(flagKey) !== '1') {
            const rows = legacy
              .filter((l: any) => l && l.id)
              .map((l: AuditLogItem) => auditItemToRow(l, { tenantId: OWNER_AT_MOUNT, source: 'migrated' }));
            auditPendingRef.current = enqueueAuditRows(auditPendingRef.current, rows);
            savePendingAudit();
            setAuditLogs(prev => mergeAuditRows(prev, legacy));
            localStorage.setItem(flagKey, '1');
            flushPendingAudit().catch(() => {});
          }
        } catch (e) {
          // Fix 14 S9: moving the old in-snapshot history into its own table is a one-off. If it fails the history is
          // still in the snapshot and nothing is lost, so the person is not interrupted, but it is never silent.
          console.error('Could not copy the older in-snapshot change history into the history table', e);
        }
      }
    } else if (pendingNote) {
      // the company has no saved copy yet, and this browser holds work that was never saved: keep it and save it
      mergedChanged = true;
    }
    const basePayload = res.status === 'ok' ? buildWorkspacePayload((baselineSnap ?? appliedSnap ?? res.snapshot) as any) : {};
    if (mergedChanged) {
      // Fix 11 B4: the server copy is the starting point, the person is still active, and the merged result is saved
      // as soon as it is on screen (see the effect on workspaceEpoch).
      syncTrackerRef.current.markMerged(res.status === 'ok' ? res.version : null, workspaceSignature(basePayload), basePayload);
      saveAfterApplyRef.current = true;
    } else {
      syncTrackerRef.current.markLoaded(res.status === 'ok' ? res.version : null, undefined, basePayload);
      if (pendingNote) clearPendingNote();
    }
    setWorkspaceEpoch(e => e + 1); // after React has applied the data, the effect below takes it as the starting point
    if (!mergedChanged && saveStateRef.current.state !== 'saved' && navigator.onLine !== false) setWorkspaceSaveState({ state: 'saved' });
    // Fix 10 A4: tell the person what the overlay did. New records are kept silently (they just appear); a record changed
    // on both sides is a real conflict they should re-check.
    if (a4ReAdded > 0 && a4Conflicts.length === 0) {
      showToast('info', 'Your changes were kept', `Reloaded the latest data and kept ${a4ReAdded} of your un-saved record(s).`);
    }
    if (a4Conflicts.length > 0) {
      showToast('warning', 'Please re-check your changes', `Your change to ${a4Conflicts.length} record(s) was kept over a colleague's edit. Please check: ${describeRecordKeys(a4Conflicts, appliedSnap as any)}.`);
    }
    // Fix 11 B5: a record edited here but deleted by a colleague stays deleted
    if (deletedHere.length > 0) {
      const names = deletedHere.slice(0, 5).map(k => describeRecordKeys([k], appliedSnap as any));
      showToast('warning', 'Deleted by a colleague', names.length === 1
        ? `${names[0]} was deleted by a colleague; your change was not saved.`
        : `${names.join(', ')} were deleted by a colleague; your changes to them were not saved.`);
    }
    return true;
  };
  loadLatestWorkspaceRef.current = (reason) => syncQueueRef.current.run(() => loadWorkspaceNow(reason));

  loadRosterRef.current = async () => {
    const owner = OWNER_AT_MOUNT;
    const { rows, problem } = await fetchTenantUsers(owner);
    if (getStoredWorkspaceOwner() !== owner) return;
    if (!rows) {
      // Fix 14 S9: the list on screen is kept; the person is told it could not be refreshed and why.
      if (problem && problem.kind !== 'offline') noteDataProblem(problem, problem.retryable ? () => { void loadRosterRef.current(); } : undefined);
      return;
    }
    // Fix 11 B2: the Users list comes ONLY from public.users (replaced, never merged with this browser's copy). A row
    // with a non-UUID id has no login; the UI shows "Create login" on it (Part 1.2). A5: a Super Admin also sees the
    // logins whose profile row is missing ("Setup incomplete", with Retry).
    let incomplete: Array<{ id: string; email: string; name: string; role: string }> = [];
    if (canManageUsers(currentUserRoleRef.current) && isAdminApiAvailable()) {
      const res = await adminListIncomplete();
      if (res.success && Array.isArray(res.data)) incomplete = res.data;
    }
    if (getStoredWorkspaceOwner() !== owner) return;
    setUsers(buildRosterFromServer(rows as any[], incomplete, displayUserName) as unknown as User[]);
  };

  const loadFullAuditLog = useCallback(() => {
    if (fullAuditLoadedRef.current) return;
    fullAuditLoadedRef.current = true;
    loadAuditLogRef.current(5000).catch(() => { fullAuditLoadedRef.current = false; });
  }, []);

  loadAuditLogRef.current = async (limit?: number) => {
    const owner = OWNER_AT_MOUNT;
    const { rows, problem } = await fetchAuditEvents(owner, limit ?? AUDIT_START_LIMIT);
    if (getStoredWorkspaceOwner() !== owner) return;
    if (!rows) {
      // Fix 14 S9: what the browser already has stays on screen; the note says the history may not be complete.
      if (problem && problem.kind !== 'offline') noteDataProblem(problem, problem.retryable ? () => { void loadAuditLogRef.current(limit); } : undefined);
      return;
    }
    const remote = rows.map(r => auditRowToItem(r, iso => formatSystemTimestamp(iso)));
    setAuditLogs(prev => mergeAuditRows(prev, remote));
    // Rows this browser holds that the database does not have yet are sent now (idempotent by event id).
    const remoteIds = new Set(rows.map(r => r.event_id));
    // Fix 14 N5: when only the newest rows were read, an older one is not "missing" on the server (every start used to send
    // hundreds of old rows again). A row that could not be saved is in the retry list anyway.
    const oldest = rows.length >= (limit ?? AUDIT_START_LIMIT) ? Math.min(...rows.map(r => Date.parse(r.occurred_at) || 0)) : 0;
    const missing = liveAuditRef.current.filter(l => l.id && !remoteIds.has(l.id) && !/^aud-[1-5]$/.test(l.id) && auditTimeValue(l.timestamp) >= oldest);
    if (missing.length > 0 && owner !== DEMO_TENANT_KEY) {
      auditPendingRef.current = enqueueAuditRows(
        auditPendingRef.current,
        missing.map(l => auditItemToRow(l, { tenantId: owner, source: 'app' })),
      );
      savePendingAudit();
    }
    flushPendingAudit().catch(() => {});
  };
  /** Fix 14 N5: the whole history of one job, read when its History is opened. Returns the problem in plain words, or ''. */
  const loadJobHistory = useCallback(async (jobId: string, numbers: string[]): Promise<string> => {
    const owner = getStoredWorkspaceOwner(); if (!isSupabaseConfigured || isCustomerLogin(currentUser?.role)) return '';
    const { rows, problem } = await fetchAuditEventsForJob(owner, jobId, numbers);
    if (getStoredWorkspaceOwner() !== owner) return '';
    if (!rows) return problem?.message || 'Could not load the older history.';
    const remote = rows.map(r => auditRowToItem(r, iso => formatSystemTimestamp(iso)));
    setAuditLogs(prev => (remote.every(x => prev.some(p => p.id === x.id)) ? prev : mergeAuditRows(prev, remote)));
    return '';
  }, [currentUser?.role]);
  const liveAuditRef = useRef<AuditLogItem[]>([]);
  liveAuditRef.current = auditLogs;

  // The first real click / key press / touch on the page. Anything that changes before it is a page-load side effect.
  useEffect(() => {
    const note = () => syncTrackerRef.current.noteUserActivity();
    const events = ['pointerdown', 'keydown', 'touchstart', 'paste', 'drop'];
    events.forEach(e => document.addEventListener(e, note, true));
    return () => events.forEach(e => document.removeEventListener(e, note, true));
  }, []);

  // After a load (or a refused save) the data on screen is the new starting point: nothing is saved for it. Fix 11 B4:
  // when the load laid this browser's own work on top of the server copy, that merged copy IS a change and is saved now.
  useEffect(() => {
    if (workspaceEpoch === 0) return;
    const tracker = syncTrackerRef.current;
    if (tracker.needsAdopt) tracker.adopt(workspaceSignature(currentWorkspacePayload()));
    if (saveAfterApplyRef.current) {
      saveAfterApplyRef.current = false;
      runWorkspaceSave().catch(() => {});
    }
  }, [workspaceEpoch]);

  const clearRetryTimer = () => {
    if (retryTimerRef.current) { window.clearTimeout(retryTimerRef.current); retryTimerRef.current = null; }
  };

  /** One save of the company workspace. Runs inside the queue (never at the same time as a load or another save). */
  const saveWorkspaceNow = async () => {
    if (isCustomerLogin(currentUserRoleRef.current)) return;
    savingWorkspaceRef.current = true;
    try {
      if (isWorkspaceReloading() || getStoredWorkspaceOwner() !== OWNER_AT_MOUNT) return;
      const tracker = syncTrackerRef.current;
      const payload = currentWorkspacePayload();
      const sig = workspaceSignature(payload);
      if (!tracker.loaded) {
        // The first read is still on its way, or nobody has touched the page yet: nothing to do.
        if (workspaceLoadingRef.current || !tracker.userActive) return;
        // Never saved blind: the latest copy (and its version) must be known first. Fix 11 B8: the work is merged on
        // top of it (pending note) and saved, instead of being dropped.
        writePendingNote();
        await loadWorkspaceNow('load');
        return;
      }
      if (tracker.decide(sig) !== 'save') {
        if (saveStateRef.current.state !== 'unsaved' || saveStateRef.current.kind === 'stale') {
          clearPendingNote();
          setWorkspaceSaveState({ state: 'saved' });
        }
        return;
      }
      // Round 11c fix 2 (Part 1.3): refuse a save that would empty a non-empty list, unless the person deleted each
      // item in this session, or explicit paths flagged this save as an intentional wipe (Wipe Sample Demo Data).
      if (!tracker.allowNextDrop) {
        const dropped = listDropGuard(tracker.lastKnownPayload, payload as any, tracker.intentionalDeletes);
        if (dropped.length > 0) {
          try {
            const refusedEvent: AuditEventRow = {
              tenant_id: OWNER_AT_MOUNT,
              event_id: newAuditEventId(),
              occurred_at: new Date().toISOString(),
              ts_label: formatSystemTimestamp(new Date().toISOString()),
              user_name: currentUser?.name || 'System',
              user_id: currentUser?.id || null,
              user_role: currentUser?.role || null,
              action: 'Save refused: would drop lists',
              module: 'Data Safety',
              entity_id: dropped.join(','),
              details: `Save refused to protect ${dropped.join(', ')}. Baseline had items, candidate had none.`,
              old_value: null,
              new_value: JSON.stringify({ droppedKeys: dropped, refusedPayloadSummary: Object.fromEntries(dropped.map(k => [k, (payload as any)[k]])) }).slice(0, 5000),
              source: 'guard',
            };
            auditPendingRef.current = enqueueAuditRows(auditPendingRef.current, [refusedEvent]);
            savePendingAudit();
            setAuditLogs(prev => mergeAuditRows(prev, [auditRowToItem(refusedEvent, iso => formatSystemTimestamp(iso))]));
            flushPendingAudit().catch(() => {});
          } catch (e) {
            // Fix 14 S9: the refusal itself must never be lost quietly. The person is told either way by the toast
            // below; this line is what a developer needs when the history row could not even be queued.
            console.error('Could not write the "save refused" row to the change history', e);
          }
          showToast('error', DROPPED_LIST_SAVE_TITLE, droppedListSaveMessage(dropped));
          setWorkspaceSaveState({ state: 'unsaved', kind: 'validation', reason: droppedListSaveMessage(dropped) });
          await loadWorkspaceNow('stale');
          return;
        }
      }
      writePendingNote();
      setWorkspaceSaveState({ state: 'saving' });
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setWorkspaceSaveState({ state: 'unsaved', kind: 'offline', reason: saveProblemText('offline') });
        return; // the 'online' event saves it
      }
      const res = await saveWorkspaceStateChecked(OWNER_AT_MOUNT, payload as WorkspaceSnapshot, tracker.baseVersion);
      if (res.ok) {
        tracker.markSaved(res.version, sig, payload as any);
        saveAttemptRef.current = 0;
        staleRunRef.current = 0;
        clearRetryTimer();
        clearPendingNote();
        // more changes may have arrived while the save was on its way: the save timer picks them up
        setWorkspaceSaveState({ state: 'saved' });
      } else if (res.reason === 'stale') {
        // Fix 11 B3/B4: two people saving at the same moment is normal, not a refusal: no "Save refused" row is
        // written (the round 11c audit row is gone).
        // Fix 11 B3/B4: the latest copy is loaded, this browser's work laid on top, and that merged copy saved again
        // (no "please save again": nothing typed is lost).
        // Fix 14 S4: but only a few times. If the server keeps refusing, the browser used to go save -> refused ->
        // reload -> save for ever, with a request each time and nothing on screen to say so. Now it stops, keeps the
        // work on screen and says so, and the person can press Retry.
        staleRunRef.current += 1;
        if (staleLoopReached(staleRunRef.current)) {
          setWorkspaceSaveState({ state: 'unsaved', kind: 'validation', reason: STALE_LOOP_MESSAGE });
          showToast('error', 'Not saved', STALE_LOOP_MESSAGE);
          return;
        }
        await loadWorkspaceNow('stale');
      } else {
        // Fix 11 B8: never silent. A network problem is retried (2 s, 5 s, 15 s, 30 s, then every 60 s); a refusal of
        // the data itself (e.g. the invoice-number rule) is shown and not retried; the data stays on screen.
        const kind = classifySaveError(res.message, res.code);
        const reason = saveProblemText(kind, res.message);
        if (kind === 'network') {
          const wait = saveRetryDelayMs(saveAttemptRef.current++);
          setWorkspaceSaveState({ state: 'unsaved', kind, reason, retryAt: Date.now() + wait });
          clearRetryTimer();
          retryTimerRef.current = window.setTimeout(() => { retryTimerRef.current = null; runWorkspaceSave().catch(() => {}); }, wait);
        } else {
          setWorkspaceSaveState({ state: 'unsaved', kind, reason });
          if (saveAttemptRef.current === 0) showToast('error', 'Not saved', reason);
          saveAttemptRef.current += 1;
        }
      }
    } finally {
      savingWorkspaceRef.current = false;
    }
  };

  /** Ask for a save. One waiting save is enough: it reads the latest state when its turn comes. */
  const runWorkspaceSave = (): Promise<void> => {
    if (isCustomerLogin(currentUserRoleRef.current)) return Promise.resolve();
    if (saveWaitingRef.current) return Promise.resolve();
    saveWaitingRef.current = true;
    return syncQueueRef.current.run(async () => {
      saveWaitingRef.current = false;
      await saveWorkspaceNow();
    });
  };
  runWorkspaceSaveRef.current = runWorkspaceSave;

  /**
   * Fix 11 B9: save the company copy now and say whether it reached the server. Settings says "Saved" only then
   * (it used to say "synced" from a login's own account, which nobody else reads).
   */
  const saveCompanyNow = async (): Promise<{ ok: boolean; reason?: string }> => {
    if (!isSupabaseConfigured || !supabase || !isAuthenticatedRef.current) {
      return { ok: false, reason: 'The online workspace is not connected, so this is kept in this browser only.' };
    }
    if (typeof window !== 'undefined' && localStorage.getItem('maps_demo_mode') === 'true') return { ok: true };
    await new Promise(r => setTimeout(r, 80)); // let the change reach the page first
    syncTrackerRef.current.noteUserActivity();
    await runWorkspaceSave();
    await syncQueueRef.current.run(async () => {}); // a save that was already running has finished too
    const st = latestSaveStateRef.current;
    if (st.state === 'saved') return { ok: true };
    return { ok: false, reason: (st as any).reason || 'Not saved yet. It will be tried again.' };
  };

  /** The header's "Retry" (and the browser coming back online): save now, or load first if the load had failed. */
  const retryWorkspaceSave = () => {
    clearRetryTimer();
    saveAttemptRef.current = 0;
    if (!syncTrackerRef.current.loaded) { loadLatestWorkspaceRef.current('load').catch(() => {}); return; }
    runWorkspaceSave().catch(() => {});
  };

  // Debounced save of the company workspace (`tenant_workspace_state`), guarded as described above.
  useEffect(() => {
    // Fix 11 B5: a record that left an on-screen list (through any delete path, a screen's own list setter included)
    // is kept as a deleted record (deletedAt / deletedBy) and saved, never removed for good.
    const cur = liveStateRef.current;
    const prev = prevListsRef.current;
    prevListsRef.current = { ...cur };
    if (prev && syncTrackerRef.current.loaded && !isCustomerLogin(currentUserRoleRef.current)) {
      const cap = captureRemovedRecords(prev, cur, deletedRecordsRef.current, currentUserNameRef.current || 'Unknown user', new Date().toISOString());
      if (cap.added > 0) {
        deletedRecordsRef.current = cap.tombstones;
        setDeletedRecords(cap.tombstones);
      }
    }
    if (!isAuthenticated || !isSupabaseConfigured || !supabase) return;
    const isDemo = typeof window !== 'undefined' && localStorage.getItem('maps_demo_mode') === 'true';
    if (isDemo || isWorkspaceReloading()) return;
    // Fix 11 B8: something the person changed is waiting to be saved: say "Saving…" and note it in the browser
    const tracker = syncTrackerRef.current;
    if (tracker.loaded && tracker.userActive && !isCustomerLogin(currentUserRoleRef.current)
        && tracker.changedSince(workspaceSignature(currentWorkspacePayload())).length > 0) {
      writePendingNote();
      if (saveStateRef.current.state === 'saved') setWorkspaceSaveState({ state: 'saving' });
    }
    const timer = window.setTimeout(() => {
      runWorkspaceSave().catch(() => {});
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [
    isAuthenticated,
    shipments,
    hbls,
    mbls,
    invoices,
    vendorBills,
    salesQuotations,
    parties,
    managedContainers,
    vgmDeclarations,
    dgShipments,
    chaJobs,
    igmRecords,
    shippingInstructions,
    deliveryOrders,
    arrivalNotices,
    approvalRequests,
    sailings,
    documents,
    chargeMaster,
    numberingConfig,
    communications,
    customPorts,
    customRoles,
    ddTariffs,
    truckingTrips,
    branchOffices,
    waTemplates,
    waRules,
    cargoManifests,
    firmDetails,
    companySeal,
    consolidationBoxes,
    agentTransactions,
    egmFilings,
    srrs,
    carrierRates,
    quotations,
    waOptOuts,
    quoteLaneTemplates,
    arrivalNoticeClauses,
    customerPartyLinks,
    exchangeRates,
    repositioningMoves,
    openingBalances,
    containerControlInvoices,
    deletedRecords,
    aiReads,
    aiSettings,
    cutoffSettings,
    rateSheetMappings,
    quoteMarginRules,
    moduleSwitches,
    tariffRates,
    customerRates,
    flowSettings,
  ]);

  // Back on the tab: send any audit rows still waiting, and pick up rows saved by colleagues.
  // Fix 10 A4: also pull the latest company snapshot — on tab focus and every 45s while the page is idle — so a
  // colleague's changes appear without a reload. "Idle" = nothing un-saved in this browser (no form mid-edit); the
  // pull is skipped otherwise and the normal save (with its stale-merge) carries this browser's work. The pull routes
  // through loadLatestWorkspaceRef('stale'), which overlays any local records, so it can never lose work.
  // Fix 11 B7: the pull never runs in a hidden tab (no download every 45 s for nobody); it runs at once when the tab
  // becomes visible again and when the browser comes back online. Every pull also refreshes the Users list (B2).
  useEffect(() => {
    if (!isAuthenticated || !isSupabaseConfigured) return;
    const isDemo = typeof window !== 'undefined' && localStorage.getItem('maps_demo_mode') === 'true';
    let last = 0;
    const pullWorkspaceIfIdle = () => {
      if (isDemo || isWorkspaceReloading()) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      if (savingWorkspaceRef.current || workspaceLoadingRef.current || syncQueueRef.current.busy) return;
      const tracker = syncTrackerRef.current;
      if (!tracker.loaded || getStoredWorkspaceOwner() !== OWNER_AT_MOUNT) return;
      if (!isCustomerLogin(currentUserRoleRef.current)) loadRosterRef.current().catch(() => {});
      // only when the page is quiescent — no un-saved local edits (R: never interrupt an open form)
      const sig = workspaceSignature(currentWorkspacePayload());
      if (tracker.changedSince(sig).length > 0) return;
      loadLatestWorkspaceRef.current('stale').catch(() => {});
    };
    const onFocus = () => {
      if (document.visibilityState === 'hidden' || Date.now() - last < 30_000) return;
      last = Date.now();
      loadAuditLogRef.current().catch(() => {});
      pullWorkspaceIfIdle();
    };
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      last = Date.now();
      loadAuditLogRef.current().catch(() => {});
      pullWorkspaceIfIdle();
    };
    const onOnline = () => {
      retryWorkspaceSave();
      pullWorkspaceIfIdle();
    };
    const onOffline = () => {
      if (saveStateRef.current.state !== 'saved') setWorkspaceSaveState({ state: 'unsaved', kind: 'offline', reason: saveProblemText('offline') });
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    const interval = window.setInterval(pullWorkspaceIfIdle, 45_000);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.clearInterval(interval);
    };
  }, [isAuthenticated]);

  // Fix 11 B8: closing or reloading the tab while something is not saved yet asks first
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (leavingRef.current || saveStateRef.current.state === 'saved' || isCustomerLogin(currentUserRoleRef.current)) return;
      e.preventDefault();
      e.returnValue = '';
      return '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  // Fix 11 B13: a full browser store is reported once (the company data itself is safe on the server)
  useEffect(() => {
    let shown = false;
    return onBrowserStorageFull(() => {
      if (shown) return;
      shown = true;
      showToast('warning', 'Browser storage full', BROWSER_STORAGE_FULL_MESSAGE);
    });
  }, []);
  /**
   * Fix 11 B5: an edit is saved only to a record that is still live. When a colleague deleted it (the delete reached
   * this browser through a pull), the person is told and nothing is changed. Old records whose id is their document
   * number are found by either.
   */
  const liveRecordOrRefuse = (key: string, id: string): boolean => {
    const want = String(id ?? '');
    const hit = (r: any) => r && (String(r.id) === want || [r.invoiceNumber, r.hblNumber, r.mblNumber, r.srrNumber, r.quoteNumber, r.doNumber]
      .some(v => v != null && String(v) === want));
    const list = key === 'oldQuotes' ? quotations : liveStateRef.current[key];
    if (Array.isArray(list) && list.some(hit)) return true;
    // not on screen yet (made a moment ago in the same action) is not a delete: only a deleted record is refused
    if (!(deletedRecordsRef.current[key] || []).some(hit)) return true;
    showToast('error', 'Deleted by a colleague', DELETED_BY_COLLEAGUE_MESSAGE);
    return false;
  };
  const guardLive = (key: string, fn: (...args: any[]) => any): any => (id: string, ...rest: any[]) => {
    if (!liveRecordOrRefuse(key, id)) return false;
    const r = fn(id, ...rest);
    return r === undefined ? true : r;
  };

  return (
    <AppContext.Provider
      value={{
        firmDetails,
        updateFirmDetails,
        currentUser,
        updateCurrentUser,
        switchUserRole,
        canSwitchRoles,
        users,
        updateUser,
        createUserWithLogin,
        resetUserPassword,
        createLoginForUser,
        changeUserEmail,
        changeUserRole,
        changeUserBranch,
        setUserActive,
        customRoles,
        ddTariffs,
        saveDdTariff,
        removeDdTariff,
        addCustomRole,
        updateCustomRole,
        deleteCustomRole,
        deleteUser,
        requestNewUser,
        approveUserRequest,
        rejectUserRequest,
        customPorts,
        addCustomPort,
        removeCustomPort,
        chargeMaster,
        addChargeMasterItem,
        addUsualCharges,
        updateChargeMasterItem: guardLive('chargeMaster', updateChargeMasterItem),
        deleteChargeMasterItem,
        restoreChargeMasterItem,
        archivedChargeMaster: (deletedRecords.chargeMaster || []) as ChargeMasterItem[],
        archivedExchangeRates: (deletedRecords.exchangeRates || []) as ExchangeRate[],
        updateExchangeRate,
        archiveExchangeRate,
        restoreExchangeRate,
        wipeDemoSeedData,
        companySeal,
        setCompanySeal,
        uploadCompanySeal,
        removeCompanySeal,
        isAuthenticated,
        isSessionHydrated,
        companyDataLoaded: workspaceEpoch > 0 || portalChecked || !supabase,
        authSession,
        setAuthSession,
        isPasswordRecovery,
        setIsPasswordRecovery,
        logout,
        theme,
        toggleTheme,
        universalSearch,
        setUniversalSearch,
        activeView,
        setActiveView,
        viewParam,
        setViewParam,
        shipments,
        refreshRoster: () => loadRosterRef.current(),
        workspaceSaveState,
        retryWorkspaceSave,
        dataNotice,
        dismissDataNotice,
        retryDataNotice,
        saveCompanyNow,
        retryUserSetup,
        addShipment,
        updateShipment: guardLive('shipments', updateShipment),
        deleteShipment,
        togglePinShipment,
        hbls,
        addHBL,
        updateHBL: guardLive('hbls', updateHBL),
        amendHBL,
        cancelHBL,
        ddInvoiceDraft,
        openDdInvoice,
        updateContainerDetails,
        closeDdInvoice,
        jobInvoiceDraft,
        openJobInvoice,
        closeJobInvoice,
        mbls,
        addMBL,
        updateMBL: guardLive('mbls', updateMBL),
        editMBL,
        cancelMBL,
        invoices,
        addInvoice,
        updateInvoice: guardLive('invoices', updateInvoice),
        recordPayment,
        reversePayment,
        cancelInvoice,
        createCreditNote,
        parties,
        addParty,
        updateParty: guardLive('parties', updateParty),
        mergeParties,
        getLinkedShipmentsForParty,
        softDeleteParty,
        restoreParty,
        carrierRates,
        quotations,
        agentTransactions,
        addAgentTransaction,
        reconcileTransaction,
        consolidationBoxes,
        setConsolidationBoxes,
        waOptOuts,
        setWaOptOuts,
        quoteLaneTemplates,
        setQuoteLaneTemplates,
        customerPartyLinks,
        setCustomerPartyLinks,
        aiSettings,
        updateAiSettings,
        aiReads,
        addAiRead,
        cutoffSettings,
        updateCutoffSettings,
        rateSheetMappings,
        saveRateSheetMapping,
        quoteMarginRules,
        updateQuoteMarginRules,
        moduleSwitches,
        flowSettings,
        setFlowSettings,
        customerRates,
        setCustomerRates,
        tariffRates,
        saveRateRow,
        archiveRateRow,
        restoreRateRow,
        importRateRows,
        copyLaneRates,
        saveRateRequest,
        sendRateRequestToHq,
        decideRateRequest,
        deleteRateRequest,
        linkJobToRateRequest,
        openBookingFromRateRequest,
        setRateApprovalNeeded,
        rateRequestToBooking,
        clearRateRequestToBooking,
        archivedTariffRates: (deletedRecords.tariffRates || []) as TariffRate[],
        archivedCustomerRates: (deletedRecords.customerRates || []) as CustomerRate[],
        setTariffRates,
        setModuleOn,
        logDrafts,
        markDraftOpened,
        portalPartyId,
        portalDsr,
        refreshWorkspace: () => loadLatestWorkspaceRef.current('load'),
        exchangeRates,
        addExchangeRates,
        repositioningMoves,
        addRepositioningMove,
        removeRepositioningMove,
        completeRepositioningMove,
        openingBalances,
        importRecords,
        documents,
        addDocument,
        removeDocument,
        updateDocument: guardLive('documents', updateDocument),
        communications,
        sendMessage,
        auditLogs,
        loadJobHistory,
        addAuditLog,
        loadFullAuditLog,
        toasts,
        showToast,
        removeToast,
        activePrintDoc,
        setActivePrintDoc,
        quoteToBookingDraft,
        setQuoteToBookingDraft,
        jobToRepeat,
        setJobToRepeat,
        openBookingFromQuote,
        reportVesselDelay,
        automationHistory,
        managedContainers,
        updateContainerStage,
        recordContainerEir,
        addContainer,
        sendContainerWhatsAppAlert,
        saveCfsChargeToShipment,
        containerControlInvoices,
        markContainerInvoicePaid,
        customerLedgers,
        deliveryOrders,
        addDeliveryOrder,
        updateDeliveryOrder: guardLive('deliveryOrders', updateDeliveryOrder),
        requestDoGateOverride,
        srrs,
        density,
        toggleDensity,
        egmFilings,
        setEgmFilings,
        igmRecords,
        addIgmRecord,
        updateIgmConsignment: guardLive('igmRecords', updateIgmConsignment),
        setIgmFile,
        sendIgmArrivalNotices,
        shippingInstructions,
        addShippingInstruction,
        updateShippingInstruction: guardLive('shippingInstructions', updateShippingInstruction),
        convertSiToHblDraft,
        salesQuotations,
        addSalesQuotation,
        updateSalesQuotation: guardLive('salesQuotations', updateSalesQuotation),
        chaJobs,
        addChaJob,
        updateChaJob: guardLive('chaJobs', updateChaJob),
        recordJobLeo,
        recordEgmFiled,
        truckingTrips,
        branchOffices,
        waTemplates,
        waRules,
        cargoManifests,
        saveManifestOverride,
        saveWaTemplate,
        resetWaTemplate,
        setWaRule,
        addBranchOffice,
        updateBranchOffice,
        setBranchOfficeActive,
        addTruckingTrip,
        updateTruckingTrip: guardLive('truckingTrips', updateTruckingTrip),
        advanceTruckingTrip,
        setTripPod,
        dgShipments,
        addDgShipment,
        updateDgShipment: guardLive('dgShipments', updateDgShipment),
        approvalRequests,
        createApprovalRequest,
        decideApprovalRequest,
        approvalRules,
        rollShipment,
        vgmDeclarations,
        addVgmDeclaration,
        updateVgmDeclaration: guardLive('vgmDeclarations', updateVgmDeclaration),
        vendorBills,
        addVendorBill,
        updateVendorBill: guardLive('vendorBills', updateVendorBill),
        recordVendorPayment: guardLive('vendorBills', recordVendorPayment),
        reverseVendorPayment: guardLive('vendorBills', reverseVendorPayment),
        approveVendorBill: guardLive('vendorBills', approveVendorBill),
        disputeVendorBill: guardLive('vendorBills', disputeVendorBill),
        cancelVendorBill: guardLive('vendorBills', cancelVendorBill),
        deleteVendorBill,
        numberingConfig,
        updateNumberingConfig,
        requestDocNumber,
        previewDocNumber,
        ensureNumberingPrefix,
        getCompanyPrefix,
        suggestedIgmJobs: suggestedIgmJobList as Shipment[],
        addSuggestedIgmLine,
        suggestedSailings: suggestedSailingList,
        addSuggestedSailing,
        sailings,
        selectedSailingId,
        setSelectedSailingId,
        addSailing,
        updateSailing: guardLive('sailings', updateSailing),
        undoStatusChange,
        arrivalNotices,
        addArrivalNotice,
        updateArrivalNotice: guardLive('arrivalNotices', updateArrivalNotice),
        dispatchArrivalNotice,
        arrivalNoticeClauses,
        updateArrivalNoticeClauses
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
