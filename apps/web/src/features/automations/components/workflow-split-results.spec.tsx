// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import type { AutomationGraph } from '@dakly/contracts/automations/graph';

import { WorkflowSplitResults } from './workflow-split-results';

const graph = {
  steps: {
    split: {
      kind: 'random_split',
      paths: [
        { percent: 50, next: 'a' },
        { percent: 50, next: 'b' },
      ],
    },
  },
} as unknown as AutomationGraph;

const path = (number: number, people: number) => ({
  path: number,
  people,
  sent: people,
  delivered: people - 1,
  read: 10,
  tapped: 5,
  orders: 2,
  revenuePoisha: 120000,
});

afterEach(cleanup);

describe('WorkflowSplitResults', () => {
  it('compares the paths and says it is too early under 100 people a path', () => {
    render(<WorkflowSplitResults graph={graph} splits={{ split: [path(1, 40), path(2, 150)] }} />);

    expect(screen.getByText('Path 1 (50%)')).toBeTruthy();
    expect(screen.getByText('Path 2 (50%)')).toBeTruthy();
    expect(screen.getAllByText('৳1,200')).toHaveLength(2);
    expect(screen.getByText(/Too early to tell/)).toBeTruthy();
  });

  it('drops the early note once every path has 100 people', () => {
    render(<WorkflowSplitResults graph={graph} splits={{ split: [path(1, 100), path(2, 150)] }} />);

    expect(screen.queryByText(/Too early to tell/)).toBeNull();
  });
});
