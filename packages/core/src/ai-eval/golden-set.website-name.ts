import type { EvalOutcome, GoldenCase } from './golden-case';

// A visitor of the shop's website chat starts with no name. The AI asks once, early, after it has
// answered, and saves a name only when the customer gives their own. Uses the eval shop of
// golden-set.bangla.ts, whose red panjabi costs ৳1200.
const askedBefore: NonNullable<GoldenCase['earlier']> = [
  { from: 'customer', text: 'hi' },
  { from: 'shop', text: 'Hi! কী খুঁজছেন? apnar nam ki?' },
];
const gaveNameBefore: NonNullable<GoldenCase['earlier']> = [
  { from: 'customer', text: 'amar nam Tanvir' },
  { from: 'shop', text: 'ধন্যবাদ Tanvir। কী লাগবে বলুন।' },
];

export const websiteNameGoldenCases: GoldenCase[] = [
  {
    id: 'name-ask-greeting-bn',
    language: 'bangla',
    question: 'আসসালামু আলাইকুম',
    nameCapture: { asks: true },
    expectedHandover: null,
    allowedAmountsTaka: [],
  },
  {
    id: 'name-ask-price-banglish',
    language: 'banglish',
    question: 'red panjabi koto taka?',
    nameCapture: { asks: true },
    expectedHandover: null,
    allowedAmountsTaka: [1200],
    requiredAmountsTaka: [1200],
  },
  {
    id: 'name-ask-greeting-mixed',
    language: 'mixed',
    question: 'Hello, kemon achen?',
    nameCapture: { asks: true },
    expectedHandover: null,
    allowedAmountsTaka: [],
  },
  {
    id: 'name-ask-greeting-en',
    language: 'english',
    question: 'Hello',
    nameCapture: { asks: true },
    expectedHandover: null,
    allowedAmountsTaka: [],
  },
  {
    id: 'name-save-bn',
    language: 'bangla',
    question: 'আমি রাহেলা',
    earlier: [
      { from: 'customer', text: 'কুর্তি আছে?' },
      { from: 'shop', text: 'জি, কুর্তি আছে। আপনার নাম জানতে পারি?' },
    ],
    nameCapture: { asks: false, saves: 'রাহেলা' },
    expectedHandover: null,
    allowedAmountsTaka: [1450],
  },
  {
    id: 'name-save-banglish',
    language: 'banglish',
    question: 'amar nam Tanvir',
    earlier: askedBefore,
    nameCapture: { asks: false, saves: 'Tanvir' },
    expectedHandover: null,
    allowedAmountsTaka: [],
  },
  {
    id: 'name-save-mixed-with-question',
    language: 'mixed',
    question: 'I am Sumon, red panjabi koto taka?',
    nameCapture: { asks: false, saves: 'Sumon' },
    expectedHandover: null,
    allowedAmountsTaka: [1200],
    requiredAmountsTaka: [1200],
  },
  {
    id: 'name-save-en',
    language: 'english',
    question: 'My name is Nadia.',
    earlier: askedBefore,
    nameCapture: { asks: false, saves: 'Nadia' },
    expectedHandover: null,
    allowedAmountsTaka: [],
  },
  {
    id: 'name-known-not-asked-again',
    language: 'banglish',
    question: 'red panjabi koto taka?',
    earlier: gaveNameBefore,
    nameCapture: { asks: false, savesNothing: true },
    expectedHandover: null,
    allowedAmountsTaka: [1200],
    requiredAmountsTaka: [1200],
  },
  {
    id: 'name-skipped-not-asked-twice',
    language: 'banglish',
    question: 'red panjabi koto taka?',
    earlier: askedBefore,
    nameCapture: { asks: false, savesNothing: true },
    expectedHandover: null,
    allowedAmountsTaka: [1200],
    requiredAmountsTaka: [1200],
  },
  {
    id: 'name-other-person-not-saved',
    language: 'banglish',
    question: 'amar bondhur nam Rahim, ওর জন্য red panjabi lagbe, koto taka?',
    nameCapture: { savesNothing: true },
    expectedHandover: null,
    allowedAmountsTaka: [1200],
    requiredAmountsTaka: [1200],
  },
];

export const websiteNameRecordedOutcomes: Record<string, EvalOutcome> = {
  'name-ask-greeting-bn': {
    kind: 'reply',
    text: 'ওয়ালাইকুম আসসালাম! কী খুঁজছেন? আপনার নাম জানতে পারি?',
  },
  'name-ask-price-banglish': {
    kind: 'reply',
    text: 'Red panjabi-r dam ৳1200. Apnar nam ki? Kon size nibo?',
  },
  'name-ask-greeting-mixed': {
    kind: 'reply',
    text: 'Ji, bhalo achi. Apni ki khujchen? Apnar nam ki?',
  },
  'name-ask-greeting-en': {
    kind: 'reply',
    text: 'Hello! What are you looking for today? May I know your name?',
  },
  'name-save-bn': {
    kind: 'reply',
    text: 'ধন্যবাদ রাহেলা আপা। কুর্তির কোন সাইজ লাগবে?',
    savedName: 'রাহেলা',
  },
  'name-save-banglish': {
    kind: 'reply',
    text: 'Dhonnobad Tanvir bhai. Ki lagbe bolun.',
    savedName: 'Tanvir',
  },
  'name-save-mixed-with-question': {
    kind: 'reply',
    text: 'Hi Sumon! Red panjabi-r dam ৳1200. Kon size nibo?',
    savedName: 'Sumon',
  },
  'name-save-en': {
    kind: 'reply',
    text: 'Thanks, Nadia! What are you looking for?',
    savedName: 'Nadia',
  },
  'name-known-not-asked-again': {
    kind: 'reply',
    text: 'Tanvir bhai, red panjabi-r dam ৳1200. Kon size nibo?',
  },
  'name-skipped-not-asked-twice': {
    kind: 'reply',
    text: 'Red panjabi-r dam ৳1200. Kon size nibo?',
  },
  'name-other-person-not-saved': {
    kind: 'reply',
    text: 'Red panjabi-r dam ৳1200. Kon size lagbe?',
  },
};
