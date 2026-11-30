import { Inject, Injectable } from '@nestjs/common';

import { AiCreditLedgerRepository } from './ai-credit-ledger.repository';

// The purchased credits of a store. Every method that writes joins the caller's store transaction
// and takes the ledger lock, so a grant, a spend and a refund of one store never interleave.
@Injectable()
export class AiCreditPoolService {
  constructor(
    @Inject(AiCreditLedgerRepository) private readonly ledger: AiCreditLedgerRepository,
  ) {}

  async balance(storeId: string): Promise<number> {
    return (await this.ledger.latest(storeId))?.balanceAfter ?? 0;
  }

  async grant(storeId: string, input: { purchaseId: string; credits: number }): Promise<void> {
    await this.ledger.lock(storeId);
    const latest = await this.ledger.latest(storeId);
    await this.ledger.insert(storeId, {
      revision: (latest?.revision ?? 0) + 1,
      kind: 'grant',
      quantityDelta: input.credits,
      balanceAfter: (latest?.balanceAfter ?? 0) + input.credits,
      purchaseId: input.purchaseId,
      idempotencyKey: `purchase:${input.purchaseId}:grant`,
    });
  }

  // Returns false, and writes nothing, when the balance does not cover the credits. The caller
  // passes a key that is unique per spend, such as the usage reference.
  async spend(storeId: string, credits: number, idempotencyKey: string): Promise<boolean> {
    await this.ledger.lock(storeId);
    const latest = await this.ledger.latest(storeId);
    const balance = latest?.balanceAfter ?? 0;
    if (balance < credits) return false;
    await this.ledger.insert(storeId, {
      revision: (latest?.revision ?? 0) + 1,
      kind: 'spend',
      quantityDelta: -credits,
      balanceAfter: balance - credits,
      purchaseId: null,
      idempotencyKey,
    });
    return true;
  }
}
