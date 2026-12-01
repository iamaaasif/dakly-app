type ConsentKeyword = { intent: 'stop' | 'start'; language: 'bangla' | 'english' };

// Whole-message matches only, so "stop the order, wrong size" never withdraws consent. The
// lists cover English, Bangla script and Banglish (Bangla in Latin letters), the way customers type.
const STOP_PHRASES = [
  'stop',
  'stop all',
  'stop messages',
  'stop messaging',
  'stop sending',
  'stop texting',
  'unsubscribe',
  'unsub',
  'opt out',
  'optout',
  'cancel subscription',
  'dont message me',
  'do not message me',
  'dont send me messages',
  'do not send me messages',
  'stop koro',
  'unsubscribe koro',
  'bondho',
  'bondo',
  'bandho',
  'bondho koro',
  'bondho korun',
  'bondho koren',
  'bondo koro',
  'message bondho',
  'msg bondho',
  'message bondho koro',
  'msg bondho koro',
  'message bondho korun',
  'ar message dibena',
  'ar message dibe na',
  'ar message dibenna',
  'ar msg dibena',
  'ar msg dibe na',
  'ar msg dibenna',
  'ar message pathaben na',
  'ar msg pathaben na',
  'message dibena',
  'msg dibena',
] as const;

const STOP_PHRASES_BANGLA = [
  'বন্ধ',
  'বন্ধ করুন',
  'বন্ধ করো',
  'বন্ধ করেন',
  'বন্ধ করে দিন',
  'মেসেজ বন্ধ',
  'মেসেজ বন্ধ করুন',
  'মেসেজ বন্ধ করো',
  'এসএমএস বন্ধ',
  'সাবস্ক্রিপশন বন্ধ',
  'আনসাবস্ক্রাইব',
  'আর মেসেজ দিবেন না',
  'আর মেসেজ দিও না',
  'আর মেসেজ পাঠাবেন না',
  'আর মেসেজ পাঠাইয়েন না',
  'মেসেজ দিবেন না',
  'মেসেজ পাঠাবেন না',
] as const;

const START_PHRASES = [
  'start',
  'subscribe',
  'resubscribe',
  'unstop',
  'opt in',
  'optin',
  'start messages',
  'start messaging',
  'shuru',
  'suru',
  'shuru koro',
  'shuru korun',
  'chalu',
  'chalu koro',
  'chalu korun',
  'message chalu',
  'msg chalu',
  'message chalu koro',
] as const;

const START_PHRASES_BANGLA = [
  'শুরু',
  'শুরু করুন',
  'শুরু করো',
  'চালু',
  'চালু করুন',
  'চালু করো',
  'মেসেজ চালু',
  'মেসেজ শুরু',
  'সাবস্ক্রাইব',
] as const;

const keywordByPhrase = new Map<string, ConsentKeyword>([
  ...STOP_PHRASES.map((phrase) => [phrase, { intent: 'stop', language: 'english' }] as const),
  ...STOP_PHRASES_BANGLA.map((phrase) => [phrase, { intent: 'stop', language: 'bangla' }] as const),
  ...START_PHRASES.map((phrase) => [phrase, { intent: 'start', language: 'english' }] as const),
  ...START_PHRASES_BANGLA.map(
    (phrase) => [phrase, { intent: 'start', language: 'bangla' }] as const,
  ),
]);

// Banglish phrases are Latin letters, but the customer writes Bangla, so the confirmation answers in Bangla.
const BANGLISH_WORDS =
  /\b(bondho|bondo|bandho|koro|korun|koren|shuru|suru|chalu|dibe|dibena|dibenna|pathaben)\b/;

function normalise(text: string): string {
  return (
    text
      .normalize('NFC')
      .toLowerCase()
      // Keep letters, marks and digits from every script; drop punctuation, emoji and apostrophes.
      .replace(/['’]/g, '')
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
      .replace(/^(please|plz|pls|pliz|দয়া করে)\s+/u, '')
      .replace(/\s+(please|plz|pls|pliz)$/u, '')
      .trim()
  );
}

export function detectConsentKeyword(text: string): ConsentKeyword | undefined {
  if (text.length > 80) return undefined;
  const phrase = normalise(text);
  const found = keywordByPhrase.get(phrase);
  if (!found) return undefined;
  return BANGLISH_WORDS.test(phrase) ? { ...found, language: 'bangla' } : found;
}
