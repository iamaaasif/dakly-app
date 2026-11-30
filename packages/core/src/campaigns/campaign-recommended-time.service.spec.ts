import { describe, expect, it } from 'vitest';

import type {
  CampaignEngagementRepository,
  EngagementSlot,
} from './campaign-engagement.repository';
import {
  CampaignRecommendedTimeService,
  nextOccurrence,
} from './campaign-recommended-time.service';

// Monday 2026-11-09 12:00 in Dhaka.
const now = new Date('2026-11-09T06:00:00Z');

function serviceWith(slots: { read?: EngagementSlot[]; delivered?: EngagementSlot[] }) {
  const repository = {
    slots: (_store: string, _channel: string, receipt: 'read' | 'delivered') =>
      Promise.resolve(slots[receipt] ?? []),
  } as unknown as CampaignEngagementRepository;
  return new CampaignRecommendedTimeService(repository);
}

describe('nextOccurrence', () => {
  it('finds the coming Friday 19:00 in Dhaka time', () => {
    expect(nextOccurrence({ weekday: 5, hour: 19, events: 1 }, now).toISOString()).toBe(
      '2026-11-13T13:00:00.000Z',
    );
  });

  it('moves to next week when the hour is under an hour away', () => {
    expect(nextOccurrence({ weekday: 1, hour: 12, events: 1 }, now).toISOString()).toBe(
      '2026-11-16T06:00:00.000Z',
    );
  });
});

describe('recommend', () => {
  it('takes the slot with the most reads', async () => {
    const service = serviceWith({
      read: [
        { weekday: 2, hour: 20, events: 10 },
        { weekday: 5, hour: 19, events: 40 },
      ],
    });
    expect(await service.recommend('store', { channel: 'sms' }, now)).toEqual({
      scheduledFor: '2026-11-13T13:00:00.000Z',
      basis: 'read',
    });
  });

  it('falls back to delivered receipts when there are too few reads', async () => {
    const service = serviceWith({
      read: [{ weekday: 5, hour: 19, events: 3 }],
      delivered: [{ weekday: 2, hour: 20, events: 60 }],
    });
    expect(await service.recommend('store', { channel: 'sms' }, now)).toEqual({
      scheduledFor: '2026-11-10T14:00:00.000Z',
      basis: 'delivered',
    });
  });

  it('gives nothing when the history is too short', async () => {
    const service = serviceWith({ delivered: [{ weekday: 2, hour: 20, events: 5 }] });
    expect(await service.recommend('store', { channel: 'sms' }, now)).toEqual({
      scheduledFor: null,
      basis: null,
    });
  });

  it('skips slots a Messenger campaign cannot be scheduled for', async () => {
    const service = serviceWith({
      read: [
        { weekday: 5, hour: 19, events: 40 },
        { weekday: 1, hour: 21, events: 20 },
      ],
    });
    expect(await service.recommend('store', { channel: 'messenger' }, now)).toEqual({
      scheduledFor: '2026-11-09T15:00:00.000Z',
      basis: 'read',
    });
  });
});
