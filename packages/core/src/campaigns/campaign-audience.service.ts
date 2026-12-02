import { Inject, Injectable } from '@nestjs/common';

import type { ChangeCampaignInput } from '@dakly/contracts/campaigns';

import { AnalyticsService } from '../analytics/analytics.service';
import { ContactsService } from '../contacts/contacts.service';
import { MessagingService } from '../messaging/messaging.service';
import { DAY_MS, HOUR_MS } from '../platform/time';
import { SegmentsService } from '../segments/segments.service';
import {
  AUDIENCE_PAGE_SIZE,
  type AudienceDecision,
  SendPolicyService,
} from '../sending/send-policy.service';
import type { ApprovalCursor } from './campaign-approval.repository';
import { CampaignSourceAudienceRepository } from './campaign-source-audience.repository';
import type { Campaign, FrozenRecipient } from './campaigns.repository';

// D24. Meta's window is 24 hours; the extra hour covers the time between our check and Meta
// accepting the message.
export const MESSENGER_CAMPAIGN_WINDOW_MS = 23 * HOUR_MS;

// A Messenger audience is judged as of one moment, so its windows and the send time agree.
export function audienceDecisionTime(
  campaign: Pick<Campaign, 'channel' | 'scheduledFor'>,
  approvedAt: Date,
): Date {
  return campaign.channel === 'messenger' ? approvedAt : (campaign.scheduledFor ?? approvedAt);
}

// A resend or follow-up draft keeps the audience of the campaign it came from.
export function changesAudience(change: ChangeCampaignInput): boolean {
  return [
    change.audienceAll,
    change.includeSegmentIds,
    change.excludeSegmentIds,
    change.skipRecentBuyerDays,
  ].some((value) => value !== undefined);
}

// The audience is read in parts: one per include segment, or the single list of people from the
// campaign a resend or follow-up draft is made from.
export function audiencePartCount(
  campaign: Pick<Campaign, 'sourceCampaignId' | 'audienceAll' | 'includeSegmentIds'>,
): number {
  return campaign.sourceCampaignId || campaign.audienceAll ? 1 : campaign.includeSegmentIds.length;
}

export type AudiencePage = {
  recipients: FrozenRecipient[];
  // Contacts read from the include segment, before exclusions.
  checked: number;
  next: ApprovalCursor;
  isLast: boolean;
};

// One page of the campaign's audience: the contacts of the include segment at the cursor, less
// the exclude segments, each with the send check's verdict.
@Injectable()
export class CampaignAudienceService {
  constructor(
    @Inject(SegmentsService) private readonly segments: SegmentsService,
    @Inject(SendPolicyService) private readonly sendPolicy: SendPolicyService,
    @Inject(MessagingService) private readonly messaging: MessagingService,
    @Inject(CampaignSourceAudienceRepository)
    private readonly sourceAudience: CampaignSourceAudienceRepository,
    @Inject(AnalyticsService) private readonly reports: AnalyticsService,
    @Inject(ContactsService) private readonly contacts: ContactsService,
  ) {}

  // A missing segment id fails here with SEGMENT_NOT_FOUND.
  async page(
    storeId: string,
    campaign: Pick<
      Campaign,
      | 'channel'
      | 'channelConnectionId'
      | 'audienceAll'
      | 'includeSegmentIds'
      | 'excludeSegmentIds'
      | 'skipRecentBuyerDays'
      | 'sourceCampaignId'
      | 'sourceOutcome'
    >,
    cursor: ApprovalCursor,
    at: Date,
  ): Promise<AudiencePage> {
    const read = await this.readPart(storeId, campaign, cursor);
    const contactIds = read.contactIds;
    const excluded = await this.leftOut(storeId, campaign, contactIds, at);
    const audience = contactIds.filter((contactId) => !excluded.has(contactId));
    // A Messenger campaign goes to Page-scoped identities, and only while their window is open. A
    // WhatsApp template goes to the number the shop holds, at any time.
    const page =
      campaign.channel === 'messenger' && campaign.channelConnectionId && audience.length
        ? await this.messaging.pageAudience(storeId, campaign.channelConnectionId, audience)
        : undefined;
    const windowClosesAtOf = new Map(
      [...(page ?? [])].flatMap(([contactId, { lastInboundAt }]) =>
        lastInboundAt
          ? [[contactId, new Date(lastInboundAt.getTime() + MESSENGER_CAMPAIGN_WINDOW_MS)] as const]
          : [],
      ),
    );
    const decisions = audience.length
      ? await this.sendPolicy.checkAudience(storeId, {
          contactIds: audience,
          channel: campaign.channel,
          category: 'marketing',
          at,
          windowClosesAtOf,
          // A WhatsApp campaign is always sent as an approved template.
          sendsTemplate: campaign.channel === 'whatsapp',
          toWhatsappPhone: campaign.channel === 'whatsapp',
        })
      : [];
    const next = read.isEnd
      ? { segmentIndex: cursor.segmentIndex + 1, contactId: null }
      : { segmentIndex: cursor.segmentIndex, contactId: read.lastContactId! };
    return {
      recipients: decisions.map((decision) =>
        toFrozenRecipient(decision, page?.get(decision.contactId), page !== undefined),
      ),
      checked: read.checked,
      next,
      isLast: next.segmentIndex >= audiencePartCount(campaign),
    };
  }

  // The upper bound shown as progress: segments can overlap and exclusions apply, and a follow-up
  // may drop people who ordered. A segment id that does not exist is refused here.
  async estimatedSize(
    storeId: string,
    campaign: Pick<
      Campaign,
      | 'audienceAll'
      | 'includeSegmentIds'
      | 'excludeSegmentIds'
      | 'sourceCampaignId'
      | 'sourceOutcome'
    >,
  ): Promise<number> {
    if (campaign.sourceCampaignId && campaign.sourceOutcome)
      return this.sourceAudience.count(storeId, {
        campaignId: campaign.sourceCampaignId,
        outcome: campaign.sourceOutcome,
      });
    let total = campaign.audienceAll ? await this.segments.allCustomerCount(storeId) : 0;
    for (const segmentId of campaign.audienceAll ? [] : campaign.includeSegmentIds)
      total += await this.segments.contactCount(storeId, segmentId);
    for (const segmentId of campaign.excludeSegmentIds)
      await this.segments.assertExists(storeId, segmentId);
    return total;
  }

  // People in an exclude segment, and recent buyers when asked, are left out rather than skipped.
  private async leftOut(
    storeId: string,
    campaign: Pick<Campaign, 'excludeSegmentIds' | 'skipRecentBuyerDays'>,
    contactIds: string[],
    at: Date,
  ): Promise<Set<string>> {
    const excluded = new Set<string>();
    if (!contactIds.length) return excluded;
    for (const segmentId of campaign.excludeSegmentIds)
      for (const id of await this.segments.matchingContactIds(storeId, segmentId, contactIds))
        excluded.add(id);
    if (campaign.skipRecentBuyerDays) {
      const since = new Date(at.getTime() - campaign.skipRecentBuyerDays * DAY_MS);
      for (const id of await this.contacts.listIdsOrderedSince(storeId, contactIds, since))
        excluded.add(id);
    }
    return excluded;
  }

  // A follow-up drops people who ordered after the campaign; a resend keeps everyone unread.
  private async readPart(
    storeId: string,
    campaign: Pick<
      Campaign,
      'audienceAll' | 'includeSegmentIds' | 'sourceCampaignId' | 'sourceOutcome'
    >,
    cursor: ApprovalCursor,
  ) {
    const page = { cursor: cursor.contactId ?? undefined, limit: AUDIENCE_PAGE_SIZE };
    if (!campaign.sourceCampaignId || !campaign.sourceOutcome) {
      const contactIds = campaign.audienceAll
        ? await this.segments.allCustomerIds(storeId, page)
        : await this.segments.contactIds(
            storeId,
            campaign.includeSegmentIds[cursor.segmentIndex]!,
            page,
          );
      return {
        contactIds,
        checked: contactIds.length,
        isEnd: contactIds.length < AUDIENCE_PAGE_SIZE,
        lastContactId: contactIds.at(-1),
      };
    }
    const source = { campaignId: campaign.sourceCampaignId, outcome: campaign.sourceOutcome };
    const reached = await this.sourceAudience.contactIds(storeId, source, page);
    const ordered =
      source.outcome === 'follow_up_unordered'
        ? new Set(
            await this.reports.attributedBuyerIds(
              storeId,
              { type: 'campaign', id: source.campaignId },
              reached,
            ),
          )
        : new Set<string>();
    return {
      contactIds: reached.filter((contactId) => !ordered.has(contactId)),
      checked: reached.length,
      isEnd: reached.length < AUDIENCE_PAGE_SIZE,
      lastContactId: reached.at(-1),
    };
  }
}

// A quiet-hours defer is queued: the sender waits for the allowed time. A contact with no
// identity on the Page has no chat there, which the window check reports first; say what is wrong.
function toFrozenRecipient(
  { contactId, phone, decision }: AudienceDecision,
  identity: { identityId: string; address: string } | undefined,
  onPage: boolean,
): FrozenRecipient {
  const route = onPage
    ? {
        contactIdentityId: identity?.identityId ?? null,
        destinationAddress: identity?.address ?? null,
      }
    : { destinationAddress: phone };
  if (decision.action !== 'skip')
    return { contactId, ...route, status: 'queued', skipReason: null };
  const noAddress = onPage && !identity && decision.reason === 'window_closed';
  return {
    contactId,
    ...route,
    status: 'skipped',
    skipReason: noAddress ? 'no_address' : decision.reason,
  };
}
