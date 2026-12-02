import type { WhatsAppTemplate } from '@dakly/contracts/whatsapp-templates';

type Status = WhatsAppTemplate['status'];

export const statusLabels: Record<
  Status,
  { label: string; variant: 'success' | 'warning' | 'danger' | 'neutral' }
> = {
  draft: { label: 'Draft', variant: 'neutral' },
  pending: { label: 'In review', variant: 'warning' },
  approved: { label: 'Approved', variant: 'success' },
  rejected: { label: 'Rejected', variant: 'danger' },
  paused: { label: 'Paused', variant: 'warning' },
  disabled: { label: 'Disabled', variant: 'neutral' },
};

export const categoryLabels: Record<WhatsAppTemplate['category'], string> = {
  marketing: 'Marketing',
  utility: 'Utility',
  authentication: 'Authentication',
};

export function languageLabel(code: string): string {
  if (code === 'bn') return 'Bangla';
  return code.startsWith('en') ? 'English' : code;
}

// The preview shows the examples the shop typed in place of {{1}}, {{2}}.
export function fillExamples(body: string, examples: string[]): string {
  return body.replace(
    /\{\{(\d+)\}\}/g,
    (match, number: string) => examples[Number(number) - 1] || match,
  );
}
