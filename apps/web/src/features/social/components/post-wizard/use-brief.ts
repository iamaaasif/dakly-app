import { useFormContext } from 'react-hook-form';

import type { CreatePostInput, PostBrief } from '@dakly/contracts/social';

export const startingBrief: PostBrief = {
  postType: 'winter_sale',
  discountPercent: 15,
  productId: null,
  language: 'bangla',
  description: '',
};

// The wizard always starts a post with a brief, so null only means a draft saved before it existed.
export function useBrief() {
  const { watch, setValue } = useFormContext<CreatePostInput>();
  const brief = watch('brief') ?? startingBrief;
  const change = (patch: Partial<PostBrief>) =>
    setValue('brief', { ...brief, ...patch }, { shouldDirty: true });
  return { brief, change };
}
