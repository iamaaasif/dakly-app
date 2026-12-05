'use client';
import { useRouter } from 'next/navigation';

import { QueryError } from '@dakly/ui/query-error';

import { useContentPiece } from '../api/get-content-piece';
import { useSocialAccounts } from '../api/get-social-accounts';
import { useSavePost } from '../api/save-post';
import { scheduleOf } from './post-editor/post-editor-types';
import { PostWizard } from './post-wizard/post-wizard';
import { startingBrief } from './post-wizard/use-brief';
import { SocialHubLoading } from './social-hub-loading';

export function CreatePostScreen({
  pieceId,
  fromProductInsight = false,
}: {
  pieceId: string | null;
  fromProductInsight?: boolean;
}) {
  const accounts = useSocialAccounts();
  const piece = useContentPiece(pieceId);
  const save = useSavePost();
  const router = useRouter();
  const failed = [accounts, piece].find(({ isLoadingError }) => isLoadingError)?.error;
  if (failed)
    return (
      <main className="p-4 md:p-8">
        <QueryError
          message={failed.message}
          onRetry={() => void Promise.all([accounts.refetch(), piece.refetch()])}
          retryLabel="Retry Create post"
        />
      </main>
    );
  if (!accounts.data || (pieceId && !piece.data)) return <SocialHubLoading />;
  const insightDraft = fromProductInsight
    ? { brief: { ...startingBrief, postType: 'announcement', discountPercent: null } as const }
    : undefined;
  const initial = piece.data
    ? { caption: piece.data.body, isAiWritten: piece.data.isAiWritten }
    : insightDraft;
  return (
    <PostWizard
      accounts={accounts.data}
      initial={initial}
      backHref="/social/posts"
      pending={save.isPending}
      error={save.error?.message}
      onSubmit={(post, when, done) =>
        save.mutate(
          { post, schedule: scheduleOf(when) },
          {
            onSuccess: () =>
              when.mode === 'draft' ? router.push('/social/posts?tab=draft') : done(),
          },
        )
      }
    />
  );
}
