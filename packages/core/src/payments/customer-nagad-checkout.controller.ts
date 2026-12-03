import { randomBytes } from 'node:crypto';

import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';

import {
  orderPaymentLinkCodeSchema,
  startCustomerPaymentSchema,
  type StartCustomerPayment,
} from '@dakly/contracts/payments';

import { AppError } from '../platform/errors/app-error';
import { AllowShortLinkOrigin, Public } from '../platform/tenancy/access.decorators';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { customerNagadCheckoutPage, customerPaymentMessage } from './customer-nagad-checkout.page';
import { CustomerNagadCheckoutService } from './customer-nagad-checkout.service';
import { CustomerPaymentQuotesService } from './customer-payment-quotes.service';

// Keep /p working for existing links while the same page is available at /pay.
const PATHS = ['p/:code', 'pay/:code'];

@Controller('l')
@Public()
export class CustomerNagadCheckoutController {
  constructor(
    @Inject(CustomerPaymentQuotesService) private readonly quotes: CustomerPaymentQuotesService,
    @Inject(CustomerNagadCheckoutService) private readonly checkout: CustomerNagadCheckoutService,
  ) {}

  @Get(PATHS)
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  async page(
    @Param('code') code: string,
    @Query('return') returned: unknown,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<string> {
    const nonce = randomBytes(16).toString('base64');
    reply
      .type('text/html; charset=utf-8')
      .header(
        'Content-Security-Policy',
        [
          "default-src 'none'",
          `script-src 'nonce-${nonce}' https://challenges.cloudflare.com`,
          'frame-src https://challenges.cloudflare.com',
          "connect-src 'self'",
          "style-src 'unsafe-inline'",
          "form-action 'none'",
          "base-uri 'none'",
          "frame-ancestors 'none'",
        ].join('; '),
      );
    const parsed = orderPaymentLinkCodeSchema.safeParse(code);
    if (!parsed.success) {
      reply.status(404);
      return customerPaymentMessage('closed');
    }
    try {
      const view = await this.quotes.page(parsed.data, request.ip);
      if (view.state !== 'open') return customerPaymentMessage(view.state, view.isSandbox);
      if (returned === '1' && view.quote.status === 'pending')
        return customerPaymentMessage('pending', view.isSandbox);
      if (!this.checkout.isCheckoutAvailable) {
        reply.status(503);
        return customerPaymentMessage('closed');
      }
      return customerNagadCheckoutPage(
        view.quote.amountPoisha,
        this.checkout.botCheckSiteKey ?? null,
        nonce,
        view.isSandbox,
      );
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      reply.status(error.status);
      return customerPaymentMessage('closed');
    }
  }

  @Post(PATHS)
  @AllowShortLinkOrigin()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  start(
    @Param('code', new ZodValidationPipe(orderPaymentLinkCodeSchema)) code: string,
    @Body(new ZodValidationPipe(startCustomerPaymentSchema)) input: StartCustomerPayment,
    @Req() request: FastifyRequest,
  ): Promise<{ redirectUrl: string }> {
    return this.checkout.start(code, input.botCheckToken, request.ip);
  }
}
