import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterEach, describe, expect, it } from 'vitest';

import { webPageTransport } from './web-page-transport';

let server: Server | undefined;
afterEach(() => {
  server?.closeAllConnections();
  server?.close();
});

async function listen(handler: Parameters<typeof createServer>[1]): Promise<number> {
  server = createServer(handler);
  await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
  return (server.address() as AddressInfo).port;
}

describe('webPageTransport', () => {
  it('connects to the address it was given, whatever the name resolves to', async () => {
    const port = await listen((request, response) => {
      response.setHeader('content-type', 'text/html');
      response.end(`host=${request.headers.host} encoding=${request.headers['accept-encoding']}`);
    });

    const hop = await webPageTransport.requestPage(
      new URL(`http://rumi.example:${port}/p`),
      '127.0.0.1',
      AbortSignal.timeout(2000),
    );
    const body = Buffer.concat(await Array.fromAsync(hop.body)).toString();

    expect(hop.status).toBe(200);
    expect(hop.contentType).toBe('text/html');
    expect(body).toBe(`host=rumi.example:${port} encoding=identity`);
  });

  it('reports a redirect without following it', async () => {
    const port = await listen((_request, response) => {
      response.writeHead(302, { location: 'http://169.254.169.254/' }).end();
    });
    const hop = await webPageTransport.requestPage(
      new URL(`http://rumi.example:${port}/`),
      '127.0.0.1',
      AbortSignal.timeout(2000),
    );
    expect(hop).toMatchObject({ status: 302, location: 'http://169.254.169.254/' });
    hop.close();
  });

  it('stops when the deadline passes while the site is silent', async () => {
    const port = await listen(() => undefined);
    await expect(
      webPageTransport.requestPage(
        new URL(`http://rumi.example:${port}/`),
        '127.0.0.1',
        AbortSignal.timeout(50),
      ),
    ).rejects.toThrow();
  });
});
