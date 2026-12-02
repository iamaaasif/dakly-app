import { Inject } from '@nestjs/common';
import { z } from 'zod';

import { messageFailedEventSchema } from '@dakly/contracts/events/messaging';

import { HandlesEvent } from '../../platform/outbox/handles-event';
import type { JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import { ConsentService } from '../consent.service';

const payload = messageFailedEventSchema.extend({ id: z.uuid() });

// Meta refuses to send marketing to a person who stopped it, so asking again only fails again.
@HandlesEvent('message.failed', { queue: QUEUES.sync })
export class WithdrawWhatsappMarketingOnMessageFailedJob implements JobHandler {
  constructor(@Inject(ConsentService) private readonly consent: ConsentService) {}

  async handle(data: unknown): Promise<void> {
    const { storeId, payload: failure } = payload.parse(data);
    if (failure.channel !== 'whatsapp' || failure.errorCode !== 'recipient_opted_out') return;
    await this.consent.withdrawWhatsappMarketing(storeId, failure.contactId);
  }
}
