import { Inject } from '@nestjs/common';

import { HandlesEvent } from '../../platform/outbox/handles-event';
import { OutboxService } from '../../platform/outbox/outbox.service';
import type { JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import { AutomationEntryService, automationTagEvent } from '../automation-entry.service';

// Strip the payload from jobs queued before tags moved to outbox references.
const reference = automationTagEvent.pick({ id: true, storeId: true, type: true }).strip();

@HandlesEvent('contact.tag_added', { queue: QUEUES.transactional })
export class StartAutomationOnTagAdded implements JobHandler {
  constructor(
    @Inject(AutomationEntryService) private readonly entries: AutomationEntryService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
  ) {}

  async handle(data: unknown) {
    const { storeId, id } = reference.parse(data);
    const event = await this.outbox.readContactTagEvent(storeId, id);
    if (event) await this.entries.startMatching(storeId, event);
  }
}
