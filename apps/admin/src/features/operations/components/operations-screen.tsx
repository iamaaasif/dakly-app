'use client';

import type { StaffIdentity } from '@dakly/contracts/staff-auth';

import { AiCostPanel } from './ai-cost-panel';
import { KillSwitchPanel } from './kill-switch-panel';
import { ProviderHealthPanel } from './provider-health-panel';
import { StaffPage } from '@/platform/layout/staff-page';

const writeRoles: StaffIdentity['role'][] = ['super_admin', 'ops'];

export function OperationsScreen({ role }: { role: StaffIdentity['role'] }) {
  return (
    <StaffPage title="Operations" width="wide">
      <KillSwitchPanel canChange={writeRoles.includes(role)} />
      <ProviderHealthPanel />
      <AiCostPanel />
    </StaffPage>
  );
}
