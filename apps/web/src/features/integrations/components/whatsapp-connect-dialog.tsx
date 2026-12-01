import { Facebook, Loader2 } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@dakly/ui/button';

import { useWhatsAppSignupConfiguration } from '../api/whatsapp-signup';
import { useWhatsAppSignup } from './use-whatsapp-signup';
import { SessionDialog as Dialog } from '@/components/session-dialog';

type WhatsAppConnectDialogProps = { onClose: () => void; onConnected: () => void };

type NumberKind = 'new' | 'business_app';

const numberChoices: { value: NumberKind; title: string; detail: string }[] = [
  {
    value: 'new',
    title: 'A new number for Dakly',
    detail: 'The number moves to Dakly and stops working in the WhatsApp Business app.',
  },
  {
    value: 'business_app',
    title: 'My WhatsApp Business app number',
    detail:
      'Keep using the app on your phone. You scan a QR code in the app, and replies you type there show up in Dakly.',
  },
];

function NumberChoice({
  value,
  onChange,
}: {
  value: NumberKind;
  onChange: (value: NumberKind) => void;
}) {
  return (
    <fieldset className="mt-4">
      <legend className="text-sm font-semibold">Which number do you want to connect?</legend>
      <div className="mt-2 space-y-2">
        {numberChoices.map((choice) => (
          <label
            key={choice.value}
            className="flex cursor-pointer items-start gap-3 rounded-md border border-border p-3 has-checked:border-action has-checked:bg-surface-muted has-focus-visible:outline-2 has-focus-visible:outline-focus"
          >
            <input
              type="radio"
              name="whatsapp-number-kind"
              value={choice.value}
              checked={choice.value === value}
              onChange={() => onChange(choice.value)}
              className="mt-1"
            />
            <span>
              <span className="block text-sm font-semibold">{choice.title}</span>
              <span className="block text-sm text-text-muted">{choice.detail}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function ReadyChecklist({ kind }: { kind: NumberKind }) {
  return (
    <div className="mt-4 rounded-md bg-surface-muted p-3">
      <p className="text-sm font-semibold">Before you start, have these ready</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
        <li>The Facebook account that manages your business</li>
        {kind === 'business_app' ? (
          <>
            <li>Your phone with the latest WhatsApp Business app, signed in on that number</li>
            <li>The number must be in use for at least 7 days on that phone</li>
          </>
        ) : (
          <li>A phone number that can receive a code by SMS or call</li>
        )}
      </ul>
    </div>
  );
}

export function WhatsAppConnectDialog({ onClose, onConnected }: WhatsAppConnectDialogProps) {
  const configuration = useWhatsAppSignupConfiguration();
  const signup = useWhatsAppSignup(configuration.data, onConnected);
  const [kind, setKind] = useState<NumberKind>('new');
  if (signup.step !== 'intro')
    return (
      <Dialog
        open
        title={signup.step === 'saving' ? 'Connecting your number…' : 'Waiting for Facebook…'}
        onClose={onClose}
      >
        <div role="status" className="flex flex-col items-center gap-3 py-6 text-center">
          <Loader2 aria-hidden="true" size={32} className="animate-spin text-action" />
          <p className="text-sm text-text-muted">
            {signup.step === 'saving'
              ? 'Dakly is setting up your number with Meta. This takes a few seconds.'
              : 'Finish in the Facebook window, then come back here.'}
          </p>
        </div>
      </Dialog>
    );
  const problem = signup.problem ?? configuration.error?.message;
  return (
    <Dialog open title="Connect WhatsApp" onClose={onClose}>
      <p className="text-sm text-text-muted">
        Facebook will open a window where you choose your Meta business and your WhatsApp number.
        You’ll come straight back here.
      </p>
      <NumberChoice value={kind} onChange={setKind} />
      <ReadyChecklist kind={kind} />
      <p className="mt-3 text-sm text-text-muted">
        Meta charges your own card for WhatsApp conversations.
      </p>
      {problem ? (
        <p role="alert" className="mt-3 text-sm text-danger">
          {problem}
        </p>
      ) : null}
      <div className="mt-6 flex justify-between gap-3 border-t border-border pt-4">
        <Button variant="secondary" onClick={onClose}>
          Back
        </Button>
        <Button
          className="bg-facebook hover:bg-facebook-hover"
          disabled={!signup.ready}
          onClick={() => signup.continueWithFacebook(kind === 'business_app')}
        >
          <Facebook aria-hidden="true" size={18} strokeWidth={2} fill="currentColor" />
          Continue with Facebook
        </Button>
      </div>
    </Dialog>
  );
}
