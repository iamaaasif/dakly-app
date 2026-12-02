// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';

import { VideoGuideScreen } from './video-guide-screen';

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
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(first);
});
