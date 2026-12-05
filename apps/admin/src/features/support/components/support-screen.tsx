'use client';
import { useState } from 'react';

import { BreakGlassForm } from './break-glass-form';
import { RequestForm } from './request-form';
import { RequestList } from './request-list';
import { TargetSearch } from './target-search';
import { StaffPage } from '@/platform/layout/staff-page';

export function SupportScreen({ canBreakGlass }: { canBreakGlass: boolean }) {
  const [target, setTarget] = useState<{ id: string; name: string }>();
  return (
    <StaffPage
      title="Support access"
      description={
        <>
          Ask the Owner for time-limited access. Supported now: read a customer by ID and create
          customers. Account, team, ownership and billing controls are unavailable.
        </>
      }
      width="medium"
    >
      <TargetSearch onSelect={setTarget} />
      <RequestForm target={target} />
      {canBreakGlass ? <BreakGlassForm key={target?.id} target={target} /> : null}
      <RequestList />
    </StaffPage>
  );
}
