import { Module } from '@nestjs/common';

import { CacheModule } from '../platform/cache/cache.module';
import { VisitorStreamService } from './visitor-stream.service';

@Module({
  imports: [CacheModule],
  providers: [VisitorStreamService],
  exports: [VisitorStreamService],
})
export class VisitorStreamModule {}
