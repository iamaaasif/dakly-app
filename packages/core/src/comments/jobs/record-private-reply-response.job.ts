import { Inject } from '@nestjs/common';
import { z } from 'zod';

import { messageReceivedEventSchema } from '@dakly/contracts/events/messaging';

import { HandlesEvent } from '../../platform/outbox/handles-event';
import type { JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import { CommentsService } from '../comments.service';

const event = messageReceivedEventSchema.extend({ id: z.uuid() });

@HandlesEvent('message.received', { queue: QUEUES.transactional })
export class RecordPrivateReplyResponse implements JobHandler {
  constructor(@Inject(CommentsService) private readonly comments: CommentsService) {}

  async handle(data: unknown) {
    const { storeId, payload } = event.parse(data);
    const {
      contactId,
      conversationId,
      messageId,
      connectionId,
      identityId,
      replyToExternalMessageId,
    } = payload;
    if (!connectionId || !identityId || !replyToExternalMessageId) return;
    await this.comments.recordPrivateReplyResponse(storeId, {
      contactId,
      conversationId,
      messageId,
      connectionId,
      identityId,
      replyToExternalMessageId,
    });
  }
}
