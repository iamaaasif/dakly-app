import { randomInt } from 'node:crypto';

import { Inject, Injectable, Logger } from '@nestjs/common';

import type { WhatsAppSignupConfiguration, WhatsAppSignupInput } from '@dakly/contracts/channels';
import type { StoreAccess } from '@dakly/contracts/team';
import {
  MetaRequestError,
  type WhatsAppSignupDriver,
} from '@dakly/providers/channel/channel-driver';

import { Clock } from '../platform/clock';
import { EnvelopeEncryption } from '../platform/crypto/envelope-encryption';
import { StoreTransaction } from '../platform/database/store-transaction';
import { AppError } from '../platform/errors/app-error';
import { measureVendorCall } from '../platform/logging/vendor-call-metric';
import { OutboxService } from '../platform/outbox/outbox.service';
import { TeamService } from '../team/team.service';
import { ChannelConnectionsRepository } from './channel-connections.repository';
import { META_AUTHORIZATION_ERRORS } from './meta-authorization.errors';
import { META_CHANNEL_DRIVER } from './meta-channel-driver';

function signupError(code: keyof typeof META_AUTHORIZATION_ERRORS) {
  return new AppError(code, META_AUTHORIZATION_ERRORS[code]);
}

@Injectable()
export class WhatsAppSignupService {
  private readonly logger = new Logger(WhatsAppSignupService.name);

  constructor(
    @Inject(META_CHANNEL_DRIVER) private readonly driver: WhatsAppSignupDriver | null,
    @Inject(EnvelopeEncryption) private readonly encryption: EnvelopeEncryption,
    @Inject(TeamService) private readonly team: TeamService,
    @Inject(ChannelConnectionsRepository)
    private readonly connections: ChannelConnectionsRepository,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  configuration(access: StoreAccess): WhatsAppSignupConfiguration {
    const configuration = this.authorizedDriver(access).signupConfiguration();
    if (!configuration) throw signupError('WHATSAPP_SIGNUP_UNAVAILABLE');
    return configuration;
  }

  async connect(
    storeId: string,
    userId: string,
    access: StoreAccess,
    input: WhatsAppSignupInput,
  ): Promise<{ id: string }> {
    const driver = this.authorizedDriver(access);
    const { accessToken, tokenExpiresAt } = await this.exchangeSignupToken(driver, input.code);
    // The browser sends the ids, so only a number this token can see on that account counts.
    const numbers = await this.callMeta('whatsapp_numbers', () =>
      driver.listNumbers(accessToken, input.wabaId),
    );
    const number = numbers.find(({ id }) => id === input.phoneNumberId);
    if (!number) throw signupError('WHATSAPP_NUMBER_UNAVAILABLE');
    const account = { kind: 'whatsapp', externalAccountId: number.id } as const;
    if (await this.connections.hasForeignOwner(storeId, [account]))
      throw signupError('META_ACCOUNT_ALREADY_CONNECTED');

    await this.callMeta('whatsapp_subscribe', () =>
      driver.subscribeBusinessAccount(accessToken, input.wabaId),
    );
    // A number kept on the WhatsApp Business app is already live; Meta refuses to register it.
    if (!input.coexistence)
      await this.callMeta('whatsapp_register', () =>
        driver.registerNumber(accessToken, number.id, randomSixDigitPin()),
      );

    const secret = this.encryptToken(storeId, accessToken);
    return this.transaction.runLocked(storeId, async () => {
      const now = this.clock.now();
      const saved = await this.connections.saveMeta(
        storeId,
        {
          ...account,
          linkedPageExternalId: null,
          displayName: number.verifiedName,
          accessTokenCiphertext: secret.ciphertext,
          keyVersion: secret.keyVersion,
          tokenExpiresAt,
          connectedByUserId: userId,
          settings: {
            whatsappBusinessAccountId: input.wabaId,
            displayPhoneNumber: number.displayPhoneNumber,
          },
          whatsappQualityRating: number.qualityRating,
          whatsappMessagingTier: number.messagingTier,
        },
        now,
      );
      if (!saved) throw signupError('META_ACCOUNT_ALREADY_CONNECTED');
      if (saved.created)
        await this.connections.stampConnectionStart(storeId, saved.id, this.clock.now());
      if (saved.connected)
        await this.outbox.publish({
          type: 'channel.connected',
          storeId,
          occurredAt: now.toISOString(),
          payload: { channelConnectionId: saved.id },
        });
      return { id: saved.id };
    });
  }

  private async exchangeSignupToken(driver: WhatsAppSignupDriver, code: string) {
    const { accessToken, expiresInSeconds } = await this.callMeta('whatsapp_signup', () =>
      driver.exchangeSignupCode(code),
    );
    if (expiresInSeconds === null) return { accessToken, tokenExpiresAt: null };
    const expiry = new Date(this.clock.now().getTime() + expiresInSeconds * 1_000);
    return { accessToken, tokenExpiresAt: Number.isFinite(expiry.getTime()) ? expiry : null };
  }

  private encryptToken(storeId: string, token: string) {
    const plaintext = Buffer.from(token);
    try {
      return this.encryption.encrypt(
        { owner: 'store', storeId, purpose: 'channel-access-token' },
        plaintext,
      );
    } finally {
      plaintext.fill(0);
    }
  }

  private authorizedDriver(access: StoreAccess): WhatsAppSignupDriver {
    if (!this.team.canManageChannelConnections(access))
      throw signupError('META_LOGIN_ROLE_REQUIRED');
    if (!this.driver) throw signupError('WHATSAPP_SIGNUP_UNAVAILABLE');
    return this.driver;
  }

  private async callMeta<Result>(metric: string, call: () => Promise<Result>) {
    try {
      return await measureVendorCall(this.logger, metric, 'WhatsApp setup call measured', call);
    } catch (error) {
      if (!(error instanceof MetaRequestError)) throw error;
      throw signupError(
        error.code === 'unavailable' ? 'WHATSAPP_SIGNUP_UNAVAILABLE' : 'WHATSAPP_SIGNUP_REJECTED',
      );
    }
  }
}

// Meta asks for a two-step verification PIN on registration. Dakly resets it through the API.
function randomSixDigitPin(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}
