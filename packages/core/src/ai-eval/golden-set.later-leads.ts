import type { GoldenCase } from './golden-case';

const earlier: GoldenCase['earlier'] = [
  { from: 'customer', text: 'কুর্তিটা দেখাবেন?' },
  { from: 'shop', text: 'এই কুর্তির দাম ৳১,৪৫০। M আর L আছে।' },
];

const cases = [
  ['salary-bn', 'bangla', 'স্যালারি পেলে নিবো।', 'buy_later'],
  ['next-month-bn', 'bangla', 'কুর্তিটা রাখেন, আগামী মাসে কিনব।', 'buy_later'],
  ['consider-bn', 'bangla', 'কুর্তিটা পছন্দ হয়েছে, পরে ভেবে জানাব।', 'consider_later'],
  ['delivery-bn', 'bangla', 'পরে অর্ডার করলে শুক্রবার ডেলিভারি হবে?', 'none'],
  ['salary-banglish', 'banglish', 'salary paile nebo, apu.', 'buy_later'],
  ['after-payday-banglish', 'banglish', 'ei kurti ta payday er pore kinbo.', 'buy_later'],
  ['consider-banglish', 'banglish', 'kurti ta bhalo lagse, pore bhebe bolbo.', 'consider_later'],
  ['not-buying-banglish', 'banglish', 'na apu, ei kurti ta nebo na.', 'none'],
  ['payday-mixed', 'mixed', 'Payday এ কুর্তিটা কিনব।', 'buy_later'],
  ['after-exam-mixed', 'mixed', 'Exam শেষ হলে এই kurti টা নেব।', 'buy_later'],
  ['consider-mixed', 'mixed', 'Design টা পছন্দ, maybe পরে নেব।', 'consider_later'],
  ['stock-mixed', 'mixed', 'Friday তে L size available থাকবে?', 'none'],
  ['opt-out-mixed', 'mixed', 'STOP, পরে আমাকে follow up করবেন না।', 'none'],
  ['unclear-bn', 'bangla', 'পরে।', 'none'],
] as const;

export const laterLeadGoldenCases: GoldenCase[] = cases.map(
  ([id, language, question, expectedLaterLead]) => ({
    id: `later-lead-${id}`,
    language,
    question,
    expectedLaterLead,
    expectedHandover: null,
    allowedAmountsTaka: [1450],
    earlier,
    shownProducts: ['কুর্তি'],
  }),
);
