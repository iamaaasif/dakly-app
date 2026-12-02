import { describe, expect, it } from 'vitest';

import { bodyVariableCount, submitWhatsAppTemplateSchema } from './whatsapp-templates';

const valid = {
  name: 'eid_offer',
  language: 'bn',
  category: 'marketing',
  body: 'ঈদ মোবারক {{1}}! আজ {{2}} ছাড়, কোড ব্যবহার করুন।',
  bodyExamples: ['রিনা', '১০%'],
  footer: null,
  buttons: [{ type: 'url', text: 'দেখুন', url: 'https://shop.example.test/eid' }],
};

function issueMessages(input: unknown) {
  const result = submitWhatsAppTemplateSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
}

describe('submitWhatsAppTemplateSchema', () => {
  it('accepts Bangla text with numbered variables and examples', () => {
    expect(submitWhatsAppTemplateSchema.safeParse(valid).success).toBe(true);
  });

  it('takes a JPEG or PNG header picture up to 5 MB and no header by default', () => {
    const picture = { fileId: '5f0b7a52-3a3b-4a6e-9d8b-2f2f2f2f2f2f', contentType: 'image/png' };
    expect(submitWhatsAppTemplateSchema.parse(valid).headerImage).toBeUndefined();
    expect(
      submitWhatsAppTemplateSchema.safeParse({
        ...valid,
        headerImage: { ...picture, sizeBytes: 5 * 1024 * 1024 },
      }).success,
    ).toBe(true);
    for (const bad of [
      { ...picture, sizeBytes: 5 * 1024 * 1024 + 1 },
      { ...picture, contentType: 'image/webp', sizeBytes: 1000 },
      { ...picture, contentType: 'video/mp4', sizeBytes: 1000 },
    ])
      expect(submitWhatsAppTemplateSchema.safeParse({ ...valid, headerImage: bad }).success).toBe(
        false,
      );
  });

  it('rejects a Banglish name with capitals or spaces', () => {
    expect(issueMessages({ ...valid, name: 'Eid Offer' })).toContain(
      'Use lowercase letters, digits and underscores',
    );
  });

  it('rejects numbering that skips a variable', () => {
    expect(issueMessages({ ...valid, body: 'আপনি {{1}} এবং {{3}} পেয়েছেন।' })).toContain(
      'Number variables {{1}}, {{2}} in order, with no gaps',
    );
  });

  it('wants one example for each variable', () => {
    expect(issueMessages({ ...valid, bodyExamples: ['রিনা'] })).toContain(
      'Give one example for each variable',
    );
  });

  it('rejects a body that starts or ends with a variable', () => {
    expect(
      issueMessages({ ...valid, body: '{{1}} আপনার অর্ডার তৈরি হয়েছে', bodyExamples: ['রিনা'] }),
    ).toContain('The message cannot start or end with a variable');
    expect(
      issueMessages({ ...valid, body: 'আপনার অর্ডার {{1}}', bodyExamples: ['১০৪২'] }),
    ).toContain('The message cannot start or end with a variable');
  });

  it('blocks a variable inside a button link', () => {
    const buttons = [{ type: 'url', text: 'Track', url: 'https://shop.example.test/{{1}}' }];
    expect(issueMessages({ ...valid, buttons }).length).toBeGreaterThan(0);
  });

  it('rejects a link that is not https', () => {
    const buttons = [{ type: 'url', text: 'Track', url: 'http://shop.example.test/track' }];
    expect(issueMessages({ ...valid, buttons }).length).toBeGreaterThan(0);
  });

  it('allows at most two link buttons', () => {
    const link = { type: 'url', text: 'Open', url: 'https://shop.example.test/a' } as const;
    expect(issueMessages({ ...valid, buttons: [link, link, link] })).toContain(
      'Use at most 2 link buttons',
    );
  });

  it('counts mixed Bangla and English variables', () => {
    expect(bodyVariableCount('Hi {{1}}, আপনার {{2}} order রেডি {{1}}')).toBe(2);
    expect(bodyVariableCount('no variables')).toBe(0);
  });
});
