import { z } from 'zod';

import { aiFeedbackFilters } from '@dakly/contracts/ai-feedback-filters';

import { agentTabs } from './agent-tabs';

export const agentViewSchema = z.object({
  tab: z.enum(agentTabs).default('knowledge'),
  // The Feedback tab shows the bad answers when this is absent.
  feedback: z.enum(aiFeedbackFilters).optional(),
});
