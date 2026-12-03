import type { StaffIdentity } from '@dakly/contracts/staff-auth';

export type ShopDangerZoneAccess = {
  suspend: boolean;
  viewSwitches: boolean;
  changeSwitches: boolean;
};

export function shopDangerZoneAccess(role: StaffIdentity['role']): ShopDangerZoneAccess {
  const changeSwitches = role === 'super_admin' || role === 'ops';
  return {
    suspend: role === 'super_admin' || role === 'trust_safety',
    viewSwitches: changeSwitches || role === 'analyst',
    changeSwitches,
  };
}
