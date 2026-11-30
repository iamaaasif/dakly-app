import { describe, expect, it } from 'vitest';

import { withoutFillerWords } from './knowledge-search-terms';

describe('withoutFillerWords', () => {
  it.each([
    ['apnader dokan kothay?', 'apnader dokan kothay'],
    ['Do you sell wholesale?', 'sell wholesale'],
    ['ঢাকার বাইরে ডেলিভারি চার্জ কত?', 'ঢাকার বাইরে ডেলিভারি চার্জ'],
    ['advance dite hobe?', 'advance'],
  ])('turns %s into %s', (question, terms) => {
    expect(withoutFillerWords(question)).toBe(terms);
  });

  it('keeps a question that is only filler words', () => {
    expect(withoutFillerWords('ki ache?')).toBe('ki ache?');
  });
});
