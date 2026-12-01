import { Module } from '@nestjs/common';

import { WhatsAppTemplateLookupService } from './whatsapp-template-lookup.service';
import { WhatsAppTemplatesRepository } from './whatsapp-templates.repository';

@Module({
  providers: [WhatsAppTemplatesRepository, WhatsAppTemplateLookupService],
  exports: [WhatsAppTemplatesRepository, WhatsAppTemplateLookupService],
})
export class WhatsAppTemplateLookupModule {}
