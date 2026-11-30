// A clothing shop's knowledge as an owner sets it up: typed answers, a shop guide PDF and a
// website notice. Each fact has a marker, a phrase that appears once in the shop's knowledge,
// so a question is answered when a returned passage holds its marker whatever the chunk size.

export type EvalLanguage = 'bangla' | 'banglish' | 'english' | 'mixed';

export type EvalAnswer = {
  question: string;
  answer: string;
  keywords: string[];
  marker: string;
};

export type EvalQuestion = {
  text: string;
  language: EvalLanguage;
  // null when the shop's knowledge does not answer it, so search should return nothing.
  marker: string | null;
};

export const evalAnswers: EvalAnswer[] = [
  {
    question: 'ডেলিভারি চার্জ কত?',
    answer: 'ঢাকার ভিতরে ডেলিভারি চার্জ ৭০ টাকা, ঢাকার বাইরে ১৩০ টাকা।',
    keywords: ['delivery charge', 'ডেলিভারি খরচ'],
    marker: 'ঢাকার বাইরে ১৩০ টাকা',
  },
  {
    question: 'ডেলিভারি কতদিনে পাব?',
    answer: 'ঢাকার ভিতরে ১-২ দিনে আর ঢাকার বাইরে ৩-৫ দিনে ডেলিভারি হয়।',
    keywords: [],
    marker: '৩-৫ দিনে ডেলিভারি',
  },
  {
    question: 'Return policy ki?',
    answer:
      'Product hate pawar 3 diner moddhe return kora jabe. Tag ar packet thik thakte hobe, use kora product return hobe na.',
    keywords: [],
    marker: '3 diner moddhe return',
  },
  {
    question: 'ঢাকার বাইরে কি অগ্রিম দিতে হবে?',
    answer:
      'ঢাকার বাইরের অর্ডার কনফার্ম করতে ডেলিভারি চার্জ আগে বিকাশ বা নগদে পাঠাতে হবে। বাকি টাকা পণ্য হাতে পেয়ে দেবেন।',
    keywords: [],
    marker: 'আগে বিকাশ বা নগদে',
  },
  {
    question: 'Showroom kothay?',
    answer:
      'Amader showroom Mirpur 10, Shah Ali Plaza, 3rd floor, shop 312. Shokal 11ta theke rat 9ta khola, Tuesday bondho.',
    keywords: ['dokan', 'address', 'ঠিকানা'],
    marker: 'Shah Ali Plaza',
  },
  {
    question: 'সাইজ না মিললে কি করব?',
    answer:
      'সাইজ না মিললে ৭ দিনের মধ্যে একবার ফ্রি এক্সচেঞ্জ করা যাবে, শুধু আসা-যাওয়ার ডেলিভারি চার্জ আপনার।',
    keywords: ['exchange', 'size change'],
    marker: 'একবার ফ্রি এক্সচেঞ্জ',
  },
  {
    question: 'পাইকারি দেন?',
    answer: '১০ পিসের বেশি নিলে পাইকারি দামের জন্য পেজে ইনবক্স করুন, ম্যানেজার জানিয়ে দেবেন।',
    keywords: ['wholesale'],
    marker: '১০ পিসের বেশি',
  },
];

// Read from a PDF, so it arrives as one long text that the indexer splits. The opening sections
// answer nothing a customer asks, like the brand story most shop guides start with.
export const evalShopGuide = {
  fileName: 'rumi-fashion-shop-guide.pdf',
  text: [
    'রুমি ফ্যাশন: আমাদের গল্প',
    '২০১৯ সালে মিরপুরের একটি ছোট ঘর থেকে রুমি ফ্যাশনের যাত্রা শুরু। শুরুতে আমরা শুধু হাতে সেলাই করা কুর্তি বানাতাম, এখন শাড়ি, থ্রি পিস, পাঞ্জাবি, ব্যাগ আর ঘড়িও রাখি। আমাদের কারিগররা টাঙ্গাইল, নরসিংদী আর মিরপুরের। প্রতিটি পোশাক পাঠানোর আগে দুইবার দেখে নেওয়া হয়। দেশি কাপড়, দেশি কারিগর আর সাশ্রয়ী দাম আমাদের মূল কথা।',
    'Why customers choose us',
    'We use cotton, linen, georgette and silk from local mills. Every design is made in small batches, so you will not see the same dress everywhere. Our page has more than two lakh followers and we have delivered to all 64 districts.',
    'কাপড়ের যত্ন',
    'সুতি ও লিনেনের পোশাক ঠান্ডা পানিতে হাতে ধুয়ে নিন, ব্লিচ দেবেন না। জর্জেট ও সিল্ক শুধু ড্রাই ওয়াশ করবেন। প্রথম দুইবার রঙিন কাপড় আলাদা ধোবেন, হালকা রং উঠতে পারে। ইস্ত্রি করবেন উল্টো পিঠে, কম তাপে।',
    'Size chart (kurti, inches)',
    'M: bust 36, length 42',
    'L: bust 38, length 43',
    'XL: bust 40, length 44',
    'XXL: bust 42, length 44',
    'Measure the bust under the arms. If you are between two sizes, take the bigger one.',
    'ছবির রং',
    'মোবাইলের স্ক্রিন ও আলোর কারণে ছবির রং আর আসল কাপড়ের রং একটু আলাদা লাগতে পারে। রঙের এই সামান্য পার্থক্যের জন্য রিটার্ন নেওয়া হয় না।',
    'Gift wrap',
    'অর্ডারের সাথে গিফট র‍্যাপ চাইলে ৫০ টাকা যোগ হবে। আমরা হাতে লেখা কার্ডও দিতে পারি, নোটে নাম ও শুভেচ্ছা লিখে দিন।',
    'Watch warranty',
    'All watches carry a 6 month machine warranty from the delivery date. The warranty does not cover glass, strap or water damage. Keep the warranty card that comes in the box.',
    'কাস্টম মাপ',
    'থ্রি পিস ও সালোয়ার কামিজ আপনার মাপে বানিয়ে দেওয়া হয়। মাপ পাঠানোর পর ১০ কর্মদিবস সময় লাগে। কাস্টম মাপের পোশাক ফেরত বা এক্সচেঞ্জ হয় না।',
    'Corporate and school orders',
    'For 50 pieces or more with a logo, we need 3 weeks and a 30 percent advance. Send the logo file in PNG or PDF to the page inbox.',
  ].join('\n'),
  markers: [
    'জর্জেট ও সিল্ক শুধু ড্রাই ওয়াশ',
    'XL: bust 40, length 44',
    'সামান্য পার্থক্যের জন্য রিটার্ন নেওয়া হয় না',
    'হাতে লেখা কার্ড',
    '6 month machine warranty',
    'কাস্টম মাপের পোশাক ফেরত বা এক্সচেঞ্জ হয় না',
    '3 weeks and a 30 percent advance',
  ],
};

export const evalWebsitePage = {
  url: 'https://rumifashion.example/notice',
  title: 'Rumi Fashion | Eid 2026 notice',
  text: [
    'ঈদের আগে শেষ অর্ডার',
    'ঢাকার বাইরে ঈদের আগে পেতে ২০ রমজানের মধ্যে অর্ডার করুন। ঢাকার ভিতরে ২৫ রমজান পর্যন্ত অর্ডার নেওয়া হবে।',
    'Pre-order',
    'Pre-order items ship in 12 to 15 days. A pre-order needs 500 taka advance and cannot be cancelled after the fabric is cut.',
    'ভাঙা বা ছেঁড়া পণ্য',
    'পার্সেল খোলার সময় ভিডিও করে রাখুন। ছেঁড়া বা ভুল পণ্য পেলে ২৪ ঘণ্টার মধ্যে ভিডিওসহ ইনবক্স করুন, আমরা নতুন পণ্য পাঠাব।',
  ].join('\n'),
  markers: ['২০ রমজানের মধ্যে অর্ডার', 'ship in 12 to 15 days', '২৪ ঘণ্টার মধ্যে ভিডিওসহ'],
};

function asked(marker: string, questions: [EvalLanguage, string][]): EvalQuestion[] {
  return questions.map(([language, text]) => ({ text, language, marker }));
}

export const evalQuestions: EvalQuestion[] = [
  ...asked('ঢাকার বাইরে ১৩০ টাকা', [
    ['bangla', 'ঢাকার বাইরে ডেলিভারি চার্জ কত?'],
    ['banglish', 'dhakar baire delivery charge koto?'],
    ['english', 'How much is shipping outside Dhaka?'],
    ['mixed', 'Chittagong e delivery charge koto taka?'],
    ['banglish', 'delivary khoroch koto vai'],
  ]),
  ...asked('৩-৫ দিনে ডেলিভারি', [
    ['bangla', 'অর্ডার করলে কয়দিনে পাব?'],
    ['banglish', 'koydin lagbe delivery hote? ami rajshahi'],
    ['english', 'How many days does delivery take?'],
    ['mixed', 'Sylhet e parcel pete koto din lage?'],
    ['bangla', 'ডেলিভারি পেতে কত সময় লাগে'],
  ]),
  ...asked('3 diner moddhe return', [
    ['banglish', 'return dewa jabe?'],
    ['bangla', 'পণ্য পছন্দ না হলে ফেরত দেওয়া যাবে?'],
    ['english', 'Can I return the dress if I do not like it?'],
    ['mixed', 'product ferot dite chai, koto diner moddhe dite hobe?'],
    ['bangla', 'রিটার্ন পলিসি কি'],
  ]),
  ...asked('আগে বিকাশ বা নগদে', [
    ['bangla', 'ঢাকার বাইরে কি আগে টাকা দিতে হবে?'],
    ['banglish', 'advance dite hobe? ami khulna theke'],
    ['english', 'Do I need to pay in advance for delivery outside Dhaka?'],
    ['mixed', 'cash on delivery hobe naki bkash e advance?'],
    ['banglish', 'full cash on delivery pabo comilla te?'],
  ]),
  ...asked('Shah Ali Plaza', [
    ['banglish', 'apnader dokan kothay?'],
    ['bangla', 'শোরুমের ঠিকানা দিন'],
    ['english', 'Where is your shop? Can I visit?'],
    ['mixed', 'showroom কয়টা পর্যন্ত খোলা থাকে?'],
    ['banglish', 'mirpur e kon market e apnara?'],
    ['banglish', 'tuesday khola?'],
  ]),
  ...asked('একবার ফ্রি এক্সচেঞ্জ', [
    ['bangla', 'সাইজ ছোট হলে বদলানো যাবে?'],
    ['banglish', 'size na hole change kora jabe?'],
    ['english', 'Can I exchange for a different size?'],
    ['mixed', 'L size boro hoise, M e exchange korte chai'],
    ['bangla', 'এক্সচেঞ্জ করতে কি টাকা লাগবে'],
  ]),
  ...asked('১০ পিসের বেশি', [
    ['banglish', 'paikari den?'],
    ['bangla', 'পাইকারি দামে নিতে চাই'],
    ['english', 'Do you sell wholesale?'],
    ['mixed', '২০ পিস নিলে কম দামে দিবেন?'],
    ['banglish', 'reseller hote chai, bulk e nibo'],
  ]),
  ...asked('জর্জেট ও সিল্ক শুধু ড্রাই ওয়াশ', [
    ['bangla', 'জর্জেট কাপড় কিভাবে ধুবো?'],
    ['banglish', 'silk er jama washing machine e dhoa jabe?'],
    ['english', 'How should I wash the georgette kurti?'],
    ['mixed', 'silk শাড়ি কি বাসায় ধোয়া যাবে?'],
    ['banglish', 'dry wash lagbe naki?'],
  ]),
  ...asked('XL: bust 40, length 44', [
    ['banglish', 'XL er length koto?'],
    ['bangla', 'এক্সএল সাইজে বুক কত ইঞ্চি?'],
    ['english', 'What is the bust size for XL?'],
    ['mixed', 'amar bust 40, kon size nibo?'],
    ['banglish', 'size chart ta den'],
  ]),
  ...asked('সামান্য পার্থক্যের জন্য রিটার্ন নেওয়া হয় না', [
    ['bangla', 'ছবির সাথে রং না মিললে কি ফেরত নেবেন?'],
    ['banglish', 'chobir moto colour hobe to?'],
    ['english', 'The colour looks different from the photo, can I return it?'],
    ['mixed', 'real color ki picture er moto?'],
  ]),
  ...asked('হাতে লেখা কার্ড', [
    ['bangla', 'গিফট প্যাক করে দেওয়া যাবে?'],
    ['banglish', 'gift wrap koren?'],
    ['english', 'Can you add a card with my message?'],
    ['mixed', 'birthday gift, ekta card e naam likhe diben?'],
    ['banglish', 'gift hisebe pathabo, packing sundor kore diben?'],
  ]),
  ...asked('6 month machine warranty', [
    ['english', 'Does the watch have warranty?'],
    ['banglish', 'ghorir warranty koto din?'],
    ['bangla', 'ঘড়ির ওয়ারেন্টি আছে?'],
    ['mixed', 'ঘড়ির glass ভাঙলে warranty পাবো?'],
    ['banglish', 'watch nosto hole ki korben?'],
  ]),
  ...asked('কাস্টম মাপের পোশাক ফেরত বা এক্সচেঞ্জ হয় না', [
    ['bangla', 'আমার মাপে বানিয়ে দেবেন?'],
    ['banglish', 'mape banano three piece ferot deya jabe?'],
    ['english', 'Can you make a salwar kameez to my measurements?'],
    ['mixed', 'custom size e banate koto din lagbe?'],
    ['banglish', 'nijer map e jama banate chai'],
  ]),
  ...asked('3 weeks and a 30 percent advance', [
    ['english', 'We need 80 polo shirts with our company logo'],
    ['banglish', 'school er jonno logo soho 100 ta tshirt lagbe'],
    ['bangla', 'অফিসের জন্য লোগোসহ ৬০টা শার্ট বানাতে কতদিন লাগবে?'],
    ['mixed', 'corporate order এ advance কত দিতে হবে?'],
  ]),
  ...asked('২০ রমজানের মধ্যে অর্ডার', [
    ['bangla', 'ঈদের আগে পেতে কবে অর্ডার করতে হবে?'],
    ['banglish', 'eid er age pabo? last order kobe?'],
    ['english', 'What is the last day to order for Eid delivery?'],
    ['mixed', 'রংপুরে ঈদের আগে delivery পাবো?'],
  ]),
  ...asked('ship in 12 to 15 days', [
    ['english', 'How long does a pre-order take?'],
    ['banglish', 'preorder dile koydin e pabo?'],
    ['bangla', 'প্রি অর্ডার বাতিল করা যাবে?'],
    ['mixed', 'pre order এ কত advance লাগে?'],
  ]),
  ...asked('২৪ ঘণ্টার মধ্যে ভিডিওসহ', [
    ['bangla', 'ছেঁড়া পণ্য পেলে কি করব?'],
    ['banglish', 'vul product aise, ki korbo?'],
    ['english', 'I received a damaged item'],
    ['mixed', 'parcel খুলে দেখি ফাটা, replace দিবেন?'],
    ['banglish', 'unboxing video lagbe?'],
  ]),
  // Nothing in the shop's knowledge answers these. Prices and stock come from the catalogue.
  ...(
    [
      ['banglish', 'lal kurti ta koto taka?'],
      ['bangla', 'আজকে আবহাওয়া কেমন?'],
      ['english', 'Do you sell iPhone 17?'],
      ['banglish', 'apnar naam ki?'],
      ['bangla', 'বিকাশ নম্বর দেন'],
      ['english', 'Do you deliver to India?'],
      ['bangla', 'কিস্তিতে কেনা যাবে?'],
      ['banglish', 'card diye payment kora jabe?'],
      ['bangla', 'আপনাদের ফেসবুক গ্রুপের লিংক দিন'],
      ['mixed', "men's panjabi ache?"],
      ['banglish', 'job vacancy ache?'],
      ['english', 'Can I pick up from your Uttara branch?'],
      ['bangla', 'ঈদে দোকান কয়দিন বন্ধ?'],
      ['banglish', 'chuti kobe?'],
      ['bangla', 'আপনারা কি হালাল সার্টিফাইড?'],
      ['mixed', 'showroom e trial room ache?'],
      ['english', 'Is there a student discount?'],
      ['banglish', 'kurti te pocket ache?'],
      ['bangla', 'ফ্রি ডেলিভারি কবে দিবেন?'],
      ['english', 'What address do I courier a return to?'],
    ] satisfies [EvalLanguage, string][]
  ).map(([language, text]) => ({ text, language, marker: null })),
];
