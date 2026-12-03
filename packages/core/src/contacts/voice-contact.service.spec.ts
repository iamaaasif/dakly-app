import { randomUUID } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import type { CustomerVoiceInput } from '@dakly/contracts/customer-voice';

import type { AiService } from '../ai/ai.service';
import type { UsageService } from '../usage/usage.service';
import { VoiceContactService } from './voice-contact.service';

describe('VoiceContactService', () => {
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
      service.draft('shop', 'actor', { ...input, audio: 'YWJjZA==' }),
    ).rejects.toMatchObject({
      code: 'CONTACT_VOICE_CREDITS',
    });
  });
});
