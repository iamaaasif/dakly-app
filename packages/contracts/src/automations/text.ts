import type { AutomationStep } from './graph';

// Fields a workflow message can name. Only workflows started by an order have them; CAMP-14 adds
// the customer fields to the same renderer.
export const orderTextFields = ['order_number', 'order_total', 'confirm_link'] as const;
type OrderTextField = (typeof orderTextFields)[number];

export const backInStockProductField = '{back_in_stock_product}';
export const restockMarketingMessage =
  'Use a separate marketing message for back-in-stock recommendations.';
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

const FIELD = /\{(\w+)\}/g;

function isOrderField(name: string): name is OrderTextField {
  return (orderTextFields as readonly string[]).includes(name);
}

export function usesOrderFields(text: string): boolean {
  return [...text.matchAll(FIELD)].some(([, name]) => isOrderField(name ?? ''));
}

// A confirm link only means something while the order waits in To confirm.
export function usesConfirmLink(text: string): boolean {
  return [...text.matchAll(FIELD)].some(([, name]) => name === 'confirm_link');
}

export function renderOrderFields(text: string, values: Record<OrderTextField, string>): string {
  return text.replace(FIELD, (field, name: string) => (isOrderField(name) ? values[name] : field));
}
