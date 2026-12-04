import { z } from 'zod';

import {
  type AutomationChannel,
  type AutomationGraph,
  automationGraphSchema,
} from './automations/graph';
import { automationTemplates, type TemplateKey } from './automations/templates';

export const automationStatuses = ['draft', 'active', 'paused', 'archived'] as const;
// Manual is the Pause button; balance is a short SMS balance, which a top-up ends on its own.
export const automationPauseReasons = ['manual', 'balance'] as const;
export const automationRunStatuses = ['waiting', 'running', 'done', 'exited', 'failed'] as const;
export const automationExitReasons = [
  'version_stopped',
  'archived',
  'goal',
  'exit_condition',
  'workflow_filter',
  'not_reachable',
  'order_not_awaiting_confirmation',
  'staff_replied',
  'review_cancelled',
] as const;
export const automationStepKinds = [
  'trigger',
  'wait',
  'condition',
  'random_split',
  'send',
  'action',
  'goal',
  'exit',
] as const;
export type AutomationStatus = (typeof automationStatuses)[number];
export type AutomationPauseReason = (typeof automationPauseReasons)[number];
export type AutomationRunStatus = (typeof automationRunStatuses)[number];
export type AutomationExitReason = (typeof automationExitReasons)[number];
export type AutomationStepKind = (typeof automationStepKinds)[number];

export const MAX_AUTOMATIONS_PER_STORE = 100;
export const AUTOMATION_NAME_MAX = 80;

const automationNameSchema = z.string().trim().min(1).max(AUTOMATION_NAME_MAX);

const automationDraftSchema = z.strictObject({
  name: automationNameSchema,
  graph: automationGraphSchema,
});
export const createAutomationSchema = z.union([
  automationDraftSchema,
  z.strictObject({
    name: automationNameSchema,
    templateKey: z.enum(Object.keys(automationTemplates) as TemplateKey[]),
  }),
]);
export const changeAutomationSchema = automationDraftSchema
  .partial()
  .refine((input) => input.name !== undefined || input.graph !== undefined, 'Nothing to change');
export type AutomationTriggerPreview = {
  items: { id: string; contactId: string; occurredAt: string }[];
  // People with a matching event in the last 7 days; atLeast is true when the scan stopped early.
  lastSevenDays: { people: number; atLeast: boolean };
};

export type AutomationSendResults = {
  sent: number;
  delivered: number;
  read: number;
  tapped: number;
  // Orders whose last touch was this message, and what they paid.
  orders: number;
  revenuePoisha: number;
};

// Counts of people per step, over every version. Steps nobody reached are left out.
// splits holds, per random split step, the results of the messages each path's people got
// after the split, so the paths can be compared side by side.
export type AutomationStepStats = {
  steps: Record<string, { reached: number; skipped: number } & AutomationSendResults>;
  splits: Record<string, ({ path: number; people: number } & AutomationSendResults)[]>;
};

// Sends held by "Review before sending". Leaving runIds out means every held send.
export const automationReviewActionSchema = z.strictObject({
  runIds: z.array(z.uuid()).min(1).max(500).optional(),
});
export type AutomationReviewActionInput = z.infer<typeof automationReviewActionSchema>;
export type AutomationReviewList = {
  total: number;
  items: {
    runId: string;
    contactId: string;
    contactName: string | null;
    stepKey: string;
    heldAt: string;
    // The step's message as written, before dynamic fields are filled in.
    text: string;
  }[];
};
export type AutomationReviewResult = { count: number };

export const automationListQuerySchema = z.strictObject({
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export type CreateAutomationInput = z.infer<typeof createAutomationSchema>;
export type ChangeAutomationInput = z.infer<typeof changeAutomationSchema>;
export type AutomationListQuery = z.infer<typeof automationListQuerySchema>;

// graph is the draft; a published version keeps its own copy.
export type AutomationResponse = {
  id: string;
  name: string;
  status: AutomationStatus;
  pauseReason: AutomationPauseReason | null;
  templateKey: string | null;
  graph: AutomationGraph;
  publishedVersionId: string | null;
  createdAt: string;
  updatedAt: string;
};
export type AutomationVersionResponse = {
  id: string;
  version: number;
  isStopped: boolean;
  publishedAt: string;
};
export type AutomationDetailResponse = AutomationResponse & {
  versions: AutomationVersionResponse[];
  activeRuns: number;
};
export type AutomationListItem = AutomationResponse & {
  trigger: AutomationGraph['trigger']['key'];
  stepCount: number;
  channels: AutomationChannel[];
  enteredLast30Days: number;
  attributedRevenuePoisha: string;
};
export type AutomationListResponse = { items: AutomationListItem[]; nextCursor: string | null };
