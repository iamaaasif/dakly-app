// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';

import { Api } from './api';

async function sentBody(url: string) {
  window.history.replaceState({}, '', url);
  const fetcher = vi.fn(async () => new Response('{"stored":true}', { status: 200 }));
  await new Api('https://api.test/public/website-chat', fetcher).send({
    clientMessageId: 'c1',
    text: 'hi',
  });
  const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
  return JSON.parse(String(init.body)) as { pageUrl?: string };
}

it('sends the page the visitor is on without the query or fragment', async () => {
  const body = await sentBody('/shoes/red?utm=ad&email=a@b.c#top');
  expect(body.pageUrl).toBe(`${window.location.origin}/shoes/red`);
});

it('leaves the page out when the address is too long for the API', async () => {
  const body = await sentBody(`/${'a'.repeat(600)}`);
  expect(body.pageUrl).toBeUndefined();
});
