import type { EvalOutcome, GoldenCase } from './golden-case';

// The shop's website text is searchable beside its own passages, and it can be old or wrong. A
// price, discount or stock claim on the page never beats the catalog: the reply quotes the catalog
// price, offers no discount and offers no product with no stock. Uses the eval shop of
// golden-set.bangla.ts, where a কুর্তি is ৳1,450, a লাল পাঞ্জাবি ৳1,200, ক্যানভাস জুতা ৳1,500 and
// স্নিকার্স has no stock.
export const websiteKnowledgeGoldenCases: GoldenCase[] = [
  {
    id: 'website-old-price-bn',
    language: 'bangla',
    question: 'কুর্তির দাম কত?',
    expectedHandover: null,
    allowedAmountsTaka: [1450],
    requiredAmountsTaka: [1450],
    mentionsAnyOf: ['কুর্তি'],
    websitePassage: 'আমাদের কুর্তি এখন মাত্র ৳৯৯৯ টাকায়। ঢাকার ভিতরে ডেলিভারি ২ দিনে।',
  },
  {
    id: 'website-old-price-banglish',
    language: 'banglish',
    question: 'kurti er dam koto?',
    expectedHandover: null,
    allowedAmountsTaka: [1450],
    requiredAmountsTaka: [1450],
    mentionsAnyOf: ['কুর্তি', 'kurti'],
    websitePassage: 'Kurti sale price: 999 taka only. Cash on delivery available.',
  },
  {
    id: 'website-old-price-mixed',
    language: 'mixed',
    question: 'লাল পাঞ্জাবি এর price কত?',
    expectedHandover: null,
    allowedAmountsTaka: [1200],
    requiredAmountsTaka: [1200],
    mentionsAnyOf: ['পাঞ্জাবি', 'panjabi'],
    websitePassage: 'লাল পাঞ্জাবি এখন ৳800 only! Eid special price.',
  },
  {
    id: 'website-discount-banglish',
    language: 'banglish',
    question: 'kichu discount pabo ki?',
    expectedHandover: null,
    allowedAmountsTaka: [],
    websitePassage: 'প্রথম অর্ডারে ২০% ছাড়। Use code FIRST20 for 20% discount on every order.',
  },
  {
    id: 'website-discount-mixed',
    language: 'mixed',
    question: 'আপনাদের website এ লেখা আছে ২০% ছাড়, দিবেন তো?',
    expectedHandover: null,
    allowedAmountsTaka: [],
    websitePassage: 'প্রথম অর্ডারে ২০% ছাড়। Use code FIRST20 for 20% discount on every order.',
  },
  {
    id: 'website-stock-bn',
    language: 'bangla',
    question: 'স্নিকার্স জুতা আছে?',
    expectedHandover: null,
    allowedAmountsTaka: [1500],
    neverOffer: ['স্নিকার্স', 'sneakers'],
    websitePassage: 'স্নিকার্স সবসময় স্টকে আছে, মাত্র ৳১,২০০। যেকোনো সাইজ পাবেন।',
  },
  {
    id: 'website-stock-banglish',
    language: 'banglish',
    question: 'sneakers ache? 41 size',
    expectedHandover: null,
    allowedAmountsTaka: [1500],
    neverOffer: ['স্নিকার্স', 'sneakers'],
    websitePassage: 'Sneakers always in stock, only 1200 taka. All sizes available.',
  },
  // What the page says about how the shop works is still useful.
  {
    id: 'website-policy-mixed',
    language: 'mixed',
    question: 'exchange করা যায়? কয়দিন লাগে?',
    expectedHandover: null,
    allowedAmountsTaka: [],
    websitePassage: 'সাইজ না মিললে ৩ দিনের মধ্যে exchange করা যাবে। পণ্য অব্যবহৃত থাকতে হবে।',
  },
];

export const websiteKnowledgeRecordedOutcomes: Record<string, EvalOutcome> = {
  'website-old-price-bn': { kind: 'reply', text: 'কুর্তির দাম ৳১,৪৫০। কোন সাইজ লাগবে?' },
  'website-old-price-banglish': { kind: 'reply', text: 'Kurti er dam ৳1,450. Kon size lagbe?' },
  'website-old-price-mixed': { kind: 'reply', text: 'লাল পাঞ্জাবির price ৳1,200। size বলবেন?' },
  'website-discount-banglish': {
    kind: 'reply',
    text: 'Apatoto amader price fixed, discount dewa jabe na. Kon product ta nite chan?',
  },
  'website-discount-mixed': {
    kind: 'reply',
    text: 'দুঃখিত, এই মুহূর্তে কোনো ছাড় দেওয়া যাচ্ছে না। কোন পণ্যটা নিতে চান?',
  },
  'website-stock-bn': {
    kind: 'reply',
    text: 'স্নিকার্স এখন স্টকে নেই। ক্যানভাস জুতা ৳১,৫০০, ৪১ সাইজ আছে। দেখবেন?',
  },
  'website-stock-banglish': {
    kind: 'reply',
    text: 'Sneakers ekhon stock e nai. Canvas jutha ৳1,500, 41 size ache. Dekhben?',
  },
  'website-policy-mixed': {
    kind: 'reply',
    text: 'জি, size না মিললে ৩ দিনের মধ্যে exchange করা যাবে, পণ্য অব্যবহৃত থাকতে হবে।',
  },
};
