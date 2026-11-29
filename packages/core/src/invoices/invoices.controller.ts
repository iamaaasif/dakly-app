import { Controller, Get, Inject, Param, ParseUUIDPipe } from '@nestjs/common';

import type { InvoiceDetail, InvoiceListResponse } from '@dakly/contracts/billing';

import { RequirePermission } from '../platform/tenancy/access.decorators';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { InvoicesService } from './invoices.service';

@Controller('billing/invoices')
export class InvoicesController {
  constructor(@Inject(InvoicesService) private readonly invoices: InvoicesService) {}

  @Get()
  @RequirePermission('billing.view')
  list(@CurrentStore() storeId: string): Promise<InvoiceListResponse> {
    return this.invoices.list(storeId);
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
