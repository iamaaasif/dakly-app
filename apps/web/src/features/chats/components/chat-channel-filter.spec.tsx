// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { chatScreenQuerySchema } from '../chat-filters';
import { ChatChannelFilter } from './chat-channel-filter';

vi.mock('../api/chat-channels', () => ({
  useChatChannels: () => ({
    data: {
      items: [
        { kind: 'facebook_page', status: 'connected' },
        { kind: 'whatsapp', status: 'connected' },
      ],
    },
  }),
}));

afterEach(cleanup);

it('uses the visible title as the accessible name for all channels', () => {
  render(<ChatChannelFilter query={chatScreenQuerySchema.parse({})} />);
  expect(screen.getByRole('button', { name: 'All Channels', exact: true })).toBeTruthy();
});

it('includes the visible selection in the accessible name', () => {
  render(<ChatChannelFilter query={chatScreenQuerySchema.parse({ channel: 'whatsapp' })} />);
  expect(screen.getByRole('button', { name: 'WhatsApp, Channels', exact: true })).toBeTruthy();
});
