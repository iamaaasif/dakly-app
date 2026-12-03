import { Body, Controller, Get, Inject, Param, ParseUUIDPipe, Post } from '@nestjs/common';

import {
  aiCreditQuoteSchema,
  startAiCreditPurchaseSchema,
  type AiCreditPacksResponse,
  type AiCreditPurchase,
  type AiCreditQuote,
  type AiCreditQuoteInput,
  type StartAiCreditPurchaseInput,
} from '@dakly/contracts/ai-credits';

import { RequirePermission } from '../platform/tenancy/access.decorators';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { AiCreditsService } from './ai-credits.service';

@Controller('billing')
export class AiCreditsController {
  constructor(@Inject(AiCreditsService) private readonly credits: AiCreditsService) {}

  @Get('ai-credit-packs')
  @RequirePermission('billing.view')
  packs(): Promise<AiCreditPacksResponse> {
    return this.credits.listPacks();
  }

  @Post('ai-credit-quotes')
  @RequirePermission('billing.edit')
  quote(
    @CurrentStore() storeId: string,
    @Body(new ZodValidationPipe(aiCreditQuoteSchema)) input: AiCreditQuoteInput,
  ): Promise<AiCreditQuote> {
    return this.credits.quote(storeId, input);
  }

  @Post('ai-credit-purchases')
  @RequirePermission('billing.edit')
  start(
    @CurrentStore() storeId: string,
    @Body(new ZodValidationPipe(startAiCreditPurchaseSchema)) input: StartAiCreditPurchaseInput,
  ): Promise<AiCreditPurchase> {
    return this.credits.startPurchase(storeId, input);
  }

  @Get('ai-credit-purchases/:id')
  @RequirePermission('billing.view')
  purchase(
    @CurrentStore() storeId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AiCreditPurchase> {
    return this.credits.purchase(storeId, id);
  }
}
