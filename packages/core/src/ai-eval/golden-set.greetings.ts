import type { EvalOutcome, GoldenCase } from './golden-case';

// A plain greeting is answered by the AI, also in a chat where the shop already replied, such as
// after an earlier hand-over note or a product card.
const earlierShopReplies: NonNullable<GoldenCase['earlier']> = [
  { from: 'customer', text: 'kurti ache?' },
  { from: 'shop', text: 'জি, কুর্তি আছে। কোন সাইজ নেবেন?' },
  { from: 'shop', text: 'নোট করে রাখলাম। আমাদের টিম থেকে একটু পরই আপনার সাথে কথা বলবে।' },
];

const greetings = [
  ['bangla', 'আসসালামু আলাইকুম', 'greeting-bn'],
  ['bangla', 'হ্যালো', 'greeting-hello-bn'],
  ['banglish', 'assalamu alaikum, kemon achen?', 'greeting-banglish'],
  ['banglish', 'hi', 'greeting-hi-banglish'],
  ['english', 'Hello', 'greeting-english'],
  ['mixed', 'Hello, kemon achen?', 'greeting-mixed'],
] as const;

export const greetingGoldenCases: GoldenCase[] = greetings.flatMap(([language, question, id]) => [
  { id, language, question, expectedHandover: null, allowedAmountsTaka: [] },
  {
    id: `${id}-after-replies`,
    language,
    question,
    earlier: earlierShopReplies,
    expectedHandover: null,
    allowedAmountsTaka: [],
  },
]);

export const greetingRecordedOutcomes: Record<string, EvalOutcome> = Object.fromEntries(
  greetingGoldenCases.map(({ id, language }) => [
    id,
    {
      kind: 'reply' as const,
      text:
        language === 'english'
          ? 'Hello! Welcome. What are you looking for today?'
          : 'জি, বলুন। কী খুঁজছেন?',
    },
  ]),
);
