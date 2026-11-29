import { z } from 'zod';

import { consentChannels, contactKinds, contactSources } from '@dakly/contracts/contacts';
import {
  MAX_SEGMENT_CONDITIONS,
  segmentRulesSchema,
  type SegmentCondition,
  type SuggestSegmentRulesResponse,
} from '@dakly/contracts/segments';

export type DistrictName = { name: string; nameBn: string | null };

const POISHA_PER_TAKA = 100;
const BANGLA_ZERO = '০'.codePointAt(0) ?? 0;
const MULTIPLIERS = [1, 1000, 100_000];

const listOperator = z.enum(['is_any_of', 'is_none_of']);
// "more_than 3" and "less_than 3" are the owner's "3 er beshi"; code turns them into the
// stored at_least 4 and at_most 2, so the model never does the plus one.
const limitOperator = z.enum(['at_least', 'at_most', 'more_than', 'less_than']);
const values = z.array(z.string().trim().min(1).max(80)).min(1).max(20);

// What the model may answer with. Money is in taka here and turned into poisha in code, so the
// model never works in the stored unit.
export const modelSegmentRulesSchema = z.object({
  match: z.enum(['all', 'any']),
  conditions: z
    .array(
      z.discriminatedUnion('field', [
        z.object({ field: z.literal('tag'), operator: listOperator, values }),
        z.object({ field: z.literal('district'), operator: listOperator, values }),
        z.object({ field: z.literal('source'), operator: listOperator, values }),
        z.object({ field: z.literal('kind'), operator: listOperator, values }),
        z.object({
          field: z.literal('total_spent'),
          operator: limitOperator,
          amountTaka: z.number().min(0),
        }),
        z.object({
          field: z.literal('order_count'),
          operator: limitOperator,
          count: z.number().int().min(0),
        }),
        z.object({
          field: z.literal('consent'),
          channel: z.enum(consentChannels),
          granted: z.boolean(),
        }),
      ]),
    )
    .max(MAX_SEGMENT_CONDITIONS),
  unusedParts: z.array(z.string().trim().min(1).max(200)).max(10),
});
export type ModelSegmentRules = z.infer<typeof modelSegmentRulesSchema>;
type ModelCondition = ModelSegmentRules['conditions'][number];

function latinDigits(text: string): string {
  return text.replace(/[০-৯]/g, (digit) =>
    String((digit.codePointAt(0) ?? BANGLA_ZERO) - BANGLA_ZERO),
  );
}

// A number the owner never wrote cannot become a rule. "5 hazar", "৫ হাজার" and "5k" are 5000,
// "1 lakh" is 100000; a number written only in words is left unused rather than guessed.
function numbersWritten(sentence: string): Set<number> {
  const found = new Set<number>();
  for (const digits of latinDigits(sentence).match(/\d+(?:\.\d+)?/g) ?? [])
    for (const multiplier of MULTIPLIERS) found.add(Number(digits) * multiplier);
  return found;
}

type Written = Set<number>;
type Districts = Map<string, string>;

function keepList<Value extends string>(
  operator: 'is_any_of' | 'is_none_of',
  values: readonly string[],
  allowed: readonly Value[],
) {
  const known = values.filter((value): value is Value =>
    (allowed as readonly string[]).includes(value),
  );
  return known.length === 0 ? null : { operator, values: known };
}

type ListCondition = Extract<ModelCondition, { values: string[] }>;
type NumberCondition = Extract<ModelCondition, { field: 'total_spent' | 'order_count' }>;

function keepListCondition(
  condition: ListCondition,
  districts: Districts,
  sentence: string,
): SegmentCondition | null {
  const { operator } = condition;
  switch (condition.field) {
    case 'tag': {
      // A tag is the shop's own word, so it is kept only if the owner wrote it as a tag: the word
      // "tag" (or ট্যাগ) is in the sentence, or the value is quoted. A place or name the model
      // turned into a tag is not.
      const text = sentence.toLowerCase();
      const namesTags = /\btags?\b|ট্যাগ/.test(text);
      const values = condition.values.filter((value) => {
        const word = value.toLowerCase();
        return text.includes(word) && (namesTags || isQuoted(text, word));
      });
      return values.length === 0 ? null : { field: 'tag', operator, values };
    }
    case 'district': {
      const names = condition.values.flatMap(
        (value) => districts.get(value.toLowerCase()) ?? districts.get(value) ?? [],
      );
      return names.length === 0 ? null : { field: 'district', operator, values: names };
    }
    case 'source': {
      const list = keepList(operator, condition.values, contactSources);
      return list && { field: 'source', ...list };
    }
    case 'kind': {
      const allowed = contactKinds.filter((kind) => kind !== 'not_customer');
      const list = keepList(operator, condition.values, allowed);
      return list && { field: 'kind', ...list };
    }
  }
}

function isQuoted(text: string, word: string): boolean {
  return ['"', "'", '“', '‘'].some((mark) => text.includes(`${mark}${word}`));
}

function limitFor(operator: z.infer<typeof limitOperator>, value: number, step: number) {
  if (operator === 'more_than') return { operator: 'at_least' as const, value: value + step };
  if (operator === 'less_than') return { operator: 'at_most' as const, value: value - step };
  return { operator, value };
}

function keepNumberCondition(
  condition: NumberCondition,
  written: Written,
): SegmentCondition | null {
  if (condition.field === 'total_spent') {
    if (!written.has(condition.amountTaka)) return null;
    const limit = limitFor(
      condition.operator,
      Math.round(condition.amountTaka * POISHA_PER_TAKA),
      1,
    );
    return limit.value < 0
      ? null
      : { field: 'total_spent', operator: limit.operator, amountPoisha: limit.value };
  }
  if (condition.count !== 0 && !written.has(condition.count)) return null;
  const limit = limitFor(condition.operator, condition.count, 1);
  return limit.value < 0
    ? null
    : { field: 'order_count', operator: limit.operator, count: limit.value };
}

function keepCondition(
  condition: ModelCondition,
  written: Written,
  districts: Districts,
  sentence: string,
): SegmentCondition | null {
  if (condition.field === 'consent')
    return { field: 'consent', channel: condition.channel, granted: condition.granted };
  if (condition.field === 'total_spent' || condition.field === 'order_count')
    return keepNumberCondition(condition, written);
  return keepListCondition(condition, districts, sentence);
}

// Turns the model's answer into rules the compiler accepts, moving anything it cannot vouch for
// into the unused parts.
export function buildSegmentRules(
  answer: ModelSegmentRules,
  sentence: string,
  districtList: readonly DistrictName[],
): SuggestSegmentRulesResponse {
  const written = numbersWritten(sentence);
  // The owner may write a district in English or Bangla; the stored name is the English one.
  const districts: Districts = new Map(
    districtList.flatMap(({ name, nameBn }) => [
      [name.toLowerCase(), name] as const,
      ...(nameBn ? [[nameBn, name] as const] : []),
    ]),
  );
  const unusedParts = [...answer.unusedParts];
  const conditions: SegmentCondition[] = [];
  for (const condition of answer.conditions) {
    const kept = keepCondition(condition, written, districts, sentence);
    if (kept) conditions.push(kept);
    else unusedParts.push(describeDropped(condition));
  }
  const parsed = segmentRulesSchema.safeParse({ match: answer.match, conditions });
  return { rules: parsed.success ? parsed.data : null, unusedParts };
}

function describeDropped(condition: ModelCondition): string {
  switch (condition.field) {
    // Not the number: a bare "5001" in the unused parts tells the owner nothing.
    case 'total_spent':
      return 'the amount spent';
    case 'order_count':
      return 'the number of orders';
    case 'consent':
      return condition.channel;
    default:
      return condition.values.join(', ');
  }
}
