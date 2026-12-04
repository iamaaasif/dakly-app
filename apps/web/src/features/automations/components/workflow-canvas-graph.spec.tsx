// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import type { AutomationGraph, AutomationStep } from '@dakly/contracts/automations/graph';

import { layoutWorkflow } from '../workflow-canvas-layout';
import { WorkflowCanvasGraph } from './workflow-canvas-graph';

afterEach(cleanup);

const send: Omit<Extract<AutomationStep, { kind: 'send' }>, 'next'> = {
  kind: 'send',
  category: 'marketing',
  channels: ['sms', 'whatsapp'],
  message: { text: 'Urban Trend: {first_name}, your cart is waiting', buttons: [] },
  ifNotReachable: 'skip',
  reviewBeforeSending: false,
};

const graph: AutomationGraph = {
  trigger: { key: 'tag_added', filters: [{ field: 'tag', tag: 'vip' }] },
  reEntry: { rule: 'every_days', days: 7 },
  workflowFilters: [],
  goal: { kind: 'placed_order' },
  exitConditions: [],
  firstStepKey: 'pause',
  steps: {
    pause: { kind: 'wait', wait: { until: 'duration', minutes: 60 }, next: 'message' },
    message: { ...send, next: 'split' },
    split: {
      kind: 'condition',
      paths: [{ condition: { kind: 'tapped', stepKey: 'message' }, next: 'coupon' }],
      elseNext: 'dice',
    },
    coupon: {
      kind: 'action',
      action: { action: 'give_coupon', discount: { kind: 'percent', percent: 10 }, validDays: 3 },
      next: 'end',
    },
    dice: {
      kind: 'random_split',
      paths: [
        { percent: 50, next: 'end' },
        { percent: 50, next: 'end' },
      ],
    },
    end: { kind: 'exit' },
  },
};

describe('WorkflowCanvasGraph', () => {
  it('shows the trigger, every kind of step and a hidden number on each step', () => {
    render(<WorkflowCanvasGraph graph={graph} layout={layoutWorkflow(graph)} />);
    const steps = within(screen.getByRole('list', { name: 'Workflow steps' }));

    expect(steps.getByText('Trigger')).toBeTruthy();
    expect(steps.getByText('receive a tag')).toBeTruthy();
    expect(steps.getByText('Tag: vip')).toBeTruthy();
    expect(steps.getByText('Once every 7 days')).toBeTruthy();
    expect(steps.getByText('Places an order')).toBeTruthy();
    expect(steps.getByText('1 hour')).toBeTruthy();
    expect(steps.getByText('Send message')).toBeTruthy();
    expect(steps.getByText(/your cart is waiting/)).toBeTruthy();
    expect(steps.getByText('Conditional split')).toBeTruthy();
    expect(steps.getByText('Give a coupon')).toBeTruthy();
    expect(steps.getByText('10% off, valid 3 days')).toBeTruthy();
    expect(steps.getByText('Random split')).toBeTruthy();
    expect(steps.getAllByText('Exit').length).toBeGreaterThan(0);
    expect(steps.getAllByText(/^Step \d$/)).toHaveLength(5);
    expect(steps.getByText('Yes: step 4')).toBeTruthy();
    expect(steps.getByText('No: step 5')).toBeTruthy();
  });

  it('shows the recent entry count on the trigger card', () => {
    render(
      <WorkflowCanvasGraph graph={graph} layout={layoutWorkflow(graph)} recentEntries="3 people" />,
    );
    expect(screen.getByText('Last 7 days')).toBeTruthy();
    expect(screen.getByText('3 people')).toBeTruthy();
  });

  it('shows what happened at each step, with zero for steps nobody reached', () => {
    const stats = {
      message: {
        reached: 1200,
        sent: 1100,
        skipped: 100,
        delivered: 1050,
        read: 700,
        tapped: 90,
        orders: 12,
        revenuePoisha: 450000,
      },
      pause: {
        reached: 1300,
        skipped: 0,
        sent: 0,
        delivered: 0,
        read: 0,
        tapped: 0,
        orders: 0,
        revenuePoisha: 0,
      },
    };
    render(<WorkflowCanvasGraph graph={graph} layout={layoutWorkflow(graph)} stats={stats} />);
    const steps = within(screen.getByRole('list', { name: 'Workflow steps' }));

    expect(
      steps.getByText(
        /^1,100 sent · 100 skipped · 1,050 delivered · 700 read · 90 tapped · 12 orders · ৳4,500/,
      ),
    ).toBeTruthy();
    expect(steps.getByText(/^1,300 entries/)).toBeTruthy();
    expect(steps.getAllByText(/^0 entries/).length).toBeGreaterThan(0);
  });
  it('shows a skipped message separately from sends', () => {
    render(
      <WorkflowCanvasGraph
        graph={graph}
        layout={layoutWorkflow(graph)}
        stats={{
          message: {
            reached: 1,
            skipped: 1,
            sent: 0,
            delivered: 0,
            read: 0,
            tapped: 0,
            orders: 0,
            revenuePoisha: 0,
          },
        }}
      />,
    );

    expect(screen.getByText('0 sent · 1 skipped')).toBeTruthy();
  });
});
