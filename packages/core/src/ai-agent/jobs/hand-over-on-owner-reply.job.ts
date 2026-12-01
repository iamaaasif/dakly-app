import { Inject } from '@nestjs/common';
import { z } from 'zod';

import { messageOwnerRepliedEventSchema } from '@dakly/contracts/events/messaging';

import { HandlesEvent } from '../../platform/outbox/handles-event';
import type { JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import { AiAgentService } from '../ai-agent.service';

const jobData = messageOwnerRepliedEventSchema.extend({ id: z.uuid() });

@HandlesEvent('message.owner_replied', { queue: QUEUES.inbound })
export class HandOverOnOwnerReply implements JobHandler {
  constructor(@Inject(AiAgentService) private readonly agent: AiAgentService) {}

  async handle(data: unknown) {
    const { storeId, payload } = jobData.parse(data);
    await this.agent.handOverAfterOwnerReply(storeId, payload.messageId);
  }
}
