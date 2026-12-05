import { dehydrate, QueryClient, type DehydratedState } from '@tanstack/react-query';
import { cookies } from 'next/headers';


import type { SessionContext } from '@dakly/contracts/sessions';
import { ApiError, readJson } from '@dakly/ui/api-client';

import type { StoreRequest } from './store-request';
import { webApiUrl } from '@/platform/config/env';

// A slow answer must not hold the page back: the screen fetches whatever is missing itself.
const prefetchTimeoutMilliseconds = 1_500;

// Loads the first screenful on the server so it arrives in the HTML and the screen skips its
// loading state. Queries that fail or time out are left out and load in the browser as before.
export async function prefetchStoreQueries(
  session: SessionContext,
  load: (client: QueryClient, request: StoreRequest, contextTag: string) => Promise<unknown>[],
): Promise<DehydratedState> {
  const client = new QueryClient();
  const cookie = (await cookies()).get('dakly_session');
  if (cookie && session.currentStore)
    await Promise.all(
      load(client, serverRequest(cookie.value, session.contextTag), session.contextTag),
    );
  return dehydrate(client);
}

function serverRequest(sessionToken: string, contextTag: string): StoreRequest {
  return async <T>(path: string) => {
    const response = await fetch(`${webApiUrl()}${path}`, {
      headers: { Cookie: `dakly_session=${sessionToken}`, 'X-Session-Context': contextTag },
      cache: 'no-store',
      signal: AbortSignal.timeout(prefetchTimeoutMilliseconds),
    });
    if (!response.ok)
      throw new ApiError('REQUEST_FAILED', 'Could not load this page.', undefined, response.status);
    return readJson<T>(response);
  };
}
