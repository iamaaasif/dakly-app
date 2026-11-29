import { describe, expect, it } from 'vitest';

import {
  buildSegmentRules,
  type DistrictName,
  type ModelSegmentRules,
} from './segment-rule-suggestion';

const districts: DistrictName[] = [
  { name: 'Dhaka', nameBn: 'ঢাকা' },
  { name: 'Chattogram', nameBn: 'চট্টগ্রাম' },
  { name: 'Barisal', nameBn: 'বরিশাল' },
];

function answer(parts: Partial<ModelSegmentRules>): ModelSegmentRules {
  return { match: 'all', conditions: [], unusedParts: [], ...parts };
}

// Each case is a sentence an owner could type and the answer a correct model gives. These test
// what the code does with the answer; a run against the live model is a separate check.
describe('segment rules from a sentence', () => {
  it('reads Bangla: a district and a spend written in Bangla digits', () => {
    const result = buildSegmentRules(
      answer({
        conditions: [
          { field: 'district', operator: 'is_any_of', values: ['ঢাকা'] },
          { field: 'total_spent', operator: 'at_least', amountTaka: 5000 },
        ],
      }),
      'ঢাকার যেসব কাস্টমার ৫০০০ টাকার বেশি কিনেছে',
      districts,
    );
    expect(result).toEqual({
      rules: {
        match: 'all',
        conditions: [
          { field: 'district', operator: 'is_any_of', values: ['Dhaka'] },
          { field: 'total_spent', operator: 'at_least', amountPoisha: 500_000 },
        ],
      },
      unusedParts: [],
    });
  });

  it('keeps a tag the owner wrote and moves an invented one to the unused parts', () => {
    const result = buildSegmentRules(
      answer({
        conditions: [
          { field: 'tag', operator: 'is_any_of', values: ['VIP'] },
          { field: 'tag', operator: 'is_any_of', values: ['wholesale'] },
        ],
      }),
      'vip tag wala customers',
      districts,
    );
    expect(result).toEqual({
      rules: {
        match: 'all',
        conditions: [{ field: 'tag', operator: 'is_any_of', values: ['VIP'] }],
      },
      unusedParts: ['wholesale'],
    });
  });

  it('reads Banglish: "5 hazar" is 5000 taka', () => {
    const result = buildSegmentRules(
      answer({
        conditions: [
          { field: 'district', operator: 'is_any_of', values: ['chattogram'] },
          { field: 'total_spent', operator: 'at_least', amountTaka: 5000 },
        ],
      }),
      'Chattogram er customer jara 5 hazar takar upore kinse',
      districts,
    );
    expect(result.rules?.conditions).toEqual([
      { field: 'district', operator: 'is_any_of', values: ['Chattogram'] },
      { field: 'total_spent', operator: 'at_least', amountPoisha: 500_000 },
    ]);
  });

  it('reads mixed text: consent and an order count, joined with or', () => {
    const result = buildSegmentRules(
      answer({
        match: 'any',
        conditions: [
          { field: 'consent', channel: 'whatsapp', granted: true },
          { field: 'order_count', operator: 'at_least', count: 3 },
        ],
      }),
      'WhatsApp consent ache অথবা ৩ টা order er beshi',
      districts,
    );
    expect(result.rules).toEqual({
      match: 'any',
      conditions: [
        { field: 'consent', channel: 'whatsapp', granted: true },
        { field: 'order_count', operator: 'at_least', count: 3 },
      ],
    });
  });

  it('keeps "never ordered" without a written number', () => {
    const result = buildSegmentRules(
      answer({ conditions: [{ field: 'order_count', operator: 'at_most', count: 0 }] }),
      'যারা কখনো অর্ডার করেনি',
      districts,
    );
    expect(result.rules?.conditions).toEqual([
      { field: 'order_count', operator: 'at_most', count: 0 },
    ]);
  });

  it('turns a Bangla lakh into its number', () => {
    const result = buildSegmentRules(
      answer({ conditions: [{ field: 'total_spent', operator: 'at_least', amountTaka: 100_000 }] }),
      '১ লাখ টাকার বেশি',
      districts,
    );
    expect(result.rules?.conditions).toEqual([
      { field: 'total_spent', operator: 'at_least', amountPoisha: 10_000_000 },
    ]);
  });

  it('drops a number the owner never wrote, rather than use the model’s guess', () => {
    const result = buildSegmentRules(
      answer({
        conditions: [
          { field: 'district', operator: 'is_any_of', values: ['Dhaka'] },
          { field: 'total_spent', operator: 'at_least', amountTaka: 10_000 },
        ],
      }),
      'Dhaka te jara onek kinse',
      districts,
    );
    expect(result.rules?.conditions).toEqual([
      { field: 'district', operator: 'is_any_of', values: ['Dhaka'] },
    ]);
    expect(result.unusedParts).toEqual(['the amount spent']);
  });

  it('gives no rules when nothing can be used, and passes on what the model could not express', () => {
    const result = buildSegmentRules(
      answer({
        conditions: [{ field: 'district', operator: 'is_any_of', values: ['Atlantis'] }],
        unusedParts: ['নীল রং পছন্দ'],
      }),
      'Atlantis এর যারা নীল রং পছন্দ করে',
      districts,
    );
    expect(result).toEqual({ rules: null, unusedParts: ['নীল রং পছন্দ', 'Atlantis'] });
  });

  it('reads a Bangla district name that the model left in Bangla', () => {
    const result = buildSegmentRules(
      answer({ conditions: [{ field: 'district', operator: 'is_none_of', values: ['বরিশাল'] }] }),
      'বরিশাল বাদে সবাই',
      districts,
    );
    expect(result.rules?.conditions).toEqual([
      { field: 'district', operator: 'is_none_of', values: ['Barisal'] },
    ]);
  });

  it('does not turn a place the owner named into a tag', () => {
    const result = buildSegmentRules(
      answer({ conditions: [{ field: 'tag', operator: 'is_any_of', values: ['Mars'] }] }),
      'Mars er customer ra',
      districts,
    );
    expect(result.rules).toBeNull();
    expect(result.unusedParts).toEqual(['Mars']);
  });

  it('keeps a quoted tag', () => {
    const result = buildSegmentRules(
      answer({ conditions: [{ field: 'tag', operator: 'is_any_of', values: ['Eid'] }] }),
      'jader "Eid" lekha',
      districts,
    );
    expect(result.rules?.conditions).toEqual([
      { field: 'tag', operator: 'is_any_of', values: ['Eid'] },
    ]);
  });

  it.each([
    ['3 ta er beshi order', 3, 4],
    ['২ বারের বেশি অর্ডার', 2, 3],
  ])('reads "more than" in "%s" as one above the number written', (sentence, written, stored) => {
    const result = buildSegmentRules(
      answer({ conditions: [{ field: 'order_count', operator: 'more_than', count: written }] }),
      sentence,
      districts,
    );
    expect(result.rules?.conditions).toEqual([
      { field: 'order_count', operator: 'at_least', count: stored },
    ]);
  });

  it('reads a Bangla "more than ৫০০০ taka" as one poisha above 5000 taka', () => {
    const result = buildSegmentRules(
      answer({ conditions: [{ field: 'total_spent', operator: 'more_than', amountTaka: 5000 }] }),
      'ঢাকার যারা ৫০০০ টাকার বেশি কিনেছে',
      districts,
    );
    expect(result.rules?.conditions).toEqual([
      { field: 'total_spent', operator: 'at_least', amountPoisha: 500_001 },
    ]);
  });

  it('reads "fewer than" as one below, and drops it when nothing can be fewer', () => {
    const result = buildSegmentRules(
      answer({
        conditions: [
          { field: 'order_count', operator: 'less_than', count: 3 },
          { field: 'order_count', operator: 'less_than', count: 0 },
        ],
      }),
      '3 tar kom order',
      districts,
    );
    expect(result.rules?.conditions).toEqual([
      { field: 'order_count', operator: 'at_most', count: 2 },
    ]);
  });
});
