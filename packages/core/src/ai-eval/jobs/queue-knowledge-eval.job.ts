import { Inject } from '@nestjs/common';
import { z } from 'zod';

import { knowledgeIndexSucceededEventSchema } from '@dakly/contracts/events/knowledge';

import { HandlesEvent } from '../../platform/outbox/handles-event';
import type { JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import { KnowledgeEvalQueueService } from '../knowledge-eval-queue.service';

const event = knowledgeIndexSucceededEventSchema.extend({ id: z.uuid() });

@HandlesEvent('knowledge.index_succeeded', { queue: QUEUES.bulk })
export class QueueKnowledgeEvalJob implements JobHandler {
  constructor(
    @Inject(KnowledgeEvalQueueService) private readonly evals: KnowledgeEvalQueueService,
  ) {}

  async handle(data: unknown): Promise<void> {
    const { storeId, occurredAt } = event.parse(data);
    await this.evals.schedule(storeId, occurredAt);
  }
}
