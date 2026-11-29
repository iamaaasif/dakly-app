import { Inject, Injectable, Logger } from '@nestjs/common';

import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';

import { AuditService } from '../audit/audit.service';
import { StoreTransaction } from '../platform/database/store-transaction';
import { FILE_STORAGE_DRIVER } from '../platform/file-storage/file-storage.provider';
import { StorePurgeRepository } from './store-purge.repository';

const BATCH = 10;

@Injectable()
export class StorePurgeService {
  private readonly logger = new Logger(StorePurgeService.name);

  constructor(
    @Inject(StorePurgeRepository) private readonly repository: StorePurgeRepository,
    @Inject(FILE_STORAGE_DRIVER) private readonly storage: FileStorageDriver,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
  ) {}

  // Stores closed 30 days ago. The stored files go first and the rows second, so a crash between
  // them leaves a store that is still due and the next run finishes it (D39). No transaction is
  // open while R2 is called. One store's failure does not stop the others.
  async purgeDueStores(): Promise<void> {
    let failed = 0;
    for (const storeId of await this.repository.due(BATCH)) {
      try {
        await this.deleteStoredFiles(storeId);
        await this.repository.purge(storeId);
        await this.transaction.run(storeId, () =>
          this.audit.record(storeId, {
            actor: { kind: 'system' },
            action: 'store.purged',
            entityType: 'store',
            entityId: storeId,
          }),
        );
      } catch (error) {
        failed += 1;
        this.logger.error(
          `Purging store ${storeId} failed`,
          error instanceof Error ? error.stack : undefined,
        );
      }
    }
    if (failed > 0) throw new Error(`${failed} store purges failed`);
  }

  // Everything under the store's prefix: photos, files, imports and the audit and message archives.
  private async deleteStoredFiles(storeId: string): Promise<void> {
    let token: string | undefined;
    do {
      const page = await this.storage.listObjects(`stores/${storeId}/`, token);
      for (const { key } of page.objects) await this.storage.deleteObject(key);
      token = page.nextToken ?? undefined;
    } while (token);
  }
}
