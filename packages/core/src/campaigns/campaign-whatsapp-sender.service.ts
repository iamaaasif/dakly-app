import { Inject, Injectable } from '@nestjs/common';

import { renderTemplateBody } from '@dakly/contracts/whatsapp-templates';

import { ContactsService } from '../contacts/contacts.service';
import { WhatsAppChatService } from '../messaging/whatsapp-chat.service';
import { Clock } from '../platform/clock';
import { AppError } from '../platform/errors/app-error';
import { DAY_MS, MINUTE_MS } from '../platform/time';
import { CampaignMessengerSender, type WhatsAppPayload } from './campaign-messenger-sender.service';
import { CampaignSendingRepository, type ClaimableRecipient } from './campaign-sending.repository';
import { CampaignTemplateService, headerImageOf } from './campaign-template.service';
import { bodyParameters, toWhatsAppId } from './campaign-whatsapp-text';
import type { LockedCampaign } from './campaigns.repository';

// The template and number of one send; the chat's identity is added when the chat is opened.
export type WhatsAppRoute = Pick<WhatsAppPayload, 'connectionId' | 'template'>;
type WhatsAppSubmission = {
  campaignId: string;
  recipient: ClaimableRecipient;
  claimedAt: Date;
  body: string;
  whatsapp: WhatsAppRoute;
  destination: string;
};

const TEMPLATE_WAIT_MS = 15 * MINUTE_MS;
const TEMPLATE_CODES = ['CAMPAIGN_TEMPLATE_NOT_SENDABLE', 'CAMPAIGN_TEMPLATE_HEADER_UNSUPPORTED'];

// The WhatsApp half of the campaign sender: the approved template and the values for one
// recipient, and the chat that holds the message.
@Injectable()
export class CampaignWhatsAppSender {
  constructor(
    @Inject(CampaignTemplateService) private readonly templates: CampaignTemplateService,
    @Inject(ContactsService) private readonly contacts: ContactsService,
    @Inject(WhatsAppChatService) private readonly whatsappChats: WhatsAppChatService,
    @Inject(CampaignMessengerSender) private readonly chatSender: CampaignMessengerSender,
    @Inject(CampaignSendingRepository) private readonly repository: CampaignSendingRepository,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  // Meta refused marketing to this person within the last day (131049); asking again fails again.
  isLimitedByMeta(storeId: string, campaign: LockedCampaign, contactId: string) {
    if (campaign.channel !== 'whatsapp') return false;
    const since = new Date(this.clock.now().getTime() - DAY_MS);
    return this.repository.hasRecentMarketingLimit(storeId, contactId, since);
  }

  // Meta can pause or reject a template after approval, so it is judged again for every send.
  // Nothing comes back when it can no longer be sent; pauseReason says whether to stop or wait.
  async body(storeId: string, campaign: LockedCampaign, recipient: ClaimableRecipient) {
    let template;
    try {
      template = await this.templates.assertSendable(storeId, campaign);
    } catch (error) {
      if (error instanceof AppError && TEMPLATE_CODES.includes(error.code)) return undefined;
      throw error;
    }
    const contact = await this.contacts.findRecipient(storeId, recipient.contactId);
    const variables = 'variables' in campaign.content ? campaign.content.variables : [];
    const parameters = bodyParameters(variables, contact?.name ?? null);
    return {
      body: renderTemplateBody(template.body, parameters),
      optOutLinkCode: null,
      redirectLinkCodes: null,
      createdLinks: false,
      sender: undefined,
      whatsapp: {
        connectionId: campaign.channelConnectionId!,
        template: {
          templateId: template.id,
          name: template.name,
          language: template.language,
          parameters,
          // A header image goes only to a template that has one; Meta refuses a component it lacks.
          headerImageUrl:
            template.headerFormat === 'image' ? headerImageOf(campaign.content) : undefined,
        },
      },
    };
  }

  // A verdict from Meta pauses the campaign; a template back in review is worth waiting for.
  async hold(storeId: string, campaign: LockedCampaign, now: Date) {
    const reason = campaign.whatsappTemplateId
      ? await this.templates.pauseReason(storeId, campaign.whatsappTemplateId)
      : undefined;
    if (reason) return { kind: 'pause', reason } as const;
    return { kind: 'defer', until: new Date(now.getTime() + TEMPLATE_WAIT_MS) } as const;
  }

  // The chat is opened first: a contact who never wrote in has no identity or chat yet. Returns
  // true when the send was refused before reaching Meta and the recipient should be put back.
  async deliver(storeId: string, submission: WhatsAppSubmission): Promise<boolean | 'suspended'> {
    const { recipient, destination, whatsapp } = submission;
    const opened = await this.whatsappChats.open(storeId, {
      connectionId: whatsapp.connectionId,
      contactId: recipient.contactId,
      externalId: toWhatsAppId(destination),
    });
    if (!opened) return true;
    return this.chatSender.deliver(storeId, {
      ...submission,
      chat: { channel: 'whatsapp', ...whatsapp, identityId: opened.identityId },
    });
  }
}
