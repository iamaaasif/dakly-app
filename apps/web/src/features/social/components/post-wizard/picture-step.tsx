import { PostPhotos } from '../post-editor/post-photos';
import type { WizardStepProps } from './wizard-steps';

// Interim body: the photo picker from the old editor. The Picture step task replaces this file.
export function PictureStep({ preview }: WizardStepProps) {
  return <PostPhotos preview={preview} />;
}
