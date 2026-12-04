import { Inject } from '@nestjs/common';
import { z } from 'zod';

import { loadEnv } from '../../platform/config/env';
import { HandlesJob, type JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import { whatsappDigestConfig } from '../notification-digest-config';
import { NotificationDigestSweepService } from '../notification-digest-sweep.service';

export const QUEUE_NOTIFICATION_DIGESTS = 'queue-notification-digests';
// The scheduler is global. Configuration identifies the shop with an approved sender.
const payload = z.strictObject({});

@HandlesJob({ queue: QUEUES.bulk, name: QUEUE_NOTIFICATION_DIGESTS })
export class QueueNotificationDigestsJob implements JobHandler {
  constructor(
    @Inject(NotificationDigestSweepService) private readonly sweep: NotificationDigestSweepService,
  ) {}

  async handle(data: unknown) {
    payload.parse(data);
    const config = whatsappDigestConfig(loadEnv());
    if (config) await this.sweep.enqueue(config.storeId);
  }
}
