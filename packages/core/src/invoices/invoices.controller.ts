import { Controller, Get, Inject, Param, ParseUUIDPipe, Query } from '@nestjs/common';

import {
  invoiceListQuerySchema,
  type InvoiceDetail,
  type InvoiceListQuery,
  type InvoiceListResponse,
} from '@dakly/contracts/billing';

import { RequirePermission } from '../platform/tenancy/access.decorators';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { InvoicesService } from './invoices.service';

@Controller('billing/invoices')
export class InvoicesController {
  constructor(@Inject(InvoicesService) private readonly invoices: InvoicesService) {}

  @Get()
  @RequirePermission('billing.view')
  list(
    @CurrentStore() storeId: string,
    @Query(new ZodValidationPipe(invoiceListQuerySchema)) query: InvoiceListQuery,
  ): Promise<InvoiceListResponse> {
    return this.invoices.list(storeId, query);
  }

  @Get(':invoiceId')
  @RequirePermission('billing.view')
  detail(
    @CurrentStore() storeId: string,
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
  ): Promise<InvoiceDetail> {
    return this.invoices.detail(storeId, invoiceId);
  }
}
