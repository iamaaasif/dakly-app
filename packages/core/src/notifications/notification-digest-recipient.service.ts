import { Inject, Injectable } from '@nestjs/common';

import type { WhatsAppDigestConsent, WhatsAppDigestSettings } from '@dakly/contracts/notifications';
import { maskPhone } from '@dakly/contracts/phone';

import { UsersService } from '../auth/users.service';
import { loadEnv } from '../platform/config/env';
import { hashCode } from '../platform/crypto/code-hash';
import { StoreTransaction } from '../platform/database/store-transaction';
import { TeamService } from '../team/team.service';
import { whatsappDigestConfig } from './notification-digest-config';
import { notificationError } from './notifications.errors';

type VerifiedIdentity = Awaited<ReturnType<UsersService['lockVerifiedIdentity']>>;

@Injectable()
export class NotificationDigestRecipientService {
  constructor(
    @Inject(UsersService) private readonly users: Pick<UsersService, 'lockVerifiedIdentity'>,
    @Inject(TeamService)
    private readonly team: Pick<
      TeamService,
      'enabledOwnerId' | 'whatsappDigestConsent' | 'saveWhatsAppDigestConsent'
    >,
    @Inject(StoreTransaction)
    private readonly transaction: Pick<StoreTransaction, 'run' | 'runLocked'>,
  ) {}

  async read(storeId: string, userId: string) {
    return this.withIdentity(storeId, userId, async (identity) => {
      await this.requireOwner(storeId, userId);
      const enabled = !!(await this.consentedPhone(storeId, userId, identity));
      return this.settings(storeId, identity, enabled);
    });
  }

  save(storeId: string, userId: string, consent: WhatsAppDigestConsent) {
    return this.withIdentity(storeId, userId, async (identity) => {
      await this.requireOwner(storeId, userId);
      const fingerprint = consent.enabled && this.fingerprint(identity);
      if (consent.enabled && (!fingerprint || consent.phone !== identity?.phone))
        throw notificationError('WHATSAPP_DIGEST_VERIFIED_PHONE_REQUIRED');
      const settings = this.settings(storeId, identity, consent.enabled);
      if (consent.enabled && settings.availability !== 'available')
        throw notificationError('WHATSAPP_DIGEST_UNAVAILABLE');
      if (!(await this.team.saveWhatsAppDigestConsent(storeId, userId, fingerprint || null)))
        throw notificationError('WHATSAPP_DIGEST_OWNER_REQUIRED');
      return settings;
    });
  }

  authorizeDispatch<T>(storeId: string, ownerUserId: string, claim: (phone: string) => Promise<T>) {
    return this.withIdentity(storeId, ownerUserId, async (identity) => {
      if ((await this.team.enabledOwnerId(storeId)) !== ownerUserId) return undefined;
      const phone = await this.consentedPhone(storeId, ownerUserId, identity);
      if (phone) return claim(phone);
    });
  }

  async hasCurrentConsent(storeId: string, ownerUserId: string) {
    return (await this.authorizeDispatch(storeId, ownerUserId, async () => true)) === true;
  }

  private withIdentity<T>(
    storeId: string,
    userId: string,
    work: (identity: VerifiedIdentity) => Promise<T>,
  ) {
    return this.transaction.run(storeId, async () => {
      const identity = await this.users.lockVerifiedIdentity(storeId, userId);
      return this.transaction.runLocked(storeId, () => work(identity));
    });
  }

  private async requireOwner(storeId: string, userId: string) {
    if ((await this.team.enabledOwnerId(storeId)) !== userId)
      throw notificationError('WHATSAPP_DIGEST_OWNER_REQUIRED');
  }

  private async consentedPhone(storeId: string, userId: string, identity: VerifiedIdentity) {
    const recorded = await this.team.whatsappDigestConsent(storeId, userId);
    if (recorded && recorded === this.fingerprint(identity)) return identity?.phone ?? undefined;
  }

  private fingerprint(identity: VerifiedIdentity) {
    if (!identity?.phone || !identity.phoneVerifiedAt) return undefined;
    const key = loadEnv().CODE_HASH_KEY;
    if (!key) return undefined;
    return hashCode(
      key,
      JSON.stringify(['whatsapp-digest', identity.phone, identity.phoneVerifiedAt]),
    );
  }

  private settings(
    storeId: string,
    identity: VerifiedIdentity,
    enabled: boolean,
  ): WhatsAppDigestSettings {
    const env = loadEnv();
    const phone = identity?.phoneVerifiedAt ? identity.phone : null;
    const configured = whatsappDigestConfig(env)?.storeId === storeId && Boolean(env.CODE_HASH_KEY);
    if (!phone) return { enabled, maskedPhone: null, availability: 'unverified_phone' };
    return {
      enabled,
      maskedPhone: maskPhone(phone),
      availability: configured ? 'available' : 'unconfigured',
    };
  }
}
