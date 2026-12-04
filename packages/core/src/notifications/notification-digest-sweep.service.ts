import { InjectQueue } from '@nestjs/bullmq';
import { Inject, Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';

import { QUEUES } from '../platform/queue/queues';
import { DAY_MS, JOB_POLL_INTERVAL_MS } from '../platform/time';
import { PREPARE_NOTIFICATION_DIGEST } from './jobs/prepare-notification-digest.job';
import { digestPeriod } from './notification-digest-period';
import { NotificationDigestRecipientService } from './notification-digest-recipient.service';
import { NotificationDigestService } from './notification-digest.service';

const jobRetention = { age: (8 * DAY_MS) / 1000 };

@Injectable()
export class NotificationDigestSweepService {
  constructor(
    @Inject(NotificationDigestService)
    private readonly digests: Pick<NotificationDigestService, 'queuedTarget'>,
    @InjectQueue(QUEUES.bulk) private readonly queue: Pick<Queue, 'add'>,
    @Inject(NotificationDigestRecipientService)
    private readonly recipients: Pick<NotificationDigestRecipientService, 'hasCurrentConsent'>,
  ) {}

  async enqueue(storeId: string) {
    const target = await this.digests.queuedTarget(storeId);
    if (!target) return;
    const { ownerUserId, cadence } = target;
    if (!(await this.recipients.hasCurrentConsent(storeId, ownerUserId))) return;
    const period = digestPeriod(target);
    await this.queue.add(
      PREPARE_NOTIFICATION_DIGEST,
      { storeId, ...target },
      {
        jobId: `${PREPARE_NOTIFICATION_DIGEST}-${storeId}-${ownerUserId}-${cadence}-${period}`,
        attempts: 3,
        backoff: { type: 'exponential', delay: JOB_POLL_INTERVAL_MS },
        removeOnComplete: jobRetention,
        removeOnFail: jobRetention,
      },
    );
  }
}
