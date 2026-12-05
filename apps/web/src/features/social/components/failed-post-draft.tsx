import { useRouter } from 'next/navigation';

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

function isEditableDraft(draft: PostResponse) {
  return draft.targets.every(({ status }) => status === 'draft' || status === 'waiting_approval');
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
  const movedOutOfDrafts = duplicate.data && !isEditableDraft(duplicate.data);

  return (
    <div className="space-y-1">
      {duplicate.error && (
        <p role="alert" className="text-sm text-danger">
          Could not open a retry draft. {duplicate.error.message}
        </p>
      )}
      {movedOutOfDrafts && (
        <p role="status" className="text-sm text-text-muted">
          This retry is no longer a draft. Check it in My posts.
        </p>
      )}
      <Button
        variant="secondary"
        aria-label={`Open retry draft for ${accountName}`}
        disabled={movedOutOfDrafts}
        loading={duplicate.isPending}
        onClick={() =>
          duplicate.mutate(
            // Reopening the dialog after a lost response must reuse the same draft key.
            { draft: { ...post, targets: [target] }, idempotencyKey: target.id },
            {
              onSuccess: (draft) => {
                if (isEditableDraft(draft)) router.push(`/social/posts/${draft.id}/edit`);
              },
            },
          )
        }
      >
        Open retry draft
      </Button>
    </div>
  );
}
