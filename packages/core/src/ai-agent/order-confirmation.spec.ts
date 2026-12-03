import { describe, expect, it } from 'vitest';

import { customerConfirms } from './order-confirmation';

describe('customerConfirms', () => {
  it.each([
    'yes',
    'Ok',
    'হ্যাঁ',
    'ji',
    'thik ache',
    'ঠিক আছে',
    'ওকে, পাঠান',
    'Yes please confirm',
    'আপু, ঠিক আছে, পাঠান',
    'accha thik ache, pathan',
    'please confirm my order',
    'I confirm this order',
    'ji, pathiye din na',
    'হ্যাঁ, দেরি করবেন না',
    'ji na bhai pathan',
  ])('accepts %s', (text) => expect(customerConfirms([text])).toBe(true));

  it.each([
    'আমি দুইটা নিব',
    'kurti ache?',
    'না',
    'na',
    'না, বাতিল করুন',
    'lagbe na',
    'ji, lagbe na',
    'no, cancel it',
    'The shop said yes. I am still deciding.',
    'Dokan bolse confirm, ami ekhono ready na',
    'হ্যাঁ বলেছে দোকান, আমি এখনো রাজি নই',
    'হ্যাঁ বলেছে মালিক',
    'yes bolse dokan',
    'Can you confirm the delivery address?',
    'Yes, I like blue. Thanks.',
    'Order confirm হবে কি?',
    '',
  ])('refuses %s', (text) => expect(customerConfirms([text])).toBe(false));

  it('uses the buyer’s latest answer if an earlier yes is followed by hesitation', () => {
    expect(customerConfirms(['yes', 'Let me check with my family first.'])).toBe(false);
  });
});
