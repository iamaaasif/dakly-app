import { Inject, Injectable } from '@nestjs/common';

import { sentMessageTemplateSchema } from '@dakly/contracts/chats';

import { BillingService } from '../billing/billing.service';
import { ConsentService } from '../consents/consent.service';
import { KillSwitchesService } from '../kill-switches/kill-switches.service';
import { AppError } from '../platform/errors/app-error';
import { WhatsAppTemplatesService } from '../whatsapp-templates/whatsapp-templates.service';
import { LaterLeadsRepository } from './later-leads.repository';
import type { OutboundMessagingRepository } from './outbound-messaging.repository';

type Message = NonNullable<Awaited<ReturnType<OutboundMessagingRepository['findForDispatch']>>>;

@Injectable()
export class LaterLeadDispatchService {
  constructor(
    @Inject(LaterLeadsRepository) private readonly leads: LaterLeadsRepository,
    @Inject(BillingService) private readonly billing: BillingService,
    @Inject(KillSwitchesService) private readonly switches: KillSwitchesService,
    @Inject(ConsentService) private readonly consent: ConsentService,
    @Inject(WhatsAppTemplatesService) private readonly templates: WhatsAppTemplatesService,
  ) {}

  async maySend(storeId: string, message: Message) {
    const source = message.laterLeadSource;
    if (!source) return true;
    if (message.channel === 'website') return false;
    if (await this.billing.isReadOnly(storeId)) return false;
    if (await this.switches.isPaused('ai_replies', storeId)) return false;
    if (!(await this.leads.stillCurrent(storeId, message.conversationId, source))) return false;
    const consents = await this.consent.current(storeId, [message.contactId], message.channel);
    if (consents.some(({ status }) => status === 'withdrawn')) return false;
    return !message.template || this.templateIsCurrent(storeId, message);
  }

  private async templateIsCurrent(storeId: string, message: Message) {
    const parsed = sentMessageTemplateSchema.safeParse(message.template);
    if (!parsed.success || parsed.data.parameters.length || message.channel !== 'whatsapp')
      return false;
    try {
      const current = await this.templates.forReopen(storeId, {
        templateId: parsed.data.templateId,
        connectionId: message.connectionId,
        parameters: [],
      });
      return (
        current.text === message.body &&
        current.name === parsed.data.name &&
        current.language === parsed.data.language
      );
    } catch (error) {
      if (error instanceof AppError && error.code.startsWith('WHATSAPP_TEMPLATE_')) return false;
      throw error;
    }
  }
}
