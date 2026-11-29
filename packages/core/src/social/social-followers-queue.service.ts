import { InjectQueue } from '@nestjs/bullmq';
import { Inject, Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';

import { ChannelConnectionsService } from '../channels/channel-connections.service';
import { Clock } from '../platform/clock';
import { QUEUES } from '../platform/queue/queues';
import { DAY_MS } from '../platform/time';
import { REFRESH_FOLLOWER_COUNTS } from './jobs/refresh-follower-counts.job';

@Injectable()
export class SocialFollowersQueueService {
  constructor(
    @Inject(ChannelConnectionsService) private readonly channels: ChannelConnectionsService,
    @Inject(Clock) private readonly clock: Clock,
    @InjectQueue(QUEUES.sync) private readonly queue: Queue,
  ) {}

  async enqueueRefreshes() {
    const day = this.clock.now().toISOString().slice(0, 10);
    let after: string | null = null;
    for (;;) {
      const storeIds = await this.channels.storesWithPostingConnections(after);
      const last = storeIds.at(-1);
      if (!last) return;
      await this.queue.addBulk(
        storeIds.map((storeId) => ({
          name: REFRESH_FOLLOWER_COUNTS,
          data: { storeId },
          // One job per store and day: a sweep that overlaps the last one adds nothing.
          opts: {
            jobId: `${REFRESH_FOLLOWER_COUNTS}-${storeId}-${day}`,
            attempts: 3,
            backoff: { type: 'exponential', delay: 60_000 },
            removeOnComplete: { age: DAY_MS / 1_000 },
            removeOnFail: 100,
          },
        })),
      );
      after = last;
    }
  }
}
