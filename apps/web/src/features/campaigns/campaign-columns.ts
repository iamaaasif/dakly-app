// The columns the Columns picker can turn on or off. The name and the row actions always show.
export const campaignColumns = [
  'channel',
  'status',
  'date',
  'updatedBy',
  'sent',
  'clickRate',
  'openRate',
  'revenue',
] as const;
export type CampaignColumn = (typeof campaignColumns)[number];

export const campaignColumnLabels: Record<CampaignColumn, string> = {
  channel: 'Channel',
  status: 'Status',
  date: 'Date',
  updatedBy: 'Last updated by',
  sent: 'Sent',
  clickRate: 'Click rate',
  openRate: 'Open rate',
  revenue: 'Revenue',
};

// An absent `columns` address value means all of them; an empty one means none.
export function parseCampaignColumns(value: string | undefined): CampaignColumn[] {
  if (value === undefined) return [...campaignColumns];
  const chosen = value.split(',');
  return campaignColumns.filter((column) => chosen.includes(column));
}

export function campaignColumnsParam(columns: CampaignColumn[]): string | undefined {
  return columns.length === campaignColumns.length ? undefined : columns.join(',');
}
