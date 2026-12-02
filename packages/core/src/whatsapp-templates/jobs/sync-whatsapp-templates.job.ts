import { Inject } from '@nestjs/common';
import { z } from 'zod';

import { HandlesJob, type JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import {
  SYNC_WHATSAPP_TEMPLATES,
  WhatsAppTemplateSyncService,
} from '../whatsapp-template-sync.service';

const payload = z.strictObject({ storeId: z.uuid() });

@HandlesJob({ queue: QUEUES.sync, name: SYNC_WHATSAPP_TEMPLATES })
export class SyncWhatsAppTemplatesJob implements JobHandler {
  constructor(
    @Inject(WhatsAppTemplateSyncService) private readonly syncs: WhatsAppTemplateSyncService,
  ) {}

  async handle(data: unknown) {
    const { storeId } = payload.parse(data);
    await this.syncs.syncStore(storeId);
  }
}
