import { Injectable } from '@nestjs/common';

import { AuditService } from '../audit/audit.service';
import { Clock } from '../platform/clock';
import { StoreTransaction } from '../platform/database/store-transaction';
import { AppError } from '../platform/errors/app-error';
import { PAYMENT_ERRORS } from './payments.errors';
import { ShopRefundsRepository, type ShopRefundRecord } from './shop-refunds.repository';

const OWNER_APPROVAL_LIMIT_POISHA = 500_000;

@Injectable()
export class ShopRefundsService {
  constructor(
    private readonly repository: ShopRefundsRepository,
    private readonly audit: AuditService,
    private readonly transaction: StoreTransaction,
    private readonly clock: Clock,
  ) {}

  // The caller records a refund completed in the Nagad merchant panel. Approval comes from
  // the owner verification flow and is never read from a request's refund fields.
  async recordShopRefund(storeId: string, request: ShopRefundRecord) {
    const input = {
      ...request,
      reason: request.reason.trim(),
      gatewayReference: request.gatewayReference.trim(),
    };
    if (!validRefundDetails(input))
      throw new AppError('SHOP_REFUND_DETAILS_INVALID', PAYMENT_ERRORS.SHOP_REFUND_DETAILS_INVALID);
    if (!Number.isSafeInteger(input.amountPoisha) || input.amountPoisha <= 0)
      throw new AppError('SHOP_REFUND_AMOUNT_INVALID', PAYMENT_ERRORS.SHOP_REFUND_AMOUNT_INVALID);
    if (input.amountPoisha > OWNER_APPROVAL_LIMIT_POISHA && !input.approvedWithTwoFactor)
      throw new AppError(
        'SHOP_REFUND_TWO_FACTOR_REQUIRED',
        PAYMENT_ERRORS.SHOP_REFUND_TWO_FACTOR_REQUIRED,
      );
    return this.transaction.runLocked(storeId, async () => {
      const { refund, recorded } = await this.repository.record(storeId, input, this.clock.now());
      if (recorded)
        await this.audit.record(storeId, {
          actor: { kind: 'user', userId: input.userId },
          action: 'payment.refund_recorded',
          entityType: 'payment',
          entityId: input.paymentIntentId,
          reason: input.reason,
          after: { state: 'recorded_manually' },
        });
      return refund;
    });
  }
}

function validRefundDetails({ reason, gatewayReference }: ShopRefundRecord) {
  return (
    reason.length > 0 &&
    reason.length <= 200 &&
    gatewayReference.length >= 3 &&
    gatewayReference.length <= 100
  );
}
