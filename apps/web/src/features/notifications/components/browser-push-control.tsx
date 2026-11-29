'use client';
import { Button } from '@dakly/ui/button';

import { type BrowserPushState, useBrowserPush } from '../hooks/use-browser-push';

const stateText: Record<BrowserPushState, string> = {
  checking: 'Checking this device.',
  unsupported: 'This browser cannot show push alerts.',
  blocked: 'Push is blocked for Dakly in this browser. Allow it in the browser’s site settings.',
  off: 'Push is off on this device.',
  on: 'Push is on for this device.',
};

export function BrowserPushControl() {
  const { state, error, turnOn, turnOff } = useBrowserPush();
  return (
    <div className="space-y-2">
      <p className="font-semibold">This device</p>
      <p role="status" className="text-sm text-text-muted">
        {stateText[state]}
      </p>
      {state === 'off' ? (
        <Button type="button" variant="secondary" onClick={() => void turnOn()}>
          Turn on push here
        </Button>
      ) : null}
      {state === 'on' ? (
        <Button type="button" variant="secondary" onClick={() => void turnOff()}>
          Turn off push here
        </Button>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
