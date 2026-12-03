import { Inject, Injectable } from '@nestjs/common';

import type {
  ConnectNagadShop,
  NagadShopAccounts,
  NagadShopCredential,
  ReplaceNagadShop,
} from '@dakly/contracts/payments';
import { areNagadKeysValid } from '@dakly/providers/payment/nagad/nagad-payment-driver';

import { AuditService } from '../audit/audit.service';
import { Clock } from '../platform/clock';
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
    @Inject(Clock) private readonly clock: Clock,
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
    const secret = this.encrypt(storeId, credentials);
    return this.transaction.run(storeId, async () => {
      const saved = await this.save(storeId, userId, mode, secret);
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

  replace(
    storeId: string,
    userId: string,
    credentialId: string,
    credentials: ReplaceNagadShop,
  ): Promise<NagadShopCredential> {
    const secret = this.encrypt(storeId, credentials);
    return this.transaction.run(storeId, async () => {
      const retired = await this.repository.retireNagadCredential(
        storeId,
        credentialId,
        this.clock.now(),
      );
      if (!retired)
        throw new AppError(
          'PAYMENT_NAGAD_ACCOUNT_NOT_FOUND',
          PAYMENT_ERRORS.PAYMENT_NAGAD_ACCOUNT_NOT_FOUND,
        );
      const saved = await this.save(storeId, userId, retired.mode, secret);
      await this.audit.record(storeId, {
        actor: { kind: 'user', userId },
        action: 'payment_gateway.replaced',
        entityType: 'payment_gateway_credential',
        entityId: saved.id,
        before: { ids: [credentialId] },
        after: { state: retired.mode },
      });
      return saved;
    });
  }

  private async save(
    storeId: string,
    userId: string,
    mode: ConnectNagadShop['mode'],
    secret: ReturnType<EnvelopeEncryption['encrypt']>,
  ) {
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
    return saved;
  }

  private encrypt(storeId: string, credentials: ReplaceNagadShop) {
    this.payments.requireAvailableGateway('nagad');
    if (!areNagadKeysValid(credentials))
      throw new AppError('PAYMENT_NAGAD_KEYS_INVALID', PAYMENT_ERRORS.PAYMENT_NAGAD_KEYS_INVALID);

    const plaintext = Buffer.from(JSON.stringify(credentials));
    try {
      return this.encryption.encrypt(
        { owner: 'store', storeId, purpose: 'payment-gateway-credentials' },
        plaintext,
      );
    } finally {
      plaintext.fill(0);
    }
  }
}
