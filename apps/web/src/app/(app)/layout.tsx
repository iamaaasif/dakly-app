import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';

import { AppWorkspace } from './app-workspace';
import { AskDaklyButton } from '@/features/assistant/components/ask-dakly-button';
import { NotificationBell } from '@/features/notifications/components/notification-bell';
import { requireSession } from '@/lib/require-session';
import { webSupportWhatsapp } from '@/platform/config/env';

export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = await requireSession();
  const path = ((await headers()).get('x-dakly-path') ?? '').split('?')[0];
  // A user with no shop at all creates one in onboarding; the redirect happens before any paint.
  if (!session.hasMemberships && path !== '/security') redirect('/sign-up/business');
  return (
    <AppWorkspace
      initialContext={session}
      support={webSupportWhatsapp()}
      actions={
        <>
          <AskDaklyButton />
          <NotificationBell />
        </>
      }
    >
      {children}
    </AppWorkspace>
  );
}
