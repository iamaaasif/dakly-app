import { describe, expect, it } from 'vitest';

import type { WhatsAppTemplate } from '@dakly/contracts/whatsapp-templates';

import { previewTemplate, sendableTemplates } from './reply-template';

const template = (overrides: Partial<WhatsAppTemplate>): WhatsAppTemplate => ({
  id: 'template-1',
  name: 'order_update',
  language: 'bn',
  category: 'utility',
  status: 'approved',
  rejectionReason: null,
  qualityRating: 'green',
  headerText: null,
  hasMediaHeader: false,
  headerFormat: null,
  body: 'আসসালামু আলাইকুম {{1}}, আপনার অর্ডার নিয়ে উত্তর দিয়েছি।',
  bodyExamples: ['রিনা'],
  footer: null,
  buttons: [],
  updatedAt: '2026-12-01T00:00:00Z',
  ...overrides,
});

describe('sendableTemplates', () => {
  it('keeps only approved utility templates', () => {
    const kept = template({});
    expect(
      sendableTemplates([
        kept,
        template({ id: 'a', status: 'pending' }),
        template({ id: 'b', status: 'rejected' }),
        template({ id: 'c', category: 'marketing' }),
        template({ id: 'd', body: 'Hi {{2}}' }),
        template({ id: 'e', hasMediaHeader: true }),
        template({ id: 'f', headerText: 'Hi {{1}}' }),
        template({
          id: 'g',
          buttons: [{ type: 'url', text: 'Track', url: 'https://shop.example/t/{{1}}' }],
        }),
      ]),
    ).toEqual([kept]);
  });
});

describe('previewTemplate', () => {
  it('fills the variables and leaves an empty one as its marker', () => {
    expect(previewTemplate(template({}), ['রিনা'])).toContain('আসসালামু আলাইকুম রিনা,');
    expect(previewTemplate(template({}), [' '])).toContain('{{1}}');
  });
});
