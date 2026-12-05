// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { WorkflowPublishDialog } from './workflow-publish-dialog';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('keeps an open workflow confirmation from publishing while disconnected', () => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  const publish = vi.fn();
  render(
    <WorkflowPublishDialog
      count={0}
      paused={false}
      pending={false}
      onClose={vi.fn()}
      onPublish={publish}
    />,
  );
  const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Publish workflow' });
  expect(button.disabled).toBe(false);
  online.mockReturnValue(false);
  act(() => window.dispatchEvent(new Event('offline')));
  expect(button.disabled).toBe(true);
  button.click();
  expect(publish).not.toHaveBeenCalled();
  online.mockReturnValue(true);
  act(() => window.dispatchEvent(new Event('online')));
  expect(button.disabled).toBe(false);
});
