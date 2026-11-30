import { Inject, Injectable } from '@nestjs/common';

import type {
  AnalyticsAiAgentResponse,
  AnalyticsAiVersionsResponse,
  AnalyticsQuery,
} from '@dakly/contracts/analytics';

import { AiChatReportService } from '../messaging/ai-chat-report.service';
import { AiVersionReportService } from '../messaging/ai-version-report.service';
import { percent } from './analytics-ratios';
import { AnalyticsService } from './analytics.service';

// Model calls a chat causes: the reply, its category, and reading a customer's voice note or photo.
const AGENT_PURPOSES = [
  'chat_reply',
  'comment_reply',
  'classify',
  'transcribe',
  'describe_image',
  'contact_memory',
] as const;

@Injectable()
export class AnalyticsAiAgentService {
  constructor(
    @Inject(AnalyticsService) private readonly reports: AnalyticsService,
    @Inject(AiChatReportService) private readonly chats: AiChatReportService,
    @Inject(AiVersionReportService) private readonly versionReport: AiVersionReportService,
  ) {}

  async aiAgent(storeId: string, { period }: AnalyticsQuery): Promise<AnalyticsAiAgentResponse> {
    const { asOf, timeZone, current, previous } = await this.reports.periods(storeId, period);
    const now = { ...current, timeZone };
    const before = { ...previous, timeZone };
    const [chatsNow, chatsBefore, ordersNow, ordersBefore, costNow, costBefore] = await Promise.all(
      [
        this.chats.chats(storeId, now),
        this.chats.chats(storeId, before),
        this.reports.aiOrders(storeId, now),
        this.reports.aiOrders(storeId, before),
        this.reports.aiCostPoisha(storeId, now, AGENT_PURPOSES),
        this.reports.aiCostPoisha(storeId, before, AGENT_PURPOSES),
      ],
    );
    const handedOver = (rows: typeof chatsNow) =>
      rows.handedOver.reduce((total, row) => total + row.chats, 0);
    const resolution = (rows: typeof chatsNow) =>
      percent(rows.resolved, rows.aiChats - rows.inProgress);

    return {
      asOf,
      timeZone,
      current,
      previous,
      chats: { current: chatsNow.aiChats, previous: chatsBefore.aiChats },
      resolved: { current: chatsNow.resolved, previous: chatsBefore.resolved },
      resolutionPercent: { current: resolution(chatsNow), previous: resolution(chatsBefore) },
      answeredByPerson: {
        current: chatsNow.answeredByPerson,
        previous: chatsBefore.answeredByPerson,
      },
      handedOver: { current: handedOver(chatsNow), previous: handedOver(chatsBefore) },
      stillOpen: chatsNow.inProgress,
      handoverReasons: [...chatsNow.handedOver].sort((a, b) => b.chats - a.chats),
      orders: { current: ordersNow.count, previous: ordersBefore.count },
      sales: {
        currentPoisha: ordersNow.salesPoisha.toString(),
        previousPoisha: ordersBefore.salesPoisha.toString(),
      },
      cost: { currentPoisha: costNow.toString(), previousPoisha: costBefore.toString() },
    };
  }

  async versions(
    storeId: string,
    { period }: AnalyticsQuery,
  ): Promise<AnalyticsAiVersionsResponse> {
    const { asOf, timeZone, current } = await this.reports.periods(storeId, period);
    const rows = await this.versionReport.versions(storeId, { ...current, timeZone });
    return {
      asOf,
      timeZone,
      current,
      versions: rows.map((row) => ({
        promptVersion: row.promptVersion,
        model: row.model,
        chats: row.chats,
        replies: row.replies,
        ordersWon: row.ordersWon,
        handedOver: row.handedOver,
        thumbsDownReplies: row.thumbsDownReplies,
        ordersWonPercent: percent(row.ordersWon, row.chats),
        handoverPercent: percent(row.handedOver, row.chats),
        thumbsDownPercent: percent(row.thumbsDownReplies, row.replies),
        averageReplyMs: row.replies === 0 ? null : Math.round(row.latencyMs / row.replies),
        averageToolRounds:
          row.replies === 0 ? null : Math.round((row.toolRounds / row.replies) * 10) / 10,
        costPerChatPoisha: (
          (row.costPoisha + BigInt(row.chats) / 2n) /
          BigInt(row.chats)
        ).toString(),
      })),
    };
  }
}
