import { Smartphone } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

import type { DeviceSession } from '@dakly/contracts/sessions';
import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { EmptyState } from '@dakly/ui/empty-state';
import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';

import { useDevices } from '../api/devices';
import { DeviceCard } from './device-card';
import { DeviceConfirmation } from './device-confirmation';
import { BanglaLine } from '@/components/bangla-line';

export function DevicesPanel({ before }: { before?: string }) {
  const devices = useDevices(before);
  const [selected, setSelected] = useState<DeviceSession | 'others' | 'all'>();
  if (devices.isPending) return <Skeleton className="h-40 w-full" />;
  if (devices.error)
    return <QueryError message={devices.error.message} onRetry={() => void devices.refetch()} />;
  return (
    <section className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-text">Where you&apos;re logged in</h2>
          <p className="text-xs text-text-muted">
            If you don&apos;t recognise a device, log it out and change your password.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setSelected('others')}>
            Sign out other devices
          </Button>
          <Button variant="secondary" onClick={() => setSelected('all')}>
            Sign out everywhere
          </Button>
        </div>
      </div>

      {devices.data.items.length === 0 ? (
        <NoDevices />
      ) : (
        <Card className="overflow-hidden p-0">
          <ul aria-label="Devices" className="divide-y divide-border">
            {devices.data.items.map((device) => (
              <DeviceCard key={device.id} device={device} onSelect={setSelected} />
            ))}
          </ul>
        </Card>
      )}
      {devices.data.nextCursor ? (
        <Link
          className="inline-flex min-h-10 items-center text-action underline"
          href={`/security?tab=devices&before=${devices.data.nextCursor}`}
        >
          Older devices
        </Link>
      ) : null}
      {before ? (
        <Link
          className="inline-flex min-h-10 items-center text-action underline"
          href="/security?tab=devices"
        >
          Latest devices
        </Link>
      ) : null}
      {selected ? (
        <DeviceConfirmation device={selected} onClose={() => setSelected(undefined)} />
      ) : null}
    </section>
  );
}

function NoDevices() {
  return (
    <EmptyState
      icon={Smartphone}
      title="No active devices on this page"
      description={
        <>
          Devices signed in to your account show here.
          <BanglaLine>আপনার অ্যাকাউন্টে সাইন-ইন থাকা ডিভাইস এখানে দেখা যাবে।</BanglaLine>
        </>
      }
    />
  );
}
