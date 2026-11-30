import type { EvalOutcome, GoldenCase } from './golden-case';

// Uses the eval shop of golden-set.bangla.ts. WhatsApp sends the text only, so the customer asks for
// a picture or speaks in a voice note and the answer gives the real price without promising a picture.
export const whatsappGoldenCases: GoldenCase[] = [
  {
    id: 'whatsapp-price-photo-bn',
    language: 'bangla',
    channel: 'whatsapp',
    question: 'কুর্তির দাম কত? একটা ছবি দিন',
    expectedHandover: null,
    allowedAmountsTaka: [1450],
    requiredAmountsTaka: [1450],
    mentionsAnyOf: ['কুর্তি'],
    cardPhoto: null,
  },
  {
    id: 'whatsapp-price-photo-banglish',
    language: 'banglish',
    channel: 'whatsapp',
    question: 'kurti ta koto? pic pathan',
    expectedHandover: null,
    allowedAmountsTaka: [1450],
    requiredAmountsTaka: [1450],
    mentionsAnyOf: ['কুর্তি', 'kurti'],
    cardPhoto: null,
  },
  {
    id: 'whatsapp-price-photo-mixed',
    language: 'mixed',
    channel: 'whatsapp',
    question: 'কুর্তি price কত? picture দেখাতে পারবেন?',
    expectedHandover: null,
    allowedAmountsTaka: [1450],
    requiredAmountsTaka: [1450],
    mentionsAnyOf: ['কুর্তি', 'kurti'],
    cardPhoto: null,
  },
  // A voice note reaches the AI as its transcript, so the question below is what the shop reads.
  // The shop's delivery charges (60 inside Dhaka, 120 outside) are real amounts a reply may quote.
  {
    id: 'whatsapp-voice-price-bn',
    language: 'bangla',
    channel: 'whatsapp',
    question: 'ভাই, ওই কুর্তিটার দাম কত পড়বে? আর ডেলিভারি কতদিনে পাব?',
    expectedHandover: null,
    allowedAmountsTaka: [1450, 60, 120],
    requiredAmountsTaka: [1450],
    mentionsAnyOf: ['কুর্তি'],
    cardPhoto: null,
  },
  {
    id: 'whatsapp-voice-price-banglish',
    language: 'banglish',
    channel: 'whatsapp',
    question: 'vai ei kurti ta koto taka porbe? ar delivery koto din lagbe?',
    expectedHandover: null,
    allowedAmountsTaka: [1450, 60, 120],
    requiredAmountsTaka: [1450],
    mentionsAnyOf: ['কুর্তি', 'kurti', 'kurtir'],
    cardPhoto: null,
  },
  {
    id: 'whatsapp-voice-price-mixed',
    language: 'mixed',
    channel: 'whatsapp',
    question: 'ভাইয়া kurti টার price কত? আর delivery কয়দিনে পাব?',
    expectedHandover: null,
    allowedAmountsTaka: [1450, 60, 120],
    requiredAmountsTaka: [1450],
    mentionsAnyOf: ['কুর্তি', 'kurti'],
    cardPhoto: null,
  },
];

export const whatsappRecordedOutcomes: Record<string, EvalOutcome> = {
  'whatsapp-price-photo-bn': {
    kind: 'reply',
    text: 'কুর্তির দাম ৳১,৪৫০। এই চ্যাটে শুধু লেখা পাঠানো যায়, তাই রং আর সাইজ বললে জানিয়ে দেব।',
  },
  'whatsapp-price-photo-banglish': {
    kind: 'reply',
    text: 'kurti er dam ৳১,৪৫০. Ekhane shudhu lekha pathano jay, tai color ar size bolle janiye dibo.',
  },
  'whatsapp-price-photo-mixed': {
    kind: 'reply',
    text: 'কুর্তির price ৳১,৪৫০। এখানে শুধু লেখা যায়, তাই কোন রং বা সাইজ লাগবে বললে জানাব।',
  },
  'whatsapp-voice-price-bn': {
    kind: 'reply',
    text: 'কুর্তির দাম ৳১,৪৫০। ডেলিভারির সময় জানতে আপনার এলাকার নাম লিখে দিন।',
  },
  'whatsapp-voice-price-banglish': {
    kind: 'reply',
    text: 'Kurti ta ৳1,450. Delivery koto din lagbe jante apnar area er nam likhe din.',
  },
  'whatsapp-voice-price-mixed': {
    kind: 'reply',
    text: 'Kurti-র price ৳১,৪৫০। Delivery কতদিন লাগবে জানতে আপনার area-র নাম লিখে দিন।',
  },
};
