'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { MessageSquare } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import { FormProvider, useForm, useFormContext } from 'react-hook-form';
import type { z } from 'zod';

import { campaignDetailsSchema, type CampaignResponse } from '@dakly/contracts/campaigns';
import { formatCount } from '@dakly/contracts/money';
import { Badge } from '@dakly/ui/badge';
import { Button } from '@dakly/ui/button';
import { FormField } from '@dakly/ui/form-field';
import { Input } from '@dakly/ui/input';

import { useChannelReach } from '../api/campaign-channel-reach';
import { useMessengerPages } from '../api/campaign-pages';
import { useStartingText } from '../api/get-starting-text';
import { useSaveCampaign } from '../api/save-campaign';
import {
  campaignChannelLabels,
  campaignGoalLabels,
  campaignStatusColors,
  campaignStatusLabels,
} from '../campaign-labels';
import { CampaignChannelCards } from './campaign-channel-cards';
import { CampaignGoalCards } from './campaign-goal-cards';
import { CampaignPageHeader } from './campaign-page-header';
import { formatDateTime } from '@/lib/format-date';
import { smsAvailable } from '@/lib/messaging-channels';
import { useSessionContext } from '@/lib/session-context';

// A campaign uses one channel, so the other two drafts never need to load.
const MessengerDraft = dynamic(() => import('./messenger-draft').then((m) => m.MessengerDraft));
const SmsDraft = dynamic(() => import('./sms-draft').then((m) => m.SmsDraft));
const WhatsAppDraft = dynamic(() => import('./whatsapp-draft').then((m) => m.WhatsAppDraft));

const detailsSchema = campaignDetailsSchema;
type DetailsInput = z.input<typeof detailsSchema>;
type Details = z.output<typeof detailsSchema>;

export function CampaignBuilder({
  campaign,
  startingSegmentId,
  startingPieceId,
  startingSchedule,
}: {
  campaign?: CampaignResponse;
  startingSegmentId?: string;
  startingPieceId?: string;
  startingSchedule?: string;
}) {
  const { data } = useSessionContext();
  const contextTag = data?.contextTag;
  const canEdit = data?.currentStore?.canEditCampaigns;
  if (!campaign)
    return canEdit ? (
      <NewCampaignBuilder
        key={contextTag}
        startingSegmentId={startingSegmentId}
        startingPieceId={startingPieceId}
        startingSchedule={startingSchedule}
      />
    ) : null;
  const smsDraftUnavailable = unavailableSmsDraft(campaign);
  const editable = canEdit && campaign.status === 'draft' && !smsDraftUnavailable;
  return (
    <main className="mx-auto max-w-[66rem] space-y-6 p-6 md:p-8">
      {editable ? (
        <DraftEditor key={contextTag} campaign={campaign} />
      ) : (
        <>
          <CampaignPageHeader title={campaign.name} subtitle="Campaign summary" />
          {smsDraftUnavailable ? <p>SMS campaigns are coming soon.</p> : null}
          <CampaignSummary campaign={campaign} />
        </>
      )}
    </main>
  );
}

function unavailableSmsDraft(campaign: CampaignResponse) {
  return campaign.status === 'draft' && campaign.channel === 'sms' && !smsAvailable;
}

function DraftEditor({ campaign }: { campaign: CampaignResponse }) {
  const pages = useMessengerPages();
  if (campaign.channel === 'sms') return <SmsDraft campaign={campaign} />;
  if (campaign.channel === 'whatsapp') return <WhatsAppDraft campaign={campaign} />;
  if (pages.isPending) return <p role="status">Loading…</p>;
  if (pages.isError) return <p role="alert">Your Facebook Pages could not load. Try again soon.</p>;
  return <MessengerDraft pages={pages.data} campaign={campaign} />;
}

type NewCampaignStep = 'start' | 'details' | 'whatsapp' | 'messenger' | 'channels';
// The steps that ask for a name and goal, and the channel each one creates.
const detailsChannels: Partial<Record<NewCampaignStep, 'sms' | 'whatsapp'>> = {
  details: 'sms',
  whatsapp: 'whatsapp',
};

const newCampaignSubtitle = 'AI campaign builder · nothing is sent until you approve';

function NewCampaignBuilder({
  startingSegmentId,
  startingPieceId,
  startingSchedule,
}: {
  startingSegmentId?: string;
  startingPieceId?: string;
  startingSchedule?: string;
}) {
  const [step, setStep] = useState<NewCampaignStep>('start');
  const detailsChannel = detailsChannels[step];
  const pages = useMessengerPages().data ?? [];
  const reach = useChannelReach();
  const startingText = useStartingText(startingPieceId);
  if (startingPieceId && startingText.isPending) return <p role="status">Loading…</p>;
  return (
    <main className="mx-auto max-w-[66rem] space-y-6 p-6 md:p-8">
      {detailsChannel && (
        <CampaignDetailsForm
          channel={detailsChannel}
          startingSegmentId={startingSegmentId}
          startingText={startingText.data}
          startingSchedule={startingSchedule}
          onBack={() => setStep('channels')}
        />
      )}
      {step === 'messenger' && (
        <MessengerDraft
          pages={pages}
          startingSegmentId={startingSegmentId}
          startingText={startingText.data}
          startingSchedule={startingSchedule}
          onBack={() => setStep('channels')}
        />
      )}
      {!detailsChannel && step !== 'messenger' && (
        <>
          <CampaignPageHeader title="Choose campaign type" subtitle={newCampaignSubtitle} />
          {startingPieceId && <StartingTextNote failed={startingText.isError} />}
          {startingSchedule && (
            <p className="text-sm text-text-muted">
              Suggested send time{' '}
              <time dateTime={startingSchedule}>{formatDateTime(startingSchedule)}</time>
            </p>
          )}
          <CampaignChannelCards
            reach={reach.data}
            focusSms={step === 'channels'}
            hasMessengerPage={pages.length > 0}
            onChooseSms={() => setStep('details')}
            onChooseWhatsApp={() => setStep('whatsapp')}
            onChooseMessenger={() => setStep('messenger')}
          />
        </>
      )}
    </main>
  );
}

function StartingTextNote({ failed }: { failed: boolean }) {
  return failed ? (
    <p role="alert" className="text-danger">
      Your saved writing could not load. Write the message in the campaign instead.
    </p>
  ) : (
    <p role="status" className="text-text-muted">
      Your saved writing will be the message. You can change it before you send.
    </p>
  );
}

function useCampaignDetailsForm(
  channel: 'sms' | 'whatsapp',
  {
    startingSegmentId,
    startingText,
    startingSchedule,
  }: {
    startingSegmentId?: string;
    startingText?: string;
    startingSchedule?: string;
  },
) {
  const save = useSaveCampaign();
  const router = useRouter();
  const form = useForm<DetailsInput, unknown, Details>({
    resolver: zodResolver(detailsSchema, {
      error: (issue) =>
        issue.path?.[0] === 'name' && issue.code === 'too_small'
          ? 'Enter a campaign name.'
          : undefined,
    }),
    defaultValues: { name: '', goal: null },
  });
  const submit = form.handleSubmit((input) =>
    save.mutate(
      {
        input: {
          ...input,
          ...(startingSegmentId && { includeSegmentIds: [startingSegmentId] }),
          ...(channel === 'whatsapp'
            ? { channel, ...(startingSchedule && { scheduledFor: startingSchedule }) }
            : { channel, ...(startingText && { content: { text: startingText } }) }),
        },
      },
      { onSuccess: (saved) => router.replace(`/campaigns/${saved.id}`) },
    ),
  );
  return { form, submit, save, opening: save.isSuccess };
}

function CampaignDetailsForm({
  channel,
  onBack,
  startingSegmentId,
  startingText,
  startingSchedule,
}: {
  channel: 'sms' | 'whatsapp';
  onBack: () => void;
  startingSegmentId?: string;
  startingText?: string;
  startingSchedule?: string;
}) {
  const formId = useId();
  const { form, submit, save, opening } = useCampaignDetailsForm(channel, {
    startingSegmentId,
    startingText,
    startingSchedule,
  });
  const busy = save.isPending || opening;
  return (
    <>
      <CampaignPageHeader
        title="New campaign"
        subtitle={newCampaignSubtitle}
        onBack={onBack}
        backDisabled={busy}
        action={
          <Button
            type="submit"
            form={formId}
            variant="secondary"
            loading={save.isPending}
            disabled={opening}
          >
            Save draft
          </Button>
        }
      />
      <FormProvider {...form}>
        <form
          id={formId}
          onSubmit={submit}
          className="max-w-xl space-y-4 rounded-lg border border-border bg-surface p-5"
        >
          <fieldset className="min-w-0 space-y-4" disabled={busy}>
            <CampaignFields channel={channel} />
          </fieldset>
          {save.error && (
            <p role="alert" className="text-danger">
              {save.error.message}
            </p>
          )}
          {opening && <p role="status">Opening draft…</p>}
        </form>
      </FormProvider>
    </>
  );
}

function CampaignFields({ channel }: { channel: 'sms' | 'whatsapp' }) {
  const { register } = useFormContext<DetailsInput>();
  return (
    <>
      <div className="space-y-2">
        <span className="inline-flex size-10 items-center justify-center rounded-md bg-primary-soft text-action">
          <MessageSquare aria-hidden="true" size={20} strokeWidth={1.75} />
        </span>
        <h2 className="text-md font-semibold">{campaignChannelLabels[channel]}</h2>
        <p className="text-text-muted">
          {channel === 'sms'
            ? 'Send a short text to customers who agreed to receive SMS.'
            : 'Send a Meta-approved template to customers who agreed to WhatsApp messages. You pick the template next.'}
        </p>
      </div>
      <FormField name="name" label="Campaign name">
        {(control) => (
          <Input
            {...control}
            {...register('name', { setValueAs: (value: string) => value.trim() })}
            aria-required="true"
            autoFocus
          />
        )}
      </FormField>
      <CampaignGoalCards />
    </>
  );
}

function CampaignSummary({ campaign }: { campaign: CampaignResponse }) {
  return (
    <section
      aria-label="Saved campaign"
      className="max-w-xl space-y-4 rounded-lg border border-border bg-surface p-5"
    >
      <Badge variant={campaignStatusColors[campaign.status]}>
        {campaignStatusLabels[campaign.status]}
      </Badge>
      {campaign.approval && (
        <p role="status">
          Checking who can get this message: {formatCount(campaign.approval.checked)} of up to{' '}
          {formatCount(campaign.approval.estimatedTotal)} people so far. Nothing is sent until the
          check finishes.
        </p>
      )}
      <dl className="space-y-3">
        <div>
          <dt className="text-sm text-text-muted">Channel</dt>
          <dd>{campaignChannelLabels[campaign.channel]}</dd>
        </div>
        {campaign.goal && (
          <div>
            <dt className="text-sm text-text-muted">Goal</dt>
            <dd>{campaignGoalLabels[campaign.goal]}</dd>
          </div>
        )}
        {campaign.scheduledFor && (
          <div>
            <dt className="text-sm text-text-muted">Scheduled time</dt>
            <dd>
              <time dateTime={campaign.scheduledFor}>{formatDateTime(campaign.scheduledFor)}</time>
            </dd>
          </div>
        )}
        {'text' in campaign.content && campaign.content.text && (
          <div>
            <dt className="text-sm text-text-muted">Message</dt>
            <dd className="break-words whitespace-pre-wrap">{campaign.content.text}</dd>
          </div>
        )}
      </dl>
    </section>
  );
}
