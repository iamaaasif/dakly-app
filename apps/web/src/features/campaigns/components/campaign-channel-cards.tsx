import { Facebook, Instagram, MessageSquare, ShieldCheck } from 'lucide-react';
import type { ReactNode } from 'react';

import type { CampaignChannelReachResponse } from '@dakly/contracts/campaigns';
import { formatCount } from '@dakly/contracts/money';
import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';

import { smsAvailable } from '@/lib/messaging-channels';

type ChannelName = 'WhatsApp' | 'SMS' | 'Facebook Messenger' | 'Instagram DM';

const channels: {
  name: ChannelName;
  reachKey: keyof CampaignChannelReachResponse;
  icon: ReactNode;
  description: string;
}[] = [
  {
    name: 'WhatsApp',
    reachKey: 'whatsapp',
    icon: (
      <span
        aria-hidden="true"
        className="inline-flex size-6 items-center justify-center rounded-full bg-success text-xs font-bold text-on-primary"
      >
        WA
      </span>
    ),
    description: 'Send a rich message with image and buttons using a Meta-approved template.',
  },
  {
    name: 'SMS',
    reachKey: 'sms',
    icon: <MessageSquare aria-hidden="true" size={20} strokeWidth={1.75} />,
    description: 'Send a short text to customers who agreed to SMS. Works on every phone.',
  },
  {
    name: 'Facebook Messenger',
    reachKey: 'messenger',
    icon: <Facebook aria-hidden="true" size={20} strokeWidth={1.75} />,
    description:
      'Send a photo, message and buttons to people who opted in to updates from your Page.',
  },
  {
    name: 'Instagram DM',
    reachKey: 'instagram',
    icon: <Instagram aria-hidden="true" size={20} strokeWidth={1.75} />,
    description: 'Send a photo and quick replies to people who opted in to updates on Instagram.',
  },
];

type Choices = {
  focusSms: boolean;
  hasMessengerPage: boolean;
  onChooseSms: () => void;
  onChooseWhatsApp: () => void;
  onChooseMessenger: () => void;
};

// Reach is the count of customers who agreed to the channel. The saved draft's estimate still
// applies the send checks, so a card can promise more than a campaign finally reaches.
export function CampaignChannelCards({
  reach,
  ...choices
}: Choices & { reach?: CampaignChannelReachResponse }) {
  return (
    <section aria-label="Campaign channels" className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {channels.map(({ name, reachKey, icon, description }) => (
        <Card key={name} className="flex min-w-0 flex-col items-start gap-3 p-5">
          <span className="inline-flex size-12 items-center justify-center rounded-lg bg-primary-soft text-action-hover">
            {icon}
          </span>
          <h2 className="text-md font-semibold text-action">{name}</h2>
          <p className="text-sm">{description}</p>
          {(reachKey !== 'sms' || smsAvailable) && (
            <p className="flex flex-1 items-start gap-2 text-xs text-text-muted">
              <ShieldCheck aria-hidden="true" size={16} strokeWidth={1.75} className="mt-0.5" />
              {reach ? `${formatCount(reach[reachKey])} customers can receive` : 'Counting…'}
            </p>
          )}
          <ChannelAction name={name} {...choices} />
        </Card>
      ))}
    </section>
  );
}

function ChannelAction({
  name,
  focusSms,
  hasMessengerPage,
  onChooseSms,
  onChooseWhatsApp,
  onChooseMessenger,
}: Choices & { name: ChannelName }) {
  if (name === 'SMS' && smsAvailable)
    return (
      <Button variant="secondary" autoFocus={focusSms} onClick={onChooseSms}>
        Create SMS
      </Button>
    );
  if (name === 'WhatsApp')
    return (
      <Button variant="secondary" onClick={onChooseWhatsApp}>
        Create WhatsApp message
      </Button>
    );
  if (name === 'Facebook Messenger' && hasMessengerPage)
    return (
      <Button variant="secondary" onClick={onChooseMessenger}>
        Create Messenger message
      </Button>
    );
  // Instagram DM campaigns wait for release 2 (D4).
  if (name === 'Instagram DM' || name === 'SMS')
    return (
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" disabled>
          Create {name}
        </Button>
        <span className="text-sm text-text-muted">Coming soon</span>
      </div>
    );
  return <p className="flex min-h-10 items-center text-sm text-text-muted">Connect first</p>;
}
