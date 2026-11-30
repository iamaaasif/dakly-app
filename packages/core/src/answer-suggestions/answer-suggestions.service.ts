import { Inject, Injectable } from '@nestjs/common';

import type {
  AnswerSuggestionsResponse,
  ApproveAnswerSuggestionInput,
} from '@dakly/contracts/ai-answer-suggestions';
import type { AuditEntry } from '@dakly/contracts/audit';
import type { handoverReasons } from '@dakly/contracts/chats';

import { AiService } from '../ai/ai.service';
import { TaughtAnswersService } from '../ai/taught-answers.service';
import { AuditService } from '../audit/audit.service';
import { InboxService } from '../messaging/inbox.service';
import { Clock } from '../platform/clock';
import { StoreTransaction } from '../platform/database/store-transaction';
import { answerSuggestionError } from './answer-suggestions.errors';
import { AnswerSuggestionsRepository } from './answer-suggestions.repository';
import { draftedAnswerSchema } from './drafted-answer';
import { draftTaughtAnswerV1 } from './prompts/draft-taught-answer.v1';
import { restrictedFactIn, suggestionIsSafe } from './suggestion-safety';

type Actor = Extract<AuditEntry['actor'], { kind: 'user' }>;
type Reason = (typeof handoverReasons)[number];

// Only a hand-over where the AI lacked an answer can teach it one. A complaint, refund, discount
// ask or angry customer gets a person's judgement for that one case, not a rule.
const LEARNABLE_REASONS = new Set<Reason>(['out_of_scope', 'asked_for_person', 'other']);
// Too short to hold a fact ("ok", "dhonnobad", "wait kori").
const MIN_REPLY_LENGTH = 12;
// A review list nobody reads helps no one; at this many the AI stops drafting until some are decided.
const MAX_PENDING = 30;

@Injectable()
export class AnswerSuggestionsService {
  constructor(
    @Inject(AnswerSuggestionsRepository) private readonly repository: AnswerSuggestionsRepository,
    @Inject(AiService) private readonly ai: AiService,
    @Inject(InboxService) private readonly inbox: InboxService,
    @Inject(TaughtAnswersService) private readonly taughtAnswers: TaughtAnswersService,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  // The AI handed the chat over: remember it so the next person's reply can be learned from.
  async openForHandover(storeId: string, conversationId: string, reason: Reason) {
    if (!LEARNABLE_REASONS.has(reason)) return;
    await this.repository.openWaiting(storeId, conversationId);
  }

  // A person replied. Drafts the answer for the owner to review; nothing is learned until then.
  async draftFromStaffReply(storeId: string, messageId: string) {
    const reply = await this.inbox.staffReplyContext(storeId, messageId);
    if (!reply) return;
    const waiting = await this.repository.findWaiting(storeId, reply.conversationId);
    if (!waiting) return;
    const settle = (drafted?: { question: string; answer: string; keywords: string[] }) =>
      this.repository.settle(storeId, waiting.id, { staffMessageId: messageId, drafted });
    if (reply.replyText.trim().length < MIN_REPLY_LENGTH || reply.customerTexts.length === 0) {
      await settle();
      return;
    }
    // A reply built on a price, stock, discount or a phone number is about that one case, and the
    // model cannot be trusted to leave out what it was told to; decide it here.
    if (restrictedFactIn(reply.replyText)) {
      await settle();
      return;
    }
    if ((await this.repository.pendingCount(storeId)) >= MAX_PENDING) return;
    const result = await this.ai.run(storeId, {
      purpose: 'teach',
      tier: 'writer',
      prompt: draftTaughtAnswerV1,
      input: JSON.stringify({
        customerMessages: reply.customerTexts,
        staffReply: reply.replyText,
      }),
      output: draftedAnswerSchema,
    });
    // A paused AI or an used allowance leaves the row waiting; the next reply tries again.
    if (result.kind !== 'output') return;
    const { suggestion } = result.output;
    await settle(suggestion && suggestionIsSafe(suggestion) ? suggestion : undefined);
  }

  async list(storeId: string): Promise<AnswerSuggestionsResponse> {
    const rows = await this.repository.list(storeId);
    return {
      items: rows.flatMap(({ id, question, answer, keywords, createdAt }) =>
        question && answer
          ? [{ id, question, answer, keywords, createdAt: createdAt.toISOString() }]
          : [],
      ),
    };
  }

  // The owner may have edited the words, so the saved answer is what they sent, not the draft.
  approve(storeId: string, actor: Actor, id: string, input: ApproveAnswerSuggestionInput) {
    return this.transaction.run(storeId, async () => {
      await this.requirePending(storeId, id);
      const item = await this.taughtAnswers.teach(storeId, actor, input);
      await this.repository.decide(storeId, id, {
        status: 'approved',
        userId: actor.userId,
        knowledgeItemId: item.id,
        now: this.clock.now(),
      });
      await this.audit.record(storeId, {
        actor,
        action: 'answer_suggestion.approved',
        entityType: 'answer_suggestion',
        entityId: id,
        after: { ids: [item.id] },
      });
    });
  }

  dismiss(storeId: string, actor: Actor, id: string) {
    return this.transaction.run(storeId, async () => {
      await this.requirePending(storeId, id);
      await this.repository.decide(storeId, id, {
        status: 'dismissed',
        userId: actor.userId,
        now: this.clock.now(),
      });
      await this.audit.record(storeId, {
        actor,
        action: 'answer_suggestion.dismissed',
        entityType: 'answer_suggestion',
        entityId: id,
      });
    });
  }

  private async requirePending(storeId: string, id: string) {
    const row = await this.repository.find(storeId, id);
    if (!row) throw answerSuggestionError('ANSWER_SUGGESTION_NOT_FOUND');
    if (row.status !== 'pending') throw answerSuggestionError('ANSWER_SUGGESTION_ALREADY_DECIDED');
  }
}
