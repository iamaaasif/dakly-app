import { afterEach, describe, expect, it, vi } from 'vitest';

import type { SessionContext } from '@dakly/contracts/sessions';

import { prefetchStoreQueries } from './server-store-queries';

vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => ({ value: 'session-token' }) }),
}));

const session = {
  contextTag: 'tag-1',
  currentStore: { id: 'store-1' },
} as unknown as SessionContext;

afterEach(() => vi.unstubAllGlobals());

describe('prefetchStoreQueries', () => {
  it('keeps answered queries and leaves failed ones for the browser', async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.endsWith('/good')
        ? Response.json({ value: 1 })
        : Response.json({ error: { code: 'X', message: 'x' } }, { status: 500 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const state = await prefetchStoreQueries(session, (client, request, tag) => [
      client.prefetchQuery({ queryKey: ['good', tag], queryFn: () => request('/good') }),
      client.prefetchQuery({ queryKey: ['bad', tag], queryFn: () => request('/bad') }),
    ]);

    expect(state.queries.map((query) => query.queryKey)).toEqual([['good', 'tag-1']]);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.headers).toMatchObject({
      Cookie: 'dakly_session=session-token',
      'X-Session-Context': 'tag-1',
    });
  });

  it('loads nothing when the session has no shop', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const state = await prefetchStoreQueries({ ...session, currentStore: null }, () => {
      throw new Error('should not run');
    });

    expect(state.queries).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
