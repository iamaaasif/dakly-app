import { randomUUID } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import { customerVoiceInputSchema, type CustomerVoiceInput } from '@dakly/contracts/customer-voice';

import type { AiService } from '../ai/ai.service';
import type { UsageService } from '../usage/usage.service';
import { VoiceContactService } from './voice-contact.service';

describe('VoiceContactService', () => {
  it.each([
    ['bangla', 'গ্রাহকের বাংলা নাম'],
    ['english', 'English customer names'],
    ['mixed', 'Bangla, Banglish and English customer names'],
    [undefined, 'Bangla, Banglish and English customer names'],
  ] as const)('uses the transcription hint for language %s', async (language, expectedHint) => {
    const hints: string[] = [];
    const ai = {
      transcribe: async (_storeId: string, { hint }: Parameters<AiService['transcribe']>[1]) => {
        hints.push(hint);
        return { kind: 'output', text: '' };
      },
    } as unknown as AiService;
    const usage = {
      hasAllowance: async () => true,
      isConsumed: async () => false,
    } as unknown as UsageService;
    const service = new VoiceContactService(ai, usage);
    const input = customerVoiceInputSchema.parse({
      audio: 'T2dnUw==',
      contentType: 'audio/ogg',
      attemptId: randomUUID(),
      language,
    });

    await expect(service.draft('shop', 'actor', input)).resolves.toEqual({
      transcript: '',
      fields: {},
    });
    expect(hints).toEqual([expect.stringMatching(new RegExp(`^${expectedHint}`))]);
  });

  it('allows the same paid attempt to be retried after the shop uses its credits', async () => {
    const references = new Set<string>();
    const ai = {
      transcribe: vi.fn(async (_storeId, { usageReference }) => {
        references.add(usageReference);
        return { kind: 'output', text: 'নাম রিনা' };
      }),
      run: vi.fn(async () => ({ kind: 'failure', code: 'LLM_TIMEOUT' })),
    } as unknown as AiService;
    const usage = {
      hasAllowance: vi.fn(async () => references.size === 0),
      isConsumed: vi.fn(async (_storeId, _unit, reference) => references.has(reference)),
    } as unknown as UsageService;
    const service = new VoiceContactService(ai, usage);
    const input: CustomerVoiceInput = {
      audio: 'T2dnUw==',
      contentType: 'audio/ogg',
      attemptId: randomUUID(),
    };

    await expect(service.draft('shop', 'actor', input)).resolves.toEqual({
      transcript: 'নাম রিনা',
      fields: {},
    });
    await expect(service.draft('shop', 'actor', input)).resolves.toEqual({
      transcript: 'নাম রিনা',
      fields: {},
    });
    expect(references.size).toBe(1);
    await expect(
      service.draft('shop', 'actor', { ...input, audio: 'T2dnUwA=' }),
    ).rejects.toMatchObject({
      code: 'CONTACT_VOICE_CREDITS',
    });
  });

  it('rejects a mislabeled upload before checking or consuming a credit', async () => {
    const transcribe = vi.fn();
    const isConsumed = vi.fn();
    const hasAllowance = vi.fn();
    const service = new VoiceContactService(
      { transcribe } as unknown as AiService,
      { isConsumed, hasAllowance } as unknown as UsageService,
    );

    await expect(
      service.draft('shop', 'actor', {
        audio: 'T2dnUw==',
        contentType: 'audio/wav',
        attemptId: randomUUID(),
      }),
    ).rejects.toMatchObject({ code: 'CONTACT_VOICE_TYPE' });
    expect(isConsumed).not.toHaveBeenCalled();
    expect(hasAllowance).not.toHaveBeenCalled();
    expect(transcribe).not.toHaveBeenCalled();
  });
});
