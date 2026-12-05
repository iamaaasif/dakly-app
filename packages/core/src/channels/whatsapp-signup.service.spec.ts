import { describe, expect, it, vi } from 'vitest';

import type { StoreAccess } from '@dakly/contracts/team';
import { MetaRequestError } from '@dakly/providers/channel/channel-driver';
import {
  fakeWhatsAppAccountId,
  fakeWhatsAppNumber,
  fakeWhatsAppSignupCode,
  FakeMetaChannelDriver,
} from '@dakly/providers/channel/meta/fake-meta-channel-driver';

import type { Clock } from '../platform/clock';
import type { EnvelopeEncryption } from '../platform/crypto/envelope-encryption';
import type { StoreTransaction } from '../platform/database/store-transaction';
import type { OutboxService } from '../platform/outbox/outbox.service';
import type { TeamService } from '../team/team.service';
import type { ChannelConnectionsRepository } from './channel-connections.repository';
import { WhatsAppSignupService } from './whatsapp-signup.service';

const access = {} as StoreAccess;
const input = {
  code: fakeWhatsAppSignupCode,
  wabaId: fakeWhatsAppAccountId,
  phoneNumberId: fakeWhatsAppNumber.id,
  coexistence: false,
};

function build({
  canManage = true,
  foreignOwner = false,
  expiresInSeconds = null,
}: { canManage?: boolean; foreignOwner?: boolean; expiresInSeconds?: number | null } = {}) {
  const driver = new FakeMetaChannelDriver('https://shop.example.test/meta');
  const register = vi.spyOn(driver, 'registerNumber');
  // Raised here so the test shares the service's own error class.
  vi.spyOn(driver, 'exchangeSignupCode').mockImplementation(async (code) => {
    if (code !== fakeWhatsAppSignupCode) throw new MetaRequestError('auth_error');
    return { accessToken: 'fake-whatsapp-business-credential', expiresInSeconds };
  });
  const clock = { now: vi.fn(() => new Date('2026-11-30T00:00:00Z')) };
  const saveMeta = vi.fn(async () => ({ id: 'connection-1', connected: true, created: true }));
  const publish = vi.fn(async () => undefined);
  const service = new WhatsAppSignupService(
    driver,
    {
      encrypt: () => ({ ciphertext: Buffer.from('sealed'), keyVersion: 1 }),
    } as unknown as EnvelopeEncryption,
    { canManageChannelConnections: () => canManage } as unknown as TeamService,
    {
      hasForeignOwner: async () => foreignOwner,
      saveMeta,
      stampConnectionStart: async () => undefined,
    } as unknown as ChannelConnectionsRepository,
    { runLocked: (_storeId: string, work: () => unknown) => work() } as unknown as StoreTransaction,
    { publish } as unknown as OutboxService,
    clock as unknown as Clock,
  );
  return { service, register, saveMeta, publish, clock };
}

describe('WhatsAppSignupService', () => {
  it('saves the number with its business account, quality and tier, and announces it', async () => {
    const { service, register, saveMeta, publish } = build();
    await expect(service.connect('store-1', 'user-1', access, input)).resolves.toEqual({
      id: 'connection-1',
    });
    expect(register).toHaveBeenCalledOnce();
    expect(saveMeta).toHaveBeenCalledWith(
      'store-1',
      expect.objectContaining({
        kind: 'whatsapp',
        externalAccountId: fakeWhatsAppNumber.id,
        displayName: fakeWhatsAppNumber.verifiedName,
        tokenExpiresAt: null,
        settings: {
          whatsappBusinessAccountId: fakeWhatsAppAccountId,
          displayPhoneNumber: fakeWhatsAppNumber.displayPhoneNumber,
        },
        whatsappQualityRating: 'GREEN',
        whatsappMessagingTier: 'TIER_1K',
      }),
      expect.any(Date),
    );
    expect(publish).toHaveBeenCalledWith(expect.objectContaining({ type: 'channel.connected' }));
  });

  it('measures expiry from the code exchange rather than the later connection save', async () => {
    const { service, saveMeta, clock } = build({ expiresInSeconds: 3_600 });
    clock.now.mockReturnValueOnce(new Date('2026-11-29T23:59:45Z'));
    await service.connect('store-1', 'user-1', access, input);
    expect(saveMeta).toHaveBeenCalledWith(
      'store-1',
      expect.objectContaining({ tokenExpiresAt: new Date('2026-11-30T00:59:45Z') }),
      new Date('2026-11-30T00:00:00Z'),
    );
  });

  it('does not register a number that stays on the WhatsApp Business app', async () => {
    const { service, register } = build();
    await service.connect('store-1', 'user-1', access, { ...input, coexistence: true });
    expect(register).not.toHaveBeenCalled();
  });

  it('refuses a phone number id that is not on the business account the token can see', async () => {
    const { service, saveMeta } = build();
    await expect(
      service.connect('store-1', 'user-1', access, { ...input, phoneNumberId: '999' }),
    ).rejects.toMatchObject({ code: 'WHATSAPP_NUMBER_UNAVAILABLE' });
    expect(saveMeta).not.toHaveBeenCalled();
  });

  it('refuses a number that another store has connected', async () => {
    const { service } = build({ foreignOwner: true });
    await expect(service.connect('store-1', 'user-1', access, input)).rejects.toMatchObject({
      code: 'META_ACCOUNT_ALREADY_CONNECTED',
    });
  });

  it('refuses a code Meta rejects and a member who cannot manage channels', async () => {
    await expect(
      build().service.connect('store-1', 'user-1', access, { ...input, code: 'stale' }),
    ).rejects.toMatchObject({ code: 'WHATSAPP_SIGNUP_REJECTED' });
    await expect(
      build({ canManage: false }).service.connect('store-1', 'user-1', access, input),
    ).rejects.toMatchObject({ code: 'META_LOGIN_ROLE_REQUIRED' });
  });
});
