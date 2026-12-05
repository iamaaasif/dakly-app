import { useRouter } from 'next/navigation';
import { useState } from 'react';

import type { PostResponse } from '@dakly/contracts/social';
import { Button } from '@dakly/ui/button';

import { useDuplicateDraft } from '../api/duplicate-draft';
import type { SocialAccount } from '../api/get-social-accounts';

type Target = PostResponse['targets'][number];

// A failed status alone does not prove Meta did not receive the post.
const confirmedFailures = new Set([
  'POST_PROVIDER_REJECTED',
  'POST_PUBLISH_WINDOW_ENDED',
  'POST_TOKEN_EXPIRED',
]);

export function canOpenRetryDraft(
  target: Target,
  account: SocialAccount | undefined,
): account is SocialAccount {
  return (
    account?.status === 'active' &&
    target.status === 'failed' &&
    !target.externalPostId &&
    !target.publishedAt &&
    !target.permalink &&
    confirmedFailures.has(target.errorCode ?? '')
  );
}

export function FailedPostDraft({
  post,
  target,
  accountName,
}: {
  post: PostResponse;
  target: Target;
  accountName: string;
}) {
  const router = useRouter();
  const duplicate = useDuplicateDraft();
  const [idempotencyKey] = useState(() => crypto.randomUUID());

  return (
    <div className="space-y-1">
      {duplicate.error && (
        <p role="alert" className="text-sm text-danger">
          Could not open a retry draft. {duplicate.error.message}
        </p>
      )}
      <Button
        variant="secondary"
        aria-label={`Open retry draft for ${accountName}`}
        loading={duplicate.isPending}
        onClick={() =>
          duplicate.mutate(
            { draft: { ...post, targets: [target] }, idempotencyKey },
            { onSuccess: (draft) => router.push(`/social/posts/${draft.id}/edit`) },
          )
        }
      >
        Open retry draft
      </Button>
    </div>
  );
}
