import { Controller, Get, Header, Inject, Param, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';

import { orderPaymentLinkCodeSchema, type CustomerPaymentQuote } from '@dakly/contracts/payments';

import { Public } from '../platform/tenancy/access.decorators';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { CustomerPaymentQuotesService } from './customer-payment-quotes.service';

@Controller('l/pay')
@Public()
export class CustomerPaymentQuotesController {
  constructor(
    @Inject(CustomerPaymentQuotesService) private readonly quotes: CustomerPaymentQuotesService,
  ) {}

  @Get(':code/quote')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  quote(
    @Param('code', new ZodValidationPipe(orderPaymentLinkCodeSchema)) code: string,
    @Req() request: FastifyRequest,
  ): Promise<CustomerPaymentQuote> {
    return this.quotes.quote(code, request.ip);
  }
}
