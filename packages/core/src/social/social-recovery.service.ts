import { Inject, Injectable } from '@nestjs/common';

import { Clock } from '../platform/clock';
import { OutboxService } from '../platform/outbox/outbox.service';
import { SocialRescheduleRepository } from './social-reschedule.repository';
import { socialError } from './social.errors';

const OUTBOX_BATCH_SIZE = 500;

@Injectable()
export class SocialRecoveryService {
  constructor(
    @Inject(SocialRescheduleRepository) private readonly targets: SocialRescheduleRepository,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(OutboxService) private readonly outbox: OutboxService,
  ) {}

  async cancelBeforeRecovery(storeId: string) {
    const now = this.clock.now();
    const failure = socialError('POST_STORE_INACTIVE');
    const retired = await this.targets.retireForRecovery(
      storeId,
      now,
      failure.code,
      failure.message,
    );
    for (let start = 0; start < retired.length; start += OUTBOX_BATCH_SIZE)
      await this.outbox.publishAll(
        retired.slice(start, start + OUTBOX_BATCH_SIZE).map((payload) => ({
          type: 'post.failed',
          storeId,
          occurredAt: now.toISOString(),
          payload: { ...payload, errorCode: failure.code },
        })),
      );
  }
}
