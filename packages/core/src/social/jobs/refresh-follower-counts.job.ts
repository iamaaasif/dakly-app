import { Inject } from '@nestjs/common';
import { z } from 'zod';

import { HandlesJob, type JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import { SocialFollowersService } from '../social-followers.service';

export const REFRESH_FOLLOWER_COUNTS = 'refresh-follower-counts';

const payload = z.strictObject({ storeId: z.uuid() });

@HandlesJob({ queue: QUEUES.sync, name: REFRESH_FOLLOWER_COUNTS })
export class RefreshFollowerCountsJob implements JobHandler {
  constructor(@Inject(SocialFollowersService) private readonly followers: SocialFollowersService) {}

  async handle(data: unknown) {
    const { storeId } = payload.parse(data);
    await this.followers.refreshStore(storeId);
  }
}
