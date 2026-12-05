import 'reflect-metadata';

import { expect, it, vi } from 'vitest';

import { NotificationDigestRecipientService } from './notification-digest-recipient.service';

vi.mock('../platform/config/env', () => ({
  loadEnv: () => ({
    CODE_HASH_KEY: Buffer.alloc(32, 1).toString('base64'),
    metaChannel: { driver: 'fake' },
    WHATSAPP_DIGEST_STORE_ID: '019c01ea-cf15-7d31-a7f5-d73d66007ad8',
    WHATSAPP_DIGEST_CONNECTION_ID: '019c01ea-cf15-7d31-a7f5-d73d66007ada',
    WHATSAPP_DIGEST_TEMPLATE_ID: '019c01ea-cf15-7d31-a7f5-d73d66007adb',
  }),
}));

const storeId = '019c01ea-cf15-7d31-a7f5-d73d66007ad8';
const ownerUserId = '019c01ea-cf15-7d31-a7f5-d73d66007ad9';
const phone = '01712345678';
const phoneVerifiedAt = new Date('2026-12-01T00:00:00Z');

function fixture() {
  let consent: string | undefined;
  const users = {
    lockVerifiedIdentity: vi.fn(async () => ({
      phone,
      phoneVerifiedAt,
      email: null,
      emailVerifiedAt: null,
    })),
  };
  const team = {
    enabledOwnerId: vi.fn(async () => ownerUserId),
    whatsappDigestConsent: async () => consent,
    saveWhatsAppDigestConsent: async (
      _storeId: string,
      _userId: string,
      fingerprint: string | null,
    ) => {
      consent = fingerprint ?? undefined;
      return true;
    },
  };
  const run = <T>(_storeId: string, work: () => Promise<T>) => work();
  return {
    users,
    team,
    service: new NotificationDigestRecipientService(users, team, { run, runLocked: run }),
  };
}

it('requires specific opt-in for the current verified number and stops after opt-out', async () => {
  const { service } = fixture();
  await expect(service.read(storeId, ownerUserId)).resolves.toEqual({
    enabled: false,
    maskedPhone: '01712-XXX678',
    availability: 'available',
  });
  await expect(
    service.authorizeDispatch(storeId, ownerUserId, async (phone) => phone),
  ).resolves.toBeUndefined();
  await expect(
    service.save(storeId, ownerUserId, { enabled: true, phone: '01812345678' }),
  ).rejects.toMatchObject({ code: 'WHATSAPP_DIGEST_VERIFIED_PHONE_REQUIRED' });
  await service.save(storeId, ownerUserId, { enabled: true, phone });
  await expect(service.hasCurrentConsent(storeId, ownerUserId)).resolves.toBe(true);
  await expect(
    service.authorizeDispatch(storeId, ownerUserId, async (phone) => phone),
  ).resolves.toBe(phone);
  await service.save(storeId, ownerUserId, { enabled: false });
  await expect(service.hasCurrentConsent(storeId, ownerUserId)).resolves.toBe(false);
  await expect(
    service.authorizeDispatch(storeId, ownerUserId, async (phone) => phone),
  ).resolves.toBeUndefined();
});

it('invalidates consent when verification or the current owner changes', async () => {
  const { service, team, users } = fixture();
  await service.save(storeId, ownerUserId, { enabled: true, phone });
  users.lockVerifiedIdentity.mockResolvedValueOnce({
    phone,
    phoneVerifiedAt: new Date('2026-12-02T00:00:00Z'),
    email: null,
    emailVerifiedAt: null,
  });
  await expect(
    service.authorizeDispatch(storeId, ownerUserId, async (phone) => phone),
  ).resolves.toBeUndefined();
  team.enabledOwnerId.mockResolvedValue('another-owner');
  await expect(
    service.authorizeDispatch(storeId, ownerUserId, async (phone) => phone),
  ).resolves.toBeUndefined();
  await expect(service.save(storeId, ownerUserId, { enabled: false })).rejects.toMatchObject({
    code: 'WHATSAPP_DIGEST_OWNER_REQUIRED',
  });
});
