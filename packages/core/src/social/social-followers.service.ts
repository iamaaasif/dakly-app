import { Inject, Injectable, Logger } from '@nestjs/common';

import {
  MetaPublishingError,
  type MetaPublishingDriver,
} from '@dakly/providers/social/meta-publishing-driver';

import { ChannelConnectionsService } from '../channels/channel-connections.service';
import { Clock } from '../platform/clock';
import { EnvelopeEncryption } from '../platform/crypto/envelope-encryption';
import { measureVendorCall } from '../platform/logging/vendor-call-metric';
import { META_PUBLISHING_DRIVER } from './social-publishing.service';

@Injectable()
export class SocialFollowersService {
  private readonly logger = new Logger(SocialFollowersService.name);

  constructor(
    @Inject(ChannelConnectionsService) private readonly channels: ChannelConnectionsService,
    @Inject(META_PUBLISHING_DRIVER) private readonly driver: MetaPublishingDriver,
    @Inject(EnvelopeEncryption) private readonly encryption: EnvelopeEncryption,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async refreshStore(storeId: string) {
    const ids = await this.channels.activePostingConnectionIds(storeId);
    let retryable: MetaPublishingError | undefined;
    for (const id of ids) {
      try {
        await this.refreshConnection(storeId, id);
      } catch (failure) {
        if (!(failure instanceof MetaPublishingError)) throw failure;
        // One account's rate limit must not hold back the others; the queue retries the store.
        if (failure.code === 'retryable' || failure.code === 'unavailable') retryable ??= failure;
      }
    }
    if (retryable) throw retryable;
  }

  private async refreshConnection(storeId: string, connectionId: string) {
    const credential = await this.channels.postingCredential(storeId, connectionId);
    if (!credential || (credential.expiresAt && credential.expiresAt <= this.clock.now())) return;
    const accessToken = this.encryption
      .decrypt({ owner: 'store', storeId, purpose: 'channel-access-token' }, credential)
      .toString('utf8');
    const account = { accountId: credential.externalAccountId, accessToken };
    try {
      const followers = await measureVendorCall(
        this.logger,
        'account_followers',
        'Meta follower count request measured',
        () => this.driver.accountFollowers(account),
      );
      // A count Meta does not give keeps the last one we had rather than showing zero.
      if (followers !== null)
        await this.channels.recordFollowerCount(storeId, connectionId, followers, this.clock.now());
    } catch (failure) {
      if (failure instanceof MetaPublishingError && failure.code === 'auth_error')
        await this.channels
          .recordRejectedToken(storeId, connectionId, credential.ciphertext)
          .catch(() => this.logger.error('Could not record the rejected Meta credential'));
      throw failure;
    }
  }
}
