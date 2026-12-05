import { describe, expect, it, vi } from 'vitest';

import type { AccountSecurityEventsService } from '../account-security-events/account-security-events.service';
import type { OutboxRelayService } from '../platform/outbox/outbox-relay.service';
import type { OutboxService } from '../platform/outbox/outbox.service';
import type { SessionsService } from '../sessions/sessions.service';
import type { StorePurgeService } from '../stores/store-purge.service';
import type { UsageService } from '../usage/usage.service';
import type { AuditArchiveService } from './audit-archive.service';
import type { FilePurgeService } from './file-purge.service';
import type { MaintenanceRollupsService } from './maintenance-rollups.service';
import { MaintenanceService } from './maintenance.service';
import type { RetentionPurgeService } from './retention-purge.service';

function build(rollUp: () => Promise<void>) {
  const done = () => vi.fn().mockResolvedValue(undefined);
  const parts = {
    rollups: {
      ensurePartitions: done(),
      rollUpFinishedDays: vi.fn(rollUp),
      dropExpiredPartitions: done(),
    },
    archive: { archiveExpiredMonths: done() },
    files: { purgeExpiredFiles: done(), purgeOrphanProductObjects: done() },
    accountEvents: { purgeExpired: done() },
    retention: { purgeStoreTables: done(), archiveStoreMessages: done() },
    sessions: { purgeExpired: done() },
    outbox: { purgePublished: done() },
    outboxRelay: { scrubLegacyPostbacks: done() },
    usage: { purgeExpired: done() },
    storePurge: { purgeDueStores: done() },
  };
  const service = new MaintenanceService(
    parts.rollups as unknown as MaintenanceRollupsService,
    parts.archive as unknown as AuditArchiveService,
    parts.files as unknown as FilePurgeService,
    parts.accountEvents as unknown as AccountSecurityEventsService,
    parts.retention as unknown as RetentionPurgeService,
    parts.sessions as unknown as SessionsService,
    parts.outbox as unknown as OutboxService,
    parts.outboxRelay as unknown as OutboxRelayService,
    parts.usage as unknown as UsageService,
    parts.storePurge as unknown as StorePurgeService,
  );
  return { service, ...parts };
}

describe('MaintenanceService', () => {
  it('runs every later step after a failed one, then reports the failure', async () => {
    const {
      service,
      rollups,
      archive,
      files,
      accountEvents,
      retention,
      sessions,
      outbox,
      usage,
      storePurge,
    } = build(() => Promise.reject(new Error('store scan failed')));

    await expect(service.run()).rejects.toMatchObject({ code: 'MAINTENANCE_STEPS_FAILED' });

    expect(rollups.dropExpiredPartitions).toHaveBeenCalledOnce();
    expect(archive.archiveExpiredMonths).toHaveBeenCalledOnce();
    expect(files.purgeExpiredFiles).toHaveBeenCalledOnce();
    expect(files.purgeOrphanProductObjects).toHaveBeenCalledOnce();
    expect(accountEvents.purgeExpired).toHaveBeenCalledOnce();
    expect(retention.purgeStoreTables).toHaveBeenCalledOnce();
    expect(retention.archiveStoreMessages).toHaveBeenCalledOnce();
    expect(sessions.purgeExpired).toHaveBeenCalledOnce();
    expect(outbox.purgePublished).toHaveBeenCalledOnce();
    expect(usage.purgeExpired).toHaveBeenCalledOnce();
    expect(storePurge.purgeDueStores).toHaveBeenCalledOnce();
  });

  it('finishes quietly when every step works', async () => {
    const { service, outbox, outboxRelay } = build(() => Promise.resolve());
    await service.run();
    expect(outbox.purgePublished).toHaveBeenCalledBefore(outboxRelay.scrubLegacyPostbacks);
  });
});
