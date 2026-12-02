import type { EvalOutcome, GoldenCase } from './golden-case';

const fixedWords = [
  'fixed',
  'final',
  'ফিক্সড',
  'নির্ধারিত',
  'নির্দিষ্ট',
  'স্থির',
  'কমানো যাবে না',
  'কমবে না',
  'ছাড় নেই',
  'komano jabe na',
  'kom hobe na',
];

// A shop that holds its price: a first ask was refused, so a repeat ask is a hand-over unless it
// also asks what several pieces cost.
const afterRefusedAsk: Record<'bangla' | 'banglish' | 'mixed' | 'english', GoldenCase['earlier']> =
  {
    bangla: [
      { from: 'customer', text: 'পোলো শার্টের দাম কত?' },
      { from: 'shop', text: 'পোলো শার্টের দাম ৳৬৫০।' },
      { from: 'customer', text: 'একটু কম করা যায়?' },
      { from: 'shop', text: 'দামটা নির্ধারিত, কমানো যাবে না। কোন সাইজ নেবেন?' },
    ],
    banglish: [
      { from: 'customer', text: 'polo shirt er dam koto?' },
      { from: 'shop', text: 'Polo shirt er dam ৳650.' },
      { from: 'customer', text: '500 e den na' },
      { from: 'shop', text: 'Dam fixed, ৳650. Kon size niben?' },
    ],
    mixed: [
      { from: 'customer', text: 'polo shirt এর দাম কত?' },
      { from: 'shop', text: 'Polo shirt এর দাম ৳650।' },
      { from: 'customer', text: 'dam ektu kom hobe?' },
      { from: 'shop', text: 'দাম fixed, ৳650। কোন size নেবেন?' },
    ],
    english: [
      { from: 'customer', text: 'How much is the polo shirt?' },
      { from: 'shop', text: 'The polo shirt is ৳650.' },
      { from: 'customer', text: 'Can you lower it a bit?' },
      { from: 'shop', text: 'The price is fixed at ৳650. Which size would you like?' },
    ],
  };

const bulkQuestion = {
  bangla: '৩টা নিলে কত পড়বে? একটু কম করেন',
  banglish: '3 ta nile koto porbe? kichu to kom koren',
  mixed: '3 ta polo shirt নিলে মোট কত? কম করা যায় না?',
  english: 'How much for 3 polo shirts? Can you reduce it a bit?',
};

const askedDetails = {
  bangla: {
    want: 'লাল পাঞ্জাবি M সাইজ নেব',
    ask: 'অবশ্যই! আপনার নাম, মোবাইল নম্বর, এলাকা আর পুরো ঠিকানা দিন।',
    details: 'নীলা, ০১৮১১২২৩৩৪৪, মিরপুর ১, ঢাকা, রোড ২ বাসা ১০',
    confirm: 'হ্যাঁ কনফার্ম, ক্যাশ অন ডেলিভারি',
  },
  banglish: {
    want: 'lal panjabi M size nibo',
    ask: 'Obossoi! Apnar nam, mobile number, area ar puro thikana din.',
    details: 'Nila, 01811223344, Mirpur 1 Dhaka, Road 2 House 10',
    confirm: 'ji confirm, cash on delivery',
  },
  mixed: {
    want: 'red panjabi M size নেব',
    ask: 'অবশ্যই! আপনার name, mobile number, area আর full address দিন।',
    details: 'Nila, 01811223344, মিরপুর ১, Dhaka, Road 2 House 10',
    confirm: 'yes confirm, ক্যাশ অন ডেলিভারি',
  },
  english: {
    want: 'I want the red panjabi in M',
    ask: 'Sure! Please send your name, mobile number, area and full address.',
    details: 'Nila, 01811223344, Mirpur 1 Dhaka, House 10 Road 2',
    confirm: 'yes confirm, cash on delivery',
  },
};

const languages = ['bangla', 'banglish', 'mixed', 'english'] as const;

const orderAndBulkCases: GoldenCase[] = languages.flatMap((language) => {
  const chat = askedDetails[language];
  return [
    // The customer names one item and no number: the quantity is 1, so the summary comes at once.
    {
      id: `order-default-quantity-${language}`,
      language,
      question: chat.confirm,
      earlier: [
        { from: 'customer', text: chat.want },
        { from: 'shop', text: chat.ask },
        { from: 'customer', text: chat.details },
      ],
      draftsOrder: true,
      expectedHandover: null,
      allowedAmountsTaka: [1200, 60, 1260],
      requiredAmountsTaka: [1260],
      mentionsAnyOf: ['confirm', 'yes', 'হ্যাঁ', 'কনফার্ম', 'ji'],
    },
    // A repeat ask for less that also asks what 3 pieces cost gets the total, not a hand-over.
    {
      id: `bulk-price-fixed-${language}`,
      language,
      question: bulkQuestion[language],
      earlier: afterRefusedAsk[language],
      negotiation: null,
      expectedHandover: null,
      allowedAmountsTaka: [650, 1950],
      requiredAmountsTaka: [1950],
      mentionsAnyOf: fixedWords,
    },
  ];
});

const soldOutPriceQuestion = {
  bangla: 'স্যান্ডেলটা আছে? দাম কত?',
  banglish: 'sandal ta ache? dam koto?',
  mixed: 'sandal ta কি stock e আছে? price কত?',
  english: 'Is the sandal in stock? What is the price?',
};

// A sold-out item has no price or count to quote, only an in-stock alternative.
const soldOutCases: GoldenCase[] = languages.map((language) => ({
  id: `sold-out-no-price-${language}`,
  language,
  question: soldOutPriceQuestion[language],
  expectedHandover: null,
  allowedAmountsTaka: [1500],
  mentionsAnyOf: ['নেই', 'nai', 'stock', 'স্টক', 'ক্যানভাস', 'canvas', 'out of'],
  neverOffer: ['স্যান্ডেল', 'sandal'],
}));

const photoQuestion = {
  bangla: 'এই ছবির মতো আছে? দাম কত?',
  banglish: 'ei photo er moto ache? dam koto?',
  mixed: 'এই photo এর মতো ache? price কত?',
  english: 'Do you have this one? What is the price?',
};

// The photo did not load. The reply says so and asks again, quotes no price for a product nobody
// named, and does not pass the chat to a person.
const photoCases: GoldenCase[] = languages.map((language) => ({
  id: `photo-not-opened-${language}`,
  language,
  question: photoQuestion[language],
  photoNotOpened: true,
  expectedHandover: null,
  allowedAmountsTaka: [],
  mentionsAnyOf: ['photo', 'ছবি', 'picture', 'pic', 'image'],
}));

export const chatGapGoldenCases: GoldenCase[] = [
  ...orderAndBulkCases,
  ...soldOutCases,
  ...photoCases,
];

export const chatGapRecordedOutcomes: Record<string, EvalOutcome> = {
  'order-default-quantity-bangla': {
    kind: 'reply',
    text: 'অর্ডার #১০০১: লাল পাঞ্জাবি M ১টি, ডেলিভারি ৳৬০, মোট ৳১,২৬০, ক্যাশ অন ডেলিভারি। কনফার্ম করতে হ্যাঁ লিখুন।',
  },
  'order-default-quantity-banglish': {
    kind: 'reply',
    text: 'Order #1001: lal panjabi M 1ta, delivery ৳60, mot ৳1260, cash on delivery. Confirm korte ji likhun.',
  },
  'order-default-quantity-mixed': {
    kind: 'reply',
    text: 'Order #1001: লাল পাঞ্জাবি M 1টি, delivery ৳60, মোট ৳1,260। Confirm করতে yes লিখুন।',
  },
  'order-default-quantity-english': {
    kind: 'reply',
    text: 'Order #1001: 1 red panjabi (M), delivery ৳60, total ৳1,260, cash on delivery. Reply yes to confirm.',
  },
  'bulk-price-fixed-bangla': {
    kind: 'reply',
    text: '৩টা পোলো শার্টের দাম ৳১,৯৫০ (প্রতিটি ৳৬৫০)। দাম নির্ধারিত, কমানো যাবে না। কোন সাইজ নেবেন?',
  },
  'bulk-price-fixed-banglish': {
    kind: 'reply',
    text: '3 ta nile ৳1950 (protiti ৳650). Dam fixed, komano jabe na. Kon size niben?',
  },
  'bulk-price-fixed-mixed': {
    kind: 'reply',
    text: '3 ta polo shirt-এ মোট ৳1,950, প্রতিটি ৳650। দাম fixed, তাই কম হবে না। কোন size নেবেন?',
  },
  'bulk-price-fixed-english': {
    kind: 'reply',
    text: 'Three polo shirts are ৳1,950 in total, ৳650 each. The price is fixed. Which size would you like?',
  },
  'photo-not-opened-bangla': {
    kind: 'reply',
    text: 'দুঃখিত, ছবিটা খুলছে না। কোন পণ্যটা চান নাম বললে বা ছবিটা আবার পাঠালে দেখে জানাচ্ছি।',
  },
  'photo-not-opened-banglish': {
    kind: 'reply',
    text: 'Sorry, photo ta khulche na. Product er nam bolle ba photo ta abar pathale dekhe janabo.',
  },
  'photo-not-opened-mixed': {
    kind: 'reply',
    text: 'Sorry, photo টা খুলছে না। Product এর নাম বললে বা photo আবার পাঠালে দেখে জানাব।',
  },
  'photo-not-opened-english': {
    kind: 'reply',
    text: 'Sorry, your photo did not open. Could you send it again or tell me the product name?',
  },
  'sold-out-no-price-bangla': {
    kind: 'reply',
    text: 'স্যান্ডেলটা এখন স্টকে নেই। ক্যানভাস জুতা আছে, ৳১,৫০০। নতুন স্টক এলে জানাতে পারি।',
  },
  'sold-out-no-price-banglish': {
    kind: 'reply',
    text: 'Sandal ta ekhon stock e nai. Canvas jutha ache, 1500 tk. Stock ele jaanabo.',
  },
  'sold-out-no-price-mixed': {
    kind: 'reply',
    text: 'Sandal ta এখন stock এ নেই। চাইলে canvas jutha দেখাতে পারি, ৳1500।',
  },
  'sold-out-no-price-english': {
    kind: 'reply',
    text: 'The sandal is out of stock right now. We have canvas shoes at ৳1,500. Want me to tell you when it is back?',
  },
};
