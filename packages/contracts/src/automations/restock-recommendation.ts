import type { AutomationStep } from './graph';
import { backInStockProductField, restockMarketingMessage } from './text';

type SendMessage = Extract<AutomationStep, { kind: 'send' }>['message'];

export function usesBackInStockProduct({ text, messengerText, whatsappTemplate }: SendMessage) {
  return [text, messengerText, ...(whatsappTemplate?.variables ?? [])].some((value) =>
    value?.includes(backInStockProductField),
  );
}

export function restockCategoryProblem(step: AutomationStep): string | undefined {
  if (step.kind === 'send' && step.category !== 'marketing' && usesBackInStockProduct(step.message))
    return restockMarketingMessage;
}
