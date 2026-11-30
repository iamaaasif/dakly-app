'use client';
import Link from 'next/link';

import { Skeleton } from '@dakly/ui/skeleton';

import { usePricing } from '../api/pricing';
import { PricingTables } from './pricing-tables';

export function PricingScreen() {
  const pricing = usePricing();
  return (
    <main className="mx-auto max-w-5xl space-y-6 p-4">
      <Link href="/" className="text-action underline">
        Staff home
      </Link>
      <h1 className="text-xl font-semibold">AI packs, credits and plan pricing</h1>
      <p className="text-muted">
        These numbers are placeholders read from the pricing files in the code. This page is
        read-only until the admin panel can save them. For plans already in the database, use{' '}
        <Link href="/plans" className="text-action underline">
          Plans and prices
        </Link>
        .
      </p>
      {pricing.isPending ? <Skeleton className="h-40 w-full" /> : null}
      {pricing.error ? <p role="alert">{pricing.error.message}</p> : null}
      {pricing.data ? <PricingTables pricing={pricing.data} /> : null}
    </main>
  );
}
