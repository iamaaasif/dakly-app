import { Inject, Injectable } from '@nestjs/common';

import { MAX_CONTACT_ADDRESSES } from '@dakly/contracts/customer-addresses';

import { ContactAddressesRepository } from './contact-addresses.repository';
import { customerProfileError } from './customer-profile.errors';

type Move = { fromId: string; toId: string };
type AddressMovement = { ids: string[]; originalDefaultId: string | null };

@Injectable()
export class ContactAddressMergeService {
  constructor(
    @Inject(ContactAddressesRepository) private readonly addresses: ContactAddressesRepository,
  ) {}

  // The merge service holds the locks on both contacts through the address updates.
  async move(storeId: string, move: Move): Promise<AddressMovement> {
    const source = await this.addresses.list(storeId, move.fromId);
    if (!source.length) return { ids: [], originalDefaultId: null };
    const target = await this.addresses.count(storeId, move.toId);
    if (source.length + target > MAX_CONTACT_ADDRESSES)
      throw customerProfileError('CUSTOMER_ADDRESS_MERGE_LIMIT');
    const originalDefaultId = source.find(({ isDefault }) => isDefault)?.id ?? null;
    const moved = await this.addresses.move(
      storeId,
      move,
      source.map(({ id }) => id),
    );
    await this.ensureDefault(storeId, move.toId, originalDefaultId);
    return { ids: moved.map(({ id }) => id), originalDefaultId };
  }

  async undo(storeId: string, move: Move, { ids, originalDefaultId }: AddressMovement) {
    if (!ids.length) return [];
    const returned = await this.addresses.move(storeId, move, ids);
    if (returned.length) {
      await this.ensureDefault(storeId, move.fromId, null);
      await this.ensureDefault(storeId, move.toId, originalDefaultId);
    }
    const restored = new Set(returned.map(({ id }) => id));
    return ids.filter((id) => !restored.has(id)).map((id) => `addresses:${id}`);
  }

  private async ensureDefault(storeId: string, contactId: string, preferred: string | null) {
    const rows = await this.addresses.list(storeId, contactId);
    if (rows.some(({ isDefault }) => isDefault)) return;
    const chosen = rows.find(({ id }) => id === preferred) ?? rows[0];
    if (chosen) await this.addresses.update(storeId, contactId, chosen.id, { isDefault: true });
  }
}
