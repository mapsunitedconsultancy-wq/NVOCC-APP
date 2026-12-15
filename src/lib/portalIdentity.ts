/**
 * Round 10: the name shown on the Customer Portal header ("<name> Export Desk").
 * It must be a customer / company name, never a role label such as "Super Admin".
 * The demo company keeps its sample customer.
 */
const ROLE_LABELS = /^(super[\s_-]*admin|admin|administrator|operations?|finance|sales|customer|user|owner|director|manager)$/i;

export function portalCustomerName(params: {
  isNewCompany: boolean;
  demoName: string;
  userName?: string;
  userRole?: string;
  companyName?: string;
}): string {
  if (!params.isNewCompany) return params.demoName;
  const user = (params.userName || '').trim();
  const role = (params.userRole || '').trim();
  const looksLikeRole = !user || ROLE_LABELS.test(user) || (role && user.toLowerCase() === role.replace(/_/g, ' ').toLowerCase());
  if (!looksLikeRole) return user;
  return (params.companyName || '').trim();
}
