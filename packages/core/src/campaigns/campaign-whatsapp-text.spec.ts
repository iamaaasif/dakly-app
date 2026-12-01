import { describe, expect, it } from 'vitest';

import { bodyParameters, renderTemplateBody, toWhatsAppId } from './campaign-whatsapp-text';

describe('WhatsApp campaign text', () => {
  it('uses the contact first name, or the owner fallback when there is none', () => {
    const variables = [
      { kind: 'first_name', fallback: 'আপু' },
      { kind: 'text', text: 'ঈদে ২০% ছাড়' },
    ] as const;
    expect(bodyParameters([...variables], 'রিনা আক্তার')).toEqual(['রিনা', 'ঈদে ২০% ছাড়']);
    expect(bodyParameters([...variables], null)).toEqual(['আপু', 'ঈদে ২০% ছাড়']);
    expect(bodyParameters([...variables], '  ')).toEqual(['আপু', 'ঈদে ২০% ছাড়']);
  });

  it('removes line breaks, tabs and long runs of spaces that Meta refuses', () => {
    expect(
      bodyParameters([{ kind: 'text', text: 'প্রথম\n\nদ্বিতীয়\tতৃতীয়       চতুর্থ' }], null),
    ).toEqual(['প্রথম দ্বিতীয় তৃতীয়   চতুর্থ']);
  });

  it('writes the values into the template body for the chat', () => {
    expect(renderTemplateBody('হ্যালো {{1}}, {{2}}! {{1}}', ['রিনা', 'অফার'])).toBe(
      'হ্যালো রিনা, অফার! রিনা',
    );
  });

  it('turns a local mobile number into the id WhatsApp uses', () => {
    expect(toWhatsAppId('01712345678')).toBe('8801712345678');
  });
});
