import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';

import {
  type CreateCustomerAddressInput,
  createCustomerAddressSchema,
  type CustomerAddressResponse,
  type UpdateCustomerAddressInput,
  updateCustomerAddressSchema,
} from '@dakly/contracts/customer-addresses';
import type { StoreAccess } from '@dakly/contracts/team';

import { RequirePermission } from '../platform/tenancy/access.decorators';
import { CurrentAccess } from '../platform/tenancy/current-access.decorator';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { ContactAddressesService } from './contact-addresses.service';

@Controller('contacts/:contactId/addresses')
export class ContactAddressesController {
  constructor(
    @Inject(ContactAddressesService) private readonly addresses: ContactAddressesService,
  ) {}

  @Get()
  @RequirePermission('customers.view')
  list(
    @CurrentStore() storeId: string,
    @CurrentAccess() access: StoreAccess,
    @Param('contactId', ParseUUIDPipe) contactId: string,
  ): Promise<CustomerAddressResponse[]> {
    return this.addresses.list(storeId, contactId, access);
  }

  @Post()
  @RequirePermission('customers.edit')
  add(
    @CurrentStore() storeId: string,
    @CurrentAccess() access: StoreAccess,
    @Param('contactId', ParseUUIDPipe) contactId: string,
    @Body(new ZodValidationPipe(createCustomerAddressSchema)) input: CreateCustomerAddressInput,
  ): Promise<CustomerAddressResponse> {
    return this.addresses.add(storeId, contactId, access, input);
  }

  @Patch(':addressId')
  @RequirePermission('customers.edit')
  change(
    @CurrentStore() storeId: string,
    @CurrentAccess() access: StoreAccess,
    @Param('contactId', ParseUUIDPipe) contactId: string,
    @Param('addressId', ParseUUIDPipe) addressId: string,
    @Body(new ZodValidationPipe(updateCustomerAddressSchema)) input: UpdateCustomerAddressInput,
  ): Promise<CustomerAddressResponse> {
    return this.addresses.change(storeId, { contactId, addressId }, access, input);
  }

  @Delete(':addressId')
  @HttpCode(204)
  @RequirePermission('customers.edit')
  remove(
    @CurrentStore() storeId: string,
    @CurrentAccess() access: StoreAccess,
    @Param('contactId', ParseUUIDPipe) contactId: string,
    @Param('addressId', ParseUUIDPipe) addressId: string,
  ): Promise<void> {
    return this.addresses.remove(storeId, contactId, addressId, access);
  }
}
