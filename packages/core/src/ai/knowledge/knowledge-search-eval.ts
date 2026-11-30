import type { EvalLanguage, EvalQuestion } from './knowledge-search-eval-set';

export type SearchOutcome = { question: EvalQuestion; passages: string[] };

export type KnowledgeSearchScore = {
  answerable: number;
  found: number;
  // Mean of 1 / rank of the first passage holding the marker; 0 when none does.
  meanReciprocalRank: number;
  unanswerable: number;
  returnedNothing: number;
  foundByLanguage: Record<EvalLanguage, { asked: number; found: number }>;
  misses: string[];
  // Questions the shop cannot answer that still got passages, which the model may answer from.
  falseHits: string[];
};

export function scoreKnowledgeSearch(outcomes: SearchOutcome[]): KnowledgeSearchScore {
  const foundByLanguage: KnowledgeSearchScore['foundByLanguage'] = {
    bangla: { asked: 0, found: 0 },
    banglish: { asked: 0, found: 0 },
    english: { asked: 0, found: 0 },
    mixed: { asked: 0, found: 0 },
  };
  const misses: string[] = [];
  const falseHits: string[] = [];
  let reciprocalRanks = 0;
  let answerable = 0;
  let returnedNothing = 0;

  for (const { question, passages } of outcomes) {
    const { marker } = question;
    if (marker === null) {
      if (passages.length) falseHits.push(question.text);
      else returnedNothing += 1;
      continue;
    }
    answerable += 1;
    const language = foundByLanguage[question.language];
    language.asked += 1;
    const rank = passages.findIndex((passage) => passage.includes(marker)) + 1;
    if (rank === 0) {
      misses.push(question.text);
      continue;
    }
    language.found += 1;
    reciprocalRanks += 1 / rank;
  }

  return {
    answerable,
    found: answerable - misses.length,
    meanReciprocalRank: answerable ? reciprocalRanks / answerable : 0,
    unanswerable: outcomes.length - answerable,
    returnedNothing,
    foundByLanguage,
    misses,
    falseHits,
  };
}

export function formatKnowledgeSearchScore(label: string, score: KnowledgeSearchScore): string {
  const percent = (part: number, whole: number) =>
    whole ? `${Math.round((100 * part) / whole)}%` : '-';
  const languages = Object.entries(score.foundByLanguage).map(
    ([language, { asked, found }]) => `  ${language}: ${found}/${asked}`,
  );
  return [
    `Knowledge search eval (${label})`,
    `  found in top passages: ${score.found}/${score.answerable} (${percent(score.found, score.answerable)})`,
    `  mean reciprocal rank: ${score.meanReciprocalRank.toFixed(2)}`,
    `  no passages for unanswerable: ${score.returnedNothing}/${score.unanswerable} (${percent(score.returnedNothing, score.unanswerable)})`,
    ...languages,
    `  misses: ${score.misses.join(' | ') || 'none'}`,
    '',
  ].join('\n');
}
