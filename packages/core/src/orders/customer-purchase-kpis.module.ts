import { Module } from '@nestjs/common';

import { CustomerPurchaseKpisRepository } from './customer-purchase-kpis.repository';
import { CustomerPurchaseKpisService } from './customer-purchase-kpis.service';

@Module({
  providers: [CustomerPurchaseKpisRepository, CustomerPurchaseKpisService],
  exports: [CustomerPurchaseKpisService],
})
export class CustomerPurchaseKpisModule {}
