'use client';
import { FormProvider } from 'react-hook-form';

import type { CreatePostInput } from '@dakly/contracts/social';

import type { SocialAccount } from '../../api/get-social-accounts';
import type { UploadedPostPhoto } from '../../api/upload-post-photo';
import { usePostPreview } from '../post-editor/use-post-preview';
import { ContentStep } from './content-step';
import { PictureStep } from './picture-step';
import { PublishStep } from './publish-step';
import { ResultStep } from './result-step';
import { TypeStep } from './type-step';
import { usePostWizard, type WizardSubmit } from './use-post-wizard';
import type { PublishTime } from './use-publish-time';
import { WizardHeader } from './wizard-header';
import { WizardPreview } from './wizard-preview';
import { WizardStepper } from './wizard-stepper';
import { wizardSteps, type WizardStepId, type WizardStepProps } from './wizard-steps';

type PostWizardProps = {
  accounts: SocialAccount[];
  initial?: Partial<CreatePostInput>;
  initialPhotos?: UploadedPostPhoto[];
  title?: string;
  backHref: string;
  pending: boolean;
  error?: string;
  onSubmit: WizardSubmit;
};

export function PostWizard({ accounts, initial, initialPhotos, ...frame }: PostWizardProps) {
  const wizard = usePostWizard({ accounts, initial, onSubmit: frame.onSubmit });
  const { form, step, setStep, publishTime } = wizard;
  const post = form.watch();
  const preview = usePostPreview(post, accounts, initialPhotos);
  const current = wizardSteps[step] ?? wizardSteps[0];
  const photoCheck = current.id === 'publish' ? preview.photoCheck : 'loaded';
  const publishLabel = publishTime.mode === 'time' ? 'Schedule Post' : 'Post Now';
  if (wizard.result) return <ResultStep result={wizard.result} onCreateAnother={wizard.restart} />;
  return (
    <FormProvider {...form}>
      <main className="space-y-6 p-4 md:p-8">
        <WizardHeader
          title={frame.title ?? 'Create a Facebook post'}
          step={current.id}
          backLabel={'back' in current ? current.back : undefined}
          nextLabel={'next' in current ? current.next : publishLabel}
          scheduling={publishTime.mode === 'time'}
          pending={frame.pending}
          nextDisabled={photoCheck === 'checking'}
          backHref={frame.backHref}
          onBack={() => setStep(step - 1)}
          onSaveDraft={() => wizard.submit({ mode: 'draft' })}
          onNext={current.id === 'publish' ? wizard.publish : () => setStep(step + 1)}
        />
        <WizardStepper current={step} />
        <h2 className="text-lg font-bold md:text-[1.5rem]">{current.title}</h2>
        {frame.error && (
          <p role="alert" className="rounded-md bg-danger-soft p-3 text-sm text-danger">
            {frame.error}
          </p>
        )}
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <StepBody
            id={current.id}
            accounts={accounts}
            preview={preview}
            publishTime={publishTime}
            needPage={wizard.needPage}
            needPicture={wizard.needPicture}
            photoCheck={photoCheck}
          />
          <WizardPreview
            preview={preview}
            firstComment={form.watch('firstComment')}
            kind={post.kind}
          />
        </div>
      </main>
    </FormProvider>
  );
}

type StepBodyProps = WizardStepProps & {
  id: WizardStepId;
  publishTime: PublishTime;
  needPage: boolean;
  needPicture: boolean;
  photoCheck: ReturnType<typeof usePostPreview>['photoCheck'];
};

function StepBody({
  id,
  accounts,
  preview,
  publishTime,
  needPage,
  needPicture,
  photoCheck,
}: StepBodyProps) {
  return (
    <div className="space-y-3">
      {id === 'type' && <TypeStep />}
      {id === 'content' && <ContentStep />}
      {id === 'picture' && <PictureStep accounts={accounts} preview={preview} />}
      {id === 'publish' && <PublishStep accounts={accounts} publishTime={publishTime} />}
      <PhotoCheckStatus status={photoCheck} />
      {id === 'publish' && needPage && (
        <p role="alert" className="text-sm text-danger">
          Pick at least one account to post to.
        </p>
      )}
      {id === 'publish' && needPicture && (
        <p role="alert" className="text-sm text-danger">
          Instagram needs a picture. Go back to Picture and add one.
        </p>
      )}
    </div>
  );
}

function PhotoCheckStatus({ status }: { status: StepBodyProps['photoCheck'] }) {
  if (status === 'checking')
    return (
      <p role="status" className="text-sm text-text-muted">
        Checking the Instagram photo preview.
      </p>
    );
  if (status === 'failed')
    return (
      <p role="status" className="text-sm text-warning">
        The Instagram photo preview couldn’t load. Dakly will check and crop the photo when it
        publishes.
      </p>
    );
  return null;
}
