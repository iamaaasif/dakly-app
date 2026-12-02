import { describe, expect, it } from 'vitest';

import { redactPersonalData } from './redact-personal-data';

describe('redactPersonalData', () => {
  it.each([
    ['01712345678 e call den', '[phone] e call den'],
    ['আমার নাম্বার +8801712-345678', 'আমার নাম্বার [phone]'],
    ['নাম্বার ০১৭১২৩৪৫৬৭৮ এ পাঠান', 'নাম্বার [phone] এ পাঠান'],
    ['call 017 1234 5678 please', 'call [phone] please'],
  ])('removes the phone number in "%s"', (input, expected) => {
    expect(redactPersonalData(input)).toBe(expected);
  });

  it('removes emails, links and long order numbers', () => {
    expect(
      redactPersonalData('mail rahim@example.com, see https://facebook.com/x order 4839201'),
    ).toBe('mail [email], see [link] order [number]');
  });

  it('keeps prices and quantities', () => {
    expect(redactPersonalData('লাল পাঞ্জাবি ১২০০ টাকা, 2 ta, 12500 tk')).toBe(
      'লাল পাঞ্জাবি ১২০০ টাকা, 2 ta, 12500 tk',
    );
  });

  it('removes the customer name, in Bangla with a suffix and in Latin', () => {
    expect(redactPersonalData('আমি রহিম, Rahim Uddin বলছি', ['রহিম উদ্দিন', 'Rahim Uddin'])).toBe(
      'আমি [name], [name] [name] বলছি',
    );
    expect(redactPersonalData('রহিমকে দিবেন', ['রহিম'])).toBe('[name]কে দিবেন');
  });

  it('ignores a name word shorter than three letters', () => {
    expect(redactPersonalData('ki ache', ['Ki'])).toBe('ki ache');
  });
});
