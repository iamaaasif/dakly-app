import {
  Body,
  Controller,
  Delete,
  Param,
  Query,
  Get,
  HttpCode,
  Inject,
  Post,
  Patch,
  Req,
  Res,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';

import {
  userStorePageSchema,
  type UserStorePageQuery,
  sessionListSchema,
  type SessionListQuery,
  sessionIdSchema,
  changeAccountProfileSchema,
  type ChangeAccountProfileInput,
  activeStoreSchema,
  type ActiveStoreInput,
  type SessionContext,
} from '@dakly/contracts/sessions';

import { UsersService } from '../auth/users.service';
import { clearSessionCookie } from '../platform/http/session-cookie';
import { RequireUser } from '../platform/tenancy/access.decorators';
import { CurrentSession } from '../platform/tenancy/current-session.decorator';
import { CurrentUser } from '../platform/tenancy/current-user.decorator';
import type { StoreRequest } from '../platform/tenancy/store-request';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { TeamService } from '../team/team.service';
import { SkipSessionContextCheck } from './session-context-check.decorator';
import { SessionsService } from './sessions.service';

@Controller()
@RequireUser()
export class SessionsController {
  constructor(
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(TeamService) private readonly team: TeamService,
  ) {}

  @Get('me/sessions')
  devices(
    @CurrentUser() userId: string,
    @CurrentSession() sessionId: string,
    @Query(new ZodValidationPipe(sessionListSchema)) query: SessionListQuery,
  ) {
    return this.sessions.list(userId, sessionId, query.before);
  }

  @Delete('me/sessions/:sessionId')
  @HttpCode(204)
  async revoke(
    @CurrentUser() userId: string,
    @Param('sessionId', new ZodValidationPipe(sessionIdSchema)) sessionId: string,
    @Req() request: StoreRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    await this.sessions.revoke(userId, sessionId);
    if (request.sessionId === sessionId) clearSessionCookie(reply);
  }

  @Post('me/sessions/sign-out-others')
  @HttpCode(204)
  revokeOthers(@CurrentUser() userId: string, @CurrentSession() sessionId: string) {
    return this.sessions.revokeOthers(userId, sessionId);
  }

  @Post('me/sessions/sign-out-all')
  @HttpCode(204)
  async revokeAll(
    @CurrentUser() userId: string,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<void> {
    await this.sessions.revokeAll(userId, request.ip);
    clearSessionCookie(reply);
  }

  @Get('me')
  me(@CurrentUser() userId: string) {
    return this.users.profile(userId);
  }

  @Patch('me')
  changeProfile(
    @CurrentUser() userId: string,
    @Body(new ZodValidationPipe(changeAccountProfileSchema)) input: ChangeAccountProfileInput,
  ) {
    return this.users.changeName(userId, input.name);
  }

  @Get('me/context')
  context(
    @CurrentUser() userId: string,
    @CurrentSession() sessionId: string,
    @Req() request: StoreRequest,
  ): Promise<SessionContext> {
    return this.sessions.context(userId, sessionId, request.storeId, request.access);
  }

  @Get('me/stores')
  stores(
    @CurrentUser() userId: string,
    @Query(new ZodValidationPipe(userStorePageSchema)) query: UserStorePageQuery,
  ) {
    return this.team.storesFor(userId, query);
  }

  @Post('me/active-store')
  @HttpCode(204)
  async activeStore(
    @CurrentUser() userId: string,
    @CurrentSession() sessionId: string,
    @Body(new ZodValidationPipe(activeStoreSchema)) input: ActiveStoreInput,
  ): Promise<void> {
    await this.sessions.setActiveStore(userId, sessionId, input.storeId);
  }

  @Post('auth/sign-out')
  @HttpCode(204)
  @SkipSessionContextCheck()
  async signOut(
    @CurrentUser() userId: string,
    @CurrentSession() sessionId: string,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<void> {
    await this.sessions.revoke(userId, sessionId);
    clearSessionCookie(reply);
  }
}
