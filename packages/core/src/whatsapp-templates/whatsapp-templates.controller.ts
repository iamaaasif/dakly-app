import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';

import {
  fixWhatsAppTemplateSchema,
  submitWhatsAppTemplateSchema,
  templateHeaderImageSchema,
  whatsappTemplateListQuerySchema,
  type FixWhatsAppTemplateInput,
  type SubmitWhatsAppTemplateInput,
  type TemplateHeaderImageUploadInput,
  type TemplateHeaderImageUploadResponse,
  type WhatsAppTemplateListQuery,
} from '@dakly/contracts/whatsapp-templates';

import { RequirePermission } from '../platform/tenancy/access.decorators';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { CurrentUser } from '../platform/tenancy/current-user.decorator';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { WhatsAppTemplatesService } from './whatsapp-templates.service';

@Controller('whatsapp-templates')
export class WhatsAppTemplatesController {
  constructor(
    @Inject(WhatsAppTemplatesService) private readonly templates: WhatsAppTemplatesService,
  ) {}

  @Get()
  @RequirePermission('storeSettings.view')
  list(
    @CurrentStore() storeId: string,
    @Query(new ZodValidationPipe(whatsappTemplateListQuerySchema)) query: WhatsAppTemplateListQuery,
  ) {
    return this.templates.list(storeId, query.status);
  }

  @Post('sync')
  @HttpCode(200)
  @RequirePermission('storeSettings.edit')
  sync(@CurrentStore() storeId: string) {
    return this.templates.sync(storeId);
  }

  @Post('header-image/upload-url')
  @HttpCode(200)
  @RequirePermission('storeSettings.edit')
  requestHeaderImageUpload(
    @CurrentStore() storeId: string,
    @Body(new ZodValidationPipe(templateHeaderImageSchema)) input: TemplateHeaderImageUploadInput,
  ): TemplateHeaderImageUploadResponse {
    return this.templates.requestHeaderImageUpload(storeId, input);
  }

  @Post()
  @RequirePermission('storeSettings.edit')
  submit(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Body(new ZodValidationPipe(submitWhatsAppTemplateSchema)) input: SubmitWhatsAppTemplateInput,
  ) {
    return this.templates.submit(storeId, { kind: 'user', userId }, input);
  }

  @Put(':templateId')
  @RequirePermission('storeSettings.edit')
  fix(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Param('templateId', ParseUUIDPipe) templateId: string,
    @Body(new ZodValidationPipe(fixWhatsAppTemplateSchema)) input: FixWhatsAppTemplateInput,
  ) {
    return this.templates.fix(storeId, { kind: 'user', userId }, templateId, input);
  }
}
