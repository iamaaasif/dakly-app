import { Inject, Injectable } from '@nestjs/common';

import {
  CustomerPurchaseKpisRepository,
  type CustomerPurchaseWindow,
} from './customer-purchase-kpis.repository';

@Injectable()
export class CustomerPurchaseKpisService {
  constructor(
    @Inject(CustomerPurchaseKpisRepository)
    private readonly repository: CustomerPurchaseKpisRepository,
  ) {}

  forPeriod(storeId: string, window: CustomerPurchaseWindow) {
    return this.repository.customerPurchaseKpis(storeId, window);
  }
}
