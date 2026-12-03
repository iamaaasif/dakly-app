import { Inject } from '@nestjs/common';
import { z } from 'zod';

import { HandlesJob, type JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import { SubscriptionRemindersService } from '../subscription-reminders.service';

export const REMIND_SUBSCRIPTION_BEFORE_DUE = 'remind-subscription-before-due';
const reminderSchema = z.strictObject({ storeId: z.uuid() });

@HandlesJob({ queue: QUEUES.payments, name: REMIND_SUBSCRIPTION_BEFORE_DUE })
export class RemindSubscriptionBeforeDueJob implements JobHandler {
  constructor(
    @Inject(SubscriptionRemindersService) private readonly reminders: SubscriptionRemindersService,
  ) {}

  async handle(data: unknown) {
    const { storeId } = reminderSchema.parse(data);
    await this.reminders.remindBeforeDue(storeId);
  }
}
