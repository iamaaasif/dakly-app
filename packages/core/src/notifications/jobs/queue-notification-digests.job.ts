import { Inject } from '@nestjs/common';
import { z } from 'zod';

import { HandlesJob, type JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import { NotificationDigestSweepService } from '../notification-digest-sweep.service';

export const QUEUE_NOTIFICATION_DIGESTS = 'queue-notification-digests';
// The scheduler sweeps shops and carries no store or recipient data.
const payload = z.strictObject({});

@HandlesJob({ queue: QUEUES.bulk, name: QUEUE_NOTIFICATION_DIGESTS })
export class QueueNotificationDigestsJob implements JobHandler {
  constructor(
    @Inject(NotificationDigestSweepService) private readonly sweep: NotificationDigestSweepService,
  ) {}

  async handle(data: unknown) {
    payload.parse(data);
    await this.sweep.enqueue();
  }
}
