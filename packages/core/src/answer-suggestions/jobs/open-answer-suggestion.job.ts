import { Inject } from '@nestjs/common';
import { z } from 'zod';

import { conversationHandedOverEventSchema } from '@dakly/contracts/events/messaging';

import { HandlesEvent } from '../../platform/outbox/handles-event';
import type { JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import { AnswerSuggestionsService } from '../answer-suggestions.service';

const jobData = conversationHandedOverEventSchema.extend({ id: z.uuid() });

// A repeat finds the open row and leaves it as it is.
@HandlesEvent('conversation.handed_over', { queue: QUEUES.aiReply })
export class OpenAnswerSuggestion implements JobHandler {
  constructor(
    @Inject(AnswerSuggestionsService) private readonly suggestions: AnswerSuggestionsService,
  ) {}

  async handle(data: unknown) {
    const { storeId, payload } = jobData.parse(data);
    await this.suggestions.openForHandover(storeId, payload.conversationId, payload.reason);
  }
}
