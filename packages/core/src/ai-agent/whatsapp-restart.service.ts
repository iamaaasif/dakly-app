import { Inject, Injectable } from '@nestjs/common';

import { ContactIdentitiesService } from '../contacts/contact-identities.service';
import { InboxService } from '../messaging/inbox.service';
import { MessagingService } from '../messaging/messaging.service';
import { Clock } from '../platform/clock';
import { WhatsAppTemplatesService } from '../whatsapp-templates/whatsapp-templates.service';
import { ReplyEligibilityService } from './reply-eligibility.service';

const LATE_JOB_MS = 24 * 60 * 60 * 1000;

// The AI writes no free text once a WhatsApp window is closed. When its reply job finds that, it
// sends the shop's own approved template instead, so the customer can answer and the AI then
// replies normally. No model is called, so a wrong price or discount cannot be in it.
@Injectable()
export class WhatsAppRestartService {
  constructor(
    @Inject(InboxService) private readonly inbox: InboxService,
    @Inject(ReplyEligibilityService) private readonly eligibility: ReplyEligibilityService,
    @Inject(ContactIdentitiesService) private readonly identities: ContactIdentitiesService,
    @Inject(WhatsAppTemplatesService) private readonly templates: WhatsAppTemplatesService,
    @Inject(MessagingService) private readonly messaging: MessagingService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  // True when the chat was restarted, so the burst is answered. Sending the same message twice is
  // harmless: the operation key names the customer message it answers.
  async restart(storeId: string, conversationId: string, messageId: string, testers: string[]) {
    const turn = await this.closedTurn(storeId, conversationId, messageId);
    if (!turn) return false;
    const { contactId, connectionId } = turn;
    if (!(await this.eligibility.isAnswerable(storeId, turn, testers))) return false;
    if (!(await this.eligibility.mayContact(storeId, contactId, 'whatsapp'))) return false;
    const target = {
      contactId,
      channel: 'whatsapp' as const,
      connectionId,
      identityId: turn.latest.senderIdentityId,
    };
    if (!(await this.identities.findOutboundIdentity(storeId, target))) return false;
    const template = await this.templates.restartTemplate(storeId, connectionId);
    if (!template) return false;
    const { text, ...sent } = template;
    await this.messaging.queueChannelMessage(storeId, {
      ...target,
      category: 'staff_reply',
      content: text,
      template: sent,
      operationKey: `ai-restart:${turn.latest.id}`,
      actor: { kind: 'system' },
    });
    return true;
  }

  // The AI's own WhatsApp chat whose newest customer message is the one answered and whose
  // 24-hour window has closed.
  private async closedTurn(storeId: string, conversationId: string, messageId: string) {
    const turn = await this.inbox.latestTurn(storeId, conversationId);
    const now = this.clock.now().getTime();
    const closedFor = turn?.windowExpiresAt ? now - turn.windowExpiresAt.getTime() : -1;
    // A job a day late is an outage; a chat quiet for longer than that gets no unprompted template.
    const closed = closedFor >= 0 && closedFor <= LATE_JOB_MS;
    const answers = turn?.channel === 'whatsapp' && turn.latest.id === messageId;
    return turn?.responder === 'ai' && closed && answers ? turn : undefined;
  }
}
