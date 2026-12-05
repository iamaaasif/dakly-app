'use client';
import { useState } from 'react';

import type { StaffRecoveryTarget } from '@dakly/contracts/staff-recovery';

import { RecoveryForm } from './recovery-form';
import { RecoveryLookup } from './recovery-lookup';
import { StaffPage } from '@/platform/layout/staff-page';

export function RecoveryScreen() {
  const [target, setTarget] = useState<StaffRecoveryTarget>();
  return (
    <StaffPage title="Recover a shop account" width="narrow">
      <RecoveryLookup onSelect={setTarget} />
      {target ? (
        <RecoveryForm key={target.id} target={target} />
      ) : (
        <p>Find the account using its old verified contact.</p>
      )}
    </StaffPage>
  );
}
