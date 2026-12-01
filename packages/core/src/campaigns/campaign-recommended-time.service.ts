import { Inject, Injectable } from '@nestjs/common';

import type {
  CampaignRecommendedTimeQuery,
  CampaignRecommendedTimeResponse,
} from '@dakly/contracts/campaigns';

import {
  CampaignEngagementRepository,
  type EngagementSlot,
} from './campaign-engagement.repository';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const DHAKA_OFFSET_MS = 6 * HOUR_MS;
const HISTORY_DAYS = 90;
// A few receipts say nothing about habits, so a shop with less history gets no recommendation.
const MIN_RECEIPTS = 30;
// Time to approve and finish the audience check before the suggested hour.
const LEAD_MS = HOUR_MS;
// Matches the approval rule: a Messenger send time is at most 23 hours ahead.
const MESSENGER_LIMIT_MS = 23 * HOUR_MS;

// The next moment that is this weekday and hour on a Dhaka clock, at least `LEAD_MS` from now.
export function nextOccurrence(slot: EngagementSlot, now: Date): Date {
  const local = now.getTime() + DHAKA_OFFSET_MS;
  const dayStart = Math.floor(local / DAY_MS) * DAY_MS;
  const daysAhead = (slot.weekday - new Date(dayStart).getUTCDay() + 7) % 7;
  let moment = dayStart + daysAhead * DAY_MS + slot.hour * HOUR_MS;
  if (moment < local + LEAD_MS) moment += 7 * DAY_MS;
  return new Date(moment - DHAKA_OFFSET_MS);
}

@Injectable()
export class CampaignRecommendedTimeService {
  constructor(
    @Inject(CampaignEngagementRepository) private readonly repository: CampaignEngagementRepository,
  ) {}

  // Read receipts show when people look at their phone. SMS has none, so delivery times stand in.
  async recommend(
    storeId: string,
    { channel }: CampaignRecommendedTimeQuery,
    now = new Date(),
  ): Promise<CampaignRecommendedTimeResponse> {
    const since = new Date(now.getTime() - HISTORY_DAYS * DAY_MS);
    for (const basis of ['read', 'delivered'] as const) {
      const slots = await this.repository.slots(storeId, channel, basis, since);
      if (slots.reduce((sum, slot) => sum + slot.events, 0) < MIN_RECEIPTS) continue;
      const ranked = slots.toSorted(
        (a, b) => b.events - a.events || a.weekday - b.weekday || a.hour - b.hour,
      );
      for (const slot of ranked) {
        const scheduledFor = nextOccurrence(slot, now);
        if (channel === 'messenger' && scheduledFor.getTime() - now.getTime() > MESSENGER_LIMIT_MS)
          continue;
        return { scheduledFor: scheduledFor.toISOString(), basis };
      }
    }
    return { scheduledFor: null, basis: null };
  }
}
