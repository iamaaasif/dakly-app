'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useForm } from 'react-hook-form';

import { closeStoreSchema } from '@dakly/contracts/stores';
import { Button } from '@dakly/ui/button';
import { Input } from '@dakly/ui/input';
import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';

import { useCloseStore, useExportBeforeClosing, useStoreClosure } from '../api/store-closure';
import { useStoreSettings } from '../api/store-settings';
import { formError } from '@/lib/form-error';
import { formatDateWithYear } from '@/lib/format-date';
import { useSessionContext } from '@/lib/session-context';

export function CloseBusinessScreen() {
  const { data: session } = useSessionContext();
  const closure = useStoreClosure();
  const settings = useStoreSettings();
  const suspended = closure.data?.status === 'suspended';
  return (
    <main className="space-y-6 p-4 md:p-8">
      <div>
        <h1 className="text-xl font-bold md:text-2xl">
          {suspended ? 'Export shop data' : 'Close business'}
        </h1>
        {!suspended ? (
          <p className="mt-1 text-sm text-text-muted">
            Stop your plan and delete this store&apos;s data after 30 days.
          </p>
        ) : null}
      </div>
      <Link href="/settings" className="inline-flex min-h-10 items-center text-action underline">
        Back to settings
      </Link>
      <div className="max-w-2xl space-y-6">
        <ClosurePanel
          canCloseStore={Boolean(session?.currentStore?.canCloseStore)}
          closure={closure}
          storeName={settings.data?.name}
        />
      </div>
    </main>
  );
}

function ClosurePanel({
  canCloseStore,
  closure,
  storeName,
}: {
  canCloseStore: boolean;
  closure: ReturnType<typeof useStoreClosure>;
  storeName: string | undefined;
}) {
  if (!canCloseStore) return <p role="status">Only the Owner can close the business.</p>;
  if (closure.error)
    return <QueryError message={closure.error.message} onRetry={() => void closure.refetch()} />;
  switch (closure.data?.status) {
    case 'closing':
      return <ClosingNotice deleteAfter={closure.data.deleteAfter} />;
    case 'suspended':
      return <ExportSection suspended />;
    case 'active':
      if (storeName) return <CloseForm storeName={storeName} />;
  }
  return <Skeleton className="h-64 w-full" />;
}

function ClosingNotice({ deleteAfter }: { deleteAfter: string }) {
  return (
    <section className="space-y-4 rounded-lg border border-danger p-4" aria-label="Closing">
      <p role="status">
        This business is closed. Its data will be deleted on{' '}
        <strong>{formatDateWithYear(deleteAfter)}</strong>. Billing has stopped and sending is off.
      </p>
      <p>To undo this before then, contact Dakly support.</p>
      <ExportSection />
    </section>
  );
}

function ExportSection({ suspended = false }: { suspended?: boolean }) {
  const download = useExportBeforeClosing();
  return (
    <section className="space-y-3" aria-label="Download your data">
      <h2 className="font-semibold">
        {suspended ? 'Download your data' : 'Download your data first'}
      </h2>
      <p className="text-sm text-text-muted">
        Keep a copy of your customers and your orders with their sales lines.
        {suspended ? null : ' After 30 days they cannot be recovered.'}
      </p>
      <div className="flex flex-wrap gap-3">
        <Button
          variant="secondary"
          loading={download.isPending && download.variables === 'contacts'}
          onClick={() => download.mutate('contacts')}
        >
          Download customers
        </Button>
        <Button
          variant="secondary"
          loading={download.isPending && download.variables === 'orders'}
          onClick={() => download.mutate('orders')}
        >
          Download orders and sales
        </Button>
      </div>
      {download.error ? (
        <p role="alert" className="text-danger">
          {download.error.message}
        </p>
      ) : null}
    </section>
  );
}

function CloseForm({ storeName }: { storeName: string }) {
  const form = useForm({
    resolver: zodResolver(closeStoreSchema),
    defaultValues: { storeName: '' },
  });
  const close = useCloseStore();
  const typed = form.register('storeName');
  const matches = form.watch('storeName').trim() === storeName;
  return (
    <>
      <ExportSection />
      <form
        method="post"
        className="space-y-4 rounded-lg border border-danger p-4"
        onSubmit={form.handleSubmit(async (input) => {
          try {
            await close.mutateAsync(input);
          } catch (error) {
            formError(error, form.setError);
          }
        })}
      >
        <h2 className="font-semibold">Close this business</h2>
        <p>
          Your plan is cancelled now and nothing more is charged. Sending, posting and automations
          stop. After 30 days all of this store&apos;s data is deleted. Support can undo this before
          then.
        </p>
        <div className="space-y-2">
          <label htmlFor="close-store-name" className="block font-medium">
            Type <strong>{storeName}</strong> to confirm
          </label>
          <Input id="close-store-name" autoComplete="off" {...typed} />
        </div>
        {form.formState.errors.root ? (
          <p role="alert" className="text-danger">
            {form.formState.errors.root.message}
          </p>
        ) : null}
        <Button type="submit" variant="danger" disabled={!matches} loading={close.isPending}>
          Close business
        </Button>
      </form>
    </>
  );
}
