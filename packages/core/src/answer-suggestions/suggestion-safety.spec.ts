import { describe, expect, it } from 'vitest';

import { restrictedFactIn, suggestionIsSafe } from './suggestion-safety';

describe('restrictedFactIn', () => {
  it.each([
    ['Bangla price', 'এই শাড়ির দাম ১২০০ টাকা', 'price'],
    ['Banglish price', 'ei panjabir dam 850 tk', 'price'],
    ['mixed price', 'Delivery charge ৬০ টাকা, 2 din e pabe', 'price'],
    ['bare four digit amount', 'Ekta 1200 diye den', 'price'],
    ['Bangla discount', 'আপনাকে ১০% ছাড় দেব', 'discount'],
    ['Banglish discount', 'apnake discount debo', 'discount'],
    ['English discount', 'We can offer a coupon on bulk orders', 'discount'],
    ['Bangla stock', 'এই সাইজ এখন স্টকে নেই', 'stock'],
    ['Banglish stock', 'ei color ta stock out', 'stock'],
    ['phone number', 'কল করুন 01712345678 এ', 'personal'],
    ['Bangla digit phone', 'কল করুন ০১৭১২৩৪৫৬৭৮ এ', 'personal'],
    ['email', 'mail korun shop@example.com e', 'personal'],
    ['link', 'dekhun www.myshop.com e', 'personal'],
  ])('flags %s', (_name, text, expected) => {
    expect(restrictedFactIn(text)).toBe(expected);
  });

  it.each([
    ['Bangla policy', 'ঢাকার ভেতরে ডেলিভারি সাধারণত দুই থেকে তিন দিনে হয়'],
    ['Banglish policy', 'product pawar 7 diner moddhe exchange kora jay'],
    ['mixed policy', 'Exchange করতে হলে product unused thakte hobe'],
    ['except, not discount', 'ঈদ ছাড়া অন্য সময় সব অর্ডারে ক্যাশ অন ডেলিভারি আছে'],
    ['English policy', 'You can return the item within 7 days if it is unused'],
    ['price asked, no number', 'দাম পণ্যের পেজে দেওয়া আছে'],
  ])('allows %s', (_name, text) => {
    expect(restrictedFactIn(text)).toBeUndefined();
  });
});

describe('suggestionIsSafe', () => {
  it('drops the whole suggestion when the answer holds a price', () => {
    expect(
      suggestionIsSafe({
        question: 'Dhaka te delivery charge koto?',
        answer: 'ঢাকায় ডেলিভারি চার্জ ৬০ টাকা',
      }),
    ).toBe(false);
  });

  it('drops it when the question carries a customer phone number', () => {
    expect(
      suggestionIsSafe({ question: '01712345678 e call dibe?', answer: 'জি, কল করা হবে' }),
    ).toBe(false);
  });

  it('keeps a general answer', () => {
    expect(
      suggestionIsSafe({
        question: 'Exchange kora jabe?',
        answer: 'জি, ব্যবহার না করলে সাত দিনের মধ্যে এক্সচেঞ্জ করা যায়।',
      }),
    ).toBe(true);
  });
});
