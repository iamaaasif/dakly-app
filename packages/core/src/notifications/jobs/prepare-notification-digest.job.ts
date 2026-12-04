import { Inject } from '@nestjs/common';
import { z } from 'zod';

import { HandlesJob, type JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import { NotificationDigestService } from '../notification-digest.service';

export const PREPARE_NOTIFICATION_DIGEST = 'prepare-notification-digest';

const payload = z.strictObject({
  storeId: z.uuid(),
  ownerUserId: z.uuid(),
  cadence: z.enum(['daily', 'weekly']),
  day: z.iso.date(),
});

@HandlesJob({ queue: QUEUES.bulk, name: PREPARE_NOTIFICATION_DIGEST })
export class PrepareNotificationDigestJob implements JobHandler {
  constructor(
    @Inject(NotificationDigestService)
    private readonly digests: Pick<NotificationDigestService, 'prepareWhatsApp'>,
  ) {}

  async handle(data: unknown) {
    const { storeId, ...target } = payload.parse(data);
    // Returning the content would persist private shop figures in BullMQ.
    await this.digests.prepareWhatsApp(storeId, target);
  }
}
