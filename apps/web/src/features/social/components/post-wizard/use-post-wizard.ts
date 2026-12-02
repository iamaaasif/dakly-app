import { useState } from 'react';

import type { CreatePostInput } from '@dakly/contracts/social';

import type { SocialAccount } from '../../api/get-social-accounts';
import type { PostWhen } from '../post-editor/post-editor-types';
import { usePostForm } from '../post-editor/use-post-form';
import type { PostResult } from './result-step';
import { startingBrief } from './use-brief';
import { usePublishTime } from './use-publish-time';
import { formatWeekdayAtTime } from '@/lib/format-date';

export type WizardWhen = Exclude<PostWhen, { mode: 'queue' }>;

export type WizardSubmit = (post: CreatePostInput, when: WizardWhen, done: () => void) => void;

type Options = {
  accounts: SocialAccount[];
  initial: Partial<CreatePostInput> | undefined;
  onSubmit: WizardSubmit;
};

function hasInstagramTarget(accounts: SocialAccount[], { targets }: CreatePostInput) {
  return accounts.some(
    ({ id, kind }) =>
      kind === 'instagram' && targets.some(({ channelConnectionId }) => channelConnectionId === id),
  );
}

// Holds the one form every step edits, which step is showing and what the owner chose to publish.
export function usePostWizard({ accounts, initial, onSubmit }: Options) {
  const pages = accounts.filter(({ kind }) => kind === 'facebook_page');
  const firstPage = pages.find(({ status }) => status === 'active');
  const form = usePostForm(accounts, {
    brief: startingBrief,
    ...initial,
    targets:
      initial?.targets ??
      (firstPage ? [{ channelConnectionId: firstPage.id, captionOverride: null }] : []),
  });
  const [step, setStep] = useState(0);
  const [result, setResult] = useState<PostResult | null>(null);
  const [needPage, setNeedPage] = useState(false);
  const [needPicture, setNeedPicture] = useState(false);
  const publishTime = usePublishTime();

  const submit = (when: WizardWhen) => {
    const chosen = form.getValues('targets');
    const pageNames = accounts
      .filter(({ id }) => chosen.some(({ channelConnectionId }) => channelConnectionId === id))
      .map(({ displayName }) => displayName)
      .join(' and ');
    const done = () =>
      setResult(
        when.mode === 'time'
          ? { kind: 'scheduled', when: formatWeekdayAtTime(when.scheduledFor) }
          : { kind: 'now', pageNames },
      );
    void form.handleSubmit((values) => onSubmit(withSelectedPhotoPositions(values), when, done))();
  };
  const publish = () => {
    const none = form.getValues('targets').length === 0;
    // Instagram has no text-only posts, so a missing picture is caught before the API says so.
    const instagramWithoutPicture =
      form.getValues('mediaFileIds').length === 0 && hasInstagramTarget(accounts, form.getValues());
    setNeedPage(none);
    setNeedPicture(instagramWithoutPicture);
    if (none || instagramWithoutPicture) return;
    if (publishTime.mode === 'now') return submit({ mode: 'now' });
    const scheduledFor = publishTime.scheduledFor();
    if (scheduledFor) submit({ mode: 'time', scheduledFor });
  };
  const restart = () => {
    form.reset();
    publishTime.setMode('now');
    setStep(0);
    setResult(null);
  };
  return {
    form,
    step,
    setStep,
    result,
    needPage,
    needPicture,
    publishTime,
    submit,
    publish,
    restart,
  };
}

function withSelectedPhotoPositions(values: CreatePostInput): CreatePostInput {
  if (!values.instagramPhotoPositions) return values;
  const selected = Object.entries(values.instagramPhotoPositions).filter(([id]) =>
    values.mediaFileIds.includes(id),
  );
  return { ...values, instagramPhotoPositions: Object.fromEntries(selected) };
}
