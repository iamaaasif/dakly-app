import { Body, Controller, Get, Inject, Post } from '@nestjs/common';

import {
  closeStoreSchema,
  type CloseStoreInput,
  type StoreAvailabilityResponse,
  type StoreClosureResponse,
} from '@dakly/contracts/stores';
import type { StoreAccess } from '@dakly/contracts/team';

import { AnyMember } from '../platform/tenancy/access.decorators';
import { CurrentAccess } from '../platform/tenancy/current-access.decorator';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { CurrentUser } from '../platform/tenancy/current-user.decorator';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { StoreClosureService } from './store-closure.service';

@Controller('store/closure')
export class StoreClosureController {
  constructor(@Inject(StoreClosureService) private readonly closure: StoreClosureService) {}

  @Get()
  @AnyMember()
  status(
    @CurrentStore() storeId: string,
    @CurrentAccess() access: StoreAccess,
  ): Promise<StoreAvailabilityResponse> {
    return this.closure.status(storeId, access);
  }

  // The service checks the Owner role, like ownership transfer.
  @Post()
  @AnyMember()
  close(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @CurrentAccess() access: StoreAccess,
    @Body(new ZodValidationPipe(closeStoreSchema)) input: CloseStoreInput,
  ): Promise<StoreClosureResponse> {
    return this.closure.close(storeId, input, { userId, access });
  }
}
