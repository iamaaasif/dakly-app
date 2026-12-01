import { useEffect, useRef, useState } from 'react';

import type { WhatsAppSignupConfiguration } from '@dakly/contracts/channels';

import { useConnectWhatsApp } from '../api/whatsapp-signup';
import { loadFacebookSdk, openSignup, readSignupMessage, type SignupOutcome } from './facebook-sdk';

export type WhatsAppSignupStep = 'intro' | 'waiting' | 'saving';

type Finished = Extract<SignupOutcome, { kind: 'finished' }>;

// Meta reports the new number and hands over a code separately; the shop is connected once both are in.
// The pop-up must open inside the click, so the SDK is loaded before the button works.
function useFacebookSdk(configuration: WhatsAppSignupConfiguration | undefined) {
  const [sdk, setSdk] = useState<Awaited<ReturnType<typeof loadFacebookSdk>> | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  useEffect(() => {
    if (!configuration) return;
    let current = true;
    loadFacebookSdk(configuration.appId).then(
      (loaded) => current && setSdk(loaded),
      () => current && setLoadFailed(true),
    );
    return () => {
      current = false;
    };
  }, [configuration]);
  return { sdk, loadFailed };
}

export function useWhatsAppSignup(
  configuration: WhatsAppSignupConfiguration | undefined,
  onConnected: () => void,
) {
  const [step, setStep] = useState<WhatsAppSignupStep>('intro');
  const [failure, setFailure] = useState<string | null>(null);
  const finished = useRef<Finished | null>(null);
  const code = useRef<string | null>(null);
  const open = useRef(false);
  const connect = useConnectWhatsApp();
  const { mutate } = connect;

  const { sdk, loadFailed } = useFacebookSdk(configuration);

  // The pop-up can report before the click handler returns, so the listener outlives the click.
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      const outcome = readSignupMessage(event);
      if (!outcome || !open.current) return;
      if (outcome.kind === 'cancelled') return back('WhatsApp setup was not finished. Try again.');
      finished.current = outcome;
      submit();
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- back and submit only use refs and stable setters
  }, []);

  function back(message: string) {
    open.current = false;
    finished.current = null;
    code.current = null;
    setFailure(message);
    setStep('intro');
  }

  function submit() {
    if (!finished.current || !code.current) return;
    const { wabaId, phoneNumberId, coexistence } = finished.current;
    open.current = false;
    setStep('saving');
    mutate(
      { code: code.current, wabaId, phoneNumberId, coexistence },
      { onSuccess: onConnected, onError: (error) => back(error.message) },
    );
  }

  function continueWithFacebook(keepBusinessApp: boolean) {
    if (!configuration || !sdk) return;
    setFailure(null);
    finished.current = null;
    code.current = null;
    open.current = true;
    setStep('waiting');
    openSignup(sdk, { configId: configuration.configId, keepBusinessApp }, (received) => {
      if (!received) return back('WhatsApp setup was not finished. Try again.');
      code.current = received;
      submit();
    });
  }

  const problem =
    failure ??
    (loadFailed ? 'Facebook could not be loaded. Check your connection and try again.' : null);
  return { step, problem, ready: Boolean(sdk), continueWithFacebook };
}
