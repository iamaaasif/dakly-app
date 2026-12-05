import type { InfiniteData, QueryClient, QueryKey } from '@tanstack/react-query';

import type { ConversationResponse } from '@dakly/contracts/chats';

type Page = { items: ConversationResponse[]; nextCursor: string | null };
type Snapshot = [QueryKey, unknown][];

// Shows a change on the open chat and on every list row at once, and returns the way back.
export async function patchConversationEverywhere(
  client: QueryClient,
  target: { contextTag: string | undefined; id: string },
  patch: Partial<ConversationResponse>,
) {
  const { contextTag, id } = target;
  const listKey = ['chats', contextTag, 'list'];
  const detailKey = ['chats', contextTag, 'conversation', id];
  await Promise.all([
    client.cancelQueries({ queryKey: listKey }),
    client.cancelQueries({ queryKey: detailKey }),
  ]);
  const snapshot: Snapshot = [
    ...client.getQueriesData({ queryKey: listKey }),
    ...client.getQueriesData({ queryKey: detailKey }),
  ];
  client.setQueriesData<InfiniteData<Page>>({ queryKey: listKey }, (data) =>
    data
      ? {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            items: page.items.map((item) => (item.id === id ? { ...item, ...patch } : item)),
          })),
        }
      : data,
  );
  client.setQueryData<ConversationResponse>(detailKey, (data) =>
    data ? { ...data, ...patch } : data,
  );
  return () => {
    for (const [key, data] of snapshot) client.setQueryData(key, data);
  };
}
