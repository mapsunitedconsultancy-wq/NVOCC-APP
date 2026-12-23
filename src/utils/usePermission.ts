import { useApp } from '../context/AppContext';
import { can, cannotReason, permissionButtonProps, type CanContext, type PermissionAction } from './rbac';

/**
 * Fix 9 (A7): the permission helper for screens. `btn(action)` gives the props of a button for a risky action: when the
 * signed-in user may not do it, the button is shown disabled with the reason ("Needs Finance or Super Admin").
 */
export function usePermission() {
  const { currentUser } = useApp();
  return {
    can: (action: PermissionAction, ctx?: CanContext) => can(currentUser, action, ctx),
    why: (action: PermissionAction, ctx?: CanContext) => cannotReason(currentUser, action, ctx),
    btn: (action: PermissionAction, ctx?: CanContext) => permissionButtonProps(currentUser, action, ctx),
  };
}
