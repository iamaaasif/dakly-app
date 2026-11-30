import { describe, expect, it } from 'vitest';

import { scoreKnowledgeSearch } from './knowledge-search-eval';
import {
  evalAnswers,
  evalQuestions,
  evalShopGuide,
  evalWebsitePage,
  type EvalQuestion,
} from './knowledge-search-eval-set';

const delivery: EvalQuestion = {
  text: 'dhakar baire delivery charge koto?',
  language: 'banglish',
  marker: 'ঢাকার বাইরে ১৩০ টাকা',
};
const weather: EvalQuestion = { text: 'আজকে আবহাওয়া কেমন?', language: 'bangla', marker: null };

describe('scoreKnowledgeSearch', () => {
  it('counts a question as found by the rank of the first passage holding its marker', () => {
    const score = scoreKnowledgeSearch([
      { question: delivery, passages: ['ঢাকার ভিতরে ৭০ টাকা', 'ঢাকার বাইরে ১৩০ টাকা।'] },
      { question: { ...delivery, language: 'english' }, passages: ['Return in 3 days'] },
    ]);

    expect(score).toMatchObject({
      answerable: 2,
      found: 1,
      meanReciprocalRank: 0.25,
      misses: ['dhakar baire delivery charge koto?'],
    });
    expect(score.foundByLanguage.banglish).toEqual({ asked: 1, found: 1 });
    expect(score.foundByLanguage.english).toEqual({ asked: 1, found: 0 });
  });

  it('rewards returning nothing for a question the shop cannot answer', () => {
    const score = scoreKnowledgeSearch([
      { question: weather, passages: [] },
      { question: { ...weather, text: 'Do you sell iPhone 17?' }, passages: ['Watch warranty'] },
    ]);

    expect(score).toMatchObject({
      answerable: 0,
      meanReciprocalRank: 0,
      unanswerable: 2,
      returnedNothing: 1,
      falseHits: ['Do you sell iPhone 17?'],
    });
  });
});

describe('knowledge search eval set', () => {
  const knowledgeText = [
    ...evalAnswers.map(({ question, answer }) => `${question}\n${answer}`),
    evalShopGuide.text,
    `${evalWebsitePage.title}\n${evalWebsitePage.text}`,
  ].join('\n');
  const markers = [
    ...evalAnswers.map(({ marker }) => marker),
    ...evalShopGuide.markers,
    ...evalWebsitePage.markers,
  ];

  it('finds each marker exactly once in the shop knowledge', () => {
    const counts = markers.map((marker) => [marker, knowledgeText.split(marker).length - 1]);
    expect(counts.filter(([, count]) => count !== 1)).toEqual([]);
  });

  it('asks at least four questions about every fact', () => {
    const thin = markers.filter(
      (marker) => evalQuestions.filter((question) => question.marker === marker).length < 4,
    );
    expect(thin).toEqual([]);
    expect(
      evalQuestions.filter(({ marker }) => marker !== null && !markers.includes(marker)),
    ).toEqual([]);
  });

  it('covers every language and twenty questions the shop cannot answer', () => {
    expect(new Set(evalQuestions.map(({ language }) => language))).toEqual(
      new Set(['bangla', 'banglish', 'english', 'mixed']),
    );
    expect(evalQuestions.filter(({ marker }) => marker === null)).toHaveLength(20);
  });
});
