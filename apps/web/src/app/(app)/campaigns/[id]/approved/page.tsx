import { notFound } from 'next/navigation';
import { z } from 'zod';

import { StorePage } from '@/components/store-page';
import { CampaignApproved } from '@/features/campaigns/components/campaign-approved';
import { requireSession } from '@/lib/require-session';

export default async function CampaignApprovedPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireSession();
  const parsed = z.uuid().safeParse((await params).id);
  if (!parsed.success) notFound();
  return (
    <StorePage permission="canViewCampaigns">
      <CampaignApproved campaignId={parsed.data} />
    </StorePage>
  );
}
