import { Inject, Injectable } from '@nestjs/common';

import {
  type CreateCustomerAddressInput,
  type CustomerAddressResponse,
  MAX_CONTACT_ADDRESSES,
  type UpdateCustomerAddressInput,
} from '@dakly/contracts/customer-addresses';
import type { StoreAccess } from '@dakly/contracts/team';

import { ContactsService } from '../contacts/contacts.service';
import { StoreTransaction } from '../platform/database/store-transaction';
import { type ContactAddressRow, ContactAddressesRepository } from './contact-addresses.repository';
import { customerProfileError } from './customer-profile.errors';

function toResponse(row: ContactAddressRow): CustomerAddressResponse {
  return {
    id: row.id,
    label: row.label,
    addressLine: row.addressLine,
    district: row.district,
    bdAreaId: row.bdAreaId,
    isDefault: row.isDefault,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class ContactAddressesService {
  constructor(
    @Inject(ContactAddressesRepository) private readonly addresses: ContactAddressesRepository,
    @Inject(ContactsService) private readonly contacts: ContactsService,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
  ) {}

  async list(storeId: string, contactId: string, access: StoreAccess) {
    await this.contacts.getById(storeId, contactId, access);
    const rows = await this.addresses.listWithAreas(storeId, contactId);
    return rows.map(({ address, area }) => ({
      ...toResponse(address),
      ...(area?.id ? { area } : {}),
    }));
  }

  async add(
    storeId: string,
    contactId: string,
    access: StoreAccess,
    input: CreateCustomerAddressInput,
  ): Promise<CustomerAddressResponse> {
    await this.contacts.getById(storeId, contactId, access);
    await this.checkArea(storeId, input.bdAreaId);
    return this.transaction.run(storeId, async () => {
      await this.lockAddressBook(storeId, contactId);
      const existing = await this.addresses.count(storeId, contactId);
      if (existing >= MAX_CONTACT_ADDRESSES) throw customerProfileError('CUSTOMER_ADDRESS_LIMIT');
      // The first address is the default, so an order always has one to offer.
      const isDefault = input.isDefault || existing === 0;
      if (isDefault) await this.addresses.clearDefault(storeId, contactId, null);
      const row = await this.addresses.insert(storeId, contactId, { ...input, isDefault });
      if (!row) throw customerProfileError('CUSTOMER_ADDRESS_NOT_FOUND');
      return toResponse(row);
    });
  }

  async change(
    storeId: string,
    { contactId, addressId }: { contactId: string; addressId: string },
    access: StoreAccess,
    input: UpdateCustomerAddressInput,
  ): Promise<CustomerAddressResponse> {
    await this.contacts.getById(storeId, contactId, access);
    if (input.bdAreaId !== undefined) await this.checkArea(storeId, input.bdAreaId);
    return this.transaction.run(storeId, async () => {
      await this.lockAddressBook(storeId, contactId);
      if (input.isDefault) await this.addresses.clearDefault(storeId, contactId, addressId);
      const row = await this.addresses.update(storeId, contactId, addressId, input);
      if (!row) throw customerProfileError('CUSTOMER_ADDRESS_NOT_FOUND');
      return toResponse(row);
    });
  }

  async remove(storeId: string, contactId: string, addressId: string, access: StoreAccess) {
    await this.contacts.getById(storeId, contactId, access);
    await this.transaction.run(storeId, async () => {
      await this.lockAddressBook(storeId, contactId);
      if (!(await this.addresses.remove(storeId, contactId, addressId)))
        throw customerProfileError('CUSTOMER_ADDRESS_NOT_FOUND');
      // Removing the default hands it to the oldest address left.
      const left = await this.addresses.list(storeId, contactId);
      const [oldest] = left;
      if (oldest && !left.some((row) => row.isDefault))
        await this.addresses.update(storeId, contactId, oldest.id, { isDefault: true });
    });
  }

  private async lockAddressBook(storeId: string, contactId: string) {
    if (!(await this.addresses.lockContact(storeId, contactId)))
      throw customerProfileError('CUSTOMER_PROFILE_NOT_FOUND');
  }

  private async checkArea(storeId: string, bdAreaId: number | null) {
    if (bdAreaId !== null && !(await this.addresses.areaExists(storeId, bdAreaId)))
      throw customerProfileError('CUSTOMER_ADDRESS_AREA_UNKNOWN');
  }
}
