import { describe, expect, it } from 'vitest';

import { isCatalogueQuestion } from './catalogue-question';

describe('isCatalogueQuestion', () => {
  it.each([
    'এই শাড়ির দাম কত?',
    'dam koto bhai',
    'What is the price of this?',
    'L size stock e ache?',
    'ডিসকাউন্ট দেওয়া যাবে',
  ])('treats %s as a price or stock question', (question) => {
    expect(isCatalogueQuestion(question)).toBe(true);
  });

  it.each([
    'আপনারা কি রিটার্ন নেন?',
    'return policy ki?',
    'Do you deliver outside Dhaka?',
    'delivery charge koto?',
    'advance koto taka?',
    'COD available in Sylhet?',
    'bKash available?',
  ])('leaves %s for the owner to answer', (question) => {
    expect(isCatalogueQuestion(question)).toBe(false);
  });
});
