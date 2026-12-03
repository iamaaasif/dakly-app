import { z } from 'zod';

export const CUSTOMER_VOICE_MAX_BYTES = 650 * 1024;
export const customerVoiceTypes = [
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
] as const;
export const customerVoiceLanguages = ['bangla', 'english', 'mixed'] as const;
export type CustomerVoiceLanguage = (typeof customerVoiceLanguages)[number];

export const customerVoiceInputSchema = z.strictObject({
  audio: z
    .base64()
    .min(4)
    .max(Math.ceil(CUSTOMER_VOICE_MAX_BYTES / 3) * 4),
  contentType: z.enum(customerVoiceTypes),
  attemptId: z.uuid(),
  language: z.enum(customerVoiceLanguages).optional(),
});

export type CustomerVoiceInput = z.infer<typeof customerVoiceInputSchema>;

export const voiceContactLabels = {
  name: 'Name',
  phone: 'Mobile number',
  whatsappPhone: 'WhatsApp number',
  email: 'Email',
  address: 'Address',
  district: 'District',
  notes: 'Notes',
  tags: 'Tags',
} as const;

type VoiceContactField = { value: string; confidence: 'clear' | 'check' };
type VoiceContactKey = keyof typeof voiceContactLabels;
export type CustomerVoiceDraft = {
  transcript: string;
  fields: Partial<Record<VoiceContactKey, VoiceContactField>>;
};
