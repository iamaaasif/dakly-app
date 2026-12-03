import { Inject } from '@nestjs/common';
import { z } from 'zod';

import { HandlesJob, type JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import { ContactFollowUpRemindersService } from '../contact-follow-up-reminders.service';

export const REMIND_DUE_CONTACT_FOLLOW_UPS = 'remind-due-contact-follow-ups';

// A platform sweep resolves the shop for each batch.
const payload = z.strictObject({});

@HandlesJob({ queue: QUEUES.transactional, name: REMIND_DUE_CONTACT_FOLLOW_UPS })
export class RemindDueContactFollowUpsJob implements JobHandler {
  constructor(
    @Inject(ContactFollowUpRemindersService)
    private readonly reminders: ContactFollowUpRemindersService,
  ) {}

  async handle(data: unknown) {
    payload.parse(data);
    await this.reminders.remindDue();
  }
}
