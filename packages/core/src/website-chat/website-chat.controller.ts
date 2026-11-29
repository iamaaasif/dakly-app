import { Body, Controller, HttpCode, Inject, Options, Post, Req, Res } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';

import {
  websiteChatSessionInputSchema,
  type WebsiteChatSessionInput,
} from '@dakly/contracts/website-chat';

import { AllowVisitorOrigin, Public } from '../platform/tenancy/access.decorators';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { WebsiteChatService } from './website-chat.service';

// Routes for a shop's website visitors. The store comes from the site key or the visitor token,
// never from the request (docs/adr/0014).
@Controller('public/website-chat')
@Public()
export class WebsiteChatController {
  constructor(@Inject(WebsiteChatService) private readonly chat: WebsiteChatService) {}

  // A preflight carries no site key, so it cannot name a shop. It only lets the browser send the
  // real request, which is checked against the shop's allowed domains.
  @Options('session')
  @HttpCode(204)
  preflight(@Req() request: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply) {
    const { origin } = request.headers;
    if (origin) {
      reply
        .header('Access-Control-Allow-Origin', origin)
        .header('Access-Control-Allow-Methods', 'GET, POST')
        .header('Access-Control-Allow-Headers', 'Content-Type, Authorization')
        .header('Access-Control-Max-Age', '600')
        .header('Vary', 'Origin');
    }
  }

  @Post('session')
  @AllowVisitorOrigin()
  @HttpCode(200)
  async session(
    @Body(new ZodValidationPipe(websiteChatSessionInputSchema)) input: WebsiteChatSessionInput,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const session = await this.chat.startSession(input, request.headers.origin, request.ip);
    // Reaching here means the origin is one of the shop's allowed domains.
    reply
      .header('Access-Control-Allow-Origin', request.headers.origin)
      .header('Vary', 'Origin')
      .header('Cache-Control', 'no-store');
    return session;
  }
}
