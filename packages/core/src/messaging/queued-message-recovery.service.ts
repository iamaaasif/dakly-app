import { Inject, Injectable } from '@nestjs/common';

import { Clock } from '../platform/clock';
import { OutboxService } from '../platform/outbox/outbox.service';
import { OutboundMessagingRepository } from './outbound-messaging.repository';

const OUTBOX_BATCH_SIZE = 500;

@Injectable()
export class QueuedMessageRecoveryService {
  constructor(
    @Inject(OutboundMessagingRepository) private readonly outbound: OutboundMessagingRepository,
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async cancelBeforeRecovery(storeId: string): Promise<void> {
    const failed = await this.outbound.failUnclaimedForRecovery(storeId);
    const occurredAt = this.clock.now().toISOString();
    for (let start = 0; start < failed.length; start += OUTBOX_BATCH_SIZE) {
      await this.outbox.publishAll(
        failed.slice(start, start + OUTBOX_BATCH_SIZE).map((payload) => ({
          type: 'message.failed',
          storeId,
          occurredAt,
          payload: { ...payload, errorCode: 'store_inactive' },
        })),
      );
    }
  }
}
