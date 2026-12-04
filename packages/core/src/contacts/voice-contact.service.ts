import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';

import {
  CUSTOMER_VOICE_MAX_BYTES,
  detectCustomerVoiceType,
  type CustomerVoiceDraft,
  type CustomerVoiceInput,
} from '@dakly/contracts/customer-voice';

import { AiService } from '../ai/ai.service';
import { UsageService } from '../usage/usage.service';
import { contactError } from './contacts.errors';
import { readVoiceContact } from './prompts/read-voice-contact.v1';
import { voiceContactTranscriptionHints } from './prompts/voice-contact-transcription.v1';
import { groundedVoiceFields, voiceContactEvidenceSchema } from './voice-contact-evidence';

const maxTranscriptLength = 4000;

@Injectable()
export class VoiceContactService {
  constructor(
    @Inject(AiService) private readonly ai: AiService,
    @Inject(UsageService) private readonly usage: UsageService,
  ) {}

  async draft(
    storeId: string,
    userId: string,
    input: CustomerVoiceInput,
  ): Promise<CustomerVoiceDraft> {
    const bytes = Buffer.from(input.audio, 'base64');
    if (!bytes.length || bytes.length > CUSTOMER_VOICE_MAX_BYTES)
      throw contactError('CONTACT_VOICE_SIZE');
    if (detectCustomerVoiceType(bytes) !== input.contentType)
      throw contactError('CONTACT_VOICE_TYPE');
    const digest = createHash('sha256').update(bytes).digest('hex');
    const usageReference = `voice:contact:${userId}:${input.attemptId}:${digest}`;
    await this.requireAllowance(storeId, usageReference);
    const reading = await this.ai.transcribe(storeId, {
      audio: { contentType: input.contentType, bytes },
      hint: voiceContactTranscriptionHints[input.language ?? 'mixed'],
      usageReference,
    });
    if (reading.kind === 'failure') {
      if (reading.code === 'USAGE_ALLOWANCE_EXCEEDED') throw contactError('CONTACT_VOICE_CREDITS');
      throw contactError('CONTACT_VOICE_UNAVAILABLE');
    }
    const transcript = reading.text.trim().slice(0, maxTranscriptLength);
    if (!transcript) return { transcript, fields: {} };
    const result = await this.ai.run(storeId, {
      tier: 'fast',
      purpose: 'voice_add',
      prompt: readVoiceContact,
      input: JSON.stringify({ transcript }),
      output: voiceContactEvidenceSchema,
    });
    return {
      transcript,
      fields: result.kind === 'output' ? groundedVoiceFields(transcript, result.output) : {},
    };
  }

  private async requireAllowance(storeId: string, usageReference: string) {
    if (await this.usage.isConsumed(storeId, 'ai_conversation', usageReference)) return;
    if (!(await this.usage.hasAllowance(storeId, 'ai_conversation', 1)))
      throw contactError('CONTACT_VOICE_CREDITS');
  }
}
