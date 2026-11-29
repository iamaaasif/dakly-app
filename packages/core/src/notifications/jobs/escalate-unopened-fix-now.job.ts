import { Inject } from '@nestjs/common';
import { z } from 'zod';

import { HandlesJob, type JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import { NotificationsService } from '../notifications.service';

export const ESCALATE_UNOPENED_FIX_NOW = 'escalate-unopened-fix-now';

// A scheduled sweep over every store, so the payload has no store.
const payload = z.strictObject({});
@HandlesJob({ queue: QUEUES.transactional, name: ESCALATE_UNOPENED_FIX_NOW })
export class EscalateUnopenedFixNowJob implements JobHandler {
  constructor(@Inject(NotificationsService) private readonly notifications: NotificationsService) {}

  async handle(data: unknown) {
    payload.parse(data);
    await this.notifications.escalateUnopenedFixNow();
  }
}
