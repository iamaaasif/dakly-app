import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';

import type { handoverReasons } from '@dakly/contracts/chats';

import { AuditService } from '../audit/audit.service';
import { Clock } from '../platform/clock';
import { StoreTransaction } from '../platform/database/store-transaction';
import { MINUTE_MS } from '../platform/time';
import { StoresService } from '../stores/stores.service';
import { recordConversationChange } from './conversation-change-audit';
import type { ConversationRow } from './inbox-responses';
import { InboxRepository } from './inbox.repository';
import { SystemMessagesService } from './system-messages.service';
import { type WorkflowChatTarget, WorkflowChatRepository } from './workflow-chat.repository';

const chatAnchor = z.uuid().optional();

export type AiHandoverInput = {
  reason: (typeof handoverReasons)[number];
  returnAfterMinutes: number | null;
  summary: string;
};

const handoverLabels: Record<(typeof handoverReasons)[number], string> = {
  asked_for_person: 'Asked for a person',
  complaint: 'Complaint',
  refund: 'Refund or exchange',
  discount: 'Discount request',
  angry: 'Upset customer',
  out_of_scope: 'Not in Knowledge',
  ready_to_buy: 'Ready to buy',
  ai_unavailable: 'AI could not answer',
  allowance_used: 'AI replies used up',
  ai_paused: 'AI paused by Dakly',
  store_read_only: 'Plan unpaid',
  other: 'Hand-over rule',
};

@Injectable()
export class ConversationHandoverService {
  constructor(
    @Inject(InboxRepository) private readonly repository: InboxRepository,
    @Inject(WorkflowChatRepository) private readonly workflowChats: WorkflowChatRepository,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(SystemMessagesService) private readonly systemMessages: SystemMessagesService,
    @Inject(StoresService) private readonly stores: StoresService,
  ) {}

  // A hand-over nobody claims returns to the AI after returnAfterMinutes; null keeps it with people.
  async handOver(
    storeId: string,
    id: string,
    { reason, returnAfterMinutes, summary }: AiHandoverInput,
  ) {
    return this.transaction.run(storeId, async () => {
      const before = await this.repository.find(storeId, id, 'no key update');
      if (before?.responder !== 'ai') return undefined;
      const now = this.clock.now();
      const aiResumesAt =
        returnAfterMinutes === null
          ? null
          : new Date(now.getTime() + returnAfterMinutes * MINUTE_MS);
      return this.writeHandover(
        storeId,
        before,
        { reason, summary, aiResumesAt, now },
        `Dakly AI called your team · ${handoverLabels[reason]}`,
      );
    });
  }

  async handOverFromWorkflow(storeId: string, chat: WorkflowChatTarget) {
    if (
      !chatAnchor.safeParse(chat.conversationId).success ||
      !chatAnchor.safeParse(chat.inboundMessageId).success
    )
      return 'no_active_chat' as const;
    return this.transaction.run(storeId, async () => {
      const before = await this.workflowChats.findActive(storeId, chat);
      if (!before) return 'no_active_chat' as const;
      const { extensions } = await this.stores.settings(storeId);
      if (!extensions.includes('chats')) return 'no_active_chat' as const;
      if (before.responder === 'human') return 'already_human' as const;
      const after = await this.writeHandover(
        storeId,
        before,
        { reason: 'other', summary: null, aiResumesAt: null, now: this.clock.now() },
        'A workflow handed this chat to your team',
      );
      return after ? ('handed_over' as const) : ('no_active_chat' as const);
    });
  }

  private async writeHandover(
    storeId: string,
    before: ConversationRow,
    {
      reason,
      summary,
      aiResumesAt,
      now,
    }: {
      reason: (typeof handoverReasons)[number];
      summary: string | null;
      aiResumesAt: Date | null;
      now: Date;
    },
    body: string,
  ) {
    const after = await this.repository.update(
      storeId,
      before.id,
      {
        status: 'needs_you',
        responder: 'human',
        handoverReason: reason,
        handoverSummary: summary,
        handedOverAt: now,
        aiResumesAt,
      },
      { now },
    );
    if (after) {
      await recordConversationChange(this.audit, storeId, { kind: 'system' }, { before, after });
      await this.systemMessages.append(storeId, {
        conversationId: after.id,
        contactId: after.contactId,
        body,
        createdAt: now,
      });
    }
    return after;
  }
}
