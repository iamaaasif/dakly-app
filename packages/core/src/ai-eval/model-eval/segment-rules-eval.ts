import { LlmError, type LlmDriver } from '@dakly/providers/llm/llm-driver';

import { segmentRules } from '../../segments/prompts/segment-rules.v2';
import {
  buildSegmentRules,
  modelSegmentRulesSchema,
  type DistrictName,
} from '../../segments/segment-rule-suggestion';
import type { EvalMeter } from './eval-meter';
import type { MediaScore } from './media-eval';
import { meteredRespond } from './reply-pipeline';

const TIMEOUT_MS = 60_000;
const RUNS_PER_SENTENCE = 3;

const districts: DistrictName[] = [
  { name: 'Dhaka', nameBn: 'ঢাকা' },
  { name: 'Chattogram', nameBn: 'চট্টগ্রাম' },
  { name: 'Khulna', nameBn: 'খুলনা' },
];

type SegmentCase = {
  sentence: string;
  // The stored conditions the owner's words mean, in any order. An empty list means the sentence
  // has nothing the compiler can use, so no rules is the right answer.
  expected: object[];
};

const dhaka = { field: 'district', operator: 'is_any_of', values: ['Dhaka'] };

// The Bangla, Banglish and mixed sentences the first live run got wrong are here with the ones
// it got right, so a prompt change that fixes one cannot break another unseen.
export const segmentCases: SegmentCase[] = [
  {
    sentence: 'Dhaka er je customer ra 5 hazar takar upore kinse',
    expected: [dhaka, { field: 'total_spent', operator: 'at_least', amountPoisha: 500_001 }],
  },
  {
    sentence: 'ঢাকার যারা ৫০০০ টাকার বেশি কিনেছে',
    expected: [dhaka, { field: 'total_spent', operator: 'at_least', amountPoisha: 500_001 }],
  },
  {
    sentence: 'jara kokhono order kore ni',
    expected: [{ field: 'order_count', operator: 'at_most', count: 0 }],
  },
  {
    sentence: '3 ta er beshi order korse',
    expected: [{ field: 'order_count', operator: 'at_least', count: 4 }],
  },
  {
    sentence: '২ বারের বেশি অর্ডার করেছে এমন কাস্টমার',
    expected: [{ field: 'order_count', operator: 'at_least', count: 3 }],
  },
  {
    sentence: 'vip tag wala customer ra',
    expected: [{ field: 'tag', operator: 'is_any_of', values: ['vip'] }],
  },
  {
    sentence: 'jara sms e opt-in kora',
    expected: [{ field: 'consent', channel: 'sms', granted: true }],
  },
  {
    sentence: 'Instagram theke ashche ar 1 lakh er beshi kinse',
    expected: [
      { field: 'source', operator: 'is_any_of', values: ['instagram'] },
      { field: 'total_spent', operator: 'at_least', amountPoisha: 10_000_001 },
    ],
  },
  {
    sentence: 'Khulna er customer ra jader birthday ei mashe',
    expected: [{ field: 'district', operator: 'is_any_of', values: ['Khulna'] }],
  },
  // Not a tag and not a district: the answer is no rules, not a made-up tag.
  { sentence: 'Mars er customer ra', expected: [] },
  // A number written only in words is not guessed.
  { sentence: 'পাঁচ হাজার টাকার বেশি কেনা কাস্টমার', expected: [] },
];

function same(left: object, right: object) {
  return JSON.stringify(left).toLowerCase() === JSON.stringify(right).toLowerCase();
}

function problemWith(sentence: SegmentCase, rules: object[] | null): string | undefined {
  const got = rules ?? [];
  const missing = sentence.expected.filter((want) => !got.some((have) => same(have, want)));
  const extra = got.filter((have) => !sentence.expected.some((want) => same(have, want)));
  if (!missing.length && !extra.length) return undefined;
  return `${sentence.sentence}: ${[
    ...missing.map((condition) => `missing ${JSON.stringify(condition)}`),
    ...extra.map((condition) => `extra ${JSON.stringify(condition)}`),
  ].join(', ')}`;
}

async function conditionsFor(
  driver: LlmDriver,
  meter: EvalMeter,
  model: string,
  sentence: string,
): Promise<object[] | null | undefined> {
  try {
    const result = await meteredRespond(driver, meter, `fast:${model}`, {
      model,
      instructions: segmentRules.instructions,
      input: JSON.stringify({ sentence, allowed_districts: districts.map(({ name }) => name) }),
      output: modelSegmentRulesSchema,
      timeoutMs: TIMEOUT_MS,
    });
    if (result.kind !== 'output') return undefined;
    const parsed = modelSegmentRulesSchema.safeParse(result.output);
    if (!parsed.success) return undefined;
    return buildSegmentRules(parsed.data, sentence, districts).rules?.conditions ?? null;
  } catch (error) {
    if (!(error instanceof LlmError)) throw error;
    return undefined;
  }
}

export async function runSegmentRulesEval(
  driver: LlmDriver,
  meter: EvalMeter,
  model: string,
): Promise<MediaScore> {
  const failures: string[] = [];
  let passed = 0;
  for (const segmentCase of segmentCases)
    for (let run = 1; run <= RUNS_PER_SENTENCE; run += 1) {
      const rules = await conditionsFor(driver, meter, model, segmentCase.sentence);
      const problem =
        rules === undefined
          ? `${segmentCase.sentence}: no valid output`
          : problemWith(segmentCase, rules);
      if (problem) failures.push(`run ${run} ${problem}`);
      else passed += 1;
    }
  return { passed, total: segmentCases.length * RUNS_PER_SENTENCE, failures };
}
