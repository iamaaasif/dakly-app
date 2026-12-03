import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  SettlementRecordRefundInput,
  SettlementRefundInput,
} from '@dakly/contracts/admin-reconciliation';
import type {
  PendingRefundsResponse,
  RefundablePaymentsResponse,
  RefundResponse,
  ResolveRefundRequest,
} from '@dakly/contracts/admin-refunds';

import { adminApi } from '@/lib/api-client';

const paymentsKey = (storeId: string) => ['refundable-payments', storeId] as const;

export const useRefundablePayments = (storeId: string) =>
  useQuery({
    queryKey: paymentsKey(storeId),
    queryFn: () => adminApi<RefundablePaymentsResponse>(`stores/${storeId}/refunds/payments`),
  });

export type RefundTarget = { storeId: string } | { lineId: string };
const settlementPaymentKey = (lineId: string) => ['settlement-line-payment', lineId] as const;
const settlementPath = (lineId: string) => `reconciliation/lines/${lineId}/refund`;

export const useSettlementRefundPayment = (lineId: string) =>
  useQuery({
    queryKey: settlementPaymentKey(lineId),
    queryFn: () => adminApi<RefundablePaymentsResponse>(settlementPath(lineId)),
  });

const pendingKey = (storeId: string) => ['pending-refunds', storeId] as const;

export const usePendingRefunds = (storeId: string) =>
  useQuery({
    queryKey: pendingKey(storeId),
    queryFn: () => adminApi<PendingRefundsResponse>(`stores/${storeId}/refunds/pending`),
  });

// A gateway with no refund API (Nagad) takes the record path; the others call the gateway.
export function useIssueRefund(target: RefundTarget, paymentIntentId: string, isManual: boolean) {
  const client = useQueryClient();
  const suffix = isManual ? '/record' : '';
  return useMutation({
    mutationFn: (input: SettlementRefundInput | SettlementRecordRefundInput) => {
      if ('storeId' in target)
        return adminApi<RefundResponse>(`stores/${target.storeId}/refunds${suffix}`, {
          ...input,
          paymentIntentId,
        });
      return adminApi<RefundResponse>(`${settlementPath(target.lineId)}${suffix}`, input);
    },
    onSettled: () => {
      const keys =
        'storeId' in target
          ? [paymentsKey(target.storeId), pendingKey(target.storeId)]
          : [settlementPaymentKey(target.lineId), ['refundable-payments'], ['pending-refunds']];
      return Promise.all(
        [...keys, ['stalled-refunds']].map((queryKey) => client.invalidateQueries({ queryKey })),
      );
    },
  });
}

export function useResolveRefund(storeId: string, refundId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: ResolveRefundRequest) =>
      adminApi<RefundResponse>(`stores/${storeId}/refunds/${refundId}/resolve`, input),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: paymentsKey(storeId) }),
        client.invalidateQueries({ queryKey: pendingKey(storeId) }),
      ]),
  });
}
