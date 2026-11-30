import { campaignListQuerySchema, type CampaignListQuery } from '@dakly/contracts/campaigns';

import { campaignListHref } from './api/campaigns';
import {
  type CampaignColumn,
  campaignColumnsParam,
  parseCampaignColumns,
} from './campaign-columns';

const defaultLimit = 50;

// `columns` is a view choice, so it stays out of the list query the server validates.
export function parseCampaignsAddress(raw: Record<string, string | string[] | undefined>) {
  const { columns, ...filters } = raw;
  const parsed = campaignListQuerySchema.safeParse(filters);
  if (!parsed.success) return undefined;
  return {
    query: parsed.data,
    columns: parseCampaignColumns(typeof columns === 'string' ? columns : undefined),
  };
}

export type CampaignsScreenState = NonNullable<ReturnType<typeof parseCampaignsAddress>>;

// A filter change starts from the first page, so the cursor is dropped unless the change names one.
export function campaignsHref(
  query: CampaignListQuery,
  columns: CampaignColumn[],
  change: Partial<CampaignListQuery> = {},
) {
  const next = { ...query, cursor: undefined, ...change };
  const href = campaignListHref({
    ...next,
    limit: next.limit === defaultLimit ? undefined : next.limit,
  });
  const param = campaignColumnsParam(columns);
  if (param === undefined) return href;
  return `${href}${href.includes('?') ? '&' : '?'}columns=${encodeURIComponent(param)}`;
}
