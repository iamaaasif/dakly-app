import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';

import { AccountSecurityEventsModule } from '../account-security-events/account-security-events.module';
import { AiCostModule } from '../ai-cost/ai-cost.module';
import { AiCreditsModule } from '../ai-credits/ai-credits.module';
import { AiRateModule } from '../ai-rate/ai-rate.module';
import { AuditModule } from '../audit/audit.module';
import { CodesModule } from '../auth/codes.module';
import { SecurityNoticesModule } from '../auth/security-notices.module';
import { UsersModule } from '../auth/users.module';
import { BillingModule } from '../billing/billing.module';
import { CampaignsModule } from '../campaigns/campaigns.module';
import { ContactErasureModule } from '../contacts/contact-erasure.module';
import { ContactsModule } from '../contacts/contacts.module';
import { DataRequestsModule } from '../data-requests/data-requests.module';
import { InvoicesModule } from '../invoices/invoices.module';
import { KillSwitchesModule } from '../kill-switches/kill-switches.module';
import { MessagingModule } from '../messaging/messaging.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PaymentsModule } from '../payments/payments.module';
import { CacheModule } from '../platform/cache/cache.module';
import { ClockModule } from '../platform/clock.module';
import { loadEnv } from '../platform/config/env';
import { CryptoModule } from '../platform/crypto/crypto.module';
import { TotpCredentials } from '../platform/crypto/totp-credentials';
import { ProviderHealthModule } from '../provider-health/provider-health.module';
import { ReconciliationModule } from '../reconciliation/reconciliation.module';
import { SessionsModule } from '../sessions/sessions.module';
import { SmsModule } from '../sms/sms.module';
import { SmsSendersModule } from '../sms-senders/sms-senders.module';
import { SocialRecoveryModule } from '../social/social-recovery.module';
import { StoresModule } from '../stores/stores.module';
import { TeamModule } from '../team/team.module';
import { WalletsModule } from '../wallets/wallets.module';
import { AbuseReportsController } from './abuse-reports.controller';
import { AbuseReportsRepository } from './abuse-reports.repository';
import { AbuseReportsService } from './abuse-reports.service';
import { AdminAnnouncementsController } from './admin-announcements.controller';
import { AdminAnnouncementsRepository } from './admin-announcements.repository';
import { AdminAnnouncementsService } from './admin-announcements.service';
import { AdminHomeController } from './admin-home.controller';
import { AdminHomeRepository } from './admin-home.repository';
import { AdminHomeService, AI_DAILY_PLATFORM_BUDGET } from './admin-home.service';
import { AdminPricingController } from './admin-pricing.controller';
import { AdminPricingService } from './admin-pricing.service';
import { AiRateController } from './ai-rate.controller';
import { BreakGlassController } from './break-glass.controller';
import { BreakGlassService } from './break-glass.service';
import { CompanyReportsController } from './company-reports.controller';
import { CompanyReportsService } from './company-reports.service';
import { DataRequestAdminController } from './data-request-admin.controller';
import { DataRequestAdminService } from './data-request-admin.service';
import { KillSwitchAdminService } from './kill-switch-admin.service';
import { KillSwitchController } from './kill-switch.controller';
import { OpsReportsController } from './ops-reports.controller';
import { OwnerRecoveryHistoryController } from './owner-recovery-history.controller';
import { OwnerSupportController } from './owner-support.controller';
import { PlanCatalogueController } from './plan-catalogue.controller';
import { ReconciliationController } from './reconciliation.controller';
import { AdminRefundController } from './refund.controller';
import { AdminRefundService } from './refund.service';
import { RiskyActionConfirmation } from './risky-action-confirmation';
import { AdminSettlementService } from './settlement.service';
import { ShopBillingController } from './shop-billing.controller';
import { ShopBillingService } from './shop-billing.service';
import { ShopsController } from './shops.controller';
import { ShopsRepository } from './shops.repository';
import { ShopsService } from './shops.service';
import { SmsSenderReviewController } from './sms-sender-review.controller';
import { SmsSenderReviewService } from './sms-sender-review.service';
import { StaffAccessService } from './staff-access.service';
import { StaffAlertsController } from './staff-alerts.controller';
import { StaffAlertsModule } from './staff-alerts.module';
import { StaffAttempts } from './staff-attempts';
import { StaffAuditRepository } from './staff-audit.repository';
import { StaffAuditService } from './staff-audit.service';
import { StaffAuthController } from './staff-auth.controller';
import { StaffAuthService } from './staff-auth.service';
import { StaffFactorsService } from './staff-factors.service';
import { StaffHistoryController } from './staff-history.controller';
import { StaffHistoryModule } from './staff-history.module';
import { StaffIdentityModule } from './staff-identity.module';
import { StaffLifecycleController } from './staff-lifecycle.controller';
import { StaffLifecycleRepository } from './staff-lifecycle.repository';
import { StaffLifecycleService } from './staff-lifecycle.service';
import { StaffRecoveryHistoryService } from './staff-recovery-history.service';
import { StaffRecoveryController } from './staff-recovery.controller';
import { StaffRecoveryRepository } from './staff-recovery.repository';
import { StaffRecoveryService } from './staff-recovery.service';
import { StaffRosterController } from './staff-roster.controller';
import { StaffRosterRepository } from './staff-roster.repository';
import { StaffRosterService } from './staff-roster.service';
import { StaffSessionsService } from './staff-sessions.service';
import { StaffSupportController } from './staff-support.controller';
import { StaffTokens } from './staff-tokens';
import { StaffGuard } from './staff.guard';
import { StaffRepository } from './staff.repository';
import { StoreReopenController } from './store-reopen.controller';
import { StoreReopenService } from './store-reopen.service';
import { StoreSuspensionController } from './store-suspension.controller';
import { StoreSuspensionService } from './store-suspension.service';
import { SupportAuditService } from './support-audit.service';
import { SupportOwnerService } from './support-owner.service';
import { SupportController } from './support.controller';
import { SupportRepository } from './support.repository';
import { SupportService } from './support.service';
import { WalletCreditController } from './wallet-credit.controller';
import { WalletCreditService } from './wallet-credit.service';

@Module({
  imports: [
    SecurityNoticesModule,
    SessionsModule,
    AccountSecurityEventsModule,
    StaffHistoryModule,
    StaffAlertsModule,
    StaffIdentityModule,
    CryptoModule,
    CacheModule,
    UsersModule,
    CodesModule,
    SmsModule,
    TeamModule,
    ContactsModule,
    AuditModule,
    ClockModule,
    WalletsModule,
    SmsSendersModule,
    KillSwitchesModule,
    AiCostModule,
    AiRateModule,
    ProviderHealthModule,
    AiCreditsModule,
    BillingModule,
    CampaignsModule,
    MessagingModule,
    InvoicesModule,
    ReconciliationModule,
    PaymentsModule,
    DataRequestsModule,
    ContactErasureModule,
    SocialRecoveryModule,
    StoresModule,
    NotificationsModule,
  ],
  controllers: [
    AbuseReportsController,
    AdminAnnouncementsController,
    AdminHomeController,
    CompanyReportsController,
    AiRateController,
    StaffLifecycleController,
    StaffRecoveryController,
    OwnerRecoveryHistoryController,
    StaffAuthController,
    BreakGlassController,
    StaffAlertsController,
    StaffSupportController,
    OwnerSupportController,
    SupportController,
    StaffHistoryController,
    StaffRosterController,
    WalletCreditController,
    AdminRefundController,
    SmsSenderReviewController,
    KillSwitchController,
    OpsReportsController,
    ShopsController,
    ShopBillingController,
    PlanCatalogueController,
    AdminPricingController,
    ReconciliationController,
    DataRequestAdminController,
    StoreReopenController,
    StoreSuspensionController,
  ],
  providers: [
    AbuseReportsRepository,
    AdminAnnouncementsRepository,
    AdminAnnouncementsService,
    AdminHomeRepository,
    AdminHomeService,
    CompanyReportsService,
    {
      provide: AI_DAILY_PLATFORM_BUDGET,
      useFactory: () => loadEnv().AI_DAILY_PLATFORM_BUDGET_MICRO_USD ?? null,
    },
    AbuseReportsService,
    AdminPricingService,
    StaffLifecycleRepository,
    StaffLifecycleService,
    StaffRecoveryService,
    StaffRecoveryHistoryService,
    StaffRecoveryRepository,
    SupportRepository,
    RiskyActionConfirmation,
    BreakGlassService,
    WalletCreditService,
    AdminRefundService,
    AdminSettlementService,
    DataRequestAdminService,
    StoreReopenService,
    StoreSuspensionService,
    SmsSenderReviewService,
    KillSwitchAdminService,
    ShopsRepository,
    ShopsService,
    ShopBillingService,
    SupportService,
    SupportOwnerService,
    SupportAuditService,
    TotpCredentials,
    StaffRepository,
    StaffAuthService,
    StaffFactorsService,
    StaffSessionsService,
    StaffAccessService,
    StaffRosterRepository,
    StaffRosterService,
    StaffAuditService,
    StaffAuditRepository,
    StaffAttempts,
    StaffTokens,
    { provide: APP_GUARD, useClass: StaffGuard },
  ],
  exports: [StaffAccessService, StaffSessionsService, StaffAuditService],
})
export class AdminModule {}
