import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';

import { AiService } from './ai.service';
import { withoutFillerWords } from './knowledge/knowledge-search-terms';
import { KnowledgeRepository, type KnowledgeHit } from './knowledge/knowledge.repository';
import { judgePassagesV1 } from './knowledge/prompts/judge-passages.v1';
import { UnansweredQuestionsService } from './unanswered/unanswered-questions.service';

type SearchHit = Omit<KnowledgeHit, 'close'>;

const passageVerdict = z.object({ answering: z.array(z.number().int()).max(20) });

@Injectable()
export class KnowledgeSearchService {
  constructor(
    @Inject(KnowledgeRepository) private readonly repository: KnowledgeRepository,
    @Inject(AiService) private readonly ai: AiService,
    @Inject(UnansweredQuestionsService) private readonly unanswered: UnansweredQuestionsService,
  ) {}

  hasActiveItem(storeId: string) {
    return this.repository.hasActive(storeId);
  }

  recordUse(storeId: string, itemIds: string[]) {
    return this.repository.recordUse(storeId, itemIds);
  }

  async describe(storeId: string, itemId: string) {
    const item = await this.repository.find(storeId, itemId);
    return (
      item && {
        kind: item.kind,
        question: item.question,
        fileName: item.fileName,
        sourceUrl: item.sourceUrl,
      }
    );
  }

  // A cheap model keeps only the passages that hold the answer, so an unrelated passage never
  // reaches the reply and the AI hands over instead of guessing. A distance cut-off could not do
  // this in the AI-44 eval. When the model is unavailable every passage is kept, so no answer is
  // lost. A real chat's question left with no answering passage is kept for the owner to answer;
  // a practice question is not, so a test does not fill the list.
  async search(
    storeId: string,
    query: string,
    limit: number,
    isRealChat: boolean,
  ): Promise<SearchHit[]> {
    const {
      embeddings: [embedding],
      model,
    } = await this.ai.embed(storeId, [query]);
    if (!embedding) throw new Error('Embedding result is missing a vector');
    const found = await this.repository.search(storeId, {
      query: withoutFillerWords(query),
      embedding,
      model,
      limit,
    });
    const hits = await this.keepAnswering(storeId, query, found);
    if (isRealChat && !hits.some((hit) => hit.close))
      await this.unanswered.record(storeId, {
        question: query,
        embedding,
        model,
        cause: found.length === 0 ? 'no_match' : 'weak_match',
      });
    return hits.map(({ itemId, content, fromWebsite, fromFile }) => ({
      itemId,
      content,
      fromWebsite,
      fromFile,
    }));
  }

  private async keepAnswering(storeId: string, question: string, hits: KnowledgeHit[]) {
    if (!hits.length) return hits;
    const verdict = await this.ai.run(storeId, {
      tier: 'fast',
      purpose: 'knowledge_relevance',
      prompt: judgePassagesV1,
      input: JSON.stringify({
        question,
        passages: hits.map(({ content }, index) => ({ number: index + 1, text: content })),
      }),
      output: passageVerdict,
    });
    if (verdict.kind !== 'output') return hits;
    const answering = new Set(verdict.output.answering);
    return hits.filter((_, index) => answering.has(index + 1));
  }
}
