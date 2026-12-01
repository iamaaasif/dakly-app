import type { SocialAccount } from '../../api/get-social-accounts';
import type { usePostPreview } from '../post-editor/use-post-preview';

export type WizardStepProps = {
  accounts: SocialAccount[];
  preview: ReturnType<typeof usePostPreview>;
};

export const wizardSteps = [
  { id: 'type', label: 'Post Type', title: 'What kind of post?', next: 'Write my Post' },
  {
    id: 'content',
    label: 'Content',
    title: 'Pick your content',
    back: 'Back to Type',
    next: 'Continue to Picture',
  },
  {
    id: 'picture',
    label: 'Picture',
    title: 'Make the picture',
    back: 'Back to Content',
    next: 'Continue to Publish',
  },
  { id: 'publish', label: 'Publish', title: 'Post it', back: 'Back to Picture' },
] as const;

export type WizardStepId = (typeof wizardSteps)[number]['id'];
