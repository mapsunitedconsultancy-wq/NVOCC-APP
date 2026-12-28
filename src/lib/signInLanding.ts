/**
 * Fix 14 S14 / N6: the page a person sees right after signing in. One rule, used by the sign-in form and by the
 * clean-up reload that follows the first sign-in on a browser: the page they first asked for, or else the first page of
 * their role (Today for staff, the portal for a customer).
 */
import { can, canAccessModule, getDefaultViewForRole, isCustomerLogin } from '../utils/rbac';
import { getPathForView } from '../utils/router';

const NOT_A_TARGET = new Set(['login', 'register', 'not_found']);

export function targetAfterSignIn(savedRoute: string | null | undefined, role: string | undefined): { view: string; param?: string } {
  try {
    const r = savedRoute ? JSON.parse(savedRoute) : null;
    if (r && typeof r.view === 'string' && r.view && !NOT_A_TARGET.has(r.view) && (role === undefined || canAccessModule(role, r.view))) return { view: r.view, ...(r.param ? { param: String(r.param) } : {}) };
  } catch { /* an unreadable note of the page asked for: open the first page of the role */ }
  return { view: getDefaultViewForRole(role) };
}

/** Fix 14 T2: at the plain address or the sign-in address a person who is still signed in sees the app (not while setting a new password). */
export function opensAppWhenSignedIn(pathname: string, recovering: boolean): boolean {
  return !recovering && ['/', '/login'].includes(pathname.replace(/\/+$/, '') || '/');
}

/** The address to show after the clean-up reload; undefined = stay on the page we are on (sign-up, a deep link). */
export function landingPathAfterSignIn(pathname: string, savedRoute: string | null | undefined, role: string | undefined): string | undefined {
  const at = pathname.replace(/\/+$/, '') || '/';
  if (!['/', '/login', '/landing', '/landing_page'].includes(at)) return undefined;
  const t = targetAfterSignIn(savedRoute, role);
  return getPathForView(t.view, t.param);
}

/**
 * Fix 14 S14: what a signed-in person sees first.
 *   'app'          the app itself
 *   'loading'      the company's data is still on its way (never the empty company form in the meantime)
 *   'company_form' the owner of a company that has no legal name and GSTIN yet, or a sign-up that is not finished
 * Staff and customers never get the company form: they can't fill in another person's company, and a company whose
 * profile was not in the shared data yet sent every new staff login there.
 */
export function openingScreen(p: { registrationComplete: boolean; signUpInProgress: boolean; role: string | undefined; ownsCompany: boolean; companyDataLoaded: boolean }): 'app' | 'loading' | 'company_form' {
  if (p.signUpInProgress) return 'company_form';
  if (p.registrationComplete) return 'app';
  if (!p.companyDataLoaded) return 'loading';
  if (isCustomerLogin(p.role)) return 'app';
  return can(p.role, 'settings.edit') || p.ownsCompany ? 'company_form' : 'app';
}

/** True while a new company's sign-up form is part-way through in this browser tab. */
export function signUpInProgress(stagedRaw: string | null | undefined): boolean {
  if (!stagedRaw) return false;
  try { return !JSON.parse(stagedRaw)?.onboardingCompleted; } catch { return false; /* unreadable = nothing staged */ }
}
