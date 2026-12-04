import { Inject } from '@nestjs/common';

import { HandlesEvent } from '../../platform/outbox/handles-event';
import { OutboxService } from '../../platform/outbox/outbox.service';
import type { JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import { AiAgentService } from '../ai-agent.service';

// The event id is the operation key, so a tap Meta delivers twice is answered once.
@HandlesEvent('message.postback_received', { queue: QUEUES.inbound })
export class AnswerCardTap implements JobHandler {
  constructor(
    @Inject(AiAgentService) private readonly agent: AiAgentService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
  ) {}

  async handle(data: unknown) {
    const event = await this.outbox.readPostbackJob(data);
    if (!event) return;
    const { id, storeId, payload, occurredAt } = event;
    await this.agent.answerCardTap(storeId, {
      conversationId: payload.conversationId,
      tapId: id,
      postback: payload.postback,
      occurredAt: new Date(occurredAt),
    });
  }
}
