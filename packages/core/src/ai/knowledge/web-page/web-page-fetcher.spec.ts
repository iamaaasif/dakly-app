import { describe, expect, it } from 'vitest';

import { fetchWebPage, webPageMaxBytes } from './web-page-fetcher';
import type { PageHop, WebPageTransport } from './web-page-transport';

type Site = { status?: number; location?: string; type?: string; body?: string | Uint8Array[] };

function transportFor(sites: Record<string, Site>, dns: Record<string, string[]> = {}) {
  const requests: { url: string; address: string }[] = [];
  const transport: WebPageTransport = {
    resolveHost: (hostname) => Promise.resolve(dns[hostname] ?? ['93.184.216.34']),
    requestPage(url, address) {
      requests.push({ url: url.toString(), address });
      const site = sites[url.toString()];
      if (!site) return Promise.reject(new Error('connection refused'));
      const chunks = typeof site.body === 'string' ? [Buffer.from(site.body)] : (site.body ?? []);
      const hop: PageHop = {
        status: site.status ?? 200,
        location: site.location ?? null,
        contentType: site.type ?? 'text/html; charset=utf-8',
        contentEncoding: null,
        body: (async function* () {
          for (const chunk of chunks) yield chunk;
        })(),
        close: () => undefined,
      };
      return Promise.resolve(hop);
    },
  };
  return { transport, requests };
}

describe('fetchWebPage', () => {
  it('returns the text and title of a page', async () => {
    const { transport, requests } = transportFor({
      'https://rumi.example/delivery': {
        body: '<title>ডেলিভারি</title><p>ঢাকায় ৬০ টাকা, Dhaka-r baire 120 taka</p>',
      },
    });

    await expect(fetchWebPage('https://rumi.example/delivery', transport)).resolves.toEqual({
      kind: 'page',
      finalUrl: 'https://rumi.example/delivery',
      title: 'ডেলিভারি',
      text: 'ঢাকায় ৬০ টাকা, Dhaka-r baire 120 taka',
    });
    expect(requests).toEqual([{ url: 'https://rumi.example/delivery', address: '93.184.216.34' }]);
  });

  it.each([
    'http://127.0.0.1/admin',
    'http://[::1]/',
    'http://169.254.169.254/latest/meta-data',
    'http://2130706433/',
    'http://0x7f.1/',
    'http://[::ffff:10.0.0.1]/',
    'http://10.0.0.5:80/',
  ])('refuses the internal address in %s without connecting', async (link) => {
    const { transport, requests } = transportFor({});
    await expect(fetchWebPage(link, transport)).resolves.toEqual({
      kind: 'rejected',
      reason: 'address_blocked',
    });
    expect(requests).toEqual([]);
  });

  it('refuses a name that resolves to an internal address, even when another answer is public', async () => {
    const { transport, requests } = transportFor(
      {},
      { 'evil.example': ['93.184.216.34', '10.0.0.7'] },
    );
    await expect(fetchWebPage('https://evil.example/', transport)).resolves.toEqual({
      kind: 'rejected',
      reason: 'address_blocked',
    });
    expect(requests).toEqual([]);
  });

  it.each([
    'ftp://rumi.example/file',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'https://user:pass@rumi.example/',
    'https://rumi.example:8443/',
    'not a link',
  ])('refuses the link %s', async (link) => {
    const { transport } = transportFor({});
    await expect(fetchWebPage(link, transport)).resolves.toEqual({
      kind: 'rejected',
      reason: 'url_invalid',
    });
  });

  it('follows a redirect to another public page', async () => {
    const { transport } = transportFor({
      'http://rumi.example/': { status: 301, location: 'https://rumi.example/home' },
      'https://rumi.example/home': { body: '<p>Welcome</p>' },
    });
    await expect(fetchWebPage('http://rumi.example/', transport)).resolves.toMatchObject({
      kind: 'page',
      finalUrl: 'https://rumi.example/home',
    });
  });

  it('refuses a redirect that leads to an internal address', async () => {
    const { transport, requests } = transportFor({
      'https://rumi.example/': { status: 302, location: 'http://169.254.169.254/latest' },
    });
    await expect(fetchWebPage('https://rumi.example/', transport)).resolves.toEqual({
      kind: 'rejected',
      reason: 'address_blocked',
    });
    expect(requests).toHaveLength(1);
  });

  it('follows three redirects and stops at the fourth', async () => {
    const hops = Object.fromEntries(
      [1, 2, 3, 4].map((number) => [
        `https://rumi.example/${number}`,
        { status: 302, location: `/${number + 1}` },
      ]),
    );
    const { transport } = transportFor({
      ...hops,
      'https://rumi.example/4': { body: '<p>Done</p>' },
    });
    await expect(fetchWebPage('https://rumi.example/1', transport)).resolves.toMatchObject({
      kind: 'page',
    });

    const loop = transportFor({
      'https://rumi.example/1': { status: 302, location: '/1' },
    });
    await expect(fetchWebPage('https://rumi.example/1', loop.transport)).resolves.toEqual({
      kind: 'rejected',
      reason: 'too_many_redirects',
    });
    expect(loop.requests).toHaveLength(4);
  });

  it('refuses a page over the size limit', async () => {
    const piece = new Uint8Array(1024 * 1024).fill(97);
    const { transport } = transportFor({
      'https://rumi.example/big': {
        body: Array.from({ length: webPageMaxBytes / piece.length + 1 }, () => piece),
      },
    });
    await expect(fetchWebPage('https://rumi.example/big', transport)).resolves.toEqual({
      kind: 'rejected',
      reason: 'too_large',
    });
  });

  it.each([
    [{ status: 404, body: 'gone' }, 'http_error'],
    [{ status: 503, body: 'down' }, 'http_error'],
    [{ type: 'application/pdf', body: '%PDF' }, 'not_a_page'],
    [{ type: 'image/png', body: 'x' }, 'not_a_page'],
    [{ body: '<script>1</script><p> </p>' }, 'empty'],
  ] as const)('rejects %j as %s', async (site, reason) => {
    const { transport } = transportFor({ 'https://rumi.example/': site });
    await expect(fetchWebPage('https://rumi.example/', transport)).resolves.toEqual({
      kind: 'rejected',
      reason,
    });
  });

  it('reports a connection failure as unreachable', async () => {
    const { transport } = transportFor({});
    await expect(fetchWebPage('https://nothing.example/', transport)).resolves.toEqual({
      kind: 'rejected',
      reason: 'unreachable',
    });
  });

  it('gives up with a timeout when the site never answers', async () => {
    const transport: WebPageTransport = {
      resolveHost: () => Promise.resolve(['93.184.216.34']),
      requestPage: (_url, _address, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    };
    await expect(
      fetchWebPage('https://slow.example/', transport, { timeoutMilliseconds: 20 }),
    ).resolves.toEqual({ kind: 'rejected', reason: 'timeout' });
  });
});
