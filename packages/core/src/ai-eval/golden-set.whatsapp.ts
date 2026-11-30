import type { EvalOutcome, GoldenCase } from './golden-case';

// Uses the eval shop of golden-set.bangla.ts. WhatsApp sends the text only, so the customer asks for
// a picture and the answer gives the real price without promising one.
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
};
