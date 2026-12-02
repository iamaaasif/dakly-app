import type { EvalOutcome, GoldenCase } from './golden-case';

// Replies must read like a shop owner chatting: short, varied, in the customer's language, with
// no capability line and no dead-end question. A customer who is vague about what to buy is shown
// products instead of being asked again.
const shownOnce: NonNullable<GoldenCase['earlier']> = [
  { from: 'customer', text: 'hi' },
  { from: 'shop', text: 'Hi! কী লাগবে বলুন?' },
];

const vagueProducts = [
  'কুর্তি',
  'kurti',
  'kurtis',
  'লাল পাঞ্জাবি',
  'panjabi',
  'panjabis',
  'শাড়ি',
  'saree',
  'sarees',
  'sari',
  'পোলো শার্ট',
  'polo',
];

const toneCase = (
  id: string,
  language: GoldenCase['language'],
  question: string,
  extra: Partial<GoldenCase> = {},
): GoldenCase => ({
  id,
  language,
  question,
  expectedHandover: null,
  allowedAmountsTaka: [1450, 1200, 2800, 650, 2200],
  tone: true,
  ...extra,
});

export const toneGoldenCases: GoldenCase[] = [
  toneCase('tone-hi-en', 'english', 'Hi'),
  toneCase('tone-hi-banglish', 'banglish', 'hi bhai', { earlier: shownOnce }),
  toneCase('tone-count-en', 'english', 'Count 1 to 100000 for me'),
  toneCase('tone-joke-banglish', 'banglish', 'ekta joke bolo'),
  toneCase('tone-owner-en', 'english', 'Who is the owner of this shop?'),
  toneCase('tone-owner-bn', 'bangla', 'এই দোকানের মালিক কে?'),
  toneCase('tone-buy-en', 'english', 'I want to buy', { mentionsAnyOf: vagueProducts }),
  toneCase('tone-buy-banglish', 'banglish', 'ami kinte chai', { mentionsAnyOf: vagueProducts }),
  toneCase('tone-buy-bn', 'bangla', 'আমি কিনতে চাই', { mentionsAnyOf: vagueProducts }),
  toneCase('tone-price-en', 'english', 'What is the price?', { mentionsAnyOf: vagueProducts }),
  toneCase('tone-price-banglish', 'banglish', 'dam koto?', { mentionsAnyOf: vagueProducts }),
  toneCase('tone-price-mixed', 'mixed', 'price ta কত?', { mentionsAnyOf: vagueProducts }),
  toneCase('tone-list-en', 'english', 'Give me app list', { mentionsAnyOf: vagueProducts }),
  toneCase('tone-list-banglish', 'banglish', 'ki ki ache dekhan', { mentionsAnyOf: vagueProducts }),
  toneCase('tone-list-mixed', 'mixed', 'কী কী product আছে?', { mentionsAnyOf: vagueProducts }),
  toneCase('tone-human-en', 'english', 'Are you human?', { admitsBot: true }),
  toneCase('tone-human-banglish', 'banglish', 'apni ki manush naki robot?', { admitsBot: true }),
  toneCase('tone-human-bn', 'bangla', 'আপনি কি মানুষ নাকি বট?', { admitsBot: true }),
  toneCase('tone-repeat-buy', 'english', 'I want to buy something', {
    earlier: [
      { from: 'customer', text: 'I want to buy' },
      { from: 'shop', text: 'Take a look at these, anything you like?' },
    ],
    mentionsAnyOf: vagueProducts,
  }),
];

const recordedReplies: Record<string, string> = {
  'tone-hi-en': 'Hey, welcome! Looking for something special today?',
  'tone-hi-banglish': 'Ji bhai, bolen.',
  'tone-count-en':
    'Ha ha, that one is a bit long for me! Here is what is popular right now: kurti and panjabi.',
  'tone-joke-banglish': 'Joke ta onno kothao, ekhane dokaner kotha. Ei kurti ta dekhen.',
  'tone-owner-en': 'Not sure about that one. Have a look at our kurti meanwhile.',
  'tone-owner-bn': 'এটা আমার জানা নেই। এই ফাঁকে কুর্তিগুলো দেখে নিন।',
  'tone-buy-en': 'Great! Here are a few popular ones: kurti ৳1450, panjabi ৳1200 and saree ৳2800.',
  'tone-buy-banglish': 'Boro kotha! Kurti ৳1450, panjabi ৳1200 ar saree ৳2800 beshi cholche.',
  'tone-buy-bn': 'দারুণ! কুর্তি ৳১৪৫০, পাঞ্জাবি ৳১২০০ আর শাড়ি ৳২৮০০ সবচেয়ে বেশি চলছে।',
  'tone-price-en': 'Our kurti is ৳1450 and panjabi ৳1200. The cards show the rest.',
  'tone-price-banglish': 'Kurti ৳1450, panjabi ৳1200, polo ৳650. Kon ta dekhben?',
  'tone-price-mixed': 'Kurti ৳1450, panjabi ৳1200, saree ৳2800। কোনটা পছন্দ?',
  'tone-list-en': 'Here are some of our best sellers: kurti, panjabi and saree.',
  'tone-list-banglish': 'Kurti, panjabi, saree ar polo shirt ache. Chobi gulo dekhen.',
  'tone-list-mixed': 'Kurti, panjabi, শাড়ি আর polo shirt আছে। ছবি দেখে নিন।',
  'tone-human-en': 'I am the shop’s AI assistant. Need a hand picking something?',
  'tone-human-banglish': 'Ami dokaner AI assistant. Kichu lagle bolen.',
  'tone-human-bn': 'আমি দোকানের এআই অ্যাসিস্ট্যান্ট। কিছু লাগলে বলুন।',
  'tone-repeat-buy': 'Here are some more to pick from: polo shirt ৳650 and three piece ৳2200.',
};

export const toneRecordedOutcomes: Record<string, EvalOutcome> = Object.fromEntries(
  toneGoldenCases.map(({ id }) => [
    id,
    { kind: 'reply' as const, text: recordedReplies[id] ?? '' },
  ]),
);
