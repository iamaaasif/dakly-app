'use client';
import Link from 'next/link';
import { type ReactNode, useState } from 'react';

import type { CampaignResponse } from '@dakly/contracts/campaigns';
import { Badge } from '@dakly/ui/badge';
import { Checkbox } from '@dakly/ui/checkbox';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@dakly/ui/table';

import { type CampaignColumn, campaignColumnLabels } from '../campaign-columns';
import {
  campaignChannelPillLabels,
  campaignStatusColors,
  campaignStatusLabel,
} from '../campaign-labels';
import { campaignAudience, campaignDate, campaignMetrics } from '../campaign-metrics';
import { CampaignRowActions } from './campaign-row-actions';
import { formatDateAtTime } from '@/lib/format-date';

type CampaignTableProps = {
  campaigns: CampaignResponse[];
  columns: CampaignColumn[];
  canEdit: boolean;
};

const headClass =
  'px-2 text-xs font-semibold tracking-wide whitespace-nowrap text-text-muted uppercase';

export function CampaignTable({ campaigns, columns, canEdit }: CampaignTableProps) {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  // Ids left over from an earlier page, tab or filter are not in view, so they do not count.
  const selected = new Set(campaigns.filter(({ id }) => chosen.has(id)).map(({ id }) => id));
  const toggle = (id: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(id);
    else next.delete(id);
    setChosen(next);
  };
  return (
    <>
      <ul aria-label="Campaigns" className="divide-y divide-border md:hidden">
        {campaigns.map((campaign) => (
          <CampaignCard key={campaign.id} campaign={campaign} canEdit={canEdit} />
        ))}
      </ul>
      <div className="hidden md:block">
        <Table aria-label="Campaigns" bare className="text-sm">
          <CampaignTableHead
            columns={columns}
            selectAll={selectAllState(campaigns, selected)}
            onSelectAll={(on) => setChosen(on ? new Set(campaigns.map(({ id }) => id)) : new Set())}
          />
          <TableBody>
            {campaigns.map((campaign) => (
              <CampaignTableRow
                key={campaign.id}
                campaign={campaign}
                columns={columns}
                canEdit={canEdit}
                selected={selected.has(campaign.id)}
                onToggle={(on) => toggle(campaign.id, on)}
              />
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

function selectAllState(campaigns: CampaignResponse[], selected: ReadonlySet<string>) {
  if (!campaigns.length) return false;
  if (campaigns.every(({ id }) => selected.has(id))) return true;
  return selected.size ? 'indeterminate' : false;
}

function CampaignTableHead({
  columns,
  selectAll,
  onSelectAll,
}: {
  columns: CampaignColumn[];
  selectAll: boolean | 'indeterminate';
  onSelectAll: (on: boolean) => void;
}) {
  return (
    <TableHeader className="bg-surface-muted">
      <TableRow className="hover:bg-transparent">
        <TableHead className="w-10 pr-0 pl-4">
          <Checkbox
            aria-label="Select all campaigns on this page"
            checked={selectAll}
            onCheckedChange={(on) => onSelectAll(on === true)}
          />
        </TableHead>
        <TableHead className={headClass}>Campaign name</TableHead>
        {columns.map((column) => (
          <TableHead key={column} className={headClass}>
            {campaignColumnLabels[column]}
          </TableHead>
        ))}
        <TableHead className={`${headClass} sticky right-0 bg-surface-muted text-right`}>
          Actions
        </TableHead>
      </TableRow>
    </TableHeader>
  );
}

function CampaignTableRow({
  campaign,
  columns,
  canEdit,
  selected,
  onToggle,
}: Omit<CampaignTableProps, 'campaigns'> & {
  campaign: CampaignResponse;
  selected: boolean;
  onToggle: (on: boolean) => void;
}) {
  return (
    <TableRow
      data-state={selected ? 'selected' : undefined}
      className="bg-surface data-[state=selected]:bg-primary-soft"
    >
      <TableCell className="w-10 pr-0 pl-4">
        <Checkbox
          aria-label={`Select ${campaign.name}`}
          checked={selected}
          onCheckedChange={(on) => onToggle(on === true)}
        />
      </TableCell>
      <TableCell className="min-w-40 px-2 whitespace-normal">
        <CampaignName campaign={campaign} />
      </TableCell>
      {columns.map((column) => (
        <TableCell key={column} className="px-2 whitespace-nowrap">
          <ColumnValue campaign={campaign} column={column} />
        </TableCell>
      ))}
      <TableCell className="sticky right-0 bg-inherit px-2">
        <CampaignRowActions campaign={campaign} canEdit={canEdit} />
      </TableCell>
    </TableRow>
  );
}

function CampaignName({ campaign }: { campaign: CampaignResponse }) {
  return (
    <>
      <Link
        href={`/campaigns/${campaign.id}`}
        className="inline-flex min-h-10 items-center text-base font-semibold wrap-anywhere text-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus md:min-h-6 md:text-sm"
      >
        {campaign.name}
      </Link>
      <p className="text-sm text-text-muted md:text-xs">
        {campaignChannelPillLabels[campaign.channel]} · {campaignAudience(campaign)}
      </p>
    </>
  );
}

function CampaignCard({ campaign, canEdit }: { campaign: CampaignResponse; canEdit: boolean }) {
  const metrics = campaignMetrics(campaign);
  const rows = [
    ['Sent', metrics.sent],
    ['Click rate', metrics.clickRate],
    ['Open rate', metrics.openRate],
    ['Revenue', metrics.revenue],
    ['Orders', metrics.orders],
  ] as const;
  return (
    <li className="space-y-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <CampaignName campaign={campaign} />
        </div>
        <CampaignRowActions campaign={campaign} canEdit={canEdit} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <ChannelPill campaign={campaign} />
        <StatusPill campaign={campaign} />
        <time dateTime={campaignDate(campaign)} className="text-sm text-text-muted">
          {formatDateAtTime(campaignDate(campaign))}
        </time>
      </div>
      <dl className="grid grid-cols-2 gap-2 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-2">
            <dt className="text-text-muted">{label}</dt>
            <dd className="tabular-nums">{value ?? <NoValue />}</dd>
          </div>
        ))}
      </dl>
      {campaign.updatedByName ? (
        <p className="text-sm text-text-muted">Last updated by {campaign.updatedByName}</p>
      ) : null}
    </li>
  );
}

function ChannelPill({ campaign }: { campaign: CampaignResponse }) {
  return (
    <span className="inline-flex min-h-6 items-center rounded-full border border-text px-3 text-xs font-medium whitespace-nowrap text-text">
      {campaignChannelPillLabels[campaign.channel]}
    </span>
  );
}

function StatusPill({ campaign }: { campaign: CampaignResponse }) {
  return (
    <Badge variant={campaignStatusColors[campaign.status]}>{campaignStatusLabel(campaign)}</Badge>
  );
}

function NoValue() {
  return (
    <>
      <span className="sr-only">Unavailable</span>
      <span aria-hidden="true">-</span>
    </>
  );
}

function ColumnValue({
  campaign,
  column,
}: {
  campaign: CampaignResponse;
  column: CampaignColumn;
}): ReactNode {
  const metrics = campaignMetrics(campaign);
  switch (column) {
    case 'channel':
      return <ChannelPill campaign={campaign} />;
    case 'status':
      return <StatusPill campaign={campaign} />;
    case 'date':
      return (
        <time dateTime={campaignDate(campaign)}>{formatDateAtTime(campaignDate(campaign))}</time>
      );
    case 'updatedBy':
      return campaign.updatedByName ?? <NoValue />;
    default:
      return metrics[column] ?? <NoValue />;
  }
}
