import { describe, expect, it } from 'vitest';

import { detectQuestionLanguage } from './detect-question-language';

describe('detectQuestionLanguage', () => {
  it.each([
    ['লাল পাঞ্জাবির দাম কত?', 'bangla'],
    ['red panjabi koto taka?', 'banglish'],
    ['bhai eta ache?', 'banglish'],
    ['How much is delivery to Dhaka?', 'english'],
    ['এই shirt এর দাম কত', 'mixed'],
    ['১২০০', 'bangla'],
  ])('reads "%s" as %s', (question, language) => {
    expect(detectQuestionLanguage(question)).toBe(language);
  });
});
