import type { CreatePostInput, PostResponse } from '@dakly/contracts/social';

import type { SocialRepository } from './social.repository';

type Post = NonNullable<Awaited<ReturnType<SocialRepository['findPost']>>>['post'];
type Target = Awaited<ReturnType<SocialRepository['listTargets']>>[number];
type PostWithTargets = { post: Post; targets: Target[] };

type Photo = PostResponse['photos'][number];

export function response(post: Post, targets: Target[], photos: Photo[]): PostResponse {
  return {
    ...post,
    instagramPhotoPositions: post.instagramPhotoPositions ?? undefined,
    photos,
    createdAt: post.createdAt.toISOString(),
    updatedAt: post.updatedAt.toISOString(),
    approvedAt: post.approvedAt?.toISOString() ?? null,
    targets: targets.map(({ postId: _postId, scheduledFor, publishedAt, ...target }) => ({
      ...target,
      scheduledFor: scheduledFor?.toISOString() ?? null,
      publishedAt: publishedAt?.toISOString() ?? null,
    })),
  };
}

export function publishedIds(rows: PostWithTargets[]) {
  return rows
    .filter(({ targets }) => targets.some(({ status }) => status === 'published'))
    .map(({ post }) => post.id);
}

export function listedPosts(
  rows: PostWithTargets[],
  urls: Map<string, string>,
  orders: ReadonlyMap<string | null, number>,
): PostResponse[] {
  return rows.map(({ post, targets }) => ({
    ...response(post, targets, photosOf(post, urls)),
    attributedOrders: orders.get(post.id) ?? null,
  }));
}

// A photo that is no longer ready is left out so the card still renders.
export function photosOf(post: Post, urls: Map<string, string>): Photo[] {
  return post.mediaFileIds.flatMap((id) => {
    const url = urls.get(id);
    return url ? [{ id, url }] : [];
  });
}

export function copyOf(source: PostResponse): CreatePostInput {
  const { kind, caption, mediaFileIds, linkUrl, firstComment, isAiWritten, brief } = source;
  const targets = source.targets.map(({ channelConnectionId, captionOverride }) => ({
    channelConnectionId,
    captionOverride,
  }));
  return {
    kind,
    caption,
    mediaFileIds,
    linkUrl,
    firstComment,
    isAiWritten,
    brief,
    targets,
    instagramPhotoPositions: source.instagramPhotoPositions,
  };
}
