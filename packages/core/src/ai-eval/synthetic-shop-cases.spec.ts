import { describe, expect, it } from 'vitest';

import { scoreEval } from './eval-scoring';
import { goldenCaseSchema } from './golden-case';
import { syntheticShopCases, syntheticShopOutcomes } from './golden-set.synthetic-shop';

describe('synthetic shop chats', () => {
  it('has distinct named cases in Bangla, Banglish and mixed text', () => {
    expect(new Set(syntheticShopCases.map(({ id }) => id)).size).toBe(syntheticShopCases.length);
    expect(new Set(syntheticShopCases.map(({ language }) => language))).toEqual(
      new Set(['bangla', 'banglish', 'mixed']),
    );
  });

  it.each(syntheticShopCases)('passes the reference reply for $id', (golden) => {
    expect(goldenCaseSchema.parse(golden).id).toMatch(/^synthetic-shop-/u);
    expect(scoreEval([golden], syntheticShopOutcomes).passed).toBe(true);
  });
});
