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
  return role === 'super_admin';
}

/**
 * Any signed-in staff member who is NOT a Super Admin (and not an external customer) may raise a
 * "Request New User" that goes to the company's Approvals screen for a Super Admin to decide.
 */
export function canRequestNewUser(role?: string | null): boolean {
  return role === 'operations' || role === 'finance' || role === 'sales';
}

export function isAssignableRole(role?: string | null): role is AdminRole {
  return ASSIGNABLE_ROLES.includes(role as AdminRole);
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
    return set[Math.floor(Math.random() * set.length)];
  };
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < Math.max(PASSWORD_MIN_LENGTH, len)) chars.push(pick(all));
  // shuffle
  for (let i = chars.length - 1; i > 0; i--) {
    const j = Math.floor((typeof crypto !== 'undefined' && crypto.getRandomValues
      ? (() => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 2 ** 32; })()
      : Math.random()) * (i + 1));
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}
