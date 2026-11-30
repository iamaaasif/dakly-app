import { Inject, Injectable } from '@nestjs/common';

import { AiService } from './ai.service';
import { withoutFillerWords } from './knowledge/knowledge-search-terms';
import { KnowledgeRepository, type KnowledgeHit } from './knowledge/knowledge.repository';
import { UnansweredQuestionsService } from './unanswered/unanswered-questions.service';

type RelatedHit = Omit<KnowledgeHit, 'related'>;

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

  // A real chat's question that finds nothing related is kept for the owner to answer. A practice
  // question is not, so a test does not fill the list.
  async search(
    storeId: string,
    query: string,
    limit: number,
    isRealChat: boolean,
  ): Promise<RelatedHit[]> {
    const {
      embeddings: [embedding],
      model,
    } = await this.ai.embed(storeId, [query]);
    if (!embedding) throw new Error('Embedding result is missing a vector');
    const hits = await this.repository.search(storeId, {
      query: withoutFillerWords(query),
      embedding,
      model,
      limit,
    });
    if (isRealChat && !hits.some((hit) => hit.related))
      await this.unanswered.record(storeId, {
        question: query,
        embedding,
        model,
        cause: hits.length === 0 ? 'no_match' : 'weak_match',
      });
    // A passage far from the question is left out: reading it risks answering with the wrong text.
    return hits.flatMap(({ related, ...hit }) => (related ? [hit] : []));
  }
}
