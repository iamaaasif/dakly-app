import { notFound } from 'next/navigation';
import { z } from 'zod';

import { StorePage } from '@/components/store-page';
import { WorkflowReviewScreen } from '@/features/automations/components/workflow-review-screen';
import { requireSession } from '@/lib/require-session';

export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  await requireSession();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  return (
    <StorePage permission="canViewAutomations">
      <WorkflowReviewScreen id={id} />
    </StorePage>
  );
}
