import { describe, expect, it } from 'vitest';

import { detectConsentKeyword } from './consent-keywords';

describe('detectConsentKeyword', () => {
  it.each([
    ['STOP', 'english'],
    [' stop! ', 'english'],
    ['Please unsubscribe', 'english'],
    ['opt-out', 'english'],
    ["don't message me", 'english'],
    ['বন্ধ', 'bangla'],
    ['বন্ধ করুন।', 'bangla'],
    ['আর মেসেজ দিবেন না', 'bangla'],
    ['আনসাবস্ক্রাইব', 'bangla'],
    ['bondho', 'bangla'],
    ['Message bondho koro', 'bangla'],
    ['ar msg dibe na', 'bangla'],
  ] as const)('reads %j as stop in %s', (text, language) => {
    expect(detectConsentKeyword(text)).toEqual({ intent: 'stop', language });
  });

  it.each([
    ['START', 'english'],
    ['Subscribe', 'english'],
    ['শুরু করুন', 'bangla'],
    ['চালু', 'bangla'],
    ['shuru koro', 'bangla'],
    ['message chalu', 'bangla'],
  ] as const)('reads %j as start in %s', (text, language) => {
    expect(detectConsentKeyword(text)).toEqual({ intent: 'start', language });
  });

  it.each([
    'stop the order, I picked the wrong size',
    'please do not stop the delivery',
    'আমার অর্ডার বন্ধ করবেন না',
    'দোকান কি বন্ধ আছে?',
    'bondho nai to ajke?',
    'start price koto',
    '',
    'ok',
  ])('ignores %j', (text) => {
    expect(detectConsentKeyword(text)).toBeUndefined();
  });
});
