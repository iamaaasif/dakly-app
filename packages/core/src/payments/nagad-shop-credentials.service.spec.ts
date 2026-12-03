import { describe, expect, it } from 'vitest';

import type { AuditService } from '../audit/audit.service';
import type { Clock } from '../platform/clock';
import type { EnvelopeEncryption } from '../platform/crypto/envelope-encryption';
import type { StoreTransaction } from '../platform/database/store-transaction';
import { NagadShopCredentialsService } from './nagad-shop-credentials.service';
import type { PaymentsRepository } from './payments.repository';
import type { PaymentsService } from './payments.service';

describe('NagadShopCredentialsService.list', () => {
  it('returns account status and the callback URL for an owner to register with Nagad', async () => {
    const account = { id: 'account', mode: 'sandbox', status: 'connected' };
    const service = new NagadShopCredentialsService(
      {} as PaymentsService,
      { nagadCredentials: async () => [account] } as PaymentsRepository,
      {} as EnvelopeEncryption,
      {} as StoreTransaction,
      {} as AuditService,
      'https://shop.example.com',
      {} as Clock,
    );

    await expect(service.list('shop')).resolves.toEqual({
      accounts: [account],
      callbackUrl: 'https://shop.example.com/api/webhooks/payments/nagad',
    });
  });
});
