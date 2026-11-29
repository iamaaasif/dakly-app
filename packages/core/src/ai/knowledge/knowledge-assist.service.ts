import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';

import { keepsFacts } from '@dakly/contracts/keeps-facts';
import {
  knowledgeAnswerMaxLength,
  knowledgeKeywordsSchema,
  type PolishKnowledgeAnswerInput,
  type PolishedKnowledgeAnswerResponse,
  type SuggestedKnowledgeKeywordsResponse,
  type SuggestKnowledgeKeywordsInput,
} from '@dakly/contracts/knowledge';

import { BillingService } from '../../billing/billing.service';
import { AppError } from '../../platform/errors/app-error';
import { UsageService } from '../../usage/usage.service';
import { AiService } from '../ai.service';
import { knowledgeError } from './knowledge.errors';
import { polishAnswerV1 } from './prompts/polish-answer.v1';
import { suggestKeywordsV1 } from './prompts/suggest-keywords.v1';

const suggestedKeywords = z.object({ keywords: knowledgeKeywordsSchema });

type Charge = { unit: 'ai_reply_draft' | 'ai_content'; quantity: number } | undefined;

// Helpers for the answer dialog. They only return text; nothing is saved until the owner saves.
// Polish costs the same as AI rewrite in the reply box; suggesting keywords is free.
@Injectable()
export class KnowledgeAssistService {
  constructor(
    @Inject(AiService) private readonly ai: AiService,
    @Inject(UsageService) private readonly usage: UsageService,
    @Inject(BillingService) private readonly billing: BillingService,
  ) {}

  async polish(
    storeId: string,
    input: PolishKnowledgeAnswerInput,
  ): Promise<PolishedKnowledgeAnswerResponse> {
    const charge = await this.charge(storeId);
    const result = await this.ai.run(storeId, {
      purpose: 'rewrite_reply',
      tier: 'writer',
      prompt: polishAnswerV1,
      input: JSON.stringify({ question: input.question ?? null, draft: input.answer }),
      output: z
        .object({ answer: z.string().trim().min(1).max(knowledgeAnswerMaxLength) })
        .refine(({ answer }) => keepsFacts(input.answer, answer)),
    });
    if (result.kind !== 'output') throw knowledgeError('KNOWLEDGE_ASSIST_UNAVAILABLE');
    if (charge) await this.consume(storeId, { ...charge, reference: `polish:${result.aiRunId}` });
    return { answer: result.output.answer };
  }

  private async charge(storeId: string): Promise<Charge> {
    if (await this.usage.hasAllowance(storeId, 'ai_reply_draft', 1))
      return { unit: 'ai_reply_draft', quantity: 1 };
    const credits = await this.billing.replyDraftCredits(storeId);
    if (credits === 0) return undefined;
    if (!(await this.usage.hasAllowance(storeId, 'ai_content', credits)))
      throw knowledgeError('KNOWLEDGE_ASSIST_CREDITS_UNAVAILABLE');
    return { unit: 'ai_content', quantity: credits };
  }

  private async consume(
    storeId: string,
    usage: { unit: 'ai_reply_draft' | 'ai_content'; quantity: number; reference: string },
  ) {
    try {
      await this.usage.consume(storeId, usage);
    } catch (error) {
      if (error instanceof AppError && error.code === 'USAGE_ALLOWANCE_EXCEEDED')
        throw knowledgeError('KNOWLEDGE_ASSIST_CREDITS_UNAVAILABLE');
      throw error;
    }
  }

  async suggestKeywords(
    storeId: string,
    input: SuggestKnowledgeKeywordsInput,
  ): Promise<SuggestedKnowledgeKeywordsResponse> {
    const result = await this.ai.run(storeId, {
      purpose: 'classify',
      tier: 'fast',
      prompt: suggestKeywordsV1,
      input: JSON.stringify({ question: input.question, answer: input.answer ?? null }),
      output: suggestedKeywords,
    });
    if (result.kind !== 'output') throw knowledgeError('KNOWLEDGE_ASSIST_UNAVAILABLE');
    const keywords = result.output.keywords.filter((word) => !/\d/.test(word));
    return { keywords: [...new Set(keywords.map((word) => word.toLowerCase()))].slice(0, 6) };
  }
}
