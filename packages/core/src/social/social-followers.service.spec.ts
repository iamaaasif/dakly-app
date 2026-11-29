import { describe, expect, it } from 'vitest';

import { FakeMetaPublishingDriver } from '@dakly/providers/social/meta/fake-meta-publishing-driver';
import { MetaPublishingError } from '@dakly/providers/social/meta-publishing-driver';

import type { ChannelConnectionsService } from '../channels/channel-connections.service';
import type { Clock } from '../platform/clock';
import type { EnvelopeEncryption } from '../platform/crypto/envelope-encryption';
import { SocialFollowersService } from './social-followers.service';

const now = new Date('2026-11-29T00:00:00Z');
const storeId = '00000000-0000-4000-8000-000000000001';

function setup(driver = new FakeMetaPublishingDriver()) {
  const saved: { id: string; count: number }[] = [];
  const rejected: string[] = [];
  const channels = {
    activePostingConnectionIds: async () => ['a', 'b'],
    postingCredential: async (_store: string, id: string) => ({
      kind: 'facebook_page' as const,
      ciphertext: Buffer.from(id),
      keyVersion: 1,
      expiresAt: null,
      externalAccountId: `page-${id}`,
    }),
    recordFollowerCount: async (_store: string, id: string, count: number) => {
      saved.push({ id, count });
    },
    recordRejectedToken: async (_store: string, id: string) => {
      rejected.push(id);
    },
  } as unknown as ChannelConnectionsService;
  const encryption = { decrypt: () => Buffer.from('token') } as unknown as EnvelopeEncryption;
  const clock = { now: () => now } as Clock;
  const service = new SocialFollowersService(channels, driver, encryption, clock);
  return { service, saved, rejected };
}

describe('SocialFollowersService', () => {
  it('saves the count Meta gives for each connected account', async () => {
    const driver = new FakeMetaPublishingDriver();
    driver.setFollowers('page-a', 1200);
    driver.setFollowers('page-b', 87);
    const { service, saved } = setup(driver);
    await service.refreshStore(storeId);
    expect(saved).toEqual([
      { id: 'a', count: 1200 },
      { id: 'b', count: 87 },
    ]);
  });

  it('keeps the last count when Meta gives none', async () => {
    const driver = new FakeMetaPublishingDriver();
    driver.setFollowers('page-b', 87);
    const { service, saved } = setup(driver);
    await service.refreshStore(storeId);
    expect(saved).toEqual([{ id: 'b', count: 87 }]);
  });

  it('reads the other accounts and then asks for a retry when Meta is rate limited', async () => {
    const driver = new FakeMetaPublishingDriver();
    driver.setFollowers('page-b', 87);
    const original = driver.accountFollowers.bind(driver);
    driver.accountFollowers = async (account) => {
      if (account.accountId === 'page-a') throw new MetaPublishingError('retryable');
      return original(account);
    };
    const { service, saved } = setup(driver);
    await expect(service.refreshStore(storeId)).rejects.toMatchObject({ code: 'retryable' });
    expect(saved).toEqual([{ id: 'b', count: 87 }]);
  });

  it('records a rejected token and does not retry it', async () => {
    const driver = new FakeMetaPublishingDriver();
    driver.accountFollowers = async () => {
      throw new MetaPublishingError('auth_error');
    };
    const { service, rejected } = setup(driver);
    await service.refreshStore(storeId);
    expect(rejected).toEqual(['a', 'b']);
  });
});
