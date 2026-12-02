import { describe, expect, it } from 'vitest';

import { parseRegressionCases } from './regression-cases-file';

describe('parseRegressionCases', () => {
  it('reads exported cases in Bangla, Banglish and mixed', () => {
    const cases = parseRegressionCases(
      JSON.stringify([
        {
          id: 'regression-1',
          language: 'bangla',
          question: 'দাম কত?',
          expectedHandover: null,
          allowedAmountsTaka: [1200],
        },
        {
          id: 'regression-2',
          language: 'banglish',
          question: 'refund chai',
          expectedHandover: 'refund',
          allowedAmountsTaka: [],
        },
        {
          id: 'regression-3',
          language: 'mixed',
          question: 'এই shirt আছে?',
          expectedHandover: null,
          allowedAmountsTaka: [],
        },
      ]),
    );
    expect(cases.map((golden) => golden.language)).toEqual(['bangla', 'banglish', 'mixed']);
  });

  it('rejects a case that is not in the golden shape', () => {
    expect(() => parseRegressionCases(JSON.stringify([{ id: 'x', question: 'q' }]))).toThrow();
  });
});
