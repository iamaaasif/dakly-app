import { describe, expect, it, vi } from 'vitest';

import type { AuditService } from '../audit/audit.service';
import type { StoreTransaction } from '../platform/database/store-transaction';
import { ContactClassificationService } from './contact-classification.service';
import type { ContactsRepository } from './contacts.repository';

const actor = { kind: 'user', userId: 'e3ea9f3c-159d-40b8-a85b-870324cd32c1' } as const;
const contactId = '3fece6e8-d1b8-4f6f-8c73-c10a4ccc8972';
const storeId = '48101322-9ae7-475b-841f-be5f66b168c9';

function setup({ changed, exists }: { changed: boolean; exists: boolean }) {
  const contacts = {
    setBlocked: vi.fn().mockResolvedValue(changed),
    findById: vi.fn().mockResolvedValue(exists ? { id: contactId } : undefined),
  };
  const transaction = { run: vi.fn((_storeId: string, work: () => Promise<void>) => work()) };
  const audit = { record: vi.fn().mockResolvedValue(undefined) };
  const service = new ContactClassificationService(
    contacts as unknown as ContactsRepository,
    transaction as unknown as StoreTransaction,
    audit as unknown as AuditService,
  );
  return { service, contacts, transaction, audit };
}

describe('ContactClassificationService block state', () => {
  it.each([
    { isBlocked: true, from: 'unblocked', to: 'blocked' },
    { isBlocked: false, from: 'blocked', to: 'unblocked' },
  ])('audits a transition to $to', async ({ isBlocked, from, to }) => {
    const { service, contacts, transaction, audit } = setup({ changed: true, exists: true });
    await service.setBlocked(storeId, { contactId, isBlocked }, actor);

    expect(transaction.run).toHaveBeenCalledExactlyOnceWith(storeId, expect.any(Function));
    expect(contacts.setBlocked).toHaveBeenCalledExactlyOnceWith(storeId, contactId, isBlocked);
    expect(audit.record).toHaveBeenCalledExactlyOnceWith(storeId, {
      actor,
      action: `contacts.${to}`,
      entityType: 'contact',
      entityId: contactId,
      before: { state: from },
      after: { state: to },
    });
  });

  it('returns successfully with no audit when the contact already has the requested state', async () => {
    const { service, audit } = setup({ changed: false, exists: true });
    await expect(
      service.setBlocked(storeId, { contactId, isBlocked: true }, actor),
    ).resolves.toBeUndefined();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects a missing contact and leaves no audit', async () => {
    const { service, audit } = setup({ changed: false, exists: false });
    await expect(
      service.setBlocked(storeId, { contactId, isBlocked: true }, actor),
    ).rejects.toMatchObject({
      code: 'CONTACT_NOT_FOUND',
    });
    expect(audit.record).not.toHaveBeenCalled();
  });
});
