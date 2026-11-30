import { Facebook, Loader2 } from 'lucide-react';

import { Button } from '@dakly/ui/button';

import { useWhatsAppSignupConfiguration } from '../api/whatsapp-signup';
import { useWhatsAppSignup } from './use-whatsapp-signup';
import { SessionDialog as Dialog } from '@/components/session-dialog';

type WhatsAppConnectDialogProps = { onClose: () => void; onConnected: () => void };

function ReadyChecklist() {
  return (
    <>
      <div className="mt-4 rounded-md bg-surface-muted p-3">
        <p className="text-sm font-semibold">Before you start, have these ready</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
          <li>The Facebook account that manages your business</li>
          <li>A phone number that can receive a code by SMS or call</li>
        </ul>
      </div>
      <p className="mt-3 text-sm font-semibold">
        This number will stop working in the WhatsApp Business app once connected. Keeping both is
        not offered yet.
      </p>
    </>
  );
}

export function WhatsAppConnectDialog({ onClose, onConnected }: WhatsAppConnectDialogProps) {
  const configuration = useWhatsAppSignupConfiguration();
  const signup = useWhatsAppSignup(configuration.data, onConnected);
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
      <ReadyChecklist />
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
          onClick={signup.continueWithFacebook}
        >
          <Facebook aria-hidden="true" size={18} strokeWidth={2} fill="currentColor" />
          Continue with Facebook
        </Button>
      </div>
    </Dialog>
  );
}
