import { Inject } from '@nestjs/common';
import { z } from 'zod';

import { messageSendRequestedEventSchema } from '@dakly/contracts/events/messaging';

import { HandlesEvent } from '../../platform/outbox/handles-event';
import type { JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import { AnswerSuggestionsService } from '../answer-suggestions.service';

const jobData = messageSendRequestedEventSchema.extend({ id: z.uuid() });

// A repeat for the same reply finds the row already settled and does nothing.
@HandlesEvent('message.send_requested', { queue: QUEUES.aiReply })
export class DraftAnswerSuggestion implements JobHandler {
  constructor(
    @Inject(AnswerSuggestionsService) private readonly suggestions: AnswerSuggestionsService,
  ) {}

  async handle(data: unknown) {
    const { storeId, payload } = jobData.parse(data);
    await this.suggestions.draftFromStaffReply(storeId, payload.messageId);
  }
}
