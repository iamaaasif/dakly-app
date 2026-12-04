import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';

import {
  announcementsQuerySchema,
  cancelAnnouncementSchema,
  scheduleAnnouncementSchema,
  type AnnouncementsQuery,
  type ScheduleAnnouncementInput,
} from '@dakly/contracts/admin-announcements';

import { StaffAccess } from '../platform/tenancy/access.decorators';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { AdminAnnouncementsService } from './admin-announcements.service';
import type { StaffRequest } from './staff.guard';

const roles = ['super_admin', 'ops'] as const;
const listPipe = new ZodValidationPipe(announcementsQuerySchema);
const schedulePipe = new ZodValidationPipe(scheduleAnnouncementSchema);

@Controller('admin/announcements')
@StaffAccess(true, [...roles])
export class AdminAnnouncementsController {
  constructor(
    @Inject(AdminAnnouncementsService) private readonly announcements: AdminAnnouncementsService,
  ) {}

  @Get()
  list(@Req() request: StaffRequest, @Query(listPipe) query: AnnouncementsQuery) {
    return this.announcements.list(request.staff.id, query);
  }

  @Get('plans')
  plans(@Req() request: StaffRequest) {
    return this.announcements.plans(request.staff.id);
  }

  @Post()
  schedule(@Req() request: StaffRequest, @Body(schedulePipe) input: ScheduleAnnouncementInput) {
    return this.announcements.schedule(request.staff.id, request.ip, input);
  }

  @Post(':id/cancel')
  cancel(
    @Req() request: StaffRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(cancelAnnouncementSchema)) input: { reason: string },
  ) {
    return this.announcements.cancel(request.staff.id, request.ip, id, input.reason);
  }
}
