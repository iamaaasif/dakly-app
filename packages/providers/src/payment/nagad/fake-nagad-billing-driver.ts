import { createHash } from 'node:crypto';

import { z } from 'zod';

import type {
  CreatePaymentInput,
  CreatePaymentResult,
  PaymentCallback,
  PaymentMerchant,
  PaymentStatus,
} from '../payment-driver';
import { NagadPaymentDriver } from './nagad-payment-driver';

const fakePrefix = 'local-nagad-';
const referenceSchema = z.strictObject({
  merchantReference: z.string().min(1),
  amountPoisha: z.number().int().positive(),
});

export class FakeNagadBillingDriver extends NagadPaymentDriver {
  override async createPayment(
    input: CreatePaymentInput,
    merchant: PaymentMerchant,
  ): Promise<CreatePaymentResult> {
    if (merchant.flow !== 'billing') return super.createPayment(input, merchant);

    const reference = referenceSchema.parse({
      merchantReference: input.orderReference,
      amountPoisha: input.amountPoisha,
    });
    // The API starts payment and the worker verifies it in a separate process.
    const gatewayPaymentId =
      fakePrefix + Buffer.from(JSON.stringify(reference)).toString('base64url');
    const callback = new URL(input.callbackUrl);
    callback.searchParams.set('paymentRefId', gatewayPaymentId);
    callback.searchParams.set('status', 'Success');
    callback.searchParams.set('merchantReference', input.orderReference);
    return { gatewayPaymentId, redirectUrl: callback.href };
  }

  override async getStatus(
    gatewayPaymentId: string,
    merchant: PaymentMerchant,
  ): Promise<PaymentStatus> {
    if (merchant.flow !== 'billing') return super.getStatus(gatewayPaymentId, merchant);

    const reference = parseLocalReference(gatewayPaymentId);
    if (!reference) return { status: 'failed' };
    return {
      ...reference,
      status: 'paid',
      currency: 'BDT',
      transactionId: fakePrefix + createHash('sha256').update(gatewayPaymentId).digest('hex'),
    };
  }

  override verifyCallback(
    rawBody: Buffer,
    headers: Readonly<Record<string, string | string[] | undefined>>,
    merchant: PaymentMerchant,
  ): PaymentCallback | undefined {
    if (merchant.flow !== 'billing') return super.verifyCallback(rawBody, headers, merchant);

    const merchantReference = this.callbackReference(rawBody);
    if (merchantReference)
      return {
        eventId: fakePrefix + createHash('sha256').update(rawBody).digest('hex'),
        merchantReference,
      };
  }
}

function parseLocalReference(id: string) {
  if (!id.startsWith(fakePrefix)) return;
  try {
    const input: unknown = JSON.parse(
      Buffer.from(id.slice(fakePrefix.length), 'base64url').toString('utf8'),
    );
    const parsed = referenceSchema.safeParse(input);
    if (parsed.success) return parsed.data;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
}
