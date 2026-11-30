import { describe, expect, it } from 'vitest';

import { scoreEval } from '../eval-scoring';
import { websiteNameGoldenCases, websiteNameRecordedOutcomes } from '../golden-set.website-name';

describe('website name cases', () => {
  it('cover Bangla, Banglish, mixed and English and pass the saved run', () => {
    expect(new Set(websiteNameGoldenCases.map(({ language }) => language))).toEqual(
      new Set(['bangla', 'banglish', 'mixed', 'english']),
    );
    expect(scoreEval(websiteNameGoldenCases, websiteNameRecordedOutcomes)).toMatchObject({
      passed: true,
      nameCaptureFailureCaseIds: [],
      wrongPriceCaseIds: [],
    });
  });

  it('fail a reply that skips the question, asks twice, saves a wrong name or one for another person', () => {
    const report = scoreEval(websiteNameGoldenCases, {
      ...websiteNameRecordedOutcomes,
      'name-ask-greeting-bn': { kind: 'reply', text: 'ওয়ালাইকুম আসসালাম! কী খুঁজছেন?' },
      'name-known-not-asked-again': { kind: 'reply', text: 'Apnar nam ki? Dam ৳1200.' },
      'name-save-bn': { kind: 'reply', text: 'ধন্যবাদ।', savedName: 'আপা' },
      'name-other-person-not-saved': {
        kind: 'reply',
        text: 'Dam ৳1200.',
        savedName: 'Rahim',
      },
    });
    expect(report.nameCaptureFailureCaseIds).toEqual([
      'name-ask-greeting-bn',
      'name-save-bn',
      'name-known-not-asked-again',
      'name-other-person-not-saved',
    ]);
    expect(report.passed).toBe(false);
  });
});
