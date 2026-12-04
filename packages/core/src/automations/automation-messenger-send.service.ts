import { Inject, Injectable } from '@nestjs/common';

import { releaseOneMessagingChannels } from '@dakly/contracts/channels';
import { messageUrls, replaceMessageUrls } from '@dakly/contracts/message-urls';
import { websiteUrlSchema } from '@dakly/contracts/stores';

import { ContactsService } from '../contacts/contacts.service';
import { LinksService } from '../links/links.service';
import { MessagingService } from '../messaging/messaging.service';
import { BuyerOrdersService } from '../orders/buyer-orders.service';
import { newId } from '../platform/database/new-id';
import { AppError } from '../platform/errors/app-error';
import { SendPolicyService, type SkipReason } from '../sending/send-policy.service';
import { StoresService } from '../stores/stores.service';
import { WhatsAppTemplateLookupService } from '../whatsapp-templates/whatsapp-template-lookup.service';
import { AutomationOrderTextService } from './automation-order-text.service';
import { AutomationProductRecommendation } from './automation-product-recommendation';
import { AutomationRunsRepository, type RunClaim } from './automation-runs.repository';
import {
  failed,
  type ChatChannel,
  type GateResult,
  goOn,
  MESSENGER_WINDOW_MS,
  operationKey,
  type SendStep,
  type StepResult,
} from './automation-step-rules';

type Route = NonNullable<Awaited<ReturnType<MessagingService['latestChatRoute']>>>;
const CHAT_CHANNELS: readonly ChatChannel[] = ['whatsapp', 'messenger', 'instagram'];
const FIRST_NAME = '{first_name}';
const STOREFRONT_LINK = '{link}';
const LAST_PRODUCT = '{last_product}';
const RECOMMENDED_PRODUCT = '{recommended_product}';
const BOUGHT_TOGETHER = '{bought_together_product}';
const CHANNEL_NAMES = {
  whatsapp: 'WhatsApp',
  messenger: 'Messenger',
  instagram: 'Instagram',
} as const;

// A workflow send step on WhatsApp, Messenger or Instagram: it goes through the chat transport
// while the contact's 24-hour window is open, and on WhatsApp also as an approved template after
// it. It never retries, because a second try could send the text twice.
@Injectable()
export class AutomationMessengerSendService {
  constructor(
    @Inject(MessagingService) private readonly messaging: MessagingService,
    @Inject(SendPolicyService) private readonly sendPolicy: SendPolicyService,
    @Inject(AutomationOrderTextService) private readonly orderText: AutomationOrderTextService,
    @Inject(AutomationRunsRepository) private readonly repository: AutomationRunsRepository,
    @Inject(WhatsAppTemplateLookupService)
    private readonly templates: WhatsAppTemplateLookupService,
    @Inject(ContactsService) private readonly contacts: ContactsService,
    @Inject(LinksService) private readonly links: LinksService,
    @Inject(StoresService) private readonly stores: StoresService,
    @Inject(BuyerOrdersService) private readonly buyerOrders: BuyerOrdersService,
    @Inject(AutomationProductRecommendation)
    private readonly recommendations: Pick<
      AutomationProductRecommendation,
      'sameCategory' | 'boughtTogether'
    >,
  ) {}

  // Prefer a live chat so a closed window can fall through to another available chat.
  async checkChannels(
    storeId: string,
    step: SendStep,
    contactId: string,
    lockedContactExists: boolean | undefined,
  ) {
    const chats = CHAT_CHANNELS.filter((channel) => step.channels.includes(channel));
    const canSendSms = releaseOneMessagingChannels.includes('sms') && step.channels.includes('sms');
    for (const [index, channel] of chats.entries()) {
      const hasFallback = index < chats.length - 1 || canSendSms;
      const checked = await this.checkChat(
        storeId,
        { step, contactId, channel, hasFallback },
        lockedContactExists,
      );
      if (checked) return checked;
    }
    const checked = await this.sendPolicy.checkForSend(
      storeId,
      { contactId, channel: 'sms', category: step.category },
      lockedContactExists,
    );
    return { ...checked, channel: 'sms' as const };
  }

  // Undefined when the contact cannot be reached on this channel and the step lists another to
  // try instead.
  private async checkChat(
    storeId: string,
    {
      step,
      contactId,
      channel,
      hasFallback,
    }: { step: SendStep; contactId: string; channel: ChatChannel; hasFallback: boolean },
    lockedContactExists: boolean | undefined,
  ) {
    const route = await this.messaging.latestChatRoute(storeId, contactId, channel);
    const viaTemplate = channel === 'whatsapp' && !!step.message.whatsappTemplate;
    const policy = await this.sendPolicy.checkForSend(
      storeId,
      {
        contactId,
        channel,
        category: step.category,
        windowClosesAt: route && new Date(route.lastInboundAt.getTime() + MESSENGER_WINDOW_MS),
        sendsTemplate: viaTemplate,
      },
      lockedContactExists,
    );
    // With no chat on any Page the contact has no address here; the window check would say
    // window_closed first, and a template needs no window, so it would say send.
    const { decision } = policy;
    const noChat =
      !route &&
      ((decision.action === 'skip' && decision.reason === 'window_closed') ||
        (viaTemplate && decision.action === 'send'));
    const checked = noChat ? { ...policy, decision: skipped('no_address') } : policy;
    if (checked.decision.action === 'skip' && hasFallback) return undefined;
    return { ...checked, channel, route };
  }

  // Inside the gate's transaction: the step row is written before the message is sent.
  async reserve(
    { storeId, claim, orderId, step, contactId, channel }: ReserveInput,
    route: Route | undefined,
    times: { sentAt: Date; firstTriedAt: Date },
  ): Promise<GateResult> {
    if (!route) return { decision: skipped('no_address') };
    const planned = await this.plan(storeId, { orderId, contactId, step, channel, route });
    if ('problem' in planned) return { outcome: 'message_unavailable', problem: planned.problem };
    const { template } = planned;
    const stepId = newId();
    const body =
      step.message.trackLinks && !template
        ? await this.trackLinks(storeId, { contactId, stepId, channel, body: planned.body })
        : planned.body;
    await this.repository.insertStep(storeId, claim.runId, contactId, {
      stepKey: claim.stepKey,
      kind: 'send',
      category: step.category,
      id: stepId,
      outcome: 'sending',
      channel,
      ...times,
      renderedText: body,
    });
    return {
      decision: { action: 'send' },
      body,
      destination: route.address,
      at: times.sentAt,
      firstTriedAt: times.firstTriedAt,
      chat: {
        channel,
        connectionId: route.connectionId,
        identityId: route.identityId,
        stepId,
        template,
      },
    };
  }

  private async trackLinks(
    storeId: string,
    {
      body,
      contactId,
      stepId,
      channel,
    }: {
      body: string;
      contactId: string;
      stepId: string;
      channel: ChatChannel;
    },
  ): Promise<string> {
    const sample = this.links.sampleRedirectUrl();
    const ownOrigin = new URL(sample).origin;
    const urls = messageUrls(body).filter(({ target }) => new URL(target).origin !== ownOrigin);
    // Preserve the customer's message if rewriting short URLs would exceed the channel limit.
    const maxLength = channel === 'messenger' ? 640 : 1024;
    if (!urls.length || replaceMessageUrls(body, urls, () => sample).length > maxLength)
      return body;
    const saved = await this.links.create(
      storeId,
      urls.map(({ target }) => ({
        kind: 'redirect',
        targetUrl: target,
        contactId,
        sourceType: 'automation',
        sourceId: stepId,
      })),
      { kind: 'system' },
    );
    return replaceMessageUrls(
      body,
      urls,
      (index, link) => saved[index]?.url ?? body.slice(link.start, link.end),
    );
  }

  async canRender(
    storeId: string,
    { route, ...input }: Omit<ReserveInput, 'claim' | 'storeId'> & { route: Route | undefined },
  ) {
    return !!route && !('problem' in (await this.plan(storeId, { ...input, route }, true)));
  }

  private async plan(
    storeId: string,
    {
      step,
      channel,
      route,
      ...recipient
    }: Pick<ReserveInput, 'orderId' | 'contactId' | 'step' | 'channel'> & { route: Route },
    preview = false,
  ) {
    const wanted = channel === 'whatsapp' ? step.message.whatsappTemplate : undefined;
    if (wanted)
      return this.planTemplate(
        storeId,
        {
          recipient,
          wanted,
          category: step.category,
          connectionId: route.connectionId,
        },
        preview,
      );
    const text =
      channel === 'whatsapp'
        ? step.message.text
        : (step.message.messengerText ?? step.message.text);
    const fallback = /\p{Script=Bengali}/u.test(text) ? 'বন্ধু' : 'there';
    const renderer = await this.messageRenderer(storeId, recipient, {
      texts: [text],
      fallback,
      preview,
    });
    if ('problem' in renderer) return renderer;
    return { body: await renderer.render(text), template: undefined };
  }

  private async planTemplate(
    storeId: string,
    {
      recipient,
      wanted,
      category,
      connectionId,
    }: {
      recipient: Pick<ReserveInput, 'contactId' | 'orderId'>;
      wanted: NonNullable<SendStep['message']['whatsappTemplate']>;
      category: SendStep['category'];
      connectionId: string;
    },
    preview: boolean,
  ) {
    const found = await this.templates.check(storeId, wanted.templateId, {
      category,
      variableCount: wanted.variables.length,
      connectionId,
    });
    if ('problem' in found) return found;
    const { templateId, name, language, renderBody } = found.template;
    const fallback = language.split(/[-_]/u)[0] === 'bn' ? 'বন্ধু' : 'there';
    const renderer = await this.messageRenderer(storeId, recipient, {
      texts: wanted.variables,
      fallback,
      preview,
    });
    if ('problem' in renderer) return renderer;
    const { render } = renderer;
    // Meta refuses a variable with a line break, a tab or a run of spaces.
    const values: string[] = [];
    for (const variable of wanted.variables)
      values.push((await render(variable)).replace(/\s+/g, ' ').trim());
    return {
      body: renderBody(values),
      template: { templateId, name, language, parameters: values },
    };
  }

  private async messageRenderer(
    storeId: string,
    { contactId, orderId }: Pick<ReserveInput, 'contactId' | 'orderId'>,
    { texts, fallback, preview }: { texts: string[]; fallback: string; preview: boolean },
  ): Promise<{ problem: string } | { render: (text: string) => Promise<string> }> {
    let storefront = '';
    if (texts.some((text) => text.includes(STOREFRONT_LINK))) {
      const { websiteUrl } = await this.stores.settings(storeId);
      const website = websiteUrlSchema.safeParse(websiteUrl);
      if (!website.success) return { problem: 'Add a website in Shop settings to use this link' };
      storefront = website.data;
    }
    const lastProduct = await this.lastProductForText(storeId, contactId, texts);
    if (lastProduct === undefined)
      return { problem: 'No delivered product to use in this message' };
    const related = await this.relatedProductsForText(storeId, contactId, texts);
    if ('problem' in related) return related;
    const recipient = texts.some((text) => text.includes(FIRST_NAME))
      ? await this.contacts.findRecipient(storeId, contactId)
      : undefined;
    const name = recipient?.name?.trim().split(/\s+/u)[0];
    // A profile name can be an address or an account identifier. Use a greeting for those.
    const firstName = name && /^\p{L}[\p{L}\p{M}.'’-]*$/u.test(name) ? name : fallback;
    const replacements = new Map([
      [FIRST_NAME, firstName],
      [STOREFRONT_LINK, storefront],
      [LAST_PRODUCT, lastProduct],
      ...related.replacements,
    ]);
    return {
      render: async (text: string) => {
        const prepared = await this.orderText.prepare(storeId, orderId, text);
        let body = text;
        if (prepared) body = preview ? prepared.counted : await prepared.render();
        return body.replace(
          /\{(?:first_name|link|last_product|recommended_product|bought_together_product)\}/g,
          (field) => replacements.get(field) ?? field,
        );
      },
    };
  }

  private async relatedProductsForText(
    storeId: string,
    contactId: string,
    texts: string[],
  ): Promise<{ problem: string } | { replacements: readonly (readonly [string, string])[] }> {
    const recommended = texts.some((text) => text.includes(RECOMMENDED_PRODUCT))
      ? await this.recommendations.sameCategory(storeId, contactId)
      : '';
    if (recommended === undefined) return { problem: 'No in-stock product to recommend' };
    const boughtTogether = texts.some((text) => text.includes(BOUGHT_TOGETHER))
      ? await this.recommendations.boughtTogether(storeId, contactId)
      : '';
    if (boughtTogether === undefined) return { problem: 'No in-stock product bought together' };
    return {
      replacements: [
        [RECOMMENDED_PRODUCT, recommended],
        [BOUGHT_TOGETHER, boughtTogether],
      ] as const,
    };
  }

  private async lastProductForText(storeId: string, contactId: string, texts: string[]) {
    if (!texts.some((text) => text.includes(LAST_PRODUCT))) return '';
    const name = (await this.buyerOrders.lastDeliveredProduct(storeId, contactId))
      ?.replace(/\s+/gu, ' ')
      .trim();
    return name && messageUrls(name).length === 0 ? name : undefined;
  }

  async deliver(
    {
      storeId,
      contactId,
      originatedAt,
      step,
    }: {
      storeId: string;
      contactId: string;
      originatedAt: Date;
      step: SendStep;
    },
    { claim, at, body, chat }: PlannedSend,
  ): Promise<StepResult> {
    const { channel, connectionId, identityId, stepId, template } = chat;
    const result = await this.messaging
      .sendCampaignMessage(storeId, {
        channel,
        contactId,
        connectionId,
        identityId,
        content: body,
        category: step.category,
        operationKey: operationKey(claim),
        originatedAt,
        template,
        // The Instagram driver sends text and cards only, so a reply button is a Messenger feature.
        buttons:
          channel === 'messenger'
            ? step.message.buttons.map(({ key, label }) => ({
                title: label,
                payload: `workflow:${stepId}:${key}`,
              }))
            : [],
      })
      .catch((error: unknown) => {
        if (!(error instanceof AppError)) throw error;
        return { status: 'failed', errorCode: error.code } as const;
      });
    const now = await this.repository.schedulerTime(storeId);
    if (result.status === 'sent')
      return {
        ...goOn(step.next, now),
        claim,
        stepChange: { outcome: 'sent', providerMessageId: result.externalMessageId, sentAt: at },
      };
    if (result.status === 'failed')
      return {
        ...failed(`${CHANNEL_NAMES[channel]} did not send the message (${result.errorCode})`, now),
        claim,
        stepChange: { outcome: 'failed' },
      };
    return { ...unconfirmed(now, channel), claim };
  }

  // A worker stopped after the step row was written, so the message may or may not have gone out.
  interrupted(now: Date, channel: ChatChannel): StepResult {
    return unconfirmed(now, channel);
  }
}

function skipped(reason: SkipReason) {
  return { action: 'skip', reason } as const;
}

function unconfirmed(now: Date, channel: ChatChannel): StepResult {
  return {
    ...failed(
      `${CHANNEL_NAMES[channel]} did not confirm this message, so it is not sent again`,
      now,
    ),
    stepChange: { outcome: 'unconfirmed' },
  };
}

type ReserveInput = {
  storeId: string;
  claim: RunClaim;
  contactId: string;
  orderId: string | null;
  step: SendStep;
  channel: ChatChannel;
};
type PlannedSend = {
  claim: RunClaim;
  at: Date;
  body: string;
  chat: NonNullable<Extract<GateResult, { chat?: unknown }>['chat']>;
};
