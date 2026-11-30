import { useEffect, useRef, useState } from 'react';
import { useFormContext } from 'react-hook-form';

import { postPictureInstructionLimit, type PostPictureStyle } from '@dakly/contracts/post-picture';
import type { CreatePostInput, PostBrief } from '@dakly/contracts/social';

import { useGeneratePostPicture } from '../../api/generate-post-picture';
import type { usePostPreview } from '../post-editor/use-post-preview';
import { useBrief } from './use-brief';

type Drawn = { id: string; url: string };
type Uploads = ReturnType<typeof usePostPreview>['uploads'];

function useShowPicture(uploads: Uploads) {
  const { setValue } = useFormContext<CreatePostInput>();
  return (picture: Drawn) => {
    uploads.add(picture);
    setValue('mediaFileIds', [picture.id], { shouldDirty: true });
  };
}

const pictureFacts = ({ language, discountPercent }: PostBrief) => ({ language, discountPercent });

// Each style is drawn only when it is first chosen, because every picture uses AI credits.
export function usePictureDrawing(uploads: Uploads) {
  const { watch } = useFormContext<CreatePostInput>();
  const show = useShowPicture(uploads);
  const { brief } = useBrief();
  const draw = useGeneratePostPicture();
  const [selected, setSelected] = useState<PostPictureStyle | 'own'>('clean');
  const [drawn, setDrawn] = useState<Partial<Record<PostPictureStyle, Drawn>>>({});
  const [own, setOwn] = useState<Drawn | null>(null);
  const [instructions, setInstructions] = useState<string[]>([]);
  const started = useRef(false);
  const productId = brief.productId;

  const run = (next: PostPictureStyle, changes: string[], then?: () => void) => {
    if (!productId) return;
    draw.mutate(
      { productId, style: next, instructions: changes, ...pictureFacts(brief) },
      {
        onSuccess: (picture) => {
          // A new change makes the other styles out of date, so they are drawn again when chosen.
          const kept = changes.length > instructions.length ? {} : drawn;
          setDrawn({ ...kept, [next]: picture });
          setInstructions(changes);
          show(picture);
          then?.();
        },
      },
    );
  };

  // Draw the first picture once, when the owner arrives without a picture.
  useEffect(() => {
    if (started.current || !productId || watch('mediaFileIds').length > 0) return;
    started.current = true;
    run('clean', []);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on arrival
  }, []);

  return {
    productId,
    selected,
    own,
    drawn,
    pending: draw.isPending,
    drawingStyle: draw.isPending ? draw.variables.style : null,
    error: draw.isError ? draw.error.message : null,
    canChange: instructions.length < postPictureInstructionLimit,
    choose: (next: PostPictureStyle) => {
      setSelected(next);
      const picture = drawn[next];
      if (picture) show(picture);
      else run(next, instructions);
    },
    chooseOwn: (photo: Drawn) => {
      setSelected('own');
      setOwn(photo);
      show(photo);
    },
    regenerate: () => selected !== 'own' && run(selected, instructions),
    change: (instruction: string, then: () => void) =>
      selected !== 'own' && run(selected, [...instructions, instruction], then),
  };
}
