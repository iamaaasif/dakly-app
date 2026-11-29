import { isIP } from 'node:net';

import { Injectable } from '@nestjs/common';

import { extractPageText } from './page-text';
import { isPublicAddress } from './public-address';
import { webPageTransport, type PageHop, type WebPageTransport } from './web-page-transport';

export const webPageMaxBytes = 5 * 1024 * 1024;
export const webPageMaxRedirects = 3;
export const webPageTimeoutMilliseconds = 10_000;

export type WebPageRejection =
  | 'url_invalid'
  | 'address_blocked'
  | 'too_many_redirects'
  | 'too_large'
  | 'timeout'
  | 'unreachable'
  | 'http_error'
  | 'not_a_page'
  | 'empty';

export type WebPageResult =
  | { kind: 'page'; finalUrl: string; title: string | null; text: string }
  | { kind: 'rejected'; reason: WebPageRejection };

const redirectStatuses = new Set([301, 302, 303, 307, 308]);
const readableTypes = /^(text\/html|application\/xhtml\+xml|text\/plain)$/i;

// A shop owner's link is untrusted: it may point at our own network. Every hop is checked
// again, because a redirect or a second DNS answer can lead somewhere the first URL did not.
export async function fetchWebPage(
  link: string,
  transport: WebPageTransport = webPageTransport,
  { timeoutMilliseconds = webPageTimeoutMilliseconds } = {},
): Promise<WebPageResult> {
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), timeoutMilliseconds);
  try {
    return await follow(link, transport, deadline.signal);
  } catch {
    // The deadline aborts the request and the body read, so an abort here means it ran out.
    return { kind: 'rejected', reason: deadline.signal.aborted ? 'timeout' : 'unreachable' };
  } finally {
    clearTimeout(timer);
  }
}

async function follow(
  link: string,
  transport: WebPageTransport,
  signal: AbortSignal,
): Promise<WebPageResult> {
  let url = parseLink(link);
  for (let redirects = 0; ; redirects += 1) {
    if (!url) return { kind: 'rejected', reason: 'url_invalid' };
    const address = await publicAddress(url, transport);
    if (!address) return { kind: 'rejected', reason: 'address_blocked' };

    const hop = await transport.requestPage(url, address, signal);
    if (!redirectStatuses.has(hop.status)) return readPage(url, hop);
    hop.close();
    if (redirects === webPageMaxRedirects)
      return { kind: 'rejected', reason: 'too_many_redirects' };
    url = parseLink(hop.location, url);
  }
}

function parseLink(link: string | null, base?: URL): URL | null {
  if (!link) return null;
  try {
    const url = new URL(link, base);
    const port = url.port === '' || url.port === '80' || url.port === '443';
    const web = url.protocol === 'http:' || url.protocol === 'https:';
    return web && port && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

// Returns an address every DNS answer agrees is public, or null when any answer is internal.
async function publicAddress(url: URL, transport: WebPageTransport): Promise<string | null> {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host) ? [host] : await transport.resolveHost(host);
  const first = addresses[0];
  return first && addresses.every(isPublicAddress) ? first : null;
}

async function readPage(url: URL, hop: PageHop): Promise<WebPageResult> {
  try {
    const refusal = refuseHop(hop);
    if (refusal) return { kind: 'rejected', reason: refusal };
    const bytes = await readLimited(hop.body);
    if (!bytes) return { kind: 'rejected', reason: 'too_large' };

    const body = decode(bytes, hop.contentType);
    const plain = /^text\/plain/i.test(hop.contentType ?? '');
    const { title, text } = plain ? { title: null, text: body.trim() } : extractPageText(body);
    return text
      ? { kind: 'page', finalUrl: url.toString(), title, text }
      : { kind: 'rejected', reason: 'empty' };
  } finally {
    hop.close();
  }
}

function refuseHop(hop: PageHop): WebPageRejection | null {
  if (hop.status < 200 || hop.status >= 300) return 'http_error';
  const contentType = hop.contentType?.split(';')[0]?.trim() ?? 'text/html';
  const encoded = hop.contentEncoding && hop.contentEncoding.toLowerCase() !== 'identity';
  return readableTypes.test(contentType) && !encoded ? null : 'not_a_page';
}

async function readLimited(body: AsyncIterable<Uint8Array>): Promise<Buffer | null> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of body) {
    size += chunk.length;
    if (size > webPageMaxBytes) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function decode(bytes: Uint8Array, contentType: string | null): string {
  const label = /charset=["']?([\w-]+)/i.exec(contentType ?? '')?.[1] ?? 'utf-8';
  try {
    return new TextDecoder(label).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

@Injectable()
export class WebPageFetcher {
  fetch(link: string): Promise<WebPageResult> {
    return fetchWebPage(link);
  }
}
