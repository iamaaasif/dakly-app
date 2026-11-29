'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';

import { reopenStoreSchema, type ReopenStoreInput } from '@dakly/contracts/admin-shops';
import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { Checkbox } from '@dakly/ui/checkbox';
import { Input } from '@dakly/ui/input';

import { useReopenStore } from '../api/reopen';

export function ReopenPanel({ storeId }: { storeId: string }) {
  const reopen = useReopenStore(storeId);
  const form = useForm<ReopenStoreInput>({
    resolver: zodResolver(reopenStoreSchema),
    defaultValues: { reason: '' },
  });
  return (
    <Card className="space-y-3 p-4">
      <h2 className="text-lg font-semibold">Reopen this shop</h2>
      <p>
        The Owner closed this business. Until the 30 days are over you can undo the closure at the
        Owner&apos;s request.
      </p>
      <form className="space-y-3" onSubmit={form.handleSubmit((values) => reopen.mutate(values))}>
        <label htmlFor="reopen-reason">Reason (at least 10 characters)</label>
        <Input id="reopen-reason" {...form.register('reason')} />
        <Controller
          control={form.control}
          name="confirmed"
          render={({ field }) => (
            <label className="flex items-start gap-2">
              <Checkbox
                checked={field.value === true}
                onCheckedChange={(checked) => field.onChange(checked === true ? true : undefined)}
              />
              <span>
                The shop becomes active and keeps its data. Its subscription stays read only until
                the Owner picks a plan again.
              </span>
            </label>
          )}
        />
        {form.formState.errors.reason || form.formState.errors.confirmed ? (
          <p role="alert" className="text-danger">
            Give a reason of at least 10 characters and confirm.
          </p>
        ) : null}
        <Button type="submit" loading={reopen.isPending}>
          Reopen shop
        </Button>
        {reopen.error ? (
          <p role="alert" className="text-danger">
            {reopen.error.message}
          </p>
        ) : null}
      </form>
    </Card>
  );
}
