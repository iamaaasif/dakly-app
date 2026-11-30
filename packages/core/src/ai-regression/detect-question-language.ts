const banglaScript = /[ঀ-৿]/;
const latinWord = /[a-z]{2,}/i;
// Words an English sentence does not use. Owners can change the language when this guesses wrong.
const banglishWords = new Set([
  'koto', 'kto', 'dam', 'taka', 'tk', 'ache', 'achhe', 'ase', 'nai', 'lagbe', 'chai', 'kobe',
  'kothay', 'kemon', 'eta', 'eita', 'ota', 'bhai', 'vai', 'apu', 'dibo', 'den', 'hobe', 'pabo',
  'pathan', 'pathaben', 'jonno', 'ekta', 'kina', 'nibo', 'nebo', 'amar', 'apnar', 'pathabo',
]); // prettier-ignore

export type QuestionLanguage = 'bangla' | 'banglish' | 'mixed' | 'english';

export function detectQuestionLanguage(question: string): QuestionLanguage {
  const hasBangla = banglaScript.test(question);
  const hasLatin = latinWord.test(question);
  if (hasBangla) return hasLatin ? 'mixed' : 'bangla';
  const words = question.toLowerCase().match(/[a-z]+/g) ?? [];
  return words.some((word) => banglishWords.has(word)) ? 'banglish' : 'english';
}
