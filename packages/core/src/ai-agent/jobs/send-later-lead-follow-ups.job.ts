import { Inject } from '@nestjs/common';
import { z } from 'zod';

import { HandlesJob, type JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import { LaterLeadFollowUpService } from '../later-lead-follow-up.service';

export const SEND_LATER_LEAD_FOLLOW_UPS = 'send-later-lead-follow-ups';
// The sweep reads due conversation ids across stores before processing each store on its own.
const payload = z.strictObject({});

@HandlesJob({ queue: QUEUES.transactional, name: SEND_LATER_LEAD_FOLLOW_UPS })
export class SendLaterLeadFollowUpsJob implements JobHandler {
  constructor(@Inject(LaterLeadFollowUpService) private readonly leads: LaterLeadFollowUpService) {}

  async handle(data: unknown) {
    payload.parse(data);
    await this.leads.sendDue();
  }
}
