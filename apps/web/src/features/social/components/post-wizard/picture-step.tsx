import { useState } from 'react';

import { postPictureContentUnits } from '@dakly/contracts/post-picture';

import { AskDaklyBox } from './ask-dakly-box';
import { PostPhotoTools } from './photo-tools';
import { PictureStyleGrid } from './picture-style-grid';
import { usePictureDrawing } from './use-picture-drawing';
import type { WizardStepProps } from './wizard-steps';

// Step 3: Dakly AI draws the picture from the product photo in four styles, or the owner uses a photo.
export function PictureStep({ preview }: WizardStepProps) {
  const drawing = usePictureDrawing(preview.uploads);
  const [uploadError, setUploadError] = useState<string | null>(null);
  return (
    <div className="space-y-6">
      <PictureStyleGrid drawing={drawing} onUploadError={setUploadError} />
      {drawing.own && drawing.selected === 'own' && (
        <PostPhotoTools
          key={drawing.own.id}
          photoId={drawing.own.id}
          productId={drawing.productId}
          onUse={drawing.chooseOwn}
        />
      )}
      {!drawing.productId && (
        <p role="status" className="text-sm text-text-muted">
          Pick a product in step 1 to let Dakly AI draw pictures, or use your own photo.
        </p>
      )}
      {uploadError && (
        <p role="alert" className="text-sm text-danger">
          {uploadError}
        </p>
      )}
      {drawing.productId && (
        <AskDaklyBox
          label="What should Dakly AI change?"
          placeholder="e.g. Use a blue background, add flowers"
          pending={drawing.pending}
          error={drawing.error}
          canAsk={drawing.selected !== 'own' && drawing.canChange}
          canRegenerate={drawing.selected !== 'own'}
          regenerateNote={`· ${postPictureContentUnits} credits`}
          onRegenerate={drawing.regenerate}
          onChange={drawing.change}
        />
      )}
    </div>
  );
}
