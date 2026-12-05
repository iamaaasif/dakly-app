'use client';
import Link from 'next/link';
import { useState } from 'react';

import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';

import { usePricing } from '../api/pricing';
import { PricingEditDialog, type PricingEdit } from './pricing-edit-dialog';
import { PricingTables } from './pricing-tables';
import { StaffPage } from '@/platform/layout/staff-page';

export function PricingScreen({ canEdit }: { canEdit: boolean }) {
  const pricing = usePricing();
  const [editing, setEditing] = useState<PricingEdit | null>(null);
  const [saved, setSaved] = useState('');
  return (
    <StaffPage
      title="AI packs, credits and plan pricing"
      description={
        <>
          View AI credit pack prices and plan allowances per billing period. To manage the plan
          catalogue, open{' '}
          <Link href="/plans" className="text-action underline">
            Plans and prices
          </Link>
          .
        </>
      }
      width="wide"
    >
      {pricing.isPending ? <Skeleton className="h-40 w-full" aria-label="Loading pricing" /> : null}
      {pricing.error ? (
        <QueryError
          message={pricing.error.message}
          retryLabel="Retry pricing"
          onRetry={() => void pricing.refetch()}
        />
      ) : null}
      <div aria-live="polite" className="empty:sr-only">
        {saved}
      </div>
      {pricing.data ? (
        <PricingTables
          pricing={pricing.data}
          onEdit={
            canEdit
              ? (edit) => {
                  setSaved('');
                  setEditing(edit);
                }
              : undefined
          }
        />
      ) : null}
      {editing && (
        <PricingEditDialog
          edit={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setSaved(editing.kind === 'pack' ? 'Pack price saved.' : 'Plan AI credits saved.');
            setEditing(null);
          }}
        />
      )}
    </StaffPage>
  );
}
