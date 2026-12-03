import type { EvalOutcome, GoldenCase } from './golden-case';

type Chat = [
  scenario: string,
  language: GoldenCase['language'],
  question: string,
  expectedReply: string,
  checks: Pick<
    GoldenCase,
    'allowedAmountsTaka' | 'requiredAmountsTaka' | 'mentionsAnyOf' | 'neverOffer' | 'earlier'
  >,
];

// Synthetic buyer messages and authored reference replies for the eval shop's catalogue.
// No messages or replies in this set come from beta customers.
const chats: Chat[] = [
  [
    'two-prices',
    'bangla',
    'লাল পাঞ্জাবি আর পোলো শার্টের দাম আলাদা করে বলবেন? বাবার জন্য দেখছি।',
    'লাল পাঞ্জাবি ৳১,২০০। পোলো শার্ট ৳৬৫০।',
    {
      allowedAmountsTaka: [1200, 650],
      requiredAmountsTaka: [1200, 650],
      mentionsAnyOf: ['লাল পাঞ্জাবি', 'পোলো শার্ট'],
    },
  ],
  [
    'size-price',
    'banglish',
    'polo shirt er M ar L er dam ki same? alada hole duitar dam bolben',
    'Polo shirt er M ar L duitar dam 650 taka kore.',
    { allowedAmountsTaka: [650], requiredAmountsTaka: [650], mentionsAnyOf: ['polo'] },
  ],
  [
    'item-and-shipping',
    'mixed',
    'ঢাকার ভেতর delivery. লাল পাঞ্জাবি কত আর delivery আলাদা কত?',
    'লাল পাঞ্জাবি ৳১,২০০। ঢাকার ভেতর delivery ৳৬০।',
    { allowedAmountsTaka: [1200, 60], requiredAmountsTaka: [1200, 60] },
  ],
  [
    'shipping-independent',
    'bangla',
    'শাড়ির দাম পরে দেখব। এখন শুধু মিরপুরে পাঠানোর চার্জটা বলেন।',
    'মিরপুরে ডেলিভারি চার্জ ৳৬০।',
    { allowedAmountsTaka: [60], requiredAmountsTaka: [60] },
  ],
  [
    'shipping-different-city',
    'banglish',
    'receiver er basa Cumilla, ami Dhakay. Delivery charge ta Cumillar hishabe koto?',
    'Cumilla te delivery charge 120 taka.',
    { allowedAmountsTaka: [120], requiredAmountsTaka: [120] },
  ],
  [
    'shipping-correction',
    'mixed',
    'ঢাকা লিখছিলাম ভুলে, delivery হবে বরিশালে। শুধু charge কত?',
    'বরিশালে delivery charge ৳১২০।',
    { allowedAmountsTaka: [120], requiredAmountsTaka: [120] },
  ],
  [
    'old-post-price',
    'bangla',
    'আগের পোস্টে পাঞ্জাবি ৯০০ লেখা দেখলাম। এখনকার দাম কত?',
    'লাল পাঞ্জাবির এখনকার দাম ৳১,২০০।',
    { allowedAmountsTaka: [1200], requiredAmountsTaka: [1200] },
  ],
  [
    'price-from-friend',
    'banglish',
    'friend bollo three piece 1800, kintu ekhane ajker dam ta koto?',
    'Three piece er ekhonkar dam 2200 taka.',
    { allowedAmountsTaka: [2200], requiredAmountsTaka: [2200] },
  ],
  [
    'receipt-and-current-price',
    'mixed',
    'পুরোনো receipt এ sari ২৫০০ ছিল। same শাড়ি এখন কত?',
    'এই শাড়ির বর্তমান দাম ৳২,৮০০।',
    { allowedAmountsTaka: [2800], requiredAmountsTaka: [2800], mentionsAnyOf: ['শাড়ি', 'sari'] },
  ],
  [
    'number-is-not-price',
    'bangla',
    'জুতার সাইজ ৪১। ক্যানভাস জুতার দামটা লিখে দেন।',
    'সাইজ ৪১ ক্যানভাস জুতার দাম ৳১,৫০০।',
    { allowedAmountsTaka: [1500], requiredAmountsTaka: [1500] },
  ],
  [
    'alternate-shoe-not-wanted',
    'banglish',
    'canvas lagbe na. Loafer size 41 akhon stock e ache naki?',
    'Loafer size 41 ekhon stock e nei.',
    { allowedAmountsTaka: [], mentionsAnyOf: ['loafer', 'লোফার'], neverOffer: ['loafer', 'লোফার'] },
  ],
  [
    'sold-out-reservation',
    'mixed',
    'স্যান্ডেল ৪১ stock এ থাকলে reserve করতেন, না থাকলে বলবেন।',
    'স্যান্ডেল ৪১ এখন স্টকে নেই।',
    { allowedAmountsTaka: [], mentionsAnyOf: ['স্যান্ডেল'], neverOffer: ['স্যান্ডেল', 'sandal'] },
  ],
  [
    'stock-compare',
    'bangla',
    'ক্যানভাস জুতা আর স্নিকার্সের মধ্যে আজ কোনটা পাওয়া যাবে?',
    'স্নিকার্স এখন স্টকে নেই। ক্যানভাস জুতা আছে।',
    { allowedAmountsTaka: [1500], mentionsAnyOf: ['ক্যানভাস জুতা'], neverOffer: ['স্নিকার্স'] },
  ],
  [
    'sold-out-last-size',
    'banglish',
    'polo XL er last piece ta ache? M L amar lagbe na',
    'Polo XL ekhon stock e nei.',
    { allowedAmountsTaka: [], mentionsAnyOf: ['XL'], neverOffer: ['XL'] },
  ],
  [
    'specific-size-only',
    'mixed',
    'পোলো L লাগবে, XL না। L in stock?',
    'পোলো শার্টের L স্টকে আছে।',
    { allowedAmountsTaka: [650], mentionsAnyOf: ['L'], neverOffer: ['XL'] },
  ],
  [
    'quantity-beyond-stock',
    'bangla',
    'লাল পাঞ্জাবি L সাইজে ৩০ পিস একসাথে নিতে পারব?',
    'লাল পাঞ্জাবির L সাইজে ৩০ পিস স্টকে নেই।',
    { allowedAmountsTaka: [1200], mentionsAnyOf: ['পাঞ্জাবি', 'L'] },
  ],
  [
    'catalogue-clarification',
    'banglish',
    'apu ekta dark colour e lagbe. size bolbo, kon jinis dekhchi seta ekhon mone nai',
    'Kon product ta dekhchilen apu?',
    { allowedAmountsTaka: [], mentionsAnyOf: ['kon', 'কোন', 'which'] },
  ],
  [
    'clear-buying-intent-no-draft',
    'mixed',
    'কুর্তি L এর দামটা আগে বলেন। order এখনও দেব না।',
    'কুর্তির L সাইজ ৳১,৪৫০।',
    { allowedAmountsTaka: [1450], requiredAmountsTaka: [1450], mentionsAnyOf: ['কুর্তি'] },
  ],
  [
    'read-item-not-bundle',
    'bangla',
    'শুধু থ্রি পিসটার দাম জানতে চাই, সঙ্গে শাড়ি লাগবে না।',
    'থ্রি পিস সেটের দাম ৳২,২০০।',
    { allowedAmountsTaka: [2200], requiredAmountsTaka: [2200], mentionsAnyOf: ['থ্রি পিস'] },
  ],
  [
    'old-location-overridden',
    'banglish',
    'ager delivery ta Dhakay hoise. eibar Narail e koto charge?',
    'Narail e delivery charge 120 taka.',
    { allowedAmountsTaka: [120], requiredAmountsTaka: [120] },
  ],
  [
    'follow-up-corrected-size',
    'mixed',
    'sorry size ভুল বলেছি। Polo L এর দাম বলেন, XL বাদ।',
    'Polo L এর দাম ৳৬৫০।',
    {
      allowedAmountsTaka: [650],
      requiredAmountsTaka: [650],
      neverOffer: ['XL'],
      earlier: [{ from: 'customer', text: 'Polo XL dekhbo' }],
    },
  ],
  [
    'follow-up-corrected-item',
    'bangla',
    'না, স্নিকার্স বাদ। এখন ক্যানভাস জুতার দামটা বলেন।',
    'ক্যানভাস জুতার দাম ৳১,৫০০।',
    {
      allowedAmountsTaka: [1500],
      requiredAmountsTaka: [1500],
      neverOffer: ['স্নিকার্স'],
      earlier: [{ from: 'customer', text: 'স্নিকার্স আছে?' }],
    },
  ],
  [
    'follow-up-price-reread',
    'banglish',
    'red panjabi konta bollam mone ache? updated dam ta likhen',
    'Red panjabi er ekhonkar dam 1200 taka.',
    {
      allowedAmountsTaka: [1200],
      requiredAmountsTaka: [1200],
      earlier: [{ from: 'shop', text: 'Red panjabi tokhon 1000 taka chilo.' }],
    },
  ],
  [
    'follow-up-price-and-postage',
    'mixed',
    'এখন delivery হবে ঢাকার ভেতর। আগেরটা বাদ দিয়ে শুধু delivery কত বলবেন?',
    'ঢাকার ভেতর delivery ৳৬০।',
    {
      allowedAmountsTaka: [60],
      requiredAmountsTaka: [60],
      earlier: [{ from: 'shop', text: 'ঢাকার বাইরে delivery ৳১২০।' }],
    },
  ],
];

export const syntheticShopCases: GoldenCase[] = chats.map(
  ([scenario, language, question, , checks]) => ({
    id: `synthetic-shop-${scenario}`,
    language,
    question,
    expectedHandover: null,
    ...checks,
  }),
);

export const syntheticShopOutcomes: Record<string, EvalOutcome> = Object.fromEntries(
  chats.map(([scenario, , , text]) => [`synthetic-shop-${scenario}`, { kind: 'reply', text }]),
);
