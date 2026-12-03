import { Inject, Injectable } from '@nestjs/common';

import type { PosImportSale } from '@dakly/contracts/pos-imports';

import { Clock } from '../platform/clock';
import { newId } from '../platform/database/new-id';
import { OutboxService } from '../platform/outbox/outbox.service';
import { StoresService } from '../stores/stores.service';
import { PosSalesRepository } from './pos-sales.repository';

const storedReference = (reference: string) => `pos:${reference}`;

@Injectable()
export class PosSalesService {
  constructor(
    @Inject(PosSalesRepository) private readonly repository: PosSalesRepository,
    @Inject(StoresService) private readonly stores: StoresService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async findByReference(storeId: string, references: string[]) {
    const sales = references.length
      ? await this.repository.findByReference(storeId, references.map(storedReference))
      : [];
    return new Map(
      sales.flatMap((sale) => (sale.reference ? [[sale.reference.slice(4), sale] as const] : [])),
    );
  }

  // The import runner calls this inside a batch transaction, so the sale and its event commit together.
  async record(
    storeId: string,
    sale: PosImportSale,
    buyer: { userId: string | null; contactId: string | null },
  ) {
    const inserted = await this.repository.insert(storeId, {
      ...buyer,
      id: newId(),
      number: await this.stores.nextOrderNumber(storeId),
      reference: storedReference(sale.reference),
      name: sale.name ?? 'Counter sale',
      phone: sale.phone ?? null,
      amountPoisha: sale.total,
      soldAt: sale.soldAt,
    });
    if (!inserted) return false;
    await this.outbox.publish({
      type: 'order.imported',
      storeId,
      occurredAt: this.clock.now().toISOString(),
      payload: { orderId: inserted.id },
    });
    return true;
  }
}
