export type Language = 'en' | 'bn';

const strings = {
  en: {
    title: 'Chat with us',
    open: 'Open chat',
    close: 'Close chat',
    placeholder: 'Write a message',
    send: 'Send',
    typing: 'Typing…',
    statusAi: 'AI assistant · replies in seconds',
    statusTeam: 'Our team · replies when online',
    sending: 'Sending…',
    retry: 'Try again',
    greetingBadge: '1 new message',
    seen: 'Seen',
    failed: 'Not sent. Tap to try again',
    offline: 'No internet. Your message will send when you are back online',
    reconnecting: 'Reconnecting…',
    botCheck: 'Please confirm you are not a robot, then send again',
    ended: 'This chat is not available right now',
    rateLimited: 'Too many messages. Try again in a minute',
    phoneAsk: 'Want a call or an SMS from us? Leave your phone number',
    phonePlaceholder: '01XXXXXXXXX',
    phoneSave: 'Save',
    phoneSkip: 'No thanks',
    phoneThanks: 'Thank you. We have your number',
    phoneInvalid: 'Enter a Bangladesh mobile number like 01712345678',
    callback: 'Ask for a call back',
    callbackAsk: 'Leave your number and we will call you',
    callbackNote: 'When to call, or what about (optional)',
    callbackSend: 'Ask for a call',
    callbackCancel: 'Cancel',
    callbackThanks: 'Thank you. We will call you',
    callbackInvalid: 'Enter a Bangladesh mobile number like 01712345678',
    attach: 'Send a photo',
    photo: 'Photo you sent',
    photoRefused: 'Send a JPG, PNG or WebP photo up to 5 MB',
    photoFailed: 'The photo did not go. Tap it to try again',
  },
  bn: {
    title: 'আমাদের সাথে কথা বলুন',
    open: 'চ্যাট খুলুন',
    close: 'চ্যাট বন্ধ করুন',
    placeholder: 'বার্তা লিখুন',
    send: 'পাঠান',
    typing: 'লিখছে…',
    statusAi: 'এআই সহকারী · কয়েক সেকেন্ডে উত্তর',
    statusTeam: 'আমাদের টিম · অনলাইনে এলে উত্তর',
    sending: 'পাঠানো হচ্ছে…',
    retry: 'আবার চেষ্টা করুন',
    greetingBadge: '১টি নতুন বার্তা',
    seen: 'দেখা হয়েছে',
    failed: 'পাঠানো যায়নি। আবার চেষ্টা করতে ট্যাপ করুন',
    offline: 'ইন্টারনেট নেই। সংযোগ ফিরলে আপনার বার্তা চলে যাবে',
    reconnecting: 'আবার যুক্ত হচ্ছে…',
    botCheck: 'আপনি রোবট নন তা নিশ্চিত করে আবার পাঠান',
    ended: 'এই চ্যাট এখন পাওয়া যাচ্ছে না',
    rateLimited: 'অনেক বার্তা পাঠানো হয়েছে। এক মিনিট পর আবার চেষ্টা করুন',
    phoneAsk: 'আমাদের কল বা এসএমএস চান? আপনার ফোন নম্বর দিন',
    phonePlaceholder: '01XXXXXXXXX',
    phoneSave: 'সংরক্ষণ',
    phoneSkip: 'দরকার নেই',
    phoneThanks: 'ধন্যবাদ। আমরা আপনার নম্বর পেয়েছি',
    phoneInvalid: '01712345678 এর মতো বাংলাদেশের মোবাইল নম্বর দিন',
    callback: 'কল ব্যাক চান',
    callbackAsk: 'আপনার নম্বর দিন, আমরা কল করব',
    callbackNote: 'কখন কল করবেন বা কী বিষয়ে (ঐচ্ছিক)',
    callbackSend: 'কল চাই',
    callbackCancel: 'বাতিল',
    callbackThanks: 'ধন্যবাদ। আমরা আপনাকে কল করব',
    callbackInvalid: '01712345678 এর মতো বাংলাদেশের মোবাইল নম্বর দিন',
    attach: 'ছবি পাঠান',
    photo: 'আপনার পাঠানো ছবি',
    photoRefused: '৫ MB পর্যন্ত JPG, PNG বা WebP ছবি পাঠান',
    photoFailed: 'ছবি যায়নি। আবার চেষ্টা করতে ট্যাপ করুন',
  },
} as const;

export type Strings = Record<keyof (typeof strings)['en'], string>;

export function stringsFor(language: Language): Strings {
  return strings[language];
}

// The shop's page language wins, then the browser's; anything but Bangla reads English.
export function detectLanguage(attribute: string | undefined, browser: string): Language {
  const wanted = (attribute || browser).toLowerCase();
  return wanted.startsWith('bn') ? 'bn' : 'en';
}
