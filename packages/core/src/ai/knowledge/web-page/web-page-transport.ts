import { lookup } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import { isIP, type LookupFunction } from 'node:net';

export type PageHop = {
  status: number;
  location: string | null;
  contentType: string | null;
  contentEncoding: string | null;
  body: AsyncIterable<Uint8Array>;
  close(): void;
};

export type WebPageTransport = {
  resolveHost(hostname: string): Promise<string[]>;
  // Connects to the given address only, so a second DNS answer cannot swap in an internal one.
  requestPage(url: URL, address: string, signal: AbortSignal): Promise<PageHop>;
};

export const webPageTransport: WebPageTransport = {
  async resolveHost(hostname) {
    const answers = await lookup(hostname, { all: true });
    return answers.map((answer) => answer.address);
  },

  requestPage(url, address, signal) {
    const family = isIP(address);
    const pinnedLookup: LookupFunction = (_hostname, options, callback) => {
      if (options.all) callback(null, [{ address, family }]);
      else callback(null, address, family);
    };
    const transport = url.protocol === 'https:' ? https : http;
    return new Promise((resolve, reject) => {
      const request = transport.request(
        url,
        {
          method: 'GET',
          signal,
          lookup: pinnedLookup,
          headers: {
            'user-agent': 'DaklyBot/1.0 (+https://dakly.com)',
            accept: 'text/html,application/xhtml+xml,text/plain;q=0.8',
            // Compressed bodies can be far bigger than the size limit allows.
            'accept-encoding': 'identity',
          },
        },
        (response) =>
          resolve({
            status: response.statusCode ?? 0,
            location: response.headers.location ?? null,
            contentType: response.headers['content-type'] ?? null,
            contentEncoding: response.headers['content-encoding'] ?? null,
            body: response,
            close: () => response.destroy(),
          }),
      );
      request.on('error', reject);
      request.end();
    });
  },
};
