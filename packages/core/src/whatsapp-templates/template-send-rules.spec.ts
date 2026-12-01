import { describe, expect, it } from 'vitest';

import {
  countTemplateVariables,
  renderTemplateBody,
  templateSendProblem,
} from './template-send-rules';

const template = {
  name: 'order_ready',
  status: 'approved',
  category: 'utility' as const,
  metaTemplateId: 'meta-1',
  components: {
    headerText: null,
    hasMediaHeader: false,
    body: 'হ্যালো {{1}}, আপনার অর্ডার {{2}} প্রস্তুত।',
    bodyExamples: ['রিনা', '#1042'],
    footer: null,
    buttons: [],
  },
};
const step = { stepCategory: 'transactional' as const, variableCount: 2 };

describe('WhatsApp template send rules', () => {
  it('counts the highest variable number and fills each one', () => {
    expect(countTemplateVariables(template.components.body)).toBe(2);
    expect(countTemplateVariables('কোনো ভেরিয়েবল নেই')).toBe(0);
    expect(renderTemplateBody(template.components.body, ['রিনা', '#1042'])).toBe(
      'হ্যালো রিনা, আপনার অর্ডার #1042 প্রস্তুত।',
    );
  });

  it('accepts an approved template with the right number of variables', () => {
    expect(templateSendProblem(template, step)).toBeUndefined();
  });

  it.each([
    ['is not approved', { ...template, status: 'paused' }, step, 'not approved'],
    ['was never sent to Meta', { ...template, metaTemplateId: null }, step, 'not approved'],
    ['is a login code', { ...template, category: 'authentication' as const }, step, 'login code'],
    [
      'is marketing under a transactional step',
      { ...template, category: 'marketing' as const },
      step,
      'must be marketing',
    ],
    [
      'has an image header',
      { ...template, components: { ...template.components, hasMediaHeader: true } },
      step,
      'image header',
    ],
    [
      'has a link with a variable',
      {
        ...template,
        components: {
          ...template.components,
          buttons: [{ type: 'url' as const, text: 'Track', url: 'https://shop.test/{{1}}' }],
        },
      },
      step,
      'link with a variable',
    ],
    [
      'needs more variables than the step gives',
      template,
      { ...step, variableCount: 1 },
      'needs 2',
    ],
  ])('refuses a template that %s', (_name, row, request, words) => {
    expect(templateSendProblem(row, request)).toContain(words);
  });

  it('allows a marketing template under a marketing step', () => {
    expect(
      templateSendProblem(
        { ...template, category: 'marketing' },
        { ...step, stepCategory: 'marketing' },
      ),
    ).toBeUndefined();
  });
});
