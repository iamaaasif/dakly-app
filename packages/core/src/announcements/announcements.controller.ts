import { Controller, Get, Header, Inject } from '@nestjs/common';

import { AnyMember } from '../platform/tenancy/access.decorators';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { AnnouncementsService } from './announcements.service';

@Controller('announcements')
@AnyMember()
export class AnnouncementsController {
  constructor(@Inject(AnnouncementsService) private readonly announcements: AnnouncementsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@CurrentStore() storeId: string) {
    return this.announcements.list(storeId);
  }
}
