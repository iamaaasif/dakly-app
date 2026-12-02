import { Inject, Injectable } from '@nestjs/common';

import type {
  AnswerUnansweredQuestionInput,
  UnansweredQuestionListResponse,
} from '@dakly/contracts/ai-unanswered-questions';
import type { KnowledgeItemResponse } from '@dakly/contracts/knowledge';

import { Clock } from '../../platform/clock';
import { StoreTransaction } from '../../platform/database/store-transaction';
import { KnowledgeService } from '../knowledge/knowledge.service';
import { isCatalogueQuestion } from './catalogue-question';
import { unansweredQuestionError } from './unanswered-questions.errors';
import { UnansweredQuestionsRepository } from './unanswered-questions.repository';

type Miss = {
  question: string;
  embedding: readonly number[];
  model: string;
  cause: 'no_match' | 'weak_match';
};

@Injectable()
export class UnansweredQuestionsService {
  constructor(
    @Inject(UnansweredQuestionsRepository)
    private readonly repository: UnansweredQuestionsRepository,
    @Inject(KnowledgeService) private readonly knowledge: KnowledgeService,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async record(storeId: string, miss: Miss): Promise<void> {
    if (isCatalogueQuestion(miss.question)) return;
    await this.repository.record(storeId, { ...miss, now: this.clock.now() });
  }

  async list(storeId: string): Promise<UnansweredQuestionListResponse> {
    const rows = await this.repository.listOpen(storeId);
    return {
      items: rows.map(({ firstAskedAt, lastAskedAt, ...row }) => ({
        ...row,
        firstAskedAt: firstAskedAt.toISOString(),
        lastAskedAt: lastAskedAt.toISOString(),
      })),
    };
  }

  // The owner's words become a taught answer under the customers' question.
  answer(
    storeId: string,
    actor: { kind: 'user'; userId: string },
    id: string,
    input: AnswerUnansweredQuestionInput,
  ): Promise<KnowledgeItemResponse> {
    return this.transaction.run(storeId, async () => {
      const found = await this.repository.findOpen(storeId, id);
      if (!found) throw unansweredQuestionError('UNANSWERED_QUESTION_NOT_FOUND');
      const item = await this.knowledge.create(storeId, actor, {
        kind: 'policy',
        question: found.question,
        ...input,
      });
      await this.repository.close(storeId, id, {
        status: 'answered',
        knowledgeItemId: item.id,
        now: this.clock.now(),
      });
      return item;
    });
  }

  dismiss(storeId: string, id: string): Promise<void> {
    return this.transaction.run(storeId, async () => {
      const found = await this.repository.findOpen(storeId, id);
      if (!found) throw unansweredQuestionError('UNANSWERED_QUESTION_NOT_FOUND');
      await this.repository.close(storeId, id, {
        status: 'dismissed',
        knowledgeItemId: null,
        now: this.clock.now(),
      });
    });
  }
}
