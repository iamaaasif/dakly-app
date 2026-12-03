import { Inject, Injectable } from '@nestjs/common';

import { sentMessageTemplateSchema } from '@dakly/contracts/chats';
import { toAsciiDigits } from '@dakly/contracts/digits';
import { amountPatterns, bareOfferPattern, offerWords } from '@dakly/contracts/reply-wording';
import type { WhatsAppTemplate } from '@dakly/contracts/whatsapp-templates';

import { BillingService } from '../billing/billing.service';
import { ConsentService } from '../consents/consent.service';
import { KillSwitchesService } from '../kill-switches/kill-switches.service';
import { AppError } from '../platform/errors/app-error';
import { DAY_MS } from '../platform/time';
import type { SendPolicyService } from '../sending/send-policy.service';
import { WhatsAppTemplatesService } from '../whatsapp-templates/whatsapp-templates.service';
import { LaterLeadsRepository } from './later-leads.repository';
import type { OutboundMessagingRepository } from './outbound-messaging.repository';

type Message = NonNullable<Awaited<ReturnType<OutboundMessagingRepository['findForDispatch']>>>;
type DispatchGate = Pick<
  Awaited<ReturnType<SendPolicyService['checkForSend']>>,
  'decision' | 'at'
> & {
  humanAgent: boolean;
};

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

  async selectChannelDispatch<Intent extends Message>(
    storeId: string,
    original: Intent,
    check: (message: Intent) => Promise<DispatchGate | undefined>,
  ) {
    const gate = await check(original);
    if (gate?.decision.action !== 'skip' || gate.decision.reason !== 'window_closed')
      return { gate, message: original };
    const restarted = await this.restartAfterWindow(storeId, original, gate.at);
    if (!restarted) return { gate, message: original };
    const message = { ...original, ...restarted };
    return {
      gate: await check(message),
      message,
      replacement: { body: restarted.body, template: restarted.template },
    };
  }

  private async restartAfterWindow(storeId: string, message: Message, at: Date) {
    const { laterLeadSource, channel, template, windowExpiresAt, connectionId } = message;
    if (
      !laterLeadSource ||
      channel !== 'whatsapp' ||
      template ||
      !windowExpiresAt ||
      at.getTime() - windowExpiresAt.getTime() > DAY_MS
    )
      return;
    try {
      const approved = await this.templates.restartTemplate(storeId, connectionId);
      if (!approved) return;
      const { text, ...replacement } = approved;
      const source: [string, string] = [laterLeadSource[0], ''];
      return { body: text, template: replacement, laterLeadSource: source };
    } catch (error) {
      if (!isTemplateStateError(error)) throw error;
    }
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
      const { items } = await this.templates.listSendable(storeId);
      const template = items.find(
        ({ id, body }) => id === current.templateId && body === current.text,
      );
      return (
        template !== undefined &&
        hasSafeTemplateText(template) &&
        current.text === message.body &&
        current.name === parsed.data.name &&
        current.language === parsed.data.language
      );
    } catch (error) {
      if (isTemplateStateError(error)) return false;
      throw error;
    }
  }
}

function isTemplateStateError(error: unknown): boolean {
  return error instanceof AppError && error.code.startsWith('WHATSAPP_TEMPLATE_');
}

const priceWords = /৳|টাকা|দাম|মূল্য|\b(?:bdt|taka|tk|price|cost|dam)\b/iu;

function hasSafeTemplateText(template: WhatsAppTemplate): boolean {
  const text = [
    template.headerText,
    template.body,
    template.footer,
    ...template.buttons.map(({ text }) => text),
  ];
  return text.every((value) => {
    if (!value) return true;
    const normal = toAsciiDigits(value.normalize('NFKC'));
    return (
      !priceWords.test(normal) &&
      offerWords(normal).length === 0 &&
      [...amountPatterns, bareOfferPattern].every((pattern) => normal.search(pattern) === -1)
    );
  });
}
