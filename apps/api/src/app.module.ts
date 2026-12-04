import { Module } from '@nestjs/common';

import { AdLinksModule } from '@dakly/core/ad-links/ad-links.module';
import { AdminModule } from '@dakly/core/admin/admin.module';
import { KnowledgeModule } from '@dakly/core/ai/knowledge/knowledge.module';
import { UnansweredQuestionsModule } from '@dakly/core/ai/unanswered/unanswered-questions.module';
import { AiAgentSettingsModule } from '@dakly/core/ai-agent/ai-agent-settings.module';
import { AiPracticeModule } from '@dakly/core/ai-agent/ai-practice.module';
import { ReplyToolsModule } from '@dakly/core/ai-agent/reply-tools.module';
import { AiCreditsModule } from '@dakly/core/ai-credits/ai-credits.module';
import { AiRegressionCasesModule } from '@dakly/core/ai-regression/ai-regression-cases.module';
import { AnalyticsOverviewModule } from '@dakly/core/analytics/analytics-overview.module';
import { AnnouncementsModule } from '@dakly/core/announcements/announcements.module';
import { AnswerSuggestionsModule } from '@dakly/core/answer-suggestions/answer-suggestions.module';
import { AssistantModule } from '@dakly/core/assistant/assistant.module';
import { AuditLogModule } from '@dakly/core/audit/audit-log.module';
import { AuthModule } from '@dakly/core/auth/auth.module';
import { AutomationsModule } from '@dakly/core/automations/automations.module';
import { SubscriptionCheckoutModule } from '@dakly/core/billing/subscription-checkout.module';
import { CampaignsModule } from '@dakly/core/campaigns/campaigns.module';
import { MetaAuthorizationModule } from '@dakly/core/channels/meta-authorization.module';
import { MetaWebhooksModule } from '@dakly/core/channels/meta-webhooks.module';
import { CommentsModule } from '@dakly/core/comments/comments.module';
import { ConsentsModule } from '@dakly/core/consents/consents.module';
import { ContactMergeModule } from '@dakly/core/contacts/contact-merge.module';
import { ContactsModule } from '@dakly/core/contacts/contacts.module';
import { CustomerInsightsModule } from '@dakly/core/contacts/customer-insights.module';
import { ContentModule } from '@dakly/core/content/content.module';
import { CustomerProfileModule } from '@dakly/core/customer-profile/customer-profile.module';
import { DashboardModule } from '@dakly/core/dashboard/dashboard.module';
import { DataRequestsModule } from '@dakly/core/data-requests/data-requests.module';
import { DeliveryModule } from '@dakly/core/delivery/delivery.module';
import { DueBookModule } from '@dakly/core/due-book/due-book.module';
import { ImportsModule } from '@dakly/core/imports/imports.module';
import { InvoicesModule } from '@dakly/core/invoices/invoices.module';
import { KhataScansModule } from '@dakly/core/khata-scans/khata-scans.module';
import { LinksModule } from '@dakly/core/links/links.module';
import { AiReplyFeedbackModule } from '@dakly/core/messaging/ai-reply-feedback.module';
import { InboxModule } from '@dakly/core/messaging/inbox.module';
import { NotificationsModule } from '@dakly/core/notifications/notifications.module';
import { OrderChatFillModule } from '@dakly/core/orders/order-chat-fill.module';
import { OrdersModule } from '@dakly/core/orders/orders.module';
import { PaymentsModule } from '@dakly/core/payments/payments.module';
import { PlanOverviewModule } from '@dakly/core/plan-overview/plan-overview.module';
import { DatabaseModule } from '@dakly/core/platform/database/database.module';
import { LoggingModule } from '@dakly/core/platform/logging/logging.module';
import { PostPicturesModule } from '@dakly/core/post-pictures/post-pictures.module';
import { ProductsModule } from '@dakly/core/products/products.module';
import { RealtimeModule } from '@dakly/core/realtime/realtime.module';
import { SavedRepliesModule } from '@dakly/core/saved-replies/saved-replies.module';
import { SegmentsModule } from '@dakly/core/segments/segments.module';
import { SessionsModule } from '@dakly/core/sessions/sessions.module';
import { SetupChecklistModule } from '@dakly/core/setup-checklist/setup-checklist.module';
import { SmsSendersModule } from '@dakly/core/sms-senders/sms-senders.module';
import { SocialModule } from '@dakly/core/social/social.module';
import { StoresModule } from '@dakly/core/stores/stores.module';
import { WalletsModule } from '@dakly/core/wallets/wallets.module';
import { WebsiteChannelModule } from '@dakly/core/website-channel/website-channel.module';
import { WebsiteChatModule } from '@dakly/core/website-chat/website-chat.module';
import { WhatsAppTemplatesModule } from '@dakly/core/whatsapp-templates/whatsapp-templates.module';

import { HealthController } from './health.controller';

@Module({
  imports: [
    AdminModule,
    AuditLogModule,
    LoggingModule,
    DatabaseModule,
    AuthModule,
    SessionsModule,
    ContactsModule,
    CustomerProfileModule,
    ContactMergeModule,
    ContentModule,
    PostPicturesModule,
    AnalyticsOverviewModule,
    AssistantModule,
    DashboardModule,
    AnnouncementsModule,
    SetupChecklistModule,
    MetaWebhooksModule,
    MetaAuthorizationModule,
    WebsiteChannelModule,
    WebsiteChatModule,
    DeliveryModule,
    ProductsModule,
    SavedRepliesModule,
    WhatsAppTemplatesModule,
    AdLinksModule,
    AiReplyFeedbackModule,
    AnswerSuggestionsModule,
    AiRegressionCasesModule,
    OrdersModule,
    PaymentsModule,
    ConsentsModule,
    DueBookModule,
    ImportsModule,
    KhataScansModule,
    OrderChatFillModule,
    AiAgentSettingsModule,
    AiPracticeModule,
    ReplyToolsModule,
    KnowledgeModule,
    UnansweredQuestionsModule,
    LinksModule,
    CommentsModule,
    InboxModule,
    CustomerInsightsModule,
    SegmentsModule,
    AutomationsModule,
    CampaignsModule,
    StoresModule,
    DataRequestsModule,
    SocialModule,
    NotificationsModule,
    RealtimeModule,
    InvoicesModule,
    PlanOverviewModule,
    WalletsModule,
    AiCreditsModule,
    SubscriptionCheckoutModule,
    SmsSendersModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
