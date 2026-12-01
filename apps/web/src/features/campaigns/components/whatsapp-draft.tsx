'use client';

import { useId } from 'react';
import { FormProvider, useFormContext, useWatch } from 'react-hook-form';

import type { CampaignResponse } from '@dakly/contracts/campaigns';
import { FormField } from '@dakly/ui/form-field';
import { Input } from '@dakly/ui/input';

import { useCampaignTemplates } from '../api/campaign-templates';
import { CampaignApproveDialog } from './campaign-approve-dialog';
import { CampaignAudienceFields } from './campaign-audience-fields';
import { CampaignDraftShell } from './campaign-draft-shell';
import { CampaignEstimate } from './campaign-estimate';
import { CampaignGoalCards } from './campaign-goal-cards';
import { isScheduleBlocked } from './campaign-schedule';
import { CampaignScheduleFields } from './campaign-schedule-fields';
import { useAfterSave, type CampaignStepId } from './campaign-steps';
import { useWhatsAppDraftForm, type WhatsAppDraftInput } from './use-whatsapp-draft-form';
import { WhatsAppContentFields } from './whatsapp-content-fields';
import { WhatsAppPreview } from './whatsapp-preview';
import { WhatsAppTemplateSelect } from './whatsapp-template-select';

export function WhatsAppDraft({ campaign }: { campaign: CampaignResponse }) {
  const formId = useId();
  const { afterSave, approving, closeApproval } = useAfterSave();
  const { form, submit, saveDraft, save, isDirty } = useWhatsAppDraftForm(campaign, afterSave);
  const schedule = useWatch({ control: form.control, name: 'schedule' });
  return (
    <FormProvider {...form}>
      <CampaignDraftShell
        title="Choose campaign type"
        channel="whatsapp"
        formId={formId}
        onSubmit={submit}
        onSaveDraft={saveDraft}
        saving={save.isPending}
        canSave={isDirty}
        finishBlocked={isScheduleBlocked(schedule, 'whatsapp')}
        busy={save.isPending}
        error={save.error?.message}
        message={save.isSuccess && !isDirty ? 'Draft saved.' : undefined}
        fields={(step) => (
          <Fields step={step} campaignId={campaign.id} failureCode={campaign.approvalFailureCode} />
        )}
        side={(step) => (
          <>
            {(step === 'goal' || step === 'content' || step === 'schedule') && <WhatsAppPreview />}
            {step !== 'goal' && (
              <CampaignEstimate
                channel="whatsapp"
                campaignId={campaign.id}
                savedAt={campaign.updatedAt}
              />
            )}
          </>
        )}
      />
      {approving && <CampaignApproveDialog campaign={campaign} onClose={closeApproval} />}
    </FormProvider>
  );
}

function Fields({
  step,
  campaignId,
  failureCode,
}: {
  step: CampaignStepId;
  campaignId: string;
  failureCode: CampaignResponse['approvalFailureCode'];
}) {
  if (step === 'goal') return <TemplateFields />;
  if (step === 'content') return <WhatsAppContentFields />;
  if (step === 'audience')
    return <CampaignAudienceFields campaignId={campaignId} channel="whatsapp" />;
  return <CampaignScheduleFields channel="whatsapp" failureCode={failureCode} />;
}

function TemplateFields() {
  const { register } = useFormContext<WhatsAppDraftInput>();
  const templates = useCampaignTemplates();
  return (
    <>
      <FormField name="name" label="Campaign name">
        {(control) => (
          <Input
            {...control}
            {...register('name', { setValueAs: (value: string) => value.trim() })}
            aria-required="true"
          />
        )}
      </FormField>
      <CampaignGoalCards />
      <WhatsAppTemplateSelect templates={templates} />
    </>
  );
}
