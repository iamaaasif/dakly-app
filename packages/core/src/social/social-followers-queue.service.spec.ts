import { describe, expect, it, vi } from 'vitest';

import type { ChannelConnectionsService } from '../channels/channel-connections.service';
import { SocialFollowersQueueService } from './social-followers-queue.service';

describe('SocialFollowersQueueService', () => {
  it('queues one job per store and day, reading stores a page at a time', async () => {
    const pages = [['s1', 's2'], ['s3'], []];
    const asked: (string | null)[] = [];
    const channels = {
      storesWithPostingConnections: async (after: string | null) => {
        asked.push(after);
        return pages.shift() ?? [];
      },
    } as unknown as ChannelConnectionsService;
    const addBulk = vi.fn(async () => []);
    const service = new SocialFollowersQueueService(
      channels,
      { now: () => new Date('2026-11-29T05:00:00Z') },
      { addBulk } as unknown as ConstructorParameters<typeof SocialFollowersQueueService>[2],
    );
    await service.enqueueRefreshes();
    expect(asked).toEqual([null, 's2', 's3']);
    const queued = addBulk.mock.calls.flatMap(
      ([jobs]) => jobs as unknown as { data: unknown; opts: { jobId: string } }[],
    );
    expect(queued.map((job) => job.opts.jobId)).toEqual([
      'refresh-follower-counts-s1-2026-11-29',
      'refresh-follower-counts-s2-2026-11-29',
      'refresh-follower-counts-s3-2026-11-29',
    ]);
    expect(queued[0]!.data).toEqual({ storeId: 's1' });
  });
});
