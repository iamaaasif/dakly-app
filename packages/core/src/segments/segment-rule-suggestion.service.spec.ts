import { describe, expect, it, vi } from 'vitest';

import type { AiService } from '../ai/ai.service';
import { SegmentRuleSuggestionService } from './segment-rule-suggestion.service';
import type { SegmentsRepository } from './segments.repository';

const repository = {
  districtNames: async () => [{ name: 'Dhaka', nameBn: 'ঢাকা' }],
} as unknown as SegmentsRepository;

function service(run: AiService['run']) {
  return new SegmentRuleSuggestionService(repository, { run } as AiService);
}

describe('segment rule suggestion', () => {
  it('sends the sentence with the district list and returns the checked rules', async () => {
    const run = vi.fn(async () => ({
      kind: 'output' as const,
      output: {
        match: 'all' as const,
        conditions: [
          { field: 'district' as const, operator: 'is_any_of' as const, values: ['ঢাকা'] },
        ],
        unusedParts: [],
      },
    }));
    const result = await service(run as unknown as AiService['run']).suggest(
      'store',
      'ঢাকার কাস্টমার',
    );
    expect(JSON.parse(run.mock.calls[0]![1].input)).toEqual({
      sentence: 'ঢাকার কাস্টমার',
      allowed_districts: ['Dhaka'],
    });
    expect(result.rules?.conditions).toEqual([
      { field: 'district', operator: 'is_any_of', values: ['Dhaka'] },
    ]);
  });

  it('says the feature is unavailable when the model cannot answer', async () => {
    const run = (async () => ({
      kind: 'failure',
      code: 'AI_PAUSED',
    })) as unknown as AiService['run'];
    await expect(service(run).suggest('store', 'any sentence')).rejects.toMatchObject({
      code: 'SEGMENT_SUGGESTION_UNAVAILABLE',
    });
  });
});
