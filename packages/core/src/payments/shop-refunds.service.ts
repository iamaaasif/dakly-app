import { Injectable } from '@nestjs/common';

import {
  shopRefundApprovalLimitPoisha,
  type RecordedShopRefund,
  type RecordShopRefund,
} from '@dakly/contracts/payments';
import type { StoreAccess } from '@dakly/contracts/team';

import { AuditService } from '../audit/audit.service';
import { TotpService } from '../auth/totp.service';
import { OrderAdvancesService } from '../orders/order-advances.service';
import { Clock } from '../platform/clock';
import { StoreTransaction } from '../platform/database/store-transaction';
import { AppError } from '../platform/errors/app-error';
import { TeamService } from '../team/team.service';
import { PAYMENT_ERRORS } from './payments.errors';
import { PaymentsRepository } from './payments.repository';
import { ShopRefundsRepository, type ShopRefundRecord } from './shop-refunds.repository';

type RefundRequest = Pick<ShopRefundRecord, 'orderId' | 'paymentIntentId' | 'userId'> & {
  input: RecordShopRefund;
  access: StoreAccess;
  ip: string;
};

const refundError = (code: keyof typeof PAYMENT_ERRORS) => new AppError(code, PAYMENT_ERRORS[code]);

@Injectable()
export class ShopRefundsService {
  constructor(
    private readonly repository: ShopRefundsRepository,
    private readonly audit: AuditService,
    private readonly transaction: StoreTransaction,
    private readonly clock: Clock,
    private readonly team: TeamService,
    private readonly totp: TotpService,
    private readonly orders: OrderAdvancesService,
    private readonly payments: PaymentsRepository,
  ) {}

  async recordFromMerchantPanel(
    storeId: string,
    request: RefundRequest,
  ): Promise<RecordedShopRefund> {
    if (!this.team.canRecordShopRefund(request.access)) throw refundError('SHOP_REFUND_FORBIDDEN');
    const {
      input: { code, ...details },
      userId,
      orderId,
      paymentIntentId,
    } = request;
    const input = { ...details, userId, orderId, paymentIntentId, approvedWithTwoFactor: false };
    const owner = await this.approve(storeId, input, code, request.ip);

    return this.transaction.runLocked(storeId, async () => {
      const access = await this.team.accessFor(storeId, userId);
      if (!access || !this.team.canRecordShopRefund(access))
        throw refundError('SHOP_REFUND_FORBIDDEN');
      if (owner && (await this.team.enabledOwnerId(storeId)) !== owner)
        throw refundError('SHOP_REFUND_TWO_FACTOR_REQUIRED');
      return this.orders.recordPaid(
        storeId,
        orderId,
        async (isAdvanceSourceKnown) => {
          if (!isAdvanceSourceKnown) throw refundError('SHOP_REFUND_LEGACY_BALANCE');
          const refund = await this.recordShopRefund(storeId, input);
          return {
            paidPoisha: await this.payments.receivedForOrder(storeId, orderId),
            result: {
              id: refund.id,
              status: 'recorded_manually' as const,
              amountPoisha: refund.amountPoisha,
            },
          };
        },
        { kind: 'user', userId },
      );
    });
  }

  private async approve(
    storeId: string,
    input: ShopRefundRecord,
    code: string | undefined,
    ip: string,
  ) {
    if (input.amountPoisha <= shopRefundApprovalLimitPoisha) return;
    if (await this.repository.alreadyApproved(storeId, input)) {
      input.approvedWithTwoFactor = true;
      return;
    }
    const payment = await this.payments.find(storeId, input.paymentIntentId);
    if (payment?.orderId !== input.orderId) throw refundError('PAYMENT_LINK_NOT_FOUND');
    const owner = await this.team.enabledOwnerId(storeId);
    if (!owner || !code) throw refundError('SHOP_REFUND_TWO_FACTOR_REQUIRED');
    await this.totp.verifyActionCode(owner, code, ip);
    input.approvedWithTwoFactor = true;
    return owner;
  }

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
    if (input.amountPoisha > shopRefundApprovalLimitPoisha && !input.approvedWithTwoFactor)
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
