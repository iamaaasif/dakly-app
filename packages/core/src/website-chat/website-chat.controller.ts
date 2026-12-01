import { randomBytes } from 'node:crypto';

import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Options,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';

import {
  websiteChatCallbackInputSchema,
  websiteChatHistoryQuerySchema,
  websiteChatIdentifyInputSchema,
  websiteChatPhoneInputSchema,
  websiteChatPollInputSchema,
  websiteChatSendInputSchema,
  websiteChatSessionInputSchema,
  websiteChatUploadInputSchema,
  type WebsiteChatCallbackInput,
  type WebsiteChatHistoryQuery,
  type WebsiteChatIdentifyInput,
  type WebsiteChatPhoneInput,
  type WebsiteChatPollInput,
  type WebsiteChatSendInput,
  type WebsiteChatSessionInput,
  type WebsiteChatUploadInput,
} from '@dakly/contracts/website-chat';

import { AppError } from '../platform/errors/app-error';
import { AllowVisitorOrigin, Public } from '../platform/tenancy/access.decorators';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { botCheckPage } from './bot-check.page';
import { chatError } from './website-chat.errors';
import { WebsiteChatService } from './website-chat.service';

// Routes for a shop's website visitors. The store comes from the site key or the visitor token,
// never from the request (docs/adr/0014).
@Controller('public/website-chat')
@Public()
export class WebsiteChatController {
  constructor(@Inject(WebsiteChatService) private readonly chat: WebsiteChatService) {}

  // The page the widget embeds in an iframe to run Turnstile on Dakly's own host. It is meant to be
  // framed by any shop site, so it has no frame-ancestors limit and holds nothing but the public
  // site key.
  @Get('bot-check')
  botCheck(
    @Query('parent') parent: string | undefined,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): string {
    const parentOrigin = originOf(parent);
    const siteKey = this.chat.botCheckSiteKey();
    if (!parentOrigin || !siteKey) throw chatError('WEBSITE_CHAT_NOT_FOUND');
    const nonce = randomBytes(16).toString('base64');
    reply
      .type('text/html; charset=utf-8')
      .header('Cache-Control', 'no-store')
      .header('Referrer-Policy', 'no-referrer')
      .header(
        'Content-Security-Policy',
        [
          "default-src 'none'",
          `script-src 'nonce-${nonce}' https://challenges.cloudflare.com`,
          'frame-src https://challenges.cloudflare.com',
          'connect-src https://challenges.cloudflare.com',
          "style-src 'unsafe-inline'",
          "base-uri 'none'",
        ].join('; '),
      );
    return botCheckPage({ siteKey, parentOrigin, nonce });
  }

  @Options('session')
  @HttpCode(204)
  sessionPreflight(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    allowPreflight(request, reply);
  }

  @Options('messages')
  @HttpCode(204)
  messagesPreflight(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    allowPreflight(request, reply);
  }

  @Options('uploads')
  @HttpCode(204)
  uploadsPreflight(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    allowPreflight(request, reply);
  }

  @Post('uploads')
  @AllowVisitorOrigin()
  @HttpCode(200)
  async upload(
    @Headers('authorization') authorization: string | undefined,
    @Body(new ZodValidationPipe(websiteChatUploadInputSchema)) input: WebsiteChatUploadInput,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await allowOriginOnBotCheck(
      reply,
      request,
      this.chat.startUpload(bearer(authorization), request.headers.origin, input, request.ip),
    );
    return answerTo(reply, request, result);
  }

  @Options('phone')
  @HttpCode(204)
  phonePreflight(@Req() request: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply) {
    allowPreflight(request, reply);
  }

  @Post('phone')
  @AllowVisitorOrigin()
  @HttpCode(200)
  async phone(
    @Headers('authorization') authorization: string | undefined,
    @Body(new ZodValidationPipe(websiteChatPhoneInputSchema)) input: WebsiteChatPhoneInput,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    await this.chat.savePhone(bearer(authorization), request.headers.origin, input, request.ip);
    return answerTo(reply, request, { saved: true });
  }

  @Options('identify')
  @HttpCode(204)
  identifyPreflight(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    allowPreflight(request, reply);
  }

  @Post('identify')
  @AllowVisitorOrigin()
  @HttpCode(200)
  async identify(
    @Headers('authorization') authorization: string | undefined,
    @Body(new ZodValidationPipe(websiteChatIdentifyInputSchema)) input: WebsiteChatIdentifyInput,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    await this.chat.saveVisitorDetails(
      bearer(authorization),
      request.headers.origin,
      input,
      request.ip,
    );
    return answerTo(reply, request, { saved: true });
  }

  @Options('callback')
  @HttpCode(204)
  callbackPreflight(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    allowPreflight(request, reply);
  }

  @Post('callback')
  @AllowVisitorOrigin()
  @HttpCode(200)
  async callback(
    @Headers('authorization') authorization: string | undefined,
    @Body(new ZodValidationPipe(websiteChatCallbackInputSchema)) input: WebsiteChatCallbackInput,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await allowOriginOnBotCheck(
      reply,
      request,
      this.chat.requestCallback(bearer(authorization), request.headers.origin, input, request.ip),
    );
    return answerTo(reply, request, result);
  }

  @Options('poll')
  @HttpCode(204)
  pollPreflight(@Req() request: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply) {
    allowPreflight(request, reply);
  }

  @Post('poll')
  @AllowVisitorOrigin()
  @HttpCode(200)
  async poll(
    @Headers('authorization') authorization: string | undefined,
    @Body(new ZodValidationPipe(websiteChatPollInputSchema)) input: WebsiteChatPollInput,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.chat.poll(
      bearer(authorization),
      request.headers.origin,
      input,
      request.ip,
    );
    return answerTo(reply, request, result);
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
    return answerTo(reply, request, session);
  }

  @Post('messages')
  @AllowVisitorOrigin()
  @HttpCode(200)
  async send(
    @Headers('authorization') authorization: string | undefined,
    @Body(new ZodValidationPipe(websiteChatSendInputSchema)) input: WebsiteChatSendInput,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await allowOriginOnBotCheck(
      reply,
      request,
      this.chat.sendMessage(bearer(authorization), request.headers.origin, input, request.ip),
    );
    return answerTo(reply, request, result);
  }

  @Get('messages')
  async history(
    @Headers('authorization') authorization: string | undefined,
    @Query(new ZodValidationPipe(websiteChatHistoryQuerySchema)) query: WebsiteChatHistoryQuery,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.chat.messages(
      bearer(authorization),
      request.headers.origin,
      query,
      request.ip,
    );
    return answerTo(reply, request, result);
  }
}

function bearer(authorization: string | undefined) {
  return authorization?.startsWith('Bearer ') ? authorization.slice(7) : undefined;
}

// Reaching here means the origin is one of the shop's allowed domains.
function answerTo<T>(reply: FastifyReply, request: FastifyRequest, body: T): T {
  reply
    .header('Access-Control-Allow-Origin', request.headers.origin)
    .header('Vary', 'Origin')
    .header('Cache-Control', 'no-store');
  return body;
}

// The bot check runs after the visitor token and the page's origin passed, so the origin is
// already approved when it fails. Without these headers the browser hides the 403, and the widget
// cannot read the error code that tells it to run the check and send the message again.
async function allowOriginOnBotCheck<T>(
  reply: FastifyReply,
  request: FastifyRequest,
  call: Promise<T>,
): Promise<T> {
  try {
    return await call;
  } catch (error) {
    if (error instanceof AppError && error.code === 'WEBSITE_CHAT_BOT_CHECK_FAILED')
      reply.header('Access-Control-Allow-Origin', request.headers.origin).header('Vary', 'Origin');
    throw error;
  }
}

// Only a plain web origin may receive the token; anything else would let a crafted link send it to
// a path or another scheme.
function originOf(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.origin === value
      ? url.origin
      : undefined;
  } catch {
    return undefined;
  }
}

// A preflight carries no site key, so it cannot name a shop. It only lets the browser send the
// real request, which is checked against the shop's allowed domains.
function allowPreflight(request: FastifyRequest, reply: FastifyReply) {
  const { origin } = request.headers;
  if (!origin) return;
  reply
    .header('Access-Control-Allow-Origin', origin)
    .header('Access-Control-Allow-Methods', 'GET, POST')
    .header('Access-Control-Allow-Headers', 'Content-Type, Authorization')
    .header('Access-Control-Max-Age', '600')
    .header('Vary', 'Origin');
}
