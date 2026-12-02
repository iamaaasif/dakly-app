import { Inject, Injectable } from '@nestjs/common';

import { Clock } from '../platform/clock';
import {
  ContactIdentitiesRepository,
  type InboundIdentity,
  type OutboundIdentity,
} from './contact-identities.repository';

@Injectable()
export class ContactIdentitiesService {
  constructor(
    @Inject(ContactIdentitiesRepository) private readonly identities: ContactIdentitiesRepository,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  findUnnamedMetaIdentities(storeId: string, contactId: string) {
    return this.identities.findUnnamedMetaIdentities(storeId, contactId);
  }

  recordProfileName(
    storeId: string,
    profile: { identityId: string; contactId: string; name: string },
  ) {
    return this.identities.recordProfileName(storeId, profile, this.clock.now());
  }

  recordOwnName(storeId: string, contactId: string, name: string) {
    return this.identities.recordOwnName(storeId, contactId, name, this.clock.now());
  }

  recordOwnEmail(storeId: string, contactId: string, email: string) {
    return this.identities.recordOwnEmail(storeId, contactId, email, this.clock.now());
  }

  recordVisitorPage(storeId: string, identity: InboundIdentity, pageUrl: string) {
    return this.identities.recordVisitorPage(storeId, identity, pageUrl);
  }

  async findActiveChannelIdentity(storeId: string, input: InboundIdentity) {
    const identity = await this.identities.findInboundIdentity(storeId, input);
    return identity?.deletedAt === null ? identity : undefined;
  }

  async findOutboundIdentity(storeId: string, input: OutboundIdentity) {
    const identity = await this.identities.findOutboundIdentity(storeId, input);
    return identity?.externalId.startsWith('deleted:') ? undefined : identity;
  }

  ensureWhatsAppIdentity(
    storeId: string,
    input: { contactId: string; connectionId: string; externalId: string },
  ) {
    return this.identities.ensureWhatsAppIdentity(storeId, input, this.clock.now());
  }

  findOnConnection(storeId: string, connectionId: string, contactIds: string[]) {
    return this.identities.findOnConnection(storeId, connectionId, contactIds);
  }
}
