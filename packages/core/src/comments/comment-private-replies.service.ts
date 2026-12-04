import { Inject, Injectable } from '@nestjs/common';

import type { AuditEntry } from '@dakly/contracts/audit';
import { messageUrls, replaceMessageUrls } from '@dakly/contracts/message-urls';

import { AuditService } from '../audit/audit.service';
import { ChannelConnectionsService } from '../channels/channel-connections.service';
import { ConsentService } from '../consents/consent.service';
import { ContactIdentitiesService } from '../contacts/contact-identities.service';
import { ContactsService } from '../contacts/contacts.service';
import { LinksService } from '../links/links.service';
import { Clock } from '../platform/clock';
import { StoreTransaction } from '../platform/database/store-transaction';
import { SendPolicyService } from '../sending/send-policy.service';
import { StoresService } from '../stores/stores.service';
import {
  canReplyPrivately,
  channelOf,
  privateReplyClosesAt,
  storeAllowsCommentReply,
  type ReplyBy,
} from './comment-rows';
import { commentError, isDefiniteRejection, providerError } from './comments.errors';
import { CommentsRepository, type CommentRow } from './comments.repository';

@Injectable()
export class CommentPrivateRepliesService {
  constructor(
    @Inject(CommentsRepository) private readonly repository: CommentsRepository,
    @Inject(ChannelConnectionsService) private readonly connections: ChannelConnectionsService,
    @Inject(ContactIdentitiesService) private readonly identities: ContactIdentitiesService,
    @Inject(SendPolicyService) private readonly sendPolicy: SendPolicyService,
    @Inject(ConsentService) private readonly consent: ConsentService,
    @Inject(ContactsService) private readonly contacts: ContactsService,
    @Inject(StoresService) private readonly stores: StoresService,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(LinksService) private readonly links: LinksService,
  ) {}

  async canAnswerAutomatically(storeId: string, row: CommentRow): Promise<boolean> {
    const contactId = await this.currentContactId(storeId, row);
    if (!contactId) return true;
    return this.canSend(storeId, row, contactId, 'automation');
  }

  async send(storeId: string, by: ReplyBy, row: CommentRow, body: string) {
    const { id } = row;
    const now = this.clock.now();
    if (row.privateRepliedAt) throw commentError('COMMENT_PRIVATE_REPLY_USED');
    if (!canReplyPrivately(row, now)) throw commentError('COMMENT_PRIVATE_REPLY_EXPIRED');
    const channel = channelOf(row.kind);
    const prepared = await this.connections.prepareMetaSend(
      storeId,
      row.channelConnectionId,
      channel,
    );
    const text = await this.claimPrivateReply(storeId, row, by, body);
    if (!(await storeAllowsCommentReply(this.stores, storeId, by))) {
      await this.repository.releasePrivateReply(storeId, id, this.clock.now());
      throw commentError('COMMENT_STORE_SUSPENDED');
    }
    let receipt: Awaited<ReturnType<ChannelConnectionsService['sendMetaPrivateReply']>>;
    try {
      receipt = await this.connections.sendMetaPrivateReply(prepared, {
        channel,
        externalCommentId: row.externalCommentId,
        text,
      });
    } catch (error) {
      // Only a refusal proves nothing was sent; after an outage the reply may have gone out.
      if (isDefiniteRejection(error))
        await this.repository.releasePrivateReply(storeId, id, this.clock.now());
      throw providerError(error);
    }
    await this.transaction.run(storeId, async () => {
      await this.repository.markReplied(
        storeId,
        id,
        {
          privateReplyExternalId: receipt.externalMessageId,
          privateReplyRecipientExternalId: receipt.recipientExternalId,
        },
        this.clock.now(),
      );
      await this.audit.record(storeId, {
        actor: by.actor,
        action: 'comment.replied_privately',
        entityType: 'comment',
        entityId: id,
        after: { state: 'replied' },
      });
    });
  }

  private claimPrivateReply(storeId: string, row: CommentRow, by: ReplyBy, body: string) {
    return this.transaction.runLocked(storeId, async () => {
      const windowClosesAt = privateReplyClosesAt(row);
      const activeContactId = await this.activeAuthorContactId(storeId, row);
      const contactId = activeContactId ?? row.contactId;
      if (contactId && !(await this.canSend(storeId, row, contactId, by.scope)))
        throw commentError('COMMENT_PRIVATE_REPLY_BLOCKED');
      const now = this.clock.now();
      if (now >= windowClosesAt) throw commentError('COMMENT_PRIVATE_REPLY_EXPIRED');
      if (!(await this.repository.claimPrivateReply(storeId, row.id, now, by.scope)))
        throw commentError('COMMENT_PRIVATE_REPLY_USED');
      if (by.scope !== 'staff' || !activeContactId || !row.publishedPostId) return body;
      return this.trackPostLinks(storeId, {
        kind: row.kind,
        postId: row.publishedPostId,
        contactId: activeContactId,
        body,
        actor: by.actor,
      });
    });
  }

  private async canSend(
    storeId: string,
    row: CommentRow,
    contactId: string,
    scope: ReplyBy['scope'],
  ) {
    const { decision } = await this.sendPolicy.checkForSend(storeId, {
      contactId,
      channel: channelOf(row.kind),
      category: 'staff_reply',
      windowClosesAt: privateReplyClosesAt(row),
    });
    return (
      decision.action === 'send' &&
      (scope === 'staff' || (await this.mayReplyAutomatically(storeId, contactId)))
    );
  }

  private async trackPostLinks(
    storeId: string,
    {
      kind,
      postId,
      contactId,
      body,
      actor,
    }: {
      kind: CommentRow['kind'];
      postId: string;
      contactId: string;
      body: string;
      actor: AuditEntry['actor'];
    },
  ): Promise<string> {
    const sample = this.links.sampleRedirectUrl();
    const ownOrigin = new URL(sample).origin;
    const urls = messageUrls(body).filter(({ target }) => new URL(target).origin !== ownOrigin);
    const limit = kind === 'facebook_page' ? 640 : 1024;
    if (!urls.length || replaceMessageUrls(body, urls, () => sample).length > limit) return body;

    const saved = await this.links.create(
      storeId,
      urls.map(({ target }) => ({
        kind: 'redirect',
        targetUrl: target,
        contactId,
        sourceType: 'post',
        sourceId: postId,
      })),
      actor,
    );
    return replaceMessageUrls(
      body,
      urls,
      (index, link) => saved[index]?.url ?? body.slice(link.start, link.end),
    );
  }

  // A comment can arrive before its author has a contact, so the contact saved on it may be missing or old.
  private async currentContactId(storeId: string, row: CommentRow) {
    return (await this.activeAuthorContactId(storeId, row)) ?? row.contactId;
  }

  private async activeAuthorContactId(storeId: string, row: CommentRow) {
    if (!row.authorExternalId) return;
    const identity = await this.identities.findActiveChannelIdentity(storeId, {
      channel: channelOf(row.kind),
      connectionId: row.channelConnectionId,
      externalId: row.authorExternalId,
    });
    return identity?.contactId;
  }

  private async mayReplyAutomatically(storeId: string, contactId: string) {
    const contact = await this.contacts.findRecipient(storeId, contactId);
    if (!contact || contact.kind === 'not_customer') return false;
    const consent = await this.consent.current(storeId, [contactId], 'messenger');
    return !consent.some(({ status }) => status === 'withdrawn');
  }
}
