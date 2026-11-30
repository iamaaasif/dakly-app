import { Inject } from '@nestjs/common';
import { z } from 'zod';

import { paymentSucceededEventSchema } from '@dakly/contracts/events/payments';

import { HandlesEvent } from '../../platform/outbox/handles-event';
import type { JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import { AiCreditsService } from '../ai-credits.service';

const paymentEvent = paymentSucceededEventSchema.extend({ id: z.uuid() });

// Every succeeded payment arrives here; the service ignores the ones that are not AI top-ups.
@HandlesEvent('payment.succeeded', { queue: QUEUES.payments })
export class ApplyAiTopUpPayment implements JobHandler {
  constructor(@Inject(AiCreditsService) private readonly credits: AiCreditsService) {}

  async handle(data: unknown) {
    const { storeId, payload } = paymentEvent.parse(data);
    await this.credits.settle(storeId, payload.paymentIntentId);
  }
}
