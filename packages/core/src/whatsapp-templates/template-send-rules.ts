import type { TemplateComponents } from './whatsapp-templates.repository';

type SendableTemplateRow = {
  name: string;
  status: string;
  category: 'marketing' | 'utility' | 'authentication';
  metaTemplateId: string | null;
  components: TemplateComponents;
};

// Meta numbers a body's variables {{1}}, {{2}} and so on, so the highest number is the count.
export function countTemplateVariables(text: string): number {
  return Math.max(0, ...[...text.matchAll(/\{\{(\d+)\}\}/g)].map(([, number]) => Number(number)));
}

export function renderTemplateBody(body: string, values: string[]): string {
  return body.replace(
    /\{\{(\d+)\}\}/g,
    (field, number: string) => values[Number(number) - 1] ?? field,
  );
}

function hasUnfillableParts({ components }: SendableTemplateRow): boolean {
  return (
    components.hasMediaHeader ||
    countTemplateVariables(components.headerText ?? '') > 0 ||
    components.buttons.some((button) => button.type === 'url' && button.url.includes('{{'))
  );
}

// Why a workflow cannot send this template, in words the shop owner can act on; undefined when
// it can. Authentication templates carry one-time codes and are not for workflows.
export function templateSendProblem(
  template: SendableTemplateRow,
  {
    stepCategory,
    variableCount,
  }: { stepCategory: 'transactional' | 'marketing'; variableCount: number },
): string | undefined {
  const { name, components } = template;
  if (template.status !== 'approved' || !template.metaTemplateId)
    return `The WhatsApp template ${name} is not approved by Meta`;
  if (template.category === 'authentication')
    return `The WhatsApp template ${name} is a login code template and cannot be used in a workflow`;
  // A marketing template under a transactional step would skip the consent check.
  if (template.category === 'marketing' && stepCategory !== 'marketing')
    return `The WhatsApp template ${name} is a marketing template, so the step must be marketing too`;
  if (hasUnfillableParts(template))
    return `The WhatsApp template ${name} has an image header or a link with a variable, which workflows cannot fill yet`;
  const needed = countTemplateVariables(components.body);
  if (needed !== variableCount)
    return `The WhatsApp template ${name} needs ${needed} variables and the step gives ${variableCount}`;
  return undefined;
}
