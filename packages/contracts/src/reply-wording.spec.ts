import { describe, expect, it } from 'vitest';

import { hasWrongAmount, offerWords } from './reply-wording';

describe('offerWords refusal check', () => {
  it.each([
    'ফ্রি ডেলিভারি দেওয়া যাবে না।',
    'Sorry, free delivery is not available.',
    'free delivery dite parbo na, Dhaka-te 60 taka.',
    'ডিসকাউন্ট দেওয়া যাবে না, দাম ফিক্সড।',
    'Delivery to Dhaka is ৳60, so free delivery isn’t available.',
  ])('treats "%s" as a refusal, not an offer', (reply) => {
    expect(offerWords(reply)).toEqual([]);
  });

  it.each([
    ['ফ্রি ডেলিভারি দিচ্ছি আজকে।', ['ফ্রি']],
    ['Order korle free delivery pabe.', ['free']],
    ['10% discount paben.', ['10% discount']],
    ['Free delivery for you.', ['free']],
  ] as const)('still catches real offers in "%s"', (reply, expected) => {
    expect(offerWords(reply)).toEqual(expected);
  });
});

describe('offerWords polite closing', () => {
  it('does not read "feel free to ask" as an offer', () => {
    expect(offerWords('Feel free to ask about our products.')).toEqual([]);
  });
});

describe('hasWrongAmount budget refusal', () => {
  const known = (value: number) => value === 1450;
  const budget = new Set([1000]);
  it('lets a reply say the customer budget does not fit the real price', () => {
    const amounts = [
      { value: 1450, around: 'এই কুর্তির দাম ৳1450, তাই ' },
      { value: 1000, around: 'তাই ৳1000-এর মধ্যে হবে না। অন্য' },
    ];
    expect(hasWrongAmount(amounts, known, budget)).toBe(false);
  });

  it.each(['৳1000 এর মধ্যে নয়।', '৳1000 এর মধ্যে দেওয়া যাবে না।'])(
    'reads "%s" as a refusal',
    (around) => {
      const amounts = [
        { value: 1450, around: 'কুর্তির দাম ৳1450, ' },
        { value: 1000, around },
      ];
      expect(hasWrongAmount(amounts, known, budget)).toBe(false);
    },
  );

  it('still rejects the budget as a promised price next to a dearer product', () => {
    const amounts = [
      { value: 1450, around: 'কুর্তি ৳1450 আছে, ' },
      { value: 1000, around: 'আপনার ৳1000-এর মধ্যে দিতে পারি' },
    ];
    expect(hasWrongAmount(amounts, known, budget)).toBe(true);
  });
});
