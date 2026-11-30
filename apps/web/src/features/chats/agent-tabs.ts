import { z } from 'zod';

import { aiFeedbackFilters } from '@dakly/contracts/ai-feedback';

// The order follows the design.
export const agentTabs = ['knowledge', 'settings', 'feedback', 'ads', 'test', 'go-live'] as const;
export type AgentTab = (typeof agentTabs)[number];

export const agentViewSchema = z.object({
  tab: z.enum(agentTabs).default('knowledge'),
  // The Feedback tab shows the bad answers when this is absent.
  feedback: z.enum(aiFeedbackFilters).optional(),
});
export type AgentView = z.infer<typeof agentViewSchema>;

export function agentHref(view: Partial<AgentView>) {
  const params = new URLSearchParams();
  if (view.tab && view.tab !== 'knowledge') params.set('tab', view.tab);
  if (view.tab === 'feedback' && view.feedback) params.set('feedback', view.feedback);
  const search = params.toString();
  return search ? `/ai-agent?${search}` : '/ai-agent';
}

export const knowledgeNewHref = '/ai-agent/knowledge/new';
export const knowledgeEditHref = (id: string) => `/ai-agent/knowledge/${id}`;
