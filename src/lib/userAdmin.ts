/**
 * Round 11a: user, role and login administration — all the rules in ONE place so the Settings screen,
 * the AppContext data layer and the tests agree.
 *
 * The golden rule of this app: each company sees, manages and prints only its OWN users. A login created
 * here is always linked to the SAME company (tenant) as the Super Admin who created it, with the role and
 * branch chosen — never a new empty company, never a MAPS/demo value. Passwords are never kept in plain
 * text: Supabase Auth stores only a hash; we only show the password once on screen.
 */
import { validateEmail, validatePhoneIN, normalizePhoneIN } from '../utils/validators';
import { CUSTOM_ROLE_ID_PATTERN, ROLE_ALLOWED_MODULES, isCustomRoleId, isCustomerLogin, can, type CustomRoleDef } from '../utils/rbac';

export type AdminRole = 'super_admin' | 'operations' | 'finance' | 'sales' | 'customer';

/** The roles a Super Admin can assign to a login. */
export const ASSIGNABLE_ROLES: readonly AdminRole[] = ['super_admin', 'operations', 'finance', 'sales', 'customer'];

export const PASSWORD_MIN_LENGTH = 8;

export interface UserLike {
  id: string;
  role: string;
  status?: 'active' | 'inactive';
}

/** Only a Super Admin may create logins, reset passwords, change roles/branches and deactivate users. */
export function canManageUsers(role?: string | null): boolean {
  return can(role, 'users.manage');
}

/**
 * Any signed-in staff member who is NOT a Super Admin (and not an external customer) may raise a
 * "Request New User" that goes to the company's Approvals screen for a Super Admin to decide.
 */
export function canRequestNewUser(role?: string | null): boolean {
  // Fix 11 G2: any staff login that cannot manage users itself (custom roles included); never a Customer
  return Boolean(role) && !isCustomerLogin(role) && !can(role, 'users.manage');
}

export function isAssignableRole(role?: string | null): role is AdminRole {
  // D1: a company's own custom role ("custom_<name>") is assignable too; it is checked against the company's role list by the screen.
  return ASSIGNABLE_ROLES.includes(role as AdminRole) || isCustomRoleId(role);
}

/** A password must exist and be at least PASSWORD_MIN_LENGTH characters. */
export function validatePassword(pw?: string | null): { isValid: boolean; message: string } {
  if (!pw || pw.length < PASSWORD_MIN_LENGTH) {
    return { isValid: false, message: `Password must be at least ${PASSWORD_MIN_LENGTH} characters long.` };
  }
  return { isValid: true, message: '' };
}

export interface NewUserForm {
  name: string;
  email: string;
  phone?: string;
  role: string;
  branch?: string;
  title?: string;
  password?: string;
}

/**
 * Validate the "Add User" / "Request New User" form.
 * `requirePassword` is true for the Super Admin "Add User" form (which creates the login straight away),
 * and false for the "Request New User" form (a Super Admin sets the password when they approve).
 * Contact number is optional, but when present it must be a valid number.
 */
export function validateNewUserForm(
  form: NewUserForm,
  opts: { requirePassword: boolean }
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!form.name || form.name.trim().length < 2) {
    errors.push('Full name is required.');
  }
  const emailCheck = validateEmail((form.email || '').trim().toLowerCase());
  if (!emailCheck.isValid) {
    errors.push(emailCheck.message || 'A valid work email is required.');
  }
  if (!isAssignableRole(form.role)) {
    errors.push('Please choose a valid role.');
  }
  if (!form.branch || !form.branch.trim()) {
    errors.push('Branch is required.');
  }
  if (form.phone && form.phone.trim()) {
    const phoneCheck = validatePhoneIN(form.phone.trim());
    if (!phoneCheck.isValid) {
      errors.push(phoneCheck.message || 'Enter a valid contact number, or leave it blank.');
    }
  }
  if (opts.requirePassword) {
    const pwCheck = validatePassword(form.password);
    if (!pwCheck.isValid) errors.push(pwCheck.message);
  }
  return { valid: errors.length === 0, errors };
}

/** Role → sensible default job title when the Super Admin leaves Title blank. No MAPS/demo wording. */
export function defaultTitleForRole(role: string): string {
  switch (role) {
    case 'super_admin': return 'Super Admin';
    case 'operations': return 'Operations';
    case 'finance': return 'Finance';
    case 'sales': return 'Sales';
    case 'customer': return 'Customer Portal';
    default: return 'Staff';
  }
}

export function defaultDepartmentForRole(role: string): string {
  switch (role) {
    case 'super_admin': return 'Management';
    case 'operations': return 'Operations';
    case 'finance': return 'Finance & Accounts';
    case 'sales': return 'Commercial & Sales';
    case 'customer': return 'External Customer';
    default: return 'General';
  }
}

export function initialsFor(name: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  return parts.map(p => p[0]).join('').slice(0, 2).toUpperCase();
}

/** Active Super Admins among the company's users. */
export function activeSuperAdmins(users: UserLike[]): UserLike[] {
  return (users || []).filter(u => u.role === 'super_admin' && (u.status ?? 'active') === 'active');
}

/** True when `userId` is the ONLY active Super Admin left in the company. */
export function isLastSuperAdmin(users: UserLike[], userId: string): boolean {
  const target = (users || []).find(u => u.id === userId);
  if (!target || target.role !== 'super_admin' || (target.status ?? 'active') !== 'active') return false;
  return activeSuperAdmins(users).length <= 1;
}

export interface GuardResult { allowed: boolean; reason?: string }

/** A Super Admin may not deactivate (or suspend) the last active Super Admin — including themselves. */
export function canDeactivateUser(users: UserLike[], targetUserId: string): GuardResult {
  if (isLastSuperAdmin(users, targetUserId)) {
    return { allowed: false, reason: 'You cannot deactivate the last active Super Admin. Promote another Super Admin first.' };
  }
  return { allowed: true };
}

/** A Super Admin may not demote (change away from super_admin) the last active Super Admin — including themselves. */
export function canChangeRole(users: UserLike[], targetUserId: string, newRole: string): GuardResult {
  if (!isAssignableRole(newRole)) {
    return { allowed: false, reason: 'Please choose a valid role.' };
  }
  if (newRole !== 'super_admin' && isLastSuperAdmin(users, targetUserId)) {
    return { allowed: false, reason: 'You cannot demote the last active Super Admin. Promote another Super Admin first.' };
  }
  return { allowed: true };
}

/** A deactivated (inactive) user can never sign in. */
export function canUserLogin(user: { status?: 'active' | 'inactive' } | null | undefined): boolean {
  return !!user && (user.status ?? 'active') === 'active';
}

/**
 * The body the browser sends to the protected admin-users endpoint. It carries NO service-role key and NO
 * company id — the server derives the company from the Super Admin's own session, so a browser can never
 * point a new login at another company.
 */
export interface AdminCreatePayload {
  action: 'create';
  email: string;
  password: string;
  name: string;
  phone: string;
  role: AdminRole;
  branch: string;
  title: string;
}

export function buildAdminCreatePayload(form: NewUserForm): AdminCreatePayload {
  const role = (isAssignableRole(form.role) ? form.role : 'operations') as AdminRole;
  return {
    action: 'create',
    email: (form.email || '').trim().toLowerCase(),
    password: form.password || '',
    name: (form.name || '').trim(),
    phone: form.phone ? (normalizePhoneIN(form.phone.trim()) || form.phone.trim()) : '',
    role,
    branch: (form.branch || '').trim(),
    title: (form.title || '').trim() || defaultTitleForRole(role),
  };
}

/** Build the local roster entry for a freshly created login (used so the Users table updates at once). */
export function buildRosterUser(form: NewUserForm, id: string): {
  id: string; name: string; email: string; phone: string; role: AdminRole; avatar: string;
  title: string; department: string; branch: string; status: 'active'; lastLogin: string; onboardingCompleted: boolean;
} {
  const role = (isAssignableRole(form.role) ? form.role : 'operations') as AdminRole;
  const name = (form.name || '').trim();
  return {
    id,
    name,
    email: (form.email || '').trim().toLowerCase(),
    phone: form.phone ? (normalizePhoneIN(form.phone.trim()) || form.phone.trim()) : '',
    role,
    avatar: initialsFor(name),
    title: (form.title || '').trim() || defaultTitleForRole(role),
    department: defaultDepartmentForRole(role),
    branch: (form.branch || '').trim(),
    status: 'active',
    lastLogin: 'Login created',
    onboardingCompleted: true,
  };
}

/**
 * Build the Approvals-screen request for "Request New User" (no password — the Super Admin sets it on approve).
 * It is tagged USER_REQUEST and routed to the Super Admin of the SAME company.
 */
export function buildUserRequestApproval(form: NewUserForm, requestedBy: string): {
  ruleId: string;
  ruleTitle: string;
  entityType: 'USER_REQUEST';
  entityId: string;
  entityReference: string;
  requestedBy: string;
  requiredRole: 'super_admin';
  reason: string;
  requestedUser: {
    name: string; email: string; phone?: string;
    role: AdminRole; branch?: string; title?: string;
  };
} {
  const role = (isAssignableRole(form.role) ? form.role : 'operations') as AdminRole;
  const email = (form.email || '').trim().toLowerCase();
  const name = (form.name || '').trim();
  const branch = (form.branch || '').trim();
  return {
    ruleId: 'USER_REQUEST',
    ruleTitle: 'New User Access Request',
    entityType: 'USER_REQUEST',
    entityId: email,
    entityReference: `${name} · ${email}`,
    requestedBy,
    requiredRole: 'super_admin',
    reason: `Requested a new ${role.replace('_', ' ')} login for ${name} (${email})${branch ? `, branch ${branch}` : ''}. A Super Admin sets the password on approval.`,
    requestedUser: {
      name,
      email,
      phone: form.phone ? (normalizePhoneIN(form.phone.trim()) || form.phone.trim()) : undefined,
      role,
      branch: branch || undefined,
      title: (form.title || '').trim() || undefined,
    },
  };
}

/** Turn an approved USER_REQUEST into the add-user form the create path expects (Super Admin supplies the password). */
export function userRequestToForm(
  requestedUser: { name: string; email: string; phone?: string; role: string; branch?: string; title?: string },
  password: string
): NewUserForm {
  return {
    name: requestedUser.name,
    email: requestedUser.email,
    phone: requestedUser.phone,
    role: requestedUser.role,
    branch: requestedUser.branch || 'Head Office',
    title: requestedUser.title,
    password,
  };
}

/**
 * Generate a readable but strong suggestion a Super Admin can hand to staff. Not stored anywhere; it is only a
 * convenience for the one-time reveal. Avoids ambiguous characters.
 */
export function suggestPassword(len: number = 12): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '@#$%&*';
  const all = upper + lower + digits + symbols;
  const pick = (set: string) => {
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const a = new Uint32Array(1);
      crypto.getRandomValues(a);
      return set[a[0] % set.length];
    }
    // Fix 11 R6: a password is made only with the browser's secure random source (no Math.random fallback)
    throw new Error('This browser cannot make a secure password (crypto is missing).');
  };
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < Math.max(PASSWORD_MIN_LENGTH, len)) chars.push(pick(all));
  // shuffle
  for (let i = chars.length - 1; i > 0; i--) {
    const j = Math.floor((typeof crypto !== 'undefined' && crypto.getRandomValues
      ? (() => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 2 ** 32; })()
      : 0) * (i + 1));
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

// ════════════════════════════════════════════════════════════════════════════════════════════
// Round 11 fix 1
// ════════════════════════════════════════════════════════════════════════════════════════════

/** A real Supabase Auth id is a UUID. Roster rows added before the login flow have ids like "user-1700000000". */
export function isRealAuthId(id?: string | null): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id || ''));
}

const DEMO_ROSTER_SUFFIX = '@mapsfreight.com';

/**
 * The demo company's own sample logins (they keep their demo data and never show "No login yet").
 * Fix 12 S10: only @mapsfreight.com. info@mapsai.in is a real login: its roster row shows a login when its id is real.
 */
export function isDemoRosterEmail(email?: string | null): boolean {
  const e = String(email || '').trim().toLowerCase();
  return e.endsWith(DEMO_ROSTER_SUFFIX);
}

/**
 * Item 1: does this roster row have a real sign-in login behind it?
 * Rows added before the Round 11a login flow are only a list entry (no Supabase Auth user). The demo company's
 * sample users are demo logins and are not flagged.
 */
export function rosterHasLogin(user: { id?: string | null; email?: string | null }): boolean {
  return isRealAuthId(user.id) || isDemoRosterEmail(user.email);
}

export type CreateLoginDecision =
  | { ok: true }
  | { ok: false; reason: string };

/**
 * Item 1: can a login be created for this roster row right now? When it cannot, the reason is shown to the Super Admin
 * (never a silent success).
 */
export function canCreateLoginForRoster(opts: {
  actorRole?: string | null;
  adminApiAvailable: boolean;
  actorHasRealSession: boolean;
  target: { id?: string | null; email?: string | null; name?: string | null; role?: string | null; branch?: string | null };
}): CreateLoginDecision {
  if (!canManageUsers(opts.actorRole)) return { ok: false, reason: 'Only a Super Admin can create logins.' };
  if (!opts.adminApiAvailable || !opts.actorHasRealSession) {
    return { ok: false, reason: 'A login can only be created in the online workspace. Sign in online as Super Admin and try again.' };
  }
  const t = opts.target;
  if (isRealAuthId(t.id)) return { ok: false, reason: 'This user already has a login.' };
  if (!validateEmail(String(t.email || '').trim().toLowerCase()).isValid) {
    return { ok: false, reason: 'This user has no valid email. Fix the email first, then create the login.' };
  }
  if (!String(t.name || '').trim()) return { ok: false, reason: 'This user has no name. Add a name first.' };
  if (!isAssignableRole(t.role)) return { ok: false, reason: 'This user has no valid role. Choose a role first.' };
  return { ok: true };
}

/** The create-login payload for an existing roster row: same company (the server derives it), same role and branch. */
export function buildCreateLoginPayloadForRoster(
  user: { name: string; email: string; phone?: string; role: string; branch?: string; title?: string },
  password: string
): AdminCreatePayload {
  return buildAdminCreatePayload({
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    branch: user.branch || 'Head Office',
    title: user.title,
    password,
  });
}

/**
 * Item 6: the audit sentence for a created login: "<Admin> created an <role> login for <new user name> (<email>)".
 * "a" / "an" follows the role name ("an operations", "a finance").
 */
export function articleFor(word: string): 'a' | 'an' {
  return /^[aeiou]/i.test(String(word || '').trim()) ? 'an' : 'a';
}

export function roleLabel(role: string): string {
  return String(role || '').replace(/_/g, ' ').trim();
}

export function describeLoginCreated(adminName: string, role: string, newUserName: string, newUserEmail: string): string {
  const label = roleLabel(role) || 'staff';
  return `${adminName} created ${articleFor(label)} ${label} login for ${newUserName} (${newUserEmail})`;
}

/**
 * Item 5: what a person may change about THEMSELVES in My Profile.
 *  - Their own login email is never changed here: only a Super Admin changes a user's email (through the admin-users
 *    Edge Function), so a person cannot re-point their own login.
 *  - Role, status and id are never self-editable.
 *  - Company-level settings (the company HBL seal) are changed by a Super Admin only.
 */
export function canChangeCompanySettings(role?: string | null): boolean {
  return can(role, 'settings.edit');
}

export function sanitizeSelfProfileUpdate<T extends Record<string, any>>(
  role: string | null | undefined,
  updates: T
): { allowed: Partial<T>; blocked: string[] } {
  const blocked: string[] = [];
  const allowed: Record<string, any> = {};
  for (const [k, v] of Object.entries(updates || {})) {
    if (k === 'email' || k === 'role' || k === 'status' || k === 'id') { blocked.push(k); continue; }
    if (k === 'companySeal' && !canChangeCompanySettings(role)) { blocked.push(k); continue; }
    allowed[k] = v;
  }
  return { allowed: allowed as Partial<T>, blocked };
}

/** The body for the Super-Admin-only "change a user's email" action. */
export function validateEmailChange(newEmail: string, existingEmails: string[], currentEmail: string): { ok: boolean; error?: string; email: string } {
  const email = String(newEmail || '').trim().toLowerCase();
  const v = validateEmail(email);
  if (!v.isValid) return { ok: false, error: v.message || 'Enter a valid email.', email };
  if (email === String(currentEmail || '').trim().toLowerCase()) return { ok: false, error: 'That is already this user\'s email.', email };
  if ((existingEmails || []).some(e => String(e || '').trim().toLowerCase() === email)) {
    return { ok: false, error: 'Another user in this company already uses that email.', email };
  }
  return { ok: true, email };
}


// ════════════════════════════════════════════════════════════════════════════════════════════
// Round 11c fix 4 — Part D: roles you can add / rename / delete, users you can deactivate / delete, real names
// ════════════════════════════════════════════════════════════════════════════════════════════

export const BUILT_IN_ROLE_LABELS: Record<string, string> = {
  super_admin: 'Super Admin',
  operations: 'Operations',
  finance: 'Finance',
  sales: 'Sales',
  customer: 'Customer',
};

export function isBuiltInRole(role?: string | null): boolean {
  return Object.prototype.hasOwnProperty.call(BUILT_IN_ROLE_LABELS, String(role || ''));
}

/** Every module a role can be given, in the order the app lists them (the Super Admin list is the full list). */
export const ALL_ROLE_MODULES: readonly string[] = ROLE_ALLOWED_MODULES.super_admin;

export function moduleLabel(id: string): string {
  const t = String(id || '').replace(/_/g, ' ').trim();
  return t.replace(/\b([a-z])/g, m => m.toUpperCase()).replace(/\bCha\b/, 'CHA').replace(/\bTdr\b/, 'TDR').replace(/\bHbl\b/, 'HBL').replace(/\bMbl\b/, 'MBL').replace(/\bVgm\b/, 'VGM').replace(/\bCrm\b/, 'CRM');
}

/** The name shown for a role id: a built-in label, a custom role's own name, or the id made readable. */
export function roleDisplayName(role: string | null | undefined, customRoles: CustomRoleDef[] = []): string {
  const r = String(role || '');
  if (isBuiltInRole(r)) return BUILT_IN_ROLE_LABELS[r];
  const custom = (customRoles || []).find(c => c.id === r);
  if (custom) return custom.name;
  return r.replace(/^custom_/, '').replace(/_/g, ' ').replace(/\b([a-z])/g, m => m.toUpperCase()) || 'Staff';
}

/** The role as the header and profile show it: built-in roles as before ("super admin"), a company role by its own name. */
export function roleText(role: string | null | undefined, customRoles: CustomRoleDef[] = []): string {
  const r = String(role || '');
  return isCustomRoleId(r) ? roleDisplayName(r, customRoles) : r.replace('_', ' ');
}

/** "Chief Surveyor" -> "custom_chief_surveyor" (lower case letters, digits and underscores, at most 40 after the prefix). */
export function customRoleIdFromName(name: string): string {
  const slug = String(name || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
  return slug ? `custom_${slug}` : '';
}

/** A role name must be 2 to 40 characters and not already used by a built-in role or another custom role. */
export function validateRoleName(name: string, customRoles: CustomRoleDef[], ownId?: string): { valid: boolean; error?: string; id: string; name: string } {
  const clean = String(name || '').replace(/\s+/g, ' ').trim();
  const id = customRoleIdFromName(clean);
  if (clean.length < 2) return { valid: false, error: 'Enter a role name (at least 2 characters).', id, name: clean };
  if (clean.length > 40) return { valid: false, error: 'Role name can be at most 40 characters.', id, name: clean };
  if (!id || !CUSTOM_ROLE_ID_PATTERN.test(id)) return { valid: false, error: 'Use letters or numbers in the role name.', id, name: clean };
  const lower = clean.toLowerCase();
  const builtIn = Object.values(BUILT_IN_ROLE_LABELS).some(l => l.toLowerCase() === lower) || Object.keys(BUILT_IN_ROLE_LABELS).includes(id.replace(/^custom_/, ''));
  if (builtIn) return { valid: false, error: `"${clean}" is a built-in role name. Choose another name.`, id, name: clean };
  const clash = (customRoles || []).find(r => r.id !== ownId && (r.id === id || r.name.trim().toLowerCase() === lower));
  if (clash) return { valid: false, error: `A role called "${clash.name}" already exists.`, id, name: clean };
  return { valid: true, id, name: clean };
}

/** Keep only real module ids; "edit" can never be wider than "view". */
export function sanitizeRolePermissions(view: string[], edit: string[]): { view: string[]; edit: string[] } {
  const ok = new Set(ALL_ROLE_MODULES);
  const v = Array.from(new Set((view || []).filter(m => ok.has(m))));
  const e = Array.from(new Set((edit || []).filter(m => v.includes(m))));
  return { view: v, edit: e };
}

/** The built-in super_admin role can be neither renamed nor deleted; the other built-in roles are fixed too. */
export function canRenameRole(role: string): GuardResult {
  if (isBuiltInRole(role)) return { allowed: false, reason: role === 'super_admin' ? 'The Super Admin role cannot be renamed.' : 'Built-in roles cannot be renamed.' };
  return { allowed: true };
}

export function usersHoldingRole(users: UserLike[], role: string): UserLike[] {
  return (users || []).filter(u => u.role === role);
}

export interface RoleDeletePlan {
  allowed: boolean;
  reason?: string;
  /** Users who hold the role now. They must be moved to another role first. */
  holders: UserLike[];
  needsMove: boolean;
}

/**
 * D1: a role can be deleted only when no user holds it. When some do, the admin must pick another role to move them to
 * (`moveToRole`); the move target may not be the role itself and must exist (built-in, or in the company's custom list).
 */
export function planRoleDelete(users: UserLike[], role: string, customRoles: CustomRoleDef[], moveToRole?: string): RoleDeletePlan {
  const holders = usersHoldingRole(users, role);
  if (isBuiltInRole(role)) {
    return { allowed: false, reason: role === 'super_admin' ? 'The Super Admin role cannot be deleted.' : 'Built-in roles cannot be deleted.', holders, needsMove: false };
  }
  if (!(customRoles || []).some(r => r.id === role)) {
    return { allowed: false, reason: 'That role no longer exists.', holders, needsMove: false };
  }
  if (holders.length === 0) return { allowed: true, holders, needsMove: false };
  if (!moveToRole) {
    return { allowed: false, reason: `${holders.length} user${holders.length === 1 ? ' holds' : 's hold'} this role. Move ${holders.length === 1 ? 'them' : 'them'} to another role first.`, holders, needsMove: true };
  }
  const target = String(moveToRole);
  const known = isBuiltInRole(target) || (customRoles || []).some(r => r.id === target && r.id !== role);
  if (target === role || !known) return { allowed: false, reason: 'Choose a different role to move these users to.', holders, needsMove: true };
  // Moving users must not leave the company without an active Super Admin (the target is never the role being deleted).
  return { allowed: true, holders, needsMove: true };
}

/** Never delete or deactivate yourself, and never the last active Super Admin. */
export function canDeactivateUserBy(users: UserLike[], targetUserId: string, actorUserId?: string | null): GuardResult {
  if (actorUserId && targetUserId === actorUserId) return { allowed: false, reason: 'You cannot deactivate your own login.' };
  return canDeactivateUser(users, targetUserId);
}

export function canDeleteUserBy(users: UserLike[], targetUserId: string, actorUserId?: string | null): GuardResult {
  if (actorUserId && targetUserId === actorUserId) return { allowed: false, reason: 'You cannot delete your own login.' };
  if (!(users || []).some(u => u.id === targetUserId)) return { allowed: false, reason: 'User not found.' };
  if (isLastSuperAdmin(users, targetUserId)) return { allowed: false, reason: 'You cannot delete the last active Super Admin. Promote another Super Admin first.' };
  return { allowed: true };
}

/** Name from the e-mail's first part: "rahul.k@x.com" -> "Rahul K". */
export function nameFromEmail(email?: string | null): string {
  return String(email || '').split('@')[0].replace(/[._-]+/g, ' ').trim().replace(/\b([a-z])/g, m => m.toUpperCase());
}

/**
 * D3: the name to show for a person. The saved name is used as it is. Only when a person who is NOT a Super Admin carries the
 * Super Admin label as their "name" (older data copied it onto their row) is the name worked out from their e-mail instead,
 * so one person's name is never shown on someone else.
 */
export function displayUserName(name: string | null | undefined, role: string | null | undefined, email?: string | null): string {
  const n = String(name || '').trim();
  const looksLikeAdminLabel = n.toLowerCase() === 'super admin' || n.toLowerCase() === 'superadmin';
  if (n && !(looksLikeAdminLabel && role && role !== 'super_admin')) return n;
  return nameFromEmail(email) || n || 'Team Member';
}


/**
 * G10: the name shown in the header and on the person's own row. A name that is only a role label ("Super Admin", "Operations")
 * is replaced by the name worked out from the e-mail, so the screen shows the person, with the role under it.
 */
export function personDisplayName(name: string | null | undefined, email?: string | null): string {
  const n = String(name || '').trim();
  const roleLabels = /^(super[\s_-]?admin|operations?|finance|sales|customer|admin)$/i;
  // Fix 9 E1: "Super Admin (Local Test)" is still only a role label
  const bare = n.replace(/\s*\([^)]*\)\s*$/, '').trim();
  if (n && !roleLabels.test(n) && !roleLabels.test(bare)) return n;
  return nameFromEmail(email) || n || 'Team Member';
}

/**
 * Fix 9 E1: the "Assigned" text on a job: the saved person's name; an old value that is only a role code
 * ("super_admin") is shown as the plain role name; '—' when nobody is assigned.
 */
export function assignedPersonText(v: string | null | undefined): string {
  const t = String(v || '').trim();
  if (!t) return '—';
  if (/^[a-z]+(_[a-z]+)*$/.test(t) && isBuiltInRole(t)) return roleDisplayName(t);
  if (t.includes('@')) return nameFromEmail(t) || t;
  return t;
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// Fix 11 B2 / A5: the Users list comes ONLY from the database (public.users, through the roster loader). The browser
// copy is a cache that is replaced, never merged: a user removed by another admin, an old email or a sample user never
// stays on screen. Logins whose profile row is missing ("Setup incomplete") come from the admin-users function.
// ─────────────────────────────────────────────────────────────────────────────────────────────────
export interface RosterServerRow {
  id?: string | null; name?: string | null; email?: string | null; phone?: string | null; role?: string | null;
  avatar?: string | null; title?: string | null; department?: string | null; branch?: string | null; status?: string | null;
  last_login?: string | null;
}

const FIXED_ROSTER_ROLES = ['super_admin', 'operations', 'finance', 'sales', 'customer'];
const CUSTOM_ROSTER_ROLE = /^custom_[a-z0-9_]{1,40}$/;

/** A role read from the database: one of the five fixed roles, a company custom role, else operations (shown as is). */
export function rosterRole(r: string | null | undefined): string {
  const v = String(r || '');
  if (FIXED_ROSTER_ROLES.includes(v) || CUSTOM_ROSTER_ROLE.test(v)) return v;
  return 'operations';
}

/** The Users list from the server rows (+ setup-incomplete logins). Local rows are not an input on purpose. */
export function buildRosterFromServer(
  rows: RosterServerRow[],
  incomplete: Array<{ id: string; email: string; name: string; role: string }> = [],
  displayName: (name: string | null | undefined, role: string | null | undefined, email: string | null | undefined) => string = n => String(n || ''),
): Array<Record<string, any>> {
  const out: Array<Record<string, any>> = [];
  const seen = new Set<string>();
  for (const r of rows || []) {
    const email = String(r.email || '').toLowerCase();
    const key = email || String(r.id || '');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: r.id || '',
      name: displayName(r.name, r.role, r.email),
      email,
      phone: r.phone || '',
      role: rosterRole(r.role),
      avatar: r.avatar || String(r.name || '').split(/\s+/).map(n => n[0]).join('').slice(0, 2).toUpperCase() || 'TM',
      title: r.title || '',
      department: r.department || '',
      branch: r.branch || '',
      status: r.status === 'inactive' ? 'inactive' : 'active',
      lastLogin: r.last_login || '',
    });
  }
  for (const u of incomplete || []) {
    const email = String(u.email || '').toLowerCase();
    if (!email || seen.has(email)) continue;
    seen.add(email);
    out.push({
      id: u.id, name: u.name || email, email, phone: '', role: rosterRole(u.role), avatar: String(u.name || email).slice(0, 2).toUpperCase(),
      title: '', department: '', branch: '', status: 'active', lastLogin: '', setupIncomplete: true,
    });
  }
  return out;
}
