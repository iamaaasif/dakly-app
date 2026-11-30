import { useState } from 'react';
import { useFormContext } from 'react-hook-form';

import type { CreatePostInput } from '@dakly/contracts/social';

import { CaptionAiPanel } from '../post-editor/caption-ai-panel';
import { CaptionField } from '../post-editor/caption-field';
import type { CaptionSettings } from '../post-editor/caption-settings';
import { PostDetails } from '../post-editor/post-details';
import type { WizardStepProps } from './wizard-steps';

// Interim body: the caption tools from the old editor. The Content step task replaces this file.
export function ContentStep({ accounts }: WizardStepProps) {
  const { setValue } = useFormContext<CreatePostInput>();
  const [settings, setSettings] = useState<CaptionSettings>({ tone: 'friendly', language: 'en' });
  const markAi = () => setValue('isAiWritten', true);
  return (
    <div className="space-y-4">
      <CaptionAiPanel
        networkKind="facebook_post"
        settings={settings}
        onSettings={setSettings}
        onPick={(caption) => {
          setValue('caption', caption, { shouldDirty: true });
          markAi();
        }}
      />
      <CaptionField accounts={accounts} settings={settings} onAiText={markAi} />
      <PostDetails hasInstagram={false} />
    </div>
  );
}
