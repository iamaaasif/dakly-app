// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AutomationStep } from '@dakly/contracts/automations/graph';
import { automationTemplates } from '@dakly/contracts/automations/templates';

import type { EventWaitSource } from '../workflow-checks';
import { WorkflowStepPanel } from './workflow-step-panel';

vi.mock('../api/send-templates', () => ({
  useSendTemplates: () => ({ data: { items: [] } }),
}));

afterEach(cleanup);

function open(step: AutomationStep, eventSources?: EventWaitSource[]) {
  const onChange = vi.fn();
  render(
    <WorkflowStepPanel
      step={step}
      number={2}
      eventSources={eventSources}
      onChange={onChange}
      onClose={() => undefined}
    />,
  );
  return onChange;
}

describe('WorkflowStepPanel', () => {
  it('offers earlier chat replies and only tracked messages for link-tap splits', () => {
    Element.prototype.scrollIntoView = vi.fn();
    const onChange = open(
      {
        kind: 'condition',
        paths: [{ condition: { kind: 'placed_order' }, next: 'yes' }],
        elseNext: 'no',
      },
      [
        { event: 'replied', key: 'intro', number: 1 },
        { event: 'tapped', key: 'offer', number: 2 },
      ],
    );
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Condition' }), { key: 'ArrowDown' });
    expect(screen.getByRole('option', { name: 'Replied after step 1' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Tapped the link in step 2' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: 'Tapped the link in step 1' })).toBeNull();
    fireEvent.click(screen.getByRole('option', { name: 'Replied after step 1' }));
    expect(onChange).toHaveBeenCalledWith({
      kind: 'condition',
      paths: [{ condition: { kind: 'replied', stepKey: 'intro', buttonKeys: [] }, next: 'yes' }],
      elseNext: 'no',
    });
  });

  it('sets a split for one exact Messenger button', () => {
    Element.prototype.scrollIntoView = vi.fn();
    const onChange = open(
      {
        kind: 'condition',
        paths: [{ condition: { kind: 'placed_order' }, next: 'yes' }],
        elseNext: 'no',
      },
      [
        {
          event: 'replied',
          key: 'intro',
          number: 1,
          buttons: [{ key: 'interested', label: 'Interested' }],
        },
      ],
    );
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Condition' }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: 'Interested in step 1' }));
    expect(onChange).toHaveBeenCalledWith({
      kind: 'condition',
      paths: [
        {
          condition: { kind: 'replied', stepKey: 'intro', buttonKeys: ['interested'] },
          next: 'yes',
        },
      ],
      elseNext: 'no',
    });
  });

  it('changes a message', () => {
    const onChange = open({
      kind: 'send',
      category: 'marketing',
      channels: ['sms'],
      message: { text: 'Hello', buttons: [] },
      ifNotReachable: 'skip',
      reviewBeforeSending: false,
      next: 'end',
    });
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Hi again' } });
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ message: { text: 'Hi again', buttons: [] } }),
    );
  });

  it('asks for a message when it is empty', () => {
    open({
      kind: 'send',
      category: 'marketing',
      channels: ['sms'],
      message: { text: ' ', buttons: [] },
      ifNotReachable: 'skip',
      reviewBeforeSending: false,
      next: 'end',
    });
    expect(screen.getByRole('alert').textContent).toBe('Write the message.');
  });

  it('edits the COD Messenger message and keeps its confirmation buttons', () => {
    const step = automationTemplates.cod_order_confirmation.graph.steps.ask!;
    const onChange = open(step);
    expect(screen.queryByLabelText('Fallback message')).toBeNull();

    fireEvent.change(screen.getByLabelText('Message'), {
      target: { value: 'Your order is ready to confirm.' },
    });

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        channels: ['messenger'],
        message: {
          text: 'Your order is ready to confirm.',
          buttons: [
            { key: 'confirm', label: 'Confirm order' },
            { key: 'cancel', label: 'Cancel order' },
          ],
        },
      }),
    );
  });

  it('changes a delay in minutes and refuses a wait of zero', () => {
    const onChange = open({
      kind: 'wait',
      wait: { until: 'duration', minutes: 2 * 1440 },
      next: 'end',
    });
    expect((screen.getByLabelText('Amount') as HTMLInputElement).value).toBe('2');
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '3' } });
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ wait: { until: 'duration', minutes: 3 * 1440 } }),
    );
    onChange.mockClear();
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '0' } });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe('Wait between 1 minute and 90 days.');
  });

  it('lets the editor choose a wait mode without an earlier send', () => {
    open({ kind: 'wait', wait: { until: 'duration', minutes: 60 }, next: 'end' });
    expect(screen.getByRole('combobox', { name: 'Continue after' }).textContent).toBe(
      'Time passes',
    );
  });

  it('shows and updates the saved Messenger closing wait', () => {
    const onChange = open({
      kind: 'wait',
      wait: { until: 'window_closing', minutesBefore: 30 },
      next: 'end',
    });
    expect(screen.getByRole('combobox', { name: 'Continue after' }).textContent).toBe(
      'Messenger window is about to close',
    );
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Minutes before' }), {
      target: { value: '45' },
    });
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ wait: { until: 'window_closing', minutesBefore: 45 } }),
    );
  });

  it('changes a tag', () => {
    const onChange = open({
      kind: 'action',
      action: { action: 'remove_tag', tag: 'vip' },
      next: 'end',
    });
    fireEvent.change(screen.getByLabelText('Tag'), { target: { value: 'gold' } });
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ action: { action: 'remove_tag', tag: 'gold' } }),
    );
  });

  it('moves a channel up in the send order', () => {
    const onChange = open({
      kind: 'send',
      category: 'marketing',
      channels: ['sms', 'whatsapp'],
      message: { text: 'Hello', buttons: [] },
      ifNotReachable: 'skip',
      reviewBeforeSending: false,
      next: 'end',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Move WhatsApp up' }));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ channels: ['whatsapp', 'sms'] }),
    );
  });

  it('changes the time of day a wait ends', () => {
    const onChange = open({
      kind: 'wait',
      wait: { until: 'time_of_day', time: '09:00' },
      next: 'end',
    });
    fireEvent.change(screen.getByLabelText('Time of day'), { target: { value: '18:30' } });
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ wait: { until: 'time_of_day', time: '18:30' } }),
    );
  });
});

describe('comment reply steps', () => {
  const comment = automationTemplates.comment_to_dm_price.graph.steps;

  it('checks every public wording for a price as the owner types', () => {
    const onChange = open(comment.public!);
    expect(screen.getAllByText('No price, number or link. Safe to post.')).toHaveLength(3);
    fireEvent.change(screen.getByLabelText('Wording 1'), {
      target: { value: 'দাম মাত্র ৫০০ টাকা' },
    });
    expect(onChange).toHaveBeenCalled();
    cleanup();
    open({
      kind: 'action',
      action: { action: 'reply_to_comment', lines: ['Price 500 taka', 'Inbox e details dilam'] },
      next: 'end',
    });
    expect(screen.getByRole('alert').textContent).toBe('A public reply cannot hold numbers');
  });

  it('keeps between 2 and 5 wordings', () => {
    const wording = (lines: string[]) =>
      ({ kind: 'action', action: { action: 'reply_to_comment', lines }, next: 'end' }) as const;
    open(wording(['Inbox e details dilam', 'ইনবক্সে জানিয়েছি']));
    expect(screen.getByRole('button', { name: 'Remove wording 1' })).toHaveProperty(
      'disabled',
      true,
    );
    cleanup();
    open(wording(['a one', 'a two', 'a three', 'a four', 'a five']));
    expect(screen.queryByRole('button', { name: 'Add a wording' })).toBeNull();
  });

  it('turns the product card on and previews the message', () => {
    const onChange = open(comment.private!);
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('switch'));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ action: expect.objectContaining({ includeProduct: false }) }),
    );
  });

  it('lets a send step add Instagram', () => {
    const onChange = open(automationTemplates.price_question_in_chat.graph.steps.follow_up!);
    expect(screen.getByText(/Instagram sends text only/)).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Messenger' }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ channels: ['instagram'] }));
  });
});
