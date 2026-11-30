import { describe, expect, it } from 'vitest';

import { readableOn } from './contrast';
import { detectLanguage, stringsFor } from './strings';

describe('language and colour', () => {
  it('reads Bangla when the page or the browser says so, and English otherwise', () => {
    expect(detectLanguage(undefined, 'bn-BD')).toBe('bn');
    expect(detectLanguage('en', 'bn-BD')).toBe('en');
    expect(detectLanguage('bn', 'en-US')).toBe('bn');
    expect(detectLanguage(undefined, 'hi-IN')).toBe('en');
  });

  it('has every text in both languages', () => {
    expect(Object.keys(stringsFor('bn')).sort()).toEqual(Object.keys(stringsFor('en')).sort());
    expect(Object.values(stringsFor('bn')).every((text) => text.length > 0)).toBe(true);
  });

  it('puts dark text on light colours and white on dark ones', () => {
    expect(readableOn('#ffffff')).toBe('#111827');
    expect(readableOn('#facc15')).toBe('#111827');
    expect(readableOn('#1a7f5a')).toBe('#ffffff');
    expect(readableOn('#000000')).toBe('#ffffff');
  });
});
