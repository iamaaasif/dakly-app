import { followUpQueueQuerySchema } from '@dakly/contracts/customer-follow-up-queue';

import { StorePage } from '@/components/store-page';
import { FollowUpQueueScreen } from '@/features/customers/components/follow-up-queue-screen';
import { requireSession } from '@/lib/require-session';

export default async function FollowUpsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireSession();
  const { bucket, cursor } = await searchParams;
  const parsed = followUpQueueQuerySchema.safeParse({ bucket, cursor });
  return (
    <StorePage permission="canViewCustomers">
      <FollowUpQueueScreen initial={parsed.data ?? { bucket: 'today', limit: 20 }} />
    </StorePage>
  );
}
