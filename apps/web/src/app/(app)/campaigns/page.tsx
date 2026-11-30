import Link from 'next/link';

import { StorePage } from '@/components/store-page';
import { parseCampaignsAddress } from '@/features/campaigns/campaigns-query';
import { CampaignsScreen } from '@/features/campaigns/components/campaigns-screen';
import { requireSession } from '@/lib/require-session';

export default async function CampaignsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireSession();
  const state = parseCampaignsAddress(await searchParams);
  return (
    <StorePage permission="canViewCampaigns">
      {state ? (
        <CampaignsScreen {...state} />
      ) : (
        <p role="alert" className="p-6">
          The campaign filters are invalid.{' '}
          <Link
            href="/campaigns"
            className="inline-flex min-h-10 min-w-10 items-center text-action underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            Open all campaigns
          </Link>
          .
        </p>
      )}
    </StorePage>
  );
}
