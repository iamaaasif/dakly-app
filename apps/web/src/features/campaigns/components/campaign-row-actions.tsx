import { Pencil } from 'lucide-react';
import Link from 'next/link';

import type { CampaignResponse } from '@dakly/contracts/campaigns';

export function CampaignRowActions({ campaign }: { campaign: CampaignResponse }) {
  return (
    <div className="flex items-center justify-end gap-1">
      <Link
        href={`/campaigns/${campaign.id}`}
        aria-label={`${campaign.status === 'draft' ? 'Edit' : 'Open'} ${campaign.name}`}
        className="grid size-8 place-items-center rounded-md text-text-secondary hover:bg-neutral-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <Pencil aria-hidden="true" size={16} strokeWidth={1.75} />
      </Link>
    </div>
  );
}
