import { z } from 'zod';

import { StorePage } from '@/components/store-page';
import { CampaignBuilder } from '@/features/campaigns/components/campaign-builder';
import { requireSession } from '@/lib/require-session';

// Send campaign on the customer list opens this page with the segment it just made, and Use in
// campaign in Content Studio opens it with a saved piece of writing.
export default async function NewCampaignPage({
  searchParams,
}: {
  searchParams: Promise<{ segment?: string; piece?: string; schedule?: string }>;
}) {
  await requireSession();
  const { segment, piece, schedule } = await searchParams;
  const startingSegmentId = z.uuid().safeParse(segment).data;
  const startingPieceId = z.uuid().safeParse(piece).data;
  const startingSchedule = z.iso.datetime().safeParse(schedule).data;
  return (
    <StorePage permission="canEditCampaigns">
      <CampaignBuilder
        startingSegmentId={startingSegmentId}
        startingPieceId={startingPieceId}
        startingSchedule={startingSchedule}
      />
    </StorePage>
  );
}
