import { Inject, Injectable } from '@nestjs/common';

import {
  chatClassificationSchema,
  type ChatClassification,
} from '@dakly/contracts/chat-classification';
import type { ChatIntent, handoverReasons } from '@dakly/contracts/chats';

import { AiService } from '../ai/ai.service';
import { InboxService } from '../messaging/inbox.service';
import { classifierInput, conversationEntries, type ConversationEntry } from './chat-memory';
import { type HandoverCheckRules, handoverReason } from './handover-reason';
import { classifyChat } from './prompts/classify-chat.v5';

// Read enough history to resolve references in the latest burst.
const CLASSIFY_HISTORY_LENGTH = 6;

type Reason = (typeof handoverReasons)[number];
export type Classified = {
  reason: Reason | 'busy' | null;
  intent?: ChatIntent;
  confidence?: ChatClassification['confidence'];
  language?: ChatClassification['language'];
  laterProduct?: string | null;
};

@Injectable()
export class ChatClassifierService {
  constructor(
    @Inject(AiService) private readonly ai: AiService,
    @Inject(InboxService) private readonly inbox: InboxService,
  ) {}

  // The chat before the burst being classified, oldest first.
  async earlierMessages(storeId: string, conversationId: string, burstIds: string[]) {
    const history = await this.inbox.replyHistory(
      storeId,
      conversationId,
      CLASSIFY_HISTORY_LENGTH + burstIds.length,
    );
    const before = history.filter(({ id }) => !burstIds.includes(id));
    return conversationEntries(before).slice(-CLASSIFY_HISTORY_LENGTH);
  }

  // The reason a person must take the messages, or null when the AI answers them, and what the
  // messages are about when the model read them.
  async classify(
    storeId: string,
    texts: string[],
    earlier: ConversationEntry[],
    rules: HandoverCheckRules,
  ): Promise<Classified> {
    if (!texts.length) return { reason: null };
    const result = await this.ai.run(storeId, {
      tier: 'fast',
      purpose: 'classify',
      prompt: classifyChat,
      input: classifierInput(texts, earlier),
      output: chatClassificationSchema,
    });
    if (result.kind === 'output')
      return {
        reason: handoverReason(texts, result.output, rules),
        intent: result.output.intent,
        confidence: result.output.confidence,
        language: result.output.language,
        laterProduct: result.output.laterProduct,
      };
    if (result.kind === 'failure' && result.code === 'AI_STORE_BUSY') return { reason: 'busy' };
    return { reason: 'ai_unavailable' };
  }
}
