import { Inject } from '@nestjs/common';
import { z } from 'zod';

import { subscriptionPastDueEventSchema } from '@dakly/contracts/events/billing';

import { HandlesEvent } from '../../platform/outbox/handles-event';
import type { JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import {
  SUBSCRIPTION_REMINDER_RETRY_MS,
  SubscriptionRemindersService,
} from '../subscription-reminders.service';

const eventSchema = subscriptionPastDueEventSchema.extend({ id: z.uuid() });

@HandlesEvent('subscription.past_due', {
  queue: QUEUES.transactional,
  retryBackoffMs: SUBSCRIPTION_REMINDER_RETRY_MS,
})
export class EmailOnSubscriptionPastDue implements JobHandler {
  constructor(
    @Inject(SubscriptionRemindersService) private readonly reminders: SubscriptionRemindersService,
  ) {}

  async handle(data: unknown) {
    const { storeId, occurredAt, payload } = eventSchema.parse(data);
    await this.reminders.sendDunning(
      storeId,
      payload.subscriptionId,
      new Date(occurredAt),
      payload.attempt,
    );
  }
}
