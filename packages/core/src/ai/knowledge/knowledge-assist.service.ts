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

import { AiService } from '../ai.service';
import { knowledgeError } from './knowledge.errors';
import { polishAnswerV1 } from './prompts/polish-answer.v1';
import { suggestKeywordsV1 } from './prompts/suggest-keywords.v1';

const suggestedKeywords = z.object({ keywords: knowledgeKeywordsSchema });

// Helpers for the answer dialog. They only return text; nothing is saved until the owner saves.
@Injectable()
export class KnowledgeAssistService {
  constructor(@Inject(AiService) private readonly ai: AiService) {}

  async polish(
    storeId: string,
    input: PolishKnowledgeAnswerInput,
  ): Promise<PolishedKnowledgeAnswerResponse> {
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
    return { answer: result.output.answer };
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
