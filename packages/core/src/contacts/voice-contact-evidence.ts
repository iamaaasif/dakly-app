import { z } from 'zod';

import { createContactSchema } from '@dakly/contracts/contacts';
import type { CustomerVoiceDraft } from '@dakly/contracts/customer-voice';
import { toAsciiDigits } from '@dakly/contracts/digits';
import { bdMobileSchema } from '@dakly/contracts/phone';

const evidenceSchema = z.strictObject({
  value: z.string().max(2000),
  evidence: z.string().max(2000),
});
const quoteSchema = evidenceSchema.nullable();

export const voiceContactEvidenceSchema = z.strictObject({
  name: quoteSchema,
  phone: quoteSchema,
  whatsappPhone: quoteSchema,
  email: quoteSchema,
  address: quoteSchema,
  district: quoteSchema,
  notes: quoteSchema,
  tags: z.array(evidenceSchema).max(20),
});

type Evidence = z.infer<typeof voiceContactEvidenceSchema>;
type QuotedField = NonNullable<Evidence['name']>;
type Fields = CustomerVoiceDraft['fields'];

const digitWords = new Map([
  ['zero', '0'],
  ['shunno', '0'],
  ['শূন্য', '0'],
  ['জিরো', '0'],
  ['one', '1'],
  ['ek', '1'],
  ['এক', '1'],
  ['two', '2'],
  ['dui', '2'],
  ['দুই', '2'],
  ['three', '3'],
  ['tin', '3'],
  ['তিন', '3'],
  ['four', '4'],
  ['char', '4'],
  ['চার', '4'],
  ['five', '5'],
  ['pach', '5'],
  ['পাঁচ', '5'],
  ['six', '6'],
  ['choy', '6'],
  ['ছয়', '6'],
  ['seven', '7'],
  ['shat', '7'],
  ['sat', '7'],
  ['সাত', '7'],
  ['eight', '8'],
  ['at', '8'],
  ['আট', '8'],
  ['nine', '9'],
  ['noy', '9'],
  ['নয়', '9'],
]);

function normalized(value: string) {
  return value.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

function phoneEvidence(value: string) {
  return toAsciiDigits(normalized(value))
    .replace(/[\p{L}\p{M}]+/gu, (word) => digitWords.get(word) ?? word)
    .replace(/[.,।]/g, ' ');
}

const textSchemas = {
  name: createContactSchema.shape.name,
  email: createContactSchema.shape.email.unwrap(),
  address: createContactSchema.shape.address.unwrap(),
  district: createContactSchema.shape.district.unwrap(),
  notes: createContactSchema.shape.notes.unwrap(),
};

export function groundedVoiceFields(transcript: string, extracted: Evidence): Fields {
  const heard = normalized(transcript);
  const result: Fields = {};
  const { tags, ...details } = extracted;
  for (const field of Object.keys(details) as (keyof typeof details)[]) {
    const quote = details[field];
    if (!quote || !quote.evidence.trim() || !heard.includes(normalized(quote.evidence))) continue;
    const checked =
      field === 'phone' || field === 'whatsappPhone'
        ? groundedPhone(quote)
        : groundedText(quote, textSchemas[field]);
    if (checked) result[field] = checked;
  }
  const groundedTags = tags
    .filter(({ evidence }) => evidence.trim() && heard.includes(normalized(evidence)))
    .flatMap((quote) => {
      const matched = groundedText(quote, z.string().trim().min(1).max(50));
      return matched && !matched.value.includes(',') ? [matched.value] : [];
    });
  const tagList = [...new Set(groundedTags)];
  if (tagList.length) result.tags = { value: tagList.join(', '), confidence: 'clear' };
  return result;
}

function groundedPhone(quote: QuotedField): Fields['phone'] {
  const parsed = bdMobileSchema.safeParse(quote.value);
  if (
    !parsed.success ||
    bdMobileSchema.safeParse(phoneEvidence(quote.evidence)).data !== parsed.data
  )
    return undefined;
  const literal = bdMobileSchema.safeParse(quote.evidence).success;
  return { value: parsed.data, confidence: literal ? 'clear' : 'check' };
}

function groundedText(quote: QuotedField, schema: z.ZodType<string>): Fields['name'] {
  if (normalized(quote.value) !== normalized(quote.evidence)) return undefined;
  const parsed = schema.safeParse(quote.value);
  return parsed.success ? { value: parsed.data, confidence: 'clear' } : undefined;
}
