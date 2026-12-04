import type { AutomationGraph, AutomationStep } from '@dakly/contracts/automations/graph';

import { automationError } from './automations.errors';

export function checkReplyButtons(
  graph: AutomationGraph,
  key: string,
  step: Extract<AutomationStep, { kind: 'condition' }>,
) {
  for (const { condition } of step.paths) {
    if (condition.kind !== 'replied' || !condition.buttonKeys.length) continue;
    const send = graph.steps[condition.stepKey];
    if (
      send?.kind !== 'send' ||
      !send.channels.includes('messenger') ||
      !condition.buttonKeys.every((key) =>
        send.message.buttons.some((button) => button.key === key),
      )
    )
      throw automationError('AUTOMATION_REPLY_BUTTON_UNAVAILABLE', [
        { path: `steps.${key}`, message: 'Choose buttons on the referenced Messenger send' },
      ]);
  }
}
