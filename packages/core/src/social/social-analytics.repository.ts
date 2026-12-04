import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, gte, inArray, isNotNull, lt, lte, min, sql } from 'drizzle-orm';

import { channelConnections } from '@dakly/db/schema/channels';
import { socialComments } from '@dakly/db/schema/chats';
import { posts, postTargets } from '@dakly/db/schema/social';

import { TenantDatabase } from '../platform/database/tenant-database';

export type PostAttributionRequest = {
  orderId: string;
  contactId: string;
  fromAt: Date;
  throughAt: Date;
};

@Injectable()
export class SocialAnalyticsRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  firstPublishedAt(storeId: string, postIds: string[]) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select({ postId: postTargets.postId, publishedAt: min(postTargets.publishedAt) })
        .from(postTargets)
        .where(
          and(
            eq(postTargets.storeId, storeId),
            inArray(postTargets.postId, postIds),
            eq(postTargets.status, 'published'),
          ),
        )
        .groupBy(postTargets.postId),
    );
  }

  privateReplyTouches(storeId: string, orders: PostAttributionRequest[]) {
    return this.database.forStore(storeId, (tx) => {
      const requests = sql`jsonb_to_recordset(${JSON.stringify(orders)}::jsonb) as request(
        "orderId" uuid, "contactId" uuid, "fromAt" timestamptz, "throughAt" timestamptz
      )`;
      return tx
        .select({
          orderId: sql<string>`request."orderId"`,
          id: socialComments.id,
          sourceId: postTargets.postId,
          eligibleAt: socialComments.privateReplyRespondedAt,
        })
        .from(requests)
        .innerJoin(socialComments, eq(socialComments.contactId, sql`request."contactId"`))
        .innerJoin(
          postTargets,
          and(
            eq(postTargets.storeId, storeId),
            eq(postTargets.id, socialComments.postTargetId),
            eq(postTargets.channelConnectionId, socialComments.channelConnectionId),
            eq(postTargets.externalPostId, socialComments.externalPostId),
          ),
        )
        .where(
          and(
            eq(socialComments.storeId, storeId),
            isNotNull(socialComments.conversationId),
            eq(postTargets.status, 'published'),
            gte(socialComments.privateReplyRespondedAt, postTargets.publishedAt),
            gte(socialComments.privateReplyRespondedAt, sql`request."fromAt"`),
            lte(socialComments.privateReplyRespondedAt, sql`request."throughAt"`),
          ),
        );
    });
  }

  // Published targets in the shop-local day range, one row per target; the service groups them by post.
  publishedBetween(
    storeId: string,
    { from, through, timeZone }: { from: string; through: string; timeZone: string },
  ) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select({
          postId: posts.id,
          caption: sql<string>`coalesce(${postTargets.captionOverride}, ${posts.caption}, '')`,
          network: channelConnections.kind,
          publishedAt: postTargets.publishedAt,
          reach: postTargets.reach,
          reactions: postTargets.reactions,
          comments: postTargets.comments,
          linkTaps: postTargets.linkTaps,
        })
        .from(postTargets)
        .innerJoin(posts, and(eq(posts.storeId, storeId), eq(posts.id, postTargets.postId)))
        .innerJoin(
          channelConnections,
          and(
            eq(channelConnections.storeId, storeId),
            eq(channelConnections.id, postTargets.channelConnectionId),
          ),
        )
        .where(
          and(
            eq(postTargets.storeId, storeId),
            eq(postTargets.status, 'published'),
            isNotNull(postTargets.publishedAt),
            gte(postTargets.publishedAt, sql`(${from}::date)::timestamp at time zone ${timeZone}`),
            lt(
              postTargets.publishedAt,
              sql`(${through}::date + 1)::timestamp at time zone ${timeZone}`,
            ),
          ),
        )
        .orderBy(asc(postTargets.publishedAt)),
    );
  }
}
