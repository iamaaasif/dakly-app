import type { aiFeedbackFilters } from '@dakly/contracts/ai-feedback-filters';

// The order follows the design.
export const agentTabs = ['knowledge', 'settings', 'feedback', 'ads', 'test', 'go-live'] as const;
export type AgentTab = (typeof agentTabs)[number];

export type AgentView = { tab: AgentTab; feedback?: (typeof aiFeedbackFilters)[number] };

export function agentHref(view: Partial<AgentView>) {
  const params = new URLSearchParams();
  if (view.tab && view.tab !== 'knowledge') params.set('tab', view.tab);
  if (view.tab === 'feedback' && view.feedback) params.set('feedback', view.feedback);
  const search = params.toString();
  return search ? `/ai-agent?${search}` : '/ai-agent';
}

export const knowledgeNewHref = '/ai-agent/knowledge/new';
export const knowledgeEditHref = (id: string) => `/ai-agent/knowledge/${id}`;
