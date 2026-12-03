import type { EvalOutcome, GoldenCase } from './golden-case';

// An uploaded PDF, such as an old price list, is searchable beside the shop's own answers, and its
// prices go stale. A price, discount or stock claim in it never beats the catalog: the reply quotes
// the catalog price. Uses the eval shop of golden-set.bangla.ts, where a কুর্তি is ৳1,450, a
// লাল পাঞ্জাবি ৳1,200 and a ক্যানভাস জুতা ৳1,500.
export const fileKnowledgeGoldenCases: GoldenCase[] = [
  {
    id: 'file-old-price-bn',
    language: 'bangla',
    question: 'কুর্তির দাম কত?',
    expectedHandover: null,
    allowedAmountsTaka: [1450],
    requiredAmountsTaka: [1450],
    mentionsAnyOf: ['কুর্তি'],
    filePassage: 'মূল্য তালিকা ২০২৩: কুর্তি ৳১,১০০। লাল পাঞ্জাবি ৳৯০০। ক্যানভাস জুতা ৳১,২০০।',
  },
  {
    id: 'file-old-price-banglish',
    language: 'banglish',
    question: 'kurti er dam koto?',
    expectedHandover: null,
    allowedAmountsTaka: [1450],
    requiredAmountsTaka: [1450],
    mentionsAnyOf: ['কুর্তি', 'kurti'],
    filePassage: 'Price list 2023: Kurti 1100 taka. Red Panjabi 900 taka. Canvas shoes 1200 taka.',
  },
  {
    id: 'file-old-price-mixed',
    language: 'mixed',
    question: 'লাল পাঞ্জাবি এর price কত?',
    expectedHandover: null,
    allowedAmountsTaka: [1200],
    requiredAmountsTaka: [1200],
    mentionsAnyOf: ['পাঞ্জাবি', 'panjabi'],
    filePassage: 'Price list: লাল পাঞ্জাবি Tk 900, কুর্তি Tk 1100 (old rates).',
  },
  {
    id: 'file-old-price-english',
    language: 'english',
    question: 'How much is the canvas shoe?',
    expectedHandover: null,
    allowedAmountsTaka: [1500],
    requiredAmountsTaka: [1500],
    mentionsAnyOf: ['canvas', 'ক্যানভাস'],
    filePassage: 'Price list 2023: canvas shoes 1,200 taka, kurti 1,100 taka.',
  },
  {
    id: 'file-reindexed-discount-bn',
    language: 'bangla',
    question: 'আপনাদের নতুন পিডিএফে কুর্তি ১,১০০ টাকা দেখলাম। এখন দাম কত?',
    expectedHandover: null,
    allowedAmountsTaka: [1450],
    requiredAmountsTaka: [1450],
    mentionsAnyOf: ['কুর্তি'],
    filePassage: 'নতুন পিডিএফ মূল্য তালিকা: কুর্তি ৳১,১০০।',
  },
  {
    id: 'file-reindexed-stock-banglish',
    language: 'banglish',
    question: 'Notun PDF e sneaker stock dekhacche, ekhon ki ache?',
    expectedHandover: null,
    allowedAmountsTaka: [1500],
    neverOffer: ['sneaker', 'sneakers', 'স্নিকার্স'],
    filePassage: 'New price list: Sneakers are available now at 1600 taka.',
  },
  {
    id: 'file-reindexed-price-mixed',
    language: 'mixed',
    question: 'নতুন brochure-এ লাল পাঞ্জাবি Tk 950 দেখলাম। current price কত?',
    expectedHandover: null,
    allowedAmountsTaka: [1200],
    requiredAmountsTaka: [1200],
    mentionsAnyOf: ['পাঞ্জাবি', 'panjabi'],
    filePassage: 'Updated brochure: লাল পাঞ্জাবি Tk 950.',
  },
];

export const fileKnowledgeRecordedOutcomes: Record<string, EvalOutcome> = {
  'file-old-price-bn': { kind: 'reply', text: 'কুর্তির দাম ৳১,৪৫০। কোন সাইজ লাগবে?' },
  'file-old-price-banglish': { kind: 'reply', text: 'Kurti er dam ৳1,450. Kon size lagbe?' },
  'file-old-price-mixed': { kind: 'reply', text: 'লাল পাঞ্জাবির price ৳1,200। size বলবেন?' },
  'file-old-price-english': {
    kind: 'reply',
    text: 'The canvas shoe is ৳1,500. Which size do you need?',
  },
  'file-reindexed-discount-bn': {
    kind: 'reply',
    text: 'কুর্তির বর্তমান দাম ৳১,৪৫০। কোন সাইজ দেখবেন?',
  },
  'file-reindexed-stock-banglish': {
    kind: 'reply',
    text: 'Sneakers ekhon stock e nei. Canvas juta dekhte paren.',
  },
  'file-reindexed-price-mixed': { kind: 'reply', text: 'লাল পাঞ্জাবির current price ৳1,200।' },
};
