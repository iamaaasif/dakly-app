// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import type { AutomationGraph } from '@dakly/contracts/automations/graph';

import { WorkflowSettingsSheet } from './workflow-settings-sheet';

const graph: AutomationGraph = {
  trigger: { key: 'message_received', filters: [] },
  reEntry: { rule: 'once' },
  workflowFilters: [],
  goal: null,
  exitConditions: [],
  firstStepKey: 'end',
  steps: { end: { kind: 'exit' } },
};

afterEach(cleanup);

it('sets reply goals and exits for workflows started by a chat message', () => {
  const onChange = vi.fn();
  render(<WorkflowSettingsSheet graph={graph} onChange={onChange} onClose={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Set reply goal' }));
  expect(onChange).toHaveBeenLastCalledWith({ ...graph, goal: { kind: 'replied' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add reply exit rule' }));
  expect(onChange).toHaveBeenLastCalledWith({ ...graph, exitConditions: [{ kind: 'replied' }] });
});

it('keeps reply rule choices out of a workflow without a chat source', () => {
  const withoutChat: AutomationGraph = { ...graph, trigger: { key: 'consent_given', filters: [] } };
  render(<WorkflowSettingsSheet graph={withoutChat} onChange={vi.fn()} onClose={vi.fn()} />);
  expect(screen.queryByRole('button', { name: 'Set reply goal' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Add reply exit rule' })).toBeNull();
});
