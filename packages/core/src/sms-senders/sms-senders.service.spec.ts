import { describe, expect, it, vi } from 'vitest';

import type { SmsMessage } from '@dakly/providers/sms/sms-driver';

import type { UsersService } from '../auth/users.service';
import type { RateLimiter } from '../platform/cache/rate-limiter';
import type { Clock } from '../platform/clock';
import type { SmsService } from '../sms/sms.service';
import type { SmsSender, SmsSenderDecision, SmsSendersRepository } from './sms-senders.repository';
import { SmsSendersService } from './sms-senders.service';

// Exercise the retained SMS path with the channel enabled in this suite.
vi.mock('@dakly/contracts/channels', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@dakly/contracts/channels')>()),
  releaseOneMessagingChannels: ['messenger', 'instagram', 'whatsapp', 'email', 'sms'],
}));

const storeId = '01890000-0000-7000-8000-0000000000a1';
const otherStoreId = '01890000-0000-7000-8000-0000000000b2';
const userId = '01890000-0000-7000-8000-0000000000c3';
const staff = { kind: 'staff', staffUserId: '01890000-0000-7000-8000-0000000000d4' } as const;
const now = new Date('2026-11-16T10:00:00.000Z');
const tradeLicenceFileId = '01890000-0000-7000-8000-0000000000e5';
const nidFileId = '01890000-0000-7000-8000-0000000000f6';
const confirmedFileIds = new Set([tradeLicenceFileId, nidFileId]);

// Holds one store's rows and applies the same guards as the SQL: one active sender, guarded update.
class FakeSmsSendersRepository {
  readonly rows = new Map<string, SmsSender & { storeId: string }>();

  async countDocuments(_store: string, fileIds: string[]) {
    return fileIds.filter((fileId) => confirmedFileIds.has(fileId)).length;
  }

  async insert(store: string, input: { senderName: string }) {
    const active = [...this.rows.values()].some(
      (row) => row.storeId === store && row.status !== 'rejected',
    );
    if (active) return undefined;
    const id = `01890000-0000-7000-8000-00000000000${this.rows.size + 1}`;
    const row = {
      id,
      storeId: store,
      senderName: input.senderName,
      status: 'requested' as const,
      rejectionReason: null,
      createdAt: now,
      decidedAt: null,
    };
    this.rows.set(id, row);
    return withoutStore(row);
  }

  async findById(store: string, id: string) {
    const row = this.rows.get(id);
    return row?.storeId === store ? withoutStore(row) : undefined;
  }

  async decide(store: string, id: string, from: readonly string[], decision: SmsSenderDecision) {
    const row = this.rows.get(id);
    if (row?.storeId !== store || !from.includes(row.status)) return undefined;
    Object.assign(row, decision);
    return withoutStore(row);
  }
}

function withoutStore({ storeId: _storeId, ...sender }: SmsSender & { storeId: string }) {
  return sender;
}

function setup(member = { phone: '01712345678' as string | null, isPhoneVerified: true }) {
  const repository = new FakeSmsSendersRepository();
  const sent: SmsMessage[] = [];
  const sms = {
    send: async (message: SmsMessage) => {
      sent.push(message);
      return { providerMessageId: 'fake-1' };
    },
  };
  // Counts per key like Valkey's INCR within one window.
  const counts = new Map<string, number>();
  const limiter = {
    consume: async (key: string, limit: number) => {
      counts.set(key, (counts.get(key) ?? 0) + 1);
      return { allowed: counts.get(key)! <= limit, retryAfter: 0 };
    },
  };
  const users = { profile: async () => ({ id: userId, name: 'নুসরাত', ...member }) };
  const service = new SmsSendersService(
    repository as unknown as SmsSendersRepository,
    sms as unknown as SmsService,
    users as unknown as UsersService,
    { now: () => now } as Clock,
    limiter as unknown as RateLimiter,
  );
  const request = (store = storeId, documents = { tradeLicenceFileId, nidFileId }) =>
    service.request(store, { senderName: 'Nusrat Fab', ...documents }, { kind: 'user', userId });
  const decide = (id: string, status: 'approved' | 'rejected', store = storeId) =>
    service.decideRequest(store, id, { status, reason: 'Trade licence name differs' }, staff);
  return { service, sent, request, decide };
}

describe('SmsSendersService', () => {
  it('refuses a request whose documents are missing or the same file twice', async () => {
    const { request } = setup();

    await expect(
      request(storeId, { tradeLicenceFileId, nidFileId: '01890000-0000-7000-8000-0000000000a7' }),
    ).rejects.toMatchObject({ code: 'SMS_SENDER_DOCUMENT_INVALID' });
    await expect(
      request(storeId, { tradeLicenceFileId, nidFileId: tradeLicenceFileId }),
    ).rejects.toMatchObject({ code: 'SMS_SENDER_DOCUMENT_INVALID' });
  });

  it('refuses a second request while the first is pending', async () => {
    const { request } = setup();
    await request();

    await expect(request()).rejects.toMatchObject({ code: 'SMS_SENDER_ID_ALREADY_ACTIVE' });
  });

  it('keeps the reason on a rejection and clears it on an approval', async () => {
    const { request, decide } = setup();
    const first = await request();

    expect(await decide(first.id, 'rejected')).toMatchObject({
      status: 'rejected',
      rejectionReason: 'Trade licence name differs',
      decidedAt: now.toISOString(),
    });
    const second = await request();
    expect(await decide(second.id, 'approved')).toMatchObject({
      status: 'approved',
      rejectionReason: null,
    });
  });

  it('answers not found for another store’s request', async () => {
    const { request, decide } = setup();
    const { id } = await request();

    await expect(decide(id, 'approved', otherStoreId)).rejects.toMatchObject({
      code: 'SMS_SENDER_ID_NOT_FOUND',
    });
  });

  it('refuses to decide a request twice', async () => {
    const { request, decide } = setup();
    const { id } = await request();
    await decide(id, 'approved');

    await expect(decide(id, 'rejected')).rejects.toMatchObject({
      code: 'SMS_SENDER_ID_ALREADY_DECIDED',
    });
  });

  it('sends a test only from an approved name', async () => {
    const { service, sent, request } = setup();
    const { id } = await request();

    await expect(service.sendTest(storeId, id, userId)).rejects.toMatchObject({
      code: 'SMS_SENDER_ID_NOT_APPROVED',
    });
    expect(sent).toEqual([]);
  });

  it('sends a test to the member’s own phone from the approved name', async () => {
    const { service, sent, request, decide } = setup();
    const { id } = await request();
    await decide(id, 'approved');

    await service.sendTest(storeId, id, userId);

    expect(sent).toEqual([
      {
        to: '01712345678',
        text: 'This is a test SMS from Nusrat Fab on Dakly.',
        sender: 'Nusrat Fab',
      },
    ]);
  });

  it('allows five test SMS per store an hour, then answers rate limited', async () => {
    const { service, sent, request, decide } = setup();
    const { id } = await request();
    await decide(id, 'approved');
    for (let count = 0; count < 5; count += 1) await service.sendTest(storeId, id, userId);

    await expect(service.sendTest(storeId, id, userId)).rejects.toMatchObject({
      code: 'SMS_SENDER_TEST_RATE_LIMITED',
      status: 429,
    });
    expect(sent).toHaveLength(5);
  });

  it('refuses a test for a member without a verified phone', async () => {
    const { service, sent, request, decide } = setup({
      phone: '01712345678',
      isPhoneVerified: false,
    });
    const { id } = await request();
    await decide(id, 'approved');

    await expect(service.sendTest(storeId, id, userId)).rejects.toMatchObject({
      code: 'SMS_SENDER_TEST_PHONE_REQUIRED',
    });
    expect(sent).toEqual([]);
  });
});
