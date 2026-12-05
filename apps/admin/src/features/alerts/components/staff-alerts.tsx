'use client';
import { Suspense } from 'react';

import { AlertList } from './alert-list';
import { ListSkeleton } from '@/platform/layout/staff-skeleton';

export function StaffAlerts() {
  return (
    <Suspense fallback={<ListSkeleton label="Loading staff alerts…" />}>
      <AlertList />
    </Suspense>
  );
}
