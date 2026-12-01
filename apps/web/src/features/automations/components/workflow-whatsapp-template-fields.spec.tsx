// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { AutomationStep } from '@dakly/contracts/automations/graph';
import type { WhatsAppTemplate } from '@dakly/contracts/whatsapp-templates';

import { WhatsAppTemplateFields } from './workflow-whatsapp-template-fields';

const template = (overrides: Partial<WhatsAppTemplate>): WhatsAppTemplate => ({
  id: '0193a3c4-5d1e-7b8f-9a0b-3c4d5e6f7a8b',
  name: 'order_ready',
  language: 'bn',
  category: 'utility',
  status: 'approved',
  rejectionReason: null,
  qualityRating: 'green',
  headerText: null,
  hasMediaHeader: false,
  body: 'হ্যালো {{1}}, আপনার অর্ডার {{2}} প্রস্তুত।',
  bodyExamples: ['রিনা', '#1042'],
  footer: null,
  buttons: [],
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...overrides,
});

let items: WhatsAppTemplate[] = [];
vi.mock('../../whatsapp-templates/api/whatsapp-templates', () => ({
  useWhatsAppTemplates: () => ({ data: { items } }),
}));

type SendStep = Extract<AutomationStep, { kind: 'send' }>;
const step = (whatsappTemplate?: SendStep['message']['whatsappTemplate']): SendStep => ({
  kind: 'send',
  category: 'transactional',
  channels: ['whatsapp'],
  message: { text: 'আপনার অর্ডার প্রস্তুত', buttons: [], whatsappTemplate },
  ifNotReachable: 'skip',
  reviewBeforeSending: false,
  next: 'end',
});

beforeAll(() => {
  Element.prototype.scrollIntoView = () => undefined;
});
afterEach(cleanup);

describe('WhatsAppTemplateFields', () => {
  it('lists only approved templates the step can use', () => {
    items = [
      template({}),
      template({ id: '2', name: 'paused_one', status: 'paused' }),
      template({ id: '3', name: 'winback', category: 'marketing' }),
      template({ id: '4', name: 'with_photo', hasMediaHeader: true }),
    ];
    render(<WhatsAppTemplateFields step={step()} onChange={() => undefined} />);

    fireEvent.click(screen.getByRole('combobox', { name: 'WhatsApp template' }));

    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'No template',
      'order_ready',
    ]);
  });

  it('asks for each variable of the chosen template', () => {
    items = [template({})];
    const onChange = vi.fn();
    render(
      <WhatsAppTemplateFields
        step={step({ templateId: items[0]!.id, variables: ['', ''] })}
        onChange={onChange}
      />,
    );

    expect(screen.getByText('হ্যালো {{1}}, আপনার অর্ডার {{2}} প্রস্তুত।')).toBeTruthy();
    expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([
      'Fill in variable 1.',
      'Fill in variable 2.',
    ]);
    fireEvent.change(screen.getByLabelText('Variable 2'), { target: { value: '{order_number}' } });
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.objectContaining({
          whatsappTemplate: { templateId: items[0]!.id, variables: ['', '{order_number}'] },
        }),
      }),
    );
  });
});
