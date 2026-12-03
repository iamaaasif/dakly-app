const shopLists = ['admin-shops'] as const;

export const shopsKeys = {
  lists: shopLists,
  list: (query: string) => [...shopLists, query] as const,
  detail: (storeId: string) => ['admin-shop', storeId] as const,
};
