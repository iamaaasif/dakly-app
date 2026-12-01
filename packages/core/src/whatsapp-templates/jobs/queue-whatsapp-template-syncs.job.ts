import { Inject } from '@nestjs/common';
import { z } from 'zod';

import { HandlesJob, type JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import { WhatsAppTemplateSyncService } from '../whatsapp-template-sync.service';

export const QUEUE_WHATSAPP_TEMPLATE_SYNCS = 'queue-whatsapp-template-syncs';
// The sweep finds the stores itself.
const payload = z.strictObject({});

@HandlesJob({ queue: QUEUES.sync, name: QUEUE_WHATSAPP_TEMPLATE_SYNCS })
export class QueueWhatsAppTemplateSyncsJob implements JobHandler {
  constructor(
    @Inject(WhatsAppTemplateSyncService) private readonly syncs: WhatsAppTemplateSyncService,
  ) {}

  async handle(data: unknown) {
    payload.parse(data);
    await this.syncs.enqueueAll();
  }
}
