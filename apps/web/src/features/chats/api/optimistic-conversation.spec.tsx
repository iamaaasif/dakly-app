// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, type InfiniteData } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { expect, it, vi } from 'vitest';

import type { ConversationResponse } from '@dakly/contracts/chats';
import { ToastProvider } from '@dakly/ui/toast';

import { useUpdateConversation } from './conversation-actions';
import { useMarkConversationRead } from './conversation-thread';

const request = vi.hoisted(() => vi.fn());
vi.mock('@/lib/store-request', () => ({
  useStoreRequest: () => ({ request, contextTag: 'shop-a' }),
}));

const row = (unreadCount: number) =>
  ({ id: 'chat-id', unreadCount, assigneeUserId: null, status: 'open' }) as ConversationResponse;
const listKey = ['chats', 'shop-a', 'list', {}];
const detailKey = ['chats', 'shop-a', 'conversation', 'chat-id'];

function setup() {
  const client = new QueryClient();
  client.setQueryData<InfiniteData<{ items: ConversationResponse[]; nextCursor: null }>>(listKey, {
    pages: [{ items: [row(3)], nextCursor: null }],
    pageParams: [undefined],
  });
  client.setQueryData(detailKey, row(3));
  const wrapper = ({ children }: PropsWithChildren) => (
    <ToastProvider>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </ToastProvider>
  );
  return { client, wrapper };
}

const listedRow = (client: QueryClient) =>
  client.getQueryData<InfiniteData<{ items: ConversationResponse[] }>>(listKey)?.pages[0]?.items[0];

it('clears the unread number on the list and the chat before the server answers', async () => {
  const { client, wrapper } = setup();
  request.mockReturnValueOnce(new Promise(() => undefined));
  const { result } = renderHook(() => useMarkConversationRead(), { wrapper });
  act(() => result.current.mutate('chat-id'));
  await waitFor(() => expect(listedRow(client)?.unreadCount).toBe(0));
  expect(client.getQueryData<ConversationResponse>(detailKey)?.unreadCount).toBe(0);
});

it('brings the unread number back when marking read fails', async () => {
  const { client, wrapper } = setup();
  request.mockRejectedValueOnce(new Error('offline'));
  const { result } = renderHook(() => useMarkConversationRead(), { wrapper });
  act(() => result.current.mutate('chat-id'));
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(listedRow(client)?.unreadCount).toBe(3);
});

it('shows a new assignee at once and undoes it when the save fails', async () => {
  const { client, wrapper } = setup();
  let fail!: () => void;
  request.mockReturnValueOnce(
    new Promise((_resolve, reject) => {
      fail = () => reject(new Error('Not allowed'));
    }),
  );
  const { result } = renderHook(() => useUpdateConversation('chat-id'), { wrapper });
  act(() => result.current.mutate({ assigneeUserId: 'a2d3b6a1-0000-4000-8000-000000000001' }));
  await waitFor(() =>
    expect(listedRow(client)?.assigneeUserId).toBe('a2d3b6a1-0000-4000-8000-000000000001'),
  );
  fail();
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(listedRow(client)?.assigneeUserId).toBeNull();
  expect(client.getQueryData<ConversationResponse>(detailKey)?.assigneeUserId).toBeNull();
});
