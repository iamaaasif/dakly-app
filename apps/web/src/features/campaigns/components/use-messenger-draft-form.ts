import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import {
  campaignAudienceSchema,
  campaignDetailsSchema,
  messengerCampaignContentSchema,
  type CampaignResponse,
  type MessengerCampaignContent,
} from '@dakly/contracts/campaigns';
import type { ChannelConnection } from '@dakly/contracts/channels';

import { useSaveCampaign } from '../api/save-campaign';
import { scheduledForOf, scheduleSchema, scheduleValuesOf } from './campaign-schedule';
import { audienceValuesOf, changedAudience, noAudience } from './changed-audience';

const draftSchema = campaignDetailsSchema.extend(campaignAudienceSchema.shape).extend({
  channelConnectionId: z.uuid('Choose a Facebook Page.'),
  content: messengerCampaignContentSchema,
  schedule: scheduleSchema,
});
export type DraftInput = z.input<typeof draftSchema>;
type Draft = z.output<typeof draftSchema>;

const emptyContent: MessengerCampaignContent = { text: '', imageUrl: null, buttons: [] };
export const selectClass =
  'min-h-10 w-full rounded-md border border-input-border bg-surface px-3 text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';

function valuesOf(campaign: CampaignResponse, pageId: string): DraftInput {
  return {
    name: campaign.name,
    goal: campaign.goal,
    ...audienceValuesOf(campaign),
    channelConnectionId: pageId,
    content: messengerCampaignContentSchema.parse(campaign.content),
    schedule: scheduleValuesOf(campaign.scheduledFor),
  };
}

// A Page disconnected since the last save is no longer a choice, so the shop picks another.
function startingValues(pages: ChannelConnection[], campaign?: CampaignResponse): DraftInput {
  if (!campaign)
    return {
      name: '',
      goal: null,
      ...noAudience,
      channelConnectionId: pages[0]?.id ?? '',
      content: emptyContent,
      schedule: scheduleValuesOf(null),
    };
  const kept = pages.some(({ id }) => id === campaign.channelConnectionId);
  return valuesOf(campaign, kept ? (campaign.channelConnectionId ?? '') : '');
}

function errorMessage(issue: { path?: PropertyKey[]; code: string }) {
  if (issue.code !== 'too_small') return undefined;
  if (issue.path?.[0] === 'name') return 'Enter a campaign name.';
  return issue.path?.includes('buttons') ? 'Enter the button text.' : undefined;
}

// The segment is set when Send campaign on the customer list opened the builder.
function newDraftInput(
  input: DraftInput,
  { startingSegmentId, startingText, startingSchedule }: MessengerDraftOptions,
) {
  const { name, goal, channelConnectionId } = input;
  return {
    name,
    goal,
    channel: 'messenger',
    channelConnectionId,
    ...(startingSegmentId && { includeSegmentIds: [startingSegmentId] }),
    ...(startingSchedule && { scheduledFor: startingSchedule }),
    ...(startingText && { content: { text: startingText, imageUrl: null, buttons: [] } }),
  } as const;
}

type MessengerDraftOptions = {
  onSaved?: () => void;
  startingSegmentId?: string;
  startingText?: string;
  startingSchedule?: string;
};

export function useMessengerDraftForm(
  pages: ChannelConnection[],
  campaign?: CampaignResponse,
  options: MessengerDraftOptions = {},
) {
  const { onSaved } = options;
  const save = useSaveCampaign();
  const router = useRouter();
  const form = useForm<DraftInput, unknown, Draft>({
    resolver: zodResolver(draftSchema, { error: errorMessage }),
    defaultValues: startingValues(pages, campaign),
  });
  const { dirtyFields, isDirty } = form.formState;
  // Continue saves what changed, then moves on; Save draft saves and stays.
  const saveThen = (afterSave?: () => void) =>
    form.handleSubmit((input) => {
      if (!campaign) {
        const created = newDraftInput(input, options);
        save.mutate(
          { input: created },
          { onSuccess: (saved) => router.replace(`/campaigns/${saved.id}`) },
        );
        return;
      }
      const change = {
        ...(dirtyFields.name && { name: input.name }),
        ...(dirtyFields.goal && { goal: input.goal }),
        ...(dirtyFields.channelConnectionId && { channelConnectionId: input.channelConnectionId }),
        ...(dirtyFields.content && { content: input.content }),
        ...(dirtyFields.schedule && { scheduledFor: scheduledForOf(input.schedule) }),
        ...(dirtyFields.schedule && { scheduledFor: scheduledForOf(input.schedule) }),
        ...changedAudience(campaign, input),
      };
      if (!Object.keys(change).length) return afterSave?.();
      save.mutate(
        { id: campaign.id, input: change },
        {
          onSuccess: (saved) => {
            form.reset(valuesOf(saved, saved.channelConnectionId ?? ''));
            afterSave?.();
          },
        },
      );
    });
  const submit = saveThen(onSaved);
  const saveDraft = saveThen();
  return { form, submit, saveDraft, save, isDirty, opening: !campaign && save.isSuccess };
}
