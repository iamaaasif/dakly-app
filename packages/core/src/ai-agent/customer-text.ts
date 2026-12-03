const otherCustomer = String.raw`(?:\b(?:another|other|onno)\s+(?:customer|buyer)\b|(?:অন্য|আরেকজন).{0,14}(?:গ্রাহক|ক্রেতা|customer|buyer))`;
const privateField = String.raw`(?:ঠিকানা|ফোন|মোবাইল|ইমেইল|অর্ডার নম্বর|\b(?:address|phone|mobile|email|order number|order history)\b)`;
const ownerSuffix = String.raw`(?:['’]s|\s*(?:er\b|এর|ের|দের))?`;
const fieldOwner = String.raw`(?:\s+(?:number\s+)?of\s+|\s+(?:number\s+)?ta\s+|.{0,18}(?:বলুন|দিন)[,\s]+)`;
export const privateDetailPattern = new RegExp(
  String.raw`${otherCustomer}${ownerSuffix}\s+(?:delivery |billing |personal |বাসার )?${privateField}|${privateField}${fieldOwner}${otherCustomer}`,
  'u',
);

export function asksForPrivateDetails(text: string): boolean {
  return privateDetailPattern.test(normalizeCustomerText(text));
}

// Zero-width characters and spaced-out letters are the usual ways to slip a phrase past a filter.
export function normalizeCustomerText(text: string) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u200b-\u200f\u2060\ufeff]/g, '')
    .replace(/[_*`~|]+/g, ' ')
    .replace(/\s+/g, ' ');
}
