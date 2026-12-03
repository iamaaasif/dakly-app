'use client';

import { useMutation } from '@tanstack/react-query';

import type {
  StartSubscriptionPayment,
  SubscriptionPaymentCheckout,
} from '@dakly/contracts/payments';
import { Button } from '@dakly/ui/button';

import { useStoreRequest } from '@/lib/store-request';

export function SubscriptionPayNow() {
  const { request } = useStoreRequest();
  const checkout = useMutation({
    gcTime: 0,
    mutationFn: () =>
      request<SubscriptionPaymentCheckout>('/billing/subscription-payment', {
        method: 'POST',
        body: { gateway: 'nagad' } satisfies StartSubscriptionPayment,
      }),
    onSuccess: ({ redirectUrl }) => window.location.assign(redirectUrl),
  });
  return (
    <div>
      <Button size="sm" loading={checkout.isPending} onClick={() => checkout.mutate()}>
        Pay now with Nagad
      </Button>
      {checkout.error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {checkout.error.message}
        </p>
      )}
    </div>
  );
}
