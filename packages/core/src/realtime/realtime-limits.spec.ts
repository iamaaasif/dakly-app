import { describe, expect, it } from 'vitest';

import { clientAddress } from './realtime-address';
import { RealtimeLimits } from './realtime-limits';
import {
  REALTIME_MAX_SOCKETS_PER_STORE,
  REALTIME_UPGRADES_PER_IP_PER_MINUTE,
} from './realtime.config';

describe('RealtimeLimits', () => {
  it('allows the limit of upgrade attempts a minute from one address, then refuses until the minute passes', () => {
    const limits = new RealtimeLimits();
    for (let attempt = 0; attempt < REALTIME_UPGRADES_PER_IP_PER_MINUTE; attempt++)
      expect(limits.allowsAttempt('203.0.113.5', 1_000 + attempt)).toBe(true);
    expect(limits.allowsAttempt('203.0.113.5', 2_000)).toBe(false);
    expect(limits.allowsAttempt('203.0.113.6', 2_000)).toBe(true);
    expect(limits.allowsAttempt('203.0.113.5', 62_000)).toBe(true);
  });

  it('refuses a store past its socket limit even when each user is under theirs', () => {
    const limits = new RealtimeLimits();
    for (let index = 0; index < REALTIME_MAX_SOCKETS_PER_STORE; index++)
      expect(limits.reserve({ storeId: 'store', userId: `user-${index}` })).toBe(true);
    expect(limits.reserve({ storeId: 'store', userId: 'one-more' })).toBe(false);
    limits.release({ storeId: 'store', userId: 'user-0' });
    expect(limits.reserve({ storeId: 'store', userId: 'one-more' })).toBe(true);
  });
});

describe('clientAddress', () => {
  const trusted = (address: string) => address === '10.0.0.1' || address === '10.0.0.2';

  it('ignores forwarded headers from a peer that is not a trusted proxy', () => {
    expect(clientAddress('198.51.100.9', '1.2.3.4', trusted)).toBe('198.51.100.9');
  });

  it('takes the right-most address that is not a trusted proxy', () => {
    expect(clientAddress('10.0.0.1', '9.9.9.9, 203.0.113.7, 10.0.0.2', trusted)).toBe(
      '203.0.113.7',
    );
  });

  it('falls back to the peer when the header is not a list of addresses', () => {
    expect(clientAddress('10.0.0.1', 'not-an-ip', trusted)).toBe('10.0.0.1');
  });
});
