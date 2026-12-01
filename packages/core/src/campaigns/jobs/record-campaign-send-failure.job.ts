import { Inject } from '@nestjs/common';
import { z } from 'zod';

import { messageFailedEventSchema } from '@dakly/contracts/events/messaging';

import { HandlesEvent } from '../../platform/outbox/handles-event';
import type { JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import { CampaignCountsService } from '../campaign-counts.service';

const payload = messageFailedEventSchema.extend({ id: z.uuid() });

// A failure Meta reports after accepting a campaign's message. A repeat run finds the recipient
// already failed and changes nothing.
@HandlesEvent('message.failed', { queue: QUEUES.sync })
export class RecordCampaignSendFailureJob implements JobHandler {
  constructor(@Inject(CampaignCountsService) private readonly counts: CampaignCountsService) {}

  async handle(data: unknown): Promise<void> {
    const { storeId, occurredAt, payload: failure } = payload.parse(data);
    if (!failure.externalMessageId || !failure.errorCode) return;
    await this.counts.recordSendFailure(storeId, {
      providerMessageId: failure.externalMessageId,
      errorCode: failure.errorCode,
      at: new Date(occurredAt),
    });
  }
}
