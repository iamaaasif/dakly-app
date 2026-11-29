import { Inject, Injectable } from '@nestjs/common';

import type { SuggestSegmentRulesResponse } from '@dakly/contracts/segments';

import { AiService } from '../ai/ai.service';
import { segmentRules } from './prompts/segment-rules.v1';
import { buildSegmentRules, modelSegmentRulesSchema } from './segment-rule-suggestion';
import { segmentError } from './segments.errors';
import { SegmentsRepository } from './segments.repository';

@Injectable()
export class SegmentRuleSuggestionService {
  constructor(
    @Inject(SegmentsRepository) private readonly repository: SegmentsRepository,
    @Inject(AiService) private readonly ai: AiService,
  ) {}

  // The model only maps words to conditions. The count and the plain-words summary come from the
  // same preview every segment uses, so nothing the model says reaches the owner as a fact.
  async suggest(storeId: string, sentence: string): Promise<SuggestSegmentRulesResponse> {
    const districts = await this.repository.districtNames(storeId);
    const result = await this.ai.run(storeId, {
      tier: 'fast',
      purpose: 'summary',
      prompt: segmentRules,
      input: JSON.stringify({
        sentence,
        allowed_districts: districts.map((district) => district.name),
      }),
      output: modelSegmentRulesSchema,
    });
    if (result.kind !== 'output') throw segmentError('SEGMENT_SUGGESTION_UNAVAILABLE');
    return buildSegmentRules(result.output, sentence, districts);
  }
}
