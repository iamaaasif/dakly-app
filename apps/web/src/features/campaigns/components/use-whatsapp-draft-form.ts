import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, type FieldNamesMarkedBoolean } from 'react-hook-form';
import { z } from 'zod';

import {
  campaignAudienceSchema,
  campaignDetailsSchema,
  type CampaignResponse,
  type WhatsappCampaignVariable,
} from '@dakly/contracts/campaigns';

import { useSaveCampaign } from '../api/save-campaign';
import { scheduledForOf, scheduleSchema, scheduleValuesOf } from './campaign-schedule';
import { audienceValuesOf, changedAudience } from './changed-audience';

// The form keeps one value for either kind: the owner's word for a missing name, or the text.
const variableSchema = z.object({
  kind: z.enum(['first_name', 'text']),
  value: z.string().trim().min(1, 'Fill this in.').max(200),
});
const draftSchema = campaignDetailsSchema.extend(campaignAudienceSchema.shape).extend({
  whatsappTemplateId: z.string(),
  variables: z.array(variableSchema).max(20),
  imageUrl: z.union([z.literal(''), z.url({ protocol: /^https$/, error: 'Use an https link.' })]),
  schedule: scheduleSchema,
});
export type WhatsAppDraftInput = z.input<typeof draftSchema>;
type WhatsAppDraft = z.output<typeof draftSchema>;

function variablesOf(campaign: CampaignResponse): WhatsAppDraftInput['variables'] {
  if (!('variables' in campaign.content)) return [];
  return campaign.content.variables.map((variable) =>
    variable.kind === 'first_name'
      ? { kind: 'first_name', value: variable.fallback }
      : { kind: 'text', value: variable.text },
  );
}

function valuesOf(campaign: CampaignResponse): WhatsAppDraftInput {
  return {
    name: campaign.name,
    goal: campaign.goal,
    ...audienceValuesOf(campaign),
    whatsappTemplateId: campaign.whatsappTemplateId ?? '',
    variables: variablesOf(campaign),
    imageUrl: 'imageUrl' in campaign.content ? (campaign.content.imageUrl ?? '') : '',
    schedule: scheduleValuesOf(campaign.scheduledFor),
  };
}

function variablesToSave(variables: WhatsAppDraft['variables']): WhatsappCampaignVariable[] {
  return variables.map(({ kind, value }) =>
    kind === 'first_name' ? { kind, fallback: value } : { kind, text: value },
  );
}

// Only what the owner changed goes into the save. The template and the image go with the values,
// because a new template needs values of its own.
function changedFields(
  dirty: Partial<Readonly<FieldNamesMarkedBoolean<WhatsAppDraftInput>>>,
  input: WhatsAppDraft,
) {
  const contentChanged = dirty.variables || dirty.imageUrl || dirty.whatsappTemplateId;
  return {
    ...(dirty.name && { name: input.name }),
    ...(dirty.goal && { goal: input.goal }),
    ...(dirty.whatsappTemplateId && { whatsappTemplateId: input.whatsappTemplateId || null }),
    ...(contentChanged && {
      content: {
        variables: variablesToSave(input.variables),
        ...(input.imageUrl && { imageUrl: input.imageUrl }),
      },
    }),
    ...(dirty.schedule && { scheduledFor: scheduledForOf(input.schedule) }),
  };
}

export function useWhatsAppDraftForm(campaign: CampaignResponse, onSaved?: () => void) {
  const save = useSaveCampaign();
  const form = useForm<WhatsAppDraftInput, unknown, WhatsAppDraft>({
    resolver: zodResolver(draftSchema, {
      error: (issue) =>
        issue.path?.[0] === 'name' && issue.code === 'too_small'
          ? 'Enter a campaign name.'
          : undefined,
    }),
    defaultValues: valuesOf(campaign),
  });
  const { dirtyFields, isDirty } = form.formState;
  // Continue saves what changed, then moves on; Save draft saves and stays.
  const saveThen = (afterSave?: () => void) =>
    form.handleSubmit((input) => {
      const change = { ...changedFields(dirtyFields, input), ...changedAudience(campaign, input) };
      if (!Object.keys(change).length) return afterSave?.();
      save.mutate(
        { id: campaign.id, input: change },
        {
          onSuccess: (saved) => {
            form.reset(valuesOf(saved));
            afterSave?.();
          },
        },
      );
    });
  return { form, submit: saveThen(onSaved), saveDraft: saveThen(), save, isDirty };
}
