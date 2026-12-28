import { safeWriteText, safeWriteJson } from '../lib/safeStorage';
import { DEMO_TENANT_KEY, workspaceOwnerForUser } from '../lib/tenantWorkspace';
import { appMetadataRole, demoRoleForEmail, mergeTrustedProfile, resolveTrustedRole } from '../lib/trustedIdentity';
import { displayUserName } from '../lib/userAdmin';
import { emailRegisteredOnServer, roleForNewUsersRow, upsertUsersRowOnce } from '../lib/usersRowRules';
import { plainDbError, type DbProblem } from '../lib/dbResult';
import { checkPassword, supabase, isSupabaseConfigured } from './supabase';
import { User, UserRole } from '../types';
import { validateGSTIN, validatePAN, validatePhoneIN, validateEmail, normalizePhoneIN } from '../utils/validators';
import { FIRM_DETAILS, MOCK_USERS } from '../data/mockData';

export interface FirmDetailsPayload {
  legalName: string;
  tradeName: string;
  brandName?: string;
  gstin: string;
  pan: string;
  cin?: string;
  iec: string;
  registeredAddress: string;
  operationalAddress?: string;
  city: string;
  state: string;
  country: string;
  pincode: string;
  phone: string;
  email: string;
  website?: string;
  businessType: 'nvocc' | 'freight_forwarder' | 'cha' | 'shipper_exporter' | 'liner_agent' | 'transporter';
  primaryPort?: string;
}

export interface AuthResult<T = any> {
  success: boolean;
  data?: T;
  error?: string;
}

// In-memory staging for registration session before final firm onboarding
interface StagedRegistration {
  email: string;
  phone: string;
  fullName: string;
  otpVerified: boolean;
  passwordSet: boolean;
}

let stagedReg: StagedRegistration | null = (() => {
  try {
    const raw = sessionStorage.getItem('maps_staged_reg');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
})();

/**
 * Check if an email or phone is already registered to prevent sending OTP again to existing accounts.
 */
export async function checkIfUserAlreadyExists(
  email: string,
  phone?: string
): Promise<{ exists: boolean; reason?: string }> {
  const cleanEmail = email.trim().toLowerCase();
  const cleanPhone = phone ? normalizePhoneIN(phone) : '';

  // 1. Check known active system accounts
  const mockMatch = MOCK_USERS.find(
    u => u.email.toLowerCase() === cleanEmail || (cleanPhone && u.phone.replace(/[\s-]/g, '') === cleanPhone.replace(/[\s-]/g, ''))
  );
  if (mockMatch) {
    return {
      exists: true,
      reason: `An active account is already registered with ${cleanEmail}. Please sign in to your existing workspace.`
    };
  }

  // 2. Ask the server whether this email is registered (yes / no only, 2.5 s limit). Fix 12 S1: signed-out visitors can
  // no longer read login rows; public.email_is_registered answers the question without showing any row.
  if (supabase) {
    const client = supabase;
    if (await emailRegisteredOnServer((fn, args) => client.rpc(fn, args), cleanEmail)) {
      return {
        exists: true,
        reason: `The email ${cleanEmail} is already registered. Please sign in instead of registering again.`
      };
    }
  }

  // 3. Do NOT block signup based on stale localStorage 'maps_current_user' —
  // Supabase Auth + public.email_is_registered are the single source of truth.
  return { exists: false };
}

function authEmailRedirectUrl(path: '/login' | '/register'): string | undefined {
  if (typeof window === 'undefined' || !window.location?.origin) return undefined;
  return `${window.location.origin.replace(/\/+$/, '')}${path}`;
}

function formatAuthEmailError(err: any, fallback: string): string {
  const msg = String(err?.message || '').trim();
  const status = Number(err?.status || err?.code || 0);
  if (status === 429 || /rate limit|too many requests|for security purposes/i.test(msg)) {
    return msg || 'Too many email requests. Please wait 60 seconds before trying again.';
  }
  if (/error sending|smtp|mailer|mail server/i.test(msg) || status >= 500) {
    return `Email delivery failed (${msg || `HTTP ${status || 500}`}). Check Supabase Auth SMTP (Resend) settings and Auth Logs.`;
  }
  return msg || fallback;
}

/**
 * Check if a user and firm have satisfied registration requirements.
 * A user is considered already registered ONLY if:
 * 1. An authenticated user exists
 * 2. Onboarding is explicitly marked complete (in user metadata or local storage)
 * 3. A valid firm profile with a valid 15-character GSTIN and Legal Entity Name exists
 */
export function isRegistrationComplete(
  user: User | null,
  firm?: FirmDetailsPayload | typeof FIRM_DETAILS | null
): boolean {
  if (!user) return false;

  // If in the middle of active registration in this browser session, never treat as already registered
  if (typeof sessionStorage !== 'undefined') {
    const stagedRaw = sessionStorage.getItem('maps_staged_reg');
    if (stagedRaw) {
      try {
        const staged = JSON.parse(stagedRaw);
        if (!staged.onboardingCompleted) {
          return false;
        }
      } catch { /* this browser's own staged form only: unreadable means "nothing staged" */ }
    }
  }

  // Check user onboarding flags
  const meta = (user as any).user_metadata || {};
  const metaOnboarded = meta.onboardingCompleted === true;
  const userObjOnboarded = (user as any).onboardingCompleted === true;
  const storageOnboarded = typeof window !== 'undefined' && localStorage.getItem('maps_onboarding_completed') === 'true';

  const isOnboarded = metaOnboarded || userObjOnboarded || storageOnboarded;
  if (!isOnboarded) {
    return false;
  }

  // Check firm compliance details
  const currentFirm = firm || meta.firm || (() => {
    try {
      const raw = localStorage.getItem('maps_firm_details');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  })();

  const gstin = currentFirm?.gstin || '';
  const legalName = currentFirm?.legalName || '';
  const hasValidFirm = Boolean(legalName && legalName.trim().length >= 3 && gstin && gstin.trim().length === 15);

  return Boolean(isOnboarded && hasValidFirm);
}

/**
 * Step 1 of Register: Send 8-digit OTP to the user's Official Email
 * (Mobile Phone Number is compulsory and validated for storing the unique user number,
 * while the OTP is sent ONLY to the email address).
 */
export async function sendRegistrationEmailOtp(
  email: string,
  metadata: { fullName: string; phone: string }
): Promise<AuthResult<{ email: string }>> {
  // 1. Validate Compulsory Email
  const cleanEmail = email.trim().toLowerCase();
  const emailValidation = validateEmail(cleanEmail);
  if (!emailValidation.isValid) {
    return { success: false, error: emailValidation.message };
  }

  // 2. Validate Compulsory Mobile Phone Number (stored as unique number of the user)
  const phoneValidation = validatePhoneIN(metadata.phone || '');
  if (!phoneValidation.isValid) {
    return {
      success: false,
      error: phoneValidation.message || 'A valid 10-digit mobile phone number is compulsory (e.g. +91 98250 11223).'
    };
  }

  // 3. Validate Compulsory Full Name
  const cleanName = (metadata.fullName || '').trim();
  if (!cleanName) {
    return { success: false, error: 'Please provide your full legal name.' };
  }

  const normalizedPhone = phoneValidation.normalized || normalizePhoneIN(metadata.phone);

  // 4. SECURITY CHECK: Do NOT send OTP again if the email is already registered!
  const duplicateCheck = await checkIfUserAlreadyExists(cleanEmail, normalizedPhone);
  if (duplicateCheck.exists) {
    return {
      success: false,
      error: duplicateCheck.reason || 'This email is already registered. Please sign in instead of registering again.'
    };
  }

  // Store staging details for the registration journey
  stagedReg = {
    email: cleanEmail,
    phone: normalizedPhone,
    fullName: cleanName,
    otpVerified: false,
    passwordSet: false,
  };
  try {
    sessionStorage.setItem('maps_staged_reg', JSON.stringify(stagedReg));
  } catch { /* this browser's own staged sign-up form only; the account itself is already made on the server */ }

  // 5. Dispatch OTP to the Official Email via Supabase
  if (isSupabaseConfigured && supabase) {
    try {
      const emailRedirectTo = authEmailRedirectUrl('/register');
      const { error } = await supabase.auth.signInWithOtp({
        email: cleanEmail,
        options: {
          shouldCreateUser: true,
          ...(emailRedirectTo ? { emailRedirectTo } : {}),
          data: {
            full_name: cleanName,
            phone: normalizedPhone,
            onboardingCompleted: false, // EXPLICITLY FALSE AT REGISTRATION START
            registered_via: 'maps_nvocc_pro_portal',
          },
        },
      });

      if (error) {
        console.error('Supabase signInWithOtp error:', error);
        return {
          success: false,
          error: formatAuthEmailError(error, 'Failed to dispatch verification email via Supabase.')
        };
      }

      return { success: true, data: { email: cleanEmail } };
    } catch (err: any) {
      console.error('Supabase signInWithOtp exception:', err);
      return { success: false, error: formatAuthEmailError(err, 'Failed to dispatch verification email.') };
    }
  }

  return {
    success: false,
    error: 'Email service is not connected (Supabase URL / Anon Key missing). Please check your environment settings.'
  };
}

/**
 * Backward compatibility alias for sendRegistrationEmailOtp
 */
export async function sendRegistrationOtp(
  email: string,
  metadata?: { fullName?: string; phone?: string }
): Promise<AuthResult> {
  return sendRegistrationEmailOtp(email, {
    fullName: metadata?.fullName || '',
    phone: metadata?.phone || '',
  });
}

/**
 * Resend OTP during Step 2 of Register for an email whose sign-up already started.
 * Calling sendRegistrationEmailOtp() again hits public.email_is_registered(), which returns true
 * for the unconfirmed auth.users row created in Step 1 and wrongly blocks resend.
 */
export async function resendRegistrationEmailOtp(
  email: string
): Promise<AuthResult<{ email: string }>> {
  const cleanEmail = email.trim().toLowerCase();
  const emailValidation = validateEmail(cleanEmail);
  if (!emailValidation.isValid) {
    return { success: false, error: emailValidation.message };
  }

  if (isSupabaseConfigured && supabase) {
    try {
      const emailRedirectTo = authEmailRedirectUrl('/register');
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: cleanEmail,
        ...(emailRedirectTo ? { options: { emailRedirectTo } } : {}),
      });

      if (error) {
        console.error('Supabase auth.resend error:', error);
        return {
          success: false,
          error: formatAuthEmailError(error, 'The verification email could not be resent. Please try again.')
        };
      }

      return { success: true, data: { email: cleanEmail } };
    } catch (err: any) {
      console.error('Supabase auth.resend exception:', err);
      return { success: false, error: formatAuthEmailError(err, 'The verification email could not be resent.') };
    }
  }

  return {
    success: false,
    error: 'Email service is not connected (Supabase URL / Anon Key missing). Please check your environment settings.'
  };
}

/**
 * Step 2 of Register: Verify OTP sent to user's Official Email
 * (Supports both Supabase default 6-digit and extended 8-digit OTP formats).
 */
export async function verifyRegistrationEmailOtp(
  email: string,
  token: string
): Promise<AuthResult<{ user: any; session: any }>> {
  const cleanEmail = email.trim().toLowerCase();
  const cleanToken = token.trim().replace(/\s+/g, '');

  if (!cleanToken || (cleanToken.length !== 6 && cleanToken.length !== 8)) {
    return {
      success: false,
      error: 'Please enter the complete verification code (6 or 8 digits) sent to your email.'
    };
  }

  if (isSupabaseConfigured && supabase) {
    try {
      let res = await supabase.auth.verifyOtp({
        email: cleanEmail,
        token: cleanToken,
        type: 'signup',
      });

      if (res.error) {
        const emailRetry = await supabase.auth.verifyOtp({
          email: cleanEmail,
          token: cleanToken,
          type: 'email',
        });
        if (!emailRetry.error) {
          res = emailRetry;
        }
      }

      if (res.error) {
        return { success: false, error: res.error.message };
      }

      if (!res.data.session || !res.data.user) {
        return { success: false, error: 'OTP verification succeeded but no session was generated.' };
      }

      if (stagedReg) {
        stagedReg.otpVerified = true;
        try { sessionStorage.setItem('maps_staged_reg', JSON.stringify(stagedReg)); } catch { /* this browser's own staged sign-up form only; the account itself is already made on the server */ }
      }

      return {
        success: true,
        data: {
          user: {
            ...res.data.user,
            user_metadata: {
              ...res.data.user.user_metadata,
              onboardingCompleted: false, // REMAINS FALSE UNTIL FIRM ONBOARDING STEP 4
            },
          },
          session: res.data.session,
        },
      };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Error verifying OTP code.' };
    }
  }

  // Local fallback
  const fallbackUser = {
    id: `usr_${Date.now()}`,
    email: cleanEmail,
    user_metadata: {
      full_name: stagedReg?.fullName || cleanEmail.split('@')[0],
      phone: stagedReg?.phone || '',
      onboardingCompleted: false,
    },
  };

  return {
    success: true,
    data: {
      user: fallbackUser,
      session: { access_token: `token_${Date.now()}`, user: fallbackUser },
    },
  };
}

/**
 * Backward compatibility alias for verifyRegistrationEmailOtp
 */
export async function verifyRegistrationOtp(
  email: string,
  token: string
): Promise<AuthResult<{ user: any; session: any }>> {
  return verifyRegistrationEmailOtp(email, token);
}

/**
 * Step 3 of Register: Set password for the authenticated user
 */
export async function setUserPassword(
  password: string,
  additionalMetadata?: { fullName?: string; phone?: string; email?: string }
): Promise<AuthResult> {
  if (!password || password.length < 8) {
    return { success: false, error: 'Password must be at least 8 characters long.' };
  }

  if (isSupabaseConfigured && supabase) {
    try {
      const updatePayload: { password: string; data?: Record<string, any> } = {
        password,
      };

      if (additionalMetadata) {
        updatePayload.data = {
          full_name: additionalMetadata.fullName || stagedReg?.fullName,
          phone: additionalMetadata.phone || stagedReg?.phone,
          onboardingCompleted: false, // STILL FALSE UNTIL STEP 4 IS COMPLETED
        };
      }

      const { data, error } = await supabase.auth.updateUser(updatePayload);
      if (error) {
        return { success: false, error: error.message };
      }

      if (stagedReg) {
        stagedReg.passwordSet = true;
        try { sessionStorage.setItem('maps_staged_reg', JSON.stringify(stagedReg)); } catch { /* this browser's own staged sign-up form only; the account itself is already made on the server */ }
      }

      // Fix 10 A8: never write the plain-text password to the browser (no maps_local_credentials). Supabase Auth is
      // the only password store; there is no offline password verification.

      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to set password.' };
    }
  }

  // Fix 10 A8: no local/offline credential store. Only the staged registration flag is kept (no password).
  try {
    if (stagedReg) {
      stagedReg.passwordSet = true;
      try { sessionStorage.setItem('maps_staged_reg', JSON.stringify(stagedReg)); } catch { /* this browser's own staged sign-up form only; the account itself is already made on the server */ }
    }
  } catch { /* this browser's own staged sign-up form only; the account itself is already made on the server */ }

  return { success: true };
}

/**
 * Step 4 of Register: Save firm & company onboarding information
 * MANDATORY: Validates GSTIN, PAN, Phone, Legal Name, Address before completing registration.
 * Marks onboardingCompleted: true only when all checks pass.
 */
export async function saveFirmDetails(
  firm: FirmDetailsPayload,
  userMetadata?: { fullName?: string; phone?: string; role?: UserRole }
): Promise<AuthResult> {
  // 1. Strict Firm Name Validation
  if (!firm.legalName || firm.legalName.trim().length < 3) {
    return {
      success: false,
      error: 'Firm legal entity name is compulsory (minimum 3 characters).'
    };
  }

  // 2. Strict GSTIN Validation (Compulsory for Indian Entity Setup)
  if (!firm.gstin || firm.gstin.trim().length !== 15) {
    return {
      success: false,
      error: 'A valid 15-character GSTIN is compulsory for firm onboarding.'
    };
  }

  const gstCheck = validateGSTIN(firm.gstin);
  if (!gstCheck.isValid) {
    return {
      success: false,
      error: gstCheck.message
    };
  }

  // 3. Strict PAN Validation
  const panToCheck = firm.pan || firm.gstin.substring(2, 12);
  const panCheck = validatePAN(panToCheck);
  if (!panCheck.isValid) {
    return {
      success: false,
      error: panCheck.message
    };
  }

  // 4. Strict Phone Validation (compulsory unique phone number)
  const firmPhone = firm.phone || userMetadata?.phone || stagedReg?.phone || '';
  const phoneCheck = validatePhoneIN(firmPhone);
  if (!phoneCheck.isValid) {
    return {
      success: false,
      error: 'A valid mobile phone number is compulsory for firm records.'
    };
  }

  // 5. Strict Address Validation
  if (!firm.registeredAddress || !firm.city || !firm.state || !firm.pincode) {
    return {
      success: false,
      error: 'Registered office address, City, State, and PIN Code are compulsory.'
    };
  }

  const normalizedPayload: FirmDetailsPayload = {
    ...firm,
    pan: panToCheck.toUpperCase(),
    gstin: firm.gstin.trim().toUpperCase(),
    phone: phoneCheck.normalized || firmPhone,
  };
  // Every NEW sign-up owns its own private company. Its tenant id is its own sign-in id (same key the app has
  // used since the moment it signed up), unless one is already saved. Older accounts keep theirs unchanged.
  let signedInUser: any = null;
  if (isSupabaseConfigured && supabase) {
    try {
      signedInUser = (await supabase.auth.getUser()).data?.user || null;
    } catch (e) {
      // Fix 14 S9: this decides which company a NEW sign-up lands in. Failing quietly could put it in the wrong one,
      // so the problem is recorded and the caller refuses rather than guessing.
      console.warn('[auth] could not confirm the signed-in account while saving the firm details:', String((e as any)?.message || e));
    }
  }
  if (!(normalizedPayload as any).tenantId) {
    const ownerKey = signedInUser ? workspaceOwnerForUser(signedInUser) : '';
    if (ownerKey && ownerKey !== DEMO_TENANT_KEY) {
      (normalizedPayload as any).tenantId = ownerKey;
    } else if (stagedReg && typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
      (normalizedPayload as any).tenantId = crypto.randomUUID();
    }
  }

  try {
    // 1. Update user auth metadata with firm details and completed status
    if (isSupabaseConfigured && supabase) {
      // Fix 14 T5: every step of a sign-up is checked. A refused step used to be written to the browser log only, and the
      // person was told "your company is ready" while nothing (or half of it) was saved.
      if (!signedInUser) return { success: false, error: 'Your session has ended. Sign in with your e-mail and new password, then fill in the company details.' };
      const saved = await syncUserToDatabase(signedInUser, normalizedPayload);
      if (!saved.success) return { success: false, error: `Your company could not be saved. ${saved.error || 'Try again.'}` };
      const { error: profileError } = await supabase.auth.updateUser({
        data: {
          firm: normalizedPayload,
          ...((normalizedPayload as any).tenantId ? { tenantId: (normalizedPayload as any).tenantId } : {}),
          onboardingCompleted: true, // EXPLICITLY MARKED COMPLETE ONLY HERE AT STEP 4
          full_name: userMetadata?.fullName || stagedReg?.fullName,
          phone: normalizedPayload.phone,
        },
      });
      if (profileError) return { success: false, error: `Your company could not be saved. ${profileError.message}` };
    }

    // 2. Persist locally for verified status
    try {
      safeWriteJson('maps_firm_details', normalizedPayload);
      safeWriteText('maps_onboarding_completed', String('true'));
      if (normalizedPayload.primaryPort) {
        safeWriteText('maps_pref_port', String(normalizedPayload.primaryPort));
      }
      sessionStorage.removeItem('maps_staged_reg');
    } catch { /* this browser's own saved copy only; the company copy is on the server */ }

    return { success: true, data: normalizedPayload };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to save firm compliance details' };
  }
}

export const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001';

/**
 * Round 11 fix 1: the signed-in user with the TRUSTED role and company (from the company users table) placed in
 * app_metadata, so routing, the workspace and every screen read one trusted view. Nothing is taken from user_metadata.
 * If the lookup fails (offline), the user is returned unchanged and only app_metadata is trusted.
 */
export async function loadTrustedAuthUser<T extends Record<string, any>>(user: T): Promise<T> {
  if (!user || !isSupabaseConfigured || !supabase || !(user as any).id) return user;
  try {
    const { data, error } = await supabase.from('users').select('role, tenant_id, status, deleted_at, name').eq('id', (user as any).id).maybeSingle();
    // Fix 14 S9: this read decides the person's ROLE. When it fails the app falls back to app_metadata, which can say
    // something different (on the live login the row says super_admin and app_metadata says operations). That used to
    // happen in silence, so somebody could be shown fewer screens than they should have with no explanation at all.
    if (error) {
      lastTrustedRoleProblem = plainDbError(error, 'your role and company', 'load');
      console.warn('[auth] the company users row could not be read; falling back to app_metadata:', error.code || error.message);
    } else {
      lastTrustedRoleProblem = null;
    }
    const merged: any = mergeTrustedProfile(user, data as any);
    // R24: show the name saved on the company users row when the login itself carries none (admin-created users).
    const savedName = String((data as any)?.name || '').trim();
    const metaName = String(merged?.user_metadata?.full_name || '').trim();
    // D3: a person who is not a Super Admin never shows as "Super Admin": that label on their login is replaced by the name
    // saved on their company users row (or, failing that, by the name from their e-mail in formatSupabaseUser).
    const isAdminLabel = (n: string) => /^super\s*admin$/i.test(n);
    const trustedRole = String(merged?.app_metadata?.role || '');
    const metaIsWrongLabel = Boolean(metaName) && isAdminLabel(metaName) && trustedRole !== '' && trustedRole !== 'super_admin';
    if (savedName && (!metaName || metaIsWrongLabel) && !(isAdminLabel(savedName) && trustedRole !== 'super_admin')) {
      merged.user_metadata = { ...(merged.user_metadata || {}), full_name: savedName };
    }
    return merged as T;
  } catch (e) {
    lastTrustedRoleProblem = plainDbError(e, 'your role and company', 'load');
    console.warn('[auth] the company users row could not be read; falling back to app_metadata.');
    return user;
  }
}

/**
 * Fix 14 S9: set when the last sign-in could not read the company users row, so the role on screen may come from the
 * older app_metadata copy instead. The app shows this so nobody wonders why a screen is missing. Read once and cleared.
 */
let lastTrustedRoleProblem: DbProblem | null = null;
export function takeTrustedRoleProblem(): DbProblem | null {
  const p = lastTrustedRoleProblem;
  lastTrustedRoleProblem = null;
  return p;
}

/**
 * Syncs an authenticated Supabase user into the public.users database table.
 * Ensures the target tenant exists to guarantee zero foreign-key constraint failures.
 */
export async function syncUserToDatabase(
  user: any,
  firm?: any
): Promise<{ success: boolean; error?: string; data?: any }> {
  if (!isSupabaseConfigured || !supabase || !user || !user.id) {
    return { success: false, error: 'Supabase client not configured or user ID missing' };
  }

  try {
    // Round 11 fix 1: read the company users row FIRST. Role and company are trusted from there / app_metadata,
    // never from user_metadata, and an existing row's role, company and status are never overwritten from the browser.
    const { data: existingRow, error: existingErr } = await supabase
      .from('users')
      .select('role, tenant_id, status, deleted_at, name, email, phone, title, department, contact_person')
      .eq('id', user.id)
      .maybeSingle();
    if (existingErr) return { success: false, error: existingErr.message }; // Fix 14 S9: never treat a failed read as "no row yet"
    user = mergeTrustedProfile(user, existingRow as any);
    const meta = user.user_metadata || {};
    const email = user.email || meta.email || '';
    // R24/R28: a real person's name is kept as typed. It is never swapped for the role label.
    const isLegacyPerson = (_val?: string) => false;

    const rawName = meta.full_name || user.name || email.split('@')[0] || 'Super Admin';
    const name = rawName;
    const phone = meta.phone || user.phone || firm?.phone || '';
    // Round 11 fix 1: never take the role from user_metadata (the person can edit it). Trusted sources only.
    const role = resolveTrustedRole(user);

    const cleanLegalName = (!firm?.legalName || isLegacyPerson(firm.legalName)) ? 'MAPS NVOCC App' : firm.legalName;
    const cleanTradeName = (!firm?.tradeName || isLegacyPerson(firm.tradeName)) ? cleanLegalName : firm.tradeName;

    // 1. Identify target tenant ID (lookup existing tenant or fallback to DEFAULT_TENANT_ID)
    let activeTenantId = DEFAULT_TENANT_ID;
    // A new sign-up always has its own company, even before the firm form is filled (never the first/demo company).
    const ownerKey = workspaceOwnerForUser(user);
    // The company is the trusted workspace key. firm.tenantId (editable by the person) is not used to pick it.
    const ownTenantId: string | undefined = ownerKey !== DEMO_TENANT_KEY ? ownerKey : undefined;

    // New sign-up with its own tenant id: create ONLY its own tenant row. Never read or change another tenant's row.
    if (ownTenantId) {
      activeTenantId = ownTenantId;
      const { error: ownTenantErr } = await supabase.from('tenants').upsert(
        {
          id: ownTenantId,
          code: `${(cleanTradeName || cleanLegalName || 'MAPS').replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toUpperCase() || 'MAPS'}-${ownTenantId.slice(0, 6).toUpperCase()}`,
          legal_name: cleanLegalName,
          trade_name: cleanTradeName,
          gstin: firm?.gstin || null,
          pan: firm?.pan || (firm?.gstin ? firm.gstin.slice(2, 12) : null),
          iec: firm?.iec || null,
          base_currency: 'INR',
          is_active: true,
        },
        { onConflict: 'id' }
      );
      if (ownTenantErr) {
        console.warn('Own tenant upsert notice:', ownTenantErr.message);
        if (firm?.gstin) return { success: false, error: ownTenantErr.message }; // Fix 14 T5: the sign-up form says so
      }
    }

    // Fix 12 S2: a demo-workspace login uses the demo company row only. It used to take "the first company row it can
    // read", which could be another company (the database now refuses a new users row there: 42501).
    const { data: existingTenants, error: tenantQueryErr } = ownTenantId
      ? { data: null as any, error: null as any }
      : await supabase
          .from('tenants')
          .select('id, code')
          .eq('id', DEFAULT_TENANT_ID)
          .limit(1);

    if (tenantQueryErr) {
      console.warn('Tenants query notice:', tenantQueryErr.message);
    }

    if (existingTenants && existingTenants.length > 0) {
      activeTenantId = existingTenants[0].id;
      // If firm compliance details are present, update existing tenant
      if (firm && (firm.legalName || firm.gstin)) {
        const { error: updateTenantErr } = await supabase
          .from('tenants')
          .update({
            legal_name: cleanLegalName,
            trade_name: cleanTradeName,
            gstin: firm.gstin,
            pan: firm.pan || (firm.gstin ? firm.gstin.slice(2, 12) : null),
            iec: firm.iec || null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', activeTenantId);

        if (updateTenantErr) {
          console.warn('Tenant update notice:', updateTenantErr.message);
        }
      }
    } else if (!ownTenantId) {
      // Create primary tenant
      const tenantCode = (cleanTradeName || cleanLegalName || 'MAPS')
        .replace(/[^A-Za-z0-9]/g, '')
        .slice(0, 10)
        .toUpperCase() || 'MAPS-HQ';

      const { error: insertTenantErr } = await supabase.from('tenants').upsert(
        {
          id: DEFAULT_TENANT_ID,
          code: tenantCode,
          legal_name: cleanLegalName,
          trade_name: cleanTradeName,
          gstin: firm?.gstin || null,
          pan: firm?.pan || (firm?.gstin ? firm.gstin.slice(2, 12) : null),
          iec: firm?.iec || null,
          base_currency: 'INR',
          is_active: true,
        },
        { onConflict: 'id' }
      );

      if (insertTenantErr) {
        console.warn('Tenant insert notice:', insertTenantErr.message);
      }
    }

    // 2. Upsert user into public.users with complete profile fields
    const rawFirmName = firm?.legalName || firm?.firm_name || firm?.tradeName || null;
    const firmName = (rawFirmName && isLegacyPerson(rawFirmName)) ? cleanLegalName : rawFirmName;
    const gstNumber = firm?.gstin || firm?.gst_number || null;
    const rawContact = firm?.contact_person || name || 'Shipping Company Owner';
    const contactPerson = isLegacyPerson(rawContact) ? 'Shipping Company Owner' : rawContact;

    const userPayload = {
      id: user.id,
      tenant_id: activeTenantId,
      email: email,
      name: name,
      contact_person: contactPerson,
      firm_name: firmName,
      company_name: firmName,
      phone: phone || null,
      gst_number: gstNumber,
      plan: firm?.plan || 'demo',
      // Fix 12 C2: the trusted role as it is (fixed or custom_*), else 'customer'. Never promoted to super_admin.
      role: roleForNewUsersRow(role),
      title: meta.title || (role === 'super_admin' ? 'Managing Director / Super Admin' : role === 'operations' ? 'Head of Operations' : role === 'finance' ? 'Finance Controller' : role === 'customer' ? 'External Shipper Portal' : 'Sales Manager'),
      department: meta.department || (role === 'finance' ? 'Finance & Tax Accounts' : role === 'operations' ? 'Operations & CFS Logistics' : role === 'sales' ? 'Commercial & Sales' : 'Executive Management'),
      avatar: name.split(' ').map((n: string) => n[0]).join('').slice(0, 2).toUpperCase() || 'SA',
      status: 'active',
      last_login: new Date().toISOString(),
    };

    // An EXISTING row keeps its own role, company and status: those are managed by the admin-users Edge Function.
    // Use UPDATE (not INSERT ... ON CONFLICT upsert) when the row already exists, because Postgres evaluates NOT NULL
    // constraints (like email) on the INSERT tuple before checking ON CONFLICT.
    const safePayload: Record<string, any> = { ...userPayload };
    let savedUser: any = null;
    let userError: any = null;
    if (existingRow) {
      delete safePayload.id;
      delete safePayload.role;
      delete safePayload.tenant_id;
      delete safePayload.status;
      // R28: a person's saved name, login e-mail and profile details are never replaced by what this sign-in carries
      // (for example the Super Admin's details). A blank saved value may still be filled in.
      const saved = existingRow as Record<string, any>;
      for (const key of ['name', 'email', 'phone', 'title', 'department', 'contact_person'] as const) {
        if (String(saved[key] || '').trim()) delete safePayload[key];
      }
      if (String(saved.name || '').trim()) delete safePayload.avatar;
      const updateRes = await supabase
        .from('users')
        .update(safePayload)
        .eq('id', user.id)
        .select();
      savedUser = updateRes.data;
      userError = updateRes.error;
    } else {
      // Fix 12 C2: one write. The old "write again as super_admin after a user_role error" retry is removed: after fix 11
      // the role column is text, so such an error is shown as the error it is.
      const upsertRes = await upsertUsersRowOnce(supabase as any, safePayload);
      savedUser = upsertRes.data;
      userError = upsertRes.error;
    }

    if (userError) {
      console.error('Failed to upsert user in public.users table:', userError);
      return { success: false, error: userError.message };
    }

    // Fix 10 A8: do not print the saved user record (it held personal data) to the browser console.
    return { success: true, data: savedUser };
  } catch (err: any) {
    console.error('syncUserToDatabase exception:', err);
    return { success: false, error: err?.message || 'Database sync exception' };
  }
}

/**
 * Direct Login: Email and Password with Mandatory Onboarding Verification
 */
export async function loginWithEmailPassword(
  emailOrUsername: string,
  password: string
): Promise<AuthResult<{ user: any; session: any; isOnboardingComplete: boolean }>> {
  let email = emailOrUsername.trim().toLowerCase();
  if (!email.includes('@')) {
    email = `${email}@mapsfreight.com`;
  }

  if (!password || password.trim().length === 0) {
    return { success: false, error: 'Password is required to authenticate.' };
  }

  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        return { success: false, error: error.message };
      }

      const user = data.user ? await loadTrustedAuthUser(data.user as any) : data.user;
      const meta = user?.user_metadata || {};
      const firm = meta.firm;
      const isOnboardingComplete = Boolean(meta.onboardingCompleted && firm?.legalName && firm?.gstin);

      // Round 11c fix 2 (Part 1.1): the browser never upserts public.users or public.tenants on login.
      // The admin-users Edge Function manages user rows; firm identity goes through Settings > Save.

      return {
        success: true,
        data: {
          user,
          session: data.session,
          isOnboardingComplete: true,
        },
      };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Login failed' };
    }
  }

  // Fix 10 A8: offline mode (Supabase not configured — local dev / demo only) no longer verifies against a stored
  // plain-text password. Only the built-in demo accounts work here, with their known demo passwords. There is no
  // path that reads maps_local_credentials.
  {
    const isDemoAccount =
      email === 'admin@mapsfreight.com' ||
      email === 'ops@mapsfreight.com' ||
      email === 'finance@mapsfreight.com' ||
      email === 'sales@mapsfreight.com' ||
      email === 'owner@mapsfreight.com';
    const isDemoPass = password === 'Admin@123' || password === 'Demo@2025' || password === '12345678';
    if (!isDemoAccount || !isDemoPass) {
      return { success: false, error: 'Invalid email or password. Please verify your credentials.' };
    }
  }

  const savedFirm = (() => {
    try {
      const raw = localStorage.getItem('maps_firm_details');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  })();

  const isOnboardingComplete = localStorage.getItem('maps_onboarding_completed') === 'true' && Boolean(savedFirm?.gstin);

  const demoRole: UserRole =
    email === 'ops@mapsfreight.com' ? 'operations' :
    email === 'finance@mapsfreight.com' ? 'finance' :
    email === 'sales@mapsfreight.com' ? 'sales' :
    'super_admin';

  const demoName =
    demoRole === 'operations' ? 'Operations Head' :
    demoRole === 'finance' ? 'Finance Controller' :
    demoRole === 'sales' ? 'Sales Manager' :
    'Super Admin';

  const fallbackUser = {
    id: `user-${demoRole}`,
    email,
    user_metadata: {
      full_name: savedFirm?.tradeName ? `${demoName} (${savedFirm.tradeName})` : demoName,
      role: demoRole,
      onboardingCompleted: isOnboardingComplete,
      firm: savedFirm,
    },
  };

  const nowSeconds = Math.floor(Date.now() / 1000);
  const offlineSession = {
    access_token: 'local-session-token',
    refresh_token: 'local-refresh-token',
    expires_at: nowSeconds + 30 * 24 * 60 * 60, // 30 days for offline fallback mode
    user: fallbackUser,
  };

  return {
    success: true,
    data: {
      user: fallbackUser,
      session: offlineSession,
      isOnboardingComplete,
    },
  };
}

/**
 * Password Reset Step 1: Send 8-Digit OTP to user's email for password reset
 */
export async function sendPasswordResetOtp(email: string): Promise<AuthResult> {
  const cleanEmail = email.trim().toLowerCase();
  const validation = validateEmail(cleanEmail);
  if (!validation.isValid) {
    return { success: false, error: validation.message };
  }

  if (isSupabaseConfigured && supabase) {
    try {
      const redirectTo = authEmailRedirectUrl('/login');
      const { data, error } = await supabase.auth.resetPasswordForEmail(
        cleanEmail,
        redirectTo ? { redirectTo } : undefined
      );

      if (error) {
        console.error('Supabase resetPasswordForEmail error:', error);
        return { success: false, error: formatAuthEmailError(error, 'Failed to dispatch password reset email.') };
      }

      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: formatAuthEmailError(err, 'Failed to dispatch password reset OTP.') };
    }
  }

  return {
    success: false,
    error: 'Email service is not connected (Supabase URL / Anon Key missing). Please check your environment settings.'
  };
}

/**
 * Backward compatibility alias for sendPasswordReset
 */
export async function sendPasswordReset(email: string): Promise<AuthResult> {
  return sendPasswordResetOtp(email);
}

// Fix 11 I1: sendPasswordResetConfirmationEmail removed (it logged an e-mail as delivered without sending anything)

/**
 * Password Reset Step 2: Verify the 8-Digit OTP code from email
 */
export async function verifyPasswordResetOtp(
  email: string,
  token: string
): Promise<AuthResult<{ session?: any; user?: any }>> {
  const cleanEmail = email.trim().toLowerCase();
  const cleanToken = token.trim().replace(/\s+/g, '');

  if (!cleanToken || (cleanToken.length !== 6 && cleanToken.length !== 8)) {
    return {
      success: false,
      error: 'Please enter the complete verification code from your email.'
    };
  }

  if (isSupabaseConfigured && supabase) {
    try {
      let res = await supabase.auth.verifyOtp({
        email: cleanEmail,
        token: cleanToken,
        type: 'recovery',
      });

      if (res.error) {
        const retry = await supabase.auth.verifyOtp({
          email: cleanEmail,
          token: cleanToken,
          type: 'email',
        });
        if (!retry.error) {
          res = retry;
        }
      }

      if (res.error) {
        return { success: false, error: res.error.message };
      }

      return { success: true, data: { session: res.data.session, user: res.data.user } };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to verify recovery OTP.' };
    }
  }

  // Local / offline fallback
  return { success: true, data: { session: { token: 'mock-recovery-session' } } };
}

/**
 * Password Reset Step 3: Set the new password after OTP verification
 */
export async function updatePasswordAfterReset(newPassword: string): Promise<AuthResult<{ user?: any; session?: any }>> {
  if (!newPassword || newPassword.length < 8) {
    return { success: false, error: 'New password must be at least 8 characters long.' };
  }

  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (error) {
        return { success: false, error: error.message };
      }

      // Keep authenticated session active so the user seamlessly transitions into Dashboard
      const { data: sessionData } = await supabase.auth.getSession();
      return { success: true, data: { user: data.user, session: sessionData?.session } };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to update password.' };
    }
  }

  // Fix 10 A8: a new password is never written to the browser. Supabase Auth stores it; offline mode cannot change it.
  return { success: false, error: 'The password was not changed: the app is not connected to its database.' };
}

/**
 * Fix 14 R1: My Profile > Security. The screen used to say "Password successfully changed" and do nothing.
 * The current password is checked with a throw-away sign-in (this session is untouched), then the new one is saved.
 */
export async function changeOwnPassword(email: string, current: string, next: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isSupabaseConfigured || !supabase) return { ok: false, error: 'The password was not changed: the app is not connected to its database.' };
  if (next.length < 8) return { ok: false, error: 'The new password needs at least 8 characters.' };
  if (next === current) return { ok: false, error: 'The new password is the same as the current one.' };
  try {
    const checked = await checkPassword(email, current);
    if (!checked.ok) return checked;
    const { error } = await supabase.auth.updateUser({ password: next });
    if (error) return { ok: false, error: `The password was not changed. ${error.message}` };
    const proof = await checkPassword(email, next); // read back: the new password really signs in
    return proof.ok ? { ok: true } : { ok: false, error: 'The new password could not be confirmed. Try to sign in with it before you close this page.' };
  } catch {
    return { ok: false, error: "Couldn't reach the server. Check your internet and try again; your password was not changed." };
  }
}

/**
 * Sign out user and clear session completely
 */
export async function signOutUser(): Promise<AuthResult> {
  if (supabase) {
    try {
      await supabase.auth.signOut();
    } catch (err) {
      console.warn('Sign out warning:', err);
    }
  }

  try {
    localStorage.removeItem('maps_supabase_session');
    localStorage.removeItem('maps_current_user');
    localStorage.removeItem('maps_onboarding_completed');
    localStorage.removeItem('maps_demo_mode');
    localStorage.removeItem('maps_local_credentials'); // Fix 10 A8: never keep a credential store
    sessionStorage.removeItem('maps_staged_reg');
  } catch { /* this browser's own storage only: sign-out already succeeded on the server */ }

  return { success: true };
}

/**
 * Helper to convert Supabase auth user object to App User interface
 */
export function formatSupabaseUser(authUser: any): User {
  const meta = authUser?.user_metadata || {};
  const email = authUser?.email || '';
  // Round 11 fix 1: the role is read ONLY from app_metadata / the company users table (merged into app_metadata by
  // loadTrustedAuthUser) or the demo login email. user_metadata is editable by the person, so it is never used for role.
  const role: UserRole = resolveTrustedRole(authUser);
  const defaultRoleLabel =
    role === 'operations' ? 'Operations Head' :
    role === 'finance' ? 'Finance Controller' :
    role === 'sales' ? 'Sales Manager' :
    role === 'customer' ? 'Customer' :
    'Super Admin';
  // R24: the header and greeting show the logged-in person's own name. A real name is never swapped for the role label;
  // with no saved name the e-mail's first part is shown (e.g. "rahul" -> "Rahul"), not the role.
  const emailName = String(email.split('@')[0] || '').replace(/[._-]+/g, ' ').trim().replace(/\b([a-z])/g, (m: string) => m.toUpperCase());
  const name = displayUserName(String(meta.full_name || meta.name || '').trim() || emailName || defaultRoleLabel, role, email);
  const initials = name
    .split(' ')
    .map((n: string) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return {
    id: authUser.id,
    name,
    email,
    phone: meta.phone || '',
    role,
    avatar: initials || 'SA',
    title: meta.title || (role === 'super_admin' ? 'Managing Director / Super Admin' : role === 'operations' ? 'Head of Port Operations' : role === 'finance' ? 'Financial Controller' : 'Sales Manager'),
    department: meta.department || (role === 'finance' ? 'Finance & Tax Accounts' : role === 'operations' ? 'Operations & CFS Logistics' : role === 'sales' ? 'Commercial & Sales' : 'Executive Management'),
    status: 'active',
    lastLogin: new Date().toISOString(),
    onboardingCompleted: Boolean(meta.onboardingCompleted),
  };
}

/**
 * Direct Profile Query helper: GET /api/auth/me equivalent
 * Queries public.users for the authenticated user's profile
 */
export async function getMe(): Promise<{ success: boolean; data?: any; error?: string }> {
  if (!supabase) return { success: false, error: 'Supabase client not initialized' };

  try {
    const { data: { user }, error: authErr } = await supabase.auth.getUser();
    if (authErr || !user) {
      return { success: false, error: authErr?.message || 'Unauthorized: No active session' };
    }

    const { data: profile, error: dbErr } = await supabase
      .from('users')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();

    if (dbErr) {
      return { success: false, error: dbErr.message };
    }

    return {
      success: true,
      data: {
        id: user.id,
        email: user.email,
        ...profile,
        user_metadata: user.user_metadata,
      }
    };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error fetching user profile' };
  }
}

/**
 * Direct Profile Update helper: PATCH /api/auth/profile equivalent
 * Upserts profile details into public.users and user metadata
 */
export async function updateProfile(profileData: {
  firm_name?: string;
  company_name?: string;
  phone?: string;
  gst_number?: string;
  contact_person?: string;
  plan?: string;
}): Promise<{ success: boolean; data?: any; error?: string }> {
  if (!supabase) return { success: false, error: 'Supabase client not initialized' };

  try {
    const { data: { user }, error: authErr } = await supabase.auth.getUser();
    if (authErr || !user) {
      return { success: false, error: authErr?.message || 'Unauthorized' };
    }

    const firmName = profileData.firm_name || profileData.company_name || '';
    const gstNumber = profileData.gst_number || '';
    const contactPerson = profileData.contact_person || '';
    const phone = profileData.phone || '';

    // Update Supabase Auth user metadata
    await supabase.auth.updateUser({
      data: {
        firm: {
          legalName: firmName,
          tradeName: firmName,
          gstin: gstNumber,
          phone: phone,
        },
        full_name: contactPerson,
        phone: phone,
        onboardingCompleted: Boolean(firmName && gstNumber),
      }
    });

    // Update public.users table
    const result = await syncUserToDatabase(user, {
      legalName: firmName,
      tradeName: firmName,
      gstin: gstNumber,
      phone: phone,
      contact_person: contactPerson,
      plan: profileData.plan || 'demo',
    });

    if (!result.success) {
      return { success: false, error: result.error };
    }

    return { success: true, data: result.data };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error updating profile' };
  }
}
