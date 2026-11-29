import { isIP } from 'node:net';

// The client address for rate limits. Fastify works this out for routes, but an upgrade skips
// its hooks. Forwarded headers count only when the direct peer is a trusted proxy; the address
// is the right-most one that is not itself a trusted proxy.
export function clientAddress(
  peer: string | undefined,
  forwardedFor: string | string[] | undefined,
  isTrustedProxy: (address: string) => boolean,
): string {
  const direct = peer ?? '';
  if (!isTrustedProxy(direct) || typeof forwardedFor !== 'string') return direct;
  const chain = forwardedFor.split(',').map((entry) => entry.trim());
  if (chain.length > 16 || chain.some((entry) => isIP(entry) === 0)) return direct;
  return chain.reverse().find((entry) => !isTrustedProxy(entry)) ?? direct;
}
