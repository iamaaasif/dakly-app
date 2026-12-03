import { describe, expect, it } from 'vitest';

import { shopDangerZoneAccess } from './shop-danger-zone-access';

describe('shop danger zone access', () => {
  it.each([
    ['super_admin', { suspend: true, viewSwitches: true, changeSwitches: true }],
    ['ops', { suspend: false, viewSwitches: true, changeSwitches: true }],
    ['trust_safety', { suspend: true, viewSwitches: false, changeSwitches: false }],
    ['analyst', { suspend: false, viewSwitches: true, changeSwitches: false }],
    ['support', { suspend: false, viewSwitches: false, changeSwitches: false }],
    ['finance', { suspend: false, viewSwitches: false, changeSwitches: false }],
  ] as const)('limits %s to its shop permissions', (role, permissions) => {
    expect(shopDangerZoneAccess(role)).toEqual(permissions);
  });
});
