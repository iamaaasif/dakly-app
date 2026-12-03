import { Inject } from '@nestjs/common';
import { z } from 'zod';

import { messageTappedEventSchema } from '@dakly/contracts/events/messaging';

import { HandlesEvent } from '../../platform/outbox/handles-event';
import type { JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import { AutomationEventWakeService } from '../automation-event-wake.service';

const jobData = messageTappedEventSchema.extend({ id: z.uuid() });

@HandlesEvent('message.tapped', { queue: QUEUES.workflow })
export class WakeAutomationOnTap implements JobHandler {
  constructor(
    @Inject(AutomationEventWakeService) private readonly waits: AutomationEventWakeService,
  ) {}

  async handle(data: unknown) {
    const { storeId, occurredAt, payload } = jobData.parse(data);
    if (payload.sourceType !== 'automation' || !payload.contactId || !payload.sourceId) return;
    await this.waits.wakeOnTap(storeId, {
      contactId: payload.contactId,
      sendStepId: payload.sourceId,
      tappedAt: new Date(occurredAt),
    });
  }
}
