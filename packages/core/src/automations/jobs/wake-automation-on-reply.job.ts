import { Inject } from '@nestjs/common';
import { z } from 'zod';

import { messageReceivedEventSchema } from '@dakly/contracts/events/messaging';

import { HandlesEvent } from '../../platform/outbox/handles-event';
import type { JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import { AutomationEventWakeService } from '../automation-event-wake.service';

const jobData = messageReceivedEventSchema.extend({ id: z.uuid() });

@HandlesEvent('message.received', { queue: QUEUES.workflow })
export class WakeAutomationOnReply implements JobHandler {
  constructor(
    @Inject(AutomationEventWakeService) private readonly replies: AutomationEventWakeService,
  ) {}

  async handle(data: unknown) {
    const { storeId, occurredAt, payload } = jobData.parse(data);
    await this.replies.wakeMatchingReplies(storeId, {
      contactId: payload.contactId,
      conversationId: payload.conversationId,
      messageId: payload.messageId,
      receivedAt: new Date(occurredAt),
    });
  }
}
