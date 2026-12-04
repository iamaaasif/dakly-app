import { zodResolver } from '@hookform/resolvers/zod';
import { useContext, useState } from 'react';
import { FormProvider, useForm, useWatch, type UseFormReturn } from 'react-hook-form';
import type { z } from 'zod';

import { formatMoney } from '@dakly/contracts/money';
import type { OrderDetail } from '@dakly/contracts/orders';
import {
  recordShopRefundSchema,
  shopRefundApprovalLimitPoisha,
  type OrderPaymentLink,
} from '@dakly/contracts/payments';
import { takaInput } from '@dakly/contracts/products';
import { Button } from '@dakly/ui/button';
import { Dialog } from '@dakly/ui/dialog';
import { FormField } from '@dakly/ui/form-field';
import { Input } from '@dakly/ui/input';
import { QueryError } from '@dakly/ui/query-error';

import { useOrderPaymentLinks, useRecordOrderRefund } from '../api/order-refunds';
import { SessionInteraction } from '@/components/session-interaction';
import { useSessionContext } from '@/lib/session-context';

const refundableStatuses = ['paid', 'advance_paid', 'refund_due', 'cod_collected'];

export function OrderRefunds({ order }: { order: OrderDetail }) {
  const { data } = useSessionContext();
  const enabled =
    data?.currentStore?.canRecordShopRefund === true &&
    refundableStatuses.includes(order.paymentStatus);
  const query = useOrderPaymentLinks(order.id, enabled);
  const [selection, setSelection] = useState<OrderPaymentLink>();
  const [notice, setNotice] = useState(false);
  if (!enabled) return notice ? <p role="status">Refund recorded.</p> : null;
  const eligible = (query.data ?? []).filter(
    (link) => link.refundablePoisha > 0 && link.gatewayTransactionId,
  );
  return (
    <>
      {query.isError ? (
        <QueryError message="Could not load Nagad payments." onRetry={() => void query.refetch()} />
      ) : null}
      {notice ? (
        <p role="status" className="text-sm text-text">
          Refund recorded.
        </p>
      ) : null}
      <RefundablePayments links={eligible} onSelect={setSelection} />
      {selection ? (
        <OrderRefundDialog
          key={selection.id}
          orderId={order.id}
          payment={selection}
          onClose={() => setSelection(undefined)}
          onRecorded={() => {
            setSelection(undefined);
            setNotice(true);
          }}
        />
      ) : null}
    </>
  );
}

function RefundablePayments({
  links,
  onSelect,
}: {
  links: OrderPaymentLink[];
  onSelect: (link: OrderPaymentLink) => void;
}) {
  if (!links.length) return null;
  return (
    <section aria-label="Nagad payments" className="space-y-2">
      {links.map((link) => (
        <div
          key={link.id}
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2"
        >
          <div className="min-w-0">
            <p className="text-sm font-medium">Nagad payment · {formatMoney(link.amountPoisha)}</p>
            <p className="text-sm wrap-anywhere text-text-muted">{link.gatewayTransactionId}</p>
          </div>
          <Button variant="secondary" onClick={() => onSelect(link)}>
            Record refund
          </Button>
        </div>
      ))}
    </section>
  );
}

function refundFormSchema(remaining: number) {
  return recordShopRefundSchema.extend({
    amountPoisha: takaInput.pipe(
      recordShopRefundSchema.shape.amountPoisha.max(
        remaining,
        'Enter an amount within the refundable balance.',
      ),
    ),
  });
}

type RefundForm = ReturnType<typeof refundFormSchema>;
type RefundValues = z.input<RefundForm>;
type RefundInput = z.output<RefundForm>;

function OrderRefundDialog({
  orderId,
  payment,
  onClose,
  onRecorded,
}: {
  orderId: string;
  payment: OrderPaymentLink;
  onClose: () => void;
  onRecorded: () => void;
}) {
  const blocked = useContext(SessionInteraction);
  const mutation = useRecordOrderRefund(orderId, payment.id, onRecorded);
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const form = useForm<RefundValues, undefined, RefundInput>({
    resolver: zodResolver(refundFormSchema(payment.refundablePoisha)),
    defaultValues: {
      amountPoisha: '',
      reason: '',
      gatewayReference: '',
      idempotencyKey,
    },
  });
  const amount = takaInput.safeParse(useWatch({ control: form.control, name: 'amountPoisha' }));
  const needsCode = amount.success && amount.data > shopRefundApprovalLimitPoisha;

  const submit = form.handleSubmit(({ code, ...details }) => {
    if (needsCode && !code) {
      form.setError('code', { message: 'Enter the current shop owner’s authenticator code.' });
      return;
    }
    mutation.mutate(needsCode ? { ...details, code } : details);
  });

  return (
    <Dialog
      title="Record Nagad refund"
      subtitle="Refund the customer in the Nagad merchant panel before recording it here."
      open
      suspended={blocked}
      onClose={onClose}
      closeDisabled={mutation.isPending}
    >
      <FormProvider {...form}>
        <form method="post" onSubmit={submit} className="space-y-4">
          <RefundFields
            form={form}
            remaining={payment.refundablePoisha}
            needsCode={needsCode}
            pending={mutation.isPending}
          />
          <RefundSubmit pending={mutation.isPending} error={mutation.error?.message} />
        </form>
      </FormProvider>
    </Dialog>
  );
}

function RefundSubmit({ pending, error }: { pending: boolean; error?: string }) {
  return (
    <>
      {error ? (
        <p role="alert" className="text-danger">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end">
        <Button type="submit" loading={pending}>
          Record refund
        </Button>
      </div>
    </>
  );
}

function RefundFields({
  form,
  remaining,
  needsCode,
  pending,
}: {
  form: UseFormReturn<RefundValues, undefined, RefundInput>;
  remaining: number;
  needsCode: boolean;
  pending: boolean;
}) {
  return (
    <fieldset disabled={pending} className="space-y-3">
      <FormField
        name="amountPoisha"
        label="Refund amount in taka"
        hint={`Up to ${formatMoney(remaining)}`}
      >
        {(props) => <Input {...props} {...form.register('amountPoisha')} inputMode="decimal" />}
      </FormField>
      <FormField name="gatewayReference" label="Nagad refund reference">
        {(props) => <Input {...props} {...form.register('gatewayReference')} maxLength={100} />}
      </FormField>
      <FormField name="reason" label="Reason">
        {(props) => <Input {...props} {...form.register('reason')} maxLength={200} />}
      </FormField>
      {needsCode ? (
        <FormField name="code" label="Shop owner’s authenticator code">
          {(props) => (
            <Input
              {...props}
              {...form.register('code', {
                shouldUnregister: true,
                setValueAs: (value: string) => value || undefined,
              })}
              inputMode="numeric"
              autoComplete="one-time-code"
              type="password"
              maxLength={6}
            />
          )}
        </FormField>
      ) : null}
    </fieldset>
  );
}
