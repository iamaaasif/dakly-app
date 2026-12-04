import {
  type AutomationChannel,
  automationChannels,
  type AutomationGraph,
  type AutomationStep,
  MAX_WORKFLOW_STEPS,
  nextStepKeys,
} from '@dakly/contracts/automations/graph';

import { TRIGGER_KEY } from './workflow-canvas-layout';
import { smsAvailable } from '@/lib/messaging-channels';

export type NewStepKind =
  | AutomationChannel
  | 'delay'
  | 'tag'
  | 'task'
  | 'notice'
  | 'handover'
  | 'split'
  | 'public_reply'
  | 'private_reply';

type ReplyAction = 'reply_to_comment' | 'send_private_reply';

function hasAction(graph: AutomationGraph, action: ReplyAction) {
  return Object.values(graph.steps).some(
    (step) => step.kind === 'action' && step.action.action === action,
  );
}

// Reply steps work only in a comment flow, and a flow has at most one of each.
export function canAddKind(graph: AutomationGraph, kind: NewStepKind, canViewChats = false) {
  if (kind === 'sms' && !smsAvailable) return false;
  if (kind === 'handover') return canViewChats;
  if (kind !== 'public_reply' && kind !== 'private_reply') return true;
  if (graph.trigger.key !== 'comment_on_post') return false;
  return !hasAction(graph, kind === 'public_reply' ? 'reply_to_comment' : 'send_private_reply');
}

type Steps = AutomationGraph['steps'];

// New steps start with these. They are valid so a draft saves, but a workflow does not start
// while a step still has them.
export const PLACEHOLDER_MESSAGE = 'Hi {first_name}, thank you for shopping with us.';
export const PLACEHOLDER_TAG = 'new_tag';

// The default wordings from feature 04, so a new reply step is ready to publish.
const DEFAULT_PUBLIC_LINES = [
  'ইনবক্সে দাম জানিয়ে দিয়েছি',
  'Inbox e details dilam',
  'Sent you the details in Messenger',
];
const DEFAULT_PRIVATE_TEXT = 'ধন্যবাদ! আপনার প্রশ্নের উত্তর নিচে দিলাম।';

function isMessageKind(kind: NewStepKind): kind is AutomationChannel {
  return automationChannels.some((channel) => channel === kind);
}

// Every new step passes the contract, so a person can save at once and then edit the details in
// the workflow settings.
function newStep(kind: NewStepKind, next: string): AutomationStep {
  if (isMessageKind(kind))
    return {
      kind: 'send',
      category: 'marketing',
      channels: [kind],
      message: { text: PLACEHOLDER_MESSAGE, buttons: [] },
      ifNotReachable: 'skip',
      reviewBeforeSending: false,
      next,
    };
  switch (kind) {
    case 'delay':
      return { kind: 'wait', wait: { until: 'duration', minutes: 24 * 60 }, next };
    case 'tag':
      return { kind: 'action', action: { action: 'add_tag', tag: PLACEHOLDER_TAG }, next };
    case 'task':
      return {
        kind: 'action',
        action: { action: 'create_task', title: 'Follow up with customer' },
        next,
      };
    case 'notice':
      return {
        kind: 'action',
        action: { action: 'notify_team', text: 'Review this workflow.' },
        next,
      };
    case 'handover':
      return { kind: 'action', action: { action: 'hand_to_person' }, next };
    case 'split':
      return {
        kind: 'condition',
        paths: [{ condition: { kind: 'placed_order' }, next }],
        elseNext: next,
      };
    case 'public_reply':
      return {
        kind: 'action',
        action: { action: 'reply_to_comment', lines: DEFAULT_PUBLIC_LINES },
        next,
      };
    case 'private_reply':
      return {
        kind: 'action',
        action: { action: 'send_private_reply', text: DEFAULT_PRIVATE_TEXT, includeProduct: true },
        next,
      };
  }
}

function freshKey(kind: NewStepKind, steps: Steps) {
  for (let number = 1; ; number += 1) {
    const key = `${kind}_${number}`;
    if (!Object.hasOwn(steps, key)) return key;
  }
}

// With `branch`, only that path of a split moves; otherwise every path that led to `from` does.
function redirect(
  step: AutomationStep,
  { from, to, branch }: { from: string; to: string; branch?: number },
): AutomationStep {
  let position = -1;
  const swap = (key: string) => {
    position += 1;
    return key === from && (branch === undefined || branch === position) ? to : key;
  };
  if (step.kind === 'exit') return step;
  if (step.kind === 'condition') {
    return {
      ...step,
      paths: step.paths.map((path) => ({ ...path, next: swap(path.next) })),
      elseNext: swap(step.elseNext),
    };
  }
  if (step.kind === 'random_split') {
    return { ...step, paths: step.paths.map((path) => ({ ...path, next: swap(path.next) })) };
  }
  return { ...step, next: swap(step.next) };
}

function redirectParents(graph: AutomationGraph, from: string, to: string): AutomationGraph {
  const steps = Object.fromEntries(
    Object.entries(graph.steps).map(([key, step]) => [key, redirect(step, { from, to })]),
  );
  return { ...graph, firstStepKey: graph.firstStepKey === from ? to : graph.firstStepKey, steps };
}

export function canAddStep(graph: AutomationGraph) {
  return Object.keys(graph.steps).length < MAX_WORKFLOW_STEPS;
}

// Puts a step on the line from `parent` (the trigger or a step) to `target`. Every path of the
// parent that led to the target now goes through the new step.
export function insertStep(
  graph: AutomationGraph,
  { parent, target, branch }: { parent: string; target: string; branch?: number },
  kind: NewStepKind,
) {
  const key = freshKey(kind, graph.steps);
  const steps = { ...graph.steps, [key]: newStep(kind, target) };
  if (parent === TRIGGER_KEY) return { ...graph, firstStepKey: key, steps };
  return {
    ...graph,
    steps: { ...steps, [parent]: redirect(steps[parent]!, { from: target, to: key, branch }) },
  };
}

// Puts a step after a point where paths merge, so every path goes through it.
export function insertAfterMerge(graph: AutomationGraph, target: string, kind: NewStepKind) {
  const key = freshKey(kind, graph.steps);
  const redirected = redirectParents(graph, target, key);
  return { ...redirected, steps: { ...redirected.steps, [key]: newStep(kind, target) } };
}

export function insertDelay(
  graph: AutomationGraph,
  edge: { parent: string; target: string },
  minutes: number,
) {
  const next = insertStep(graph, edge, 'delay');
  const key = Object.keys(next.steps).find((item) => !Object.hasOwn(graph.steps, item))!;
  const step = next.steps[key]!;
  if (step.kind !== 'wait') return next;
  return {
    ...next,
    steps: { ...next.steps, [key]: { ...step, wait: { until: 'duration' as const, minutes } } },
  };
}

// The palette adds to the end of the main flow, just before the last exit that is reached.
export function appendStep(graph: AutomationGraph, kind: NewStepKind) {
  // Meta takes the private reply before the public one, so it goes first.
  if (kind === 'private_reply') {
    return insertStep(graph, { parent: TRIGGER_KEY, target: graph.firstStepKey }, kind);
  }
  // Follow the first path of every split to the exit it reaches, so the other branches stay as
  // they are.
  let parent = TRIGGER_KEY;
  let target = graph.firstStepKey;
  while (graph.steps[target]!.kind !== 'exit') {
    parent = target;
    target = nextStepKeys(graph.steps[target]!)[0]!;
  }
  return insertStep(graph, { parent, target, branch: 0 }, kind);
}

function dropUnreachable(graph: AutomationGraph): AutomationGraph {
  const reached = new Set<string>();
  const visit = (key: string) => {
    if (reached.has(key)) return;
    reached.add(key);
    nextStepKeys(graph.steps[key]!).forEach(visit);
  };
  visit(graph.firstStepKey);
  const steps = Object.fromEntries(Object.entries(graph.steps).filter(([key]) => reached.has(key)));
  return { ...graph, steps };
}

// The step's parents skip over it. A split keeps only its else path; the others are dropped.
export function removeStep(graph: AutomationGraph, key: string) {
  const step = graph.steps[key]!;
  if (step.kind === 'exit') return graph;
  return dropUnreachable(redirectParents(graph, key, nextStepKeys(step).at(-1)!));
}

function parentsOf(graph: AutomationGraph, key: string) {
  return Object.keys(graph.steps).filter((item) => nextStepKeys(graph.steps[item]!).includes(key));
}

function singleNext(step: AutomationStep | undefined) {
  return step && (step.kind === 'wait' || step.kind === 'send' || step.kind === 'action')
    ? step
    : undefined;
}

// Swaps a step with the one after it. Only plain steps with one way on can swap, and the step
// after must have no other way in, or people on another path would meet the moved step.
function swapWithNext(graph: AutomationGraph, key: string) {
  const step = singleNext(graph.steps[key]);
  const other = step && singleNext(graph.steps[step.next]);
  if (!step || !other || parentsOf(graph, step.next).length !== 1) return undefined;
  const moved = redirectParents(graph, key, step.next);
  const steps = {
    ...moved.steps,
    [step.next]: { ...other, next: key },
    [key]: { ...step, next: other.next },
  };
  return { ...moved, steps };
}

export function moveStep(graph: AutomationGraph, key: string, direction: 'up' | 'down') {
  if (direction === 'down') return swapWithNext(graph, key);
  const parents = parentsOf(graph, key);
  return parents.length === 1 ? swapWithNext(graph, parents[0]!) : undefined;
}

export function replaceStep(graph: AutomationGraph, key: string, step: AutomationStep) {
  return { ...graph, steps: { ...graph.steps, [key]: step } };
}
