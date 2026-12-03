import { describe, expect, it } from 'vitest';

import type { PostingSlot } from '@dakly/contracts/social';

import type { AuditService } from '../audit/audit.service';
import type { ChannelConnectionsService } from '../channels/channel-connections.service';
import type { OrderReportingService } from '../orders/order-reporting.service';
import type { StoreTransaction } from '../platform/database/store-transaction';
import type { StoresService } from '../stores/stores.service';
import { PostingSlotsService } from './posting-slots.service';
import type { SocialRepository } from './social.repository';

function service(postingSlots: PostingSlot[]) {
  return new PostingSlotsService(
    {
      postingConnections: async () => [{ id: 'account', status: 'connected', postingSlots }],
    } as ChannelConnectionsService,
    { timeZone: async () => 'Asia/Dhaka' } as StoresService,
    {} as StoreTransaction,
    {} as AuditService,
    {} as OrderReportingService,
    { now: () => new Date('2026-11-02T06:20:00Z') },
    {
      reservedTimes: async () => [
        { channelConnectionId: 'account', scheduledFor: new Date('2026-11-02T14:30:00Z') },
      ],
    } as SocialRepository,
  );
}

describe('PostingSlotsService', () => {
  it('returns the next three available times, skipping close and reserved slots', async () => {
    const slots = [
      { weekday: 1, time: '12:30' },
      { weekday: 1, time: '13:00' },
      { weekday: 1, time: '20:30' },
      { weekday: 2, time: '12:30' },
      { weekday: 2, time: '20:30' },
    ];
    const result = await service(slots).postingSlots('shop', 'account');
    expect(result.nextOpenTimes).toEqual([
      '2026-11-02T07:00:00.000Z',
      '2026-11-03T06:30:00.000Z',
      '2026-11-03T14:30:00.000Z',
    ]);
  });

  it('returns an empty list when all weekly slots are disabled', async () => {
    const result = await service([]).postingSlots('shop', 'account');
    expect(result.nextOpenTimes).toEqual([]);
  });
});
