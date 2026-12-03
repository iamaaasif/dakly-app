import { Inject, Injectable } from '@nestjs/common';

import type { PaymentDriver } from '@dakly/providers/payment/payment-driver';

import { hasDatabaseTransactionScope } from '../platform/database/scoped-transactions';
import { AppError } from '../platform/errors/app-error';
import { PAYMENT_DRIVERS } from './payment-drivers';
import { PAYMENT_ERRORS } from './payments.errors';
import { PaymentsRepository } from './payments.repository';
import { PaymentsService } from './payments.service';

// Sends the shop to Dakly's own merchant page. The vendor call runs outside any transaction; the
// intent only moves to pending once the gateway has answered.
@Injectable()
export class BillingPaymentStartService {
  constructor(
    @Inject(PaymentsService) private readonly payments: PaymentsService,
    @Inject(PaymentsRepository) private readonly repository: PaymentsRepository,
    @Inject(PAYMENT_DRIVERS) private readonly drivers: readonly PaymentDriver[],
  ) {}

  async start(storeId: string, intentId: string, callbackUrl: string): Promise<string> {
    if (hasDatabaseTransactionScope())
      throw new AppError('PAYMENT_INSIDE_TRANSACTION', PAYMENT_ERRORS.PAYMENT_INSIDE_TRANSACTION);
    const intent = await this.repository.find(storeId, intentId);
    if (!intent || intent.flow !== 'billing')
      throw new AppError('PAYMENT_INTENT_NOT_FOUND', PAYMENT_ERRORS.PAYMENT_INTENT_NOT_FOUND);
    if (intent.gateway !== 'manual') this.payments.requireAvailableGateway(intent.gateway);
    const driver = this.drivers.find((candidate) => candidate.gateway === intent.gateway);
    if (!driver)
      throw new AppError('PAYMENT_GATEWAY_UNAVAILABLE', PAYMENT_ERRORS.PAYMENT_GATEWAY_UNAVAILABLE);
    const created = await driver.createPayment(
      {
        amountPoisha: intent.amountPoisha,
        orderReference: intent.merchantReference,
        callbackUrl,
      },
      { flow: 'billing' },
    );
    if (intent.purpose === 'subscription') {
      await this.payments.redirected(
        storeId,
        intentId,
        created.gatewayPaymentId,
        created.redirectUrl,
      );
    } else {
      await this.payments.redirected(storeId, intentId, created.gatewayPaymentId);
    }
    return created.redirectUrl;
  }
}
