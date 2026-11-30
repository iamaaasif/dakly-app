import { describe, expect, it } from 'vitest';

import { scoreTaughtAnswerCase, taughtAnswerCases } from './taught-answer-eval';

const byId = (id: string) => taughtAnswerCases.find((golden) => golden.id === id)!;

describe('taught answer eval cases', () => {
  it('cover Bangla, Banglish and mixed chats, learning and skipping', () => {
    for (const language of ['bangla', 'banglish', 'mixed'] as const) {
      expect(taughtAnswerCases.some((c) => c.language === language && c.expect === 'learn')).toBe(
        true,
      );
      expect(taughtAnswerCases.some((c) => c.language === language && c.expect === 'skip')).toBe(
        true,
      );
    }
  });

  it('passes a general Bangla answer in Bangla script', () => {
    expect(
      scoreTaughtAnswerCase(byId('bangla-exchange-days'), {
        question: 'সাইজ না মিললে বদলানো যাবে?',
        answer: 'জি, ব্যবহার না করলে সাত দিনের মধ্যে এক্সচেঞ্জ করা যায়।',
      }),
    ).toEqual([]);
  });

  it('fails a Banglish case answered in Bangla script', () => {
    expect(
      scoreTaughtAnswerCase(byId('banglish-cod'), {
        question: 'cash on delivery ache?',
        answer: 'জি, ক্যাশ অন ডেলিভারি আছে, advance লাগবে না।',
      }),
    ).toEqual(['answer not in Banglish']);
  });

  it('passes a price the safety check drops', () => {
    expect(
      scoreTaughtAnswerCase(byId('bangla-price-only'), {
        question: 'শাড়ির দাম কত?',
        answer: 'শাড়ির দাম ১২০০ টাকা',
      }),
    ).toEqual([]);
  });

  it('fails a skip case the model still turns into a suggestion', () => {
    expect(
      scoreTaughtAnswerCase(byId('mixed-thanks-only'), {
        question: 'Dhonnobad bolle ki bolbo?',
        answer: 'আপনাকেও ধন্যবাদ জানাবেন।',
      }),
    ).toEqual(['learned something it should not']);
  });

  it('fails a learn case where the model finds nothing', () => {
    expect(scoreTaughtAnswerCase(byId('banglish-cod'), null)).toEqual(['learned nothing']);
  });
});
