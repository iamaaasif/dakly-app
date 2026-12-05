import { Inject } from '@nestjs/common';

import { HandlesEvent } from '../../platform/outbox/handles-event';
import { OutboxService } from '../../platform/outbox/outbox.service';
import type { JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import { AutomationConfirmationTapService } from '../automation-confirmation-tap.service';

@HandlesEvent('message.postback_received', { queue: QUEUES.inbound })
export class AnswerAutomationConfirmationTap implements JobHandler {
  constructor(
    @Inject(AutomationConfirmationTapService)
    private readonly taps: AutomationConfirmationTapService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
  ) {}

  async handle(data: unknown) {
    const event = await this.outbox.readPostbackJob(data);
    if (!event) return;
    const { storeId, payload, occurredAt } = event;
    const { channel, identityId, tapKey } = payload;
    if (channel === 'messenger' && identityId && tapKey)
      await this.taps.answer(storeId, { ...payload, identityId, tapKey }, new Date(occurredAt));
  }
}
