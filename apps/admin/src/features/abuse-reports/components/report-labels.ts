import type { AbuseReportResponse } from '@dakly/contracts/abuse-reports';

export const reportCategories = {
  spam: 'Spam',
  ignored_opt_out: 'Ignored opt-out',
  fraud: 'Fraud',
  prohibited_content: 'Prohibited content',
  other: 'Other',
} satisfies Record<AbuseReportResponse['category'], string>;

export const reportSources = {
  provider: 'Provider',
  customer: 'Customer',
  staff: 'Staff',
  system: 'System',
} satisfies Record<AbuseReportResponse['source'], string>;

export const reportStatuses = {
  open: 'Open',
  actioned: 'Action taken',
  dismissed: 'Dismissed',
} satisfies Record<AbuseReportResponse['status'], string>;
