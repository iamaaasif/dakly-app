import { z } from 'zod';

export const CUSTOMER_VOICE_MAX_BYTES = 650 * 1024;
export const customerVoiceTypes = [
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
] as const;
// Browsers can omit the MIME type or label an audio-only WebM as video/webm.
export function detectCustomerVoiceType(
  header: Uint8Array,
): (typeof customerVoiceTypes)[number] | undefined {
  const has = (offset: number, ...signature: number[]) =>
    signature.every((byte, index) => header[offset + index] === byte);

  if (has(0, 0x1a, 0x45, 0xdf, 0xa3)) return 'audio/webm';
  if (has(4, 0x66, 0x74, 0x79, 0x70)) return 'audio/mp4';
  if (has(0, 0x4f, 0x67, 0x67, 0x53)) return 'audio/ogg';
  if (has(0, 0x52, 0x49, 0x46, 0x46) && has(8, 0x57, 0x41, 0x56, 0x45)) return 'audio/wav';
  if (has(0, 0x49, 0x44, 0x33)) return 'audio/mpeg';
  if (isMpegAudioFrame(header)) return 'audio/mpeg';
  return undefined;
}

function isMpegAudioFrame(header: Uint8Array) {
  const [sync, versionAndLayer] = header;
  return (
    header.length >= 4 &&
    sync === 0xff &&
    versionAndLayer !== undefined &&
    (versionAndLayer & 0xe0) === 0xe0 &&
    (versionAndLayer & 0x18) !== 0x08 &&
    (versionAndLayer & 0x06) !== 0
  );
}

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
