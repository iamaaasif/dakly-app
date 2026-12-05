// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { OfflineNotice } from './offline-notice';

const offlineMessage = 'You’re offline. Check your internet connection.';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('shows the offline notice when the browser is already offline', () => {
  vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
  render(<OfflineNotice />);
  expect(screen.getByText(offlineMessage).getAttribute('aria-live')).toBe('polite');
});

it('shows the offline notice on disconnect and clears it after reconnecting', () => {
  const connection = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(true);
  render(<OfflineNotice />);
  expect(screen.queryByText(offlineMessage)).toBeNull();

  connection.mockReturnValue(false);
  act(() => {
    window.dispatchEvent(new Event('offline'));
  });
  expect(screen.getByText(offlineMessage)).toBeTruthy();

  connection.mockReturnValue(true);
  act(() => {
    window.dispatchEvent(new Event('online'));
  });
  expect(screen.queryByText(offlineMessage)).toBeNull();
});
