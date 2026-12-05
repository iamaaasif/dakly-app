'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';

import {
  resolveRefundRequestSchema,
  type PendingRefund,
  type ResolveRefundRequest,
} from '@dakly/contracts/admin-refunds';
import { formatMoney } from '@dakly/contracts/money';
import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { Checkbox } from '@dakly/ui/checkbox';
import { Input } from '@dakly/ui/input';

import { usePendingRefunds, useResolveRefund } from '../api/refunds';
import { formatDate } from '@/lib/format-date';

const resolveFormSchema = z.object({
  gatewayReference: z.string().trim().max(100),
  reason: z.string().trim().min(10).max(1000),
  confirmed: z.literal(true),
});
type ResolveFormValues = z.infer<typeof resolveFormSchema>;

function ResolveForm({ storeId, refund }: { storeId: string; refund: PendingRefund }) {
  const resolve = useResolveRefund(storeId, refund.id);
  const form = useForm<ResolveFormValues>({
    resolver: zodResolver(resolveFormSchema),
    defaultValues: { gatewayReference: '', reason: '' },
  });
  const submit = (outcome: ResolveRefundRequest['outcome']) =>
    form.handleSubmit((values) => {
      const request = resolveRefundRequestSchema.safeParse({ ...values, outcome });
      if (request.success) resolve.mutate(request.data);
      else form.setError('gatewayReference', { message: 'Enter the reference from the panel' });
    });
  return (
    <form className="space-y-3" onSubmit={(event) => event.preventDefault()}>
      <label htmlFor={`${refund.id}-reference`}>Reference from the gateway panel</label>
      <Input id={`${refund.id}-reference`} {...form.register('gatewayReference')} />
      <label htmlFor={`${refund.id}-reason`}>Reason (10–1000 characters)</label>
      <Input id={`${refund.id}-reason`} {...form.register('reason')} />
      <Controller
        control={form.control}
        name="confirmed"
        render={({ field }) => (
          <label className="flex items-start gap-2">
            <Checkbox
              checked={field.value === true}
              onCheckedChange={(checked) => field.onChange(checked === true ? true : undefined)}
            />
            <span>This is what the gateway panel shows. It cannot be undone.</span>
          </label>
        )}
      />
      {Object.entries(form.formState.errors).length > 0 ? (
        <p role="alert" className="text-danger">
          Give a reason, confirm, and add the reference when the refund went through.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" loading={resolve.isPending} onClick={submit('refunded')}>
          Refund went through
        </Button>
        <Button
          type="button"
          variant="secondary"
          loading={resolve.isPending}
          onClick={submit('not_refunded')}
        >
          Refund did not happen
        </Button>
      </div>
      {resolve.error ? (
        <p role="alert" className="text-danger">
          {resolve.error.message}
        </p>
      ) : null}
    </form>
  );
}

export function PendingRefunds({ storeId }: { storeId: string }) {
  const { data } = usePendingRefunds(storeId);
  if (!data?.refunds.length) return null;
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">Refunds waiting on the gateway</h2>
      <p>
        The gateway did not answer, so the amount is still held. Check the gateway panel and say
        what happened.
      </p>
      {data.refunds.map((refund) => (
        <Card key={refund.id} className="space-y-3">
          <p className="font-semibold">
            {formatMoney(refund.amountPoisha)} asked {formatDate(refund.createdAt)}
          </p>
          <p className="break-words text-text-muted">{refund.reason}</p>
          <ResolveForm storeId={storeId} refund={refund} />
        </Card>
      ))}
    </section>
  );
}
