import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';

import { ClockModule } from '../platform/clock.module';
import { QUEUES } from '../platform/queue/queues';
import { QueueWhatsAppTemplateSyncsJob } from './jobs/queue-whatsapp-template-syncs.job';
import { SyncWhatsAppTemplatesJob } from './jobs/sync-whatsapp-templates.job';
import { WhatsAppTemplateSyncService } from './whatsapp-template-sync.service';
import { WhatsAppTemplatesModule } from './whatsapp-templates.module';

@Module({
  imports: [BullModule.registerQueue({ name: QUEUES.sync }), ClockModule, WhatsAppTemplatesModule],
  providers: [WhatsAppTemplateSyncService, QueueWhatsAppTemplateSyncsJob, SyncWhatsAppTemplatesJob],
})
export class WhatsAppTemplateSyncModule {}
