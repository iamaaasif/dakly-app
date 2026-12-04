import { Inject, Injectable } from '@nestjs/common';

import type { AgentAbilities } from '@dakly/contracts/ai-agent-settings';

import { BillingService } from '../billing/billing.service';
import { ContactsService } from '../contacts/contacts.service';
import { KillSwitchesService } from '../kill-switches/kill-switches.service';
import { InboxService } from '../messaging/inbox.service';
import { LaterLeadsService } from '../messaging/later-leads.service';
import { MessagingService } from '../messaging/messaging.service';
import { Clock } from '../platform/clock';
import { StoreTransaction } from '../platform/database/store-transaction';
import { AppError } from '../platform/errors/app-error';
import { DAY_MS } from '../platform/time';
import { ProductsService } from '../products/products.service';
import { StoresService } from '../stores/stores.service';
import { WhatsAppTemplatesService } from '../whatsapp-templates/whatsapp-templates.service';
import { AiAgentSettingsRepository } from './ai-agent-settings.repository';
import type { Classified } from './chat-classifier.service';
import { recentlyShownProductIds } from './chat-memory';
import { followUpPrice, followUpText, leadFollowUpAt, leadTemperature } from './later-lead-policy';
import { ReplyEligibilityService } from './reply-eligibility.service';

type Turn = NonNullable<Awaited<ReturnType<InboxService['latestTurn']>>>;
type Pending = NonNullable<Awaited<ReturnType<LaterLeadsService['due']>>>;

@Injectable()
export class LaterLeadFollowUpService {
  constructor(
    @Inject(AiAgentSettingsRepository) private readonly settings: AiAgentSettingsRepository,
    @Inject(InboxService) private readonly inbox: InboxService,
    @Inject(MessagingService) private readonly messaging: MessagingService,
    @Inject(ProductsService) private readonly products: ProductsService,
    @Inject(LaterLeadsService) private readonly leads: LaterLeadsService,
    @Inject(ContactsService) private readonly contacts: ContactsService,
    @Inject(ReplyEligibilityService) private readonly eligibility: ReplyEligibilityService,
    @Inject(WhatsAppTemplatesService) private readonly templates: WhatsAppTemplatesService,
    @Inject(StoresService) private readonly stores: StoresService,
    @Inject(BillingService) private readonly billing: BillingService,
    @Inject(KillSwitchesService) private readonly switches: KillSwitchesService,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
  ) {}

  async remember(
    storeId: string,
    conversationId: string,
    turn: Pick<Turn, 'channel' | 'latest' | 'lastInboundAt'>,
    {
      classified,
      rules,
      customerTexts,
    }: { classified: Classified; rules: Pick<AgentAbilities, 'followUp'>; customerTexts: string[] },
  ) {
    const temperature = leadTemperature(classified.intent, classified.confidence, rules.followUp);
    if (!temperature || !classified.language || turn.channel === 'website' || !turn.lastInboundAt)
      return;
    if (!classified.laterProduct) return;
    const product = await this.productForLead(storeId, conversationId, {
      name: classified.laterProduct,
      customerTexts,
    });
    if (!product) return;
    const { lastInboundAt, latest } = turn;
    await this.leads.record(storeId, conversationId, {
      lead: {
        messageId: latest.id,
        productId: product.id,
        productName: product.name,
        receivedAt: lastInboundAt.toISOString(),
        language: classified.language,
      },
      dueAt: leadFollowUpAt(lastInboundAt),
      temperature,
    });
  }

  private async productForLead(
    storeId: string,
    conversationId: string,
    { name, customerTexts }: { name: string; customerTexts: string[] },
  ) {
    const history = await this.inbox.shownProductHistory(storeId, conversationId, 20, {
      deliveredOnly: true,
    });
    const products = await this.products.getManyForChat(storeId, recentlyShownProductIds(history));
    const wanted = name.trim().toLowerCase();
    const matched = products.filter((product) => product.name.toLowerCase() === wanted);
    if (matched.length !== 1) return;
    const words = customerTexts.join(' ').toLowerCase();
    const conflicting = products.some(
      (product) =>
        product.name.toLowerCase() !== wanted && words.includes(product.name.toLowerCase()),
    );
    if (!conflicting) return matched[0];
  }

  async sendDue() {
    const due = await this.leads.dueIds(this.clock.now());
    let failure: unknown;
    for (const { storeId, conversationId } of due) {
      try {
        await this.followUp(storeId, conversationId);
      } catch (error) {
        failure ??= error;
      }
    }
    if (failure) throw failure;
  }

  private followUp(storeId: string, conversationId: string) {
    return this.transaction.runLocked(storeId, async () => {
      const now = this.clock.now();
      const pending = await this.leads.due(storeId, conversationId, now);
      if (!pending) return;
      const turn = await this.currentTurn(storeId, conversationId, pending);
      if (turn) await this.tryQueueFollowUp(storeId, turn, { lead: pending.lead, now });
      await this.leads.finish(storeId, conversationId, pending.lead.messageId, now);
    });
  }

  private async currentTurn(storeId: string, conversationId: string, pending: Pending) {
    const settings = await this.followUpSettings(storeId, pending);
    if (!settings) return;
    if (!(await this.lockContact(storeId, pending.contactId))) return;
    const turn = await this.inbox.latestTurn(storeId, conversationId, true);
    if (!turn || turn.contactId !== pending.contactId) return;
    if (turn.channel === 'website' || turn.responder !== 'ai') return;
    if (!(await this.leads.isCurrent(storeId, conversationId, pending.lead.messageId))) return;
    if (!(await this.eligibility.isAnswerable(storeId, turn, settings.testers))) return;
    if (!(await this.eligibility.mayContact(storeId, turn.contactId, turn.channel))) return;
    return turn;
  }

  private async lockContact(storeId: string, contactId: string) {
    try {
      await this.contacts.lockForConsent(storeId, [contactId]);
      return true;
    } catch (error) {
      if (error instanceof AppError && error.code === 'CONTACT_NOT_FOUND') return false;
      throw error;
    }
  }

  private async followUpSettings(storeId: string, pending: Pending) {
    if (await this.stores.isWorkObsolete(storeId, new Date(pending.lead.receivedAt))) return;
    const settings = await this.settings.enabled(storeId);
    if (!settings || !settingsAllow(pending.temperature, settings.rules.followUp)) return;
    if (!(await this.stores.settings(storeId)).extensions.includes('chats')) return;
    if (await this.billing.isReadOnly(storeId)) return;
    if (await this.switches.isPaused('ai_replies', storeId)) return;
    return settings;
  }

  private async tryQueueFollowUp(
    storeId: string,
    turn: Turn,
    { lead, now }: { lead: Pending['lead']; now: Date },
  ) {
    try {
      await this.queueFollowUp(storeId, turn, lead, now);
    } catch (error) {
      const terminal =
        error instanceof AppError &&
        [
          'CONVERSATION_NOT_FOUND',
          'MESSAGE_OPERATION_CONFLICT',
          'WHATSAPP_TEMPLATE_NOT_FOUND',
          'WHATSAPP_TEMPLATE_NOT_SENDABLE',
        ].includes(error.code);
      if (!terminal) throw error;
    }
  }

  private async queueFollowUp(storeId: string, turn: Turn, lead: Pending['lead'], now: Date) {
    const [product] = await this.products.getManyForChat(storeId, [lead.productId]);
    const content = followUpText(product, lead.language);
    if (!content) return;
    const target = {
      contactId: turn.contactId,
      channel: turn.channel,
      connectionId: turn.connectionId,
      identityId: turn.latest.senderIdentityId,
      category: 'staff_reply' as const,
      actor: { kind: 'system' as const },
      operationKey: `later-lead:${lead.messageId}`,
    };
    if (turn.windowExpiresAt && turn.windowExpiresAt > now) {
      const price = followUpPrice(product);
      await this.messaging.queueChannelMessage(storeId, {
        ...target,
        content,
        aiSources: [{ tool: 'later_lead', refs: [lead.messageId, price ? String(price) : ''] }],
      });
    } else if (
      turn.channel === 'whatsapp' &&
      turn.windowExpiresAt &&
      now.getTime() - turn.windowExpiresAt.getTime() <= DAY_MS
    ) {
      const template = await this.templates.restartTemplate(storeId, turn.connectionId);
      if (template) {
        const { text, ...approved } = template;
        await this.messaging.queueChannelMessage(storeId, {
          ...target,
          content: text,
          template: approved,
          aiSources: [{ tool: 'later_lead', refs: [lead.messageId, ''] }],
        });
      }
    }
  }
}

function settingsAllow(
  temperature: Pending['temperature'],
  setting: 'off' | 'hot' | 'hot_and_warm',
) {
  return (
    setting !== 'off' &&
    (temperature === 'hot' || (temperature === 'warm' && setting === 'hot_and_warm'))
  );
}
