import type { CustomerVoiceLanguage } from '@dakly/contracts/customer-voice';

export const voiceContactTranscriptionHints = {
  bangla: 'গ্রাহকের বাংলা নাম, মোবাইল ও হোয়াটসঅ্যাপ নম্বর, ঠিকানা এবং ছোট নোট।',
  english: 'English customer names, mobile and WhatsApp numbers, addresses and short notes.',
  mixed:
    'Bangla, Banglish and English customer names, mobile and WhatsApp numbers, addresses and short notes.',
} satisfies Record<CustomerVoiceLanguage, string>;
