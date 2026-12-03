import { Body, Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';

import { createImportSchema, type CreateImportInput } from '@dakly/contracts/contacts';
import {
  posImportIdSchema,
  startPosImportSchema,
  type StartPosImportInput,
} from '@dakly/contracts/pos-imports';
import type { StoreAccess } from '@dakly/contracts/team';

import { RequirePermission } from '../platform/tenancy/access.decorators';
import { CurrentAccess } from '../platform/tenancy/current-access.decorator';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { CurrentUser } from '../platform/tenancy/current-user.decorator';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { PosImportsService } from './pos-imports.service';

const importIdPipe = new ZodValidationPipe(posImportIdSchema);
const inputPipe = new ZodValidationPipe(startPosImportSchema);

@Controller('pos-imports')
export class PosImportsController {
  constructor(@Inject(PosImportsService) private readonly service: PosImportsService) {}

  @Post()
  @RequirePermission('customers.edit')
  create(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @CurrentAccess() access: StoreAccess,
    @Body(new ZodValidationPipe(createImportSchema)) input: CreateImportInput,
  ) {
    return this.service.create(storeId, input, { userId, access });
  }

  @Post(':importId/preview')
  @RequirePermission('customers.edit')
  @HttpCode(200)
  preview(
    @CurrentStore() storeId: string,
    @CurrentAccess() access: StoreAccess,
    @Param('importId', importIdPipe) importId: string,
    @Body(inputPipe) input: StartPosImportInput,
  ) {
    return this.service.preview(storeId, importId, input, access);
  }

  @Post(':importId/start')
  @RequirePermission('customers.edit')
  @HttpCode(202)
  start(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @CurrentAccess() access: StoreAccess,
    @Param('importId', importIdPipe) importId: string,
    @Body(inputPipe) input: StartPosImportInput,
  ) {
    return this.service.start(storeId, importId, input, { userId, access });
  }

  @Get(':importId')
  @RequirePermission('customers.view')
  get(
    @CurrentStore() storeId: string,
    @CurrentAccess() access: StoreAccess,
    @Param('importId', importIdPipe) importId: string,
  ) {
    return this.service.get(storeId, importId, access);
  }
}
