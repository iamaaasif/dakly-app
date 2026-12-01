import { useState } from 'react';

import type { CreatePostInput } from '@dakly/contracts/social';

import { useProductPhotos } from '../../api/get-product-photos';
import type { SocialAccount } from '../../api/get-social-accounts';
import type { UploadedPostPhoto } from '../../api/upload-post-photo';
import { captionFor } from '../../post-caption';
import { useUploadedPhotos } from './use-uploaded-photos';

type PhotoCheck = 'loaded' | 'failed';

type PreviewNetwork = 'facebook_page' | 'instagram';

// What the preview shows for the accounts selected so far.
export function usePostPreview(
  post: CreatePostInput,
  accounts: SocialAccount[],
  savedPhotos?: UploadedPostPhoto[],
) {
  const uploads = useUploadedPhotos(savedPhotos);
  const products = useProductPhotos(post.mediaFileIds.length > 0);
  const [photoChecks, setPhotoChecks] = useState<Record<string, PhotoCheck>>({});
  const known = new Map([
    ...(products.data ?? []).flatMap(({ photos }) =>
      photos.map((photo) => [photo.id, photo.url] as const),
    ),
    ...uploads.photos.map((photo) => [photo.id, photo.url] as const),
  ]);
  const selected = accounts.filter(({ id }) =>
    post.targets.some(({ channelConnectionId }) => channelConnectionId === id),
  );
  const photos = post.mediaFileIds.flatMap((id) => {
    const url = known.get(id);
    return url ? [{ id, url }] : [];
  });
  const checks = photos.map(({ url }) => photoChecks[url]);
  const missing = photos.length < post.mediaFileIds.length;
  const photoCheck = instagramPhotoCheck(post, selected, {
    checks,
    missing,
    fetching: products.isFetching,
  });
  return {
    uploads,
    networks: [...new Set(selected.map(({ kind }) => kind))],
    photos,
    photoCheck,
    checkPhoto: (url: string, result: PhotoCheck) =>
      setPhotoChecks((previous) => ({ ...previous, [url]: result })),
    accountName: (network: PreviewNetwork) =>
      (
        selected.find(({ kind }) => kind === network) ??
        accounts.find(({ kind }) => kind === network)
      )?.displayName ?? '',
    caption: (network: PreviewNetwork) => {
      const account = selected.find(({ kind }) => kind === network);
      return account ? captionFor(post, account.id) : (post.caption ?? '');
    },
  };
}

function instagramPhotoCheck(
  post: CreatePostInput,
  selected: SocialAccount[],
  {
    checks,
    missing,
    fetching,
  }: { checks: (PhotoCheck | undefined)[]; missing: boolean; fetching: boolean },
) {
  if (post.kind !== 'post' || !selected.some(({ kind }) => kind === 'instagram')) return 'loaded';
  if (checks.includes('failed') || (missing && !fetching)) return 'failed';
  if (missing || checks.includes(undefined)) return 'checking';
  return 'loaded';
}
