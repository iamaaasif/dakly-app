import type { gateways, paymentCallbackSchema } from '@dakly/contracts/payments';

export type PaymentGateway = (typeof gateways)[number];

export type CreatePaymentInput = {
  amountPoisha: number;
  orderReference: string;
  callbackUrl: string;
};

export type CreatePaymentResult = {
  gatewayPaymentId: string;
  redirectUrl: string;
};

export type PaymentStatus =
  | { status: 'pending' | 'failed' | 'cancelled' }
  | {
      status: 'paid';
      amountPoisha: number;
      currency: string;
      merchantReference: string;
      transactionId: string;
    };

export type RefundInput = {
  gatewayPaymentId: string;
  gatewayTransactionId: string;
  amountPoisha: number;
  reason: string;
};

// A thrown error means the outcome is unknown; the caller keeps the amount reserved. `rejected`
// is a confirmed refusal, and `unsupported` means the shop refunds in the gateway's own panel.
export type RefundResult =
  | { status: 'succeeded'; gatewayRefundId: string }
  | { status: 'rejected'; reason: string }
  | { status: 'unsupported' };

// Prefix an account-local event id with the merchant namespace before returning it.
export type PaymentCallback = ReturnType<typeof paymentCallbackSchema.parse>;

// Each shop connects its own merchant account. Dakly never holds shop money.
export type PaymentMerchant =
  { flow: 'billing' } | { flow: 'shop'; credentials: Buffer; mode: 'live' | 'sandbox' };

export type PaymentDriver = {
  readonly gateway: PaymentGateway;
  createPayment(input: CreatePaymentInput, merchant: PaymentMerchant): Promise<CreatePaymentResult>;
  getStatus(gatewayPaymentId: string, merchant: PaymentMerchant): Promise<PaymentStatus>;
  refund(input: RefundInput, merchant: PaymentMerchant): Promise<RefundResult>;
  readonly callbackHeaders: readonly string[];
  callbackReference(rawBody: Buffer): string | undefined;
  verifyCallback(
    rawBody: Buffer,
    headers: Readonly<Record<string, string | string[] | undefined>>,
    merchant: PaymentMerchant,
  ): PaymentCallback | undefined;
};
