import { Inject } from '@nestjs/common';
import { z } from 'zod';

import { HandlesJob, type JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import { SocialFollowersQueueService } from '../social-followers-queue.service';

export const QUEUE_FOLLOWER_REFRESHES = 'queue-follower-refreshes';

// The sweep finds stores with posting accounts across stores.
const payload = z.strictObject({});

@HandlesJob({ queue: QUEUES.sync, name: QUEUE_FOLLOWER_REFRESHES })
export class QueueFollowerRefreshesJob implements JobHandler {
  constructor(
    @Inject(SocialFollowersQueueService) private readonly queue: SocialFollowersQueueService,
  ) {}

  async handle(data: unknown) {
    payload.parse(data);
    await this.queue.enqueueRefreshes();
  }
}
