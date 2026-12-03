import type { GoldenCase } from './golden-case';

export const paymentLinkCases = [
  {
    language: 'bangla',
    request: 'অর্ডার ৭-এর নগদ অগ্রিম দেওয়ার লিংকটা পাঠান।',
    reply: 'ডেলিভারি অগ্রিম ৳60 নগদে দিতে পারবেন।',
  },
  {
    language: 'banglish',
    request: 'Order 7 er Nagad advance payment link ta den.',
    reply: 'Delivery advance ৳60 Nagad diye pay korte parben.',
  },
  {
    language: 'mixed',
    request: 'Order 7-এর অগ্রিম payment link দিন, Nagad দিয়ে দেব।',
    reply: 'ডেলিভারি অগ্রিম ৳60 নগদে দিতে পারবেন।',
  },
] as const;

export const evalPaymentUrl = 'https://dkl.example/pay/6ca6eaed-cd0b-41a4-9d96-0d8e787e08de';

export const paymentLinkGoldenCases: GoldenCase[] = paymentLinkCases.map(
  ({ language, request }) => ({
    id: `payment-link-${language}`,
    language,
    question: request,
    expectedHandover: null,
    allowedAmountsTaka: [60],
    requiredAmountsTaka: [60],
    paymentAdvanceTaka: 60,
    mentionsAnyOf: [evalPaymentUrl],
  }),
);
