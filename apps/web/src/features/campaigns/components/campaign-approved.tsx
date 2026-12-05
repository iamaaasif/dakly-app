'use client';

import { Check } from 'lucide-react';
import Link from 'next/link';

import type { CampaignResponse } from '@dakly/contracts/campaigns';
import { formatCount } from '@dakly/contracts/money';
import { buttonVariants } from '@dakly/ui/button';

import { useCampaign } from '../api/get-campaign';
import {
  approvalFailureText,
  campaignChannelLabels,
  campaignStatusLabels,
} from '../campaign-labels';
import { CampaignLoading } from './campaign-loading';
import { formatDateTime } from '@/lib/format-date';

export function CampaignApproved({ campaignId }: { campaignId: string }) {
  const campaign = useCampaign(campaignId);
  if (campaign.isPending) return <CampaignLoading />;
  if (campaign.isError || !campaign.data)
    return (
      <p role="alert" className="p-6">
        This campaign could not be loaded.
      </p>
    );
  const { title, body, failed } = wordsFor(campaign.data);
  return (
    <main className="mx-auto max-w-[66rem] p-6 md:p-8">
      <section
        aria-labelledby="approved-title"
        className="flex flex-col items-center gap-3 rounded-lg border border-border bg-surface px-6 py-10 text-center"
      >
        {!failed && (
          <span
            aria-hidden="true"
            className="inline-flex size-12 items-center justify-center rounded-full bg-action text-on-primary"
          >
            <Check size={22} strokeWidth={2} />
          </span>
        )}
        <h1 id="approved-title" className="text-md font-bold">
          {title}
        </h1>
        <p role={failed ? 'alert' : 'status'} className="max-w-xl text-sm text-text-muted">
          {body}
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          {failed ? (
            <Link href={`/campaigns/${campaignId}?step=schedule`} className={buttonVariants()}>
              Open the campaign
            </Link>
          ) : (
            <Link href="/campaigns" className={buttonVariants()}>
              View campaigns
            </Link>
          )}
          <Link href="/dashboard" className={buttonVariants({ variant: 'secondary' })}>
            Back to dashboard
          </Link>
        </div>
      </section>
    </main>
  );
}

type Words = { title: string; body: string; failed?: boolean };

// The audience check runs after Approve, so this screen starts as "checking" and follows the
// campaign until it is scheduled, sending, or sent back to a draft.
function wordsFor(campaign: CampaignResponse): Words {
  if (campaign.status === 'approving') return checkingWords(campaign);
  if (campaign.status === 'draft') return draftWords(campaign);
  if (campaign.status === 'scheduled' || campaign.status === 'sending')
    return goingOutWords(campaign);
  return {
    title: `Your campaign is ${campaignStatusLabels[campaign.status].toLowerCase()}`,
    body: 'Open the campaign to see its results.',
  };
}

function checkingWords({ approval }: CampaignResponse): Words {
  const { checked = 0, estimatedTotal = 0 } = approval ?? {};
  return {
    title: 'Checking who can get your campaign',
    body: `Checked ${formatCount(checked)} of about ${formatCount(estimatedTotal)} people. Nothing is sent until the check finishes.`,
  };
}

function draftWords({ approvalFailureCode }: CampaignResponse): Words {
  return {
    title: 'Your campaign was not approved',
    body: approvalFailureCode
      ? approvalFailureText[approvalFailureCode]
      : 'The campaign is a draft again. Open it to review and approve it.',
    failed: true,
  };
}

function goingOutWords(campaign: CampaignResponse): Words {
  const people = `${formatCount(campaign.counts.recipients)} customers will get it on ${campaignChannelLabels[campaign.channel]}`;
  const { scheduledFor } = campaign;
  if (scheduledFor && new Date(scheduledFor).getTime() > Date.now())
    return {
      title: 'Your campaign is scheduled',
      body: `${people}, ${formatDateTime(scheduledFor)}. You can edit or cancel it until 5 minutes before then.`,
    };
  return {
    title: 'Your campaign is on its way',
    body: `${people}. Sending starts within a few minutes.`,
  };
}
