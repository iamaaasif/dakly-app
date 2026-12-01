import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { MetaAuthorizationModule } from '../channels/meta-authorization.module';
import { ClockModule } from '../platform/clock.module';
import { WhatsAppTemplatesController } from './whatsapp-templates.controller';
import { WhatsAppTemplatesRepository } from './whatsapp-templates.repository';
import { WhatsAppTemplatesService } from './whatsapp-templates.service';

@Module({
  imports: [AuditModule, ClockModule, MetaAuthorizationModule],
  providers: [WhatsAppTemplatesRepository, WhatsAppTemplatesService],
  controllers: [WhatsAppTemplatesController],
  exports: [WhatsAppTemplatesService],
})
export class WhatsAppTemplatesModule {}
