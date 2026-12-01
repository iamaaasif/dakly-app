import type { WhatsappCampaignVariable } from '@dakly/contracts/campaigns';

// Meta refuses a value with a line break, a tab or four spaces in a row.
function cleanParameter(value: string): string {
  return value
    .replace(/\s*[\n\t]+\s*/g, ' ')
    .replace(/ {4,}/g, '   ')
    .trim();
}

// One value for each {{n}} of the template body, in order. A contact with no name gets the
// owner's fallback word, so a greeting never reads "Hello ,".
export function bodyParameters(
  variables: WhatsappCampaignVariable[],
  contactName: string | null,
): string[] {
  const firstName = contactName?.trim().split(/\s+/)[0];
  return variables.map((variable) =>
    cleanParameter(variable.kind === 'text' ? variable.text : firstName || variable.fallback),
  );
}

// The words the chat shows for a message that went out as a template.
export function renderTemplateBody(body: string, parameters: string[]): string {
  return body.replace(
    /\{\{(\d+)\}\}/g,
    (_match, number: string) => parameters[Number(number) - 1] ?? '',
  );
}

// A Bangladesh mobile number saved as 01712345678 is 8801712345678 to WhatsApp.
export function toWhatsAppId(whatsappPhone: string): string {
  return `88${whatsappPhone}`;
}
