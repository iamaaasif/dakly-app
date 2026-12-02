import { z } from 'zod';

import { StorePage } from '@/components/store-page';
import { CampaignBuilder } from '@/features/campaigns/components/campaign-builder';
import { requireSession } from '@/lib/require-session';

// Send campaign on the customer list opens this page with the segment it just made, and Use in
// campaign in Content Studio opens it with a saved piece of writing.
export default async function NewCampaignPage({
  searchParams,
}: {
  searchParams: Promise<{ segment?: string; piece?: string }>;
}) {
  await requireSession();
  const { segment, piece } = await searchParams;
  const startingSegmentId = z.uuid().safeParse(segment).data;
  const startingPieceId = z.uuid().safeParse(piece).data;
  return (
    <StorePage permission="canEditCampaigns">
      <CampaignBuilder startingSegmentId={startingSegmentId} startingPieceId={startingPieceId} />
    </StorePage>
  );
}
