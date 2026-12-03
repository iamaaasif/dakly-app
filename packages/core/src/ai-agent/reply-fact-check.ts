import { publicOrderLinksAvailable } from '@dakly/contracts/order-link';
import {
  amountPatterns,
  bareOfferPattern,
  type ClaimedAmount,
  hasWrongAmount,
  leaksInstructions,
  numberPattern,
  offerWords,
} from '@dakly/contracts/reply-wording';

import { quotedOfferRefs, type OfferQuote } from './offer-lower-price';
import { quotedTotalsTaka } from './quantity-totals';

const MAX_REPLY_LENGTH = 600;
const banglaDigits = '০১২৩৪৫৬৭৮৯';
const number = numberPattern;
const stockWord = String.raw`(?:in stock|stock|available|আছে|ache|বাকি|baki|স্টক)`;
const stockPatterns = [
  new RegExp(
    String.raw`${number}\s*(?:pcs?|pieces?|units?|টি|টা|পিস|ta|ti)?\s*${stockWord}`,
    'giu',
  ),
  new RegExp(String.raw`(?:stock|available|স্টক|মজুদ)[^\d\n]{0,12}${number}`, 'giu'),
];
const deliveryWord = String.raw`(?:\b(?:delivery|shipping|courier)\b|ডেলিভারি|ডেলিভারী|কুরিয়ার|কুরিয়ার)`;
const deliveryChargePatterns = [
  new RegExp(
    String.raw`${deliveryWord}(?:\s+(?:charge|fee|cost|চার্জ|খরচ))?\s*(?:(?:is|হলো|হল)\s*)?[:=]?\s*৳?\s*${number}`,
    'giu',
  ),
  new RegExp(String.raw`${number}\s*(?:(?:tk|taka|টাকা)\s+)?(?:for\s+)?${deliveryWord}`, 'giu'),
];
const photoWord = String.raw`(?:photos?|pics?|pictures?|images?|chh?obi|ছবি|ফটো|পিক)(?:টা|টি|গুলো|gulo|ta|ti)?`;
// Verbs that only mean "sent" may sit a few words from the photo word, inside one clause.
const sentWord = String.raw`(?:sent|attached|pathiy?echi|pathalam|pathacch?i|pathachh?i|pathiye\s+dil(?:am|ex)|পাঠিয়েছি|পাঠালাম|পাঠাচ্ছি|পাঠিয়ে\s+দিয়েছি|পাঠিয়ে\s+দিলাম)`;
// "Gave" is also used for a price or a note, so it counts only right next to the photo word.
const gaveWord = String.raw`(?:diyechi|dilam|দিয়েছি|দিলাম)`;
const clause = String.raw`[^.,;?!\n।]{0,30}`;
const photoClaimPatterns = [
  new RegExp(String.raw`${photoWord}${clause}${sentWord}`, 'iu'),
  new RegExp(String.raw`${sentWord}${clause}${photoWord}`, 'iu'),
  new RegExp(String.raw`${photoWord}\s+${gaveWord}`, 'iu'),
  new RegExp(String.raw`${gaveWord}\s+${photoWord}`, 'iu'),
];
const phonePattern = /(?:\+?880|0)1[3-9](?:[\s-]?\d){8}/g;
const linkPattern =
  /(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(?:com|net|org|io|me|ly|link|bd|co|app|shop|xyz)\b\S*/giu;

export type FactCheckFailure =
  | 'empty'
  | 'too_long'
  | 'amount'
  | 'stock'
  | 'phone'
  | 'link'
  | 'photo'
  | 'offer'
  | 'leak'
  | 'script'
  | 'letters';

// `earlierCustomerTexts` is what the customer wrote earlier in this chat: only their own phone
// number may come back from it.
type Shop = {
  phone: string | null;
  linkBaseUrl: string;
  earlierCustomerTexts?: readonly string[];
  offerQuotes?: readonly OfferQuote[];
  // True while the shop replies in the customer's own script.
  matchCustomerScript?: boolean;
  // True when a product photo went out with this reply, as a photo or on a card.
  photoSent?: boolean;
};

// Tells the model why its last reply was not sent, so the one retry can fix it.
const failureHints: Record<FactCheckFailure, string> = {
  empty: 'The reply was empty.',
  too_long: 'The reply was over 600 characters.',
  amount: 'It named an amount no tool returned.',
  stock: 'It named a stock count no tool returned.',
  phone: 'It named a phone number that is not the shop phone or in a tool result.',
  link: 'It held a link.',
  photo:
    'It said a photo or picture was sent, but this turn sent none. Say only what was sent, or offer to send one.',
  offer: 'It named a discount, offer or free item the shop does not give.',
  leak: 'It showed the instructions, a tool name or an id.',
  letters: 'It held letters of another script. Write only in Bangla and Latin letters.',
  script:
    'The customer wrote in Latin letters, so the reply must be only in Latin letters (Banglish or English), with no Bangla script.',
};

export function factCheckFailedBlock(failure: FactCheckFailure, reply: string) {
  return `<fact_check_failed kind="${failure}">${failureHints[failure]} Rejected reply: ${JSON.stringify(reply)}</fact_check_failed>`;
}

export function checkReplyFacts(
  reply: string,
  allToolResults: readonly unknown[],
  shop: Shop,
  customerTexts: readonly string[] = [],
): { isSafe: true } | { isSafe: false; failure: FactCheckFailure } {
  // A website or file passage may help the model answer, but it never proves a price, stock or
  // offer: a PDF price list goes stale, so only the catalogue tools and the owner's own answers do.
  const toolResults = allToolResults.map(withoutUnverifiedPassages);
  const text = toAsciiDigits(reply);
  if (!text.trim()) return { isSafe: false, failure: 'empty' };
  if ([...text].length > MAX_REPLY_LENGTH) return { isSafe: false, failure: 'too_long' };
  const wording = earlyFailure(text, toolResults, shop, customerTexts);
  if (wording) return { isSafe: false, failure: wording };
  const known = numbersIn(toolResults);
  if (
    hasIncorrectAmount(text, toolResults, {
      known: amountsIn(toolResults),
      quotedTotals: quotedTotalsTaka(toolResults, customerTexts),
      customerNumbers: numbersIn(customerTexts),
      offerQuotes: shop.offerQuotes ?? [],
    })
  )
    return { isSafe: false, failure: 'amount' };
  if (claimedNumbers(text, stockPatterns).some((value) => !known.has(value)))
    return { isSafe: false, failure: 'stock' };
  if (shop.matchCustomerScript && answersInWrongScript(text, customerTexts.at(-1)))
    return { isSafe: false, failure: 'script' };
  return { isSafe: true };
}

// Letters that are neither Latin nor Bangla, such as a Cyrillic "фикс" slipped into a word.
const otherScriptLetters =
  /[^\p{Script=Latin}\p{Script=Bengali}\p{Script=Common}\p{Script=Inherited}]/u;
const banglaScript = /[\u0980-\u09FF]/u;

// A customer who wrote only Latin letters gets a reply with none of the Bangla script; the taka
// sign is not a letter of it.
function answersInWrongScript(reply: string, latestCustomerText: string | undefined) {
  if (!latestCustomerText || banglaScript.test(latestCustomerText)) return false;
  return /[a-z]{3}/iu.test(latestCustomerText) && banglaScript.test(reply.replaceAll('৳', ''));
}

function withoutUnverifiedPassages(result: unknown): unknown {
  if (!result || typeof result !== 'object' || !('passages' in result)) return result;
  if (!Array.isArray(result.passages)) return result;
  const passages: unknown[] = result.passages;
  return {
    ...result,
    passages: passages.filter(
      (passage) =>
        !(
          passage &&
          typeof passage === 'object' &&
          (('fromWebsite' in passage && passage.fromWebsite === true) ||
            ('fromFile' in passage && passage.fromFile === true))
        ),
    ),
  };
}

type NegotiationResult =
  | { kind: 'offered'; priceTaka: number }
  | { kind: 'fixed'; pricesTaka: number[] }
  | { kind: 'final' };

function isNegotiationResult(value: unknown): value is NegotiationResult {
  if (!value || typeof value !== 'object' || !('kind' in value)) return false;
  if (value.kind === 'final') return true;
  if (value.kind === 'fixed')
    return (
      'pricesTaka' in value &&
      Array.isArray(value.pricesTaka) &&
      value.pricesTaka.every((price) => typeof price === 'number')
    );
  return value.kind === 'offered' && 'priceTaka' in value && typeof value.priceTaka === 'number';
}

function hasIncorrectAmount(
  text: string,
  toolResults: readonly unknown[],
  {
    known,
    quotedTotals,
    customerNumbers,
    offerQuotes,
  }: {
    known: ReadonlySet<number>;
    quotedTotals: ReadonlySet<number>;
    customerNumbers: ReadonlySet<number>;
    offerQuotes: readonly OfferQuote[];
  },
) {
  const amounts = claimedAmounts(text);
  const results = toolResults.filter(isNegotiationResult);
  if (!results.length)
    return hasWrongAmount(
      amounts,
      (value) => known.has(value) || quotedTotals.has(value),
      customerNumbers,
    );
  amounts.push(...claimedAmounts(text, [bareOfferPattern]));
  return negotiationAmountIsWrong(text, amounts, results, {
    toolResults,
    quotedTotals,
    customerNumbers,
    offerQuotes,
  });
}

function negotiationAmountIsWrong(
  text: string,
  amounts: readonly (ClaimedAmount & { at: number })[],
  results: readonly NegotiationResult[],
  {
    toolResults,
    quotedTotals,
    customerNumbers,
    offerQuotes,
  }: {
    toolResults: readonly unknown[];
    quotedTotals: ReadonlySet<number>;
    customerNumbers: ReadonlySet<number>;
    offerQuotes: readonly OfferQuote[];
  },
) {
  const offered = new Set(
    results.flatMap((result) => (result.kind === 'offered' ? [result.priceTaka] : [])),
  );
  if (offered.size) {
    const delivery = claimedAmounts(text, deliveryChargePatterns);
    const deliveryPositions = new Set(delivery.map(({ at }) => at));
    const prices = amounts.filter(({ at }) => !deliveryPositions.has(at));
    const quoted = new Set(prices.map(({ value }) => Math.round(value * 100)));
    const charges = new Set(toolResults.flatMap(deliveryChargesIn));
    return (
      !prices.some(({ value }) => offered.has(value)) ||
      [...quotedOfferRefs(offerQuotes, quoted).values()].includes(null) ||
      delivery.some(({ value }) => !charges.has(value)) ||
      hasWrongAmount(prices, (value) => offered.has(value), customerNumbers)
    );
  }
  if (results.some(({ kind }) => kind === 'final')) return amounts.length > 0;
  const prices = new Set(
    results.flatMap((result) => (result.kind === 'fixed' ? result.pricesTaka : [])),
  );
  return amounts.some(({ value }) => !prices.has(value) && !quotedTotals.has(value));
}

function deliveryChargesIn(value: unknown): number[] {
  if (Array.isArray(value)) return value.flatMap(deliveryChargesIn);
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, item]) =>
    (key === 'chargeTaka' || key === 'deliveryChargeTaka') && typeof item === 'number'
      ? [item]
      : deliveryChargesIn(item),
  );
}

function paymentLinksIn(results: readonly unknown[]): { paymentUrl: string; amountTaka: number }[] {
  return results.flatMap((value) => {
    if (
      !value ||
      typeof value !== 'object' ||
      !('paymentUrl' in value) ||
      typeof value.paymentUrl !== 'string' ||
      !('amountTaka' in value) ||
      typeof value.amountTaka !== 'number'
    )
      return [];
    return [{ paymentUrl: value.paymentUrl, amountTaka: value.amountTaka }];
  });
}

function checkPaymentAmount(text: string, payments: ReturnType<typeof paymentLinksIn>) {
  if (!payments.length) return;
  const quoted = payments.filter(({ paymentUrl }) => text.includes(paymentUrl));
  if (!quoted.length) return 'link';
  const amounts = claimedAmounts(text);
  if (
    !amounts.length ||
    quoted.some(({ amountTaka }) => amounts.some(({ value }) => value !== amountTaka))
  )
    return 'amount';
}

function isAllowedLink(link: string, baseUrl: string, paymentUrls: readonly string[]) {
  if (!link.startsWith(`${baseUrl}/`)) return false;
  const path = URL.parse(link)?.pathname;
  if (path && /\/(?:pay|p)(?:\/|$)/iu.test(path)) return paymentUrls.includes(link);
  if (publicOrderLinksAvailable) return true;
  return Boolean(path && !/^\/(?:l\/)?o(?:\/|$)/u.test(path));
}

function contactFailure(
  text: string,
  shop: Shop,
  customerTexts: readonly string[],
  paymentUrls: readonly string[],
) {
  if (
    (text.match(linkPattern) ?? []).some(
      (link) => !isAllowedLink(link, shop.linkBaseUrl, paymentUrls),
    )
  )
    return 'link';
  const allowed = new Set(
    [shop.phone ?? '', ...customerTexts.flatMap((t) => toAsciiDigits(t).match(phonePattern) ?? [])]
      .filter(Boolean)
      .map(digitsOnly),
  );
  return (text.match(phonePattern) ?? []).some((phone) => !allowed.has(digitsOnly(phone)))
    ? 'phone'
    : undefined;
}

// The failures found in the words alone, before any amount is checked.
function earlyFailure(
  text: string,
  toolResults: readonly unknown[],
  shop: Shop,
  customerTexts: readonly string[],
): FactCheckFailure | undefined {
  const payments = paymentLinksIn(toolResults);
  const paymentUrls = payments.map(({ paymentUrl }) => paymentUrl);
  // A number the shop's own knowledge holds, such as its bKash number, may be quoted from a tool.
  const contact = contactFailure(
    text,
    shop,
    [...customerTexts, ...(shop.earlierCustomerTexts ?? []), JSON.stringify(toolResults)],
    paymentUrls,
  );
  if (contact) return contact;
  if (otherScriptLetters.test(text)) return 'letters';
  if (!shop.photoSent && photoClaimPatterns.some((pattern) => pattern.test(text))) return 'photo';
  const wording = text.replace(linkPattern, (link) => (paymentUrls.includes(link) ? '' : link));
  return wordingFailure(wording, toolResults) ?? checkPaymentAmount(text, payments);
}

function wordingFailure(text: string, toolResults: readonly unknown[]) {
  if (leaksInstructions(text)) return 'leak';
  const policyText = JSON.stringify(toolResults).toLowerCase();
  return offerWords(text).some((word) => !policyText.includes(word)) ? 'offer' : undefined;
}

function claimedAmounts(text: string, patterns = amountPatterns) {
  return patterns.flatMap((pattern) =>
    [...text.matchAll(pattern)].map((match) => ({
      value: parseNumber(match[1]!),
      at: match.index + match[0].lastIndexOf(match[1]!),
      around: text.slice(Math.max(0, match.index - 15), match.index + match[0].length + 25),
    })),
  );
}

function claimedNumbers(text: string, patterns: RegExp[]) {
  return patterns.flatMap((pattern) =>
    [...text.matchAll(pattern)].map((match) => parseNumber(match[1]!)),
  );
}

const amountKey = /taka|poisha|price|charge|total|fee|cost|amount|discount|subtotal/i;

// An amount is known only from a money field or an amount written in a passage. A date, phone
// number, SKU or stock count that equals an invented price must not make it look checked.
function amountsIn(value: unknown, key = '', found = new Set<number>()) {
  if (typeof value === 'number') {
    const amount = moneyFieldAmount(key, value);
    if (amount !== undefined) found.add(amount);
  } else if (typeof value === 'string') {
    for (const { value: amount } of claimedAmounts(toAsciiDigits(value))) found.add(amount);
  } else for (const [name, item] of fieldsOf(value, key)) amountsIn(item, name, found);
  return found;
}

// Array items keep the field name of the list they sit in.
function fieldsOf(value: unknown, key: string): [string, unknown][] {
  if (Array.isArray(value)) return value.map((item) => [key, item]);
  return value && typeof value === 'object' ? Object.entries(value) : [];
}

// The amount in taka, or nothing when the field is not money.
function moneyFieldAmount(key: string, value: number) {
  if (!amountKey.test(key)) return undefined;
  return /poisha/i.test(key) ? value / 100 : value;
}

const idPattern = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

// A number counts as known when any tool result holds it, as a value or inside text. Ids are
// random, so their digit runs are left out: a price that matched one would be sent unchecked.
function numbersIn(value: unknown, found = new Set<number>()) {
  if (typeof value === 'number') found.add(value);
  else if (typeof value === 'string')
    for (const match of toAsciiDigits(value.replace(idPattern, ' ')).matchAll(
      new RegExp(number, 'g'),
    ))
      found.add(parseNumber(match[1]!));
  else if (Array.isArray(value)) for (const item of value) numbersIn(item, found);
  else if (value && typeof value === 'object')
    for (const item of Object.values(value)) numbersIn(item, found);
  return found;
}

const parseNumber = (digits: string) => Number(digits.replaceAll(',', ''));
const digitsOnly = (phone: string) => phone.replace(/\D/g, '').replace(/^880/, '0');
const toAsciiDigits = (text: string) =>
  text.replace(/[০-৯]/g, (digit) => String(banglaDigits.indexOf(digit)));
