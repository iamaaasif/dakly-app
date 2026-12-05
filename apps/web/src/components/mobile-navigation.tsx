'use client';
import { LogOut, Menu, X } from 'lucide-react';
import { useEffect, useRef, type KeyboardEvent } from 'react';

import type { SessionContext } from '@dakly/contracts/sessions';
import { Button } from '@dakly/ui/button';

import { DaklyWordmark } from './dakly-wordmark';
import { ShellNavigation } from './shell-navigation';

type MobileNavigationProps = {
  session: SessionContext;
  blocked: boolean;
  onSignOut: () => Promise<void>;
};
export function MobileNavigation({ session, blocked, onSignOut }: MobileNavigationProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (blocked) dialog.current?.close();
  }, [blocked]);
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 768px)');
    const close = () => {
      if (desktop.matches) dialog.current?.close();
    };
    desktop.addEventListener('change', close);
    return () => desktop.removeEventListener('change', close);
  }, []);
  return (
    <>
      <Button
        ref={trigger}
        variant="secondary"
        className="shrink-0 px-2 md:hidden"
        aria-label="Open navigation"
        onClick={() => dialog.current?.showModal()}
      >
        <Menu aria-hidden="true" size={20} />
      </Button>
      <dialog
        ref={dialog}
        onKeyDown={trapNavigationFocus}
        aria-labelledby="navigation-title"
        onClose={() => trigger.current?.focus()}
        className="fixed inset-y-0 left-0 m-0 h-dvh max-h-none w-62 max-w-full border-r border-border bg-surface pt-14 text-text backdrop:bg-inverse/50"
      >
        <h2 id="navigation-title" className="sr-only">
          Navigation
        </h2>
        <div className="absolute top-4 left-4">
          <DaklyWordmark />
        </div>
        <Button
          variant="secondary"
          className="absolute top-3 right-3 px-2"
          aria-label="Close navigation"
          onClick={() => dialog.current?.close()}
        >
          <X aria-hidden="true" size={20} />
        </Button>
        <div className="flex h-full min-h-0 flex-col">
          <ShellNavigation session={session} onNavigate={() => dialog.current?.close()} />
          <MobileSignOut onSignOut={onSignOut} />
        </div>
      </dialog>
    </>
  );
}

function MobileSignOut({ onSignOut }: { onSignOut: () => Promise<void> }) {
  return (
    <div className="shrink-0 border-t border-border px-3 py-2.5">
      <button
        type="button"
        onClick={() => void onSignOut()}
        className="flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-danger hover:bg-danger-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <LogOut aria-hidden="true" size={16} />
        Sign out
      </button>
    </div>
  );
}

function trapNavigationFocus(event: KeyboardEvent<HTMLDialogElement>) {
  if (event.key !== 'Tab') return;
  const elements = event.currentTarget.querySelectorAll<HTMLElement>(
    'button:not(:disabled), a[href]',
  );
  const first = elements[0],
    last = elements[elements.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last?.focus();
  }
  if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first?.focus();
  }
}
