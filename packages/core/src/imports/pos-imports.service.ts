import { Inject, Injectable } from '@nestjs/common';

import type { CreateImportInput } from '@dakly/contracts/contacts';
import {
  posImportMappingSchema,
  type PosImportPreview,
  type StartPosImportInput,
} from '@dakly/contracts/pos-imports';
import type { StoreAccess } from '@dakly/contracts/team';
import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';

import { ContactsService } from '../contacts/contacts.service';
import { PosSalesService } from '../orders/pos-sales.service';
import { RateLimiter } from '../platform/cache/rate-limiter';
import { Clock } from '../platform/clock';
import { StoreTransaction } from '../platform/database/store-transaction';
import { AppError, PLATFORM_ERRORS } from '../platform/errors/app-error';
import { FILE_STORAGE_DRIVER } from '../platform/file-storage/file-storage.provider';
import { UploadSafetyService } from '../platform/file-storage/upload-safety.service';
import { OutboxService } from '../platform/outbox/outbox.service';
import { TeamService } from '../team/team.service';
import { type ImportRun, ImportRunner } from './import-runner';
import type { ImportCounts, ImportReportLine } from './imports.repository';
import { readPosImportRows, type PosImportRow } from './pos-import-rows';
import { PosImportsRepository } from './pos-imports.repository';

const fields = {
  reference: 'Sale reference',
  soldAt: 'Sale date',
  total: 'Amount',
  phone: 'Phone',
  name: 'Customer name',
};
const conflictMessage = 'This sale reference has a different saved date, total or phone';
const duplicateMessage = 'This sale is already imported';
type Editor = { userId: string; access: StoreAccess };

@Injectable()
export class PosImportsService {
  private readonly runner: ImportRunner<PosImportRow>;

  constructor(
    @Inject(PosImportsRepository) private readonly repository: PosImportsRepository,
    @Inject(ContactsService) private readonly contacts: ContactsService,
    @Inject(PosSalesService) private readonly sales: PosSalesService,
    @Inject(TeamService) private readonly team: TeamService,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(OutboxService) outbox: OutboxService,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(FILE_STORAGE_DRIVER) storage: FileStorageDriver,
    @Inject(RateLimiter) limiter: RateLimiter,
    @Inject(UploadSafetyService) uploads: UploadSafetyService,
  ) {
    this.runner = new ImportRunner(
      { repository, transaction, outbox, clock, storage, limiter, uploads },
      {
        name: 'pos-import',
        startedEvent: 'import.started',
        batchSize: 25,
        fieldLabels: fields,
        readFile: (text, { columnMapping }) =>
          readPosImportRows(text, posImportMappingSchema.parse(columnMapping), clock.now()),
        writeBatch: (run, batch, counts) => this.writeBatch(run, batch, counts),
      },
    );
  }

  private requireOrders(access: StoreAccess, level: 'view' | 'edit') {
    if (!this.team.canAccess(access, 'orders', level))
      throw new AppError('PERMISSION_DENIED', PLATFORM_ERRORS.PERMISSION_DENIED);
  }

  create(storeId: string, input: CreateImportInput, { userId, access }: Editor) {
    this.requireOrders(access, 'edit');
    return this.runner.create(storeId, input.sizeBytes, { kind: 'user', userId });
  }

  get(storeId: string, importId: string, access: StoreAccess) {
    this.requireOrders(access, 'view');
    return this.runner.get(storeId, importId);
  }

  async start(
    storeId: string,
    importId: string,
    { mapping }: StartPosImportInput,
    { userId, access }: Editor,
  ) {
    this.requireOrders(access, 'edit');
    await this.runner.start(storeId, importId, {
      columnMapping: mapping,
      duplicateMode: 'skip',
      consentEvidence: null,
      hasConsentConfirmation: false,
      startedAt: this.clock.now(),
      startedByUserId: userId,
    });
    return this.runner.get(storeId, importId);
  }

  async preview(
    storeId: string,
    importId: string,
    { mapping }: StartPosImportInput,
    access: StoreAccess,
  ): Promise<PosImportPreview> {
    this.requireOrders(access, 'edit');
    const { file } = await this.runner.readBeforeStart(storeId, importId, mapping);
    const matches = await this.reconcile(storeId, file.rows);
    const invalid = new Map<number, string>();
    for (const { rowNumber, message } of file.errors) {
      if (rowNumber !== undefined && !invalid.has(rowNumber)) invalid.set(rowNumber, message);
    }
    const counts = { new: 0, linked: 0, already_imported: 0, conflict: 0, invalid: invalid.size };
    const rows: PosImportPreview['rows'] = [...invalid].map(([rowNumber, message]) => ({
      rowNumber,
      result: 'invalid',
      message,
    }));
    for (const { rowNumber, result } of matches) {
      counts[result] += 1;
      const message = result === 'conflict' ? conflictMessage : undefined;
      rows.push({ rowNumber, result, message });
    }
    return { counts, rows: rows.slice(0, 300) };
  }

  run(storeId: string, importId: string) {
    return this.runner.run(storeId, importId);
  }

  async sweepStuckImports() {
    const before = this.runner.stuckBefore();
    await this.runner.sweepStuck(await this.repository.storesWithStuckImports(before), before);
  }

  private async reconcile(storeId: string, batch: PosImportRow[]) {
    const phones = [...new Set(batch.flatMap(({ sale }) => (sale.phone ? [sale.phone] : [])))];
    const [orders, contacts] = await Promise.all([
      this.sales.findByReference(
        storeId,
        batch.map(({ sale }) => sale.reference),
      ),
      phones.length ? this.contacts.findImportMatches(storeId, phones) : [],
    ]);
    const contactsByPhone = new Map(contacts.map(({ id, phone }) => [phone, id]));
    return batch.map((row) => {
      const { reference, phone } = row.sale;
      const saved = orders.get(reference);
      const contactId = phone ? (contactsByPhone.get(phone) ?? null) : null;
      return { ...row, contactId, result: reconcileSale(row.sale, saved, contactId) };
    });
  }

  private async writeBatch(
    run: ImportRun,
    batch: PosImportRow[],
    counts: ImportCounts,
  ): Promise<ImportReportLine[]> {
    const { storeId, found } = run;
    return this.transaction.runLocked(storeId, async () => {
      const notes: ImportReportLine[] = [];
      for (const { rowNumber, sale, contactId, result } of await this.reconcile(storeId, batch)) {
        if (result === 'conflict') {
          counts.rowsFailed += 1;
          notes.push({ rowNumber, message: conflictMessage });
        } else if (
          result === 'already_imported' ||
          !(await this.sales.record(storeId, sale, { userId: found.startedByUserId, contactId }))
        ) {
          counts.rowsSkipped += 1;
          notes.push({ rowNumber, message: duplicateMessage });
        } else {
          counts.rowsAdded += 1;
          if (sale.phone && !contactId)
            notes.push({ rowNumber, message: 'No customer has this phone' });
        }
      }
      return notes;
    });
  }
}

function reconcileSale(
  sale: PosImportRow['sale'],
  saved: { amountPoisha: number; soldAt: Date; phone: string | null } | undefined,
  contactId: string | null,
): Exclude<PosImportPreview['rows'][number]['result'], 'invalid'> {
  if (!saved) return contactId ? 'linked' : 'new';
  return saved.amountPoisha === sale.total &&
    saved.soldAt.getTime() === sale.soldAt.getTime() &&
    saved.phone === (sale.phone ?? null)
    ? 'already_imported'
    : 'conflict';
}
