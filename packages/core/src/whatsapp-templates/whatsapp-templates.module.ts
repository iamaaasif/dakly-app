import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { MetaAuthorizationModule } from '../channels/meta-authorization.module';
import { ClockModule } from '../platform/clock.module';
import { WhatsAppTemplateLookupModule } from './whatsapp-template-lookup.module';
import { WhatsAppTemplatesController } from './whatsapp-templates.controller';
import { WhatsAppTemplatesService } from './whatsapp-templates.service';

@Module({
  imports: [AuditModule, ClockModule, MetaAuthorizationModule, WhatsAppTemplateLookupModule],
  providers: [WhatsAppTemplatesService],
  controllers: [WhatsAppTemplatesController],
  exports: [WhatsAppTemplatesService],
})
export class WhatsAppTemplatesModule {}
