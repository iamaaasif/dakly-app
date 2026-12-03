// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it } from 'vitest';

import { VideoGuideScreen } from './video-guide-screen';
import { SessionInteraction } from '@/components/session-interaction';

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});

afterEach(cleanup);

it('opens a lesson and moves to the next lesson in its topic', async () => {
  const user = userEvent.setup();
  render(<VideoGuideScreen topic="getting-started" />);
  const first = screen.getByRole('button', { name: /Connect your Facebook Page/ });
  expect(screen.queryByRole('heading', { name: 'Chats and AI agent' })).toBeNull();
  await user.click(first);
  const panel = screen.getByRole('dialog', { name: 'Connect your Facebook Page' });
  expect(within(panel).getByRole('link', { name: 'Open Integrations' }).getAttribute('href')).toBe(
    '/integrations',
  );
  await user.click(within(panel).getByRole('button', { name: 'Next lesson' }));
  expect(screen.getByRole('dialog', { name: 'Add your business details' })).toBeTruthy();
  fireEvent(panel, new Event('cancel', { cancelable: true }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(first);
});

it('suspends the lesson while the shell verifies the session', async () => {
  const user = userEvent.setup();
  const guide = (blocked: boolean) => (
    <SessionInteraction.Provider value={blocked}>
      <VideoGuideScreen topic="getting-started" />
    </SessionInteraction.Provider>
  );
  const { rerender } = render(guide(false));
  await user.click(screen.getByRole('button', { name: /Connect your Facebook Page/ }));
  expect(screen.getByRole('dialog')).toBeTruthy();
  rerender(guide(true));
  expect(screen.queryByRole('dialog')).toBeNull();
  rerender(guide(false));
  expect(screen.getByRole('dialog')).toBeTruthy();
});
