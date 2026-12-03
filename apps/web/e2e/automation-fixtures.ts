import type { AutomationGraph } from '@dakly/contracts/automations/graph';
import { automationTemplates } from '@dakly/contracts/automations/templates';

export function messengerWelcomeGraph(): AutomationGraph {
  const graph = automationTemplates.welcome_new_subscriber.graph;
  const welcome = graph.steps.welcome;
  if (welcome.kind !== 'send') throw new Error('Expected a welcome send step');
  return { ...graph, steps: { ...graph.steps, welcome: { ...welcome, channels: ['messenger'] } } };
}
