import { Inject, Injectable } from '@nestjs/common';

import type {
  ConnectNagadShop,
  NagadShopAccounts,
  NagadShopCredential,
} from '@dakly/contracts/payments';
import { areNagadKeysValid } from '@dakly/providers/payment/nagad/nagad-payment-driver';

import { AuditService } from '../audit/audit.service';
import { EnvelopeEncryption } from '../platform/crypto/envelope-encryption';
import { StoreTransaction } from '../platform/database/store-transaction';
import { AppError } from '../platform/errors/app-error';
import { PAYMENT_ERRORS } from './payments.errors';
import { PaymentsRepository } from './payments.repository';
import { PaymentsService } from './payments.service';

export const NAGAD_SHOP_WEB_ORIGIN = Symbol('NAGAD_SHOP_WEB_ORIGIN');

@Injectable()
export class NagadShopCredentialsService {
  constructor(
    @Inject(PaymentsService) private readonly payments: PaymentsService,
    @Inject(PaymentsRepository) private readonly repository: PaymentsRepository,
    @Inject(EnvelopeEncryption) private readonly encryption: EnvelopeEncryption,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(NAGAD_SHOP_WEB_ORIGIN) private readonly webOrigin: string,
  ) {}

  async list(storeId: string): Promise<NagadShopAccounts> {
    return {
      accounts: await this.repository.nagadCredentials(storeId),
      callbackUrl: new URL('/api/webhooks/payments/nagad', this.webOrigin).href,
    };
  }

  async connect(
    storeId: string,
    userId: string,
    { mode, ...credentials }: ConnectNagadShop,
  ): Promise<NagadShopCredential> {
    this.payments.requireAvailableGateway('nagad');
    if (!areNagadKeysValid(credentials))
      throw new AppError('PAYMENT_NAGAD_KEYS_INVALID', PAYMENT_ERRORS.PAYMENT_NAGAD_KEYS_INVALID);

    const plaintext = Buffer.from(JSON.stringify(credentials));
    let secret;
    try {
      secret = this.encryption.encrypt(
        { owner: 'store', storeId, purpose: 'payment-gateway-credentials' },
        plaintext,
      );
    } finally {
      plaintext.fill(0);
    }

    return this.transaction.run(storeId, async () => {
      const saved = await this.repository.insertNagadCredential(storeId, {
        ...secret,
        mode,
        connectedByUserId: userId,
      });
      if (!saved)
        throw new AppError(
          'PAYMENT_NAGAD_ALREADY_CONNECTED',
          PAYMENT_ERRORS.PAYMENT_NAGAD_ALREADY_CONNECTED,
        );
      await this.audit.record(storeId, {
        actor: { kind: 'user', userId },
        action: 'payment_gateway.connected',
        entityType: 'payment_gateway_credential',
        entityId: saved.id,
        after: { state: mode },
      });
      return saved;
    });
  }
}
