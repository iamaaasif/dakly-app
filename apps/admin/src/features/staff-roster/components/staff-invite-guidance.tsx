'use client';

import { useState } from 'react';

import { Button } from '@dakly/ui/button';
import { Dialog } from '@dakly/ui/dialog';

export function StaffInviteGuidance() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        How to invite staff
      </Button>
      <Dialog title="How to invite staff" open={open} onClose={() => setOpen(false)}>
        <ol className="list-decimal space-y-3 pl-5 text-sm">
          <li>
            Give a trusted-host operator the requested role and reason through your staff onboarding
            process.
          </li>
          <li>
            The operator verifies the employee’s Cloudflare Access identity and attests their
            company email, personal email addresses and phone.
          </li>
          <li>
            The operator delivers a one-use enrollment proof privately. It expires after 24 hours.
            The employee opens the staff enrollment page and sets up a password and a passkey or
            authenticator app.
          </li>
        </ol>
      </Dialog>
    </>
  );
}
