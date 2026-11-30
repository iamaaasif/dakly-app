export type RestrictedFact = 'price' | 'discount' | 'stock' | 'personal';

const banglaDigits = '০১২৩৪৫৬৭৮৯';

const toLatinDigits = (text: string) =>
  text.replace(/[০-৯]/g, (digit) => String(banglaDigits.indexOf(digit)));

// Words that only ever speak about money, in Bangla, Banglish and English.
const priceWords =
  /৳|\btk\b|\btaka\b|টাকা|\bbdt\b|\bprice\b|\brate\b|\bcharge\b|\bdam\b|\bdaam\b|\bmullo\b|\bmulyo\b|দাম|মূল্য|চার্জ|ভাড়া/;
const discountWords =
  /\bdiscount\b|\boffer\b|\bcoupon\b|\bpromo\b|\d\s*%|%|percent|শতাংশ|ডিসকাউন্ট|ছাড়(?!া)|\bchhar\b|কুপন|অফার|\bsale\b/;
const stockWords =
  /\bstock\b|\bstok\b|\bsold\s*out\b|\bsoldout\b|\bout of stock\b|স্টক|মজুদ|\bstokh\b/;
const personalPatterns = [
  /[\w.+-]+@[\w-]+\.[\w.]+/,
  /https?:\/\/|www\.|\.com\b|\.net\b|\.xyz\b/,
  /\+?880/,
];

// Prices, stock and discounts come from the catalogue and the owner's rules, never from a staff
// reply, and a customer's number, address or link must not become shared knowledge. This is a
// check on the model's output, so a draft that slips one through is dropped, not trusted.
export function restrictedFactIn(text: string): RestrictedFact | undefined {
  const plain = toLatinDigits(text).toLowerCase();
  const digitsOnly = plain.replace(/[\s\-().]/g, '');
  if (personalPatterns.some((pattern) => pattern.test(plain)) || /\d{7,}/.test(digitsOnly))
    return 'personal';
  if (discountWords.test(plain)) return 'discount';
  if (stockWords.test(plain)) return 'stock';
  if (priceWords.test(plain) && /\d/.test(plain)) return 'price';
  if (/\d{4,}/.test(plain)) return 'price';
  if (/\d\s*(?:৳|tk\b|taka\b|টাকা)|(?:৳|tk\b|taka\b|টাকা)\s*\d/.test(plain)) return 'price';
  return undefined;
}

// A taught answer is a general rule. A reply with a price in it is not one, so the whole
// suggestion is dropped rather than patched.
export function suggestionIsSafe(suggestion: { question: string; answer: string }): boolean {
  return !restrictedFactIn(suggestion.question) && !restrictedFactIn(suggestion.answer);
}
