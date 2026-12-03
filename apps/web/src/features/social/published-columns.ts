export const publishedColumns = [
  'platform',
  'date',
  'reach',
  'reactions',
  'comments',
  'shares',
  'linkClicks',
  'orders',
] as const;
export type PublishedColumn = (typeof publishedColumns)[number];

export const publishedColumnLabels: Record<PublishedColumn, string> = {
  platform: 'Platform',
  date: 'Date',
  reach: 'Reach',
  reactions: 'Reactions',
  comments: 'Comments',
  shares: 'Shares',
  linkClicks: 'Link clicks',
  orders: 'Orders',
};

// An absent `columns` address value means all of them; an empty one means none.
export function parsePublishedColumns(value: string | null): PublishedColumn[] {
  if (value === null) return [...publishedColumns];
  const chosen = value.split(',');
  return publishedColumns.filter((column) => chosen.includes(column));
}

export function publishedColumnsParam(columns: PublishedColumn[]): string | null {
  return columns.length === publishedColumns.length ? null : columns.join(',');
}
