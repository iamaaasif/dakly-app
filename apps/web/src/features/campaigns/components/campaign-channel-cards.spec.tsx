// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { CampaignChannelCards } from './campaign-channel-cards';

afterEach(cleanup);

const reach = { whatsapp: 2138, sms: 1840, messenger: 1019, instagram: 597 };
const handlers = {
  onChooseSms: vi.fn(),
  onChooseWhatsApp: vi.fn(),
  onChooseMessenger: vi.fn(),
};

it('shows how many customers can receive each available channel', () => {
  render(<CampaignChannelCards reach={reach} focusSms={false} hasMessengerPage {...handlers} />);
  expect(screen.getByText('2,138 customers can receive')).toBeTruthy();
  expect(screen.queryByText('1,840 customers can receive')).toBeNull();
  expect(screen.getByText('1,019 customers can receive')).toBeTruthy();
  expect(screen.getByText('597 customers can receive')).toBeTruthy();
});

it('says Counting until the counts arrive', () => {
  render(<CampaignChannelCards focusSms={false} hasMessengerPage {...handlers} />);
  expect(screen.getAllByText('Counting…')).toHaveLength(3);
});

it('leaves SMS and Instagram DM disabled as coming soon', () => {
  render(<CampaignChannelCards reach={reach} focusSms={false} hasMessengerPage {...handlers} />);
  const button = screen.getByRole('button', { name: 'Create Instagram DM' });
  expect(button.hasAttribute('disabled')).toBe(true);
  expect(screen.getAllByText('Coming soon').length).toBeGreaterThan(0);
  expect(screen.getByRole('button', { name: 'Create SMS' }).hasAttribute('disabled')).toBe(true);
});

it('asks to connect a Page before Messenger can be chosen', () => {
  render(
    <CampaignChannelCards reach={reach} focusSms={false} hasMessengerPage={false} {...handlers} />,
  );
  expect(screen.queryByRole('button', { name: 'Create Messenger message' })).toBeNull();
  expect(screen.getByText('Connect first')).toBeTruthy();
});

it('opens a WhatsApp campaign from its card', () => {
  render(<CampaignChannelCards reach={reach} focusSms={false} hasMessengerPage {...handlers} />);
  fireEvent.click(screen.getByRole('button', { name: 'Create WhatsApp message' }));
  expect(handlers.onChooseWhatsApp).toHaveBeenCalledOnce();
});
