import Link from 'next/link';

import type { CampaignResponse } from '@dakly/contracts/campaigns';

type Notice = { text: string; link?: { href: string; label: string } };

const templatesLink = { href: '/integrations/whatsapp-templates', label: 'Open your templates' };

// A pause the owner started needs no explanation; the others say what stopped the campaign.
const notices: Partial<Record<NonNullable<CampaignResponse['pauseReason']>, Notice>> = {
  template_rejected: {
    text: 'Meta rejected, paused or disabled this WhatsApp template, so sending has stopped. It starts again by itself when Meta approves the template. To send sooner, fix the template or copy this campaign with another one.',
    link: templatesLink,
  },
  whatsapp_quality: {
    text: 'Meta rated this WhatsApp template low quality, so sending has stopped. It starts again by itself when Meta raises the rating.',
    link: templatesLink,
  },
  balance: {
    text: 'Your SMS balance is too low to send this campaign. It starts again after you buy credits.',
    link: { href: '/settings', label: 'Buy credits' },
  },
};

export function CampaignPauseNotice({ campaign }: { campaign: CampaignResponse }) {
  const notice = campaign.pauseReason ? notices[campaign.pauseReason] : undefined;
  if (campaign.status !== 'paused' || !notice) return null;
  return (
    <div
      role="status"
      className="space-y-2 rounded-lg border border-warning bg-warning-soft p-4 text-sm text-text"
    >
      <p className="font-semibold">This campaign is paused</p>
      <p>{notice.text}</p>
      {notice.link ? (
        <Link href={notice.link.href} className="font-semibold text-primary underline">
          {notice.link.label}
        </Link>
      ) : null}
    </div>
  );
}
