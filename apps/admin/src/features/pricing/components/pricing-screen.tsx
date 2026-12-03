'use client';
import Link from 'next/link';
import { useState } from 'react';

import { Button } from '@dakly/ui/button';
import { Skeleton } from '@dakly/ui/skeleton';

import { usePricing } from '../api/pricing';
import { PricingEditDialog, type PricingEdit } from './pricing-edit-dialog';
import { PricingTables } from './pricing-tables';

export function PricingScreen({ canEdit }: { canEdit: boolean }) {
  const pricing = usePricing();
  const [editing, setEditing] = useState<PricingEdit | null>(null);
  const [saved, setSaved] = useState('');
  return (
    <main className="mx-auto max-w-5xl space-y-6 p-4">
      <Link href="/" className="text-action underline">
        Staff home
      </Link>
      <h1 className="text-xl font-semibold">AI packs, credits and plan pricing</h1>
      <p className="text-muted">
        View AI credit pack prices and plan allowances per billing period. To manage the plan
        catalogue, open{' '}
        <Link href="/plans" className="text-action underline">
          Plans and prices
        </Link>
        .
      </p>
      {pricing.isPending ? <Skeleton className="h-40 w-full" aria-label="Loading pricing" /> : null}
      {pricing.error ? (
        <div className="space-y-2">
          <p role="alert">{pricing.error.message}</p>
          <Button
            variant="secondary"
            onClick={() => void pricing.refetch()}
            loading={pricing.isFetching}
          >
            Retry pricing
          </Button>
        </div>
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
    </main>
  );
}
