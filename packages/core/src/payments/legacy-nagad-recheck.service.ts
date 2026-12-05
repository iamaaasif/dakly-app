import { Inject, Injectable } from '@nestjs/common';

import { Clock } from '../platform/clock';
import { OutboxService } from '../platform/outbox/outbox.service';
import { JOB_POLL_INTERVAL_MS } from '../platform/time';
import { PaymentsRepository } from './payments.repository';

type Intent = Awaited<ReturnType<PaymentsRepository['listForOrder']>>[number];

const recheckableStatuses: readonly Intent['status'][] = ['pending', 'expired', 'failed'];
const orderPurposes: readonly Intent['purpose'][] = ['order_advance', 'order_full'];

function isLiveNagadOrder(intent: Intent) {
  return (
    intent.flow === 'shop' &&
    intent.gateway === 'nagad' &&
    !intent.isSandbox &&
    intent.orderId !== null &&
    orderPurposes.includes(intent.purpose)
  );
}

export function canRecheckLegacyNagad(intent: Intent) {
  return (
    isLiveNagadOrder(intent) &&
    recheckableStatuses.includes(intent.status) &&
    Boolean(intent.credentialId && intent.gatewayPaymentId) &&
    !intent.gatewayTransactionId &&
    !intent.succeededAt &&
    intent.verifiedAmountPoisha === null &&
    intent.refundedPoisha === 0 &&
    intent.reservedRefundPoisha === 0
  );
}

export function confirmsExpiredLegacyCancellation(intent: Intent) {
  return (
    (intent.status === 'expired' || intent.status === 'failed') && canRecheckLegacyNagad(intent)
  );
}

@Injectable()
export class LegacyNagadRecheckService {
  constructor(
    @Inject(Clock) private readonly clock: Clock,
    @Inject(PaymentsRepository) private readonly payments: PaymentsRepository,
    @Inject(OutboxService) private readonly outbox: OutboxService,
  ) {}

  // The caller locks the order and its payment rows. A due check or a recent attempt already
  // has a chance to finish, so repeated requests cannot keep starting verification.
  async schedule(storeId: string, intents: Intent[]) {
    const now = this.clock.now();
    const cutoff = now.getTime() - JOB_POLL_INTERVAL_MS;
    let scheduledPayments = 0;
    for (const intent of intents) {
      if (!canRecheckLegacyNagad(intent) || intent.updatedAt.getTime() > cutoff) continue;
      if (intent.nextCheckAt && intent.nextCheckAt <= now) continue;
      const updated = await this.payments.update(storeId, intent.id, intent.status, {
        nextCheckAt: now,
        updatedAt: now,
      });
      if (updated !== 'updated') continue;
      await this.outbox.publish({
        type: 'payment.verification_requested',
        storeId,
        occurredAt: now.toISOString(),
        payload: { paymentIntentId: intent.id },
      });
      scheduledPayments++;
    }
    return { scheduledPayments };
  }
}
