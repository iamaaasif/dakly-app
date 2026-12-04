import { BullModule } from '@nestjs/bullmq';
import { Module, type DynamicModule } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';

import { StaffAlertDeliveryJob } from '@dakly/core/admin/jobs/staff-alert-delivery.job';
import { StaffAlertRelayJob } from '@dakly/core/admin/jobs/staff-alert-relay.job';
import { StaffAuditExportJob } from '@dakly/core/admin/jobs/staff-audit-export.job';
import { StaffAuditMaintenanceJob } from '@dakly/core/admin/jobs/staff-audit-maintenance.job';
import { StaffAlertsModule } from '@dakly/core/admin/staff-alerts.module';
import { StaffHistoryModule } from '@dakly/core/admin/staff-history.module';
import { KnowledgeIndexModule } from '@dakly/core/ai/knowledge/knowledge-index.module';
import { AiAgentModule } from '@dakly/core/ai-agent/ai-agent.module';
import { AiCostModule } from '@dakly/core/ai-cost/ai-cost.module';
import { CheckAiCostCeilingJob } from '@dakly/core/ai-cost/jobs/check-ai-cost-ceiling.job';
import { AiCreditsJobsModule } from '@dakly/core/ai-credits/ai-credits-jobs.module';
import { AiEvalModule } from '@dakly/core/ai-eval/ai-eval.module';
import { AnalyticsModule } from '@dakly/core/analytics/analytics.module';
import { AnswerSuggestionJobsModule } from '@dakly/core/answer-suggestions/answer-suggestion-jobs.module';
import { AssistantHistoryJobsModule } from '@dakly/core/assistant/assistant-history-jobs.module';
import { SendDueSecurityNoticesJob } from '@dakly/core/auth/jobs/send-due-security-notices.job';
import { SendSecurityNoticeJob } from '@dakly/core/auth/jobs/send-security-notice.job';
import { SecurityNoticesModule } from '@dakly/core/auth/security-notices.module';
import { AutomationRunsModule } from '@dakly/core/automations/automation-runs.module';
import { AutomationsModule } from '@dakly/core/automations/automations.module';
import { ContinueAutomationRunJob } from '@dakly/core/automations/jobs/continue-automation-run.job';
import { RecordAutomationBirthdaysJob } from '@dakly/core/automations/jobs/record-automation-birthdays.job';
import { ResumeWorkflowsOnWalletCredited } from '@dakly/core/automations/jobs/resume-workflows-on-wallet-credited.job';
import { StartAutomationOnBirthday } from '@dakly/core/automations/jobs/start-automation-on-birthday.job';
import { StartAutomationOnComment } from '@dakly/core/automations/jobs/start-automation-on-comment.job';
import { StartAutomationOnConsent } from '@dakly/core/automations/jobs/start-automation-on-consent.job';
import { StartAutomationOnMessageBurst } from '@dakly/core/automations/jobs/start-automation-on-message-burst.job';
import { StartAutomationOnOrderCodCollected } from '@dakly/core/automations/jobs/start-automation-on-order-cod-collected.job';
import { StartAutomationOnOrderCreated } from '@dakly/core/automations/jobs/start-automation-on-order-created.job';
import { StartAutomationOnOrderStageChanged } from '@dakly/core/automations/jobs/start-automation-on-order-stage-changed.job';
import { StartAutomationOnTagAdded } from '@dakly/core/automations/jobs/start-automation-on-tag-added.job';
import { SweepAutomationBirthdaysJob } from '@dakly/core/automations/jobs/sweep-automation-birthdays.job';
import { WakeDueRunsJob } from '@dakly/core/automations/jobs/wake-due-runs.job';
import { BillingJobsModule } from '@dakly/core/billing/billing-jobs.module';
import { BillingModule } from '@dakly/core/billing/billing.module';
import { CampaignsModule } from '@dakly/core/campaigns/campaigns.module';
import { BuildCampaignAudienceJob } from '@dakly/core/campaigns/jobs/build-campaign-audience.job';
import { QueueAudienceBuildOnApprovalStarted } from '@dakly/core/campaigns/jobs/queue-audience-build-on-approval-started.job';
import { RecordCampaignSendFailureJob } from '@dakly/core/campaigns/jobs/record-campaign-send-failure.job';
import { RecordCampaignTapJob } from '@dakly/core/campaigns/jobs/record-campaign-tap.job';
import { ResumeCampaignsOnWalletCredited } from '@dakly/core/campaigns/jobs/resume-campaigns-on-wallet-credited.job';
import { SendCampaignBatchJob } from '@dakly/core/campaigns/jobs/send-campaign-batch.job';
import { StartDueCampaignsJob } from '@dakly/core/campaigns/jobs/start-due-campaigns.job';
import { ChannelTokenHealthModule } from '@dakly/core/channels/channel-token-health.module';
import { MetaPageReconciliationModule } from '@dakly/core/channels/meta-page-reconciliation.module';
import { MetaWebhookMaintenanceModule } from '@dakly/core/channels/meta-webhook-maintenance.module';
import { MetaWebhookRoutingModule } from '@dakly/core/channels/meta-webhook-routing.module';
import { CommentsModule } from '@dakly/core/comments/comments.module';
import { RecordPrivateReplyResponse } from '@dakly/core/comments/jobs/record-private-reply-response.job';
import { ConsentsModule } from '@dakly/core/consents/consents.module';
import { WithdrawWhatsappMarketingOnMessageFailedJob } from '@dakly/core/consents/jobs/withdraw-whatsapp-marketing-on-message-failed.job';
import { ContactMemoryModule } from '@dakly/core/contact-memory/contact-memory.module';
import { ContactErasureModule } from '@dakly/core/contacts/contact-erasure.module';
import { ContactFollowUpRemindersModule } from '@dakly/core/contacts/contact-follow-up-reminders.module';
import { ContactStatsRepairModule } from '@dakly/core/contacts/contact-stats-repair.module';
import { CustomerInsightsRepairModule } from '@dakly/core/contacts/customer-insights-repair.module';
import { RemindDueContactFollowUpsJob } from '@dakly/core/contacts/jobs/remind-due-contact-follow-ups.job';
import { DueBookModule } from '@dakly/core/due-book/due-book.module';
import { SendBakiNoticeOnDueAdded } from '@dakly/core/due-book/jobs/send-baki-notice-on-due-added.job';
import { SendDueReminderOnRequested } from '@dakly/core/due-book/jobs/send-due-reminder-on-requested.job';
import { ImportsModule } from '@dakly/core/imports/imports.module';
import { FailStuckImportsJob } from '@dakly/core/imports/jobs/fail-stuck-imports.job';
import { RunContactImport } from '@dakly/core/imports/jobs/run-contact-import.job';
import { RunProductImport } from '@dakly/core/imports/jobs/run-product-import.job';
import { UndoContactImport } from '@dakly/core/imports/jobs/undo-contact-import.job';
import { ReadKhataPage } from '@dakly/core/khata-scans/jobs/read-khata-page.job';
import { KhataScansModule } from '@dakly/core/khata-scans/khata-scans.module';
import { KillSwitchesModule } from '@dakly/core/kill-switches/kill-switches.module';
import { MaintenanceModule } from '@dakly/core/maintenance/maintenance.module';
import { ContactProfileModule } from '@dakly/core/messaging/contact-profile.module';
import { ConversationReturnsModule } from '@dakly/core/messaging/conversation-returns.module';
import { ErasedContactFilesModule } from '@dakly/core/messaging/erased-contact-files.module';
import { InboundAttachmentsModule } from '@dakly/core/messaging/inbound-attachments.module';
import { CopyMessageAttachmentsJob } from '@dakly/core/messaging/jobs/copy-message-attachments.job';
import { FetchContactProfileJob } from '@dakly/core/messaging/jobs/fetch-contact-profile.job';
import { SendMessageJob } from '@dakly/core/messaging/jobs/send-message.job';
import { MessagingModule } from '@dakly/core/messaging/messaging.module';
import { EscalateUnopenedFixNowJob } from '@dakly/core/notifications/jobs/escalate-unopened-fix-now.job';
import { StreamInboxOnHandedOver } from '@dakly/core/notifications/jobs/stream-inbox-on-handed-over.job';
import { StreamInboxOnMessageDelivered } from '@dakly/core/notifications/jobs/stream-inbox-on-message-delivered.job';
import { StreamInboxOnMessageFailed } from '@dakly/core/notifications/jobs/stream-inbox-on-message-failed.job';
import { StreamInboxOnMessageRead } from '@dakly/core/notifications/jobs/stream-inbox-on-message-read.job';
import { StreamInboxOnMessageReceived } from '@dakly/core/notifications/jobs/stream-inbox-on-message-received.job';
import { StreamInboxOnMessageSent } from '@dakly/core/notifications/jobs/stream-inbox-on-message-sent.job';
import { StreamNotificationOnCreated } from '@dakly/core/notifications/jobs/stream-notification-on-created.job';
import { WakeSnoozedNotificationsJob } from '@dakly/core/notifications/jobs/wake-snoozed-notifications.job';
import { NotificationDigestModule } from '@dakly/core/notifications/notification-digest.module';
import { NotificationsModule } from '@dakly/core/notifications/notifications.module';
import { PaymentJobsModule } from '@dakly/core/payments/payment-jobs.module';
import { PaymentCallbackWorkerModule } from '@dakly/core/payments/payments.module';
import { ClockModule } from '@dakly/core/platform/clock.module';
import { loadEnv, type Env } from '@dakly/core/platform/config/env';
import { DatabaseModule } from '@dakly/core/platform/database/database.module';
import { ErrorReportingModule } from '@dakly/core/platform/logging/error-reporting.module';
import { LoggingModule } from '@dakly/core/platform/logging/logging.module';
import { RelayOutboxJob } from '@dakly/core/platform/outbox/jobs/relay-outbox.job';
import { OutboxRelayModule } from '@dakly/core/platform/outbox/outbox-relay.module';
import { OutboxModule } from '@dakly/core/platform/outbox/outbox.module';
import {
  AiReplyJobDispatcher,
  BulkJobDispatcher,
  CampaignJobDispatcher,
  InboundJobDispatcher,
  OutboundJobDispatcher,
  PaymentsJobDispatcher,
  SyncJobDispatcher,
  TransactionalJobDispatcher,
  WorkflowJobDispatcher,
} from '@dakly/core/platform/queue/job-dispatcher';
import { QUEUES } from '@dakly/core/platform/queue/queues';
import { toRedisConnection } from '@dakly/core/platform/queue/redis-connection';
import { BackfillProductPhotoTagsJob } from '@dakly/core/products/jobs/backfill-product-photo-tags.job';
import { StartProductPhotoTagBackfillJob } from '@dakly/core/products/jobs/start-product-photo-tag-backfill.job';
import { TagProductPhotoJob } from '@dakly/core/products/jobs/tag-product-photo.job';
import { ProductPhotoTagsModule } from '@dakly/core/products/product-photo-tags.module';
import { SocialPublishingModule } from '@dakly/core/social/social-publishing.module';
import { WhatsAppTemplateSyncModule } from '@dakly/core/whatsapp-templates/whatsapp-template-sync.module';

import { JobSchedulers, WORKER_SCHEDULING } from './job-schedulers';

@Module({
  providers: [
    AiReplyJobDispatcher,
    BulkJobDispatcher,
    CampaignJobDispatcher,
    InboundJobDispatcher,
    OutboundJobDispatcher,
    PaymentsJobDispatcher,
    SyncJobDispatcher,
    TransactionalJobDispatcher,
    WorkflowJobDispatcher,
    CheckAiCostCeilingJob,
    StaffAuditExportJob,
    StaffAuditMaintenanceJob,
    StaffAlertDeliveryJob,
    StaffAlertRelayJob,
    SendDueSecurityNoticesJob,
    SendSecurityNoticeJob,
    RelayOutboxJob,
    SendMessageJob,
    CopyMessageAttachmentsJob,
    FetchContactProfileJob,
    FailStuckImportsJob,
    RunContactImport,
    ReadKhataPage,
    RunProductImport,
    TagProductPhotoJob,
    BackfillProductPhotoTagsJob,
    StartProductPhotoTagBackfillJob,
    UndoContactImport,
    StreamNotificationOnCreated,
    StreamInboxOnMessageReceived,
    RecordPrivateReplyResponse,
    StreamInboxOnMessageSent,
    StreamInboxOnHandedOver,
    StreamInboxOnMessageDelivered,
    StreamInboxOnMessageRead,
    StreamInboxOnMessageFailed,
    WakeSnoozedNotificationsJob,
    RemindDueContactFollowUpsJob,
    EscalateUnopenedFixNowJob,
    WakeDueRunsJob,
    RecordAutomationBirthdaysJob,
    StartAutomationOnBirthday,
    StartAutomationOnComment,
    StartAutomationOnConsent,
    StartAutomationOnMessageBurst,
    SweepAutomationBirthdaysJob,
    StartAutomationOnOrderCreated,
    StartAutomationOnOrderCodCollected,
    StartAutomationOnOrderStageChanged,
    StartAutomationOnTagAdded,
    BuildCampaignAudienceJob,
    QueueAudienceBuildOnApprovalStarted,
    StartDueCampaignsJob,
    SendCampaignBatchJob,
    ResumeCampaignsOnWalletCredited,
    RecordCampaignSendFailureJob,
    WithdrawWhatsappMarketingOnMessageFailedJob,
    RecordCampaignTapJob,
    ContinueAutomationRunJob,
    SendBakiNoticeOnDueAdded,
    SendDueReminderOnRequested,
    ResumeWorkflowsOnWalletCredited,
    JobSchedulers,
  ],
  imports: [
    DiscoveryModule,
    KillSwitchesModule,
    AiCostModule,
    LoggingModule,
    ErrorReportingModule,
    StaffHistoryModule,
    StaffAlertsModule,
    BullModule.registerQueue({ name: QUEUES.inbound }),
    BullModule.registerQueue({ name: QUEUES.aiReply }),
    BullModule.registerQueue({ name: QUEUES.outbound }),
    BullModule.registerQueue({ name: QUEUES.sync }),
    BullModule.registerQueue({ name: QUEUES.transactional }),
    BullModule.registerQueue({ name: QUEUES.bulk }),
    BullModule.registerQueue({ name: QUEUES.workflow }),
    BullModule.registerQueue({ name: QUEUES.campaign }),
    BullModule.registerQueue({ name: QUEUES.payments }),
    DatabaseModule,
    SecurityNoticesModule,
    OutboxRelayModule,
    OutboxModule,
    NotificationsModule,
    ContactFollowUpRemindersModule,
    MetaWebhookRoutingModule,
    CommentsModule,
    PaymentCallbackWorkerModule,
    MetaWebhookMaintenanceModule,
    MessagingModule,
    InboundAttachmentsModule,
    ContactProfileModule,
    ErasedContactFilesModule,
    ChannelTokenHealthModule,
    WhatsAppTemplateSyncModule,
    MetaPageReconciliationModule,
    ContactMemoryModule,
    ConversationReturnsModule,
    AutomationRunsModule,
    AutomationsModule,
    CampaignsModule.forWorker(),
    ConsentsModule,
    ClockModule,
    DueBookModule,
    ImportsModule,
    ProductPhotoTagsModule,
    KhataScansModule,
    ContactStatsRepairModule,
    CustomerInsightsRepairModule,
    ContactErasureModule,
    AnalyticsModule,
    BillingJobsModule,
    AiCreditsJobsModule,
    BillingModule,
    PaymentJobsModule,
    AssistantHistoryJobsModule,
    MaintenanceModule,
    KnowledgeIndexModule,
    AiAgentModule,
    AnswerSuggestionJobsModule,
    AiEvalModule,
    BullModule.forRootAsync({
      useFactory: () => {
        const env = loadEnv();
        return { connection: toRedisConnection(env.REDIS_URL), prefix: env.QUEUE_PREFIX };
      },
    }),
  ],
})
export class WorkerModule {
  static register(
    driver: NonNullable<Env['metaChannel']>['driver'] | undefined,
    digestConfigured = false,
  ): DynamicModule {
    const digestEnabled = Boolean(driver && digestConfigured);
    return {
      module: WorkerModule,
      imports: [
        ...(driver ? [SocialPublishingModule.forDriver(driver)] : []),
        ...(digestEnabled ? [NotificationDigestModule] : []),
      ],
      providers: [
        { provide: WORKER_SCHEDULING, useValue: { metaEnabled: Boolean(driver), digestEnabled } },
      ],
    };
  }
}
