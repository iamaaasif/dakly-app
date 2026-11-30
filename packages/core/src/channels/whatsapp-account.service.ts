import { Inject, Injectable, Logger } from '@nestjs/common';

import type { WhatsAppTemplateDriver } from '@dakly/providers/channel/channel-driver';

import { EnvelopeEncryption } from '../platform/crypto/envelope-encryption';
import { hasDatabaseTransactionScope } from '../platform/database/scoped-transactions';
import { AppError } from '../platform/errors/app-error';
import { measureVendorCall } from '../platform/logging/vendor-call-metric';
import { CHANNEL_CONNECTION_ERRORS } from './channel-connections.errors';
import { ChannelConnectionsRepository } from './channel-connections.repository';
import { META_CHANNEL_DRIVER } from './meta-channel-driver';

function connectionError(code: keyof typeof CHANNEL_CONNECTION_ERRORS) {
  return new AppError(code, CHANNEL_CONNECTION_ERRORS[code]);
}

// Calls that act on the shop's WhatsApp Business Account rather than on one number. Templates
// belong to the account, so the call gets the account id saved when the number was connected.
@Injectable()
export class WhatsAppAccountService {
  private readonly logger = new Logger(WhatsAppAccountService.name);

  constructor(
    @Inject(META_CHANNEL_DRIVER) private readonly driver: WhatsAppTemplateDriver | null,
    @Inject(ChannelConnectionsRepository)
    private readonly connections: ChannelConnectionsRepository,
    @Inject(EnvelopeEncryption) private readonly encryption: EnvelopeEncryption,
  ) {}

  async call<Result>(
    storeId: string,
    metric: string,
    work: (driver: WhatsAppTemplateDriver, accessToken: string, wabaId: string) => Promise<Result>,
  ): Promise<{ connectionId: string; result: Result }> {
    if (hasDatabaseTransactionScope()) throw connectionError('CHANNEL_SEND_INSIDE_TRANSACTION');
    if (!this.driver) throw connectionError('META_CHANNEL_NOT_CONFIGURED');
    const account = await this.connections.activeWhatsAppAccount(storeId);
    if (!account?.ciphertext || account.keyVersion === null || !account.wabaId)
      throw connectionError('CHANNEL_NOT_CONNECTED');
    const { wabaId } = account;
    const driver = this.driver;
    const token = this.encryption.decrypt(
      { owner: 'store', storeId, purpose: 'channel-access-token' },
      { ciphertext: account.ciphertext, keyVersion: account.keyVersion },
    );
    const result = await measureVendorCall(
      this.logger,
      metric,
      'WhatsApp template call measured',
      () => work(driver, token.toString(), wabaId),
    );
    return { connectionId: account.id, result };
  }
}
