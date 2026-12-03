import { describe, expect, it } from 'vitest';

import { groundedVoiceFields, voiceContactEvidenceSchema } from './voice-contact-evidence';

const empty = {
  name: null,
  phone: null,
  whatsappPhone: null,
  email: null,
  address: null,
  district: null,
  notes: null,
  tags: [],
};

describe('voice contact review evidence', () => {
  it.each([
    ['Bangla', 'রিনা', 'শূন্য এক সাত এক দুই তিন চার পাঁচ ছয় সাত আট', 'মিরপুর'],
    ['Banglish', 'Rina', 'zero one seven one two three four five six seven eight', 'Mirpur'],
    ['mixed', 'রিনা Akter', 'zero ১ seven এক two তিন four পাঁচ six সাত eight', 'মিরপুর Road 5'],
  ])('grounds the %s name, mobile and address', (_language, name, evidence, address) => {
    const transcript = `Name ${name}. Mobile ${evidence}. Address ${address}.`;
    const draft = voiceContactEvidenceSchema.parse({
      ...empty,
      name: { value: name, evidence: name },
      phone: { value: '01712345678', evidence },
      address: { value: address, evidence: address },
    });
    expect(groundedVoiceFields(transcript, draft)).toEqual({
      name: { value: name, confidence: 'clear' },
      phone: { value: '01712345678', confidence: 'check' },
      address: { value: address, confidence: 'clear' },
    });
  });

  it('rejects an invented field or a phone with a different digit', () => {
    const transcript = 'নাম মিম, ফোন ০১৭১২৩৪৫৬৭৮, tag VIP আর ঈদ';
    const draft = voiceContactEvidenceSchema.parse({
      ...empty,
      name: { value: 'Mim', evidence: 'মিম' },
      phone: { value: '01712345679', evidence: '০১৭১২৩৪৫৬৭৮' },
      whatsappPhone: { value: '01812345678', evidence: '০১৮১২৩৪৫৬৭৮' },
      district: { value: 'Dhaka', evidence: 'Dhaka' },
      tags: [
        { value: 'VIP', evidence: 'VIP' },
        { value: 'ঈদ', evidence: 'ঈদ' },
        { value: 'VIP', evidence: 'VIP' },
        { value: 'sale', evidence: 'sale' },
      ],
    });
    expect(groundedVoiceFields(transcript, draft)).toEqual({
      tags: { value: 'VIP, ঈদ', confidence: 'clear' },
    });
  });
});
