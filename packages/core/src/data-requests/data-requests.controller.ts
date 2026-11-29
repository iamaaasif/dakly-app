import { Body, Controller, Get, Inject, Post } from '@nestjs/common';

import {
  createDataRequestSchema,
  type CreateDataRequestInput,
  type DataRequest,
  type DataRequestsResponse,
} from '@dakly/contracts/data-requests';
import type { StoreAccess } from '@dakly/contracts/team';

import { AnyMember } from '../platform/tenancy/access.decorators';
import { CurrentAccess } from '../platform/tenancy/current-access.decorator';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { CurrentUser } from '../platform/tenancy/current-user.decorator';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { DataRequestsService } from './data-requests.service';

@Controller('data-requests')
export class DataRequestsController {
  constructor(@Inject(DataRequestsService) private readonly requests: DataRequestsService) {}

  @Get()
  @AnyMember()
  list(@CurrentStore() storeId: string): Promise<DataRequestsResponse> {
    return this.requests.list(storeId).then((requests) => ({ requests }));
  }

  // The service checks the role for each kind of request.
  @Post()
  @AnyMember()
  create(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @CurrentAccess() access: StoreAccess,
    @Body(new ZodValidationPipe(createDataRequestSchema)) input: CreateDataRequestInput,
  ): Promise<DataRequest> {
    return this.requests.create(storeId, input, { userId, access });
  }
}
