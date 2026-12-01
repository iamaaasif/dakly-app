import {
  bodyOnlyTemplate,
  bodyVariableCount,
  type WhatsAppTemplate,
} from '@dakly/contracts/whatsapp-templates';

// Only an approved utility template may start a chat again; a marketing one needs a campaign.
export function sendableTemplates(templates: WhatsAppTemplate[]) {
  return templates.filter(
    (template) =>
      template.status === 'approved' &&
      template.category === 'utility' &&
      bodyOnlyTemplate(template) &&
      bodyVariableCount(template.body) !== 'invalid',
  );
}

export function previewTemplate(template: WhatsAppTemplate, values: string[]) {
  return template.body.replace(/\{\{(\d+)\}\}/g, (_, number: string) => {
    const value = values[Number(number) - 1]?.trim();
    return value || `{{${number}}}`;
  });
}
